"""Settings, read from environment variables and an optional servers file."""
import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path

SERVER_TYPES = ("paper", "fabric", "vanilla")
NAME = re.compile(r"[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?")
TEXT_KEYS = ("name", "label", "type", "address", "data_dir", "rcon_host",
             "deployment", "pod_selector")
REQUIRED_KEYS = {*TEXT_KEYS, "rcon_port", "service"}
OPTIONAL_KEYS = {"hidden_mods", "show_player_names"}


@dataclass(frozen=True)
class Server:
    """One Minecraft server the panel knows about."""

    name: str
    label: str
    type: str
    address: str
    data_dir: str
    rcon_host: str
    rcon_port: int
    deployment: str
    pod_selector: str
    service_host: str
    service_port: int
    hidden_mods: tuple[str, ...] = ()
    show_player_names: bool = False
    rcon_fallback: str = field(default="", repr=False)

    def current_rcon_password(self) -> str:
        """The password the server is really using.

        The server image can pick a new random RCON password on each start, so the
        file on the shared volume is the source of truth. The fallback is only set
        for a single server configured through environment variables.
        """
        try:
            text = (Path(self.data_dir) / "server.properties").read_text(encoding="utf-8")
        except OSError:
            return self.rcon_fallback
        for line in text.splitlines():
            if line.startswith("rcon.password="):
                value = _unescape(line.split("=", 1)[1])
                return value or self.rcon_fallback
        return self.rcon_fallback


@dataclass
class Settings:
    password: str = field(default="", repr=False)
    secret_key: str = field(default="", repr=False)
    # The next six describe the single server used when `servers` is empty.
    data_dir: str = "/data"
    rcon_host: str = "minecraft-rcon"
    rcon_port: int = 25575
    rcon_password: str = field(default="", repr=False)
    deployment: str = "minecraft"
    pod_selector: str = "app=minecraft"
    namespace: str = "minecraft"
    cookie_secure: bool = False
    max_upload: int = 200 * 1024 * 1024
    max_edit: int = 512 * 1024
    guest_only: bool = False
    servers: tuple[Server, ...] = ()

    def __post_init__(self) -> None:
        if not self.servers:
            self.servers = (Server(
                name="minecraft", label="Minecraft", type="paper", address="",
                data_dir=self.data_dir, rcon_host=self.rcon_host, rcon_port=self.rcon_port,
                deployment=self.deployment, pod_selector=self.pod_selector,
                service_host="minecraft", service_port=25565,
                rcon_fallback=self.rcon_password,
            ),)

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ
        guest_only = env.get("GUEST_ONLY", "false").lower() == "true"
        password = secret = rcon_password = ""
        if not guest_only:
            password = env.get("PANEL_PASSWORD", "")
            secret = env.get("PANEL_SECRET_KEY", "")
            rcon_password = env.get("RCON_PASSWORD", "")
            if len(password) < 12:
                raise RuntimeError("PANEL_PASSWORD must be at least 12 characters")
            if len(secret) < 32:
                raise RuntimeError("PANEL_SECRET_KEY must be at least 32 characters")
        servers_file = env.get("SERVERS_FILE", "")
        return cls(
            password=password,
            secret_key=secret,
            data_dir=env.get("DATA_DIR", cls.data_dir),
            rcon_host=env.get("RCON_HOST", cls.rcon_host),
            rcon_port=int(env.get("RCON_PORT", cls.rcon_port)),
            rcon_password=rcon_password,
            deployment=env.get("MC_DEPLOYMENT", cls.deployment),
            pod_selector=env.get("MC_POD_SELECTOR", cls.pod_selector),
            namespace=env.get("MC_NAMESPACE", cls.namespace),
            cookie_secure=env.get("COOKIE_SECURE", "false").lower() == "true",
            guest_only=guest_only,
            servers=load_servers(servers_file) if servers_file else (),
        )


def load_servers(path: str) -> tuple[Server, ...]:
    """Read and check the servers file. Any mistake stops the start."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise RuntimeError(f"Cannot read the servers file {path}: {exc}") from exc
    entries = data.get("servers") if isinstance(data, dict) and set(data) == {"servers"} else None
    if not isinstance(entries, list) or not entries:
        raise RuntimeError('The servers file must be {"servers": [...]} with at least one server')
    servers = tuple(_server(entry, number) for number, entry in enumerate(entries, 1))
    _check_unique(servers)
    return servers


def _is_port(value) -> bool:
    return type(value) is int and 0 < value < 65536


def _is_text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _server(entry, number: int) -> Server:
    def fail(problem: str):
        raise RuntimeError(f"Server {number} in the servers file: {problem}")

    if not isinstance(entry, dict):
        fail("must be an object")
    if missing := REQUIRED_KEYS - set(entry):
        fail(f"missing {', '.join(sorted(missing))}")
    if unknown := set(entry) - REQUIRED_KEYS - OPTIONAL_KEYS:
        fail(f"unknown key {', '.join(sorted(unknown))}")
    for key in TEXT_KEYS:
        if not _is_text(entry[key]):
            fail(f"{key} must be a non-empty string")
    if not NAME.fullmatch(entry["name"]):
        fail("name must be 1-32 lowercase letters, digits or hyphens")
    if entry["type"] not in SERVER_TYPES:
        fail(f"type must be one of {', '.join(SERVER_TYPES)}")
    if not Path(entry["data_dir"]).anchor:
        fail("data_dir must be an absolute path")
    if not _is_port(entry["rcon_port"]):
        fail("rcon_port must be a port number")
    service = entry["service"]
    if (not isinstance(service, dict) or set(service) != {"host", "port"}
            or not _is_text(service["host"]) or not _is_port(service["port"])):
        fail('service must be {"host": "...", "port": 25565}')
    hidden = entry.get("hidden_mods", [])
    if not isinstance(hidden, list) or not all(_is_text(item) for item in hidden):
        fail("hidden_mods must be a list of strings")
    show_names = entry.get("show_player_names", False)
    if type(show_names) is not bool:
        fail("show_player_names must be true or false")
    return Server(
        **{key: entry[key] for key in TEXT_KEYS},
        rcon_port=entry["rcon_port"],
        service_host=service["host"],
        service_port=service["port"],
        hidden_mods=tuple(hidden),
        show_player_names=show_names,
    )


def _check_unique(servers: tuple[Server, ...]) -> None:
    """Two entries must never lead to the same server."""
    for what, key in (
        ("name", lambda s: s.name),
        ("label", lambda s: s.label),
        ("deployment", lambda s: s.deployment),
        ("pod_selector", lambda s: s.pod_selector),
        ("RCON address", lambda s: (s.rcon_host, s.rcon_port)),
        ("service", lambda s: (s.service_host, s.service_port)),
    ):
        if len({key(server) for server in servers}) != len(servers):
            raise RuntimeError(f"The servers file repeats a {what}")
    folders = [Path(server.data_dir).resolve() for server in servers]
    for index, folder in enumerate(folders):
        for other in folders[index + 1:]:
            if folder.is_relative_to(other) or other.is_relative_to(folder):
                raise RuntimeError("The data_dir folders in the servers file overlap")


def _unescape(value: str) -> str:
    """Undo Java .properties escaping (backslash and \\uXXXX sequences)."""
    def one(match: re.Match) -> str:
        code = match.group(1)
        if code.startswith("u"):
            return chr(int(code[1:], 16))
        return {"t": "\t", "n": "\n", "r": "\r", "f": "\f"}.get(code, code)
    return re.sub(r"\\(u[0-9a-fA-F]{4}|.)", one, value)
