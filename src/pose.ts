import type { Point, Vector } from './types.ts'
export const degrees = 180 / Math.PI
export function pose(m: number[]) {
  // MediaPipe canonical-to-camera matrix, column major. Screen y points down.
  return {
    yaw: Math.atan2(m[8], m[10]),
    pitch: Math.atan2(-m[9], Math.hypot(m[8], m[10])),
    roll: Math.atan2(-m[1], m[5]),
  }
}
export function unit(x: number, y: number, z: number): Vector {
  const n = Math.hypot(x, y, z)
  return { x: x / n, y: y / n, z: z / n }
}
export function rotate(m: number[], x: number, y: number) {
  return unit(m[0] * x - m[4] * y + m[8], -m[1] * x + m[5] * y - m[9], m[2] * x - m[6] * y + m[10])
}
// Image derivative of a pinhole projection at the midpoint between the eyes.
// Positive z is toward the lens. Focal length approximates 60 degrees horizontal FOV.
export function project(o: Point, v: Vector, w: number, h: number) {
  const f = Math.max(w, h) * 0.866
  return { x: v.x + ((o.x - w / 2) * v.z) / f, y: v.y + ((o.y - h / 2) * v.z) / f }
}
export function edge(o: Point, d: Point, w: number, h: number) {
  const cut = (p: number, v: number, max: number) =>
    Math.abs(v) < 1e-8 ? Infinity : ((v > 0 ? max : 0) - p) / v
  const t = Math.min(cut(o.x, d.x, w), cut(o.y, d.y, h))
  if (!Number.isFinite(t) || t <= 0) return
  return { x: o.x + t * d.x, y: o.y + t * d.y }
}
function cameraBasis(o: Point, w: number, h: number) {
  const toward = unit(w / 2 - o.x, h / 2 - o.y, 0.866 * Math.max(w, h))
  const right = unit(toward.z, 0, -toward.x)
  const down = {
    x: toward.y * right.z,
    y: toward.z * right.x - toward.x * right.z,
    z: -toward.y * right.x,
  }
  return { right, down, toward }
}
// Report changes in head orientation relative to the local viewing axis.
// A face aimed at the lens can move off-center without turning away from it.
export function relativeTurn(m: number[], center: Point, w: number, h: number) {
  const { right, down, toward } = cameraBasis(center, w, h)
  const dot = (v: Vector) => m[8] * v.x - m[9] * v.y + m[10] * v.z
  const x = dot(right),
    y = dot(down),
    z = dot(toward)
  return { x: Math.atan2(x, z), y: Math.atan2(y, Math.hypot(x, z)) }
}
// A crop has a different principal point. Express its rotation in the original
// camera basis so a straight look toward the lens stays straight off center.
export function restoreRotation(
  m: number[],
  local: Point,
  side: number,
  full: Point,
  w: number,
  h: number
) {
  const a = cameraBasis(local, side, side)
  const b = cameraBasis(full, w, h)
  const out = [...m]
  for (const i of [0, 4, 8]) {
    // MediaPipe uses positive y up, while cameraBasis uses image y down.
    const dot = (v: Vector) => m[i] * v.x - m[i + 1] * v.y + m[i + 2] * v.z
    const x = dot(a.right),
      y = dot(a.down),
      z = dot(a.toward)
    out[i] = x * b.right.x + y * b.down.x + z * b.toward.x
    out[i + 1] = -(y * b.down.y + z * b.toward.y)
    out[i + 2] = x * b.right.z + y * b.down.z + z * b.toward.z
  }
  return out
}
// Express camera-relative gaze in the image camera frame, including off-axis faces.
// The Intel graph emits negative depth for a viewer facing the camera.
export function fromIntel([x, y, z]: number[], o: Point, w: number, h: number) {
  const { right, down, toward } = cameraBasis(o, w, h)
  return unit(
    x * right.x - y * down.x - z * toward.x,
    -y * down.y - z * toward.y,
    x * right.z - y * down.z - z * toward.z
  )
}
