// The recorded booth tour. render(t) is a pure function of t: the conveyor distance and the reciprocator phase are
// integrated from the SCRIPT (script.js) once at load into typed arrays, and render only reads them. The API panels
// show a fixed synthetic snapshot, because the film is rendered offline.
import {runSim} from 'teardown-kit/runtime.js';
import {createConsole} from './console.js';
import {loadModels} from './models.js';
import {phaseRate, readouts} from './kin.js';
import {camAt, DURATION, speedAt, toRad, viewAt} from './script.js';
import {createStage} from './stage.js';

// What the film shows for the API panels: a fixed synthetic snapshot (the film is rendered offline, with no API).
export const FILM_BOOTH = {id: 'BOOTH-03', coat: 'clear', line: 'PAINT-LINE-01'};
export const FILM_TELEMETRY = {
  source: 'snapshot',
  data: {temperature_c: 23.8, humidity_pct: 70.8, airflow_m_s: 1.72, filter_dp_pa: 135, ts: null},
  note: 'Synthetic snapshot of BOOTH-03 (humidity up, airflow down).',
};
export const FILM_EVENT = {data: {defect_type: 'orange_peel', event_id: 'QC-SYNTHETIC', status: 'awaiting_approval', created_at: null}};

export function run() {
  const DEFAULTS = {duration: DURATION, fps: 60, theme: 'dark', hud: {enabled: false}, director: {enabled: false}};
  runSim(DEFAULTS, async ({canvas}) => {
    const app = document.getElementById('app');
    const st = createStage({canvas, models: await loadModels()});
    const ui = createConsole(app);
    ui.tour.style.display = 'none';
    app.style.cssText = 'position:absolute;left:0;top:0;width:1600px;height:900px;transform-origin:0 0';
    const fit = () => {
      const k = Math.min(innerWidth / 1600, innerHeight / 900);
      app.style.transform = `scale(${k})`;
      st.resize(1600, 900, Math.max(1, devicePixelRatio * k));
    };
    fit();

    // integrate distance and phase at 240 Hz once
    const HZ = 240;
    const n = Math.ceil(DURATION * HZ) + 2;
    const dist = new Float64Array(n);
    const phase = new Float64Array(n);
    for (let i = 1; i < n; i++) {
      const v = speedAt((i - 0.5) / HZ);
      dist[i] = dist[i - 1] + v / 60 / HZ;
      phase[i] = phase[i - 1] + phaseRate(v) / HZ;
    }
    const at = (arr, t) => {
      const f = Math.min(n - 1.001, Math.max(0, t * HZ));
      const i = Math.floor(f);
      return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
    };

    return {
      render(t) {
        const v = speedAt(t);
        const r = readouts(v, FILM_BOOTH.coat);
        const info = st.frame(
          {dist: at(dist, t) + 2.2, phase: at(phase, t), t, airflow: FILM_TELEMETRY.data.airflow_m_s, film: r.film, spec: r.spec, defect: FILM_EVENT.data.defect_type},
          toRad(camAt(t)),
        );
        ui.update({
          booth: FILM_BOOTH,
          r,
          guns: info,
          telemetry: FILM_TELEMETRY,
          event: FILM_EVENT,
          marker: info.marker ? st.project(info.marker) : null,
          view: viewAt(t)[1],
          tour: false,
        });
        return {};
      },
      resize: fit,
    };
  });
}
