"""The guest page's data: the ping, the mod list, the endpoint and guest-only mode."""
import io
import json
import socket
import threading
import zipfile

import pytest
from fastapi.testclient import TestClient

from app import mods, slp
from app.config import Server, Settings
from app.main import create_app
from app.public import Cached, public_router

STATUS = {
    "version": {"name": "Paper 1.21.4", "protocol": 769},
    "players": {"online": 2, "max": 10, "sample": [
        {"name": "Alex", "id": "x"}, {"name": "§6Visit example.com", "id": "y"}]},
    "description": {"text": "§aHomelab ", "extra": [{"text": "Minecraft"}]},
    "favicon": "data:image/png;base64," + "A" * 20000,
}


def reply(status=STATUS, packet_id=0):
    text = status if isinstance(status, bytes) else json.dumps(status).encode()
    body = slp._varint(packet_id) + slp._varint(len(text)) + text
    return slp._varint(len(body)) + body


@pytest.fixture
def fake_server():
    """Answers one connection with the given bytes, then closes it."""
    sockets = []

    def start(data: bytes):
        listener = socket.create_server(("127.0.0.1", 0))
        sockets.append(listener)
        received = []

        def serve():
            conn, _ = listener.accept()
            with conn:
                received.append(conn.recv(4096))
                for start_at in range(0, len(data), 1000):  # arrives in pieces
                    conn.sendall(data[start_at:start_at + 1000])

        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        return listener.getsockname()[1], received, thread

    yield start
    for listener in sockets:
        listener.close()


def test_ping(fake_server):
    port, received, thread = fake_server(reply())
    assert slp.ping("127.0.0.1", port) == {
        "version": "Paper 1.21.4", "motd": "Homelab Minecraft", "online": 2, "max": 10,
        "names": ["Alex"]}
    thread.join(5)
    # The handshake ends with "next state 1", then comes the empty status request.
    assert b"127.0.0.1" in received[0] and received[0].startswith(b"\x13\x00")


@pytest.mark.parametrize("data", [
    b"",                                            # closes without answering
    b"\x05\x00",                                    # cut short
    b"\xff\xff\xff\xff\xff\xff",                    # endless number
    slp._varint(slp.MAX_REPLY + 1),                 # too large
    slp._varint(0),                                 # empty
    reply(packet_id=1),                             # wrong packet
    reply(b"not json"),
    reply(b"\xff\xfe"),
    reply(b"[" * 100_000),                          # deeply nested
    reply([]),
    reply({"version": {"name": "x"}}),              # no players
    reply({**STATUS, "players": {"online": "2", "max": 10}}),
    reply({**STATUS, "players": {"online": -1, "max": 10}}),
    b"\x04\x00\x7f{}",                              # string longer than the packet
])
def test_malformed_replies(fake_server, data):
    port, _, _ = fake_server(data)
    with pytest.raises(slp.PingError):
        slp.ping("127.0.0.1", port, timeout=2)


def test_offline_and_silent_servers():
    listener = socket.create_server(("127.0.0.1", 0))
    port = listener.getsockname()[1]
    with pytest.raises(slp.PingError):
        slp.ping("127.0.0.1", port, timeout=0.3)  # accepted, never answered
    listener.close()
    with pytest.raises(slp.PingError):
        slp.ping("127.0.0.1", port, timeout=0.3)  # nothing listening
    with pytest.raises(slp.PingError):
        slp.ping("no-such-host.invalid", 25565, timeout=1)


def jar(path, metadata=None, extra=()):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        if metadata is not None:
            text = metadata if isinstance(metadata, (str, bytes)) else json.dumps(metadata)
            archive.writestr("fabric.mod.json", text)
        for name, data in extra:
            archive.writestr(name, data)


@pytest.fixture
def mod_dir(tmp_path):
    (tmp_path / "mods").mkdir()
    return tmp_path / "mods"


def test_reads_mod_metadata(tmp_path, mod_dir):
    inner = io.BytesIO()
    jar(inner, {"id": "library", "name": "Nested library", "version": "1"})
    jar(mod_dir / "lithium.jar", {"id": "lithium", "name": "Lithium", "version": "0.14.3"},
        extra=[("META-INF/jars/library.jar", inner.getvalue())])
    jar(mod_dir / "easyauth.jar", {"id": "easyauth", "name": "EasyAuth", "version": "3"})
    jar(mod_dir / "plain-library.jar")
    jar(mod_dir / "multiline.jar", '{"id": "m", "name": "Multi", "version": "2",'
                                   ' "description": "a\nb"}')
    (mod_dir / "broken.jar").write_bytes(b"not a zip")
    (mod_dir / "readme.txt").write_text("ignored")
    assert mods.scan(str(tmp_path), ("EasyAuth",)) == [
        {"name": "broken", "version": ""},
        {"name": "Lithium", "version": "0.14.3"},
        {"name": "Multi", "version": "2"},
        {"name": "plain-library", "version": ""},
    ]


def test_hidden_mod_without_metadata(tmp_path, mod_dir):
    (mod_dir / "easyauth-3.0.jar").write_bytes(b"not a zip")
    assert mods.scan(str(tmp_path), ("easyauth",)) == []


@pytest.mark.parametrize("content", [
    b'{"id": "bomb", "name": "' + b"a" * 5_000_000 + b'"}',  # inflates far past the limit
    b"[" * 100_000, b"[1]", b"\xff\xfe\xfd",
])
def test_oversized_or_invalid_metadata_is_not_used(tmp_path, mod_dir, content):
    jar(mod_dir / "odd.jar", content)
    assert mods.scan(str(tmp_path)) == [{"name": "odd", "version": ""}]


def test_understated_size_does_not_beat_the_limit(tmp_path, mod_dir):
    path = mod_dir / "liar.jar"
    jar(path, b'{"id": "liar", "name": "' + b"a" * 1_000_000 + b'"}')
    data = bytearray(path.read_bytes())
    real = (1_000_000 + len(b'{"id": "liar", "name": ""}')).to_bytes(4, "little")
    assert data.count(real) == 2  # the local header and the central directory
    path.write_bytes(data.replace(real, (10).to_bytes(4, "little")))
    assert mods.scan(str(tmp_path)) == [{"name": "liar", "version": ""}]


def test_huge_entry_list_and_huge_jar_are_not_opened(tmp_path, mod_dir, monkeypatch):
    jar(mod_dir / "many.jar", {"id": "many", "name": "Many", "version": "1"},
        extra=[(f"classes/{number:05}", b"") for number in range(500)])
    monkeypatch.setattr(mods, "MAX_INDEX_BYTES", 1000)
    monkeypatch.setattr(zipfile, "ZipFile", lambda *a, **k: pytest.fail("opened"))
    assert mods.scan(str(tmp_path)) == [{"name": "many", "version": ""}]
    monkeypatch.setattr(mods, "MAX_JAR_BYTES", 10)
    assert mods.scan(str(tmp_path)) == [{"name": "many", "version": ""}]


def test_scan_unpacks_nothing_and_ignores_links(tmp_path, mod_dir):
    jar(tmp_path / "outside.jar", {"id": "outside", "name": "Outside", "version": "1"})
    try:
        (mod_dir / "link.jar").symlink_to(tmp_path / "outside.jar")
    except OSError:
        pass  # no symlinks on this system
    jar(mod_dir / "a.jar", {"id": "a"}, extra=[("../escape.txt", "x")])
    assert mods.scan(str(tmp_path)) == [{"name": "a", "version": ""}]
    assert not (tmp_path / "escape.txt").exists()
    assert mods.scan(str(tmp_path / "absent")) == []


def server(tmp_path, name="minecraft", kind="paper", **changes):
    values = dict(
        name=name, label=name.title(), type=kind, address="mc.example.com",
        data_dir=str(tmp_path / name), rcon_host=f"{name}-rcon.internal", rcon_port=25575,
        deployment=f"{name}-deployment", pod_selector=f"app={name}",
        service_host=f"{name}.svc.internal", service_port=25565)
    return Server(**{**values, **changes})


ONLINE = {"version": "1.21.4", "motd": "hi", "online": 1, "max": 10, "names": ["Alex"]}
KEYS = {"name", "type", "address", "modded", "mods", "online", "version", "motd", "players"}


def guest(tmp_path, servers, ping, scan=lambda *a: []):
    (tmp_path / "dist" / "assets").mkdir(parents=True, exist_ok=True)
    (tmp_path / "dist" / "index.html").write_text("<div id=root></div>")
    (tmp_path / "dist" / "assets" / "app.js").write_text("console.log(1)")
    settings = Settings(guest_only=True, servers=tuple(servers))

    def no_kube(_server):
        pytest.fail("guest mode must not use Kubernetes")

    app = create_app(settings, no_kube, dist=tmp_path / "dist", ping=ping, scan=scan)
    return TestClient(app)


def test_response_has_only_the_listed_keys(tmp_path):
    def ping(host, port):
        if host.startswith("down"):
            raise slp.PingError("10.0.0.7 refused the connection")
        return {**ONLINE, "secret": "x"}

    def scan(data_dir, hidden):
        return [{"name": "Lithium", "version": "1", "path": data_dir}]

    client = guest(tmp_path, [server(tmp_path), server(tmp_path, "down", "fabric")], ping, scan)
    response = client.get("/api/public/servers")
    body = response.json()
    assert response.status_code == 200 and set(body) == {"servers"}
    up, down = body["servers"]
    assert set(up) == set(down) == KEYS
    assert set(up["players"]) == {"online", "max", "names"}
    assert set(down["mods"][0]) == {"name", "version"}
    assert up["online"] and up["players"] == {"online": 1, "max": 10, "names": []}
    assert not up["modded"] and up["mods"] == []  # plugins of a Paper server are not scanned
    assert down["modded"] and not down["online"]
    assert down["players"] is None and down["version"] is None and down["motd"] is None
    for secret in (str(tmp_path), "internal", "25575", "-deployment", "app=", "refused", "10.0.0.7"):
        assert secret not in response.text


def test_player_names_only_when_asked_for(tmp_path):
    client = guest(tmp_path, [server(tmp_path, show_player_names=True)], lambda *a: ONLINE)
    assert client.get("/api/public/servers").json()["servers"][0]["players"]["names"] == ["Alex"]


def test_unexpected_failures_look_like_offline(tmp_path):
    def broken(*_args):
        raise RuntimeError("internal detail")

    client = guest(tmp_path, [server(tmp_path, kind="fabric")], broken, broken)
    response = client.get("/api/public/servers")
    assert response.status_code == 200 and "internal detail" not in response.text
    assert response.json()["servers"][0]["online"] is False


def test_results_are_cached(tmp_path):
    now = [1000.0]
    calls = {"ping": 0, "scan": 0}

    def ping(*_args):
        calls["ping"] += 1
        raise slp.PingError("down")  # offline results are cached too

    def scan(*_args):
        calls["scan"] += 1
        return []

    from fastapi import FastAPI
    app = FastAPI()
    app.include_router(public_router((server(tmp_path, kind="fabric"),), ping, scan,
                                     lambda: now[0]))
    client = TestClient(app)
    for seconds, expected in [(0, (1, 1)), (5, (1, 1)), (13, (2, 1)), (301, (3, 2))]:
        now[0] = 1000.0 + seconds
        client.get("/api/public/servers")
        client.get("/api/public/servers")
        assert (calls["ping"], calls["scan"]) == expected


def test_one_refresh_at_a_time():
    started, release = threading.Event(), threading.Event()
    loads = []
    now = [0.0]

    def load():
        loads.append(1)
        if len(loads) > 1:
            started.set()
            release.wait(5)
        return len(loads)

    cached = Cached(load, 10, lambda: now[0])
    assert cached.get() == 1
    now[0] = 11
    refresher = threading.Thread(target=cached.get)
    refresher.start()
    assert started.wait(5)
    assert cached.get() == 1  # the old value, without waiting or loading again
    release.set()
    refresher.join(5)
    assert cached.get() == 2 and len(loads) == 2


@pytest.mark.parametrize("method, url", [
    ("GET", "/api/session"), ("POST", "/api/login"), ("GET", "/api/status"),
    ("GET", "/api/servers"), ("GET", "/api/logs"), ("GET", "/api/players"),
    ("GET", "/api/files"), ("GET", "/api/files/download?path=server.properties"),
    ("POST", "/api/restart"), ("POST", "/api/console"), ("POST", "/api/files/upload"),
    ("GET", "/login"), ("GET", "/console"), ("GET", "/players"), ("GET", "/files"),
    ("GET", "/edit"), ("GET", "/docs"), ("GET", "/openapi.json"),
])
def test_guest_mode_has_no_admin_routes(tmp_path, method, url):
    client = guest(tmp_path, [server(tmp_path)], lambda *a: ONLINE)
    response = client.request(method, url, json={"password": "x"})
    assert response.status_code == 404 and "set-cookie" not in response.headers


def test_guest_mode_serves_the_page(tmp_path):
    client = guest(tmp_path, [server(tmp_path)], lambda *a: ONLINE)
    home = client.get("/", follow_redirects=False)
    assert home.status_code == 307 and home.headers["location"] == "/guest"
    assert "id=root" in client.get("/guest").text
    assert client.get("/assets/app.js").status_code == 200
    assert client.get("/healthz").text == "ok"
    assert client.post("/api/public/servers").status_code == 405
    headers = client.get("/api/public/servers").headers
    assert "default-src 'self'" in headers["content-security-policy"]
    assert headers["x-content-type-options"] == "nosniff" and "set-cookie" not in headers


def test_guest_mode_needs_no_secrets(monkeypatch):
    for key in ("PANEL_PASSWORD", "PANEL_SECRET_KEY", "SERVERS_FILE"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("RCON_PASSWORD", "must-not-be-read")
    monkeypatch.setenv("GUEST_ONLY", "true")
    settings = Settings.from_env()
    assert settings.guest_only and settings.password == settings.rcon_password == ""
    assert TestClient(create_app(settings)).get("/healthz").status_code == 200


def test_public_data_needs_no_login_on_the_panel_too(tmp_path):
    settings = Settings(password="correct-horse-battery", secret_key="k" * 40)
    client = TestClient(create_app(settings, lambda s: None, ping=lambda *a: ONLINE))
    assert client.get("/api/public/servers").status_code == 200
    assert client.get("/api/status").status_code == 401
