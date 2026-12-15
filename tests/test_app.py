import io
import socket
import struct
import threading

import pytest
from fastapi.testclient import TestClient

from app import rcon
from app.config import Settings
from app.files import FileError, Files
from app.main import UI_PATHS, create_app

PASSWORD = "correct-horse-battery"
GET_URLS = ["/api/status", "/api/logs", "/api/players", "/api/files",
            "/api/files/download?path=server.properties",
            "/api/files/content?path=server.properties"]
POST_URLS = ["/api/logout", "/api/restart", "/api/console", "/api/players",
             "/api/files/content", "/api/files/upload", "/api/files/trash"]


class FakeKube:
    restarted = 0
    broken = False

    def _check(self):
        if self.broken:
            raise RuntimeError("cluster details that must stay in the log")

    def status(self):
        self._check()
        return {"desired": 1, "ready": 1, "pods": [
            {"name": "minecraft-abc", "phase": "Running", "ready": True, "restarts": 0}]}

    def restart(self):
        self._check()
        self.restarted += 1

    def logs(self):
        self._check()
        return "[Server] <script>alert(1)</script>"


class Env:
    def __init__(self, tmp_path, **settings):
        self.root = tmp_path / "data"
        self.root.mkdir()
        (self.root / "server.properties").write_bytes(b"motd=hi\r\n")
        (self.root / "whitelist.json").write_text('[{"name": "Steve"}]')
        (tmp_path / "secret.txt").write_text("outside")
        # Windows refuses symlinks without Developer Mode; those tests are then skipped.
        try:
            (self.root / "escape").symlink_to(tmp_path, target_is_directory=True)
            self.symlinks = True
        except OSError:
            self.symlinks = False
        self.dist = tmp_path / "dist"
        (self.dist / "assets").mkdir(parents=True)
        (self.dist / "index.html").write_text("<div id=root></div>")
        (self.dist / "assets" / "app.js").write_text("console.log(1)")
        self.sent = []
        self.rcon_error = None
        self.kube = FakeKube()
        self.settings = Settings(password=PASSWORD, secret_key="k" * 40,
                                 data_dir=str(self.root), **settings)
        self.app = create_app(self.settings, lambda server: self.kube, self._rcon, dist=self.dist)
        self.client = TestClient(self.app)

    def _rcon(self, host, port, password, command):
        if self.rcon_error:
            raise rcon.RconError(self.rcon_error)
        self.sent.append(command)
        return "ok"

    def need_symlinks(self):
        if not self.symlinks:
            pytest.skip("This system does not allow creating symlinks")

    def login(self):
        response = self.client.post("/api/login", json={"password": PASSWORD})
        assert response.status_code == 200
        self.client.headers["X-CSRF-Token"] = response.json()["csrf"]
        return self.client


@pytest.fixture
def env(tmp_path):
    return Env(tmp_path)


# --- sign in ---

@pytest.mark.parametrize("url", GET_URLS)
def test_reading_needs_login(env, url):
    response = env.client.get(url)
    assert response.status_code == 401 and response.json() == {"detail": "Log in first."}


@pytest.mark.parametrize("url", POST_URLS)
def test_changing_needs_login(env, url):
    assert env.client.post(url, json={}).status_code == 401
    # A made-up token does not help without a session.
    assert env.client.post(url, json={}, headers={"X-CSRF-Token": "x"}).status_code == 401
    assert env.sent == [] and env.kube.restarted == 0


@pytest.mark.parametrize("url", POST_URLS)
def test_csrf_is_required(env, url):
    client = env.login()
    del client.headers["X-CSRF-Token"]
    body = {"command": "stop", "action": "op", "name": "Alex",
            "path": "server.properties", "content": "changed"}
    assert client.post(url, json=body).status_code == 403
    assert client.post(url, json=body, headers={"X-CSRF-Token": "bad"}).status_code == 403
    assert env.sent == [] and env.kube.restarted == 0
    assert (env.root / "server.properties").read_bytes() == b"motd=hi\r\n"
    assert client.get("/api/session").json()["logged_in"]


def test_csrf_in_the_body_is_not_accepted(env):
    client = env.login()
    token = client.headers.pop("X-CSRF-Token")
    assert client.post("/api/restart", data={"csrf": token}).status_code == 403


def test_session_reports_token_only_when_logged_in(env):
    assert env.client.get("/api/session").json() == {"logged_in": False, "csrf": ""}
    token = env.login().headers["X-CSRF-Token"]
    assert env.client.get("/api/session").json() == {"logged_in": True, "csrf": token}


def test_old_token_stops_working_after_new_login(env):
    old = env.login().headers["X-CSRF-Token"]
    env.login()
    assert env.client.post("/api/restart", headers={"X-CSRF-Token": old}).status_code == 403


def test_logout(env):
    client = env.login()
    assert client.post("/api/logout").status_code == 200
    assert client.get("/api/status").status_code == 401


@pytest.mark.parametrize("secure", [False, True])
def test_cookie_flags(tmp_path, secure):
    env = Env(tmp_path, cookie_secure=secure)
    cookie = env.client.post("/api/login", json={"password": PASSWORD}).headers["set-cookie"]
    flags = cookie.lower()
    assert cookie.startswith("mc_butter=")
    assert "httponly" in flags and "samesite=strict" in flags and "max-age=28800" in flags
    assert ("secure" in flags) is secure


def test_forged_cookie_is_ignored(env):
    env.client.cookies.set("mc_butter", "eyJ1c2VyIjogImFkbWluIn0=.forged.signature")
    assert env.client.get("/api/status").status_code == 401


def test_wrong_password_and_rate_limit(env):
    for _ in range(5):
        assert env.client.post("/api/login", json={"password": "nope"}).status_code == 401
    response = env.client.post("/api/login", json={"password": PASSWORD})
    assert response.status_code == 429 and "set-cookie" not in response.headers


@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded"])
def test_login_takes_json_only(env, content_type):
    """Other sites can send these types without permission, so they must not work."""
    response = env.client.post("/api/login", content=f'{{"password": "{PASSWORD}"}}',
                               headers={"Content-Type": content_type})
    assert response.status_code == 422 and "set-cookie" not in response.headers


def test_errors_do_not_repeat_what_was_sent(env):
    response = env.client.post("/api/login", json={"password": ["hunter2-hunter2"]})
    assert response.status_code == 422 and "hunter2" not in response.text


# --- request limits and headers ---

def test_anonymous_upload_is_refused_early(env):
    response = env.client.post("/api/files/upload", files={"upload": ("x.jar", b"a" * 10000)})
    assert response.status_code == 401 and not (env.root / "x.jar").exists()


def test_large_login_is_refused(env):
    assert env.client.post("/api/login", json={"password": "a" * 5000}).status_code == 413


def test_oversized_request_is_refused(tmp_path):
    env = Env(tmp_path, max_upload=10)
    response = env.login().post("/api/files/upload",
                                files={"upload": ("x.jar", b"a" * (2 * 1024 * 1024))})
    assert response.status_code == 413 and not (env.root / "x.jar").exists()


@pytest.mark.parametrize("url", ["/api/login", "/api/files/upload"])
def test_request_without_a_length_is_refused(env, url):
    assert env.login().post(url, content=iter([b"x"])).status_code == 413


@pytest.mark.parametrize("method, url", [("GET", "/"), ("GET", "/api/status"),
                                         ("POST", "/api/restart"), ("GET", "/assets/app.js")])
def test_security_headers(env, method, url):
    headers = env.client.request(method, url, headers={"Origin": "https://evil.example"}).headers
    assert headers["content-security-policy"] == (
        "default-src 'self'; frame-ancestors 'none'; form-action 'self'")
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["referrer-policy"] == "same-origin"
    assert headers["cache-control"] == "no-store"
    assert "access-control-allow-origin" not in headers


# --- front end ---

@pytest.mark.parametrize("url", UI_PATHS)
def test_ui_paths_serve_the_app(env, url):
    response = env.client.get(url)
    assert response.status_code == 200 and "id=root" in response.text


def test_assets_are_served(env):
    assert env.client.get("/assets/app.js").text == "console.log(1)"


@pytest.mark.parametrize("url", ["/api/unknown", "/api", "/nope", "/assets/../../secret.txt",
                                 "/assets/%2e%2e/%2e%2e/secret.txt"])
def test_unknown_paths_are_not_found(env, url):
    response = env.client.get(url)
    assert response.status_code == 404 and "outside" not in response.text


def test_missing_build_is_reported(env, tmp_path):
    app = create_app(env.settings, lambda server: env.kube, env._rcon, dist=tmp_path / "absent")
    assert TestClient(app).get("/").status_code == 404


# --- features ---

def test_status_logs_and_players(env):
    client = env.login()
    assert client.get("/api/status").json()["pods"][0]["name"] == "minecraft-abc"
    logs = client.get("/api/logs")
    assert logs.headers["content-type"].startswith("text/plain")
    assert logs.text == "[Server] <script>alert(1)</script>"
    assert client.get("/api/players").json() == {
        "online": "ok", "error": None, "whitelist": ["Steve"], "ops": []}


def test_players_page_works_without_console(env):
    env.rcon_error = "Cannot reach the server console"
    data = env.login().get("/api/players").json()
    assert data["online"] is None and data["error"] == "Cannot reach the server console"
    assert data["whitelist"] == ["Steve"]


@pytest.mark.parametrize("method, url", [("GET", "/api/status"), ("GET", "/api/logs"),
                                         ("POST", "/api/restart")])
def test_kubernetes_errors_stay_private(env, method, url):
    client = env.login()
    env.kube.broken = True
    response = client.request(method, url)
    assert response.status_code == 502 and "cluster details" not in response.text


def test_console(env):
    client = env.login()
    response = client.post("/api/console", json={"command": " /list "})
    assert response.json() == {"output": "> list\nok"} and env.sent == ["list"]
    assert client.post("/api/console", json={"command": " / "}).status_code == 400
    env.rcon_error = "RCON password rejected"
    response = client.post("/api/console", json={"command": "list"})
    assert response.status_code == 502 and response.json()["detail"] == "RCON password rejected"


@pytest.mark.parametrize("url, body", [
    ("/api/console", b'{"command": "say \\ud800"}'),
    ("/api/files/content", b'{"path": "server.properties", "content": "\\ud800"}'),
])
def test_invalid_text_is_not_a_crash(env, url, body):
    # The real RCON client: it fails while encoding, before it opens a connection.
    env.app = create_app(env.settings, lambda server: env.kube, rcon.run, dist=env.dist)
    env.client = TestClient(env.app)
    response = env.login().post(url, content=body, headers={"Content-Type": "application/json"})
    assert response.status_code in (400, 422)
    assert (env.root / "server.properties").read_bytes() == b"motd=hi\r\n"


def test_restart_saves_first(env):
    response = env.login().post("/api/restart")
    assert response.json() == {"message": "World saved. Restart requested."}
    assert env.sent == ["save-all flush"] and env.kube.restarted == 1


def test_restart_without_console(env):
    env.rcon_error = "down"
    response = env.login().post("/api/restart")
    assert "no manual save" in response.json()["message"] and env.kube.restarted == 1


@pytest.mark.parametrize("action, name", [("op", "a b; stop"), ("op", ""), ("op", "x" * 17),
                                          ("stop", "Alex"), ("op", "Alex\nstop")])
def test_player_input_is_validated(env, action, name):
    response = env.login().post("/api/players", json={"action": action, "name": name})
    assert response.status_code == 400 and env.sent == []


def test_player_action(env):
    response = env.login().post("/api/players",
                                json={"action": "whitelist-add", "name": " Alex_1 "})
    assert response.json() == {"message": "ok"} and env.sent == ["whitelist add Alex_1"]


def test_browse_read_and_download(env):
    client = env.login()
    (env.root / "mods").mkdir()
    listing = client.get("/api/files").json()
    assert listing["path"] == "" and listing["parent"] is None
    assert listing["entries"][0]["name"] == "mods"
    assert client.get("/api/files", params={"path": "mods"}).json()["parent"] == ""
    assert client.get("/api/files/content", params={"path": "server.properties"}).json() == {
        "path": "server.properties", "content": "motd=hi\r\n"}
    download = client.get("/api/files/download", params={"path": "server.properties"})
    assert download.content == b"motd=hi\r\n"
    assert download.headers["content-disposition"].startswith("attachment")


@pytest.mark.parametrize("url", ["/api/files", "/api/files/content", "/api/files/download"])
def test_api_cannot_read_outside_data_dir(env, url):
    response = env.login().get(url, params={"path": "../secret.txt"})
    assert response.status_code == 400 and "outside the server folder" in response.json()["detail"]


@pytest.mark.parametrize("sent", [b"motd=new\r\n", b"motd=new\n"])
def test_edit_keeps_line_endings(env, sent):
    response = env.login().post("/api/files/content",
                                json={"path": "server.properties", "content": sent.decode()})
    assert response.status_code == 200
    assert (env.root / "server.properties").read_bytes() == b"motd=new\r\n"


def test_edit_cannot_create_files(env):
    response = env.login().post("/api/files/content", json={"path": "new.txt", "content": "x"})
    assert response.status_code == 400 and not (env.root / "new.txt").exists()


def test_upload_and_trash(env):
    client = env.login()
    response = client.post("/api/files/upload", data={"path": ""},
                           files={"upload": ("mod.jar", b"abc")})
    assert response.status_code == 200 and (env.root / "mod.jar").read_bytes() == b"abc"
    assert client.post("/api/files/trash", json={"path": "mod.jar"}).status_code == 200
    assert not (env.root / "mod.jar").exists()
    assert [p.read_bytes() for p in (env.root / ".panel-trash").rglob("mod.jar")] == [b"abc"]


def test_trash_removes_the_link_not_its_target(env):
    env.need_symlinks()
    env.login().post("/api/files/trash", json={"path": "escape"})
    assert (env.root.parent / "secret.txt").exists() and not (env.root / "escape").is_symlink()


@pytest.mark.parametrize("path", ["../secret.txt", "escape/secret.txt", "a/../../secret.txt"])
def test_cannot_leave_data_dir(env, path):
    if path.startswith("escape"):
        env.need_symlinks()
    files = Files(str(env.root))
    for call in (lambda: files.file(path), lambda: files.trash(path),
                 lambda: files.save(path, io.BytesIO(b"x"), 10)):
        with pytest.raises(FileError):
            call()
    assert (env.root.parent / "secret.txt").read_text() == "outside"


def test_absolute_path_stays_inside(env):
    with pytest.raises(FileError):
        Files(str(env.root)).file("/etc/passwd")


def test_upload_limit_leaves_nothing_behind(env):
    files = Files(str(env.root))
    with pytest.raises(FileError):
        files.upload("", "big.jar", io.BytesIO(b"x" * 20), 10)
    assert not list(env.root.glob(".upload-*")) and not (env.root / "big.jar").exists()


def test_rcon_joins_split_replies():
    server = socket.create_server(("127.0.0.1", 0))

    def packet(conn, request_id, body):
        data = struct.pack("<ii", request_id, 0) + body + b"\0\0"
        conn.sendall(struct.pack("<i", len(data)) + data)

    def serve():
        conn, _ = server.accept()
        with conn:
            conn.recv(4096); packet(conn, 1, b"")
            conn.recv(4096); packet(conn, 2, b"part one, ")
            packet(conn, 2, b"part two")
            conn.recv(4096); packet(conn, 3, b"Unknown request")

    threading.Thread(target=serve, daemon=True).start()
    assert rcon.run("127.0.0.1", server.getsockname()[1], "pw", "list") == "part one, part two"
    server.close()


def _settings(tmp_path, env_password=""):
    return Settings(password="correct-horse-battery", secret_key="k" * 40,
                    data_dir=str(tmp_path), rcon_password=env_password)


def test_rcon_password_comes_from_server_properties(tmp_path):
    (tmp_path / "server.properties").write_text("motd=hi\nrcon.password=abc\\:def\\=1\n")
    assert _settings(tmp_path, "from-env").servers[0].current_rcon_password() == "abc:def=1"


def test_rcon_password_falls_back_to_environment(tmp_path):
    assert _settings(tmp_path, "from-env").servers[0].current_rcon_password() == "from-env"
    (tmp_path / "server.properties").write_text("motd=hi\nrcon.password=\n")
    assert _settings(tmp_path, "from-env").servers[0].current_rcon_password() == "from-env"


def test_console_uses_current_password_on_every_call(tmp_path):
    seen = []
    app = create_app(_settings(tmp_path, "old"), lambda server: FakeKube(),
                     lambda h, p, pw, cmd: seen.append(pw) or "ok")
    client = TestClient(app)
    token = client.post("/api/login", json={"password": "correct-horse-battery"}).json()["csrf"]
    (tmp_path / "server.properties").write_text("rcon.password=first\n")
    client.post("/api/console", json={"command": "list"}, headers={"X-CSRF-Token": token})
    (tmp_path / "server.properties").write_text("rcon.password=second\n")
    client.post("/api/console", json={"command": "list"}, headers={"X-CSRF-Token": token})
    assert seen == ["first", "second"]
