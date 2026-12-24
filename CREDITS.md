# Credits

## 3D models

All five are licensed under [Creative Commons Attribution 4.0 (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
and were downloaded from Sketchfab. Each was **modified** for PaintOps; what changed is listed per model. The coupé goes through
[`web/scripts/models/blender/car.py`](web/scripts/models/blender/car.py), the others through
[`web/scripts/models/prepare.mjs`](web/scripts/models/prepare.mjs).

| Model | Author | Used in | Changes |
|---|---|---|---|
| ["Generic Sport Coupé Car"](https://sketchfab.com/3d-models/generic-sport-coupe-car-820a13c4831c41959ce75e6c2014e882) | [Márcio Meireles (MMC Works)](https://sketchfab.com/marciomeireles) | The 3D world behind every page: the cars, and the hood in the rework bay | Split into a bare body and a finished car; body frame added; panel gaps widened; scaled to 4.6 m; textures replaced by plain colours with baked shading; three detail levels; compressed |
| ["Ace '11 - Low Poly model"](https://sketchfab.com/3d-models/ace-11-low-poly-model-055ff8a21b8d4d279debca089e2fafcd) | [Daniel Zhabotinsky](https://sketchfab.com/DanielZhabotinsky) | Booth close-up: the car shells | Only the painted panels kept (glass, interior, wheels, lights, plates, badges and underbody removed); stretched to the simulator's 4.6 x 1.42 x 1.8 m body; one plain material; compressed |
| ["Generic passenger car pack"](https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5) | [Comrade1280](https://sketchfab.com/comrade1280) | 3D plant floor: the traffic on the conveyors | Only the bodies kept (glass, lights, wheels and turntable removed); each turned to face the same way and centred; textures removed; simplified and compressed |
| ["Robotic Manipulator (low poly)"](https://sketchfab.com/3d-models/robotic-manipulator-low-poly-9f4333dd91d845639d4ce25313eb32aa) | [Andrey 3D](https://sketchfab.com/Andrey3Ds) | Booth close-up: the two paint robots | Stand and gripper removed; parts regrouped into a joint hierarchy (shoulder, elbow, wrist) so the arm can be posed; normal map removed, textures resized; the printed model name on the forearm painted out; compressed |
| ["Spray Gun"](https://sketchfab.com/3d-models/spray-gun-4dd137b72d394f33a1d620b89269b9d4) | [GraceLL](https://sketchfab.com/GraceLL) | Booth close-up: the guns on the robots and the overhead reciprocator | Rescaled to 0.28 m, re-centred on its barrel; plain materials; compressed |

The booth, conveyor, paint robot and atomiser of the 3D world are PaintOps' own, built by the scripts in
[`web/scripts/models/blender/`](web/scripts/models/blender/).

The models are credited where they are shown: in Home's footer, on the booth close-up page and under the 3D plant floor.

## Fonts and animation

[Anybody](https://fonts.google.com/specimen/Anybody) and [Geist](https://vercel.com/font), both under the SIL Open Font License 1.1.
[GSAP](https://gsap.com/standard-license) under its standard no-charge licence; [Lenis](https://github.com/darkroomengineering/lenis) under MIT.

## Toolkit

The booth close-up is built with the [`teardown`](https://github.com/elvarofficial/teardown) toolkit (MIT), used at
commit `a91262a` (see [`web/sims/README.md`](web/sims/README.md)).
