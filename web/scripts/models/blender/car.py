"""The car, from "Generic Sport Coupé Car" (CC BY 4.0, see CREDITS.md): a bare body for the booth, and what the finished
car adds to it.

Facing +x, centred on x and z, ground at y = 0, scaled evenly to the 4.6 m of kin.js. Nodes: Body (the panels,
which the source already models with their thickness, and our own body frame), Trim (glass, lamps, wheels, interior), Hood (alone, for the rework
bay) and Lines (the outer panels in a simple form, for the X-ray).
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

import kit
from kit import Part, mat

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../models-src/generic_sport_coupe_car/scene.gltf")
PANELS = ("body", "door.l", "door.r", "hood", "trunk", "side-fender.l", "side-fender.r", "front-bumper", "rear-bumper")
UNDER = ("floor", "wheel-arch-rear", "engine-bay")
FAR = 0.08
SHARE = {1.0: (1.0, 0.5), 0.6: (0.6, 0.25), 0.35: (0.36, 0.1)}  # of the triangles of the panels and of the trim


def forget_normals(me):
    if "custom_normal" in me.attributes:
        me.attributes.remove(me.attributes["custom_normal"])


def flatten_out(o):
    """The source's panels fold over at their edges and rely on a normal map to hide how that bends the light. Without
    the map: close the seams, then let the large faces decide which way each point looks."""
    me = o.data
    forget_normals(me)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(38))
    w = o.modifiers.new("Weighted", "WEIGHTED_NORMAL")
    w.mode, w.weight, w.keep_sharp = "FACE_AREA", 60, True
    join([o], o.name)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target="MESH")
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


def copy(o):
    c = o.copy()
    c.data = o.data.copy()
    bpy.context.scene.collection.objects.link(c)
    return c


def thin(o, share):
    if share < 1:
        forget_normals(o.data)  # they belong to the points that are about to go
        o.data.set_sharp_from_angle(angle=math.radians(40))
        m = o.modifiers.new("Fewer", "DECIMATE")
        m.ratio = share
    return o


def painted(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    return o


def lighter(o, share):
    """A panel with fewer triangles that still catches the light like the full one: its normals come from there."""
    if share == 1:
        return o
    full = copy(o)
    thin(o, share)
    t = o.modifiers.new("Normals", "DATA_TRANSFER")
    t.object, t.use_loop_data, t.data_types_loops, t.loop_mapping = full, True, {"CUSTOM_NORMAL"}, "POLYINTERP_LNORPROJ"
    join([o], o.name)
    bpy.data.objects.remove(full)
    return o


def edge_uses(me):
    uses = [0] * len(me.edges)
    for loop in me.loops:
        uses[loop.edge_index] += 1
    return uses


def frame(m):
    """The body's own structure, seen through the open windows and doors gaps: sills, cross members, posts, hoops."""
    p = Part("Frame")
    Y, Z = (0, 1, 0), (0, 0, 1)
    X = (1, 0, 0)
    for s in (-1, 1):
        p.loft([((x, 0.37, s * 0.8), Y, Z, h, 0.06, 0.02) for x, h in ((-1.05, 0.09), (0.2, 0.085), (0.95, 0.1))], m)  # inner sills
        p.loft([((-0.93, 0.42, s * 0.79), X, Z, 0.07, 0.03, 0.015), ((-0.95, 0.85, s * 0.77), X, Z, 0.055, 0.028, 0.012), ((-0.93, 1.0, s * 0.72), X, Z, 0.045, 0.025, 0.012)], m)  # posts behind the doors
        p.loft([((0.5, 0.42, s * 0.8), X, Z, 0.05, 0.03, 0.012), ((0.42, 0.86, s * 0.76), X, Z, 0.045, 0.03, 0.012)], m)  # hinge posts
        for y in (0.52, 0.76):
            p.box(0.05, 0.07, 0.03, 0.47, y, s * 0.83, m)
        p.tube([(0.38, 0.55, s * 0.835), (-0.2, 0.6, s * 0.86), (-0.82, 0.66, s * 0.85)], 0.017, m, 10)  # door beams
        p.loft([((x, y, s * 0.5), Y, Z, 0.045, 0.035, 0.012) for x, y in ((0.7, 0.42), (1.25, 0.42), (1.75, 0.44))], m)  # front rails
    for x, y, h in ((-0.75, 0.38, 0.04), (-0.1, 0.36, 0.035), (0.35, 0.37, 0.04)):
        p.loft([((x, y, z), X, Y, 0.05, h, 0.015) for z in (-0.78, 0.78)], m)  # seat and floor cross members
    p.loft([((-0.15 + dx, 0.38, 0), Y, Z, 0.09 - abs(dx) * 0.02, 0.11, 0.05) for dx in (-0.75, 0.75)], m)  # tunnel
    p.tube([(0.47, 0.8, -0.77), (0.44, 0.82, -0.3), (0.44, 0.82, 0.3), (0.47, 0.8, 0.77)], 0.028, m, 14)  # beam behind the dashboard
    p.box(0.02, 0.3, 1.36, -1.12, 0.62, 0, m)  # rear bulkhead with its stiffening ribs
    for k in range(7):
        p.box(0.03, 0.26, 0.02, -1.1, 0.62, -0.54 + k * 0.18, m)
    p.box(0.42, 0.02, 1.36, -1.32, 0.78, 0, m)
    return p.done(0.004, 1)


def build():
    share = next(v for k, v in SHARE.items() if abs(k - kit.DETAIL) < 0.01)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SRC)
    parts = {}
    for o in [o for o in bpy.data.objects if o not in before]:
        if o.type == "MESH" and o.data.materials and o.data.materials[0]:
            parts.setdefault(o.data.materials[0].name, []).append(o)
    objs = [o for v in parts.values() for o in v]
    join_world = {o: o.matrix_world.copy() for o in objs}
    k = 4.6 / 4.728
    turn = Matrix.Rotation(math.pi / 2, 4, "Z") @ Matrix.Scale(k, 4)
    for o in objs:  # out of the rig, turned to face +x (Blender's x is the web scene's x)
        o.modifiers.clear()
        o.parent = None
        o.data = o.data.copy()
        o.data.transform(turn @ join_world[o])
        o.matrix_world = Matrix()
    for o in [o for o in bpy.data.objects if o not in before and o not in objs]:
        bpy.data.objects.remove(o)
    named = {}
    for o in objs:
        n = o.name[: -len("_0")] if o.name.endswith("_0") else o.name
        for m in sorted((mm.name for mm in o.data.materials), key=len, reverse=True):
            if n.endswith("_" + m):
                n = n[: -len(m) - 1]
        named[o] = n
    lo = min(v.co.x for o in objs for v in o.data.vertices)
    hi = max(v.co.x for o in objs for v in o.data.vertices)
    for o in objs:
        o.data.transform(Matrix.Translation((-(lo + hi) / 2, 0, 0)))

    paint = mat("Paint", (1, 1, 1), 0.3)
    outer = [o for o in objs if named[o] in PANELS and o.data.materials[0].name == "car-body"]
    assert len(outer) == len(PANELS), [named[o] for o in outer]
    for o in outer:
        flatten_out(o)
        if named[o] in ("door.l", "door.r", "hood", "trunk"):  # hung panels: 3 to 4 mm of air all round
            c = sum((Vector(b) for b in o.bound_box), Vector()) / 8
            k = Vector((0.995, 1, 0.993)) if "door" in named[o] else Vector((0.995, 0.996, 1))
            o.data.transform(Matrix.Translation(c) @ Matrix.Diagonal((*k, 1)) @ Matrix.Translation(-c))
    rest = [(o, named[o], o.data.materials[0].name) for o in objs if o not in outer and named[o] not in UNDER]
    under = [o for o in objs if named[o] in UNDER]
    hood = painted(copy(next(o for o in outer if named[o] == "hood")), paint)
    lines = painted(join([thin(copy(o), 0.3) for o in outer], "Lines"), paint) if kit.DETAIL < 0.5 else None

    open_edges = sum(1 for o in outer for e in edge_uses(o.data) if e == 1)
    print("OPEN EDGES", open_edges, "of", sum(len(o.data.edges) for o in outer))
    far = join([lighter(painted(copy(o), paint), FAR) for o in outer], "BodyFar") if kit.DETAIL < 0.5 else None
    body = [lighter(painted(o, paint), share[0]) for o in outer]
    body = join([*body, *[painted(u, paint) for u in under], frame(paint)], "Body")

    # ---- what the finished car adds
    dark, black = (0.035, 0.036, 0.038), (0.018, 0.018, 0.02)
    looks = {
        "interior": mat("Cabin", dark, 0.7), "media": mat("Screen", (0.01, 0.012, 0.015), 0.2), "mechanics": mat("Under", (0.09, 0.09, 0.095), 0.5, 0.5),
        "black-metal": mat("BlackMetal", black, 0.3, 0.2), "Rubber - Black": mat("Rubber", black, 0.7), "mirror": mat("Mirror", (0.8, 0.82, 0.84), 0.05, 1),
        "tire-low.001": mat("Tyre", (0.022, 0.022, 0.024), 0.8), "wheel-brake-disc": mat("Wheel", (0.52, 0.53, 0.55), 0.3, 0.8), "wipers": mat("Wiper", black, 0.6),
        "front-grille-texture": mat("Grille", black, 0.5), "car-body": mat("BlackTrim", black, 0.35),
    }
    glass, lamp, tail = mat("Glass", (0.05, 0.06, 0.065), 0.03), mat("Lamp", (1, 1, 1)), mat("Tail", (1, 0.05, 0.03))
    reflector = mat("Reflector", (0.6, 0.62, 0.64), 0.2, 0.9)
    trim, panes = [], []
    for o, n, name in rest:
        key = name.replace("_", " ")
        if "Red" in key:
            m = tail
        elif n.startswith("headlight-drl"):
            m = lamp
        elif n.startswith("headlight") and key == "car-body":
            m = reflector
        elif n.startswith(("rearview-mirror.l", "rearview-mirror.r")) and key == "car-body":
            m = paint
        elif "Glass" in key:
            m = glass
        else:
            m = looks.get(name) or looks.get(key)
        assert m, name
        painted(o, m)
        (panes if m is glass else trim).append(thin(o, 1 if m is glass else share[1]))
    trim, panes = join(trim, "Trim"), join(panes, "Panes")

    # the hood lies flat in its own axes: x across, y toward the nose, z up
    hood.name = "Hood"
    thin(hood, max(share[0], 0.4))
    c = sum((Vector(b) for b in hood.bound_box), Vector()) / 8
    hood.data.transform(Matrix.Rotation(math.pi / 2, 4, "Z") @ Matrix.Translation(-c))
    hood = join([hood], "Hood")
    # stands y-up in Blender, so the exporter hands it over with the web scene's axes as written above
    hood.data.transform(Matrix.Rotation(math.pi / 2, 4, "X"))
    return body, trim, panes, hood, lines, far
