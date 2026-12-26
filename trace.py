"""Locate and compare registered frames in First Light's adjacent cuts.json."""

import argparse
import hashlib
import json
import re
import sys
from bisect import bisect_right
from fractions import Fraction
from pathlib import Path

SCHEMA = "first-light.trace/1"
LIMIT = 1024 * 1024
MAX_NUMBER = (1 << 53) - 1


class QueryError(ValueError):
    pass


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate key")
    return result


def invalid_constant(_):
    raise ValueError("invalid JSON number")


def label(name):
    return (isinstance(name, str) and 0 < len(name) <= 160 and
            name.isprintable() and name == name.strip())


def integer(n):
    return type(n) is int and 0 <= n <= MAX_NUMBER


def series(values, first, stop):
    return (isinstance(values, list) and bool(values) and values[0] == first and
            all(integer(n) and n < stop for n in values) and
            all(a < b for a, b in zip(values, values[1:])))


def load():
    path = Path(__file__).resolve().with_name("cuts.json")
    if path.is_symlink() or not path.is_file():
        raise ValueError("expected a local register")
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("register too large")
    films = json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_constant=invalid_constant)
    if not isinstance(films, dict) or not films or len({s.casefold() for s in films}) != len(films):
        raise ValueError("invalid film index")
    for title, film in films.items():
        if not label(title) or not isinstance(film, dict):
            raise ValueError("invalid film")
        starts, movements = film.get("starts"), film.get("movements")
        if not (integer(film.get("fps")) and film["fps"] and integer(film.get("end"))
                and series(starts, 0, film["end"]) and isinstance(movements, list)
                and all(isinstance(m, list) and len(m) == 2 and label(m[1]) for m in movements)
                and series([m[0] for m in movements], 1, len(starts) + 1)):
            raise ValueError("invalid timing data")
    return films, hashlib.sha256(raw).hexdigest()


def number(text, what, first, last):
    if re.fullmatch(r"[0-9]{1,16}", text) and first <= int(text) <= last:
        return int(text)
    raise QueryError(f"{what} must be an integer from {first} to {last}")


def select(name, choices, what):
    matches = [s for s in choices if s.casefold() == name.casefold()]
    if len(matches) != 1:
        raise QueryError(f"unknown or ambiguous {what}")
    return matches[0]


def movement(film, n):
    moves, starts = film["movements"], film["starts"]
    first, name = moves[n - 1]
    last = moves[n][0] - 1 if n < len(moves) else len(starts)
    return dict(number=n, name=name, first_shot=first, last_shot=last,
                start=starts[first - 1], end=starts[last] if last < len(starts) else film["end"])


def locate(title, film, frame, radius):
    starts, fps = film["starts"], film["fps"]
    n = bisect_right(starts, frame)
    move = movement(film, bisect_right([m[0] for m in film["movements"]], n))

    def shot(i):
        start = starts[i - 1]
        end = starts[i] if i < len(starts) else film["end"]
        return dict(number=i, start=start, end=end, frames=end - start)

    current = shot(n)
    context = [shot(i) for i in range(max(1, n - radius), min(len(starts), n + radius) + 1)]
    return dict(film=title, fps=fps, end=film["end"], frame=frame,
                seconds=str(Fraction(frame, fps)), shot=current, movement=move,
                into_shot=frame - current["start"], into_movement=frame - move["start"],
                incoming_cut=current["start"] if n > 1 else None,
                next_cut=current["end"] if n < len(starts) else None, context=context)


def compare(a, b):
    same = a["film"] == b["film"]
    delta = b["frame"] - a["frame"] if same else None

    def offset(mark, cut):
        return Fraction(cut - mark["frame"], mark["fps"])

    until = None
    if a["next_cut"] is not None and b["next_cut"] is not None:
        until = str(offset(b, b["next_cut"]) - offset(a, a["next_cut"]))

    def future(mark):
        return (s["start"] for s in mark["context"] if s["start"] > mark["frame"])

    shared = []
    for left, right in zip(future(a), future(b)):
        seconds = offset(a, left)
        if seconds != offset(b, right):
            break
        shared.append(dict(a=left, b=right, seconds=str(seconds)))
    return dict(delta_frames=delta, delta_seconds=str(Fraction(delta, a["fps"])) if same else None,
                same_shot=a["shot"] == b["shot"] if same else None,
                same_movement=a["movement"] == b["movement"] if same else None,
                next_cut_delta_seconds=until, matching_next_cuts=shared)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise QueryError("invalid arguments, see --help")


class Once(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):
        if getattr(namespace, self.dest) is not None:
            raise QueryError(f"give {option_string} only once")
        setattr(namespace, self.dest, values)


def query(argv):
    parser = Parser(prog="trace.py", allow_abbrev=False, description=__doc__,
                    epilog="Omit the film for the index or supply just a title for its movements.")
    parser.add_argument("film", nargs="?")
    parser.add_argument("frame", nargs="?", help="zero-based frame")
    parser.add_argument("--shot", action=Once, help="first frame of this one-based shot number")
    parser.add_argument("--movement", action=Once, help="first frame by movement name or one-based number")
    parser.add_argument("--compare", action=Once, nargs="+", metavar="ARG", help="FRAME or FILM FRAME")
    parser.add_argument("--context", action=Once, metavar="N", help="neighbor shots per side, 0-8 (default 1)")
    parser.add_argument("--json", action="store_true", help="emit machine-readable UTF-8")
    args = parser.parse_intermixed_args(argv)
    films, digest = load()
    data = dict(schema=SCHEMA, register_sha256=digest, media_inspected=False)
    count = sum(arg is not None for arg in (args.frame, args.shot, args.movement))
    if count > 1 or (not count and (args.compare or args.context is not None)):
        raise QueryError("choose exactly one frame, shot or movement")
    if args.film is None:
        if count:
            raise QueryError("supply a film title")
        return dict(data, kind="index", films=[
            dict(film=t, fps=f["fps"], end=f["end"], shots=len(f["starts"]), movements=len(f["movements"]))
            for t, f in films.items()])
    title = select(args.film, films, "film title")
    film = films[title]
    labels = [m[1] for m in film["movements"]]
    if not count:
        return dict(data, kind="movements", film=title, fps=film["fps"], end=film["end"],
                    movements=[movement(film, i + 1) for i in range(len(labels))])
    radius = number(args.context if args.context is not None else "1", "context", 0, 8)
    if args.shot is not None:
        frame = film["starts"][number(args.shot, "shot", 1, len(film["starts"])) - 1]
    elif args.movement is not None:
        m = args.movement
        i = (number(m, "movement", 1, len(labels)) if m.isdecimal()
             else labels.index(select(m, labels, "movement name")) + 1)
        frame = movement(film, i)["start"]
    else:
        frame = number(args.frame, "frame", 0, film["end"] - 1)
    a = locate(title, film, frame, radius)
    if not args.compare:
        return dict(data, kind="locate", radius=radius, marks=[a])
    if len(args.compare) not in (1, 2):
        raise QueryError("--compare takes FRAME or FILM FRAME")
    if len(args.compare) == 2:
        title = select(args.compare[0], films, "comparison film")
        film = films[title]
    b = locate(title, film, number(args.compare[-1], "comparison frame", 0, film["end"] - 1), radius)
    return dict(data, kind="compare", radius=radius, marks=[a, b], comparison=compare(a, b))


def span(item):
    return f"[{item['start']}, {item['end']})"


def boundary(cut):
    return "none" if cut is None else f"{cut - 1} | {cut}"


def display(data):
    print("First Light  /  cuts.json  /  registered timing only")
    if data["kind"] == "index":
        for f in data["films"]:
            print(f"{f['film']:<20} {f['fps']} fps  [0, {f['end']})  "
                  f"{f['shots']} shots  {f['movements']} movements")
        return
    if data["kind"] == "movements":
        print(f"{data['film']}  /  {data['fps']} fps")
        for m in data["movements"]:
            print(f"{m['number']:>2}  {m['name']:<25} shots {m['first_shot']}-{m['last_shot']}  {span(m)}")
        return
    for letter, mark in zip("AB", data["marks"]):
        m = mark["movement"]
        print(f"\n{letter}  {mark['film']}  /  frame {mark['frame']} at {mark['fps']} fps  ({mark['seconds']} s)")
        print(f"Movement {m['number']}  {m['name']}  {span(m)}  +{mark['into_movement']}f")
        for shot in mark["context"]:
            here = shot == mark["shot"]
            print(f" {'>' if here else ' '} shot {shot['number']:>3}  {span(shot):<14} {shot['frames']:>4}f"
                  + (f"  +{mark['into_shot']}f" if here else ""))
        cut = mark["next_cut"]
        print(f"In {boundary(mark['incoming_cut'])}    Next {boundary(cut)}"
              + (f"  (+{cut - mark['frame']}f)" if cut is not None else ""))
    if "comparison" in data:
        c = data["comparison"]
        if c["delta_frames"] is None:
            print("\nSeparate film clocks")
        else:
            print(f"\nB - A  {c['delta_frames']:+d} frames  ({c['delta_seconds']} s)")
        if c["next_cut_delta_seconds"] is not None:
            difference = Fraction(c["next_cut_delta_seconds"])
            if difference:
                when = "sooner" if difference < 0 else "later"
                print(f"Next cut comes {abs(difference)} s {when} from B")
            else:
                print("Equal wait to the next cut")
        for pair in c["matching_next_cuts"]:
            print(f"Both cut at +{pair['seconds']} s  (A {pair['a']}, B {pair['b']})")


def main(argv):
    try:
        data = query(argv)
    except QueryError as exc:
        status, message = 2, str(exc)
    except (OSError, ValueError, RecursionError):
        status, message = 1, "cannot read a valid cuts.json beside trace.py"
    else:
        status = 0
    if status:
        data = dict(schema=SCHEMA, error=message)
    if "--json" in argv:
        print(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
    elif status:
        print(message, file=sys.stderr)
    else:
        display(data)
    return status


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    sys.exit(main(sys.argv[1:]))
