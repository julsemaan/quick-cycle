"use strict";

// Every setting lives here: label, stepper behaviour and default value.
// Field keys double as phase kinds (see buildPhases and the CSS data-kind rules).
const FIELDS = [
  { key: "warmup", label: "Warm-up", step: 60, min: 0, max: 1800, value: 0, time: true },
  { key: "relaxed", label: "Relaxed", step: 15, min: 15, max: 1800, value: 240, time: true },
  { key: "intense", label: "Intense", step: 15, min: 15, max: 1800, value: 60, time: true },
  { key: "rounds", label: "Rounds", step: 1, min: 1, max: 50, value: 4 },
  { key: "cooldown", label: "Cool-down", step: 60, min: 0, max: 1800, value: 0, time: true },
];
const LABELS = Object.fromEntries(FIELDS.map((f) => [f.key, f.label]));
const STORAGE_KEY = "quick-cycle:settings";
const WORKOUT_KEY = "quick-cycle:workout";
const HISTORY_KEY = "quick-cycle:history";

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");
const fmt = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;
// Local date as "YYYY-MM-DD"; these keys sort and compare as strings.
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const settings = {
  ...Object.fromEntries(FIELDS.map((f) => [f.key, f.value])),
  ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"),
};

const saveSettings = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));

// Finished rides by day: { "YYYY-MM-DD": [{ total, relaxed, intense }] }, times in seconds.
// Named "rides" to avoid shadowing window.history.
const RIDE_FIELDS = [
  { key: "total", label: "Total", step: 60 },
  { key: "relaxed", label: "Relaxed", step: 15, kind: "relaxed" },
  { key: "intense", label: "Intense", step: 15, kind: "intense" },
];

// Backups and storage from before ride details hold a plain list of dates.
const toRides = (h) =>
  Array.isArray(h) ? Object.fromEntries(h.map((d) => [d, [{ total: 0, relaxed: 0, intense: 0 }]])) : h;
const countRides = (r) => Object.values(r).flat().length;
const sortedRides = () => Object.fromEntries(Object.entries(rides).sort());

let rides = toRides(JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}"));

const saveRides = () => localStorage.setItem(HISTORY_KEY, JSON.stringify(sortedRides()));

const rideOf = (s) => ({
  total: totalOf(buildPhases(s)),
  relaxed: s.relaxed * s.rounds,
  intense: s.intense * s.rounds,
});

function addRide(key, ride) {
  (rides[key] ??= []).push(ride);
  saveRides();
}

const record = (s, date = new Date()) => addRide(dayKey(date), rideOf(s));

function buildPhases(s) {
  const phases = [];
  const add = (kind, duration, round) => duration > 0 && phases.push({ kind, duration, round });
  add("warmup", s.warmup);
  for (let r = 1; r <= s.rounds; r++) {
    add("relaxed", s.relaxed, r);
    add("intense", s.intense, r);
  }
  add("cooldown", s.cooldown);
  let start = 0;
  for (const p of phases) {
    p.start = start;
    start += p.duration;
  }
  return phases;
}

const totalOf = (phases) => phases.at(-1).start + phases.at(-1).duration;

/* ---------- Setup screen ---------- */

function holdRepeat(button, action) {
  let timer;
  const stop = () => clearTimeout(timer);
  const loop = (delay) => (timer = setTimeout(() => (action(), loop(70)), delay));
  button.addEventListener("pointerdown", () => (action(), loop(400)));
  ["pointerup", "pointerleave", "pointercancel"].forEach((e) => button.addEventListener(e, stop));
  button.addEventListener("click", (e) => e.detail === 0 && action()); // keyboard
}

// A labelled −/+ row, shared by the settings and the ride details.
function stepperRow({ label, kind, step, min = 0, max = Infinity, format = fmt, get, set }) {
  const li = document.createElement("li");
  li.className = "field";
  if (kind) li.style.setProperty("--kind", `var(--${kind})`);
  li.innerHTML = `
    <span class="label">${label}</span>
    <div class="stepper">
      <button aria-label="Less ${label}">−</button>
      <output></output>
      <button aria-label="More ${label}">+</button>
    </div>`;
  const [minus, plus] = li.querySelectorAll("button");
  const output = li.querySelector("output");
  const show = () => (output.textContent = format(get()));
  const change = (dir) => {
    set(Math.min(max, Math.max(min, get() + dir * step)));
    show();
  };
  holdRepeat(minus, () => change(-1));
  holdRepeat(plus, () => change(1));
  show();
  return li;
}

const renderTotal = () => ($("setup-total").textContent = fmt(totalOf(buildPhases(settings))));

function renderSetup() {
  $("fields").replaceChildren(
    ...FIELDS.map((f) =>
      stepperRow({
        ...f,
        kind: f.time && f.key,
        format: f.time ? (v) => (v === 0 ? "Off" : fmt(v)) : String,
        get: () => settings[f.key],
        set: (v) => {
          settings[f.key] = v;
          saveSettings();
          renderTotal();
        },
      }),
    ),
  );
  renderTotal();
}

function showScreen(id) {
  for (const s of document.querySelectorAll(".screen")) s.hidden = s.id !== id;
}

/* ---------- History screen ---------- */

const monthStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), 1);
let month = monthStart();
let selected = null; // day key shown in the details panel

function renderCalendar() {
  const y = month.getFullYear();
  const m = month.getMonth();
  const today = dayKey(new Date());
  $("cal-title").textContent = month.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const grid = $("cal-days");
  grid.replaceChildren();
  let count = 0;
  for (let d = 1, date; (date = new Date(y, m, d)).getMonth() === m; d++) {
    const key = dayKey(date);
    const button = document.createElement("button");
    button.textContent = d;
    button.setAttribute("aria-pressed", key === selected);
    button.classList.toggle("done", key in rides);
    button.classList.toggle("today", key === today);
    button.disabled = key > today;
    if (d === 1) button.style.gridColumnStart = ((date.getDay() + 6) % 7) + 1; // Monday first
    button.addEventListener("click", () => {
      selected = key;
      renderCalendar();
    });
    count += rides[key]?.length ?? 0;
    grid.append(button);
  }
  $("cal-count").textContent = `${count} ${count === 1 ? "ride" : "rides"}`;
  $("cal-next").disabled = month >= monthStart();
  renderDay();
}

function renderDay() {
  $("day").hidden = !selected;
  if (!selected) return;
  const [y, m, d] = selected.split("-").map(Number);
  $("day-title").textContent = new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const list = rides[selected] ?? [];
  $("day-rides").replaceChildren(
    ...list.map((ride, i) => {
      const card = document.createElement("div");
      card.className = "ride";
      card.innerHTML = `<div class="ride-head"><span>Ride ${i + 1}</span><button>Remove</button></div>`;
      card.querySelector("button").addEventListener("click", () => {
        if (!confirm("Remove this ride?")) return;
        list.splice(i, 1);
        if (!list.length) delete rides[selected];
        saveRides();
        renderCalendar();
      });
      const fields = document.createElement("ul");
      fields.className = "fields";
      fields.append(
        ...RIDE_FIELDS.map((f) =>
          stepperRow({
            ...f,
            get: () => ride[f.key],
            set: (v) => {
              ride[f.key] = v;
              saveRides();
            },
          }),
        ),
      );
      card.append(fields);
      return card;
    }),
  );
}

function openHistory() {
  month = monthStart();
  selected = dayKey(new Date());
  renderCalendar();
  showScreen("history");
}

function shiftMonth(dir) {
  month = new Date(month.getFullYear(), month.getMonth() + dir, 1);
  selected = null;
  renderCalendar();
}

async function backup() {
  const data = { app: "quick-cycle", version: 2, history: sortedRides(), settings };
  const file = new File([JSON.stringify(data, null, 2)], `quick-cycle-${dayKey(new Date())}.json`, {
    type: "application/json",
  });
  if (navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file] }).catch(() => {}); // cancelled
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href));
}

async function restore(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {}
  if (!(data?.history instanceof Object)) return alert("This file isn't a Quick Cycle backup.");
  const restored = toRides(data.history);
  if (!confirm(`Replace ${countRides(rides)} rides with ${countRides(restored)} from the backup?`)) return;
  rides = restored;
  Object.assign(settings, data.settings);
  saveRides();
  saveSettings();
  renderSetup();
  renderCalendar();
}

/* ---------- Device: full screen, wake lock, sound, vibration ---------- */

function enterFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement) return;
  if (el.requestFullscreen) el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  else el.webkitRequestFullscreen?.();
}

let wakeLock = null;

async function requestWakeLock() {
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", renderWake);
  } catch {
    wakeLock = null; // unsupported or refused; the indicator tells the rider
  }
  renderWake();
}

function releaseWakeLock() {
  wakeLock?.release();
  wakeLock = null;
}

function renderWake() {
  $("w-wake").textContent =
    wakeLock && !wakeLock.released ? "" : "Screen may sleep: check auto-lock";
}

// The browser drops the wake lock whenever the page is hidden, and throttles
// the tick, so catch up as soon as the rider comes back.
document.addEventListener("visibilitychange", () => {
  if (workout && document.visibilityState === "visible") {
    requestWakeLock();
    tick();
  }
});

let audio;

function tone(freq, duration, delay = 0) {
  const t = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.6, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

const CUES = {
  countdown: { tones: [[660, 0.12, 0]], vibrate: 80 },
  intense: { tones: [[880, 0.15, 0], [1175, 0.15, 0.18], [1568, 0.45, 0.36]], vibrate: [200, 100, 200, 100, 400] },
  easy: { tones: [[784, 0.2, 0], [523, 0.5, 0.22]], vibrate: 400 },
  finish: { tones: [[523, 0.2, 0], [659, 0.2, 0.2], [784, 0.2, 0.4], [1047, 0.7, 0.6]], vibrate: [300, 100, 300, 100, 600] },
};

function cue(name) {
  const { tones, vibrate } = CUES[name];
  tones.forEach(([f, d, delay]) => tone(f, d, delay));
  navigator.vibrate?.(vibrate);
}

/* ---------- Workout ---------- */

// All state derives from elapsed wall-clock time, so the clock never drifts
// and keeps running while the page is in the background. The run is saved so
// it can be continued after the browser reloads or discards the page.
let workout = null;

const elapsedMs = (w = workout) => w.offset + (w.resumedAt ? Date.now() - w.resumedAt : 0);

function save() {
  const { settings, offset, resumedAt } = workout;
  localStorage.setItem(WORKOUT_KEY, JSON.stringify({ settings, offset, resumedAt }));
}

// Returns the saved run, or null when there is none or it ended while away.
function loadSaved() {
  const saved = JSON.parse(localStorage.getItem(WORKOUT_KEY));
  if (!saved) return null;
  const left = totalOf(buildPhases(saved.settings)) - elapsedMs(saved) / 1000;
  if (left > 0) return { ...saved, left };
  record(saved.settings, new Date(Date.now() + left * 1000));
  localStorage.removeItem(WORKOUT_KEY);
  return null;
}

function renderContinue() {
  const saved = loadSaved();
  $("continue").hidden = !saved;
  if (saved) $("continue").textContent = `Continue · ${fmt(Math.ceil(saved.left))} left`;
}

function start(saved = { settings: { ...settings }, offset: 0, resumedAt: Date.now() }) {
  audio ??= new AudioContext();
  audio.resume();
  enterFullscreen();
  requestWakeLock();

  const phases = buildPhases(saved.settings);
  workout = {
    ...saved,
    phases,
    total: totalOf(phases),
    index: -1,
    left: null,
    timer: setInterval(tick, 100),
  };
  save();
  renderPaused();
  showScreen("workout");
  tick();
}

function tick() {
  const t = elapsedMs() / 1000;
  if (t >= workout.total) return finish();

  const i = workout.phases.findLastIndex((p) => p.start <= t);
  const phase = workout.phases[i];
  const left = Math.ceil(phase.start + phase.duration - t);

  if (i !== workout.index) {
    workout.index = i;
    renderPhase(phase, workout.phases[i + 1]);
    cue(phase.kind === "intense" ? "intense" : "easy");
  }
  if (left !== workout.left) {
    workout.left = left;
    $("w-time").textContent = fmt(left);
    $("w-remaining").textContent = `${fmt(Math.ceil(workout.total - t))} left`;
    if (left <= 3 && workout.resumedAt) cue("countdown");
  }
  $("w-phase-bar").style.width = `${((t - phase.start) / phase.duration) * 100}%`;
  $("w-total-bar").style.width = `${(t / workout.total) * 100}%`;
}

function renderPhase(phase, next) {
  $("workout").dataset.kind = phase.kind;
  $("w-phase").textContent = LABELS[phase.kind];
  $("w-round").textContent = phase.round ? `Round ${phase.round}/${workout.settings.rounds}` : "";
  $("w-next").textContent = next ? `Next: ${LABELS[next.kind]} ${fmt(next.duration)}` : "Last one!";
}

function renderPaused() {
  const paused = !workout.resumedAt;
  $("workout").classList.toggle("paused", paused);
  $("pause").textContent = paused ? "Resume" : "Pause";
  $("end").hidden = !paused;
}

function togglePause() {
  if (workout.resumedAt) {
    workout.offset = elapsedMs();
    workout.resumedAt = null;
  } else {
    workout.resumedAt = Date.now();
  }
  save();
  renderPaused();
}

function skip() {
  const phase = workout.phases[workout.index];
  workout.offset += (phase.start + phase.duration) * 1000 - elapsedMs();
  save();
  tick();
}

function stop() {
  clearInterval(workout.timer);
  releaseWakeLock();
  localStorage.removeItem(WORKOUT_KEY);
  workout = null;
  renderContinue();
}

function finish() {
  record(workout.settings);
  $("done-summary").textContent = `${fmt(workout.total)} · ${workout.settings.rounds} rounds`;
  stop();
  cue("finish");
  showScreen("done");
}

function end() {
  stop();
  showScreen("setup");
}

renderSetup();
renderContinue();
$("start").addEventListener("click", () => start());
$("continue").addEventListener("click", () => start(loadSaved()));
$("pause").addEventListener("click", togglePause);
$("skip").addEventListener("click", skip);
$("end").addEventListener("click", end);
$("back").addEventListener("click", () => showScreen("setup"));
$("open-history").addEventListener("click", openHistory);
$("add-ride").addEventListener("click", () => {
  addRide(selected, rideOf(settings));
  renderCalendar();
});
$("history-back").addEventListener("click", () => showScreen("setup"));
$("cal-prev").addEventListener("click", () => shiftMonth(-1));
$("cal-next").addEventListener("click", () => shiftMonth(1));
$("backup").addEventListener("click", backup);
$("restore").addEventListener("click", () => $("restore-file").click());
$("restore-file").addEventListener("change", (e) => {
  restore(e.target.files[0]);
  e.target.value = "";
});
