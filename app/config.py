"""Settings, read from environment variables."""
import os
import re
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Settings:
    password: str
    secret_key: str
    data_dir: str = "/data"
    rcon_host: str = "minecraft-rcon"
    rcon_port: int = 25575
    rcon_password: str = field(default="", repr=False)
    namespace: str = "minecraft"
    deployment: str = "minecraft"
    pod_selector: str = "app.kubernetes.io/name=minecraft"
    cookie_secure: bool = False
    max_upload: int = 200 * 1024 * 1024
    max_edit: int = 512 * 1024

    def current_rcon_password(self) -> str:
        """The password the server is really using.

        The server image can pick a new random RCON password on each start, so the
        file on the shared volume is the source of truth. The environment variable
        is only a fallback.
        """
        try:
            text = (Path(self.data_dir) / "server.properties").read_text(encoding="utf-8")
        except OSError:
            return self.rcon_password
        for line in text.splitlines():
            if line.startswith("rcon.password="):
                value = _unescape(line.split("=", 1)[1])
                return value or self.rcon_password
        return self.rcon_password

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ
        password = env.get("PANEL_PASSWORD", "")
        secret = env.get("PANEL_SECRET_KEY", "")
        if len(password) < 12:
            raise RuntimeError("PANEL_PASSWORD must be at least 12 characters")
        if len(secret) < 32:
            raise RuntimeError("PANEL_SECRET_KEY must be at least 32 characters")
        return cls(
            password=password,
            secret_key=secret,
            data_dir=env.get("DATA_DIR", cls.data_dir),
            rcon_host=env.get("RCON_HOST", cls.rcon_host),
            rcon_port=int(env.get("RCON_PORT", cls.rcon_port)),
            rcon_password=env.get("RCON_PASSWORD", ""),
            namespace=env.get("MC_NAMESPACE", cls.namespace),
            deployment=env.get("MC_DEPLOYMENT", cls.deployment),
            pod_selector=env.get("MC_POD_SELECTOR", cls.pod_selector),
            cookie_secure=env.get("COOKIE_SECURE", "false").lower() == "true",
        )


def _unescape(value: str) -> str:
    """Undo Java .properties escaping (backslash and \\uXXXX sequences)."""
    def one(match: re.Match) -> str:
        code = match.group(1)
        if code.startswith("u"):
            return chr(int(code[1:], 16))
        return {"t": "\t", "n": "\n", "r": "\r", "f": "\f"}.get(code, code)
    return re.sub(r"\\(u[0-9a-fA-F]{4}|.)", one, value)
