"""Names and versions of the Fabric mods in a server's data folder.

Jars are read in place: nothing is unpacked to disk. Only the fabric.mod.json at
the top of each jar is read, so libraries packed inside a jar are not listed.
"""
import json
import logging
import stat
import zipfile
from pathlib import Path

from .slp import clean

MAX_JARS = 300
MAX_JAR_BYTES = 200 * 1024 * 1024
MAX_INDEX_BYTES = 4 * 1024 * 1024  # the zip's list of entries, held in memory
MAX_METADATA_BYTES = 128 * 1024
log = logging.getLogger("uvicorn.error")


def _metadata(jar: Path) -> dict:
    with jar.open("rb") as stream:
        # ZipFile loads the whole entry list when it opens, so check its size first.
        end = zipfile._EndRecData(stream)
        if not end or end[zipfile._ECD_SIZE] > MAX_INDEX_BYTES:
            raise ValueError("not a zip file, or it lists too many entries")
        with zipfile.ZipFile(stream) as archive:
            info = archive.getinfo("fabric.mod.json")
            if info.file_size > MAX_METADATA_BYTES:
                raise ValueError("fabric.mod.json is too large")
            # The declared size can lie, so the read is bounded too.
            with archive.open(info) as entry:
                raw = entry.read(MAX_METADATA_BYTES + 1)
    if len(raw) > MAX_METADATA_BYTES:
        raise ValueError("fabric.mod.json is too large")
    # Some mods have raw line breaks inside strings, which strict JSON refuses.
    data = json.loads(raw.decode("utf-8-sig"), strict=False)
    if not isinstance(data, dict):
        raise ValueError("fabric.mod.json is not an object")
    return data


def _text(value, fallback: str) -> str:
    return (clean(value, 80) if isinstance(value, str) else "") or fallback


def scan(data_dir: str, hidden: tuple[str, ...] = ()) -> list[dict]:
    """[{"name", "version"}] for the jars in mods/, without the hidden ones."""
    skip = {item.lower() for item in hidden}
    found = []
    try:
        jars = sorted(Path(data_dir, "mods").glob("*.jar"))[:MAX_JARS]
    except OSError:
        return []
    for jar in jars:
        meta: dict = {}
        try:
            info = jar.lstat()
            if not stat.S_ISREG(info.st_mode):
                continue  # a link could point anywhere
            if info.st_size <= MAX_JAR_BYTES:
                meta = _metadata(jar)
        except Exception as exc:  # one broken jar must not hide the others
            log.warning("Cannot read mod details from %s: %s", jar.name, exc)
        mod_id = _text(meta.get("id"), jar.stem)
        name = _text(meta.get("name"), mod_id)
        if {mod_id.lower(), name.lower()} & skip:
            continue
        # Without metadata, a hidden mod is still recognised by the start of its file name.
        if not meta and any(jar.stem.lower().startswith(item) for item in skip):
            continue
        found.append({"name": name, "version": _text(meta.get("version"), "")})
    return sorted(found, key=lambda mod: mod["name"].lower())
