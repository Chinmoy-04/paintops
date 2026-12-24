"""PaintOps' own paint robot: an original, unbranded six-axis arm with a cranked hollow wrist and a rotary atomiser.

It keeps the joint layout that src/world/robot.ts poses: J2 (shoulder), J3 (elbow) and J4 (wrist) turn about x, the
tool points along +x. Each part is modelled in its own joint's axes. FLANGE is where the atomiser mounts.
"""
from mathutils import Vector

from kit import Part, empty, mat

J2, J3, J4 = (0, 0.31, -0.017), (0, 0.278, -0.378), (0, 0.278, 0.378)
FLANGE = (0.766, -0.14, 0)
X = (1, 0, 0)


def materials():
    return dict(
        cover=mat("Cover", (0.78, 0.79, 0.8), 0.38, 0, coat=0.25),
        steel=mat("Steel", (0.62, 0.63, 0.64), 0.28, 0.9),
        dark=mat("Dark", (0.09, 0.095, 0.1), 0.45, 0.1),
        hose=mat("Hose", (0.13, 0.135, 0.14), 0.42, 0),
        clear=mat("AirHose", (0.5, 0.56, 0.6), 0.25, 0),
    )


def arm_body(p, a, b, x, wide, thick, m):
    """A cast link between two joints: broad at the shoulder, waisted in the middle, softly rounded."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    v = Vector(X).cross(d)
    p.loft([(a + (b - a) * t + Vector((x, 0, 0)), X, v, thick * kt, w, min(thick * kt, w) * 0.62)
            for t, w, kt in [(0.0, wide[0], 1), (0.2, wide[0] * 0.92, 1), (0.5, (wide[0] + wide[1]) * 0.42, 0.9), (0.8, wide[1] * 0.94, 0.94), (1.0, wide[1], 0.94)]], m)


def hub(p, c, r, x0, x1, m, lip=0.012):
    """A joint housing along x with stepped, rounded ends."""
    p.lathe([(r * 0.8, 0), (r - 0.004, lip), (r, lip * 2), (r, x1 - x0 - lip * 2), (r - 0.004, x1 - x0 - lip), (r * 0.8, x1 - x0)], (x0, c[1], c[2]), X, m, 40)


def build_robot():
    M = materials()
    root = empty("Robot")
    j2 = empty("J2", J2, root)
    j3 = empty("J3", J3, j2)
    j4 = empty("J4", J4, j3)

    # base: bolted foot, turning column, shoulder housing
    b = Part("Base")
    b.lathe([(0.17, 0), (0.17, 0.028), (0.145, 0.034), (0.14, 0.05)], (0, 0, 0), (0, 1, 0), M["steel"], 48)
    b.bolts((0, 0.028, 0), (0, 1, 0), 0.157, 12, 0.008, 0.009, M["dark"])
    b.lathe([(0.132, 0.05), (0.132, 0.058), (0.126, 0.062)], (0, 0, 0), (0, 1, 0), M["dark"], 48)
    b.lathe([(0.138, 0.062), (0.142, 0.075), (0.138, 0.15), (0.118, 0.2), (0.11, 0.24)], (0, 0, 0), (0, 1, 0), M["cover"], 48)
    b.loft([((-0.01, y, z), X, (0, 0, 1), hx, hz, r) for y, z, hx, hz, r in [(0.17, 0, 0.1, 0.11, 0.05), (0.25, -0.01, 0.092, 0.1, 0.05), (0.31, -0.017, 0.085, 0.09, 0.05)]], M["cover"])
    hub(b, J2, 0.108, -0.115, 0.088, M["cover"])
    b.lathe([(0.082, 0), (0.082, 0.05), (0.07, 0.06)], (-0.112, J2[1], J2[2]), (-1, 0, 0), M["dark"], 32)  # shoulder motor
    b.bolts((-0.115, J2[1], J2[2]), (-1, 0, 0), 0.094, 8, 0.0055, 0.006, M["steel"])
    b.box(0.09, 0.07, 0.03, 0, 0.12, 0.142, M["dark"])  # connector block for the supply hoses
    for i in (-1, 0, 1):
        b.cyl(0.011, (i * 0.027, 0.12, 0.15), (i * 0.027, 0.12, 0.178), M["steel"], 12)
    b.done(0.003, 2, root)

    # lower arm: outboard of the shoulder, so the forearm folds past it
    l1 = Part("Link1")
    hub(l1, (0, 0, 0), 0.102, 0.094, 0.215, M["cover"])
    hub(l1, J3, 0.088, 0.1, 0.21, M["cover"])
    arm_body(l1, (0, 0, 0), J3, 0.153, (0.088, 0.074), 0.046, M["cover"])
    for c, r in (((0, 0, 0), 0.074), (J3, 0.062)):
        l1.lathe([(r, 0), (r, 0.006), (r - 0.012, 0.01), (r - 0.012, 0.006), (0.0, 0.006)], (0.213, c[1], c[2]), X, M["steel"], 36)
        l1.bolts((0.217, c[1], c[2]), X, r - 0.006, 10, 0.004, 0.005, M["dark"])
    d = Vector(J3).normalized()
    out = Vector((0.205, 0, 0))
    l1.tube([out + d * 0.1, out + d * 0.17 + Vector((0.018, 0, 0)), out + d * 0.3 + Vector((0.018, 0, 0)), out + d * 0.38], 0.011, M["hose"])
    for t in (0.18, 0.29):
        c = Vector((0.212, 0, 0)) + d * t
        l1.loft([(c - d * 0.009, X, X and Vector(X).cross(d), 0.022, 0.02, 0.006), (c + d * 0.009, X, Vector(X).cross(d), 0.022, 0.02, 0.006)], M["steel"])
    l1.done(0.003, 2, j2)

    # forearm, with its motors behind the elbow
    l2 = Part("Link2")
    hub(l2, (0, 0, 0), 0.09, -0.085, 0.094, M["cover"])
    d = Vector(J4).normalized()
    arm_body(l2, -d * 0.03, J4, 0, (0.078, 0.058), 0.066, M["cover"])
    v = Vector(X).cross(d)
    l2.loft([(-d * t, X, v, a, b, 0.03) for t, a, b in [(0.02, 0.066, 0.07), (0.1, 0.064, 0.064), (0.135, 0.056, 0.056)]], M["cover"])
    for s in (-1, 1):
        l2.cyl(0.025, tuple(Vector((s * 0.03, 0, 0)) - d * 0.13), tuple(Vector((s * 0.03, 0, 0)) - d * 0.185), M["dark"], 20)
    l2.lathe([(0.066, 0), (0.066, 0.006), (0.054, 0.01), (0.0, 0.01)], (-0.084, 0, 0), (-1, 0, 0), M["steel"], 36)
    l2.bolts((-0.09, 0, 0), (-1, 0, 0), 0.06, 10, 0.004, 0.005, M["dark"])
    hub(l2, J4, 0.066, -0.07, 0.066, M["cover"], 0.009)
    # colour hoses along the top of the forearm, in clamps
    for i in (-1, 0, 1):
        w = Vector((i * 0.024, 0, 0))
        l2.tube([w - d * 0.12 - v * 0.05, w - d * 0.07 - v * 0.105, w + d * 0.12 - v * 0.098, w + d * 0.32 - v * 0.083, w + d * 0.42 - v * 0.07], 0.0095, M["hose"] if i else M["clear"], 10)
    for t in (0.06, 0.2, 0.33):
        c = d * t - v * (0.1 - t * 0.055)
        l2.loft([(c - d * 0.008, X, v, 0.042, 0.014, 0.006), (c + d * 0.008, X, v, 0.042, 0.014, 0.006)], M["steel"])
    l2.done(0.003, 2, j3)

    # cranked hollow wrist: three slanted turning joints carry the hoses inside, out to the flange
    w = Part("Wrist")
    path = [((0.07, 0, 0), 0.056), ((0.2, 0, 0), 0.054), ((0.32, -0.012, 0), 0.052), ((0.43, -0.07, 0), 0.05), ((0.54, -0.128, 0), 0.047), ((0.64, -0.14, 0), 0.044), ((0.735, -0.14, 0), 0.042)]
    w.tube([p for p, _ in path], [r for _, r in path], M["cover"], 36, 8)
    for i, (a, bb) in enumerate(((1, 2), (3, 4), (5, 6))):
        a, bb = Vector(path[a][0]), Vector(path[bb][0])
        r = path[(1, 3, 5)[i]][1]
        dd = (bb - a).normalized()
        w.lathe([(r - 0.002, -0.013), (r + 0.007, -0.01), (r + 0.007, -0.003), (r + 0.002, -0.002), (r + 0.002, 0.002), (r + 0.007, 0.003), (r + 0.007, 0.01), (r - 0.002, 0.013)], a, dd, M["steel"], 36)
    w.lathe([(0.042, 0), (0.05, 0.004), (0.05, 0.02), (0.044, 0.024)], (0.742, FLANGE[1], 0), X, M["steel"], 36)
    w.bolts((0.738, FLANGE[1], 0), (-1, 0, 0), 0.0455, 8, 0.0028, 0.006, M["dark"])
    w.done(0.0015, 1, j4)

    j4["flange"] = list(FLANGE)
    return root, (j2, j3, j4)


def build_pillar(h):
    """The stand the robot is bolted to, from the floor up to its foot."""
    M = materials()
    p = Part("Pillar")
    p.loft([((0, y, 0), X, (0, 0, 1), 0.15, 0.15, 0.03) for y in (0.02, h * 0.5, h - 0.03)], M["cover"])
    p.box(0.42, 0.02, 0.42, 0, 0.01, 0, M["steel"])
    p.box(0.36, 0.03, 0.36, 0, h - 0.015, 0, M["steel"])
    p.box(0.012, 0.5, 0.2, -0.152, 0.6, 0, M["cover"])
    for s in (-1, 1):
        for t in (-1, 1):
            p.bolts((s * 0.18, 0.02, t * 0.18), (0, 1, 0), 0, 1, 0.011, 0.012, M["dark"])
    return p.done(0.004, 2)


def build_atomiser(parent=None, at=(0, 0, 0)):
    """A rotary bell atomiser, 0.29 m long: mounting collar, tapered body, shaping-air ring and the spinning cup."""
    M = materials()
    p = Part("Atomiser")
    p.lathe([(0.044, 0), (0.044, 0.014), (0.04, 0.018)], (0, 0, 0), X, M["steel"], 40)
    p.lathe([(0.04, 0.018), (0.05, 0.03), (0.052, 0.06), (0.052, 0.15), (0.049, 0.175)], (0, 0, 0), X, M["cover"], 40)
    p.lathe([(0.0535, 0.088), (0.0535, 0.094)], (0, 0, 0), X, M["dark"], 40)
    p.lathe([(0.047, 0.175), (0.047, 0.183)], (0, 0, 0), X, M["dark"], 40)
    p.lathe([(0.049, 0.183), (0.047, 0.21), (0.038, 0.246), (0.034, 0.25)], (0, 0, 0), X, M["steel"], 40)
    p.lathe([(0.02, 0.248), (0.022, 0.26), (0.033, 0.288), (0.0325, 0.29), (0.012, 0.272), (0, 0.272)], (0, 0, 0), X, M["steel"], 48)
    p.bolts((0.246, 0, 0), X, 0.0365, 24, 0.0012, 0.0035, M["dark"])
    return p.done(0.001, 1, parent, at)
