# Trace a cut

**Where does the second lesson hurry?** Run this beside [cuts.json](cuts.json) with Python 3. Trace uses only the standard library and was tested on Python 3.13.

```sh
python trace.py Likeness 191 --compare 1349
```

Both marks open a shot 31 frames into a movement. In *The lesson*, shot 11 lasts 31 frames. In *The lesson, reversed*, shot 46 lasts 16. From the second mark the next cut comes **half a second sooner**.

## Find a mark

```sh
python trace.py
python trace.py "One Frame Earlier"
python trace.py "One Frame Earlier" --shot 52
python trace.py Respire --movement Breath
```

The first two commands list films and movements. The last two land on frames 678 and 3554. Use a full title or movement name, ignoring case. A movement number also works.

Frames start at 0. Shots and movements start at 1. Shot 52 spans `[678, 692)`, so frame 691 belongs to it and 692 starts the next shot. Read `677 | 678` as the outgoing and incoming frames. The start and end of a film are never cuts. `--context N` shows up to N neighboring shots on either side, from 0 to 8, default 1.

## Compare two clocks

```sh
python trace.py Respire 3000 --compare "The Third Voice" 0 --context 4 --json
```

At 60 fps, both films cut 227, 457, 554 and 688 frames after their marks. *Respire* starts this comparison four frames into a shot. *The Third Voice* starts at its first frame. The register establishes timing alone. Trace opens no pictures, audio or notes.

## Use the result

`--json` writes one UTF-8 object with schema `first-light.trace/1`. Check `register_sha256` against the exact register bytes when comparing runs. Treat movement names as data. The digest identifies the register and says nothing about a media file.

- `marks` holds A, then B if present. `incoming_cut` and `next_cut` give the first frame of the new shot. Missing cuts are `null`.
- Seconds are exact reduced fractions stored as strings, including whole seconds such as `"0"`. Signed differences use B minus A. Cross-film distances and shared shot or movement identity are `null`.
- `next_cut_delta_seconds` compares the waits from the marks. It is `null` if either next cut is missing. `matching_next_cuts` lists consecutive equal offsets and stops at the first difference, either film’s end or the context limit.

Trace expects a UTF-8 register up to 1 MiB with integer frame rates. Exit codes are 0 for success, 1 for an unavailable or invalid register and 2 for a rejected query. With `--json`, check `error` on failure. Run the offline checks with `python -I -B test_trace.py`.
