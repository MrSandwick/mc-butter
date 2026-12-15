"""Several servers: the config file, selecting one, and keeping them apart."""
import json

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, load_servers
from app.main import create_app

PASSWORD = "correct-horse-battery"


def entry(tmp_path, name, /, **changes):
    fabric = name != "minecraft"
    return {
        "name": name,
        "label": name.title(),
        "type": "fabric" if fabric else "paper",
        "address": f"mc.example.com:{25566 if fabric else 25565}",
        "data_dir": str(tmp_path / name),
        "rcon_host": f"{name}-rcon",
        "rcon_port": 25575,
        "deployment": name,
        "pod_selector": f"app={name}",
        "service": {"host": name, "port": 25565},
        **changes,
    }


def write_config(tmp_path, entries):
    path = tmp_path / "servers.json"
    path.write_text(json.dumps({"servers": entries}))
    return str(path)


class Kube:
    def __init__(self, server):
        self.name = server.name
        self.restarted = 0
        self.asked = 0

    def status(self):
        self.asked += 1
        return {"desired": 1, "ready": 1, "pods": [
            {"name": f"{self.name}-pod", "phase": "Running", "ready": True, "restarts": 0}]}

    def restart(self):
        self.restarted += 1

    def logs(self):
        self.asked += 1
        return f"log of {self.name}"


class Env:
    def __init__(self, tmp_path):
        self.roots = {}
        for name in ("minecraft", "minecraft-fabric"):
            root = self.roots[name] = tmp_path / name
            root.mkdir()
            (root / "server.properties").write_bytes(f"motd={name}\nrcon.password=pw-{name}\n".encode())
            (root / "whitelist.json").write_text(json.dumps([{"name": f"{name[-6:]}_fan"}]))
        servers = load_servers(write_config(
            tmp_path, [entry(tmp_path, "minecraft"), entry(tmp_path, "minecraft-fabric")]))
        self.kubes = {}
        self.sent = []
        settings = Settings(password=PASSWORD, secret_key="k" * 40, servers=servers)
        app = create_app(settings, lambda server: self.kubes.setdefault(server.name, Kube(server)),
                         lambda *call: self.sent.append(call) or "ok", dist=tmp_path / "dist")
        self.client = TestClient(app)
        token = self.client.post("/api/login", json={"password": PASSWORD}).json()["csrf"]
        self.client.headers["X-CSRF-Token"] = token

    def snapshot(self, name):
        root = self.roots[name]
        return {p.relative_to(root).as_posix(): p.read_bytes()
                for p in root.rglob("*") if p.is_file()}


@pytest.fixture
def env(tmp_path):
    return Env(tmp_path)


def test_server_list(env):
    assert env.client.get("/api/servers").json() == {"servers": [
        {"name": "minecraft", "label": "Minecraft", "type": "paper"},
        {"name": "minecraft-fabric", "label": "Minecraft-Fabric", "type": "fabric"}]}


@pytest.mark.parametrize("query, name", [
    ({}, "minecraft"), ({"server": "minecraft"}, "minecraft"),
    ({"server": "minecraft-fabric"}, "minecraft-fabric")])
def test_each_request_reaches_only_its_server(env, query, name):
    client = env.client
    other = "minecraft-fabric" if name == "minecraft" else "minecraft"
    before = env.snapshot(other)

    assert client.get("/api/status", params=query).json()["pods"][0]["name"] == f"{name}-pod"
    assert client.get("/api/logs", params=query).text == f"log of {name}"
    assert client.get("/api/players", params=query).json()["whitelist"] == [f"{name[-6:]}_fan"]
    assert client.post("/api/console", params=query, json={"command": "list"}).status_code == 200
    assert client.post("/api/players", params=query,
                       json={"action": "op", "name": "Alex"}).status_code == 200
    assert client.post("/api/restart", params=query).status_code == 200
    # RCON: this server's host and the password from its own server.properties.
    assert {call[:3] for call in env.sent} == {(f"{name}-rcon", 25575, f"pw-{name}")}
    assert env.kubes[name].restarted == 1
    assert env.kubes[other].restarted == 0 and env.kubes[other].asked == 0

    content = client.get("/api/files/content", params={**query, "path": "server.properties"})
    assert f"motd={name}\n" in content.json()["content"]
    download = client.get("/api/files/download", params={**query, "path": "server.properties"})
    assert f"motd={name}\n" in download.text
    assert client.post("/api/files/upload", params=query,
                       files={"upload": ("new.jar", b"abc")}).status_code == 200
    assert client.post("/api/files/content", params=query,
                       json={"path": "whitelist.json", "content": "[]"}).status_code == 200
    assert client.post("/api/files/trash", params=query,
                       json={"path": "server.properties"}).status_code == 200
    assert (env.roots[name] / "new.jar").read_bytes() == b"abc"
    assert not (env.roots[name] / "server.properties").exists()
    assert env.snapshot(other) == before


@pytest.mark.parametrize("name", ["nope", "", "Minecraft", "../minecraft"])
def test_unknown_server(env, name):
    client, query = env.client, {"server": name}
    for url in ("/api/status", "/api/logs", "/api/players", "/api/files",
                "/api/files/content?path=server.properties",
                "/api/files/download?path=server.properties"):
        separator = "&" if "?" in url else "?"
        response = client.get(f"{url}{separator}server={name}")
        assert response.status_code == 404 and response.json() == {"detail": "Unknown server."}
    bodies = {"/api/restart": None, "/api/console": {"command": "stop"},
              "/api/players": {"action": "op", "name": "Alex"},
              "/api/files/content": {"path": "server.properties", "content": "x"},
              "/api/files/trash": {"path": "server.properties"}}
    for url, body in bodies.items():
        assert client.post(url, params=query, json=body).status_code == 404
    assert client.post("/api/files/upload", params=query,
                       files={"upload": ("x.jar", b"a")}).status_code == 404
    assert env.sent == [] and all(k.restarted == 0 for k in env.kubes.values())
    assert not list(env.roots["minecraft"].glob("x.jar"))


def test_unknown_server_is_not_revealed_without_login(env):
    env.client.cookies.clear()
    assert env.client.get("/api/status?server=nope").status_code == 401
    assert env.client.get("/api/servers").status_code == 401


@pytest.mark.parametrize("path", ["../minecraft/server.properties",
                                  "a/../../minecraft/server.properties"])
def test_one_server_cannot_reach_the_others_files(env, path):
    client, query = env.client, {"server": "minecraft-fabric"}
    before = env.snapshot("minecraft")
    for url in ("/api/files", "/api/files/content", "/api/files/download"):
        assert client.get(url, params={**query, "path": path}).status_code == 400
    assert client.post("/api/files/content", params=query,
                       json={"path": path, "content": "x"}).status_code == 400
    assert client.post("/api/files/trash", params=query, json={"path": path}).status_code == 400
    assert client.post("/api/files/upload", params=query, data={"path": "../minecraft"},
                       files={"upload": ("x.jar", b"a")}).status_code == 400
    assert client.post("/api/files/upload", params=query,
                       files={"upload": ("../minecraft/x.jar", b"a")}).status_code == 400
    assert env.snapshot("minecraft") == before


def test_link_into_the_other_server_is_refused(env):
    try:
        (env.roots["minecraft-fabric"] / "other").symlink_to(
            env.roots["minecraft"], target_is_directory=True)
    except OSError:
        pytest.skip("This system does not allow creating symlinks")
    response = env.client.get("/api/files/content", params={
        "server": "minecraft-fabric", "path": "other/server.properties"})
    assert response.status_code == 400


def test_environment_password_is_not_used_with_a_servers_file(tmp_path, monkeypatch):
    monkeypatch.setenv("PANEL_PASSWORD", PASSWORD)
    monkeypatch.setenv("PANEL_SECRET_KEY", "k" * 40)
    monkeypatch.setenv("RCON_PASSWORD", "shared")
    monkeypatch.setenv("SERVERS_FILE", write_config(tmp_path, [entry(tmp_path, "minecraft")]))
    assert Settings.from_env().servers[0].current_rcon_password() == ""


def test_single_server_from_environment(monkeypatch):
    for key in ("SERVERS_FILE", "MC_POD_SELECTOR", "MC_DEPLOYMENT", "GUEST_ONLY"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("PANEL_PASSWORD", PASSWORD)
    monkeypatch.setenv("PANEL_SECRET_KEY", "k" * 40)
    (server,) = Settings.from_env().servers
    assert (server.name, server.deployment, server.pod_selector) == (
        "minecraft", "minecraft", "app=minecraft")


@pytest.mark.parametrize("changes, message", [
    ({"name": "Bad Name"}, "name must be"),
    ({"type": "forge"}, "type must be"),
    ({"label": ""}, "label must be"),
    ({"data_dir": "relative/folder"}, "absolute"),
    ({"rcon_port": "25575"}, "rcon_port"),
    ({"rcon_port": True}, "rcon_port"),
    ({"service": {"host": "x"}}, "service must be"),
    ({"hidden_mods": "easyauth"}, "hidden_mods"),
    ({"show_player_names": "yes"}, "show_player_names"),
    ({"rcon_password": "nope"}, "unknown key"),
])
def test_invalid_entry_stops_the_start(tmp_path, changes, message):
    with pytest.raises(RuntimeError, match=message):
        load_servers(write_config(tmp_path, [entry(tmp_path, "minecraft", **changes)]))


@pytest.mark.parametrize("key", ["name", "label", "type", "address", "data_dir", "rcon_host",
                                 "rcon_port", "deployment", "pod_selector", "service"])
def test_missing_key_stops_the_start(tmp_path, key):
    server = entry(tmp_path, "minecraft")
    del server[key]
    with pytest.raises(RuntimeError, match=f"missing {key}"):
        load_servers(write_config(tmp_path, [server]))


@pytest.mark.parametrize("key", ["name", "label", "data_dir", "deployment", "pod_selector",
                                 "rcon_host", "service"])
def test_two_servers_may_not_share(tmp_path, key):
    first = entry(tmp_path, "minecraft")
    second = entry(tmp_path, "minecraft-fabric", **{key: first[key]})
    with pytest.raises(RuntimeError, match="repeats|overlap"):
        load_servers(write_config(tmp_path, [first, second]))


def test_data_folders_may_not_be_nested(tmp_path):
    first = entry(tmp_path, "minecraft")
    second = entry(tmp_path, "minecraft-fabric", data_dir=str(tmp_path / "minecraft" / "mods"))
    with pytest.raises(RuntimeError, match="overlap"):
        load_servers(write_config(tmp_path, [first, second]))


@pytest.mark.parametrize("text", ["", "not json", "[]", "{}", '{"servers": []}',
                                  '{"servers": [1]}', '{"servers": {}, "x": 1}'])
def test_broken_file_stops_the_start(tmp_path, text):
    path = tmp_path / "servers.json"
    path.write_text(text)
    with pytest.raises(RuntimeError):
        load_servers(str(path))
    with pytest.raises(RuntimeError):
        load_servers(str(tmp_path / "absent.json"))
