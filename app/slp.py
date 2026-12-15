"""Minecraft Server List Ping: the status request a game client sends for its server list."""
import json
import re
import socket
import struct
import time

# A status reply carries the server icon, so it is much bigger than the text alone.
MAX_REPLY = 256 * 1024
MAX_SAMPLE = 100
PLAYER = re.compile(r"[A-Za-z0-9_]{1,16}")


class PingError(Exception):
    pass


def _varint(value: int) -> bytes:
    value &= 0xFFFFFFFF
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        out.append(byte | (0x80 if value else 0))
        if not value:
            return bytes(out)


def _packet(body: bytes) -> bytes:
    return _varint(len(body)) + body


def _read_varint(read) -> int:
    result = 0
    for position in range(5):
        byte = read(1)[0]
        result |= (byte & 0x7F) << (7 * position)
        if not byte & 0x80:
            return result
    raise PingError("Number is too long")


def _exchange(host: str, port: int, timeout: float) -> bytes:
    deadline = time.monotonic() + timeout
    with socket.create_connection((host, port), timeout=timeout) as sock:
        def read(size: int) -> bytes:
            data = bytearray()
            while len(data) < size:
                # One limit for the whole reply, so a server cannot trickle bytes forever.
                left = deadline - time.monotonic()
                if left <= 0:
                    raise PingError("Timed out")
                sock.settimeout(left)
                chunk = sock.recv(size - len(data))
                if not chunk:
                    raise PingError("Server closed the connection")
                data += chunk
            return bytes(data)

        name = host.encode("idna")
        # Packet 0: protocol version (-1 = any), address, port, next state 1 = status.
        handshake = (_varint(0) + _varint(-1) + _varint(len(name)) + name
                     + struct.pack(">H", port) + _varint(1))
        sock.sendall(_packet(handshake) + _packet(_varint(0)))
        length = _read_varint(read)
        if not 0 < length <= MAX_REPLY:
            raise PingError("Reply has an unreasonable size")
        return read(length)


def _plain(component, depth: int = 0) -> str:
    """The text of a chat component, which is a string, a list or a nested object."""
    if depth > 20:
        return ""
    if isinstance(component, str):
        return component
    if isinstance(component, list):
        return "".join(_plain(item, depth + 1) for item in component)
    if isinstance(component, dict):
        return _plain(component.get("text", ""), depth + 1) + _plain(
            component.get("extra", []), depth + 1)
    return ""


def clean(text: str, limit: int) -> str:
    """Drop colour codes and control characters, then cut to length."""
    text = re.sub("§.", "", text)
    return "".join(c for c in text if c == "\n" or c.isprintable()).strip()[:limit]


def _count(value) -> int:
    if type(value) is not int or not 0 <= value <= 1_000_000:
        raise PingError("Invalid player count")
    return value


def parse(payload: bytes) -> dict:
    position = 0

    def read(size: int) -> bytes:
        nonlocal position
        chunk = payload[position:position + size]
        if len(chunk) != size:
            raise PingError("Reply is cut short")
        position += size
        return chunk

    if _read_varint(read) != 0:
        raise PingError("Unexpected reply")
    text = read(_read_varint(read))
    try:
        data = json.loads(text.decode())
        players = data["players"]
        sample = players.get("sample") or []
        names = [p["name"] for p in sample[:MAX_SAMPLE]
                 if isinstance(p, dict) and isinstance(p.get("name"), str)]
        return {
            "version": clean(str(data["version"]["name"]), 64),
            "motd": clean(_plain(data.get("description", "")), 256),
            "online": _count(players["online"]),
            "max": _count(players["max"]),
            # Plugins put advertising lines here; keep only real player names.
            "names": [name for name in names if PLAYER.fullmatch(name)],
        }
    except (ValueError, KeyError, TypeError, AttributeError, RecursionError) as exc:
        raise PingError("Invalid status reply") from exc


def ping(host: str, port: int, timeout: float = 3.0) -> dict:
    try:
        return parse(_exchange(host, port, timeout))
    except (OSError, UnicodeError) as exc:
        raise PingError(f"Cannot reach the server: {exc}") from exc
