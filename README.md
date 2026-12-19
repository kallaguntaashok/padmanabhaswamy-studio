# padmanabhaswamy-studio

One page for the Padmanabhaswamy vaults film: **render status** on one tab, the **style board** on the other.

- **Live page:** https://kallaguntaashok.github.io/padmanabhaswamy-studio/
- No build step, no server, no dependencies. `index.html` is the whole app: inline CSS and JS, one JSON file behind it.

## The two views

**Render status.** Reads `status.json` from this repo and shows which shot is rendering, how many frames of how many, a percentage, elapsed time, the estimated time left, and the shots already finished with their state. It polls every 3 seconds, so a page left open on a phone updates itself. When nothing is rendering it says so in words instead of showing zeros. If `status.json` stops being written it says that too, rather than showing a stale percentage as if it were live.

**Style board.** The direction in one place: his note on the standard; two 9:16 frames from the current pass, labelled honestly as two shots rather than a ratio pair because the 16:9 of this pass has not been rendered; the rules of the look, from `BRIEF-3D.md` in `kallaguntaashok/padmanabhaswamy-3d` plus the direction he set tonight (no red anywhere; not a slideshow, every shot is real 3D that moves); colour and light; build from the reference images, not the video; the both-ratios-from-one-scene requirement; and what each shot in the working set is. Under the frames it says plainly that the compound's layout is real, measured from OpenStreetMap, but the look is still being corrected, so these are work in progress.

## How the renderer writes status

The renderer is a three.js scene driven frame by frame from a headless browser. A run is a list of shots, a shot is a range of frames, and progress is frames done out of frames total. `render-status.mjs` is the only thing that writes `status.json`; it needs Node 18+ and nothing else.

```bash
# declare the run's shot list once, from a JSON file
node render-status.mjs plan --file shots.json

# then, around the frame loop
node render-status.mjs start  --shot S03 --frames 144 --title "Approach street" --register DOCUMENTED
node render-status.mjs tick                       # one line, inside the loop
node render-status.mjs finish --shot S03
node render-status.mjs done
```

**The one line to add to the render loop**, right after each frame is screenshotted:

```js
execFileSync("node", ["render-status.mjs", "tick", "--quiet"], { cwd: REPO });
```

That is the whole integration. `start`, `finish`, `fail` and `done` are called once each, outside the loop.

### Commands

| Command | What it does |
| --- | --- |
| `plan --file shots.json` | Declares the run's shot list. `[{"id","title","register","frames"}]`, or `{"shots":[…]}`. |
| `start --shot S03 [--frames 144] [--title "…"] [--register DOCUMENTED]` | Starts a shot and opens the run if it is not open. A shot not in the plan is added. |
| `tick [--shot S03] [--frame 57]` | One frame done. With `--frame`, sets the count instead of incrementing. Ticks the current shot when `--shot` is omitted. |
| `finish [--shot S03]` | Marks the shot done, records its duration, clears the current shot. Marks the run done when every shot is done. |
| `fail --shot S03 [--error "…"]` | Marks the shot failed and keeps the error text. The run keeps its state until `done`. |
| `done [--state done\|failed] [--note "…"]` | Closes the run. |
| `reset` | Writes a blank idle file. |

Flags that work on any command: `--out status.json` (path), `--fps 30`, `--aspect 9:16`, `--quiet` (no stdout, good inside a loop), `--push`.

`--push` runs `git add status.json && git commit && git push` in the repo after each write. Leave it off unless the working copy is a git checkout with push credentials, and if you use it, push every N frames rather than every frame: one commit per frame is noise.

### status.json

```jsonc
{
  "schema": 1,
  "updated_at": "2026-12-19T23:40:12.000Z",   // when the file was last written
  "run": {
    "id": "run-2026-12-19T23-31-02",
    "state": "rendering",                       // idle | rendering | done | failed
    "note": null,
    "started_at": "…", "finished_at": null,
    "aspect": "9:16", "fps": 30,
    "shot_count": 48, "frame_total": 6912, "frame_done": 1204,
    "elapsed_s": 733
  },
  "current": {                                  // null when nothing is rendering
    "shot": "S03", "title": "Approach street", "register": "DOCUMENTED",
    "frame": 57, "frames_done": 57, "frames": 144,
    "started_at": "…", "elapsed_s": 41, "eta_s": 62
  },
  "shots": [
    { "id": "S01", "title": "…", "register": "DOCUMENTED", "frames": 144,
      "frames_done": 144, "state": "done",                       // pending | rendering | done | failed
      "started_at": "…", "finished_at": "…", "duration_s": 138, "note": null }
  ]
}
```

The page computes elapsed and time-left from `current.started_at` and the frame count, and keeps ticking locally between polls, so the numbers move even when the file is only pushed every half minute.

### Freshness, plainly, with the numbers measured

The page polls every 3 seconds, but it can only be as current as `status.json` on GitHub, so a change appears when the renderer has written the file **and pushed it**, and the Pages deploy has finished. Measured on this repo: a pushed change reached the live URL in **46 seconds**, with the CDN serving it fresh at age 0.

So the real cadence is the push cadence plus about a minute. Push every 30–60 seconds and the page trails the render by roughly a minute and a half. Pushing every frame would do nothing except queue deploys, so don't.

GitHub Pages sends `Cache-Control: max-age=600` and its CDN ignores both query strings and `no-cache` request headers, so no fetch trick makes it fresher than the deploy. That is why the page shows how long ago `status.json` was written, and warns when that goes past two minutes.

## Publishing

GitHub Pages serves the repo root of `main`:

- `index.html`, `frames/` (the two style-board images), `status.json`: the site.
- `render-status.mjs`, `README.md`: not part of the page, but they live here so the pipeline and the page are one repo.

To update the page, commit and push to `main`. Nothing else to run.

## What is not wired yet

- The render pipeline in `kallaguntaashok/padmanabhaswamy-film` does not call `render-status.mjs` yet. It needs the `tick` line in its frame loop and a `plan`/`start`/`finish` around each shot.
- `status.json` is idle until the renderer writes it. The page is built to say "nothing is rendering" rather than to invent a number.
- The shot list in the style board is the working set of seventeen frames and the shots they cover, from `samples/FRAME-MAP.md`. The full 48-shot list lives in the scene file's `PLAN` array; once the renderer writes a plan, the status tab shows the live one.
