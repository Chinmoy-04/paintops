// Types for the parts of kin.js the web app uses.
export const P: {
  pitch: number
  body: { l: number; w: number; h: number }
  skidTop: number
  side: { x: number; z: number; lo: number; stroke: number }
  top: { x: number; y: number; lo: number; stroke: number }
  gunMax: number
  overlapTarget: number
  guns: number
  solids: number
  te: number
  speedRange: [number, number]
  nominal: number
}
export type Readouts = {
  vMin: number
  u: number
  limited: boolean
  overlap: number
  strokesPerMin: number
  bodiesPerHour: number
  dwell: number
  flow: number
  film: number
  spec: [number, number]
  filmState: "thin" | "heavy" | "ok"
}
export const PERIMETER: number
export function readouts(vMin: number, coat?: string): Readouts
export function stroke01(phase: number): number
export function phaseRate(vMin: number): number
export function armAngles(d: [number, number], v1: [number, number], v2: [number, number], elbow?: 1 | -1): [number, number, number]
