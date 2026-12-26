# Bring a cut

Save [workbench.html](https://github.com/NexumCorpus/First-Light/releases/latest/download/workbench.html) and open it in a current desktop browser. The whole app lives in that file.

**Last train** is the silent short that opens with the player. Press play once, then try **Earlier** and **Later**. Those buttons replay the same stretch, frames 40 through 107. Only the first cut moves. Each version has its own notes.

**Open video** takes a local file. Enter the video’s constant frame rate and, if you have them, the frame numbers where shots begin. For example, `0, 72, 132, 192` describes four shots. First Light adds frame 0 if you leave it out. Browser codec support varies. The frame number follows the declared clock. Confirm exact picture and sound in your editor, especially on variable-rate material.

The **Cut maps** menu holds eight other edits. You can scrub their timing without any footage. To see and hear one, use **Link matching video**. The file must round to the expected frame count. Check the edit yourself. Two different films can have the same duration.

## Find cuts

For your own video, **Check cuts side by side** shows the pictures around a frame. The right picture starts the next shot when you press **Add cut**. Arrows move one frame. Shift with an arrow jumps to another cut. C adds or removes the boundary. Undo and Cancel stay inside this draft.

**Keep a copy** puts your revised map in the menu. Existing marks keep their frame numbers. **Save notes** writes a JSON file, even with no marks. The movie itself stays untouched.

### Start with a scan

With Python 3.10+ and a current FFmpeg with `ffprobe` on PATH, [find_cuts.py](find_cuts.py) can prepare a first pass. Run it locally on a trusted movie. A new notes filename is required for each export.

```sh
python -I -B find_cuts.py film.mp4 --notes first-pass.json
```

Open the [player](https://github.com/NexumCorpus/First-Light/releases/latest/download/workbench.html), choose **Load notes**, then **Reopen same file** and pick the movie. Check the cuts and save your copy.

Without `--notes`, it prints only a timing report on standard output. An agent can read `starts` (zero and the suggested incoming frame numbers) and `review_edges` (possible one-frame inserts left out of the map). `frames` is the exclusive end. Failure returns exit 2. In both modes the movie stays local.

The scanner looks for jumps in brightness and color relative to nearby pictures. A flash may be an intentional shot. Fast motion can trigger a suggestion. A dissolve or a cut between similar pictures can pass unnoticed. A first pass makes no claim about what the editor meant.

Scan limits are one constant-rate video stream, supported rate, zero start, up to 30 minutes, 120,000 frames, 8 GiB, 8,847,360 pixels per picture and 5,000 shots. MP4, MOV and M4V only. A long audio tail, missing timestamps or uneven timing can prevent an accurate map. The player needs a browser that can decode the same file. A shareable timing report reveals shot lengths. A notes file also identifies the exact video by a digest.

## Keep a thought

Press M over the picture to mark the current frame. Go somewhere else. **Compare with playhead** links that second frame to the original note. Shift and the arrow keys go by shot, arrows alone by frame. Space plays or pauses when focus is on the page. The F box accepts frame numbers starting at 0.

Try comparing 191 and 1349 in *Likeness*. The wait for the next cut is 15 frames shorter the second time. [Check the arithmetic](TRACE.md).

- **View card** includes your writing, both readings and the result of a completed comparison. Enter two readings without bylines, shuffle, then give someone else the screen. Changing a reading clears the old pick. This is a courtesy between readers. Either could inspect the order in developer tools.
- **Timing for an agent** leaves out the writing, readings, local file name and video fingerprint. With a selected mark, it uses the marked frame and its comparison. Without one, it uses the playhead. Preview the text before sharing it.
- **Save notes** requests a JSON download for the selected version. A star in the film menu marks unsaved edits. Check downloads before closing the tab. The browser can block them. There is no cloud sync or automatic local storage.
- **Load notes** opens a separate copy. Choose the same video again to restore the picture. The player checks the fingerprint on reopening. A re-encode has a different fingerprint. Relinking a map to a different print starts a separate notebook. The original is still in the menu for this session.

### What the file contains

A `first-light.notes/1` document holds a film descriptor and up to 120 marks. Each uses a zero-based frame and an optional second frame. Text fields allow 2,000 UTF-16 code units each. A completed blind reading also records the order and pick. The 4 MiB import limit applies to the JSON. Treat it as private. Video notes include a file fingerprint that can identify another copy of the file. No video bytes are saved.

The [reader](src/notes.js) validates the edition, addresses and fields before opening a copy. Registered editions must match the bundled map and the digest of all of [cuts.json](cuts.json). The player can’t verify the writer or the truth of an annotation.

For video, the browser reads one 4 MiB slice at a time, up to 64 GiB. It hashes each slice with SHA-256 and hashes the ASCII prefix `fl-tree-sha256-v1:4194304:<decimal file size>:` followed by those ordered raw digests. The ID is the prefix followed by the lowercase hexadecimal result. See the [implementation](src/print-identity.js) and [test vectors](src/print-identity.test.cjs). Personal cuts are limited to twelve hours and 5,000 shot starts. Browser memory, local file access, Web Crypto and codec support may impose smaller limits.

## Build and check

From a trusted checkout, use Python 3.10+ and Node 22+. No package install.

```sh
python -I -B build.py --check
python -I -B test_trace.py
python -I -B test_codec.py
python -I -B test_find_cuts.py
node --test src/notes.test.cjs src/print-identity.test.cjs
```

Run `python -I -B build.py` to rebuild the offline player and [standalone short](docs/index.html). Both use the same [drawing code](src/last-train.js). The short contains no file picker, media or notes.

For a browser check, open the player, select *Likeness*, mark 191, go to 222 and make a card. It should still say 191. Compare with 1349, write two readings, pick one, save and reopen. Check the pair, both texts and the revealed order. Repeat with two different videos of the same length. A request to reopen the first file must reject the second.

One more check for the short. In a browser canvas, draw the early and late versions at each frame from 60 to 83. Compare RGBA in the same renderer. The steelwork should cover the entire change at frame 72. The surrounding frames give it away.
