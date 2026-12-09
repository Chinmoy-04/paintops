// The booth: a downdraft spray booth cut open along its near wall and the skid conveyor (built from code), the car shells
// on their skids (the Ace '11 model), two paint robots on pedestals and one overhead reciprocator (robot and gun models),
// their spray fans, the downdraft from the filter ceiling and the marker for the latest event's defect. update(state)
// poses all of it; the numbers come from kin.js, the robots' joint angles from kin.js's armAngles.
import * as THREE from 'three';
import {armAngles, bodiesAt, gunOn, P, stroke01} from './kin.js';

// DESIGN.md tokens as sRGB hex (converted from the web UI's oklch values).
export const COL = {
  bg: '#14181b',
  card: '#1b1f22',
  sidebar: '#0d1115',
  fg: '#f0eeea',
  muted: '#a5acb2',
  wait: '#f6c330',
  run: '#4baeed',
  ok: '#5dc879',
  fail: '#f75e54',
  idle: '#636a70',
};

const B = P.booth;
const AIR_N = 260; // downdraft particles

// The shell sits so its sills clear the skid's cross members by about 8 cm (the model's y = 0 is its ground line).
const SHELL_Y = P.skidTop - 0.07;
// Side robots: the gun's nozzle runs the reciprocator's stroke at |z| = TIP_Z (27 cm off the body side, a typical gun
// distance); the shoulder stands at mid-stroke height, REACH metres along the line from the stroke.
const ROBOT = {tipZ: 1.17, reach: 0.45, j2y: P.side.lo + P.side.stroke / 2 + 0.14};

/** The car shell model with one material, casting and receiving shadows. */
function shellFrom(model, material) {
  const g = model.clone(true);
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.material = material;
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return g;
}

/** A body on its skid: the shell twice (wet and dry paint, split at the gun line by clipping planes) and the runners. */
function buildCarrier(model, wet, dry, steel) {
  const g = new THREE.Group();
  const shell = new THREE.Group();
  shell.add(shellFrom(model, wet), shellFrom(model, dry));
  shell.position.y = SHELL_Y;
  g.add(shell);
  for (const z of [-0.42, 0.42]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(P.body.l + 0.3, 0.08, 0.12), steel);
    r.position.set(0, P.skidTop - 0.04, z);
    r.castShadow = true;
    g.add(r);
  }
  for (const x of [-1.6, 0, 1.6]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 1.0), steel);
    c.position.set(x, P.skidTop + 0.01, 0);
    g.add(c);
  }
  return g;
}

/** Floor grating and wall-panel textures, drawn once into canvases. */
function gridTexture(cell, line, bg, fg, rep) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = bg;
  x.fillRect(0, 0, 128, 128);
  x.strokeStyle = fg;
  x.lineWidth = line;
  for (let i = 0; i <= 128; i += cell) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i, 128);
    x.moveTo(0, i);
    x.lineTo(128, i);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep[0], rep[1]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A spray fan: a flat cone from the nozzle to the panel, brightest at the nozzle. */
function sprayFan(len, spread, color) {
  const geo = new THREE.ConeGeometry(spread, len, 28, 1, true);
  geo.translate(0, -len / 2, 0); // apex at the origin, opening along -y
  geo.scale(1, 1, 0.3); // a flat fan, wide along local x (the travel direction once placed)
  const mat = new THREE.ShaderMaterial({
    uniforms: {uCol: {value: new THREE.Color(color)}, uA: {value: 0}, uLen: {value: len}},
    vertexShader: /* glsl */ `varying float vD; void main(){ vD = -position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uCol; uniform float uA; uniform float uLen; varying float vD;
      void main(){ float k = clamp(vD / uLen, 0.0, 1.0); gl_FragColor = vec4(uCol, uA * (0.55 - 0.4 * k)); }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Mesh(geo, mat);
}

export function buildBooth(models) {
  const root = new THREE.Group();
  const M = (o) => new THREE.MeshStandardMaterial(o);
  const steel = M({color: '#3a4146', metalness: 0.6, roughness: 0.45});
  const dark = M({color: COL.sidebar, roughness: 0.8});
  const panel = M({color: '#ffffff', roughness: 0.75, map: gridTexture(64, 2, '#3a4248', '#4a535a', [4, 2])});

  // ---- floor: epoxy outside, grating inside the booth
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), M({color: COL.bg, roughness: 0.95}));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);
  const grate = new THREE.Mesh(
    new THREE.PlaneGeometry(B.l, B.w),
    M({color: '#ffffff', roughness: 0.6, metalness: 0.3, map: gridTexture(16, 3, '#151a1d', '#3b4348', [B.l * 2, B.w * 2])}),
  );
  grate.rotation.x = -Math.PI / 2;
  grate.position.y = 0.005;
  grate.receiveShadow = true;
  root.add(grate);
  // floor tape around the booth, as in the UI's floor markings
  const tapeMat = new THREE.MeshBasicMaterial({color: COL.wait, transparent: true, opacity: 0.55});
  for (const s of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.PlaneGeometry(B.l + 0.6, 0.08), tapeMat);
    t.rotation.x = -Math.PI / 2;
    t.position.set(0, 0.008, s * (B.w / 2 + 0.3));
    root.add(t);
  }

  // ---- walls: the far wall and the ceiling stay; the near wall is cut away, its frame drawn in outline
  const back = new THREE.Mesh(new THREE.BoxGeometry(B.l, B.h, 0.08), panel);
  back.position.set(0, B.h / 2, -B.w / 2);
  back.receiveShadow = true;
  root.add(back);
  // light fixtures along the far wall (booths are lit from the walls, behind glass)
  const lampMat = new THREE.MeshBasicMaterial({color: '#e8f1f6'});
  for (const x of [-2.6, -0.9, 0.8, 2.5]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.04), lampMat);
    l.position.set(x, 2.3, -B.w / 2 + 0.06);
    root.add(l);
  }
  // end walls with the conveyor opening
  for (const s of [-1, 1]) {
    for (const z of [-1, 1]) {
      const w = (B.w - 2.6) / 2;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, B.h, w), panel);
      p.position.set((s * B.l) / 2, B.h / 2, z * (1.3 + w / 2));
      p.receiveShadow = true;
      root.add(p);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.08, B.h - 2.3, 2.6), panel);
    lintel.position.set((s * B.l) / 2, 2.3 + (B.h - 2.3) / 2, 0);
    root.add(lintel);
  }
  // filter ceiling: the plenum that pushes air down through the booth
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(B.l, B.w),
    // front side only (it faces down): from above, the Top view looks straight through it
    new THREE.MeshBasicMaterial({color: '#ffffff', map: gridTexture(32, 2, '#c9d3d8', '#8c979d', [8, 5])}),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = B.h;
  root.add(ceiling);
  // the near wall's cut edge, in outline
  const cut = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(B.l, B.h, B.w)),
    new THREE.LineBasicMaterial({color: COL.idle, transparent: true, opacity: 0.8}),
  );
  cut.position.y = B.h / 2;
  root.add(cut);

  // ---- conveyor: two rails with rollers, running through the booth
  const RL = 30;
  const rollers = [];
  for (const z of [-0.42, 0.42]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(RL, 0.3, 0.1), dark);
    rail.position.set(-2, 0.3, z);
    rail.castShadow = true;
    root.add(rail);
  }
  const rollerGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.86, 12);
  rollerGeo.rotateX(Math.PI / 2);
  for (let x = -17; x <= 13; x += 0.6) {
    const r = new THREE.Mesh(rollerGeo, steel);
    r.position.set(x, 0.5, 0);
    root.add(r);
    rollers.push(r);
  }

  // ---- bodies: wet paint where the guns have passed, dry where they have not
  const gunPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), -P.side.x);
  const dryPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), P.side.x);
  const wet = new THREE.MeshPhysicalMaterial({color: '#9aa7b0', metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06, clippingPlanes: [gunPlane]});
  const dry = new THREE.MeshStandardMaterial({color: '#58616a', metalness: 0.1, roughness: 0.9, clippingPlanes: [dryPlane]});
  const carriers = [0, 1, 2, 3].map(() => {
    const c = buildCarrier(models.shell, wet, dry, steel);
    root.add(c);
    return c;
  });

  // ---- spray guns (the gun model): barrel along local +x, nozzle at x = GUN_L; the dark band glows in the accent
  const accent = COL.run;
  const accentMat = M({color: accent, emissive: accent, emissiveIntensity: 0.25, roughness: 0.4});
  const GUN_L = new THREE.Box3().setFromObject(models.gun).max.x;
  const gunFrom = () => {
    const g = models.gun.clone(true);
    g.traverse((o) => {
      if (!o.isMesh) return;
      if (o.material.name === 'GunBand') o.material = accentMat;
      o.castShadow = true;
    });
    return g;
  };

  // ---- side paint robots, one each side, on pedestals. The arm works in a vertical plane along the line; the tool
  // (and the gun on its flange) points across the booth at the body. kin.js's armAngles poses J2, J3, J4 each frame
  // so the nozzle runs the same stroke the reciprocators ran: x = P.side.x, y = P.side.lo + k * stroke.
  const rj = (name) => models.robot.getObjectByName(name);
  const J2 = rj('J2').position.clone();
  const v1 = [rj('J3').position.y, rj('J3').position.z];
  const v2 = [rj('J4').position.y, rj('J4').position.z];
  const flange = rj('J4').userData.flange; // [x, y, z] in J4's frame
  const pedH = ROBOT.j2y - J2.y;
  const sides = [-1, 1].map((s) => {
    const robot = models.robot.clone(true);
    robot.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    // robot +x (its tool) points at the body (-s z); robot +z runs along the line (s x)
    robot.rotation.y = (s * Math.PI) / 2;
    const x = P.side.x - s * (J2.z - ROBOT.reach + flange[2]);
    const z = s * (ROBOT.tipZ + flange[0] + GUN_L);
    robot.position.set(x, pedH, z);
    root.add(robot);
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.36, pedH, 0.36), steel);
    ped.position.set(x, pedH / 2, z);
    ped.castShadow = true;
    root.add(ped);
    const gun = gunFrom();
    gun.position.set(...flange);
    const fan = sprayFan(ROBOT.tipZ - P.body.w / 2, P.pattern / 2, accent);
    // the fan's axis (-y) along the barrel (+x); its wide side (x) along the line (gun z)
    fan.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0)));
    fan.position.x = GUN_L;
    gun.add(fan);
    const joints = ['J2', 'J3', 'J4'].map((n) => robot.getObjectByName(n));
    joints[2].add(gun);
    return {joints, fan};
  });

  // ---- overhead reciprocator: the carriage runs across the hood and roof, the gun pointing down from it
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, B.w - 0.4), steel);
  beam.position.set(P.top.x, P.top.y + 0.32, 0);
  beam.castShadow = true;
  root.add(beam);
  const top = new THREE.Group();
  {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.32), M({color: '#4a545b', metalness: 0.4, roughness: 0.5}));
    box.position.y = 0.2;
    const gun = gunFrom();
    gun.rotation.z = -Math.PI / 2; // barrel down, cup toward +x
    gun.position.y = 0.08; // the back of the barrel at the carriage's underside
    // flattened across z, so its long side lies along the travel direction (where overlap is measured)
    const nozzleY = 0.08 - GUN_L;
    const fan = sprayFan(P.top.y + nozzleY - (SHELL_Y + P.body.h), P.pattern / 2, accent);
    fan.position.y = nozzleY;
    top.add(box, gun, fan);
    top.userData.fan = fan;
    top.position.set(P.top.x, P.top.y, 0);
    root.add(top);
  }

  // ---- downdraft: air from the filter ceiling to the grating, at the booth's measured airflow
  const air = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.22, 0.012), new THREE.MeshBasicMaterial({color: '#cfe3ee', transparent: true, opacity: 0.18, depthWrite: false}), AIR_N);
  const seeds = new Float32Array(AIR_N * 3);
  for (let i = 0; i < AIR_N; i++) {
    // a fixed hash, not Math.random: the film must render the same frame every time
    const h = (k) => {
      const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
      return x - Math.floor(x);
    };
    seeds[i * 3] = (h(1) - 0.5) * (B.l - 0.4);
    seeds[i * 3 + 1] = h(2);
    seeds[i * 3 + 2] = (h(3) - 0.5) * (B.w - 0.4);
  }
  root.add(air);

  // ---- defect marker: a ring on the latest event's body, where that defect type usually shows
  const marker = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 40), new THREE.MeshBasicMaterial({color: COL.fail}));
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 12), new THREE.MeshBasicMaterial({color: COL.fail}));
  marker.add(ring, dot);
  marker.visible = false;
  root.add(marker);
  // where each kind of defect is shown on the shell: a point on its surface (shell frame) and the surface normal,
  // found by casting a ray at one copy of the shell: the door (runs and uneven coverage) or the hood (the rest)
  const spots = (() => {
    const probe = shellFrom(models.shell, new THREE.MeshBasicMaterial({side: THREE.DoubleSide}));
    probe.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const hit = (o, d) => {
      ray.set(new THREE.Vector3(...o), new THREE.Vector3(...d));
      const h = ray.intersectObject(probe, true)[0];
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (n.dot(ray.ray.direction) > 0) n.negate();
      return {p: h.point, n};
    };
    return {side: hit([0.4, 0.6, 3], [0, 0, -1]), hood: hit([1.55, 3, 0.25], [0, -1, 0])};
  })();
  const zAxis = new THREE.Vector3(0, 0, 1);

  const m4 = new THREE.Matrix4();
  const markerWorld = new THREE.Vector3();

  /**
   * st: {dist (m the conveyor has moved), phase (reciprocator cycles), t (s, for the air), airflow (m/s or null),
   *      film (µm), spec [lo, hi], defect (type or null), xray (0..1)}
   */
  const update = (st) => {
    const bodies = bodiesAt(st.dist);
    bodies.forEach((b, i) => {
      carriers[i].position.x = b.centre;
    });
    for (const r of rollers) r.rotation.z = -st.dist / 0.07;

    const k = stroke01(st.phase);
    const sideOn = gunOn(P.side.x, bodies);
    const topOn = gunOn(P.top.x, bodies);
    // the nozzle's height on the stroke, then the wrist (J4) target in the arm's plane relative to the shoulder
    const dy = P.side.lo + k * P.side.stroke - pedH - flange[1] - J2.y;
    const [a2, a3, a4] = armAngles([dy, -ROBOT.reach], v1, v2);
    for (const s of sides) {
      s.joints[0].rotation.x = a2;
      s.joints[1].rotation.x = a3;
      s.joints[2].rotation.x = a4;
      s.fan.material.uniforms.uA.value = sideOn ? 1 : 0;
      s.fan.visible = sideOn;
    }
    top.position.z = P.top.lo + k * P.top.stroke;
    top.userData.fan.material.uniforms.uA.value = topOn ? 1 : 0;
    top.userData.fan.visible = topOn;

    // gloss follows the film: a thin film looks dry and grainy, a heavy one wet
    const [lo, hi] = st.spec;
    const f = Math.min(1.4, Math.max(0, (st.film - lo * 0.6) / (hi - lo * 0.6)));
    wet.clearcoatRoughness = 0.32 - 0.26 * Math.min(1, f);
    wet.roughness = 0.6 - 0.3 * Math.min(1, f);

    // downdraft: particles fall at the measured air speed; hidden when there is no reading
    air.visible = st.airflow != null;
    if (air.visible) {
      for (let i = 0; i < AIR_N; i++) {
        const y = B.h - (((seeds[i * 3 + 1] * B.h + st.t * st.airflow * 0.5) % B.h) + B.h) % B.h;
        m4.makeTranslation(seeds[i * 3], y, seeds[i * 3 + 2]);
        air.setMatrixAt(i, m4);
      }
      air.instanceMatrix.needsUpdate = true;
    }

    // the defect marker rides the finished body nearest the exit door, so it stays in shot
    const host = bodies.filter((b) => b.centre < B.l / 2 + 1.5).sort((a, b) => b.centre - a.centre)[0] ?? bodies[0];
    marker.visible = !!st.defect;
    if (st.defect) {
      const spot = st.defect === 'runs_sags' || st.defect === 'uneven_coverage' ? spots.side : spots.hood;
      marker.position.set(host.centre, SHELL_Y, 0).add(spot.p).addScaledVector(spot.n, 0.03);
      marker.quaternion.setFromUnitVectors(zAxis, spot.n);
      const pulse = 1 + 0.15 * Math.sin(st.t * 4);
      ring.scale.setScalar(pulse);
    }
    markerWorld.copy(marker.position);
    return {sideOn, topOn, marker: st.defect ? markerWorld : null, hostIndex: host.index};
  };

  return {root, update, wet, dry};
}
