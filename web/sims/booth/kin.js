// The booth's math: one input, line speed (m/min), and every pose and readout as a function of it. No three.js here.
//
// The machine: a downdraft spray booth on a skid conveyor. Two side reciprocators move a spray gun up and down over the
// body's sides; one overhead reciprocator moves a gun across the hood and roof. The reciprocators track the conveyor:
// they speed up with the line to keep each pass overlapping the last by half a spray pattern, until the gun reaches its
// top speed. Film build is paint laid per square metre of body: flow divided by the area the line carries past the guns
// each minute, so it falls as the line speeds up.
//
// The numbers are a synthetic but physically consistent booth (typical published values for automotive spray booths),
// not a measured one. Units: metres, seconds; world x is the travel direction, y up, z across the booth.

export const P = {
  pitch: 6.0, // m between body fronts on the conveyor
  body: {l: 4.6, w: 1.8, h: 1.42}, // a mid-size sedan shell
  skidTop: 0.62, // m, top of the skid the body sits on
  booth: {l: 8.0, w: 5.0, h: 3.6},
  // side reciprocators: vertical stroke over the body side
  side: {x: -0.4, z: 1.55, lo: 0.72, stroke: 1.2},
  // overhead reciprocator: across the hood and roof
  top: {x: 1.4, y: 2.9, lo: -0.75, stroke: 1.5},
  pattern: 0.3, // m, spray fan width at the panel
  overlapTarget: 0.5, // each pass covers half of the previous one
  gunMax: 0.8, // m/s, top traverse speed of a carriage
  guns: 3,
  solids: 0.5, // volume solids of the paint
  te: 0.65, // transfer efficiency: share of sprayed paint that lands on the body
  speedRange: [1.5, 7.0], // m/min, the slider's range
  nominal: 3.5, // m/min, the line speed the flow is set for
};

// Dry film spec band per coat (µm). The flow per gun is set so the nominal speed lands mid-band.
export const SPEC = {
  primer: [20, 30],
  base: [12, 20],
  clear: [40, 55],
};
export const COAT = {primer: 'Primer', base: 'Basecoat', clear: 'Clearcoat'};

// Painted width the guns cover: two sides (stroke each) and the overhead sweep.
export const PERIMETER = 2 * P.side.stroke + P.top.stroke;

/** Flow per gun (cc/min) for a coat: nominal line speed gives the middle of the spec band. */
export const flowFor = (coat) => {
  const [a, b] = SPEC[coat] ?? SPEC.clear;
  return ((a + b) / 2) * P.nominal * PERIMETER / (P.guns * P.solids * P.te);
};

/**
 * Every readout for a line speed (m/min) and coat. 1 cc of dry paint per m² is a 1 µm film.
 * Traverse speed needed for the target overlap: in one pass (stroke / u seconds) the body moves v · stroke / u,
 * which must equal pattern · (1 - target).
 */
export function readouts(vMin, coat = 'clear') {
  const v = vMin / 60;
  const need = (v * P.side.stroke) / (P.pattern * (1 - P.overlapTarget));
  const u = Math.min(P.gunMax, need);
  const overlap = 1 - (v * P.side.stroke) / (u * P.pattern);
  const flow = flowFor(coat);
  const film = (P.guns * flow * P.solids * P.te) / (vMin * PERIMETER);
  const [lo, hi] = SPEC[coat] ?? SPEC.clear;
  return {
    vMin,
    u,
    limited: need > P.gunMax,
    overlap,
    strokesPerMin: (60 * u) / (2 * P.side.stroke),
    bodiesPerHour: (60 * vMin) / P.pitch,
    dwell: (P.booth.l + P.body.l) / v, // s a body spends in the booth
    flow,
    film,
    spec: [lo, hi],
    filmState: film < lo ? 'thin' : film > hi ? 'heavy' : 'ok',
  };
}

/** Reciprocator phase rate (cycles per second, one cycle = up and down) for a line speed. */
export const phaseRate = (vMin) => readouts(vMin).u / (2 * P.side.stroke);

/** 0..1..0 over one cycle at constant speed, with short eased reversals like a real carriage. */
export function stroke01(phase) {
  const f = phase - Math.floor(phase);
  const tri = f < 0.5 ? f * 2 : 2 - f * 2;
  const e = 0.06; // reversal zone, share of the stroke
  // Parabolic blends meet the straight run with the same value and slope; the carriage stops e/2 short of each end.
  if (tri < e) return (tri * tri) / (2 * e) + e / 2;
  if (tri > 1 - e) return 1 - ((1 - tri) * (1 - tri)) / (2 * e) - e / 2;
  return tri;
}

/** Body fronts' x positions for a conveyor distance (m): the bodies in and around the booth, oldest (furthest) first. */
export function bodiesAt(dist) {
  const off = ((dist % P.pitch) + P.pitch) % P.pitch;
  const out = [];
  for (let n = 1; n >= -2; n--) {
    const front = off + n * P.pitch - P.pitch / 2;
    out.push({front, centre: front - P.body.l / 2, index: Math.floor(dist / P.pitch) - n});
  }
  return out;
}

/**
 * Inverse kinematics for a paint robot's arm: two links in one vertical plane, pitch joints J2 (shoulder) and J3
 * (elbow), and a wrist J4 that cancels their sum so the gun keeps its attitude. Vectors are (y, z) in the arm's plane;
 * an angle a turns (y, z) by a toward +z (about the joint axis, +x).
 *   d:  wrist target minus shoulder; v1, v2: the links at rest (J2 to J3, J3 to J4).
 * Returns [a2, a3, a4] relative to the rest pose, elbow bent the same way as at rest, or the other way with elbow = -1. A target out of reach is pulled
 * onto the edge of the reach (the arm stretches toward it) rather than failing.
 */
export function armAngles(d, v1, v2, elbow = 1) {
  const ang = (v) => Math.atan2(v[1], v[0]);
  const L1 = Math.hypot(v1[0], v1[1]);
  const L2 = Math.hypot(v2[0], v2[1]);
  const r = Math.min(L1 + L2 - 1e-6, Math.max(Math.abs(L1 - L2) + 1e-6, Math.hypot(d[0], d[1])));
  const rest = ang(v2) - ang(v1); // elbow angle at rest; its sign says which way the elbow bends
  const bend = elbow * Math.sign(rest || 1) * Math.acos((r * r - L1 * L1 - L2 * L2) / (2 * L1 * L2));
  const th1 = ang(d) - Math.atan2(L2 * Math.sin(bend), L1 + L2 * Math.cos(bend));
  const a2 = th1 - ang(v1);
  const a3 = bend - rest;
  return [a2, a3, -(a2 + a3)];
}

/** A gun fires only while a body is under it (photo-eye triggering), with a 5 cm lead and lag. */
export const gunOn = (gunX, bodies) => bodies.some((b) => gunX <= b.front + 0.05 && gunX >= b.front - P.body.l - 0.05);

export const DEFECT_TEXT = {
  orange_peel: 'Orange peel',
  runs_sags: 'Runs / sags',
  dust_inclusion: 'Dust inclusion',
  uneven_coverage: 'Uneven coverage',
  fisheye_craters: 'Fisheye craters',
  color_mismatch: 'Colour mismatch',
};
