"""Unit tests plus real MP4s when ffmpeg and ffprobe are available."""
import copy
from pathlib import Path
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import find_cuts as fl


def sample(y=50, cb=128, cr=128):
    return bytes([y]) * fl.Y + bytes([cb]) * (fl.Y // 4) + bytes([cr]) * (fl.Y // 4)


class Detector(unittest.TestCase):
    def test_change(self):
        a, b = sample(), sample(cb=23)
        self.assertEqual(fl.candidates([a]), ([], []))
        self.assertEqual(fl.candidates([a]*6+[b]*6), ([6], []))
        self.assertEqual(fl.candidates([a]*6+[b]+[a]*6), ([], [6, 7]))
        self.assertEqual(fl.candidates([sample(y) for y in range(40, 230, 16)]), ([], []))
        self.assertEqual(fl.candidates([a,b]), ([1], []))
        for bad in [[], [a,b[:-1]], [a,b+b]]:
            with self.assertRaises(ValueError):
                fl.candidates(bad)
        with self.assertRaises(ValueError):
            fl.candidates([a]*3+[b]*3+[a]*3, limit=1)

    def test_clock(self):
        meta = {"streams":[{"width":320, "height":240, "nb_frames":"24",
                            "time_base":"1/24000", "avg_frame_rate":"24000/1001",
                            "start_pts":0, "duration_ts":24024}],
                "format":{"duration":"1.001"}}
        self.assertEqual(fl.clock(meta), ("24000/1001", 24, 1001))
        for k, v in [("start_pts",1),("duration_ts",24025),("avg_frame_rate","0/0"),
                     ("width",50000),("nb_frames","N/A"),("time_base","1/24001")]:
            bad=copy.deepcopy(meta)
            bad["streams"][0][k]=v
            with self.subTest(k=k), self.assertRaises(ValueError):
                fl.clock(bad)
        for other in [None, "NaN", "0.1", "1.5"]:
            with self.assertRaises(ValueError):
                fl.clock({**meta,"format":{"duration":other}})
        for count in (0,2):
            with self.assertRaises(ValueError):
                fl.clock({**meta,"streams":meta["streams"]*count})

    def test_clock_gaps_duplicates_and_reordering(self):
        # B-frames can change decode order. Presentation times must still line up.
        fl.verify_timestamps(b"0\n6\n3\n9\n", 4, 3)
        for rows in [b"0\n6\n9\n", b"0\n3\n3\n9\n", b"0\n3\n6\n10\n", b"0\nN/A\n6\n9\n"]:
            with self.assertRaises(ValueError):
                fl.verify_timestamps(rows, 4, 3)

    def test_reject_paths_and_races(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"export.mp4"
            p.write_bytes(b"not a movie")
            notes=p.with_suffix(".json")
            for name in [Path("https://example.invalid/movie.mp4"), Path("//example.invalid/movie.mp4")]:
                with self.assertRaises(ValueError):
                    fl.local(name)
            with self.assertRaises(ValueError):
                fl.local(p, output=True)
            with patch.object(fl,"inspect_clock",return_value=(24,1)), \
                 patch.object(fl,"pictures",return_value=[sample()]), \
                 patch.object(fl,"stamp",side_effect=[1,2]), self.assertRaises(ValueError):
                fl.scan(p,notes)
            self.assertFalse(notes.exists())
            with patch.object(fl,"inspect_clock",return_value=(24,1)), \
                 patch.object(fl,"pictures",return_value=[sample()]):
                def competing_writer(*args):
                    notes.write_bytes(b"first")
                    return b"second"
                with patch.object(fl,"encode_notes",side_effect=competing_writer), self.assertRaises(FileExistsError):
                    fl.scan(p,notes)
            self.assertEqual(notes.read_bytes(),b"first")


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"Install FFmpeg for movie tests")
class Prints(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.movie=Path(tmp.name)/"No title in output.mp4"
        self.notes=Path(tmp.name)/"cuts.json"

    def make(self, *extra):
        raw=b"".join(bytes(rgb)*64*48 for rgb in
                     [(255,0,0)]*10+[(0,255,0)]*7+[(255,255,255)]+[(0,255,0)]*6+[(0,0,255)]*12)
        subprocess.run(["ffmpeg","-v","error","-f","rawvideo","-pix_fmt","rgb24",
                        "-s","64x48","-r","24","-i","pipe:0",*extra,"-threads","1",
                        "-pix_fmt","yuv420p","-c:v","mpeg4","-q:v","2",str(self.movie)],
                       input=raw,check=True,timeout=25)

    def cli(self,*args,code=0):
        p=subprocess.run([sys.executable,"-I","-B",str(HERE/"find_cuts.py"),str(self.movie),*args],
                         cwd=self.movie.parent,capture_output=True,timeout=45)
        self.assertEqual(p.returncode,code,p.stderr)
        self.assertFalse(p.stdout if code else p.stderr)
        s=p.stderr if code else p.stdout
        self.assertNotIn(b"No title",s)
        return json.loads(s)

    def test_cli(self):
        self.make()
        info=self.cli()
        self.assertEqual(info,{"schema":"first-light.candidates/1","fps":24,"frames":36,
                               "starts":[0,10,24],"review_edges":[17,18],"notes_written":False})
        self.assertEqual(list(self.movie.parent.iterdir()),[self.movie])
        self.assertEqual(self.cli("--notes",self.notes),{**info,"notes_written":True})
        raw=self.notes.read_bytes()
        with self.movie.open("rb") as f:
            self.assertEqual(fl.decode_notes(raw),fl.make_notes(fl.fingerprint(f),24,36,[0,10,24]))
        self.assertIn("already exist",self.cli("--notes",self.notes,code=2)["error"])
        self.assertEqual(self.notes.read_bytes(),raw)

    def test_varying_clock(self):
        self.make("-vf",r"setpts=PTS+gte(N\,20)*2","-fps_mode","vfr")
        self.assertIn("rate",self.cli("--notes",self.notes,code=2)["error"])
        self.assertFalse(self.notes.exists())

    def test_long_audio(self):
        self.make("-f","lavfi","-i","anullsrc=d=2:r=48000:cl=mono","-c:a","aac")
        self.assertIn("tail",self.cli("--notes",self.notes,code=2)["error"])
        self.assertFalse(self.notes.exists())

    def test_unreadable(self):
        self.movie.write_bytes(b"No title in output")
        self.assertIn("read",self.cli("--notes",self.notes,code=2)["error"])
        self.assertFalse(self.notes.exists())


if __name__=="__main__":
    unittest.main()
