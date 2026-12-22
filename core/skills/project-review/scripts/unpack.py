"""Unpacks an untrusted archive into a new, empty folder, or refuses the whole archive.

    python -I unpack.py <archive> <new folder> <listing file>

Every entry is listed (into <listing file>) and checked before the first file is written. Only regular files are
written, each opened as new: no link, device or permission bit from the archive reaches the disk.
Refused: an absolute path, "..", a link that points outside, a device, a password, too many or too large entries,
a suspicious compression ratio. Skipped and reported: links that stay inside, names Windows cannot hold, names that
differ only in letter case.
Prints one JSON line. Exit codes: 0 unpacked, 3 refused, 2 not readable as an archive.
"""
import bz2
import gzip
import json
import lzma
import os
import posixpath
import re
import stat
import sys
import tarfile
import zipfile

MAX_BYTES = 2 * 1024**3
MAX_ENTRIES = 200_000
MAX_RATIO = 200
RATIO_FROM = 10 * 1024**2  # small files may compress very well
MAX_READ = 64 * 1024**2  # a tar header that asks for more in one read is hostile
RESERVED = re.compile(r"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", re.I)


class Refused(Exception):
    pass


class Capped:
    """A tar stream whose single reads are limited (a pax header names its own size)."""

    def __init__(self, f):
        self.f, self.seek, self.tell, self.close = f, f.seek, f.tell, f.close

    def read(self, n=-1):
        if n < 0 or n > MAX_READ:
            raise Refused("a header asks for an oversized read")
        return self.f.read(n)


def clean(name):
    """The entry's path with forward slashes, or Refused."""
    p = name.replace("\\", "/")
    if any(ord(c) < 32 for c in p):
        raise Refused(f"control character in the name {name!r}")
    if p.startswith("/") or re.match(r"^[A-Za-z]:", p):
        raise Refused(f"absolute path {name!r}")
    parts = [x for x in p.split("/") if x not in ("", ".")]
    if ".." in parts:
        raise Refused(f"path with '..' {name!r}")
    return "/".join(parts)


def check_link(path, target, base):
    t = target.replace("\\", "/")
    full = posixpath.normpath(posixpath.join(base, t))
    if t.startswith("/") or re.match(r"^[A-Za-z]:", t) or full == ".." or full.startswith("../"):
        raise Refused(f"link {path!r} points outside, to {target!r}")


def unwritable(path):
    return any(re.search(r'[<>:"|?*]|[. ]$', x) or RESERVED.match(x) for x in path.split("/"))


def zip_entries(z):
    for i in z.infolist():
        mode = i.external_attr >> 16
        path = clean(i.orig_filename)
        if i.flag_bits & 1:
            raise Refused("password-protected")
        if i.file_size > RATIO_FROM and i.file_size > MAX_RATIO * max(i.compress_size, 1):
            raise Refused(f"suspicious compression ratio at {path!r}")
        if stat.S_ISLNK(mode):
            if i.file_size > 4096:
                raise Refused(f"link {path!r} with an oversized target")
            check_link(path, z.read(i).decode("utf-8", "replace"), posixpath.dirname(path))
            yield path, "link", 0, i
        elif stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR):
            raise Refused(f"special file {path!r}")
        else:
            yield path, "dir" if i.is_dir() else "file", i.file_size, i


def tar_entries(t):
    for m in t:
        path = clean(m.name)
        if m.issym() or m.islnk():
            check_link(path, m.linkname, posixpath.dirname(path) if m.issym() else "")
            yield path, "link", 0, m
        elif m.isdir():
            yield path, "dir", 0, m
        elif m.isreg() and not m.issparse():
            yield path, "file", m.size, m
        else:
            raise Refused(f"special file {path!r}")


def long_path(p):
    p = os.path.abspath(p)
    return "\\\\?\\" + p if os.name == "nt" else p


def main(archive, dest, listing):
    packed = os.path.getsize(archive)
    low = archive.lower()
    if low.endswith(".zip"):
        box = zipfile.ZipFile(archive)
        entries, opener = zip_entries(box), box.open
    else:
        kinds = ((r"\.(tgz|tar\.gz)$", gzip.open), (r"\.(tbz2?|tar\.bz2)$", bz2.open), (r"\.(txz|tar\.xz)$", lzma.open), (r"\.tar$", open))
        how = next((o for rx, o in kinds if re.search(rx, low)), None)
        if not how:
            raise ValueError("not a .zip or .tar(.gz|.bz2|.xz) file")
        box = tarfile.open(fileobj=Capped(how(archive, "rb")), mode="r:")
        entries, opener = tar_entries(box), box.extractfile

    total, files, skipped, seen = 0, [], [], set()
    with open(listing, "x", encoding="utf-8", newline="\n") as out:
        for n, (path, kind, size, entry) in enumerate(entries, 1):
            total += size
            out.write(f"{kind}\t{size}\t{path}\n")
            if n > MAX_ENTRIES:
                raise Refused(f"more than {MAX_ENTRIES} entries")
            if total > MAX_BYTES or (total > RATIO_FROM and total > MAX_RATIO * packed):
                raise Refused(f"suspicious size: over {total} bytes from a file of {packed}")
            if kind == "link":
                skipped.append([path, "link"])
            elif kind == "file" and unwritable(path):
                skipped.append([path, "name not valid on Windows"])
            elif kind == "file" and path.casefold() in seen:
                skipped.append([path, "same name as another file"])
            elif kind == "file":
                seen.add(path.casefold())
                files.append((path, size, entry))

    os.mkdir(dest)
    root = long_path(dest)
    for path, size, entry in files:
        target = os.path.join(root, *path.split("/"))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        left = size
        with opener(entry) as src, open(target, "xb") as out:
            while left > 0:
                chunk = src.read(min(left, 1 << 20))
                if not chunk:
                    raise ValueError(f"{path!r} is shorter than the archive says")
                out.write(chunk)
                left -= len(chunk)
    return {"ok": True, "files": len(files), "bytes": total, "skipped": skipped}


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit("usage: python -I unpack.py <archive> <new folder> <listing file>")
    try:
        result, code = main(*sys.argv[1:]), 0
    except Refused as e:
        result, code = {"ok": False, "refused": str(e)}, 3
    except Exception as e:  # a broken archive raises many types; none may look like success
        result, code = {"ok": False, "error": f"{type(e).__name__}: {e}"}, 2
    print(json.dumps(result))
    sys.exit(code)
