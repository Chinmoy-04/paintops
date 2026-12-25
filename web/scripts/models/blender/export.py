"""Builds the booth and the robot, bakes their shading and writes one .glb per model and detail level.

    blender --background --python scripts/models/blender/export.py -- <output folder> <high|medium|low> [robot,booth,car,aisle]

Every solid surface carries one vertex colour: red, green and blue are its colour, darkened where surfaces meet (ambient
occlusion, baked with Cycles), alpha is how metallic it is. So a whole layer of the booth is one draw call in the
web scene. Lamps, glass, cloth and water keep their own materials, which the web scene replaces by name.
"""
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
OUT, LEVEL = args[:2]
WANTED = args[2].split(",") if len(args) > 2 else ["robot", "booth", "car", "aisle"]
kit.DETAIL = {"high": 1.0, "medium": 0.6, "low": 0.35}[LEVEL]
import aisle  # noqa: E402
import booth  # noqa: E402
import car  # noqa: E402
import robot  # noqa: E402

OWN = {"Lamp", "LampBox", "Strip", "FilterCloth", "Glass", "Water", "Paint", "Tail", "Signal"}


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def bake(distance, objs=None):
    """Ambient occlusion for every corner of the given meshes (or all), seen by everything that is not hidden."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP"):
        prefs.compute_device_type = kind
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            sc.cycles.device = "GPU"
            break
    sc.cycles.samples = 128
    sc.world = sc.world or bpy.data.worlds.new("World")
    sc.world.light_settings.distance = distance
    objs = objs or meshes()
    select(objs)
    bpy.ops.object.convert(target="MESH")  # applies the bevels
    for o in objs:
        o.data.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
        o.data.color_attributes.active_color_index = 0
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")


def paint():
    """Folds each material's colour and metalness into the baked colour; solid parts then share one material."""
    solid = bpy.data.materials.new("Solid")
    for o in meshes():
        me = o.data
        look = []
        for m in me.materials:
            b = m.node_tree.nodes["Principled BSDF"].inputs
            look.append((m.name, tuple(b["Base Color"].default_value)[:3], b["Metallic"].default_value))
        col = me.color_attributes["Col"].data
        for p in me.polygons:
            _, rgb, metal = look[p.material_index]
            for li in p.loop_indices:
                k = 0.3 + 0.7 * min(1.0, col[li].color[0])
                col[li].color = (rgb[0] * k, rgb[1] * k, rgb[2] * k, metal)
        keep = [i for i, (n, _, _) in enumerate(look) if n in OWN]
        mats = [solid] + [me.materials[i] for i in keep]
        slots = [keep.index(p.material_index) + 1 if p.material_index in keep else 0 for p in me.polygons]
        me.materials.clear()
        for m in mats:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", slots)


def write(name):
    path = os.path.join(OUT, f"{name}-{LEVEL}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True, export_extras=True, export_vertex_color="ACTIVE",
                              export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, export_texcoords=False, export_animations=False)
    n = kit.tris()
    print("TRIS", name, LEVEL, sum(n.values()), n)


def group(name, objs):
    e = kit.empty(name)
    for o in objs:
        o.parent = e


def make_robot():
    kit.reset()
    root, joints = robot.build_robot()
    robot.build_atomiser(joints[2], robot.FLANGE)
    robot.build_pillar(0.72 + 0.6 + 0.14 - robot.J2[1])  # ROBOT.j2y in robot.ts, less the shoulder's height
    bake(0.12)
    paint()
    write("robot")


def make_booth():
    kit.reset()
    M = booth.materials()
    walls = booth.walls(M)
    strip = booth.low_strip(M)
    frame, cloth, lamps = booth.ceiling(M)
    floor, grating, water, pit = booth.floor(M)
    pipes = booth.services(M)
    beam, carriage = booth.reciprocator(M, 0)
    words = booth.signs(M)
    select(words)
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    word = bpy.context.view_layer.objects.active
    word.name = "Signs"
    bake(0.35)
    # repeated things are baked alone, out of the booth's way
    fixed = meshes()
    for o in fixed:
        o.hide_render = True
        o.hide_set(True)
    booth.conveyor(M, 0, 6)
    booth.skid(M)
    new = [o for o in meshes() if o not in fixed]
    bake(0.15, new)
    for o in fixed:
        o.hide_render = False
        o.hide_set(False)
    paint()
    bpy.data.objects.remove(floor)  # the web scene has its own floor
    group("walls", [*walls, word])
    group("ceiling", [frame, cloth])
    group("lights", [strip, lamps])
    group("pipes", list(pipes))
    group("machines", [beam])
    group("pit", [grating, water, pit])
    write("booth")


def make_car():
    kit.reset()
    body, trim, panes, hood, lines, far = car.build()
    extra = [o for o in (trim, panes, hood, lines, far) if o]
    for o in extra:
        o.hide_render = True
    bake(0.1, [body])
    if far:
        body.hide_render, far.hide_render = True, False
        bake(0.1, [far])
        body.hide_render = False
    for o in extra:
        o.hide_render = False
    hood.location.z = 20
    panes.hide_render = True
    for o in (lines, far):
        if o:
            o.hide_render = True
    bake(0.25, [trim, hood])
    panes.hide_render = False
    for o in (panes, lines):
        if o:
            c = o.data.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
            for d in c.data:
                d.color = (1, 1, 1, 1)
    paint()
    hood.location.z = 0
    write("car")


def make_aisle():
    kit.reset()
    M = aisle.materials(booth.materials())
    aisle.front(M)
    bake(0.3)
    # the instruments are baked apart from the wall, and those that move apart from what they stand on
    done = meshes()
    for part in (aisle.sorter, aisle.terminal, aisle.gantry, aisle.station):
        for o in done:
            o.hide_render = True
            o.hide_set(True)
        for o in part(M):
            for d in done:
                d.hide_render = True
            bake(0.18, [o])
            done.append(o)
    for o in done:
        o.hide_render = False
        o.hide_set(False)
    paint()
    write("aisle")


for name in WANTED:
    {"robot": make_robot, "booth": make_booth, "car": make_car, "aisle": make_aisle}[name]()
