// Types for the parts of kin.js the web app's 3D world uses.
export const P: {
  pitch: number
  body: { l: number; w: number; h: number }
  skidTop: number
  side: { x: number; z: number; lo: number; stroke: number }
  top: { x: number; y: number; lo: number; stroke: number }
  nominal: number
}
export function stroke01(phase: number): number
export function phaseRate(vMin: number): number
export function armAngles(d: [number, number], v1: [number, number], v2: [number, number], elbow?: 1 | -1): [number, number, number]
