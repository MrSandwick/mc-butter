"""What anyone may see without logging in. No RCON and no Kubernetes."""
import logging
import threading
import time

from fastapi import APIRouter

from . import mods, slp
from .config import Server

PING_TTL = 12
MOD_TTL = 300
log = logging.getLogger("uvicorn.error")


class Cached:
    """Keeps one result for a while. Only one caller at a time refreshes it."""

    def __init__(self, load, ttl: float, clock=time.monotonic):
        self.load, self.ttl, self.clock = load, ttl, clock
        self.lock = threading.Lock()
        self.entry: tuple[float, object] | None = None  # (expires, value)

    def get(self):
        entry = self.entry
        if entry and self.clock() < entry[0]:
            return entry[1]
        # While someone else refreshes, an old answer beats waiting.
        if not self.lock.acquire(blocking=entry is None):
            return entry[1]
        try:
            if not self.entry or self.clock() >= self.entry[0]:
                value = self.load()
                self.entry = (self.clock() + self.ttl, value)
            return self.entry[1]
        finally:
            self.lock.release()


def _status(server: Server, ping):
    def load():
        try:
            return ping(server.service_host, server.service_port)
        except slp.PingError:
            return None  # offline, which is a normal answer here
        except Exception:
            log.exception("Status ping for %s failed", server.name)
            return None
    return load


def _mods(server: Server, scan):
    def load():
        if server.type != "fabric":
            return []
        try:
            return scan(server.data_dir, server.hidden_mods)
        except Exception:
            log.exception("Mod scan for %s failed", server.name)
            return []
    return load


def _describe(server: Server, status: dict | None, mod_list: list[dict]) -> dict:
    """Built field by field: whatever is not named here never leaves the panel."""
    return {
        "name": server.label,
        "type": server.type,
        "address": server.address,
        "modded": bool(mod_list),
        "mods": [{"name": mod["name"], "version": mod["version"]} for mod in mod_list],
        "online": status is not None,
        "version": status["version"] if status else None,
        "motd": status["motd"] if status else None,
        "players": {
            "online": status["online"],
            "max": status["max"],
            "names": list(status["names"]) if server.show_player_names else [],
        } if status else None,
    }


def public_router(servers: tuple[Server, ...], ping=slp.ping, scan=mods.scan,
                  clock=time.monotonic) -> APIRouter:
    router = APIRouter(prefix="/api/public")
    cached = [(server,
               Cached(_status(server, ping), PING_TTL, clock),
               Cached(_mods(server, scan), MOD_TTL, clock)) for server in servers]

    @router.get("/servers")
    def servers_status():
        return {"servers": [_describe(server, status.get(), mod_list.get())
                            for server, status, mod_list in cached]}

    return router
