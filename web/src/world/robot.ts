import { armAngles, P } from "../../sims/booth/kin.js"

// Where a paint robot stands and how its arm follows the gun's stroke, as plain numbers, so a test can check that the
// arm never touches its own pillar. Local axes: y up, z along the line, x toward the car.

export type V2 = [number, number]
export type RobotShape = { J2: { y: number; z: number }; v1: V2; v2: V2; flange: [number, number, number] }

export const ROBOT = { tipZ: 1.17, reach: 0.45, j2y: P.side.lo + P.side.stroke / 2 + 0.14, pillar: 0.36 }
export const pillarHeight = (r: RobotShape) => ROBOT.j2y - r.J2.y

/** Joint angles for a place in the stroke (0 low, 1 high). Elbow up: bent down, it would swing through the pillar. */
export function armPose(k: number, r: RobotShape): number[] {
  const dy = P.side.lo + k * P.side.stroke - pillarHeight(r) - r.flange[1] - r.J2.y
  return armAngles([dy, -ROBOT.reach], r.v1, r.v2, -1)
}
