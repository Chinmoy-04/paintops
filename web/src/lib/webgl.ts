// No three.js import here: the main bundle uses these checks before the 3D chunk loads.

export function hasWebGL(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2")
  } catch {
    return false
  }
}

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
