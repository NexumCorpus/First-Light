"""Find candidate cuts on a short local constant-rate MP4. No Python packages.

Requires Python 3.10+, ffmpeg and ffprobe on PATH. Use files you trust.
Run with --help. Only --notes creates a file, and only at a new path.
"""
import argparse
from fractions import Fraction
import hashlib
import json
import math
import os
from pathlib import Path
import re
from statistics import median
import subprocess
import sys
from typing import BinaryIO, Sequence

# Same format as src/print-identity.js and src/notes.js.
SCHEME = "fl-tree-sha256-v1"
CHUNK_BYTES = 4 * 1024**2
MAX_BYTES = 64 * 1024**3
MAX_NOTES = 4 * 1024**2
MAX_SHOTS = 5000
RATES = (12, 15, "24000/1001", 24, 25, "30000/1001", 30, 48, 50, "60000/1001", 60, 120)
_MEDIA = re.compile(rf"{SCHEME}:{CHUNK_BYTES}:([1-9][0-9]{{0,10}}):[0-9a-f]{{64}}")


def fingerprint(stream: BinaryIO) -> str:
    """Hash a whole stable, seekable binary stream. Leave it open at its original offset."""
    pos = stream.tell()
    try:
        size = stream.seek(0, 2)
        if not 0 <= size <= MAX_BYTES:
            raise ValueError("File exceeds 64 GiB.")
        stream.seek(0)
        if stream.read(0) != b"":
            raise TypeError("Expected a binary stream.")
        prefix = f"{SCHEME}:{CHUNK_BYTES}:{size}:"
        root = hashlib.sha256(prefix.encode("ascii"))
        for offset in range(0, size, CHUNK_BYTES):
            leaf = hashlib.sha256()
            left = min(CHUNK_BYTES, size - offset)
            while left:
                block = stream.read(left)
                if not block or len(block) > left:
                    raise ValueError("Unexpected read length during fingerprinting.")
                leaf.update(block)
                left -= len(block)
                del block
            root.update(leaf.digest())
        if stream.read(1) != b"":
            raise ValueError("File grew during fingerprinting.")
        return prefix + root.hexdigest()
    finally:
        stream.seek(pos)


def _hz(fps):
    if type(fps) not in (int, str) or fps not in RATES:
        raise ValueError("Unsupported First Light frame rate.")
    if isinstance(fps, int):
        return fps
    n, d = map(int, fps.split("/"))
    return n / d


def frame_count(seconds: float, fps: int | str) -> int:
    """Mirror the player's Math.round(duration * rate) using its reported duration."""
    if isinstance(seconds, bool) or not math.isfinite(seconds) or seconds <= 0:
        raise ValueError("Expected a finite positive duration in seconds.")
    frames = float(seconds) * _hz(fps)
    if not math.isfinite(frames):
        raise ValueError("Frame count overflow.")
    whole = math.floor(frames)
    return whole + int(frames - whole >= 0.5)


def make_notes(media: str, fps: int | str, end: int, starts: Sequence[int] = (0,)) -> dict:
    """Build an empty video project. Starts include frame zero. End is exclusive."""
    match = _MEDIA.fullmatch(media) if isinstance(media, str) else None
    if not match or int(match[1]) > MAX_BYTES:
        raise ValueError("Expected a nonempty video fingerprint up to 64 GiB.")
    if type(end) is not int or not 1 <= end <= math.ceil(_hz(fps) * 43200):
        raise ValueError("Expected a positive frame count within twelve hours.")
    if (not isinstance(starts, Sequence) or isinstance(starts, (str, bytes, bytearray, memoryview))
            or not 1 <= len(starts) <= MAX_SHOTS):
        raise ValueError("Expected 1 to 5,000 shot starts.")
    cuts = list(starts)
    if cuts[0] != 0 or any(type(n) is not int or n >= end or (i and n <= cuts[i - 1])
                           for i, n in enumerate(cuts)):
        raise ValueError("Use increasing whole frames starting at zero and below end.")
    film = {"kind": "video", "name": "My video", "source": "local/1", "fps": fps,
            "end": end, "starts": cuts, "movements": [[1, "Local video"]], "media": media}
    return {"schema": "first-light.notes/1", "film": film, "marks": []}


def _validated(doc):
    film = doc.get("film") if isinstance(doc, dict) else None
    if not isinstance(film, dict) or not isinstance(film.get("starts"), list):
        raise ValueError("Expected a local video project.")
    expected = make_notes(film.get("media"), film.get("fps"), film.get("end"), film["starts"])
    # JSON comparison keeps true distinct from 1, including inside movements.
    if json.dumps(doc, sort_keys=True, allow_nan=False) != json.dumps(expected, sort_keys=True):
        raise ValueError("Only exact local video projects with empty marks are supported.")
    return expected


def encode_notes(doc: dict) -> bytes:
    """Validate and serialize in the same key order and indentation as Review.encode."""
    return json.dumps(_validated(doc), indent=2).encode("utf-8")


def _unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Repeated notes field.")
    return obj


def decode_notes(data: bytes) -> dict:
    """Accept only an empty local project. Never silently discard annotations."""
    if not isinstance(data, (bytes, bytearray)) or len(data) > MAX_NOTES:
        raise ValueError("Expected at most 4 MiB of UTF-8 notes.")
    return _validated(json.loads(data.decode("utf-8-sig"), object_pairs_hook=_unique))


Y = 24 * 16
SAMPLE = Y * 3 // 2


def change(a: bytes, b: bytes) -> float:
    """Mean luma difference plus the average of the two chroma differences."""
    return (sum(abs(x - y) for x, y in zip(a[:Y], b[:Y]))
            + 2 * sum(abs(x - y) for x, y in zip(a[Y:], b[Y:]))) / Y


def candidates(pictures, *, limit=4999):
    """Return suggested incoming frames and single-frame returns for review."""
    # 1..n-1 index transitions. Reuse the input bytes only long enough
    # to compare frames on the two sides of a possible one-frame insert.
    delta = [0.0]
    skip = set()
    back, prev = None, None
    for i, frame in enumerate(pictures):
        if len(frame) != SAMPLE:
            raise ValueError("Partial image sample.")
        if prev is not None:
            delta.append(change(prev, frame))
        if i >= 2 and min(delta[-2:]) >= 12:
            if change(back, frame) <= .28 * min(delta[-2:]):
                skip.update((i - 1, i))
        back, prev = prev, frame
    if prev is None:
        raise ValueError("No pictures decoded.")

    picks = []
    for i in range(1, len(delta)):
        value = delta[i]
        if value < 12 or i in skip:
            continue
        nearby = delta[max(1, i-4):i] + delta[i+1:i+5]
        floor = median(nearby) if nearby else 0.0
        peak = max(delta[i-1], delta[i+1] if i+1 < len(delta) else 0.0)
        if value < max(1.8 * floor, floor + 9, peak * 1.5):
            continue
        picks.append(i)
        if len(picks) > limit:
            raise ValueError("Too many shot candidates for one notebook.")
    return picks, sorted(skip)


MAX_FRAMES = 120_000
MAX_SECONDS = 1800
MAX_SOURCE = 8 * 1024**3
# Force a movie demuxer. Do not expand playlists or external media references.
MOVIE = ["-v", "error", "-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0"]


def local(path: Path, *, output=False) -> Path:
    def check(name):
        if str(name).replace("\\", "/").startswith("//") or ":" in str(name)[len(name.drive):]:
            raise ValueError("Use a local file path.")
    check(path)
    if output:
        if path.suffix.lower() != ".json":
            raise ValueError("Use a new .json file for the notes.")
        # Keep the last component literal. Even a dangling symlink counts as taken.
        resolved = path.parent.resolve(strict=True) / path.name
        check(resolved)
        if resolved.is_symlink() or resolved.exists():
            raise ValueError("Notes already exist. Choose a new name.")
    else:
        resolved = path.resolve(strict=True)
        check(resolved)
        if not resolved.is_file() or resolved.suffix.lower() not in {".mp4", ".mov", ".m4v"}:
            raise ValueError("Choose a local MP4, MOV or M4V file.")
        if not 0 < resolved.stat().st_size <= MAX_SOURCE:
            raise ValueError("Expected a nonempty file up to 8 GiB.")
    return resolved


def run(args, timeout=60):
    # Never echo file names, embedded tags or decoder output in the timing report.
    env = os.environ.copy()
    env.pop("FFREPORT", None)
    try:
        result = subprocess.run(args, check=True, timeout=timeout, env=env,
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL)
    except FileNotFoundError:
        raise ValueError("Install FFmpeg with both ffmpeg and ffprobe on PATH.") from None
    except subprocess.TimeoutExpired:
        raise ValueError("The video took too long to read. Try a shorter print.") from None
    except subprocess.CalledProcessError:
        raise ValueError("Cannot read this movie. Check the file and your FFmpeg build.") from None
    return result.stdout


def clock(meta):
    """Require video timing the browser can represent. No nearest-rate guessing."""
    if len(meta.get("streams", [])) != 1:
        raise ValueError("Use a movie with one video stream.")
    v = meta["streams"][0]
    try:
        avg = Fraction(v["avg_frame_rate"])
        step = 1 / (Fraction(v["time_base"]) * avg)
        n = int(v["nb_frames"])
        start = int(v["start_pts"])
        duration = int(v["duration_ts"])
        seconds = float(meta["format"]["duration"])
        w, h = int(v["width"]), int(v["height"])
    except (KeyError, ValueError, TypeError, ZeroDivisionError, OverflowError):
        raise ValueError("The movie has incomplete timing information.") from None
    rate = next((r for r in RATES if Fraction(r) == avg), None)
    if rate is None or start or step <= 0 or step.denominator != 1 or n * step != duration:
        raise ValueError("Need a supported constant rate and a video clock starting at zero.")
    if not 1 <= n <= MAX_FRAMES or n > MAX_SECONDS * avg or not 0 < w*h <= 4096*2160:
        raise ValueError("Limit 30 minutes, 120,000 frames and 4096 × 2160 pixels per frame.")
    if not math.isfinite(seconds) or not 0 < seconds < MAX_SECONDS + 1 or frame_count(seconds, rate) != n:
        raise ValueError("The movie and video end on different frames. Check the audio tail.")
    return rate, n, int(step)


def verify_timestamps(rows: bytes, n: int, step: int):
    try:
        stamps = sorted(int(x) for x in rows.splitlines())
    except ValueError:
        raise ValueError("A frame lacks a usable presentation timestamp.") from None
    if len(stamps) != n or any(t != i * step for i, t in enumerate(stamps)):
        raise ValueError("Frame times vary or are missing. Export a constant-rate copy.")


def inspect_clock(path):
    fields = "stream=width,height,avg_frame_rate,time_base,nb_frames,start_pts,duration_ts:format=duration"
    raw = run(["ffprobe", *MOVIE, "-select_streams", "V", "-show_entries", fields,
               "-of", "json", "-i", str(path)])
    rate, n, step = clock(json.loads(raw))
    pts = run(["ffprobe", *MOVIE, "-select_streams", "V:0", "-show_entries", "packet=pts",
               "-read_intervals", f"%+#{n+1}", "-of", "default=nokey=1:noprint_wrappers=1",
               "-i", str(path)])
    verify_timestamps(pts, n, step)
    return rate, n


def pictures(path, n):
    raw = run(["ffmpeg", "-nostdin", "-xerror", "-threads", "2", "-filter_threads", "1",
               *MOVIE, "-i", str(path), "-map", "0:V:0", "-an", "-sn", "-dn",
               "-vf", "scale=24:16:flags=area,format=yuv420p", "-fps_mode", "passthrough",
               "-threads", "1", "-frames:v", str(n+1), "-f", "rawvideo", "pipe:1"], 600)
    if len(raw) != n * SAMPLE:
        raise ValueError("Decoded frame count disagrees with the video clock.")
    for i in range(0, len(raw), SAMPLE):
        yield raw[i:i + SAMPLE]


def stamp(st):
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns


def scan(movie, notes=None):
    path = local(movie)
    out = local(notes, output=True) if notes is not None else None
    before = stamp(path.stat())
    rate, n = inspect_clock(path)
    cuts, returns = candidates(pictures(path, n))
    starts = [0, *cuts]
    if out:
        with path.open("rb") as f:
            media = fingerprint(f)
        encoded = encode_notes(make_notes(media, rate, n, starts))
    if stamp(path.stat()) != before:
        raise ValueError("The movie changed during the scan. Try again with a stable file.")
    if out:
        with out.open("xb") as stream:
            stream.write(encoded)
    return {"schema": "first-light.candidates/1", "fps": rate, "frames": n, "starts": starts,
            "review_edges": returns, "notes_written": out is not None}


def main():
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("movie", type=Path, help="Constant-rate local .mp4, .mov or .m4v")
    cli.add_argument("--notes", type=Path,
                     help="New, private .json notebook for Load notes. Contains a file fingerprint.")
    args = cli.parse_args()
    try:
        result = scan(args.movie, args.notes)
    except (OSError, RuntimeError, ValueError) as exc:
        msg = str(exc) if isinstance(exc, ValueError) else "Check files and permissions."
        print(json.dumps({"error": msg}), file=sys.stderr)
        return 2
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
