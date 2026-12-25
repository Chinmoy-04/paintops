"""The loading screen's car: the same picture as an ink drawing (line, and fill for its paper), in primer and in the finished paint of every theme.

    blender --background --python scripts/models/blender/loader.py -- <output folder> <side|top> [line,fill,primer,petrol,...]

Straight on and without perspective, so a front that moves over the picture is a plane that moves along the car: from the side
for wide screens, from above (nose up) for upright ones. The ground is transparent and only holds the shadow. The colours come
from the [data-look] blocks in src/index.css. Run by scripts/models/loader.mjs.
"""
import math
import os
import re
import sys

import bpy
from mathutils import Euler

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit  # noqa: E402

kit.DETAIL = 1.0
import car  # noqa: E402

car.SHARE = {1.0: (1.0, 1.0)}  # a picture can have every triangle, so the tyres are round

args = sys.argv[sys.argv.index("--") + 1:]
OUT, VIEW = os.path.abspath(args[0]), args[1]
ONLY = args[2].split(",") if len(args) > 2 else None
SCALE = int(os.environ.get("SCALE", 100))  # percent, for a quick look


def linear(lightness, chroma, hue):
    """oklch to the linear colour Blender works in."""
    a, b = chroma * math.cos(math.radians(hue)), chroma * math.sin(math.radians(hue))
    l_, m, s = ((lightness + x * a + y * b) ** 3 for x, y in ((0.3963377774, 0.2158037573), (-0.1055613458, -0.0638541728), (-0.0894841775, -1.291485548)))
    rgb = (4.0767416621 * l_ - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l_ + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l_ - 0.7034186147 * m + 1.707614701 * s)
    return (*(max(0.0, c) for c in rgb), 1)


def looks():
    css = open(os.path.join(HERE, "../../../src/index.css"), encoding="utf-8").read()
    blocks = {"petrol": css}
    for m in re.finditer(r':root\[data-look="(\w+)"\],[^{]*\{([^}]*)\}', css):
        blocks[m[1]] = m[2]
    return {k: [linear(*map(float, re.search(rf"--paint-{p}: oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)", b).groups())) for p in ("face", "flop", "glow")] for k, b in blocks.items()}


bpy.ops.wm.read_factory_settings(use_empty=True)
body, trim, panes, hood, _, _ = car.build()
bpy.data.objects.remove(hood)
sc = bpy.context.scene

# ---- the paint: face to flop with the angle, a pearl tone between them, fine flakes under a clear coat
paint = bpy.data.materials["Paint"]
paint.use_nodes = True
nt = paint.node_tree
nt.nodes.clear()
new, link = nt.nodes.new, nt.links.new
out, coat = new("ShaderNodeOutputMaterial"), new("ShaderNodeBsdfPrincipled")
link(coat.outputs[0], out.inputs[0])
facing, ramp = new("ShaderNodeLayerWeight"), new("ShaderNodeValToRGB")
facing.inputs[0].default_value = 0.42
link(facing.outputs["Facing"], ramp.inputs[0])
ramp.color_ramp.elements.new(0.5)
for e, at in zip(ramp.color_ramp.elements, (0.12, 0.5, 0.86) if VIEW == "side" else (0.03, 0.22, 0.55)):
    e.position = at
link(ramp.outputs[0], coat.inputs["Base Color"])
flakes, tilt = new("ShaderNodeTexNoise"), new("ShaderNodeBump")
flakes.inputs["Scale"].default_value = 900
tilt.inputs["Strength"].default_value = 0.05
link(flakes.outputs[0], tilt.inputs["Height"])


def wear(face, flop, glow):
    pearl = [0.8 * (a + b) / 2 + 0.2 * c for a, b, c in zip(face, flop, glow)]
    for e, c in zip(ramp.color_ramp.elements, (face, (*pearl[:3], 1), flop)):
        e.color = c
    coat.inputs["Metallic"].default_value = 0.55
    coat.inputs["Roughness"].default_value = 0.36
    coat.inputs["Coat Weight"].default_value = 1
    coat.inputs["Coat Roughness"].default_value = 0.03
    if not coat.inputs["Normal"].is_linked:
        link(tilt.outputs[0], coat.inputs["Normal"])


def primer():
    for e in ramp.color_ramp.elements:
        e.color = (0.36, 0.37, 0.38, 1)
    coat.inputs["Metallic"].default_value = 0
    coat.inputs["Roughness"].default_value = 0.7
    coat.inputs["Coat Weight"].default_value = 0


glass = bpy.data.materials["Glass"]
glass.use_nodes = True
g = next(n for n in glass.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
g.inputs["Base Color"].default_value = (0.16, 0.18, 0.19, 1)
g.inputs["Transmission Weight"].default_value = 0.85
g.inputs["Roughness"].default_value = 0.02

# ---- the studio: a pale hall, one long lamp above and one low to each side, a floor that only takes the shadow
sc.world = bpy.data.worlds.new("Hall")
sc.world.use_nodes = True
bg = sc.world.node_tree.nodes["Background"]
bg.inputs[0].default_value, bg.inputs[1].default_value = (0.8, 0.82, 0.84, 1), 0.3


def lamp(at, turn, size, power, only_mirrored=False):
    d = bpy.data.lights.new("Lamp", "AREA")
    d.shape, d.size, d.size_y, d.energy = "RECTANGLE", *size, power
    o = bpy.data.objects.new("Lamp", d)
    sc.collection.objects.link(o)
    o.location, o.rotation_euler = at, turn
    o.visible_diffuse = not only_mirrored


if VIEW == "side":
    lamp((0, -1.1, 3.6), (math.radians(16), 0, 0), (7.5, 0.9), 200)
    lamp((0, 0.6, 3.4), (math.radians(-8), 0, 0), (7.5, 0.5), 70)
    lamp((0, -5, 1.5), (math.radians(84), 0, 0), (9, 0.5), 80, True)
else:  # two strips along the car, one line of light on each side of it
    for side in (-1, 1):
        lamp((0, side * 2.1, 4), (math.radians(side * 24), 0, 0), (9, 0.16), 125)
bpy.ops.mesh.primitive_plane_add(size=40)
floor = bpy.context.object
floor.is_shadow_catcher = True

prefs = bpy.context.preferences
prefs.addons.find("cycles") >= 0 or bpy.ops.preferences.addon_enable(module="cycles")
sc.render.engine = "CYCLES"
cy = prefs.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA", "HIP"):
    try:
        cy.compute_device_type = kind
    except TypeError:
        continue
    cy.get_devices()
    if any(d.type == kind for d in cy.devices):
        for d in cy.devices:
            d.use = d.type == kind
        sc.cycles.device = "GPU"
        break
sc.cycles.samples = 128
sc.render.use_persistent_data = True
sc.render.resolution_percentage = SCALE
sc.cycles.use_denoising = True
sc.render.film_transparent = True
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.view_settings.view_transform = "Standard"

cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
cam.data.type, cam.data.ortho_scale = "ORTHO", 5.6
sc.collection.objects.link(cam)
sc.camera = cam
VIEWS = {
    "side": ((0, -20 * math.cos(math.radians(4)), 0.56 + 20 * math.sin(math.radians(4))), (math.radians(86), 0, 0), (2240, 800)),
    "top": ((0, 0, 20), (0, 0, math.radians(-90)), (1120, 2240)),
}


def shoot(name):
    sc.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)


def flat(on, lines=False):
    """The drawing: only the lines, on nothing; or only the shape."""
    sc.render.use_freestyle = on and lines
    blank.node_tree.links.new((hold if lines else shape).outputs[0], end.inputs[0])
    floor.hide_render = on
    bpy.context.view_layer.material_override = blank if on else None
    sc.cycles.samples = 16 if on else 128


blank = bpy.data.materials.new("Blank")
blank.use_nodes = True
blank.node_tree.nodes.clear()
hold = blank.node_tree.nodes.new("ShaderNodeHoldout")
shape = blank.node_tree.nodes.new("ShaderNodeEmission")
end = blank.node_tree.nodes.new("ShaderNodeOutputMaterial")
fs = bpy.context.view_layer.freestyle_settings
fs.crease_angle = math.radians(140)
for old in list(fs.linesets):
    fs.linesets.remove(old)
for name, width, kinds in (("Outline", 4.2, ("contour",)), ("Shape", 2.0, ("silhouette", "border", "crease", "material_boundary"))):
    ls = fs.linesets.new(name)
    for k in ("silhouette", "border", "crease", "material_boundary", "contour", "external_contour", "edge_mark", "ridge_valley", "suggestive_contour"):
        setattr(ls, "select_" + k, k in kinds)
    ls.linestyle = ls.linestyle or bpy.data.linestyles.new(name)
    ls.linestyle.thickness = width
    ls.linestyle.color = (0, 0, 0)

at, turn, (w, h) = VIEWS[VIEW]
cam.location, cam.rotation_euler = at, Euler(turn)
sc.render.resolution_x, sc.render.resolution_y = w, h
for name in ("line", "fill"):
    if not ONLY or name in ONLY:
        flat(True, name == "line")
        shoot(f"{VIEW}-{name}")
        flat(False)
if not ONLY or "primer" in ONLY:
    primer()
    shoot(f"{VIEW}-primer")
for look, colours in looks().items():
    if not ONLY or look in ONLY:
        wear(*colours)
        shoot(f"{VIEW}-{look}")
