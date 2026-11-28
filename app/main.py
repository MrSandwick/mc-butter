"""Web routes."""
import hmac
import io
import json
import logging
import re
import secrets
import time
from pathlib import Path
from urllib.parse import urlencode

from fastapi import Depends, FastAPI, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.middleware.sessions import SessionMiddleware

from . import rcon
from .config import Settings
from .files import FileError, Files
from .kube import Kube

HERE = Path(__file__).parent
PLAYER = re.compile(r"[A-Za-z0-9_]{1,16}")
PLAYER_ACTIONS = {
    "whitelist-add": "whitelist add {}",
    "whitelist-remove": "whitelist remove {}",
    "op": "op {}",
    "deop": "deop {}",
    "kick": "kick {}",
}
log = logging.getLogger("uvicorn.error")


class LoginRequired(Exception):
    pass


def create_app(settings: Settings | None = None, kube=None, run_rcon=rcon.run) -> FastAPI:
    s = settings or Settings.from_env()
    kube = kube or Kube(s)
    files = Files(s.data_dir)
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.mount("/static", StaticFiles(directory=HERE / "static"), name="static")
    templates = Jinja2Templates(directory=HERE / "templates")
    failures: list[float] = []

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = None
        if request.method == "POST":
            # Refuse before the body is read, so strangers cannot fill the disk.
            logged_in = bool(request.session.get("user"))
            limit = s.max_upload + 1024 * 1024 if logged_in else 4096
            length = request.headers.get("content-length", "")
            if not logged_in and request.url.path != "/login":
                response = RedirectResponse("/login", status_code=303)
            elif not length.isdigit() or int(length) > limit:
                response = PlainTextResponse("Request is too large.", status_code=413)
        response = response or await call_next(request)
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; frame-ancestors 'none'; form-action 'self'")
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Cache-Control"] = "no-store"
        return response

    app.add_middleware(SessionMiddleware, secret_key=s.secret_key, same_site="strict",
                       https_only=s.cookie_secure, max_age=8 * 3600,
                       session_cookie="mc_panel")

    @app.exception_handler(LoginRequired)
    async def to_login(request: Request, _):
        if request.headers.get("HX-Request"):
            return PlainTextResponse("", headers={"HX-Redirect": "/login"})
        return RedirectResponse("/login", status_code=303)

    def user(request: Request) -> None:
        if not request.session.get("user"):
            raise LoginRequired

    def csrf(request: Request, token: str = Form("", alias="csrf")) -> None:
        user(request)
        expected = request.session.get("csrf", "")
        if not expected or not hmac.compare_digest(token.encode(), expected.encode()):
            raise HTTPException(403, "Form expired. Reload the page and try again.")

    def page(request: Request, name: str, status: int = 200, **context):
        context.setdefault("flash", request.session.pop("flash", None))
        context["csrf"] = request.session.get("csrf", "")
        context["logged_in"] = bool(request.session.get("user"))
        return templates.TemplateResponse(request, name, context, status_code=status)

    def back(request: Request, url: str, message: str):
        request.session["flash"] = message[:400]  # cookie size is limited
        return RedirectResponse(url, status_code=303)

    def files_url(folder: str) -> str:
        return "/files?" + urlencode({"path": folder})

    def console_command(command: str) -> str:
        return run_rcon(s.rcon_host, s.rcon_port, s.rcon_password, command)

    @app.get("/healthz")
    def healthz():
        return PlainTextResponse("ok")

    @app.get("/login", response_class=HTMLResponse)
    def login_form(request: Request):
        return page(request, "login.html")

    @app.post("/login")
    def login(request: Request, password: str = Form(...)):
        now = time.monotonic()
        failures[:] = [t for t in failures if now - t < 300]
        if len(failures) >= 5:
            return page(request, "login.html", 429, flash="Too many attempts. Wait 5 minutes.")
        if not hmac.compare_digest(password.encode(), s.password.encode()):
            failures.append(now)
            log.warning("Failed panel login")
            return page(request, "login.html", 401, flash="Wrong password.")
        request.session.clear()
        request.session.update(user="admin", csrf=secrets.token_urlsafe(32))
        return RedirectResponse("/", status_code=303)

    @app.post("/logout", dependencies=[Depends(csrf)])
    def logout(request: Request):
        request.session.clear()
        return RedirectResponse("/login", status_code=303)

    # --- status and restart ---
    @app.get("/", dependencies=[Depends(user)])
    def home(request: Request):
        return page(request, "status.html")

    @app.get("/partial/status", dependencies=[Depends(user)])
    def status_partial(request: Request):
        try:
            return page(request, "_status.html", status_data=kube.status(), error=None, flash="")
        except Exception:
            log.exception("Status check failed")
            return page(request, "_status.html", status_data=None,
                        error="Cannot read status from Kubernetes.", flash="")

    @app.post("/restart", dependencies=[Depends(csrf)])
    def restart(request: Request):
        try:
            try:
                console_command("save-all flush")
                note = "World saved."
            except rcon.RconError:
                note = "Console unreachable, so no manual save was made."
            kube.restart()
        except Exception:
            log.exception("Restart failed")
            return back(request, "/", "Restart failed. Check the panel logs.")
        log.info("Server restart requested")
        return back(request, "/", f"{note} Restart requested.")

    # --- console and logs ---
    @app.get("/console", dependencies=[Depends(user)])
    def console(request: Request):
        return page(request, "console.html")

    @app.get("/partial/logs", dependencies=[Depends(user)])
    def logs_partial():
        try:
            return PlainTextResponse(kube.logs())
        except Exception:
            log.exception("Reading logs failed")
            return PlainTextResponse("Cannot read logs from Kubernetes.")

    @app.post("/console", dependencies=[Depends(csrf)])
    def send_command(request: Request, command: str = Form(...)):
        command = command.strip().removeprefix("/")
        if not command:
            return back(request, "/console", "Type a command first.")
        log.info("Console command: %r", command.split()[0])
        try:
            output = console_command(command)
        except rcon.RconError as exc:
            return back(request, "/console", str(exc))
        # Shown directly, because a reply can be too big for the session cookie.
        return page(request, "console.html",
                    output=f"> {command}\n{output or '(no output)'}")

    # --- players ---
    def json_names(filename: str) -> list[str]:
        try:
            data = json.loads(files.read_text(filename, s.max_edit))
            return sorted(str(entry["name"]) for entry in data)
        except (FileError, ValueError, KeyError, TypeError):
            return []

    @app.get("/players", dependencies=[Depends(user)])
    def players(request: Request):
        try:
            online, error = console_command("list"), None
        except rcon.RconError as exc:
            online, error = None, str(exc)
        return page(request, "players.html", online=online, error=error,
                    whitelist=json_names("whitelist.json"), ops=json_names("ops.json"))

    @app.post("/players", dependencies=[Depends(csrf)])
    def player_action(request: Request, action: str = Form(...), name: str = Form(...)):
        name = name.strip()
        if action not in PLAYER_ACTIONS or not PLAYER.fullmatch(name):
            return back(request, "/players", "Names are 1-16 letters, digits or underscores.")
        try:
            result = console_command(PLAYER_ACTIONS[action].format(name))
        except rcon.RconError as exc:
            result = str(exc)
        log.info("Player action %s for %s", action, name)
        return back(request, "/players", result or "Done.")

    # --- files ---
    @app.get("/files", dependencies=[Depends(user)])
    def browse(request: Request, path: str = ""):
        try:
            entries = files.listing(path)
            current = files.relative(files.resolve(path))
        except (FileError, OSError) as exc:
            return back(request, "/files", str(exc)) if path else page(
                request, "files.html", entries=[], path="", parent=None, flash=str(exc))
        parent = current.rpartition("/")[0] if current else None
        return page(request, "files.html", entries=entries, path=current, parent=parent)

    @app.get("/download", dependencies=[Depends(user)])
    def download(request: Request, path: str):
        try:
            target = files.file(path)
        except (FileError, OSError) as exc:
            return back(request, "/files", str(exc))
        return FileResponse(target, filename=target.name, media_type="application/octet-stream")

    @app.get("/edit", dependencies=[Depends(user)])
    def edit(request: Request, path: str):
        try:
            content = files.read_text(path, s.max_edit)
        except (FileError, OSError) as exc:
            return back(request, "/files", str(exc))
        return page(request, "edit.html", path=path, content=content,
                    parent=path.rpartition("/")[0])

    @app.post("/edit", dependencies=[Depends(csrf)])
    def save(request: Request, path: str = Form(...), content: str = Form("")):
        try:
            original = files.read_text(path, s.max_edit)
            # Browsers submit CRLF; keep the file's own line endings.
            content = content.replace("\r\n", "\n")
            if "\r\n" in original:
                content = content.replace("\n", "\r\n")
            files.save(path, io.BytesIO(content.encode()), s.max_edit)
        except (FileError, OSError) as exc:
            return back(request, "/files", str(exc))
        log.info("File saved: %r", path)
        return back(request, files_url(path.rpartition("/")[0]),
                    "Saved. Restart the server if the change needs it.")

    @app.post("/upload", dependencies=[Depends(csrf)])
    def upload(request: Request, upload: UploadFile, path: str = Form("")):
        try:
            files.upload(path, upload.filename or "", upload.file, s.max_upload)
        except (FileError, OSError) as exc:
            return back(request, files_url(path), str(exc))
        log.info("File uploaded to %r", path)
        return back(request, files_url(path), "Uploaded.")

    @app.post("/delete", dependencies=[Depends(csrf)])
    def delete(request: Request, path: str = Form(...)):
        folder = path.rpartition("/")[0]
        try:
            files.trash(path)
        except (FileError, OSError) as exc:
            return back(request, files_url(folder), str(exc))
        log.info("Moved to trash: %r", path)
        return back(request, files_url(folder), "Moved to .panel-trash.")

    return app
