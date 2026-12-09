// The booth's stage: the night shop floor of DESIGN.md (charcoal epoxy, one accent for what is changing), soft shadows,
// a room environment for the clearcoat's reflections. No post-processing, so it holds frame rate on an integrated GPU.
// frame(state, cam) poses the booth and draws one frame.
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {buildBooth, COL} from './booth.js';

export function createStage({canvas, models}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance'});
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COL.bg);
  scene.fog = new THREE.Fog(COL.bg, 14, 34);
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.05, 120);

  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pm.dispose();

  scene.add(new THREE.HemisphereLight('#dfe8ee', '#14181b', 0.5));
  const key = new THREE.DirectionalLight('#f4f7fa', 2.2);
  key.position.set(4, 12, 7);
  key.castShadow = true;
  Object.assign(key.shadow.camera, {left: -8, right: 8, top: 6, bottom: -6, near: 1, far: 30});
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  // the booth's own lighting: cool light falling from the filter ceiling
  const fill = new THREE.PointLight('#e3eef5', 12, 9, 1.6);
  fill.position.set(0, 3.3, 0);
  scene.add(fill);

  const booth = buildBooth(models);
  scene.add(booth.root);

  const size = {w: 1600, h: 900};
  const resize = (w, h, pr) => {
    size.w = w;
    size.h = h;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };

  // cam: {tx, ty, tz, az, el, d (radians, metres), sx (px, shifts the picture so the console can sit beside it)}
  const frame = (st, cam) => {
    const info = booth.update(st);
    camera.position.set(
      cam.tx + cam.d * Math.cos(cam.el) * Math.sin(cam.az),
      cam.ty + cam.d * Math.sin(cam.el),
      cam.tz + cam.d * Math.cos(cam.el) * Math.cos(cam.az),
    );
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    camera.setViewOffset(size.w, size.h, -(cam.sx ?? 0), 0, size.w, size.h);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    return info;
  };

  const pv = new THREE.Vector3();
  const project = (v) => {
    pv.copy(v).project(camera);
    if (pv.z > 1) return null;
    return [(pv.x * 0.5 + 0.5) * size.w, (-pv.y * 0.5 + 0.5) * size.h];
  };

  // shadow: map size in px, 0 for no shadows (the lowest tier)
  const setQuality = ({shadow}) => {
    renderer.shadowMap.enabled = shadow > 0;
    if (shadow > 0) key.shadow.mapSize.set(shadow, shadow);
    key.shadow.map?.dispose();
    key.shadow.map = null;
  };

  return {renderer, scene, camera, booth, resize, frame, project, size, setQuality};
}
