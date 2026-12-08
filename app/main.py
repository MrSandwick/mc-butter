"""JSON API under /api, plus the built React front end from the same origin."""
import hmac
import io
import json
import logging
import re
import secrets
import time
from contextlib import contextmanager
from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.middleware.sessions import SessionMiddleware

from . import rcon
from .config import Settings
from .files import FileError, Files
from .kube import Kube

DIST = Path(__file__).parent.parent / "frontend" / "dist"
# Pages the React router knows. Each one gets index.html.
UI_PATHS = ("/", "/login", "/console", "/players", "/files", "/edit")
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


def require_login(request: Request) -> None:
    if not request.session.get("user"):
        raise HTTPException(401, "Log in first.")


def create_app(settings: Settings | None = None, kube=None, run_rcon=rcon.run,
               dist: Path = DIST) -> FastAPI:
    s = settings or Settings.from_env()
    kube = kube or Kube(s)
    files = Files(s.data_dir)
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    public = APIRouter(prefix="/api")
    private = APIRouter(prefix="/api", dependencies=[Depends(require_login)])
    failures: list[float] = []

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
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; frame-ancestors 'none'; form-action 'self'")
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Cache-Control"] = "no-store"
        return response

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

    def console_command(command: str) -> str:
        return run_rcon(s.rcon_host, s.rcon_port, s.current_rcon_password(), command)

    @app.get("/healthz")
    def healthz():
        return PlainTextResponse("ok")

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

    # --- status and restart ---
    @private.get("/status")
    def status():
        try:
            return kube.status()
        except Exception as exc:
            log.exception("Status check failed")
            raise HTTPException(502, "Cannot read status from Kubernetes.") from exc

    @private.post("/restart")
    def restart():
        try:
            try:
                console_command("save-all flush")
                note = "World saved."
            except rcon.RconError:
                note = "Console unreachable, so no manual save was made."
            kube.restart()
        except Exception as exc:
            log.exception("Restart failed")
            raise HTTPException(502, "Restart failed. Check the panel logs.") from exc
        log.info("Server restart requested")
        return {"message": f"{note} Restart requested."}

    # --- console and logs ---
    @private.get("/logs")
    def logs():
        try:
            return PlainTextResponse(kube.logs())
        except Exception as exc:
            log.exception("Reading logs failed")
            raise HTTPException(502, "Cannot read logs from Kubernetes.") from exc

    @private.post("/console")
    def send_command(body: Command):
        command = body.command.strip().removeprefix("/")
        if not command:
            raise HTTPException(400, "Type a command first.")
        log.info("Console command: %r", command.split()[0])
        try:
            output = console_command(command)
        except rcon.RconError as exc:
            raise HTTPException(502, str(exc)) from exc
        return {"output": f"> {command}\n{output or '(no output)'}"}

    # --- players ---
    def json_names(filename: str) -> list[str]:
        try:
            data = json.loads(files.read_text(filename, s.max_edit))
            return sorted(str(entry["name"]) for entry in data)
        except (FileError, ValueError, KeyError, TypeError):
            return []

    @private.get("/players")
    def players():
        try:
            online, error = console_command("list"), None
        except rcon.RconError as exc:
            online, error = None, str(exc)
        return {"online": online, "error": error,
                "whitelist": json_names("whitelist.json"), "ops": json_names("ops.json")}

    @private.post("/players")
    def player_action(body: PlayerAction):
        name = body.name.strip()
        if body.action not in PLAYER_ACTIONS or not PLAYER.fullmatch(name):
            raise HTTPException(400, "Names are 1-16 letters, digits or underscores.")
        try:
            result = console_command(PLAYER_ACTIONS[body.action].format(name))
        except rcon.RconError as exc:
            raise HTTPException(502, str(exc)) from exc
        log.info("Player action %s for %s", body.action, name)
        return {"message": result or "Done."}

    # --- files ---
    @private.get("/files")
    def browse(path: str = ""):
        with file_errors():
            entries = files.listing(path)
            current = files.relative(files.resolve(path))
        parent = current.rpartition("/")[0] if current else None
        return {"path": current, "parent": parent, "entries": entries}

    @private.get("/files/download")
    def download(path: str):
        with file_errors():
            target = files.file(path)
        return FileResponse(target, filename=target.name, media_type="application/octet-stream")

    @private.get("/files/content")
    def read_content(path: str):
        with file_errors():
            content = files.read_text(path, s.max_edit)
        return {"path": path, "content": content}

    @private.post("/files/content")
    def save(body: FileContent):
        with file_errors():
            original = files.read_text(body.path, s.max_edit)
            # The browser may send CRLF or LF; keep the file's own line endings.
            content = body.content.replace("\r\n", "\n")
            if "\r\n" in original:
                content = content.replace("\n", "\r\n")
            files.save(body.path, io.BytesIO(content.encode()), s.max_edit)
        log.info("File saved: %r", body.path)
        return {"message": "Saved. Restart the server if the change needs it."}

    @private.post("/files/upload")
    def upload(upload: UploadFile, path: str = Form("")):
        with file_errors():
            files.upload(path, upload.filename or "", upload.file, s.max_upload)
        log.info("File uploaded to %r", path)
        return {"message": "Uploaded."}

    @private.post("/files/trash")
    def trash(body: FilePath):
        with file_errors():
            files.trash(body.path)
        log.info("Moved to trash: %r", body.path)
        return {"message": "Moved to .panel-trash."}

    app.include_router(public)
    app.include_router(private)

    # --- front end ---
    def index():
        page = dist / "index.html"
        if not page.is_file():
            raise HTTPException(404, "The front end is not built.")
        return FileResponse(page, media_type="text/html")

    for ui_path in UI_PATHS:
        app.add_api_route(ui_path, index, methods=["GET"])
    app.mount("/assets", StaticFiles(directory=dist / "assets", check_dir=False), name="assets")

    return app
