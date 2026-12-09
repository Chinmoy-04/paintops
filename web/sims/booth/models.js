// The booth's three glTF models (prepared by web/scripts/models/prepare.mjs, CC BY 4.0, credited in the console):
// the Ace '11 shell, the paint robot and the spray gun. The live page leaves them out of booth.html: build.json's
// "external" turns each import into "url:<file>", served next to the page. The film has no build.json, so the same
// imports arrive as base64 and are parsed in memory (the film is captured from file://, where fetch is blocked).
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import shellSrc from '../../public/sims/ace-shell.glb';
import robotSrc from '../../public/sims/paint-robot.glb';
import gunSrc from '../../public/sims/spray-gun.glb';

export const CREDITS = [
  {title: "Ace '11 - Low Poly model", author: 'Daniel Zhabotinsky', url: 'https://sketchfab.com/3d-models/ace-11-low-poly-model-055ff8a21b8d4d279debca089e2fafcd'},
  {title: 'Robotic Manipulator (low poly)', author: 'Andrey 3D', url: 'https://sketchfab.com/3d-models/robotic-manipulator-low-poly-9f4333dd91d845639d4ce25313eb32aa'},
  {title: 'Spray Gun', author: 'GraceLL', url: 'https://sketchfab.com/3d-models/spray-gun-4dd137b72d394f33a1d620b89269b9d4'},
];

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function load(src) {
  if (src.startsWith('url:')) return loader.loadAsync(new URL(src.slice(4), location.href).href);
  const bytes = Uint8Array.from(atob(src), (c) => c.charCodeAt(0));
  return loader.parseAsync(bytes.buffer, '');
}

/** {shell, robot, gun}: each a glTF scene (THREE.Group), to be cloned by the booth. */
export async function loadModels() {
  const [shell, robot, gun] = await Promise.all([shellSrc, robotSrc, gunSrc].map(load));
  return {shell: shell.scene, robot: robot.scene, gun: gun.scene};
}
