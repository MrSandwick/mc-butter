"""File access, confined to the server's data directory."""
import os
import shutil
import tempfile
import time
from pathlib import Path

TRASH = ".panel-trash"


class FileError(Exception):
    pass


class Files:
    def __init__(self, root: str):
        self.root = Path(root).resolve()

    def resolve(self, relative: str) -> Path:
        """Turn a user path into a real path; refuse anything outside the root."""
        if "\0" in relative:
            raise FileError("Invalid path")
        path = (self.root / relative.lstrip("/")).resolve()
        if path != self.root and not path.is_relative_to(self.root):
            raise FileError("Path is outside the server folder")
        return path

    def relative(self, path: Path) -> str:
        return "" if path == self.root else path.relative_to(self.root).as_posix()

    def listing(self, relative: str) -> list[dict]:
        folder = self.resolve(relative)
        if not folder.is_dir():
            raise FileError("Folder not found")
        entries = []
        for item in folder.iterdir():
            info = item.lstat()
            is_dir = item.is_dir() and not item.is_symlink()
            entries.append({
                "name": item.name,
                "path": item.relative_to(self.root).as_posix(),
                "is_dir": is_dir,
                "is_link": item.is_symlink(),
                "size": info.st_size,
            })
        return sorted(entries, key=lambda e: (not e["is_dir"], e["name"].lower()))

    def file(self, relative: str) -> Path:
        path = self.resolve(relative)
        if not path.is_file():
            raise FileError("File not found")
        return path

    def read_text(self, relative: str, limit: int) -> str:
        path = self.file(relative)
        if path.stat().st_size > limit:
            raise FileError("File is too large to edit; download it instead")
        data = path.read_bytes()
        if b"\0" in data:
            raise FileError("Binary file; download it instead")
        try:
            return data.decode()
        except UnicodeDecodeError as exc:
            raise FileError("File is not UTF-8 text; download it instead") from exc

    def _atomic_write(self, target: Path, source, limit: int) -> None:
        """Write next to the target, then rename, so a failure leaves no half file."""
        mode = target.stat().st_mode & 0o777 if target.exists() else 0o664
        fd, temp = tempfile.mkstemp(dir=target.parent, prefix=".upload-")
        try:
            written = 0
            with os.fdopen(fd, "wb") as out:
                while chunk := source.read(1024 * 1024):
                    written += len(chunk)
                    if written > limit:
                        raise FileError("File is larger than the upload limit")
                    out.write(chunk)
            os.chmod(temp, mode)
            os.replace(temp, target)
        finally:
            if os.path.exists(temp):
                os.unlink(temp)

    def save(self, relative: str, source, limit: int) -> None:
        target = self.resolve(relative)
        if target == self.root or target.is_dir():
            raise FileError("Target is a folder")
        if not target.parent.is_dir():
            raise FileError("Folder not found")
        self._atomic_write(target, source, limit)

    def upload(self, folder: str, name: str, source, limit: int) -> None:
        if name in ("", ".", "..") or "/" in name or "\\" in name:
            raise FileError("Invalid file name")
        self.save(f"{self.relative(self.resolve(folder))}/{name}", source, limit)

    def trash(self, relative: str) -> None:
        """Move to a trash folder instead of deleting."""
        # Resolve the parent only, so deleting a symlink removes the link itself.
        raw = Path(relative.strip("/"))
        if raw.name in ("", "..", TRASH):
            raise FileError("This item cannot be deleted")
        target = self.resolve(raw.parent.as_posix()) / raw.name
        if not (target.exists() or target.is_symlink()):
            raise FileError("File not found")
        bin_dir = self.root / TRASH / str(time.time_ns())
        if bin_dir.parent.is_symlink():
            raise FileError("Trash folder is not safe to use")
        bin_dir.mkdir(parents=True)
        shutil.move(str(target), str(bin_dir / raw.name))
