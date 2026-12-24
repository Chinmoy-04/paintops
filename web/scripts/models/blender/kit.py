"""Small modelling kit for the Blender scripts: everything is built from numbers, in the web scene's own axes.

Coordinates are glTF's (x along the line, y up, z toward the viewer) in metres; g() turns them into Blender's z-up
when a mesh is made, and the glTF exporter turns them back.
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

# How finely round things are made: 1 for close-ups, 0.6 for normal laptops, 0.35 for phones, distance and X-ray lines.
# Below 0.5, bolts and bevels are left out.
DETAIL = 1.0


def fine(n, least):
    return max(least, round(n * DETAIL))


def g(p):
    return Vector((p[0], -p[2], p[1]))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, coat=0.0, alpha=1.0, transmission=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Alpha"].default_value = alpha
    b.inputs["Transmission Weight"].default_value = transmission
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


def _frame(axis):
    """Two directions square to an axis."""
    a = Vector(axis).normalized()
    up = Vector((0, 1, 0)) if abs(a.y) < 0.9 else Vector((1, 0, 0))
    s = a.cross(up).normalized()
    return a, s, s.cross(a).normalized()


class Part:
    """Collects solids that become one object."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []

    def _slot(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def _rings(self, rings, m, closed=False, cap=True):
        """Skins a list of equal rings of points."""
        slot = self._slot(m)
        vs = [[self.bm.verts.new(g(p)) for p in r] for r in rings]
        n = len(vs[0])
        faces = []
        pairs = list(zip(vs, vs[1:])) + ([(vs[-1], vs[0])] if closed else [])
        for a, b in pairs:
            for i in range(n):
                faces.append(self.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])))
        if cap and not closed:
            faces += [self.bm.faces.new(vs[0][::-1]), self.bm.faces.new(vs[-1])]
        for f in faces:
            f.material_index = slot
        return self

    def box(self, w, h, d, x, y, z, m):
        X, Y, Z = w / 2, h / 2, d / 2
        ring = lambda yy: [(x - X, yy, z - Z), (x - X, yy, z + Z), (x + X, yy, z + Z), (x + X, yy, z - Z)]
        return self._rings([ring(y - Y), ring(y + Y)], m)

    def lathe(self, profile, origin, axis, m, seg=32):
        """Turns (radius, distance along the axis) points around an axis."""
        a, s, t = _frame(axis)
        o = Vector(origin)
        seg = fine(seg, 6)
        ring = lambda r, d: [o + a * d + (s * math.cos(q) + t * math.sin(q)) * max(r, 1e-4) for q in (2 * math.pi * i / seg for i in range(seg))]
        return self._rings([ring(r, d) for r, d in profile], m)

    def cyl(self, r, a, b, m, seg=24):
        d = Vector(b) - Vector(a)
        return self.lathe([(r, 0), (r, d.length)], a, d, m, seg)

    def tube(self, pts, r, m, seg=12, step=6):
        """A hose: a smooth curve through the points, with a constant (or per-point) radius."""
        P = [Vector(p) for p in pts]
        seg, step = fine(seg, 5), fine(step, 2)
        rr = r if isinstance(r, (list, tuple)) else [r] * len(P)
        out, rad = [], []
        for i in range(len(P) - 1):
            p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
            for k in range(step):
                u = k / step
                out.append(0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u ** 3))
                rad.append(rr[i] + (rr[i + 1] - rr[i]) * (u * u * (3 - 2 * u)))
        out.append(P[-1])
        rad.append(rr[-1])
        rings, s = [], None
        for i, p in enumerate(out):
            a = (out[min(i + 1, len(out) - 1)] - out[max(i - 1, 0)]).normalized()
            s = _frame(a)[1] if s is None else (s - a * s.dot(a)).normalized()  # carry the frame along: no twist
            t = s.cross(a)
            rings.append([p + (s * math.cos(q) + t * math.sin(q)) * rad[i] for q in (2 * math.pi * j / seg for j in range(seg))])
        return self._rings(rings, m)

    def loft(self, sections, m, seg=8):
        """Skins rounded rectangles: (centre, u direction, v direction, half u, half v, corner radius)."""
        rings, seg = [], fine(seg, 1)
        for c, du, dv, hu, hv, r in sections:
            c, du, dv = Vector(c), Vector(du).normalized(), Vector(dv).normalized()
            ring = []
            for q, (su, sv) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
                for k in range(seg + 1):
                    a = (q + k / seg) * math.pi / 2
                    ring.append(c + du * (su * (hu - r) + r * math.cos(a)) + dv * (sv * (hv - r) + r * math.sin(a)))
            rings.append(ring)
        return self._rings(rings, m)

    def bolts(self, centre, axis, radius, n, r, h, m, phase=0.0):
        a, s, t = _frame(axis)
        for i in range(n if DETAIL >= 0.5 else 0):
            q = 2 * math.pi * i / n + phase
            p = Vector(centre) + (s * math.cos(q) + t * math.sin(q)) * radius
            self.lathe([(r, 0), (r, h)], p, a, m, 6)
        return self

    def done(self, bevel=0.0, segments=2, parent=None, at=(0, 0, 0), cut=0.0):
        """`cut` divides large faces into a grid of about that size, so baked shading has points to live on."""
        if cut:
            runs = {}
            for e in self.bm.edges:
                n = int(e.calc_length() / (cut / DETAIL))
                if n:
                    runs.setdefault(n, []).append(e)
            for n, es in runs.items():
                bmesh.ops.subdivide_edges(self.bm, edges=[e for e in es if e.is_valid], cuts=n, use_grid_fill=True)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        o = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(o)
        o.location = g(at)
        o.parent = parent
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(32))
        if bevel and DETAIL >= 0.5:
            segments = fine(segments, 1)
            b = o.modifiers.new("Bevel", "BEVEL")
            b.width, b.segments, b.limit_method, b.angle_limit = bevel, segments, "ANGLE", math.radians(32)
            b.harden_normals = True
        return o


def empty(name, at=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.location = g(at)
    o.parent = parent
    return o


def turn_x(o, angle):
    """Turns an object about the scene's x axis (the same axis in both systems)."""
    o.rotation_euler = (angle, 0, 0)


def camera(pos, target, fov, aspect=1.6, shift_x=0.0):
    """The web camera: vertical field of view; shift_x moves the subject right by a share of the picture's width."""
    cam = bpy.data.cameras.new("Cam")
    cam.sensor_fit = "VERTICAL"
    cam.angle = math.radians(fov)
    cam.shift_x = -shift_x * aspect
    cam.clip_start = 0.02
    o = bpy.data.objects.new("Cam", cam)
    bpy.context.scene.collection.objects.link(o)
    a, b = g(pos), g(target)
    o.matrix_world = Matrix.Translation(a) @ (b - a).to_track_quat("-Z", "Y").to_matrix().to_4x4()
    bpy.context.scene.camera = o
    return o


def tris():
    dg = bpy.context.evaluated_depsgraph_get()
    n = {}
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            me = o.evaluated_get(dg).to_mesh()
            me.calc_loop_triangles()
            n[o.name] = len(me.loop_triangles)
            o.evaluated_get(dg).to_mesh_clear()
    return n
