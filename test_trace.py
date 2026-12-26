"""Offline acceptance tests. Run python -I -B test_trace.py beside cuts.json."""

import hashlib
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = HERE / "trace.py"
CUTS = (HERE / "cuts.json").read_bytes()
REGISTER = json.loads(CUTS)
# Load the adjacent script by path, even if stdlib trace was imported earlier.
SPEC = importlib.util.spec_from_file_location("first_light_trace", SCRIPT)
trace = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(trace)


def run(*args, script=SCRIPT, cwd=HERE):
    return subprocess.run([sys.executable, "-I", "-B", str(script), *args],
                          capture_output=True, timeout=10, cwd=cwd)


class TraceTests(unittest.TestCase):
    def test_every_frame(self):
        # Sweep intervals in order, independently of the locator's binary searches.
        for title, film in REGISTER.items():
            edges = film["starts"] + [film["end"]]
            moves = film["movements"] + [[len(edges), None]]
            for j, ((first, name), (after, _)) in enumerate(zip(moves, moves[1:]), 1):
                start, end = edges[first - 1], edges[after - 1]
                for n in range(first, after):
                    left, right = edges[n - 1:n + 1]
                    for frame in range(left, right):
                        mark = trace.locate(title, film, frame, 1)
                        self.assertEqual(mark["shot"], dict(number=n, start=left, end=right,
                                                            frames=right - left))
                        self.assertEqual(mark["movement"], dict(number=j, name=name, first_shot=first,
                                                                last_shot=after - 1, start=start, end=end))
                        self.assertEqual(mark["into_shot"], frame - left)
                        self.assertEqual(mark["into_movement"], frame - start)
                        self.assertEqual(mark["incoming_cut"], left or None)
                        self.assertEqual(mark["next_cut"], right if right < film["end"] else None)
                        self.assertEqual(mark["seconds"], str(Fraction(frame, film["fps"])))
                        self.assertEqual([s["number"] for s in mark["context"]],
                                         [i for i in (n - 1, n, n + 1) if 1 <= i < len(edges)])

    def test_index_and_deterministic_json(self):
        with tempfile.TemporaryDirectory() as folder:
            # A working-directory register must never replace the adjacent one.
            (Path(folder) / "cuts.json").write_bytes(b"{}")
            a, b = run("--json"), run("--json", cwd=folder)
        self.assertEqual((a.returncode, b.returncode, a.stderr, b.stderr), (0, 0, b"", b""))
        self.assertEqual(a.stdout, b.stdout)
        self.assertEqual(a.stdout.count(b"\n"), 1)
        data = json.loads(a.stdout)
        self.assertEqual(data["schema"], "first-light.trace/1")
        self.assertEqual(data["register_sha256"], hashlib.sha256(CUTS).hexdigest())
        self.assertIs(data["media_inspected"], False)
        self.assertEqual([f["film"] for f in data["films"]], list(REGISTER))
        self.assertEqual(sum(f["shots"] for f in data["films"]), 422)

    def test_all_entry_points(self):
        for title, film in REGISTER.items():
            overview = trace.query([title])
            self.assertEqual(overview["kind"], "movements")
            for m, (first, label) in zip(overview["movements"], film["movements"]):
                self.assertEqual((m["first_shot"], m["name"]), (first, label))
                for term in (label.lower(), str(m["number"])):
                    data = trace.query([title.lower(), "--movement", term])
                    self.assertEqual(data["marks"][0]["frame"], film["starts"][first - 1])
            for i, frame in enumerate(film["starts"], 1):
                mark = trace.query([title, "--shot", str(i)])["marks"][0]
                self.assertEqual((mark["frame"], mark["into_shot"]), (frame, 0))

    def test_likeness(self):
        args = ["Likeness", "191", "--compare", "1349"]
        a, b = run(*args), run(*args, "--json")
        self.assertEqual((a.returncode, b.returncode, a.stderr, b.stderr), (0, 0, b"", b""))
        for text in ("The lesson, reversed", "[191, 222)", "190 | 191", "1364 | 1365", "1/2 s sooner from B"):
            self.assertIn(text, a.stdout.decode("utf-8"))
        data = json.loads(b.stdout)
        self.assertEqual([(m["shot"]["number"], m["into_shot"], m["into_movement"])
                          for m in data["marks"]], [(11, 0, 31), (46, 0, 31)])
        self.assertEqual(data["comparison"], dict(delta_frames=1158, delta_seconds="193/5",
                         same_shot=False, same_movement=False, next_cut_delta_seconds="-1/2",
                         matching_next_cuts=[]))
        reverse = trace.query(["Likeness", "1349", "--compare", "191"])["comparison"]
        self.assertEqual((reverse["delta_frames"], reverse["next_cut_delta_seconds"]), (-1158, "1/2"))

    def test_four_matching_cuts_on_separate_clocks(self):
        args = ["Respire", "3000", "--compare", "The Third Voice", "0"]
        data = json.loads(run(*args, "--context", "4", "--json").stdout)
        self.assertEqual([m["into_shot"] for m in data["marks"]], [4, 0])
        c = data["comparison"]
        for field in ("delta_frames", "delta_seconds", "same_shot", "same_movement"):
            self.assertIsNone(c[field])
        self.assertEqual(c["next_cut_delta_seconds"], "0")
        self.assertEqual(c["matching_next_cuts"], [
            dict(a=3227, b=227, seconds="227/60"), dict(a=3457, b=457, seconds="457/60"),
            dict(a=3554, b=554, seconds="277/30"), dict(a=3688, b=688, seconds="172/15")])
        for n in (0, 1, 3, 8):
            comp = trace.query(args + ["--context", str(n)])["comparison"]
            self.assertEqual(comp["matching_next_cuts"], c["matching_next_cuts"][:n])
            self.assertEqual(comp["next_cut_delta_seconds"], "0")

    def test_different_rates_and_stop_at_first_mismatch(self):
        args = ["Standing Wave", "10", "--compare", "After You", "33", "--context", "8"]
        c = trace.query(args)["comparison"]
        self.assertEqual(c["matching_next_cuts"], [dict(a=22, b=48, seconds="1/2")])
        args[4] = "34"
        c = trace.query(args)["comparison"]
        self.assertEqual(c["next_cut_delta_seconds"], "-1/30")
        self.assertEqual(c["matching_next_cuts"], [])
        # A later coincident boundary does not extend a mismatched sequence.
        def mark(title, second):
            return trace.locate(title, dict(starts=[0, second, 40], end=60, fps=24,
                                            movements=[[1, "Start"]]), 0, 2)
        self.assertEqual(trace.compare(mark("A", 10), mark("B", 11))["matching_next_cuts"], [])

    def test_no_cut_at_zero_or_end(self):
        data = trace.query(["Respire", "0", "--compare", "3899", "--context", "0"])
        a, b = data["marks"]
        self.assertIsNone(a["incoming_cut"])
        self.assertIsNone(b["next_cut"])
        self.assertIsNone(data["comparison"]["next_cut_delta_seconds"])
        self.assertEqual(b["context"], [b["shot"]])
        c = trace.query(["Respire", "3899", "--compare", "3899"])["comparison"]
        self.assertEqual(c["delta_seconds"], "0")
        self.assertIs(c["same_shot"], True)
        self.assertIs(c["same_movement"], True)

    def test_bad_queries_fail_without_guessing(self):
        for args in (["Missing"], ["--shot", "1"], ["--context", "2"], ["Likeness", "--shot", "0"],
                     ["Respire", "--movement", "7"], ["Respire", "--movement", "Brea"],
                     ["Respire", "--movement", "0"], ["Respire", "--shot", "12"],
                     ["Respire", "--compare", "1"], ["Respire", "1", "--shot", "1"],
                     ["Respire", "--shot", "1", "--movement", "Breath"],
                     ["Respire", "1", "--compare", "3900"], ["Respire", "1", "--compare", "Order", "1798"],
                     ["Respire", "1", "--compare", "A", "B", "1"], ["Respire", "1", "--compare"],
                     ["Respire", "1", "--context", "9"], ["Respire", "1", "--context", "-1"],
                     ["Respire", "--shot", "1", "--shot", "2"], ["Respire", "1", "--comp", "2"]):
            with self.subTest(args=args), self.assertRaises(trace.QueryError):
                trace.query(args)
        for term in ("", "-1", "3900", "1.0", "1_0", "1e1", " 5", "+2", "\u0661", "9" * 5000):
            with self.subTest(term=term[:12]), self.assertRaises(trace.QueryError):
                trace.query(["Respire", term])

    def test_private_argument_not_echoed(self):
        for mode in ([], ["--json"]):
            proc = run("--file", "untrusted-sentinel", *mode)
            self.assertEqual(proc.returncode, 2)
            self.assertNotIn(b"untrusted-sentinel", proc.stderr + proc.stdout)
            if mode:
                self.assertIn("error", json.loads(proc.stdout))
                self.assertEqual(proc.stderr, b"")
            else:
                self.assertEqual(proc.stdout, b"")
                self.assertIn(b"--help", proc.stderr)

    def test_malformed_registers_and_ambiguous_names(self):
        valid = dict(fps=24, starts=[0, 4], end=8, movements=[[1, "A"], [2, "B"]])
        def encode(**changes):
            return json.dumps({"Film": dict(valid, **changes)}).encode("utf-8")
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder) / "trace.py"
            script.write_bytes(SCRIPT.read_bytes())
            path = script.with_name("cuts.json")
            self.assertEqual(run("--json", script=script).returncode, 1)
            for raw in (b"{", b'{}', b"\xff", b"[" * 2000 + b"]" * 2000,
                        encode() + b" " * trace.LIMIT, encode(fps=True), encode(fps=0),
                        encode(fps=29.97), encode(end=4), encode(end=2**53), encode(starts=[]),
                        encode(starts=[False, 1]), encode(starts=[0, 2, 2]), encode(starts=[0, 4, 2]),
                        encode(starts=[1, 2]), encode(movements=[[2, "A"]]),
                        encode(movements=[[1, "A"], [3, "B"]]), encode(movements=[[1, "\x1b"]]),
                        encode(movements=[[1, "\u202e"]]), encode(movements=[[True, "A"]]),
                        encode(movements=[[1]]), encode(movements=[[1, "A"], [1, "B"]]),
                        encode(extra=float("nan")), encode().replace(b'"fps":', b'"fps":1,"fps":'),
                        json.dumps({"Film": valid, "FILM": valid}).encode("utf-8")):
                with self.subTest(sample=raw[:120]):
                    path.write_bytes(raw)
                    result = run("--json", script=script)
                    self.assertEqual((result.returncode, result.stderr), (1, b""))
                    self.assertEqual(set(json.loads(result.stdout)), {"schema", "error"})
                    self.assertNotIn(str(folder).encode(), result.stdout)
            path.write_bytes(encode(movements=[[1, "A"], [2, "a"]]))
            self.assertEqual(run("Film", "--movement", "A", script=script).returncode, 2)
            data = json.loads(run("Film", "--movement", "2", "--json", script=script).stdout)
            self.assertEqual(data["marks"][0]["frame"], 4)


if __name__ == "__main__":
    unittest.main()
