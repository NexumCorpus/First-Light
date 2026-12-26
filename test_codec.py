"""Run with Python 3.10+ and Node 18+. Pass --src DIR for a separate First Light src."""
import copy
import io
import json
import math
from pathlib import Path
import subprocess
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import find_cuts as fl

SRC = HERE / "src"
if __name__ == "__main__" and sys.argv[1:2] == ["--src"]:
    SRC = Path(sys.argv[2]).resolve()
    del sys.argv[1:3]

# Run the exact browser modules. Local projects need no built-in map data.
NODE = r"""
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const context = vm.createContext({crypto: require('node:crypto').webcrypto,
    TextEncoder, TextDecoder, DOMException, FirstLightRegister:{films:{}, digest:""}});
for (const file of ["print-identity.js", "notes.js"])
    vm.runInContext(fs.readFileSync(path.join(process.argv[1],file),"utf8"),context,{filename:file});
const I=context.PrintIdentity, R=context.Review;
(async () => {
    const rows=[];
    for (const c of JSON.parse(fs.readFileSync(0, "utf8"))) {
        const bytes=Buffer.alloc(c.size);
        for(let j=0;j<c.size;j+=I.CHUNK_BYTES) bytes[j]=1+j/I.CHUNK_BYTES;
        if (c.size) bytes[c.size-1]=255;
        const media=await I.digest(new Blob([bytes]));
        const row={media};
        if (c.size) {
            const end=Math.round(c.seconds*R.fps(c.fps));
            const doc=R.book(R.personal(media,c.fps,end,c.starts));
            row.js=R.encode(doc);
            const imported=R.decode(Buffer.from(c.python,"utf8"));
            row.echo=R.encode(imported);
            row.shot=R.address(imported.film,end-1).shot;
            if (!rows.length) {
                doc.marks.push(R.fresh(0));
                row.annotated=R.encode(doc);
            }
        }
        rows.push(row);
    }
    process.stdout.write(JSON.stringify({rows, rates:R.rates, max:I.MAX_BYTES, notes:R.maxBytes}));
})().catch(e=>{console.error(e);process.exitCode=1});
"""


def fixture(size):
    data = bytearray(size)
    for j in range(0, size, fl.CHUNK_BYTES):
        data[j] = 1 + j // fl.CHUNK_BYTES
    if size:
        data[-1] = 255
    return io.BytesIO(data)


class Interop(unittest.TestCase):
    def test_both_directions(self):
        b = fl.CHUNK_BYTES
        cases = []
        sizes = [1, b-1, b, b+1, 2*b, 2*b+17]
        for j, rate in enumerate(fl.RATES):
            size = sizes[j] if j < len(sizes) else 61 + j
            # 22.5 frames probes half-up rounding. At 12 h, all rounded NTSC rates drift.
            seconds = 43200 if isinstance(rate, str) else (1.875 if j == 0 else 2.375)
            end = fl.frame_count(seconds, rate)
            starts = [0, *range(end - 4999, end)] if rate == "60000/1001" else [0, 3, end - 1]
            media = fl.fingerprint(fixture(size))
            project = fl.encode_notes(fl.make_notes(media, rate, end, starts)) if size else b""
            cases.append(dict(size=size, fps=rate, seconds=seconds, starts=starts,
                              media=media, python=project.decode()))
        cases.append(dict(size=0, media=fl.fingerprint(fixture(0))))
        result = subprocess.run(["node", "-e", NODE, str(SRC)], input=json.dumps(cases).encode(),
                                stdout=subprocess.PIPE, check=True, timeout=30)
        data = json.loads(result.stdout)
        self.assertEqual(data["rates"], list(fl.RATES))
        self.assertEqual((data["max"], data["notes"]), (fl.MAX_BYTES, fl.MAX_NOTES))
        for c, row in zip(cases, data["rows"], strict=True):
            self.assertEqual(c["media"], row["media"])
            if c["size"]:
                self.assertEqual(row["shot"], len(c["starts"]))
                self.assertEqual(row["echo"], c["python"])
                self.assertEqual(fl.encode_notes(fl.decode_notes(row["js"].encode())), c["python"].encode())
        with self.assertRaises(ValueError):
            fl.decode_notes(data["rows"][0]["annotated"].encode())

    def test_stream(self):
        class Short(io.BytesIO):
            def read(self, n=-1):
                return super().read(min(137, n))

        class Sized(io.BytesIO):
            def seek(self, n, whence=0):
                return self.declared if whence == 2 else super().seek(n, whence)

        stream = Short(fixture(fl.CHUNK_BYTES + 7).getvalue())
        stream.seek(11)
        self.assertEqual(fl.fingerprint(stream), fl.fingerprint(fixture(fl.CHUNK_BYTES + 7)))
        self.assertEqual(stream.tell(), 11)
        for length in (0, 2, fl.MAX_BYTES + 1):
            stream = Sized(b"a")
            stream.declared = length
            stream.seek(1)
            with self.assertRaises(ValueError):
                fl.fingerprint(stream)
            self.assertEqual(stream.tell(), 1)
        with self.assertRaises(TypeError):
            fl.fingerprint(io.StringIO("a"))

    def test_boundaries(self):
        media = fl.fingerprint(fixture(1))
        for invalid in [fl.fingerprint(fixture(0)), media.upper(), media + "\n",
                        media.replace(":1:", f":{fl.MAX_BYTES + 1}:"), media.replace(":1:", ":01:")]:
            with self.assertRaises(ValueError):
                fl.make_notes(invalid, 24, 10)
        self.assertEqual(fl.frame_count(1.875, 12), 23)
        for seconds in (0, -1, True, math.inf, math.nan, 1e308):
            with self.assertRaises(ValueError):
                fl.frame_count(seconds, 12)
        last = math.ceil(24000 / 1001 * 43200)
        for fps, end in [(24, 0), (24, True), (24, 1.2), (True, 1), ("24", 1), (29.97, 1),
                         ("24000/1001", last + 1)]:
            with self.assertRaises(ValueError):
                fl.make_notes(media, fps, end)
        for starts in ([], [1], [0, 0], [0, 5, 4], [0, -1], [0, 5001], [False], [0, 1.5], b"\0", range(5001)):
            with self.assertRaises(ValueError):
                fl.make_notes(media, 24, 5001, starts)
        valid = fl.make_notes(media, "24000/1001", last, range(5000))
        padded = fl.encode_notes(valid).ljust(fl.MAX_NOTES)
        self.assertEqual(fl.decode_notes(padded), valid)
        with self.assertRaises(ValueError):
            fl.decode_notes(padded + b" ")

    def test_extra_or_invalid_fields(self):
        valid = fl.make_notes(fl.fingerprint(fixture(1)), 24, 1)
        with self.assertRaises(ValueError):
            fl.decode_notes(b'{"marks":[{}],' + fl.encode_notes(valid)[1:])
        for key, value in (("path", "extra"), ("name", ""), ("movements", [[True, "Local video"]]),
                           ("kind", "map"), ("source", "local/2")):
            doc = copy.deepcopy(valid)
            doc["film"][key] = value
            with self.assertRaises(ValueError):
                fl.encode_notes(doc)
            with self.assertRaises(ValueError):
                fl.decode_notes(json.dumps(doc).encode())


if __name__ == "__main__":
    unittest.main(verbosity=2)
