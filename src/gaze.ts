import { measure, type Measurement } from './eyes.ts'
import { project, rotate, unit, fromIntel } from './pose.ts'
import { distance, type Face, type Point } from './types.ts'
import { Stabilizer } from './smoothing.ts'
export function estimate(q: Measurement, face: Face, w: number, h: number) {
  // Iris motion relative to both canthi, with the look blendshapes as a second cue.
  const geo = rotate(face.m, q.x * 1.9 + q.bx * 0.19, q.y * 2.6 + q.by * 0.31)
  // The network requires two usable eye patches.
  if (!face.vector || q.single !== undefined) return geo
  const net = fromIntel(face.vector, q.center, w, h)
  if (
    !Number.isFinite(net.x + net.y + net.z) ||
    net.z < 0.12 ||
    net.x * geo.x + net.y * geo.y + net.z * geo.z < 0.55
  )
    return q.quality >= 0.55 && (Math.abs(q.head.yaw) > 0.4 || Math.abs(q.x) > 0.14) ? geo : undefined
  return unit(0.76 * net.x + 0.24 * geo.x, 0.76 * net.y + 0.24 * geo.y, 0.76 * net.z + 0.24 * geo.z)
}
type Previous = { q: Measurement; raw: Point; time: number }
function confirmsMotion(last: Previous, q: Measurement, raw: Point) {
  const dx = raw.x - last.raw.x,
    dy = raw.y - last.raw.y
  const length = Math.hypot(dx, dy)
  if (length < 0.06) return false
  const aligned = (x: number, y: number, min: number) =>
    Math.hypot(x, y) >= min && x * dx + y * dy > 0.45 * length * Math.hypot(x, y)
  if (aligned(q.head.yaw - last.q.head.yaw, q.head.pitch - last.q.head.pitch, 0.075)) return true
  if (last.q.single !== q.single) return false
  const c = Math.cos(q.head.roll),
    s = Math.sin(q.head.roll)
  return q.visible.every((eye, i) => {
    const old = last.q.visible[i]
    const x = eye.x - old.x,
      y = (eye.y - old.y) * 1.4
    return aligned(c * x - s * y, s * x + c * y, 0.035)
  })
}
export class Tracker {
  last?: Point
  pinned = false
  smooth = new Stabilizer()
  private previous?: Previous
  private clearMotion() {
    this.previous = undefined
    this.smooth = new Stabilizer()
  }
  reset(anchor?: Point) {
    this.last = anchor
    this.pinned = !!anchor
    this.clearMotion()
  }
  track(faces: Face[], w: number, h: number, time: number) {
    const all = faces
      .filter((f) => f.p.length >= 478 && f.m.length === 16)
      .map((face) => ({ face, q: measure(face, w, h) }))
    if (!all.length) {
      this.clearMotion()
      if (!this.pinned) this.last = undefined
      return
    }
    all.sort((a, b) => b.q.size - a.q.size)
    const last = this.last
    const delta = (q: Measurement) => (last ? distance(last, { x: q.nx, y: q.ny }) : Infinity)
    const near =
      last &&
      [...all]
        .sort((a, b) => delta(a.q) - delta(b.q))
        .find(({ q }) => delta(q) < Math.min(0.16, Math.max(0.055, q.size * 2)))
    if (!near) {
      this.clearMotion()
      if (this.pinned) return
    }
    const { face, q } = near || all[0]
    this.last = { x: q.nx, y: q.ny }
    const vector = !q.problem ? estimate(q, face, w, h) : undefined
    const raw = vector && project(q.center, vector, w, h)
    if (!raw || (this.previous && (time - this.previous.time > 350 || time < this.previous.time)))
      this.clearMotion()
    const moving = !!(raw && this.previous && confirmsMotion(this.previous, q, raw))
    const ray = raw && this.smooth.update(raw, time, 0.46, moving)
    if (raw && ray) this.previous = { q, raw, time }
    return {
      q,
      moving,
      changed: !!last && !near,
      others: all.filter((a) => a.q !== q).map((a) => a.q),
      vector,
      raw,
      ray,
      problem: q.problem || (!ray ? 'Low confidence · reacquiring' : ''),
    }
  }
}
export type Track = NonNullable<ReturnType<Tracker['track']>>
