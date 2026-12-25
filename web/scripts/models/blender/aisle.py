"""What chapter 4 looks at from the aisle: the booth's near wall with four windows, and behind each window an instrument
that shows one decision. Same axes and materials as booth.py; z = +2.5 is the wall's inner face.

  Sorter    a mechanical switch with two chutes: the same piece always takes the same way
  Terminal  an operator panel for the tool log
  Gantry    a measuring frame that travels over the body on two floor rails
  Station   an inspection camera over a hood, with a gauge and a signal lamp
"""
import math

from booth import CX, H, HALF_W, L, X0, framed
from kit import Part, empty, mat

WINDOWS = (-3.5, -0.5, 2.5, 5.5)  # centres
W, Y0, Y1 = 2.6, 0.72, 2.72  # the opening
Z = 1.75  # where the instruments stand
UP, OUT, X = (0, 1, 0), (0, 0, 1), (1, 0, 0)


def front(M):
    p, st, gl = Part("Front"), Part("FrontSteel"), Part("FrontGlass")
    zf, gap = HALF_W + 0.07, 0.008
    for y0, y1 in ((0, Y0 - 0.05), (Y1 + 0.05, H)):  # what shows in the gaps between panels
        p.box(L, y1 - y0, 0.03, CX, (y0 + y1) / 2, zf - 0.05, M["seal"])
    for cx in WINDOWS:
        panel = lambda x, y0, y1, w: p.box(w - gap, y1 - y0 - gap, 0.05, x, (y0 + y1) / 2, zf, M["panel"])
        st.box(3 - 0.05, 0.24, 0.06, cx, 0.12, zf, M["steel"])  # kick plate
        for s in (-1, 1):
            panel(cx + s * 0.75, 0.24, Y0 - 0.055, 1.5)
            panel(cx + s * 0.75, 3.12, H, 1.5)
            p.box(0.2 - 0.055 - gap, Y1 - Y0 + 0.11, 0.05, cx + s * (1.5 - 0.0725), (Y0 + Y1) / 2, zf, M["panel"])
        panel(cx, Y1 + 0.055, 3.12, 3)
        framed(st, M, cx, (Y0 + Y1) / 2, zf + 0.012, W, Y1 - Y0, 0.075)
        gl.box(W, Y1 - Y0, 0.01, cx, (Y0 + Y1) / 2, zf - 0.005, M["glass"])
        st.box(W + 0.2, 0.025, 0.13, cx, Y0 - 0.067, zf + 0.055, M["steel"])  # sill
        for sx in (-1, 1):
            for sy in (-1, 0, 1):
                st.lathe([(0.011, 0), (0.011, 0.006), (0.007, 0.01)], (cx + sx * (W / 2 + 0.0275), (Y0 + Y1) / 2 + sy * ((Y1 - Y0) / 2 + 0.0275 * abs(sy)), zf + 0.049), OUT, M["steel"], 10)
    for x in (X0, X0 + L):  # the ends: booth.py leaves the near side open
        p.box(0.1, H - 0.9, 0.94, x, (H - 0.9) / 2, 2.02, M["panel"])
        st.box(0.15, H - 0.9, 0.05, x, (H - 0.9) / 2, 1.55, M["frame"])
    p.box(0.1, 0.9, 1.6, X0 + L, H - 0.45, 1.7, M["panel"])
    for i in range(5):  # columns on bolted feet, as inside
        x = X0 + i * 3
        st.box(0.07, H, 0.05, x, H / 2, zf + 0.04, M["frame"])
        st.box(0.15, 0.015, 0.13, x, 0.0075, zf + 0.06, M["steel"])
        for s in (-1, 1):
            st.cyl(0.01, (x + s * 0.055, 0.015, zf + 0.1), (x + s * 0.055, 0.03, zf + 0.1), M["steel"], 6)
    p.tube([(X0 + 0.1, 3.32, zf + 0.09), (CX, 3.32, zf + 0.09), (X0 + L - 0.1, 3.32, zf + 0.09)], 0.022, M["pipe"], 14, 8)  # compressed air
    for i in range(9):
        p.box(0.03, 0.07, 0.07, X0 + 0.4 + i * 1.4, 3.32, zf + 0.055, M["frame"])
    return p.done(0.005, 1, cut=0.3), st.done(0.0035, 1), gl.done()


def moving(part, name, at, **how):
    """A part that moves gets a pivot of its own: compression changes the axes of the mesh itself."""
    return part.done(parent=empty(f"{name}Pivot", at), **how)


def stand(p, M, x, top, z=Z, r=0.035):
    """A floor stand: a turned foot plate, bolts and a tube with a collar."""
    p.lathe([(0.17, 0), (0.17, 0.014), (0.155, 0.022), (0.06, 0.03), (0.052, 0.09), (0.04, 0.1)], (x, 0, z), UP, M["steel"], 40)
    p.bolts((x, 0.018, z), UP, 0.128, 6, 0.011, 0.012, M["dark"])
    p.cyl(r, (x, 0.09, z), (x, top, z), M["frame"], 28)
    p.lathe([(r, 0), (r + 0.012, 0.004), (r + 0.012, 0.046), (r, 0.05)], (x, top - 0.05, z), UP, M["steel"], 28)


def plate(p, M, x, y, w, h, z, depth=0.1, m="panel", r=0.05):
    """A cabinet with rounded corners and softened front and back edges."""
    p.loft([((x, y, z + d), X, UP, w / 2 - i, h / 2 - i, r) for d, i in ((-depth / 2, 0.012), (-depth / 2 + 0.012, 0), (depth / 2 - 0.012, 0), (depth / 2, 0.012))], M[m], 6)


# The sorter's way, relative to the pivot of its flap; build.ts moves the pieces along the same points.
PIVOT = (WINDOWS[0], 1.86)


def sorter(M):
    p = Part("Sorter")
    x, y = PIVOT
    for s in (-1, 1):
        stand(p, M, x + s * 0.55, 1.0)
    plate(p, M, x, 1.62, 1.7, 1.5, Z - 0.02, 0.12)
    face = Z + 0.04
    p.loft([((x, 1.62, face + d), X, UP, 0.77 - i, 0.67 - i, 0.03) for d, i in ((0, 0), (0.004, 0.004))], M["dark"], 5)
    zz = face + 0.05
    # guide rails: one way in, two ways out
    for s in (-1, 1):
        ways = [
            [(x + s * 0.1, 2.36, zz), (x + s * 0.1, 2.2, zz), (x + s * 0.1, 2.04, zz), (x + s * 0.13, 1.92, zz), (x + s * 0.3, 1.74, zz), (x + s * 0.5, 1.55, zz), (x + s * 0.56, 1.42, zz), (x + s * 0.56, 1.24, zz)],
            [(x + s * 0.02, 1.72, zz), (x + s * 0.17, 1.6, zz), (x + s * 0.31, 1.46, zz), (x + s * 0.36, 1.34, zz), (x + s * 0.36, 1.24, zz)],
        ]
        for w in ways:
            p.tube(w, 0.012, M["pipe"], 12, 8)
            for q in w[1::2]:
                p.cyl(0.007, (q[0], q[1], face), (q[0], q[1], zz), M["steel"], 8)
        # chute boxes at the bottom
        cx = x + s * 0.39
        for a in (-1, 1):
            p.box(0.016, 0.24, 0.13, cx + a * 0.352, 1.1, face + 0.065, M["frame"])
        p.box(0.72, 0.016, 0.13, cx, 0.99, face + 0.065, M["frame"])
        p.box(0.72, 0.2, 0.012, cx, 1.08, face + 0.128, M["frame"])  # its front hides the piece; its name is on it
    # the drive behind the flap: a bearing cap with bolts
    p.lathe([(0.075, 0), (0.075, 0.014), (0.062, 0.02), (0.03, 0.02), (0.03, 0.05)], (x, y, face), OUT, M["steel"], 40)
    p.bolts((x, y, face + 0.014), OUT, 0.062, 6, 0.006, 0.006, M["dark"])
    # the hopper on top
    p.loft([((x, yy, zz), X, OUT, a, 0.062, 0.02) for yy, a in ((2.33, 0.115), (2.4, 0.115), (2.56, 0.22), (2.58, 0.22))], M["frame"], 4)
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.lathe([(0.014, 0), (0.014, 0.006), (0.009, 0.011)], (x + sx * 0.805, 1.62 + sy * 0.705, face), OUT, M["steel"], 12)
    p.tube([(x + 0.55, 0.95, Z - 0.09), (x + 0.5, 0.6, Z - 0.12), (x + 0.6, 0.2, Z - 0.15), (x + 0.6, 0.02, Z - 0.5)], 0.013, M["cable"], 10)
    f = Part("Flap")
    f.loft([((0, t, 0), X, OUT, a, 0.035, 0.008) for t, a in ((-0.035, 0.022), (0.0, 0.03), (0.05, 0.022), (0.2, 0.012))], M["frame"], 4)
    f.lathe([(0.036, -0.04), (0.036, 0.04), (0.03, 0.046)], (0, 0, 0), OUT, M["steel"], 32)
    pucks = []
    for name, m in (("PuckLow", "panel"), ("PuckHigh", "alert")):
        k = Part(name)
        k.lathe([(0.062, -0.03), (0.07, -0.024), (0.07, 0.024), (0.062, 0.03), (0.05, 0.03), (0.047, 0.026)], (0, 0, 0), OUT, M["steel"], 40)
        k.lathe([(0.047, 0.02), (0.047, 0.0265), (0.044, 0.029)], (0, 0, 0), OUT, M[m], 40)
        pucks.append(moving(k, name, (x, 2.47, zz)))
    return [p.done(0.003, 2, cut=0.25), moving(f, "Flap", (x, y, zz), bevel=0.002, segments=1), *pucks]


def terminal(M):
    """An operator panel on a tilting arm: screen, a row of keys, one cable."""
    p = Part("Terminal")
    x, y = WINDOWS[1], 1.78
    stand(p, M, x, 1.2, Z - 0.12, 0.05)
    p.lathe([(0.075, -0.2), (0.085, -0.19), (0.085, 0.19), (0.075, 0.2)], (x, 1.21, Z - 0.12), X, M["frame"], 36)
    p.box(0.3, 0.2, 0.05, x, 1.32, Z - 0.09, M["frame"])
    plate(p, M, x, y, 2.0, 1.18, Z, 0.14, "panel", 0.06)
    face = Z + 0.07
    # bezel: a dark frame around the sunken screen
    for s in (-1, 1):
        p.box(0.03, 1.0, 0.018, x + s * 0.925, y + 0.035, face + 0.006, M["dark"])
        p.box(1.88, 0.03, 0.018, x, y + 0.035 + s * 0.485, face + 0.006, M["dark"])
    for i in range(6):  # keys
        p.loft([((x - 0.88 + i * 0.13, y - 0.53, face + d), X, UP, 0.045 - k, 0.022 - k, 0.008) for d, k in ((0, 0), (0.012, 0), (0.016, 0.005))], M["dark"], 3)
    p.lathe([(0.026, 0), (0.026, 0.01), (0.02, 0.014), (0.02, 0.035), (0.015, 0.04)], (x + 0.86, y - 0.53, face), OUT, M["steel"], 28)
    for sx in (-1, 1):
        for k in range(9):  # cooling slots in the sides
            p.box(0.004, 0.012, 0.08, x + sx * 1.0, y - 0.2 + k * 0.05, Z, M["seal"])
    p.tube([(x + 0.1, 1.3, Z - 0.14), (x + 0.16, 1.05, Z - 0.2), (x + 0.1, 0.6, Z - 0.17), (x + 0.12, 0.15, Z - 0.2), (x + 0.3, 0.02, Z - 0.5)], 0.016, M["cable"], 10)
    return [p.done(0.003, 2, cut=0.3)]


def gantry(M):
    """Two columns on floor rails and a bridge; the light bars and the sensor heads look at the body."""
    r, p = Part("GantryRails"), Part("Gantry")
    x, zz, top = WINDOWS[2], 1.42, 2.62
    for s in (-1, 1):
        r.box(4.6, 0.02, 0.2, x, 0.01, s * zz, M["steel"])
        r.box(4.6, 0.05, 0.05, x, 0.045, s * zz, M["frame"])
        for k in range(12):
            r.cyl(0.009, (x - 2.2 + k * 0.4, 0.02, s * (zz + 0.07)), (x - 2.2 + k * 0.4, 0.032, s * (zz + 0.07)), M["dark"], 6)
        for a in (-1, 1):
            r.box(0.05, 0.12, 0.14, x + a * 2.28, 0.08, s * zz, M["dark"])
        p.box(0.52, 0.12, 0.2, 0, 0.14, s * zz, M["panel"])  # carriage
        p.loft([((0, y, s * zz), X, OUT, a, 0.075, 0.025) for y, a in ((0.2, 0.17), (0.5, 0.11), (top - 0.1, 0.1))], M["panel"], 5)
        p.box(0.045, 1.7, 0.012, 0, 1.36, s * (zz - 0.08), M["lamp"])
        for a in (-1, 1):
            p.box(0.016, 1.76, 0.03, a * 0.032, 1.36, s * (zz - 0.085), M["dark"])
        for y in (0.75, 1.25, 1.8):  # sensor heads
            p.box(0.12, 0.13, 0.07, 0.17, y, s * (zz - 0.02), M["dark"])
            p.lathe([(0.032, 0), (0.032, 0.02), (0.026, 0.024)], (0.17, y, s * (zz - 0.055)), (0, 0, -s), M["steel"], 24)
    p.box(0.24, 0.2, 2 * zz + 0.24, 0, top, 0, M["panel"])
    p.box(0.045, 0.012, 2.4, 0, top - 0.106, 0, M["lamp"])
    for a in (-1, 1):
        p.box(0.016, 0.03, 2.46, a * 0.032, top - 0.11, 0, M["dark"])
    for zc in (-0.75, 0, 0.75):
        p.box(0.13, 0.16, 0.16, 0.19, top - 0.08, zc, M["dark"])
        p.lathe([(0.05, 0), (0.05, 0.03), (0.042, 0.036)], (0.19, top - 0.16, zc), (0, -1, 0), M["steel"], 28)
    for k in range(34):  # cable chain along the bridge
        p.box(0.05, 0.034, 0.05, -0.09, top + 0.12, -1.3 + k * 0.078, M["dark"])
    return [r.done(0.003, 1), moving(p, "Gantry", (x, 0, 0), bevel=0.005, cut=0.3)]


def station(M):
    """The camera on its arm, the hood's stand, and a post with the gauge and the signal lamp."""
    p, lamp = Part("Station"), Part("Signal")
    x = WINDOWS[3]
    hx = x - 0.5  # the hood
    p.box(1.1, 0.06, 0.5, hx, 0.05, Z - 0.35, M["frame"])
    for s in (-1, 1):
        p.box(0.05, 1.0, 0.05, hx + s * 0.4, 0.55, Z - 0.5, M["frame"])
        p.tube([(hx + s * 0.4, 1.0, Z - 0.5), (hx + s * 0.4, 1.1, Z - 0.46), (hx + s * 0.4, 1.2, Z - 0.38)], 0.018, M["steel"], 12)
    p.box(0.85, 0.05, 0.05, hx, 0.95, Z - 0.5, M["frame"])
    # camera arm: from the post, over the hood
    px = x + 0.72
    stand(p, M, px, 2.5, Z - 0.1, 0.045)
    p.tube([(px, 2.42, Z - 0.1), (px - 0.1, 2.5, Z - 0.1), (px - 0.5, 2.52, Z - 0.06), (px - 1.0, 2.5, Z - 0.02), (px - 1.12, 2.44, Z)], 0.03, M["frame"], 18, 8)
    cx, d = px - 1.14, (-0.08, -0.93, -0.32)
    c = (cx, 2.42, Z)
    p.lathe([(0.03, -0.17), (0.06, -0.165), (0.066, -0.155), (0.066, 0.03), (0.05, 0.036), (0.05, 0.05)], c, d, M["panel"], 36)
    p.lathe([(0.05, 0.05), (0.054, 0.055), (0.054, 0.12), (0.048, 0.126), (0.042, 0.11), (0.0, 0.11)], c, d, M["dark"], 36)
    p.lathe([(0.075, 0.1), (0.15, 0.1), (0.155, 0.106), (0.155, 0.128), (0.15, 0.134), (0.075, 0.134), (0.07, 0.128), (0.07, 0.106)], c, d, M["dark"], 48)
    p.lathe([(0.084, 0.134), (0.142, 0.134), (0.142, 0.138), (0.084, 0.138)], c, d, M["lamp"], 48)
    # the gauge: a turned housing with a chrome ring; its face and needle come from the web scene
    gy, face = 1.7, Z + 0.06
    p.lathe([(0.26, -0.1), (0.3, -0.09), (0.32, -0.06), (0.32, 0.03), (0.31, 0.04), (0.285, 0.04), (0.28, 0.0), (0.0, 0.0)], (px, gy, face), OUT, M["panel"], 48)
    p.lathe([(0.322, 0.0), (0.33, 0.006), (0.33, 0.034), (0.322, 0.044), (0.29, 0.044), (0.286, 0.036), (0.284, -0.002)], (px, gy, face), OUT, M["steel"], 48)
    n = Part("Needle")
    n.loft([((0, t, 0), X, OUT, a, 0.004, 0.002) for t, a in ((-0.06, 0.012), (0.0, 0.012), (0.215, 0.003))], M["sign"], 2)
    n.lathe([(0.026, -0.004), (0.026, 0.012), (0.02, 0.018)], (0, 0, 0), OUT, M["steel"], 32)
    # signal lamp on top of the post: a ribbed lens between two caps
    p.lathe([(0.045, 0), (0.09, 0.004), (0.09, 0.04), (0.08, 0.045)], (px, 2.5, Z - 0.1), UP, M["dark"], 40)
    lens = [(0.074, 0.045)] + [(0.078 + (0.006 if k % 2 else 0), 0.05 + k * 0.012) for k in range(13)] + [(0.074, 0.205)]
    lamp.lathe(lens, (px, 2.5, Z - 0.1), UP, M["signal"], 48)
    p.lathe([(0.084, 0.205), (0.09, 0.21), (0.09, 0.225), (0.05, 0.25), (0.0, 0.254)], (px, 2.5, Z - 0.1), UP, M["dark"], 40)
    # call box: one button for the person
    plate(p, M, px, 1.16, 0.24, 0.3, Z - 0.02, 0.1, "panel", 0.03)
    p.lathe([(0.055, 0), (0.055, 0.012), (0.048, 0.016)], (px, 1.18, Z + 0.03), OUT, M["steel"], 32)
    lamp.lathe([(0.04, 0.016), (0.04, 0.03), (0.032, 0.036), (0.0, 0.038)], (px, 1.18, Z + 0.03), OUT, M["signal"], 32)
    return [p.done(0.003, 2), lamp.done(), moving(n, "Needle", (px, gy, face + 0.012))]


def materials(M):
    return dict(M, alert=mat("Alert", (0.62, 0.02, 0.012), 0.35, 0), signal=mat("Signal", (0.9, 0.6, 0.02), 0.3, 0))
