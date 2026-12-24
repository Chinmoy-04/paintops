"""Pictures of the U2 models from Blender, for judging them before they go into the web scene.

    blender --background --python scripts/models/blender/stills.py -- <output folder> [car.glb]
"""
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import booth  # noqa: E402
import robot  # noqa: E402
from kit import Part, camera, empty, g, mat, reset, tris, turn_x  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
OUT = os.path.abspath(args[0])
CAR = args[1] if len(args) > 1 else os.path.join(HERE, "../../../models-src/_build/ace-shell.glb")

reset()
B = booth.build_booth()
M = B["M"]


# the arm's pose for a place in the stroke: the same sums as armPose() and armAngles()
def pose(k):
    lo, stroke, reach = 0.72, 1.2, 0.45
    j2y = lo + stroke / 2 + 0.14
    d = (lo + k * stroke - j2y - robot.FLANGE[1], -reach)
    v1, v2 = robot.J3[1:], robot.J4[1:]
    ang = lambda v: math.atan2(v[1], v[0])
    l1, l2 = math.hypot(*v1), math.hypot(*v2)
    r = min(l1 + l2 - 1e-6, max(abs(l1 - l2) + 1e-6, math.hypot(*d)))
    rest = ang(v2) - ang(v1)
    bend = -math.copysign(1, rest) * math.acos((r * r - l1 * l1 - l2 * l2) / (2 * l1 * l2))
    a2 = ang(d) - math.atan2(l2 * math.sin(bend), l1 + l2 * math.cos(bend)) - ang(v1)
    a3 = bend - rest
    return a2, a3, -(a2 + a3)


ped = 0.72 + 0.6 + 0.14 - robot.J2[1]
for s, k in ((-1, 0.62), (1, 0.35)):
    root, joints = robot.build_robot()
    robot.build_atomiser(joints[2], robot.FLANGE)
    for j, a in zip(joints, pose(k)):
        turn_x(j, a)
    x = -0.4 - s * (robot.J2[2] - 0.45 + robot.FLANGE[2])
    z = s * (1.17 + robot.FLANGE[0] + 0.29)
    root.location = g((x, ped, z))
    root.rotation_euler = (0, 0, s * math.pi / 2)  # about the vertical
    p = Part("Pillar")
    p.loft([((x, y, z), (1, 0, 0), (0, 0, 1), 0.15, 0.15, 0.03) for y in (0.02, ped - 0.03)], M["panel"])
    p.box(0.42, 0.02, 0.42, x, 0.01, z, M["steel"])
    p.box(0.36, 0.03, 0.36, x, ped - 0.015, z, M["steel"])
    p.box(0.2, 0.5, 0.012, x, 0.6, z - s * 0.152, M["frame"])
    p.done(0.004)

gun = robot.build_atomiser(None, (1.4, 2.9, 0.2))
gun.rotation_euler = (0, math.pi / 2, 0)  # points down

# the car on its skid: bare shape in the signature colour
paint = mat("CarPaint", (0.0, 0.17, 0.19), 0.3, 0.6, coat=1.0)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(CAR))
shell = [o for o in bpy.context.selected_objects if o.type == "MESH"]
for i, cx in enumerate((2.8, -3.2)):
    booth.skid(M, cx)
    holder = empty(f"Car{i}", (cx, 0.55, 0))
    for o in shell:
        c = o.copy()
        bpy.context.scene.collection.objects.link(c)
        c.parent = holder
        c.data = o.data.copy()
        c.data.materials.clear()
        c.data.materials.append(paint)
for o in shell:
    bpy.data.objects.remove(o)

# light: the ceiling strips and wall boxes as area lamps, and a pale hall around
sc = bpy.context.scene
sc.world = bpy.data.worlds.new("Hall")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.6, 0.615, 0.625, 1)
sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.75


def area(pos, size, power, rot, color=(1, 0.97, 0.94)):
    la = bpy.data.lights.new("Area", "AREA")
    la.shape, la.size, la.size_y, la.energy, la.color = "RECTANGLE", size[0], size[1], power, color
    o = bpy.data.objects.new("Area", la)
    sc.collection.objects.link(o)
    o.location, o.rotation_euler = g(pos), rot


for z in (-1.05, 1.05):
    area((1, 3.42, z), (11.6, 0.24), 330, (0, 0, 0))
area((1, 2.17, -2.42), (11, 0.7), 110, (math.pi / 2, 0, 0), (0.93, 0.97, 1))
area((9, 3.2, 6), (4, 3), 90, (math.radians(55), 0, math.radians(50)))

sc.render.engine = "BLENDER_EEVEE"
sc.eevee.taa_render_samples = 40
sc.eevee.use_raytracing = True
sc.view_settings.view_transform = "AgX"
sc.view_settings.exposure = 0.35
sc.view_settings.look = "AgX - High Contrast"
sc.render.resolution_x, sc.render.resolution_y = 1440, 900

n = tris()
print("TRIS", sum(n.values()), {k: v for k, v in sorted(n.items(), key=lambda t: -t[1])})
for name, cam in {
    "opening": ((9.3, 1.25, 4.6), (2.9, 1.0, 0), 30, 0.17),
    "robot": ((1.75, 1.95, 3.75), (-0.15, 1.42, 1.75), 28, 0),
    "wall": ((-0.6, 1.9, 0.9), (-3.0, 1.75, -2.5), 40, 0),
    "booth": ((10.5, 2.6, 8.6), (1.0, 1.55, 0), 32, 0),
}.items():
    camera(*cam[:3], shift_x=cam[3])
    sc.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)
