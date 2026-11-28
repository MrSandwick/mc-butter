"""Minimal client for the Source RCON protocol as Minecraft implements it."""
import re
import socket
import struct

AUTH, COMMAND, SENTINEL = 3, 2, 100
MAX_COMMAND_BYTES = 1400


class RconError(Exception):
    pass


def _send(sock: socket.socket, request_id: int, kind: int, body: str) -> None:
    payload = struct.pack("<ii", request_id, kind) + body.encode() + b"\0\0"
    sock.sendall(struct.pack("<i", len(payload)) + payload)


def _read_exact(sock: socket.socket, size: int) -> bytes:
    data = b""
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk:
            raise RconError("Server closed the connection")
        data += chunk
    return data


def _receive(sock: socket.socket) -> tuple[int, bytes]:
    (length,) = struct.unpack("<i", _read_exact(sock, 4))
    if not 10 <= length <= 8192:
        raise RconError("Invalid packet from server")
    data = _read_exact(sock, length)
    return struct.unpack("<i", data[:4])[0], data[8:-2]


def run(host: str, port: int, password: str, command: str, timeout: float = 5.0) -> str:
    if len(command.encode()) > MAX_COMMAND_BYTES or "\0" in command:
        raise RconError("Command is too long or contains invalid characters")
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            _send(sock, 1, AUTH, password)
            if _receive(sock)[0] != 1:
                raise RconError("RCON password rejected")
            _send(sock, 2, COMMAND, command)
            parts = [_receive(sock)[1]]
            # Long replies span several packets. A second request, sent only after
            # the first reply arrives, marks where the reply ends.
            _send(sock, 3, SENTINEL, "")
            while True:
                request_id, body = _receive(sock)
                if request_id == 3:
                    break
                parts.append(body)
    except OSError as exc:
        raise RconError(f"Cannot reach the server console: {exc}") from exc
    text = b"".join(parts).decode(errors="replace")
    return re.sub("§.", "", text)  # strip Minecraft colour codes
