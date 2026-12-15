"""JSON API under /api, plus the built React front end from the same origin."""
import hmac
import io
import json
import logging
import re
import secrets
import time
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.middleware.sessions import SessionMiddleware

from . import mods, rcon, slp
from .config import Server, Settings
from .files import FileError, Files
from .kube import Kube
from .public import public_router

DIST = Path(__file__).parent.parent / "frontend" / "dist"
# Pages the React router knows. Each one gets index.html.
UI_PATHS = ("/", "/login", "/console", "/players", "/files", "/edit", "/guest")
PLAYER = re.compile(r"[A-Za-z0-9_]{1,16}")
PLAYER_ACTIONS = {
    "whitelist-add": "whitelist add {}",
    "whitelist-remove": "whitelist remove {}",
    "op": "op {}",
    "deop": "deop {}",
    "kick": "kick {}",
}
log = logging.getLogger("uvicorn.error")


class Login(BaseModel):
    password: str


class Command(BaseModel):
    command: str


class PlayerAction(BaseModel):
    action: str
    name: str


class FileContent(BaseModel):
    path: str
    content: str


class FilePath(BaseModel):
    path: str


@contextmanager
def file_errors():
    try:
        yield
    except (FileError, OSError) as exc:
        raise HTTPException(400, str(exc)) from exc


@dataclass
class Target:
    """The one server a request is about, with everything it may touch."""

    server: Server
    kube: Kube
    files: Files


def base_app() -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/healthz")
    async def healthz():
        return PlainTextResponse("ok")

    return app


def secure(response):
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; frame-ancestors 'none'; form-action 'self'")
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Cache-Control"] = "no-store"
    return response


def front_end(app: FastAPI, dist: Path, paths: tuple[str, ...]) -> None:
    def index():
        page = dist / "index.html"
        if not page.is_file():
            raise HTTPException(404, "The front end is not built.")
        return FileResponse(page, media_type="text/html")

    for ui_path in paths:
        app.add_api_route(ui_path, index, methods=["GET"])
    app.mount("/assets", StaticFiles(directory=dist / "assets", check_dir=False), name="assets")


def create_guest_app(s: Settings, ping, scan, dist: Path) -> FastAPI:
    """The public page alone: no sessions, and no admin route exists to be found."""
    app = base_app()

    @app.middleware("http")
    async def security(request: Request, call_next):
        return secure(await call_next(request))

    app.include_router(public_router(s.servers, ping, scan))

    @app.get("/")
    def home():
        return RedirectResponse("/guest")

    front_end(app, dist, ("/guest",))
    return app


def require_login(request: Request) -> None:
    if not request.session.get("user"):
        raise HTTPException(401, "Log in first.")


def create_app(settings: Settings | None = None, make_kube=None, run_rcon=rcon.run,
               dist: Path = DIST, ping=slp.ping, scan=mods.scan) -> FastAPI:
    s = settings or Settings.from_env()
    if s.guest_only:
        return create_guest_app(s, ping, scan, dist)
    make_kube = make_kube or (lambda server: Kube(s.namespace, server))
    targets = {server.name: Target(server, make_kube(server), Files(server.data_dir))
               for server in s.servers}
    app = base_app()
    public = APIRouter(prefix="/api")
    private = APIRouter(prefix="/api", dependencies=[Depends(require_login)])
    failures: list[float] = []

    def selected(server: str | None = None) -> Target:
        """`?server=<name>`, or the first server when it is left out."""
        target = targets.get(s.servers[0].name if server is None else server)
        if target is None:
            raise HTTPException(404, "Unknown server.")
        return target

    Selected = Annotated[Target, Depends(selected)]

    def refusal(request: Request) -> tuple[int, str] | None:
        """Checks for every request that can change something. Runs before the body is read."""
        limit = 4096
        if request.url.path != "/api/login":
            if not request.session.get("user"):
                return 401, "Log in first."
            expected = request.session.get("csrf", "")
            token = request.headers.get("x-csrf-token", "")
            if not expected or not hmac.compare_digest(token.encode(), expected.encode()):
                return 403, "Your session changed. Try again."
            limit = s.max_upload + 1024 * 1024
        length = request.headers.get("content-length", "")
        if not length.isdecimal() or int(length) > limit:
            return 413, "Request is too large."
        return None

    @app.middleware("http")
    async def security(request: Request, call_next):
        refused = None if request.method in ("GET", "HEAD") else refusal(request)
        if refused:
            response = JSONResponse({"detail": refused[1]}, status_code=refused[0])
        else:
            response = await call_next(request)
        return secure(response)

    app.add_middleware(SessionMiddleware, secret_key=s.secret_key, same_site="strict",
                       https_only=s.cookie_secure, max_age=8 * 3600,
                       session_cookie="mc_butter")

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, _exc: RequestValidationError):
        # The default reply repeats what was sent, which could include the password.
        return JSONResponse({"detail": "Invalid request."}, status_code=422)

    @app.exception_handler(UnicodeError)
    async def invalid_text(_request: Request, _exc: UnicodeError):
        return JSONResponse({"detail": "Text contains invalid characters."}, status_code=400)

    def console_command(target: Target, command: str) -> str:
        server = target.server
        return run_rcon(server.rcon_host, server.rcon_port, server.current_rcon_password(),
                        command)

    # --- session ---
    @public.get("/session")
    def session_info(request: Request):
        logged_in = bool(request.session.get("user"))
        return {"logged_in": logged_in,
                "csrf": request.session.get("csrf", "") if logged_in else ""}

    @public.post("/login")
    def login(request: Request, body: Login):
        now = time.monotonic()
        failures[:] = [t for t in failures if now - t < 300]
        if len(failures) >= 5:
            raise HTTPException(429, "Too many attempts. Wait 5 minutes.")
        if not hmac.compare_digest(body.password.encode(), s.password.encode()):
            failures.append(now)
            log.warning("Failed panel login")
            raise HTTPException(401, "Wrong password.")
        token = secrets.token_urlsafe(32)
        request.session.clear()
        request.session.update(user="admin", csrf=token)
        return {"csrf": token}

    @private.post("/logout")
    def logout(request: Request):
        request.session.clear()
        return {"message": "Logged out."}

    @private.get("/servers")
    def servers():
        return {"servers": [{"name": v.name, "label": v.label, "type": v.type}
                            for v in s.servers]}

    # --- status and restart ---
    @private.get("/status")
    def status(target: Selected):
        try:
            return target.kube.status()
        except Exception as exc:
            log.exception("Status check failed")
            raise HTTPException(502, "Cannot read status from Kubernetes.") from exc

    @private.post("/restart")
    def restart(target: Selected):
        try:
            try:
                console_command(target, "save-all flush")
                note = "World saved."
            except rcon.RconError:
                note = "Console unreachable, so no manual save was made."
            target.kube.restart()
        except Exception as exc:
            log.exception("Restart failed")
            raise HTTPException(502, "Restart failed. Check the panel logs.") from exc
        log.info("Restart requested for %s", target.server.name)
        return {"message": f"{note} Restart requested."}

    # --- console and logs ---
    @private.get("/logs")
    def logs(target: Selected):
        try:
            return PlainTextResponse(target.kube.logs())
        except Exception as exc:
            log.exception("Reading logs failed")
            raise HTTPException(502, "Cannot read logs from Kubernetes.") from exc

    @private.post("/console")
    def send_command(body: Command, target: Selected):
        command = body.command.strip().removeprefix("/")
        if not command:
            raise HTTPException(400, "Type a command first.")
        log.info("Console command on %s: %r", target.server.name, command.split()[0])
        try:
            output = console_command(target, command)
        except rcon.RconError as exc:
            raise HTTPException(502, str(exc)) from exc
        return {"output": f"> {command}\n{output or '(no output)'}"}

    # --- players ---
    def json_names(files: Files, filename: str) -> list[str]:
        try:
            data = json.loads(files.read_text(filename, s.max_edit))
            return sorted(str(entry["name"]) for entry in data)
        except (FileError, ValueError, KeyError, TypeError):
            return []

    @private.get("/players")
    def players(target: Selected):
        try:
            online, error = console_command(target, "list"), None
        except rcon.RconError as exc:
            online, error = None, str(exc)
        return {"online": online, "error": error,
                "whitelist": json_names(target.files, "whitelist.json"),
                "ops": json_names(target.files, "ops.json")}

    @private.post("/players")
    def player_action(body: PlayerAction, target: Selected):
        name = body.name.strip()
        if body.action not in PLAYER_ACTIONS or not PLAYER.fullmatch(name):
            raise HTTPException(400, "Names are 1-16 letters, digits or underscores.")
        try:
            result = console_command(target, PLAYER_ACTIONS[body.action].format(name))
        except rcon.RconError as exc:
            raise HTTPException(502, str(exc)) from exc
        log.info("Player action %s for %s on %s", body.action, name, target.server.name)
        return {"message": result or "Done."}

    # --- files ---
    @private.get("/files")
    def browse(target: Selected, path: str = ""):
        files = target.files
        with file_errors():
            entries = files.listing(path)
            current = files.relative(files.resolve(path))
        parent = current.rpartition("/")[0] if current else None
        return {"path": current, "parent": parent, "entries": entries}

    @private.get("/files/download")
    def download(target: Selected, path: str):
        with file_errors():
            file = target.files.file(path)
        return FileResponse(file, filename=file.name, media_type="application/octet-stream")

    @private.get("/files/content")
    def read_content(target: Selected, path: str):
        with file_errors():
            content = target.files.read_text(path, s.max_edit)
        return {"path": path, "content": content}

    @private.post("/files/content")
    def save(body: FileContent, target: Selected):
        files = target.files
        with file_errors():
            original = files.read_text(body.path, s.max_edit)
            # The browser may send CRLF or LF; keep the file's own line endings.
            content = body.content.replace("\r\n", "\n")
            if "\r\n" in original:
                content = content.replace("\n", "\r\n")
            files.save(body.path, io.BytesIO(content.encode()), s.max_edit)
        log.info("File saved on %s: %r", target.server.name, body.path)
        return {"message": "Saved. Restart the server if the change needs it."}

    @private.post("/files/upload")
    def upload(upload: UploadFile, target: Selected, path: str = Form("")):
        with file_errors():
            target.files.upload(path, upload.filename or "", upload.file, s.max_upload)
        log.info("File uploaded on %s to %r", target.server.name, path)
        return {"message": "Uploaded."}

    @private.post("/files/trash")
    def trash(body: FilePath, target: Selected):
        with file_errors():
            target.files.trash(body.path)
        log.info("Moved to trash on %s: %r", target.server.name, body.path)
        return {"message": "Moved to .panel-trash."}

    app.include_router(public)
    app.include_router(private)
    app.include_router(public_router(s.servers, ping, scan))
    front_end(app, dist, UI_PATHS)
    return app
