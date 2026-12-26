# Booth close-up simulator (`sims/booth/`)

The booth close-up opened from the Control room's 3D floor ("Open close-up"). It is a
one-page machine simulator built with the [`teardown`](https://github.com/elvarofficial/teardown)
toolkit (MIT), used at commit `a91262a`. The built page is committed as
`web/public/sims/booth.html`, so the web app and its Docker image serve it at
`/sims/booth.html?booth=BOOTH-03&api=http://localhost:8000` without the toolkit.

## How it is split

One input, **line speed** (m/min), drives everything. All numbers come from `kin.js`.

| File | Job |
|---|---|
| `kin.js` | The math, no three.js: conveyor-tracking reciprocators (gun speed, strokes, pass overlap), film build from flow and line speed, spec bands per coat, bodies per hour, dwell time; `armAngles`, the robots' inverse kinematics (two links in a vertical plane, the wrist keeping the gun level), so each gun's nozzle runs the same stroke the reciprocators ran. |
| `booth.js` | The scene: cut-away downdraft booth and skid conveyor (built from code); the car shells (the Ace '11 model, wet clearcoat past the gun line, dry before it); two paint robots on pedestals and one overhead reciprocator (robot and spray gun models); spray fans, downdraft particles, the defect marker (placed on the shell's surface by a ray cast). `update(state)` poses it. |
| `models.js` | Loads the three `.glb` models (`GLTFLoader` + `MeshoptDecoder` from three). The live build leaves them out of the page (`build.json` `external`: served next to it from `web/public/sims/`); the film build embeds them. Holds the credits the console shows. |
| `stage.js` | Renderer, lights, room environment, camera. No post-processing, so it runs on an integrated GPU. |
| `console.js` | The 1600 x 900 overlay (DESIGN.md colours, Geist). |
| `script.js` | The tour: line-speed changes and camera views over 29 s. |
| `live.js`, `main.js` | The page: slider, views, orbit and zoom; data from `GET /api/booths` and `GET /api/investigations` every 15 s; the tour plays when idle (off with reduced motion); quality tiers drop shadows when frames run slow. |
| `film.js`, `film/` | The recorded tour: `render(t)` is pure (distance and phase integrated once at load); the API panels show a synthetic snapshot. |
| `score.py` | The film's sound, timed from `film/timeline.json`. |

## Models

Four CC BY 4.0 models from Sketchfab (titles, authors, links and changes in [`CREDITS.md`](../../CREDITS.md)). The
downloads stay on disk, git-ignored, in `web/models-src/<name>/` (unzip each Sketchfab glTF zip into its own folder);
only the optimised files are committed:

| File | Size | From |
|---|---|---|
| `web/public/sims/ace-shell.glb` | 34 KB | Ace '11: painted panels only, 4.6 x 1.42 x 1.8 m (`kin.js`'s body), front toward +x |
| `web/public/sims/paint-robot.glb` | 100 KB | Robotic Manipulator: `Robot > Base, J2 > Link1, J3 > Link2, J4 > Wrist`; joints turn about x; `J4.userData.flange` is the gun mount; links 0.469 m |
| `web/public/sims/spray-gun.glb` | 19 KB | Spray Gun: 0.28 m, origin at the back of the barrel, nozzle along +x |
| `web/public/models/cars.glb` | 309 KB | Generic passenger car pack: ten bodies, one node each, front toward +x (the old 3D plant floor; unused since UI phase U6) |

Rebuild them (pinned `@gltf-transform/core` and `@gltf-transform/cli`, dev dependencies of `web/`):

```bash
cd web
node scripts/models/tree.mjs models-src/<name>/scene.gltf   # a download's node tree, before writing code against it
node scripts/models/prepare.mjs                             # all four; or name some: ace robot gun cars
```

The robot download has no hierarchy: 17 sibling meshes with their vertices in place. Its three pitch joints were
found by fitting circles to the joint housings (each joint fitted from both links it joins; they agree within 2 cm),
and `prepare.mjs` rebuilds the hierarchy around them. Its forearm carries a printed model name that reads like a real
maker's product line; the script paints it out of the texture.

The booth's dimensions and paint parameters are synthetic but consistent (typical published
values), not a measured booth. Inspection events record the defect type, not its position,
so the marker's place on the body is illustrative and the page says so.

## Rebuild

The toolkit is not part of this repository. Clone it next to the project (or anywhere), pin
it, read it, install it:

```bash
git clone https://github.com/elvarofficial/teardown.git && cd teardown
git checkout a91262ac1109051e014662d42ecb0b7bc1f113b1
npm ci && npx playwright install chromium
```

From the toolkit's folder (builds land in its `teardown-out/`):

```bash
node sims/build.mjs "<repo>/web/sims/booth"                   # -> teardown-out/dist/booth.html
cp teardown-out/dist/booth.html "<repo>/web/public/sims/booth.html"
```

The build also copies the three `.glb` files next to the page (listed in `booth.assets.json`); they are the same files
already in `web/public/sims/`.

The film (not committed; large media stays out of git):

```bash
node sims/build.mjs "<repo>/web/sims/booth/film"              # -> teardown-out/dist/film.html
node sims/capture.mjs film --size 1600x900 --dpr 1 --stills 0,6,13,16,23,27 --cols 3 --out teardown-out/booth-beats.png
node sims/capture.mjs film --size 1600x900 --dpr 1.2 --out teardown-out/booth-silent.mp4
python run_sfx.py "<repo>/web/sims/booth/score.py"            # -> teardown-out/booth-score.wav
ffmpeg -y -i teardown-out/booth-silent.mp4 -i teardown-out/booth-score.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart teardown-out/booth.mp4
```

The bundle uses the toolkit's own `three` (0.186.1), not the web app's (0.187.0): the
page is a separate build.
