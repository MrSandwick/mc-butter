"""Settings, read from environment variables."""
import os
from dataclasses import dataclass, field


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
