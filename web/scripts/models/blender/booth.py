"""The clearcoat booth as a new installation: walls, glazed light boxes, filter ceiling, grating over water, services.

Same measures as the web scene: x -5..7, back wall at z = -2.5, clear height 3.45 m. Each function makes one layer,
because chapter 7 moves the layers apart.
"""
import math

import kit
from kit import Part, mat

X0, X1, HALF_W, H = -5.0, 7.0, 2.5, 3.6
L, CX = X1 - X0, (X0 + X1) / 2
BAYS = 7
BAY = L / BAYS
CEIL = 3.45
DOOR, WINDOW = 0, 5  # bays of the back wall that differ


def materials():
    return dict(
        panel=mat("Panel", (0.86, 0.87, 0.875), 0.3, 0, coat=0.2),
        steel=mat("BoothSteel", (0.6, 0.61, 0.62), 0.3, 0.85),
        frame=mat("Frame", (0.76, 0.77, 0.78), 0.33, 0.2),
        seal=mat("Seal", (0.06, 0.062, 0.065), 0.6),
        glass=mat("Glass", (0.8, 0.88, 0.9), 0.04, 0, alpha=0.22),
        lamp=mat("Lamp", (1, 1, 1), 0.5, 0, (1, 0.97, 0.93), 5),
        lampbox=mat("LampBox", (1, 1, 1), 0.5, 0, (0.93, 0.97, 1), 1.5),
        strip=mat("Strip", (0.01, 0.2, 0.22), 0.4, 0, (0.0, 0.32, 0.36), 3),
        cloth=mat("FilterCloth", (0.86, 0.86, 0.85), 0.95, 0, (1, 0.95, 0.88), 0.25),
        concrete=mat("Epoxy", (0.6, 0.61, 0.615), 0.16, 0, coat=0.3),
        water=mat("Water", (0.05, 0.2, 0.22), 0.03, 0, (0.03, 0.2, 0.22), 0.5),
        pit=mat("Pit", (0.55, 0.56, 0.57), 0.45, 0.1),
        dark=mat("BoothDark", (0.12, 0.125, 0.13), 0.42, 0.3),
        pipe=mat("Pipe", (0.68, 0.69, 0.7), 0.2, 0.95),
        cable=mat("Cable", (0.04, 0.042, 0.045), 0.5),
        sign=mat("Sign", (0.05, 0.055, 0.06), 0.4),
    )


def framed(p, M, x, y, z, w, h, depth=0.05, bar=0.055):
    """A window frame with its rubber seal, around an opening."""
    for s in (-1, 1):
        p.box(bar, h + 2 * bar, depth, x + s * (w + bar) / 2, y, z, M["frame"])
        p.box(w, bar, depth, x, y + s * (h + bar) / 2, z, M["frame"])
        p.box(0.012, h, depth * 0.7, x + s * (w / 2 - 0.006), y, z, M["seal"])
        p.box(w, 0.012, depth * 0.7, x, y + s * (h / 2 - 0.006), z, M["seal"])


def walls(M):
    zf = -HALF_W  # the wall's face
    p, gl, st = Part("Walls"), Part("WallGlass"), Part("WallSteel")
    p.box(L, H, 0.05, CX, H / 2, zf - 0.13, M["seal"])  # what shows in the gaps between panels
    gap = 0.008
    for i in range(BAYS):
        x = X0 + (i + 0.5) * BAY
        w = BAY - 0.1
        panel = lambda y0, y1, ww=w, xx=x: p.box(ww - gap, y1 - y0 - gap, 0.05, xx, (y0 + y1) / 2, zf - 0.025, M["panel"])
        st.box(w, 0.3, 0.056, x, 0.15, zf - 0.024, M["steel"])  # kick plate
        panel(2.72 if i == DOOR else 2.655, 3.14)
        panel(3.14, H)
        if i == DOOR:
            panel(2.2, 2.72)
            panel(0.3, 2.2, 0.32, x - w / 2 + 0.16)
            panel(0.3, 2.2, 0.32, x + w / 2 - 0.16)
            dw = w - 0.64
            for s in (-1, 1):
                p.box(0.05, 2.2, 0.075, x + s * (dw / 2 - 0.025), 1.1, zf - 0.01, M["frame"])
            p.box(dw - 0.1, 0.05, 0.075, x, 2.175, zf - 0.01, M["frame"])
            leaf, lw = zf - 0.02, dw - 0.13
            p.box(lw, 1.02, 0.05, x, 0.535, leaf, M["panel"])
            p.box(lw, 0.355, 0.05, x, 1.9725, leaf, M["panel"])
            for s in (-1, 1):
                p.box(0.16, 0.8, 0.05, x + s * (lw / 2 - 0.08), 1.42, leaf, M["panel"])
            framed(st, M, x, 1.42, leaf + 0.02, lw - 0.42, 0.7, 0.045, 0.03)
            gl.box(lw - 0.42, 0.7, 0.01, x, 1.42, leaf, M["glass"])
            st.tube([(x + lw / 2 - 0.07, 0.78, leaf + 0.03), (x + lw / 2 - 0.07, 0.8, leaf + 0.08), (x + lw / 2 - 0.07, 1.0, leaf + 0.08), (x + lw / 2 - 0.07, 1.02, leaf + 0.03)], 0.011, M["steel"])
            for y in (0.35, 1.1, 1.9):
                st.cyl(0.014, (x - lw / 2 - 0.02, y - 0.05, zf + 0.03), (x - lw / 2 - 0.02, y + 0.05, zf + 0.03), M["steel"], 12)
            continue
        panel(0.3, 0.98)
        panel(0.98, 1.685)
        bw, bh, by = w - 0.22, 0.78, 2.17
        for s in (-1, 1):
            panel(1.66, 2.72, 0.05, x + s * (w / 2 - 0.028))
        framed(st, M, x, by, zf + 0.004, bw, bh + 0.1, 0.05)
        if i == WINDOW:
            gl.box(bw, bh + 0.1, 0.012, x, by, zf - 0.02, M["glass"])
        else:
            # light box: tubes in a white tray, behind glass
            p.box(bw, bh + 0.1, 0.01, x, by, zf - 0.1, M["lampbox"])
            for k in range(4):
                yy = by - 0.3 + k * 0.2
                st.cyl(0.018, (x - bw / 2 + 0.05, yy, zf - 0.065), (x + bw / 2 - 0.05, yy, zf - 0.065), M["lamp"], 10)
                for s in (-1, 1):
                    st.box(0.04, 0.05, 0.05, x + s * (bw / 2 - 0.03), yy, zf - 0.065, M["frame"])
            gl.box(bw, bh + 0.1, 0.008, x, by, zf - 0.012, M["glass"])
        for sx in (-1, 1):
            for sy in (-1, 1):
                st.lathe([(0.012, 0), (0.012, 0.006), (0.008, 0.01)], (x + sx * (bw / 2 + 0.027), by + sy * (bh / 2 + 0.077), zf + 0.028), (0, 0, 1), M["steel"], 10)
    # columns: a folded profile with a cover strip, on bolted feet
    for i in range(BAYS + 1):
        x = X0 + i * BAY
        st.box(0.1, H, 0.1, x, H / 2, zf + 0.0, M["frame"])
        st.box(0.05, H - 0.1, 0.03, x, H / 2, zf + 0.06, M["panel"])
        st.box(0.17, 0.015, 0.16, x, 0.0075, zf + 0.05, M["steel"])
        for s in (-1, 1):
            st.cyl(0.01, (x + s * 0.067, 0.015, zf + 0.09), (x + s * 0.067, 0.03, zf + 0.09), M["steel"], 6)
    # end portals with a rounded-looking lintel, and the cut near side as a slim frame
    for x in (X0, X1):
        p.box(0.1, H, 0.94, x, H / 2, -2.02, M["panel"])
        # the exit's near post is cut away with the near wall: the story's camera looks in past it
        z1, n = (HALF_W, 5) if x == X0 else (0.9, 3)
        p.box(0.1, 0.9, z1 + 1.55, x, H - 0.45, (z1 - 1.55) / 2, M["panel"])
        for z in (-1.55, 2.44) if x == X0 else (-1.55,):
            st.box(0.15, H - 0.9, 0.05, x, (H - 0.9) / 2, z, M["frame"])
        st.box(0.15, 0.05, z1 + 1.55, x, H - 0.92, (z1 - 1.55) / 2, M["frame"])
        for k in range(n):  # brush seal against overspray
            st.box(0.02, 0.09, 0.76, x, H - 0.985, -1.12 + k * 0.785, M["seal"])
    st.box(L, 0.1, 0.1, CX, H - 0.05, HALF_W, M["frame"])
    st.box(0.3 + L, 0.03, 0.08, CX, 0.015, HALF_W, M["steel"])
    return p.done(0.006, 1, cut=0.3), st.done(0.0035, 1), gl.done()


def low_strip(M):
    p = Part("LowStrip")
    for i in range(BAYS):
        if i != DOOR:
            p.box(BAY - 0.24, 0.03, 0.02, X0 + (i + 0.5) * BAY, 0.42, -HALF_W + 0.008, M["strip"])
    return p.done()


def ceiling(M):
    """Filter cushions in a T-grid, with sealed light fittings between them."""
    f, cl, la = Part("CeilingFrame"), Part("FilterCushions"), Part("CeilingLamps")
    rows = [(-1.75, 1.0), (0, 1.7), (1.75, 1.0)]  # centre and width of the filter rows; the lamps run between them
    nx = 10
    cw = L / nx
    for z, w in rows:
        cells = max(1, round(w / 0.85))
        for i in range(nx):
            for j in range(cells):
                cx, cz = X0 + (i + 0.5) * cw, z - w / 2 + (j + 0.5) * w / cells
                hx, hz = cw / 2 - 0.02, w / cells / 2 - 0.02
                n = kit.fine(8, 3)  # the cloth sags a little inside its frame
                pts = [[(cx + hx * (2 * a / n - 1), CEIL + 0.05 - 0.045 * (math.sin(math.pi * a / n) * math.sin(math.pi * b / n)) ** 0.6, cz + hz * (2 * b / n - 1)) for b in range(n + 1)] for a in range(n + 1)]
                slot = cl._slot(M["cloth"])
                from kit import g
                vs = [[cl.bm.verts.new(g(q)) for q in r] for r in pts]
                for a in range(n):
                    for b in range(n):
                        cl.bm.faces.new((vs[a][b], vs[a][b + 1], vs[a + 1][b + 1], vs[a + 1][b])).material_index = slot
                f.box(0.035, 0.05, w / cells, cx - cw / 2, CEIL + 0.035, cz, M["frame"])
                f.box(cw, 0.05, 0.035, cx, CEIL + 0.035, cz - w / cells / 2, M["frame"])
        f.box(L, 0.05, 0.035, CX, CEIL + 0.035, z + w / 2, M["frame"])
    for z in (-1.05, 1.05):
        for i in range(5):
            cx = X0 + (i + 0.5) * L / 5
            f.box(L / 5 - 0.02, 0.09, 0.36, cx, CEIL + 0.065, z, M["panel"])
            framed_h = (L / 5 - 0.16, 0.22)
            la.box(framed_h[0], 0.02, framed_h[1], cx, CEIL + 0.012, z, M["lamp"])
            for s in (-1, 1):
                f.box(framed_h[0] + 0.08, 0.03, 0.04, cx, CEIL + 0.008, z + s * 0.13, M["frame"])
                f.box(0.04, 0.03, 0.22, cx + s * (framed_h[0] / 2 + 0.02), CEIL + 0.008, z, M["frame"])
    return f.done(0.004, 1), cl.done(), la.done()


def floor(M):
    """Epoxy either side, and a real grating over the water pit, with the exhaust slots below."""
    e, gr, w, pit = Part("Floor"), Part("Grating"), Part("PitWater"), Part("Pit")
    bay = 1.25
    e.box(L + 40, 0.1, 8, CX, -0.05, bay + 4, M["concrete"])
    e.box(L + 40, 0.1, 4, CX, -0.05, -bay - 2, M["concrete"])
    for s in (-1, 1):
        e.box(20, 0.1, 2 * bay, CX + s * (L / 2 + 10), -0.05, 0, M["concrete"])
        gr.box(L, 0.012, 0.05, CX, 0.004, s * (bay + 0.01), M["steel"])
        pit.box(L, 0.9, 0.05, CX, -0.45, s * (bay + 0.025), M["pit"])
        for i in range(12):  # exhaust slots in the pit's sides
            pit.box(0.7, 0.16, 0.02, X0 + (i + 0.5), -0.3, s * bay, M["seal"])
    for x in (X0, X1):
        pit.box(0.05, 0.9, 2 * bay, x, -0.45, 0, M["pit"])
    w.box(L, 0.02, 2 * bay, CX, -0.62, 0, M["water"])
    n = int(L / 0.034)
    for i in range(n + 1):
        gr.box(0.005, 0.035, 2 * bay, X0 + i * L / n, -0.0185, 0, M["steel"])
    for k in range(26):
        gr.box(L, 0.008, 0.008, CX, -0.004, -bay + 0.05 + k * 0.096, M["steel"])
    for x in range(int(X0), int(X1) + 1):  # panel joints
        gr.box(0.014, 0.04, 2 * bay, x, -0.018, 0, M["frame"])
    return e.done(), gr.done(), w.done(), pit.done(cut=0.3)


def services(M):
    """Colour supply pipes with clamps and drops, a cable tray, and the exhaust duct behind the lintel."""
    p, c = Part("Pipes"), Part("CableTray")
    z = -HALF_W + 0.13
    for i, y in enumerate((2.86, 2.98, 3.1)):
        p.cyl(0.028, (X0 + 0.1, y, z), (X1 - 0.1, y, z), M["pipe"], 18)
        for k in range(1, BAYS):
            x = X0 + k * BAY
            p.lathe([(0.03, -0.013), (0.04, -0.011), (0.04, 0.011), (0.03, 0.013)], (x + 0.34, y, z), (1, 0, 0), M["steel"], 18)  # union
        for k in (2, 5):  # drops to the robots' valve blocks
            x = X0 + k * BAY + 0.12 + i * 0.07
            zz = z + 0.055
            p.tube([(x, y, z), (x, y - 0.02, zz), (x, y - 0.12, zz), (x, 1.62, zz), (x, 1.5, zz)], 0.013, M["pipe"], 12)
    for k in range(BAYS + 1):
        x = X0 + k * BAY
        p.box(0.03, 0.34, 0.03, x + 0.0, 2.98, z - 0.045, M["frame"])
        for y in (2.86, 2.98, 3.1):
            p.box(0.032, 0.016, 0.09, x, y - 0.034, z - 0.01, M["steel"])
    for k in (2, 5):  # valve blocks
        x = X0 + k * BAY + 0.19
        p.box(0.3, 0.24, 0.12, x, 1.38, z + 0.03, M["frame"])
        for i in range(3):
            p.lathe([(0.02, 0), (0.02, 0.035), (0.026, 0.037), (0.026, 0.05)], (x - 0.08 + i * 0.08, 1.4, z + 0.09), (0, 0, 1), M["dark"], 16)
    y = 3.3
    for s in (-1, 1):
        c.box(L - 0.2, 0.06, 0.006, CX, y, z + s * 0.1, M["steel"])
    for k in range(int((L - 0.2) / 0.25)):
        c.box(0.02, 0.012, 0.2, X0 + 0.2 + k * 0.25, y - 0.022, z, M["steel"])
    for i, r in enumerate((0.012, 0.009, 0.014, 0.01, 0.012)):
        zz = z - 0.065 + i * 0.032
        c.tube([(X0 + 0.1 + k * (L - 0.2) / 14, y - 0.004 + 0.004 * math.sin(k * 2.1 + i), zz + 0.006 * math.sin(k * 1.3 + i * 2)) for k in range(15)], r, M["cable"], 8, 3)
    return p.done(0.002, 1), c.done()


def conveyor(M, x0=-14.0, x1=15.0):
    """Two rails on bolted stands, a drive chain down the middle and flanged rollers. It repeats every 6 m."""
    r, ch, ro = Part("Conveyor"), Part("Chain"), Part("Rollers")
    cx, ln = (x0 + x1) / 2, x1 - x0
    for s in (-1, 1):  # C-profile rails
        r.box(ln, 0.17, 0.012, cx, 0.4, s * 0.47, M["frame"])
        for y in (0.32, 0.48):
            r.box(ln, 0.012, 0.06, cx, y, s * 0.445, M["frame"])
    n = int(ln / 1.5)
    for i in range(n):
        x = x0 + (i + 0.5) * ln / n
        r.box(0.06, 0.05, 0.9, x, 0.29, 0, M["frame"])
        for s in (-1, 1):
            r.box(0.06, 0.27, 0.06, x, 0.135, s * 0.4, M["frame"])
            r.box(0.14, 0.012, 0.14, x, 0.006, s * 0.4, M["steel"])
            for a in (-1, 1):
                r.cyl(0.009, (x + a * 0.05, 0.012, s * 0.45), (x + a * 0.05, 0.026, s * 0.45), M["steel"], 6)
    k = int(ln / 0.6)
    for i in range(k):
        x = x0 + (i + 0.5) * ln / k
        for s in (-1, 1):
            ro.lathe([(0.05, -0.05), (0.052, 0.028), (0.066, 0.034), (0.066, 0.046)], (x, 0.488, s * 0.4), (0, 0, s), M["steel"], 20)
            ro.cyl(0.013, (x, 0.488, s * 0.45), (x, 0.488, s * 0.495), M["dark"], 10)
    pitch = 0.1
    for i in range(int(ln / pitch)):  # link plates, alternating inner and outer
        x = x0 + (i + 0.5) * pitch
        for s in (-1, 1):
            ch.box(pitch * 0.98, 0.034, 0.005, x, 0.44, s * (0.016 if i % 2 else 0.022), M["steel"])
        ch.cyl(0.012, (x - pitch / 2, 0.44, -0.027), (x - pitch / 2, 0.44, 0.027), M["dark"], 8)
    ch.box(ln, 0.012, 0.09, cx, 0.408, 0, M["frame"])
    return r.done(0.002, 1), ch.done(), ro.done()


def skid(M, x=0.0):
    """A body skid: two runners with turned-up ends, cross tubes and four locating posts under the sills."""
    p = Part("Skid")
    top = 0.62
    for s in (-1, 1):
        z = s * 0.4
        p.loft([((x + a, b, z), (0, 1, 0), (0, 0, 1), 0.03, 0.035, 0.01) for a, b in ((-2.5, 0.63), (-2.36, 0.585), (2.36, 0.585), (2.5, 0.63))], M["steel"], 3)
    for a in (-1.7, -0.6, 0.6, 1.7):
        p.cyl(0.026, (x + a, 0.6, -0.62), (x + a, 0.6, 0.62), M["steel"], 14)
    for a in (-1.15, 1.2):
        p.box(0.09, 0.05, 1.3, x + a, 0.6, 0, M["frame"])
        for s in (-1, 1):
            p.cyl(0.02, (x + a, top - 0.01, s * 0.6), (x + a, top + 0.13, s * 0.6), M["steel"], 14)
            p.cyl(0.036, (x + a, top + 0.13, s * 0.6), (x + a, top + 0.15, s * 0.6), M["dark"], 18)
    return p.done(0.003, 2)


def reciprocator(M, z=0.2):
    """The overhead gun's beam, with linear guides, a cable chain and the carriage that carries the atomiser."""
    p, c = Part("Reciprocator"), Part("Carriage")
    x, y = 1.4, 3.2
    p.box(0.2, 0.16, 4.7, x, y, 0, M["panel"])
    for s in (-1, 1):
        p.box(0.016, 0.022, 4.5, x + s * 0.108, y - 0.03, 0, M["steel"])
        p.box(0.3, 0.012, 0.14, x, y + 0.086, s * 2.2, M["steel"])
        p.box(0.08, 0.16, 0.08, x, y + 0.16, s * 2.2, M["frame"])
        p.box(0.22, 0.18, 0.03, x, y, s * 2.36, M["dark"])
    for k in range(26):
        p.box(0.045, 0.03, 0.044, x + 0.15, y + 0.06, -2.2 + k * 0.05, M["dark"])
    c.loft([((x, yy, z), (1, 0, 0), (0, 0, 1), hx, 0.15, 0.03) for yy, hx in ((y - 0.24, 0.1), (y - 0.18, 0.15), (y + 0.05, 0.15))], M["panel"])
    c.cyl(0.05, (x, y - 0.3, z), (x, y - 0.23, z), M["steel"], 32)
    return p.done(0.004), c.done(0.004)


def sign(text, at, size, m, turn):
    """Flat lettering on a wall; `turn` is the direction it faces, about the vertical."""
    import bpy
    from kit import g

    cu = bpy.data.curves.new("Sign", "FONT")
    cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y = text, size, 0.002, "CENTER", "CENTER"
    cu.materials.append(m)
    o = bpy.data.objects.new("Sign", cu)
    bpy.context.scene.collection.objects.link(o)
    o.location, o.rotation_euler = g(at), (math.pi / 2, 0, turn)
    return o


def signs(M):
    return [sign("BOOTH-06", (X0 + 0.056, 3.13, 0.3), 0.36, M["sign"], math.pi / 2), sign("CLEARCOAT", (X0 + 0.056, 2.86, 0.3), 0.13, M["sign"], math.pi / 2),
            sign("6", (X0 + 0.5 * BAY, 0.8, -HALF_W + 0.01), 0.3, M["sign"], 0)]


def build_booth():
    M = materials()
    return dict(walls=walls(M), strip=low_strip(M), ceiling=ceiling(M), floor=floor(M), services=services(M), conveyor=conveyor(M), over=reciprocator(M), signs=signs(M), M=M)
