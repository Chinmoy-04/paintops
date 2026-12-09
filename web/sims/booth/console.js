// The booth console, a fixed 1600 x 900 layout over the canvas: the booth's name, the line speed (the one input), the
// reciprocators, film build against its spec band, the booth's live telemetry from the PaintOps API, the latest event
// with a leader to its marker, the camera views and the tour chip. update(s) redraws it from one frame's state.
// Styling follows DESIGN.md: dark epoxy panels with 1 px borders, colour only for state, Geist for text, monospace for ids.
import geist from '../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2';
import {COL} from './booth.js';
import {CREDITS} from './models.js';
import {COAT, DEFECT_TEXT, P} from './kin.js';

export const VIEWS = ['hero', 'side', 'guns', 'top'];
export const VIEW_LABEL = {hero: 'Hero', side: 'Side', guns: 'Guns', top: 'Top'};

const CSS = `
@font-face{font-family:'Geist';font-weight:100 900;font-style:normal;font-display:block;src:url(data:font/woff2;base64,${geist}) format('woff2')}
html,body{background:${COL.bg}}
#app{font-family:Geist,system-ui,sans-serif;color:${COL.fg};font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.ui{position:absolute;inset:0;pointer-events:none}
.mo{font-family:'JetBrains Mono',ui-monospace,monospace}
.pn{position:absolute;background:rgba(27,31,34,.94);border:1px solid #2c3236;border-radius:4.8px;padding:14px 16px}
.pt{font-size:13px;font-weight:600;display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px}
.pt small{font-size:11px;font-weight:400;color:${COL.muted}}
.row{display:flex;justify-content:space-between;font-size:13px;line-height:22px}
.row span:first-child{color:${COL.muted}}
.big{font-size:40px;font-weight:600;letter-spacing:-1px;line-height:1}
.big small{font-size:15px;font-weight:400;color:${COL.muted};margin-left:6px;letter-spacing:0}
.note{font-size:11px;color:${COL.muted};line-height:1.45}
.bar{position:relative;height:8px;border-radius:2px;background:#2c3236;margin:8px 0 4px}
.bar i{position:absolute;top:0;bottom:0;left:0;border-radius:2px}
.bar b{position:absolute;top:-4px;bottom:-4px;width:2px;background:${COL.fg}}
.state{display:inline-flex;align-items:center;gap:6px;font-size:12px}
.state i{width:8px;height:8px;border-radius:2px;display:block}
.bt{pointer-events:auto;cursor:pointer;height:28px;padding:0 12px;border:1px solid #3a4146;border-radius:4.8px;background:${COL.bg};color:${COL.fg};font:500 12px Geist,system-ui,sans-serif}
.bt:hover{border-color:${COL.muted}}
.bt[aria-pressed=true]{background:#2c3236;border-color:${COL.fg}}
.bt:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid ${COL.wait};outline-offset:2px}
a{color:${COL.fg};pointer-events:auto}
input[type=range]{pointer-events:auto;width:100%;accent-color:${COL.run};margin:10px 0 2px;cursor:pointer}
.ticks{display:flex;justify-content:space-between;font-size:10px;color:${COL.muted}}
.stamp{display:inline-block;border:1px solid ${COL.wait};color:${COL.wait};font:600 10px 'JetBrains Mono',monospace;letter-spacing:1px;padding:1px 5px;border-radius:2px;vertical-align:middle}
.gun{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:${COL.muted};margin-right:14px}
.gun i{width:8px;height:8px;border-radius:50%;border:1px solid ${COL.idle}}
.gun.on{color:${COL.fg}}
.gun.on i{background:${COL.run};border-color:${COL.run};box-shadow:0 0 8px ${COL.run}}
.tour{position:absolute;left:800px;top:28px;transform:translateX(-50%);pointer-events:auto;cursor:pointer;display:flex;align-items:center;gap:8px;height:28px;padding:0 12px;border:1px solid #3a4146;border-radius:4.8px;background:rgba(20,24,27,.9);color:${COL.fg};font:500 12px Geist,system-ui,sans-serif}
.tour i{width:7px;height:7px;border-radius:50%;background:${COL.run}}
.tour.on i{animation:blink 1.2s steps(2) infinite}
@keyframes blink{50%{opacity:.2}}
@media (prefers-reduced-motion:reduce){.tour.on i{animation:none}}
`;

const el = (h) => {
  const d = document.createElement('div');
  d.innerHTML = h.trim();
  return d.firstElementChild;
};
const f1 = (n) => n.toFixed(1);
const ago = (iso) => {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z').getTime()) / 1000;
  if (s < 60) return `${Math.max(0, Math.round(s))} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

export function createConsole(app, {home = null} = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const ui = el(`<div class="ui"></div>`);
  app.appendChild(ui);
  const add = (h) => {
    const n = el(h);
    ui.appendChild(n);
    return n;
  };

  // ---- header
  const head = add(`<div style="position:absolute;left:40px;top:30px">
    <div class="note">${home ? `<a href="${home}">← Control room</a> · ` : ''}PaintOps booth close-up <span class="stamp">SYNTHETIC</span></div>
    <div class="mo" data-k="id" style="font-size:30px;font-weight:600;margin-top:6px">BOOTH</div>
    <div class="note" data-k="sub" style="font-size:13px"></div>
  </div>`);

  // ---- line speed (the input)
  const speed = add(`<div class="pn" style="left:40px;top:150px;width:300px">
    <div class="pt">Line speed <small>the one input</small></div>
    <div class="big" data-k="v">0<small>m/min</small></div>
    <input type="range" min="${P.speedRange[0]}" max="${P.speedRange[1]}" step="0.1" aria-label="Line speed in metres per minute">
    <div class="ticks"><span>${P.speedRange[0]}</span><span>nominal ${P.nominal}</span><span>${P.speedRange[1]}</span></div>
    <div style="margin-top:10px">
      <div class="row"><span>Bodies per hour</span><span data-k="bph"></span></div>
      <div class="row"><span>Time in booth</span><span data-k="dwell"></span></div>
    </div>
  </div>`);
  const slider = speed.querySelector('input');

  // ---- reciprocators
  const recip = add(`<div class="pn" style="left:40px;top:410px;width:300px">
    <div class="pt">Reciprocators <small>track the conveyor</small></div>
    <div class="row"><span>Gun speed</span><span data-k="u"></span></div>
    <div class="bar"><i data-k="ubar"></i></div>
    <div class="row"><span>Strokes per minute</span><span data-k="spm"></span></div>
    <div class="row"><span>Pass overlap</span><span data-k="ov"></span></div>
    <div class="bar"><i data-k="ovbar"></i><b style="left:50%" title="target"></b></div>
    <div class="note" data-k="ovnote" style="min-height:32px"></div>
    <div style="margin-top:8px"><span class="gun" data-k="gside"><i></i>Side guns</span><span class="gun" data-k="gtop"><i></i>Overhead gun</span></div>
  </div>`);

  // ---- film build
  const film = add(`<div class="pn" style="left:1260px;top:150px;width:300px">
    <div class="pt">Film build <small data-k="coat"></small></div>
    <div class="big" data-k="film">0<small>µm dry</small></div>
    <div class="bar" style="height:10px"><i data-k="band" style="background:rgba(93,200,121,.35)"></i><b data-k="fmark"></b></div>
    <div class="ticks"><span>0</span><span>40</span><span>80 µm</span></div>
    <div style="margin-top:8px"><span class="state" data-k="fstate"><i></i><span></span></span></div>
    <div class="note" data-k="formula" style="margin-top:8px"></div>
  </div>`);

  // ---- booth telemetry (from the API)
  const tele = add(`<div class="pn" style="left:1260px;top:420px;width:300px">
    <div class="pt">Booth telemetry <small data-k="src"></small></div>
    <div data-k="rows"></div>
    <div class="note" data-k="tnote" style="margin-top:6px"></div>
  </div>`);

  // ---- latest event, with a leader to its marker
  const event = add(`<div class="pn" style="left:40px;top:712px;width:420px">
    <div class="pt">Latest event at this booth <small data-k="eago"></small></div>
    <div data-k="ebody" class="note"></div>
  </div>`);
  const leader = add(`<svg style="position:absolute;left:0;top:0" width="1600" height="900"><path fill="none" stroke="${COL.fail}" stroke-width="1.2" stroke-dasharray="4 3"/><circle r="3" fill="${COL.fail}"/></svg>`);

  // ---- views and tour
  const views = add(`<div style="position:absolute;left:800px;top:848px;transform:translateX(-50%);display:flex;gap:6px" role="group" aria-label="Camera view"></div>`);
  const btn = {};
  for (const v of VIEWS) {
    const b = el(`<button class="bt" type="button" aria-pressed="false">${VIEW_LABEL[v]}</button>`);
    views.appendChild(b);
    btn[v] = b;
  }
  const tour = add(`<button class="tour" type="button"><i></i><span></span></button>`);
  const hint = add(`<div class="note" style="position:absolute;left:1260px;top:858px;width:300px;text-align:right">Drag to orbit, scroll to zoom</div>`);
  void hint;
  // CC BY 4.0 asks for title, author, source, licence and whether it was changed
  const credits = add(`<div class="note" style="position:absolute;left:40px;top:852px;width:620px;font-size:10px;line-height:1.4">
    3D models, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, modified (parts removed, rescaled, compressed; robot re-jointed, its printed model name removed):
    ${CREDITS.map((c) => `<a href="${c.url}">${c.title}</a> by ${c.author}`).join(' · ')}</div>`);
  void credits;

  const q = (root, k) => root.querySelector(`[data-k="${k}"]`);
  const set = (root, k, v) => {
    const n = q(root, k);
    if (n.textContent !== v) n.textContent = v;
  };
  const html = (root, k, v) => {
    const n = q(root, k);
    if (n.innerHTML !== v) n.innerHTML = v;
  };

  /**
   * s: {booth: {id, coat, line}, r (kin readouts), guns: {sideOn, topOn}, telemetry: {status, data, at},
   *     event: {status, data}, marker: [x, y] | null, view, tour (bool)}
   */
  const update = (s) => {
    set(head, 'id', s.booth.id);
    set(head, 'sub', `${COAT[s.booth.coat] ?? s.booth.coat} booth${s.booth.line ? ` · ${s.booth.line}` : ''}`);

    const r = s.r;
    html(speed, 'v', `${f1(r.vMin)}<small>m/min</small>`);
    if (document.activeElement !== slider && Math.abs(Number(slider.value) - r.vMin) > 0.05) slider.value = String(r.vMin);
    set(speed, 'bph', r.bodiesPerHour.toFixed(0));
    set(speed, 'dwell', `${r.dwell.toFixed(0)} s`);

    set(recip, 'u', `${r.u.toFixed(2)} m/s of ${P.gunMax}`);
    Object.assign(q(recip, 'ubar').style, {width: `${(100 * r.u) / P.gunMax}%`, background: r.limited ? COL.fail : COL.run});
    set(recip, 'spm', r.strokesPerMin.toFixed(1));
    set(recip, 'ov', `${Math.round(r.overlap * 100)} %`);
    Object.assign(q(recip, 'ovbar').style, {width: `${Math.max(0, r.overlap) * 100}%`, background: r.overlap < 0.4 ? COL.fail : COL.ok});
    set(
      recip,
      'ovnote',
      r.limited
        ? `Guns at top speed: passes no longer overlap by half, so stripes can show (uneven coverage).`
        : `Gun speed follows the line to keep each pass half over the last.`,
    );
    q(recip, 'gside').classList.toggle('on', s.guns.sideOn);
    q(recip, 'gtop').classList.toggle('on', s.guns.topOn);

    const [lo, hi] = r.spec;
    set(film, 'coat', `${COAT[s.booth.coat] ?? ''} spec ${lo}–${hi} µm`);
    html(film, 'film', `${r.film.toFixed(0)}<small>µm dry</small>`);
    const X = (um) => `${Math.min(100, Math.max(0, (um / 80) * 100))}%`;
    Object.assign(q(film, 'band').style, {left: X(lo), width: `calc(${X(hi)} - ${X(lo)})`});
    q(film, 'fmark').style.left = X(r.film);
    const fs = q(film, 'fstate');
    fs.querySelector('i').style.background = r.filmState === 'ok' ? COL.ok : COL.fail;
    fs.querySelector('span').textContent =
      r.filmState === 'ok' ? 'In spec' : r.filmState === 'thin' ? `Thin: below ${lo} µm (poor gloss, low protection)` : `Heavy: above ${hi} µm (sag risk)`;
    set(
      film,
      'formula',
      `${P.guns} guns × ${r.flow.toFixed(0)} cc/min × ${P.solids * 100} % solids × ${P.te * 100} % transfer, spread over ${f1(r.vMin)} m/min × ${(2 * P.side.stroke + P.top.stroke).toFixed(1)} m of body.`,
    );

    const t = s.telemetry;
    set(tele, 'src', t.source);
    if (t.data) {
      const d = t.data;
      html(
        tele,
        'rows',
        [
          ['Temperature', `${d.temperature_c.toFixed(1)} °C`],
          ['Humidity', `${d.humidity_pct.toFixed(1)} %`],
          ['Downdraft airflow', `${d.airflow_m_s.toFixed(2)} m/s`],
          ['Filter pressure drop', `${d.filter_dp_pa.toFixed(0)} Pa`],
          ['Reading taken', ago(d.ts)],
        ]
          .map(([a, b]) => `<div class="row"><span>${a}</span><span>${b}</span></div>`)
          .join(''),
      );
      set(tele, 'tnote', t.note ?? 'The falling air in the booth moves at this airflow.');
    } else {
      html(tele, 'rows', '');
      set(tele, 'tnote', t.note ?? 'No telemetry.');
    }

    const e = s.event;
    if (e.data) {
      const d = e.data;
      set(event, 'eago', ago(d.created_at));
      html(
        event,
        'ebody',
        `<div class="state" style="font-size:14px;color:${COL.fg};margin-bottom:6px"><i style="background:${COL.fail}"></i>${DEFECT_TEXT[d.defect_type] ?? d.defect_type}</div>` +
          `<div class="mo" style="font-size:11px">${d.event_id} · ${d.status.replaceAll('_', ' ')}</div>` +
          `<div style="margin-top:6px">Marker position is illustrative: an event records the defect type, not where on the body it is.` +
          (d.href ? ` <a href="${d.href}">Open investigation</a>` : '') +
          `</div>`,
      );
    } else {
      set(event, 'eago', '');
      html(event, 'ebody', e.note ?? 'No events at this booth yet.');
    }
    const path = leader.querySelector('path');
    const dot = leader.querySelector('circle');
    // the leader only runs to a marker that is in the clear middle of the picture, between the panel columns
    if (e.data && s.marker && s.marker[0] > 360 && s.marker[0] < 1240 && s.marker[1] > 60 && s.marker[1] < 840) {
      const [mx, my] = s.marker;
      const x0 = 460;
      const y0 = 740;
      path.setAttribute('d', `M${x0} ${y0} L${x0 + 30} ${y0} L${mx} ${my}`);
      dot.setAttribute('cx', mx);
      dot.setAttribute('cy', my);
      leader.style.display = '';
    } else leader.style.display = 'none';

    for (const v of VIEWS) btn[v].setAttribute('aria-pressed', String(v === s.view));
    tour.classList.toggle('on', s.tour);
    const label = s.tour ? 'Auto tour: click anywhere to take over' : 'Resume tour';
    if (tour.lastChild.textContent !== label) tour.lastChild.textContent = label;
  };

  return {root: ui, slider, btn, tour, update};
}
