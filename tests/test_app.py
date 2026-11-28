import io
import re
import socket
import struct
import threading

import pytest
from fastapi.testclient import TestClient

from app import rcon
from app.config import Settings
from app.files import FileError, Files
from app.main import create_app


class FakeKube:
    restarted = 0

    def status(self):
        return {"desired": 1, "ready": 1, "pods": [
            {"name": "minecraft-abc", "phase": "Running", "ready": True, "restarts": 0}]}

    def restart(self):
        self.restarted += 1

    def logs(self):
        return "[Server] <script>alert(1)</script>"


@pytest.fixture
def env(tmp_path):
    root = tmp_path / "data"
    root.mkdir()
    (root / "server.properties").write_bytes(b"motd=hi\r\n")
    (root / "whitelist.json").write_text('[{"name": "Steve"}]')
    (tmp_path / "secret.txt").write_text("outside")
    (root / "escape").symlink_to(tmp_path)
    sent = []
    kube = FakeKube()
    settings = Settings(password="correct-horse-battery", secret_key="k" * 40, data_dir=str(root))
    app = create_app(settings, kube, lambda h, p, pw, cmd: sent.append(cmd) or "ok")
    return TestClient(app), root, sent, kube


def login(client):
    client.post("/login", data={"password": "correct-horse-battery"})
    return re.search(r'name="csrf" value="([^"]+)"', client.get("/").text).group(1)


@pytest.mark.parametrize("url", ["/", "/console", "/players", "/files", "/download?path=server.properties",
                                 "/edit?path=server.properties", "/partial/logs", "/partial/status"])
def test_pages_need_login(env, url):
    response = env[0].get(url, follow_redirects=False)
    assert response.status_code == 303 and response.headers["location"] == "/login"


def test_wrong_password_and_rate_limit(env):
    client = env[0]
    for _ in range(5):
        assert client.post("/login", data={"password": "nope"}).status_code == 401
    assert client.post("/login", data={"password": "correct-horse-battery"}).status_code == 429


def test_csrf_is_required(env):
    client, _, sent, kube = env
    login(client)
    assert client.post("/restart").status_code == 403
    assert client.post("/console", data={"command": "stop", "csrf": "bad"}).status_code == 403
    assert sent == [] and kube.restarted == 0


def test_pages_render(env):
    client = env[0]
    login(client)
    assert "Online" in client.get("/partial/status").text
    assert "Steve" in client.get("/players").text
    assert "server.properties" in client.get("/files").text
    assert client.get("/console").status_code == 200
    assert client.get("/partial/logs").headers["content-type"].startswith("text/plain")


def test_console_shows_long_reply(env):
    client = env[0]
    token = login(client)
    response = client.post("/console", data={"csrf": token, "command": "/list"})
    assert response.status_code == 200 and "&gt; list" in response.text


def test_anonymous_upload_is_refused_early(env):
    client, root, _, _ = env
    response = client.post("/upload", files={"upload": ("x.jar", b"a" * 10000)},
                           follow_redirects=False)
    assert response.status_code == 303 and not (root / "x.jar").exists()


def test_restart_saves_first(env):
    client, _, sent, kube = env
    token = login(client)
    client.post("/restart", data={"csrf": token})
    assert sent == ["save-all flush"] and kube.restarted == 1


def test_player_names_are_validated(env):
    client, _, sent, _ = env
    token = login(client)
    client.post("/players", data={"csrf": token, "action": "op", "name": "a b; stop"})
    assert "op a b; stop" not in sent
    client.post("/players", data={"csrf": token, "action": "whitelist-add", "name": "Alex_1"})
    assert "whitelist add Alex_1" in sent


@pytest.mark.parametrize("path", ["../secret.txt", "escape/secret.txt", "a/../../secret.txt"])
def test_cannot_leave_data_dir(env, path):
    root = env[1]
    files = Files(str(root))
    for call in (lambda: files.file(path), lambda: files.trash(path),
                 lambda: files.save(path, io.BytesIO(b"x"), 10)):
        with pytest.raises(FileError):
            call()
    assert (root.parent / "secret.txt").read_text() == "outside"


def test_absolute_path_stays_inside(env):
    with pytest.raises(FileError):
        Files(str(env[1])).file("/etc/passwd")


def test_edit_upload_trash(env):
    client, root, _, _ = env
    token = login(client)
    client.post("/edit", data={"csrf": token, "path": "server.properties", "content": "motd=new\r\n"})
    assert (root / "server.properties").read_bytes() == b"motd=new\r\n"
    client.post("/upload", data={"csrf": token, "path": ""}, files={"upload": ("mod.jar", b"abc")})
    assert (root / "mod.jar").read_bytes() == b"abc"
    client.post("/delete", data={"csrf": token, "path": "mod.jar"})
    assert not (root / "mod.jar").exists()
    assert [p.read_bytes() for p in (root / ".panel-trash").rglob("mod.jar")] == [b"abc"]
    client.post("/delete", data={"csrf": token, "path": "escape"})
    assert (root.parent / "secret.txt").exists() and not (root / "escape").is_symlink()


def test_upload_limit_leaves_nothing_behind(env):
    files = Files(str(env[1]))
    with pytest.raises(FileError):
        files.upload("", "big.jar", io.BytesIO(b"x" * 20), 10)
    assert not list(env[1].glob(".upload-*")) and not (env[1] / "big.jar").exists()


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
