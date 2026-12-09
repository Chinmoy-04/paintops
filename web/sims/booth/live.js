// The booth as a page you drive: ?booth=BOOTH-03&api=http://localhost:8000. The line speed slider is the one input; the
// views, an orbit you drag and a zoom on the wheel move the camera. The telemetry panel and the airflow in the booth
// come from GET /api/booths, the latest event from GET /api/investigations, both refreshed every 15 s. Left alone the
// page plays the film's SCRIPT as an auto tour, looped; a click, drag, wheel or key hands control to the visitor and
// 25 s of quiet hands it back. With reduced motion the tour stays off and views cut instead of gliding.
import {createConsole, VIEWS} from './console.js';
import {camAt, DURATION, speedAt, toRad, VIEW_FN, viewAt} from './script.js';
import {P, phaseRate, readouts} from './kin.js';
import {loadModels} from './models.js';
import {createStage} from './stage.js';

const W = 1600;
const H = 900;
const IDLE = 25;
const REFRESH = 15;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

const CSS = `
html,body{overflow:hidden}
#app{position:absolute!important;inset:auto!important;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0}
#gl{touch-action:none;cursor:grab}
#gl.drag{cursor:grabbing}
`;

/** Booth, telemetry and latest event for the booth in the URL. Errors become notes; nothing is made up. */
function createData(boothId, api, home) {
  const state = {
    booth: {id: boothId, coat: 'clear', line: ''},
    telemetry: {source: 'loading', data: null, note: `Reading ${api}/api/booths …`},
    event: {data: null, note: 'Loading …'},
  };
  const load = async () => {
    try {
      const booths = await fetch(`${api}/api/booths`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
      const b = booths.find((x) => x.booth_id === boothId);
      if (!b) {
        state.telemetry = {source: 'not found', data: null, note: `The API has no booth called ${boothId}.`};
      } else {
        state.booth = {id: b.booth_id, coat: b.booth_type, line: b.production_line};
        state.telemetry = b.latest_telemetry
          ? {source: 'live from the API', data: b.latest_telemetry}
          : {source: 'live from the API', data: null, note: 'No telemetry recorded for this booth yet.'};
      }
      const list = await fetch(`${api}/api/investigations`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
      const latest = list.find((i) => i.booth_id === boothId);
      state.event = latest
        ? {data: {...latest, href: home ? `${home}#/investigations/${latest.investigation_id}` : null}}
        : {data: null, note: 'No events at this booth yet.'};
    } catch (e) {
      state.telemetry = {source: 'unreachable', data: null, note: `Cannot reach the PaintOps API at ${api} (${e.message}). Telemetry is not shown rather than guessed.`};
      state.event = {data: null, note: 'Cannot reach the API.'};
    }
  };
  return {state, load};
}

export async function runLive() {
  const q = new URLSearchParams(location.search);
  const boothId = q.get('booth') || 'BOOTH-03';
  const api = (q.get('api') || 'http://localhost:8000').replace(/\/$/, '');
  const home = location.protocol === 'file:' ? null : new URL('../', location.href).href;
  document.title = `${boothId} close-up · PaintOps`;

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const app = document.getElementById('app');
  const canvas = document.createElement('canvas');
  canvas.id = 'gl';
  canvas.setAttribute('aria-label', `3D view of ${boothId}: the spray booth, conveyor, bodies and reciprocators`);
  app.appendChild(canvas);
  const st = createStage({canvas, models: await loadModels()});
  const ui = createConsole(app, {home});
  const data = createData(boothId, api, home);
  data.load();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- quality tiers: drop a tier when frames run slow
  const TIERS = [
    {shadow: 2048, pr: 2},
    {shadow: 1024, pr: 1.5},
    {shadow: 0, pr: 1},
  ];
  const light = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
  let tier = light ? 2 : 0;
  let scale = 1;
  const fit = () => {
    scale = Math.min(innerWidth / W, innerHeight / H);
    app.style.transform = `translate(${(innerWidth - W * scale) / 2}px, ${(innerHeight - H * scale) / 2}px) scale(${scale})`;
    st.resize(W, H, clamp((devicePixelRatio || 1) * scale, 0.75, TIERS[tier].pr));
  };
  const applyTier = () => {
    st.setQuality(TIERS[tier]);
    fit();
  };
  applyTier();
  addEventListener('resize', fit);

  // ---- state
  let T = 0;
  let dist = 2.2;
  let phase = 0;
  let vMin = P.nominal;
  let view = 'hero';
  let viewAt0 = 0;
  const off = {az: 0, el: 0, k: 1};
  const cam = {...VIEW_FN.hero(0)};
  const AP = {on: !reduced, t0: 0};
  let lastInput = 0;
  let lastLoad = 0;

  const startTour = () => {
    AP.on = true;
    AP.t0 = T;
    Object.assign(off, {az: 0, el: 0, k: 1});
  };
  const takeOver = () => {
    lastInput = T;
    if (!AP.on) return;
    AP.on = false;
    const cyc = (T - AP.t0) % DURATION;
    const [t0, v] = viewAt(cyc);
    view = v;
    viewAt0 = T - (cyc - t0);
  };
  ui.tour.addEventListener('click', (e) => {
    e.stopPropagation();
    lastInput = T;
    if (AP.on) takeOver();
    else startTour();
  });
  addEventListener('pointerdown', (e) => {
    if (!ui.tour.contains(e.target)) takeOver();
  });
  addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    takeOver();
    const v = {1: 'hero', 2: 'side', 3: 'guns', 4: 'top'}[e.key];
    if (v) ui.btn[v].click();
  });
  ui.slider.addEventListener('input', () => {
    takeOver();
    vMin = Number(ui.slider.value);
  });
  for (const v of VIEWS)
    ui.btn[v].addEventListener('click', () => {
      takeOver();
      view = v;
      viewAt0 = T;
      Object.assign(off, {az: 0, el: 0, k: 1});
    });

  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = {x: e.clientX, y: e.clientY};
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('drag');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    off.az -= ((e.clientX - drag.x) / scale) * 0.3;
    off.el = clamp(off.el + ((e.clientY - drag.y) / scale) * 0.2, -15, 60);
    drag = {x: e.clientX, y: e.clientY};
    lastInput = T;
  });
  const endDrag = () => {
    drag = null;
    canvas.classList.remove('drag');
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      takeOver();
      off.k = clamp(off.k * Math.exp(e.deltaY * 0.0012), 0.4, 2.2);
    },
    {passive: false},
  );

  // ---- the frame
  let last = performance.now();
  const perf = {n: 0, sum: 0, slow: 0, age: 0};
  const frame = (now) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    T += dt;
    if (T - lastLoad > REFRESH) {
      lastLoad = T;
      data.load();
    }
    if (tier < TIERS.length - 1) {
      perf.age += dt;
      if (perf.age > 0.6) {
        perf.sum += dt;
        perf.n++;
        if (perf.sum >= 0.5 && perf.n >= 6) {
          perf.slow = perf.sum / perf.n > 0.022 ? perf.slow + 1 : 0;
          perf.sum = 0;
          perf.n = 0;
          if (perf.slow >= 2) {
            tier++;
            applyTier();
            Object.assign(perf, {age: 0, slow: 0});
          }
        }
      }
    }

    let tgt;
    if (AP.on) {
      const cyc = (T - AP.t0) % DURATION;
      vMin = speedAt(cyc);
      view = viewAt(cyc)[1];
      tgt = camAt(cyc);
    } else {
      if (!reduced && T - lastInput > IDLE) startTour();
      tgt = VIEW_FN[view](reduced ? 0 : T - viewAt0);
      tgt.az += off.az;
      tgt.el = clamp(tgt.el + off.el, -10, 85);
      tgt.d *= off.k;
    }
    dist += (vMin / 60) * dt;
    phase += phaseRate(vMin) * dt;

    const k = reduced ? 1 : 1 - Math.exp(-dt / (AP.on ? 0.15 : 0.35));
    cam.az += wrap(tgt.az - cam.az) * k;
    for (const key of ['tx', 'ty', 'tz', 'el', 'd', 'sx']) cam[key] += (tgt[key] - cam[key]) * k;

    const s = data.state;
    const r = readouts(vMin, s.booth.coat);
    const info = st.frame(
      {dist, phase, t: T, airflow: s.telemetry.data?.airflow_m_s ?? null, film: r.film, spec: r.spec, defect: s.event.data?.defect_type ?? null},
      toRad(cam),
    );
    ui.update({
      booth: s.booth,
      r,
      guns: info,
      telemetry: s.telemetry,
      event: s.event,
      marker: info.marker ? st.project(info.marker) : null,
      view,
      tour: AP.on,
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.LIVE = {st, data, startTour, takeOver, get tier() {
    return tier;
  }};
}
