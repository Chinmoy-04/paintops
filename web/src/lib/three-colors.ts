import { Color } from "three"
import { onLook } from "@/lib/look"

// three.js cannot parse oklch(), and DESIGN.md's tokens are oklch. Paint one pixel with the
// CSS variable on a 2D canvas and read it back as sRGB, so the 3D views use the same tokens.
const cache = new Map<string, Color>()

export function tokenColor(name: string): Color {
  const hit = cache.get(name)
  if (hit) return hit
  const color = read(name)
  cache.set(name, color)
  return color
}

// After a change of theme every colour handed out so far gets its new value, in place.
onLook(() => {
  for (const [name, color] of cache) color.copy(read(name))
})

function read(name: string): Color {
  const css = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888"
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return new Color().setRGB(r / 255, g / 255, b / 255, "srgb")
}
