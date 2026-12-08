// The booth tour's SCRIPT of operator moves (line speed and camera view), used by the recorded film and by the live
// page's auto tour, with the camera views and pure helpers to read them at any time t.

const D2R = Math.PI / 180;
const smoother = (x) => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * u * (u * (u * 6 - 15) + 10);
};

// t (s): set the line speed (m/min, ramped over `ramp` s) and/or cut to a view. Times also go to timeline.json.
export const SCRIPT = [
  {t: 0, view: 'hero', speed: 3.5},
  {t: 5, view: 'guns'},
  {t: 8.5, speed: 6.6, ramp: 3},
  {t: 14, view: 'side'},
  {t: 17, speed: 2.2, ramp: 3},
  {t: 21.5, view: 'top'},
  {t: 24.5, view: 'hero', speed: 3.5, ramp: 2},
];
export const DURATION = 29;

export function speedAt(t) {
  let v = SCRIPT[0].speed;
  for (const e of SCRIPT) {
    if (e.speed === undefined || e.t > t) continue;
    const prev = v;
    v = prev + (e.speed - prev) * smoother((t - e.t) / (e.ramp ?? 0.001));
  }
  return v;
}

export const viewAt = (t) => {
  const e = SCRIPT.filter((x) => x.view && x.t <= t).pop() ?? SCRIPT[0];
  return [e.t, e.view];
};

// Views in degrees and metres; `since` is the time in the view, for a slow drift so a held shot still lives.
export const VIEW_FN = {
  hero: (s) => ({tx: 0.2, ty: 1.1, tz: 0, az: 30 + 1.0 * s, el: 22, d: 16.5, sx: 0}),
  side: (s) => ({tx: 0, ty: 1.15, tz: 0, az: 2 + 0.5 * s, el: 7, d: 11.5, sx: 0}),
  // through the cut wall to the far side gun, clear of the near column
  guns: (s) => ({tx: -0.4, ty: 1.25, tz: -0.6, az: 24 - 0.6 * s, el: 13, d: 8.6, sx: 0}),
  top: (s) => ({tx: 0.6, ty: 1.0, tz: 0, az: 10 + 1 * s, el: 62, d: 12.5, sx: 0}),
};

export const camAt = (t) => {
  const [t0, v] = viewAt(t);
  const cur = VIEW_FN[v](t - t0);
  // ease from the previous view over 1.2 s
  const prevEvent = SCRIPT.filter((x) => x.view && x.t < t0).pop();
  if (!prevEvent) return cur;
  const from = VIEW_FN[prevEvent.view](t0 - prevEvent.t);
  const k = smoother((t - t0) / 1.2);
  const out = {};
  for (const key of Object.keys(cur)) out[key] = from[key] + (cur[key] - from[key]) * k;
  return out;
};

export const toRad = (c) => ({...c, az: c.az * D2R, el: c.el * D2R});
