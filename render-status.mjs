#!/usr/bin/env node
/**
 * render-status.mjs — writes status.json for the Padmanabhaswamy studio page.
 *
 * The renderer is a three.js scene driven frame by frame from a headless browser.
 * A run is a list of shots; a shot is a range of frames; progress is frames done
 * out of frames total. This script is the only thing that touches status.json.
 *
 *   node render-status.mjs plan   --file shots.json
 *   node render-status.mjs start  --shot S03 --frames 144 [--title "Approach street"] [--register DOCUMENTED]
 *   node render-status.mjs tick   [--shot S03] [--frame 57]
 *   node render-status.mjs finish [--shot S03]
 *   node render-status.mjs fail   --shot S03 [--error "chrome crashed"]
 *   node render-status.mjs done   [--state done|failed] [--note "..."]
 *   node render-status.mjs reset
 *
 * Flags anywhere: --out status.json  --fps 30  --aspect 9:16  --quiet  --push
 * No dependencies. Node 18+.
 */

import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";

const argv = process.argv.slice(2);
const cmd = (argv[0] || "").toLowerCase();

function flag(name, dflt = null) {
  const i = argv.indexOf("--" + name);
  if (i === -1) return dflt;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) return true;
  return v;
}
const has = (name) => argv.includes("--" + name);

const OUT = resolve(flag("out", "status.json"));
const QUIET = has("quiet");
const PUSH = has("push");
const say = (...a) => { if (!QUIET) console.log(...a); };
const now = () => new Date().toISOString();

function die(msg) { console.error("render-status: " + msg); process.exit(1); }

function blank() {
  return {
    schema: 1,
    updated_at: null,
    run: {
      id: null, state: "idle", note: null,
      started_at: null, finished_at: null,
      aspect: flag("aspect", "9:16"), fps: Number(flag("fps", 30)),
      shot_count: 0, frame_total: 0, frame_done: 0, elapsed_s: null,
    },
    current: null,
    shots: [],
  };
}

function load() {
  if (!existsSync(OUT)) return blank();
  try {
    const d = JSON.parse(readFileSync(OUT, "utf8"));
    if (!d.run) d.run = blank().run;
    if (!Array.isArray(d.shots)) d.shots = [];
    return d;
  } catch (e) {
    die("status.json is not valid JSON (" + e.message + "). Run `reset` to start it again.");
  }
}

function save(d) {
  d.updated_at = now();
  const shots = d.shots;
  d.run.shot_count = shots.length;
  d.run.frame_total = shots.reduce((n, s) => n + (s.frames || 0), 0);
  d.run.frame_done = shots.reduce((n, s) => n + (s.frames_done || 0), 0);
  const tmp = OUT + ".tmp";
  writeFileSync(tmp, JSON.stringify(d, null, 2) + "\n");
  renameSync(tmp, OUT);
  if (PUSH) push();
  say("status.json: " + d.run.state + (d.current ? " · shot " + d.current.shot : "") +
      " · " + d.run.frame_done + "/" + d.run.frame_total + " frames");
}

function push() {
  const dir = dirname(OUT);
  try {
    execFileSync("git", ["-C", dir, "add", "-A", "status.json"], { stdio: "ignore" });
    execFileSync("git", ["-C", dir, "commit", "-q", "-m", "status: " + now()], { stdio: "ignore" });
    execFileSync("git", ["-C", dir, "push", "-q"], { stdio: "ignore", timeout: 60000 });
  } catch (e) {
    console.error("render-status: wrote status.json but the push failed (" + (e.message || "git error") + "). The page will not update until it is pushed.");
  }
}

function shotIn(d, id) {
  if (!id) return d.current ? d.shots.find((s) => s.id === d.current.shot) : null;
  return d.shots.find((s) => s.id === id) || null;
}

function addShot(d, id, frames, title, register) {
  const s = {
    id, title: title || "", register: register || null,
    frames: Number(frames) || 0, frames_done: 0,
    state: "pending", started_at: null, finished_at: null,
    duration_s: null, note: null,
  };
  d.shots.push(s);
  return s;
}

function setCurrent(d, shot, elapsed_s) {
  const done = shot.frames_done || 0, total = shot.frames || 0;
  const started = shot.started_at ? Date.parse(shot.started_at) : Date.now();
  const elapsed = elapsed_s != null ? elapsed_s : (Date.now() - started) / 1000;
  const eta = done > 0 && total > 0 ? Math.round((elapsed / done) * (total - done)) : null;
  d.current = {
    shot: shot.id, title: shot.title || "", register: shot.register || null,
    frame: done, frames: total, frames_done: done,
    started_at: shot.started_at || now(),
    elapsed_s: Math.round(elapsed),
    eta_s: eta,
  };
}

// ---------------------------------------------------------------- commands

function runPlan() {
  const file = flag("file", "shots.json");
  if (!existsSync(file)) die("no shot list at " + file);
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const list = Array.isArray(raw) ? raw : raw.shots;
  if (!Array.isArray(list)) die("shot list must be an array, or an object with a shots array");
  const d = load();
  d.shots = list.map((s) => ({
    id: String(s.id ?? s.shot ?? ""),
    title: s.title || s.name || "",
    register: s.register || null,
    frames: Number(s.frames) || 0,
    frames_done: 0, state: "pending",
    started_at: null, finished_at: null, duration_s: null, note: null,
  }));
  if (d.shots.some((s) => !s.id)) die("every shot in the list needs an id");
  d.run.state = "idle";
  d.run.started_at = null;
  d.run.finished_at = null;
  d.run.note = null;
  d.run.elapsed_s = null;
  d.current = null;
  save(d);
}

function runStart() {
  const id = flag("shot");
  if (!id) die("start needs --shot S03");
  const d = load();
  if (!d.run.id) d.run.id = "run-" + new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  if (!d.run.started_at) d.run.started_at = now();
  d.run.state = "rendering";
  d.run.finished_at = null;
  let shot = shotIn(d, id);
  if (!shot) shot = addShot(d, id, flag("frames"), flag("title"), flag("register"));
  if (flag("frames") && flag("frames") !== true) shot.frames = Number(flag("frames"));
  if (flag("title") && flag("title") !== true) shot.title = flag("title");
  if (flag("register") && flag("register") !== true) shot.register = flag("register");
  shot.state = "rendering";
  shot.frames_done = 0;
  shot.started_at = now();
  shot.finished_at = null;
  shot.duration_s = null;
  shot.note = null;
  setCurrent(d, shot, 0);
  save(d);
}

function runTick() {
  const d = load();
  const shot = shotIn(d, flag("shot"));
  if (!shot) die("no shot to tick: pass --shot, or call start first");
  if (shot.state !== "rendering") { shot.state = "rendering"; shot.started_at = shot.started_at || now(); }
  const f = flag("frame");
  if (f !== null && f !== true) shot.frames_done = Number(f);
  else shot.frames_done = (shot.frames_done || 0) + 1;
  if (shot.frames && shot.frames_done > shot.frames) shot.frames_done = shot.frames;
  d.run.state = "rendering";
  setCurrent(d, shot);
  save(d);
}

function runFinish() {
  const d = load();
  const shot = shotIn(d, flag("shot"));
  if (!shot) die("no shot to finish: pass --shot");
  shot.state = "done";
  if (shot.frames) shot.frames_done = shot.frames;
  shot.finished_at = now();
  shot.duration_s = shot.started_at
    ? Math.round((Date.parse(shot.finished_at) - Date.parse(shot.started_at)) / 1000)
    : null;
  shot.note = null;
  d.current = null;
  if (d.shots.length && d.shots.every((s) => s.state === "done")) {
    d.run.state = "done";
    d.run.finished_at = now();
    if (d.run.started_at) d.run.elapsed_s = Math.round((Date.parse(d.run.finished_at) - Date.parse(d.run.started_at)) / 1000);
  }
  save(d);
}

function runFail() {
  const d = load();
  const shot = shotIn(d, flag("shot"));
  if (!shot) die("no shot to fail: pass --shot");
  shot.state = "failed";
  shot.note = String(flag("error", "failed") || "failed");
  shot.finished_at = now();
  if (shot.started_at) shot.duration_s = Math.round((Date.parse(shot.finished_at) - Date.parse(shot.started_at)) / 1000);
  d.current = null;
  save(d);
}

function runDone() {
  const d = load();
  const st = String(flag("state", "done"));
  if (!["done", "failed"].includes(st)) die("--state must be done or failed");
  d.run.state = st;
  d.run.finished_at = now();
  d.run.note = flag("note", null) === true ? null : flag("note", null);
  if (d.run.started_at) d.run.elapsed_s = Math.round((Date.parse(d.run.finished_at) - Date.parse(d.run.started_at)) / 1000);
  d.current = null;
  save(d);
}

function runReset() {
  const d = blank();
  save(d);
}

switch (cmd) {
  case "plan": runPlan(); break;
  case "start": runStart(); break;
  case "tick": runTick(); break;
  case "finish": runFinish(); break;
  case "fail": runFail(); break;
  case "done": runDone(); break;
  case "reset": runReset(); break;
  default:
    console.error("render-status.mjs — commands: plan, start, tick, finish, fail, done, reset");
    console.error("example: node render-status.mjs start --shot S03 --frames 144 --title \"Approach street\"");
    process.exit(cmd ? 1 : 0);
}
