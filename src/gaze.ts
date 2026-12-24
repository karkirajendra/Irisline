import { FaceMotion, MovementHistory, position } from './motion.ts'
import { measure, type Measurement } from './eyes.ts'
import { project, rotate, unit, fromIntel } from './pose.ts'
import { distance, type Face, type Options, type Point } from './types.ts'
import { Stabilizer } from './smoothing.ts'
import { EventDetector } from './events.ts'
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
  private path = new FaceMotion()
  private history = new MovementHistory()
  private previous?: Previous
  // Fixations, saccades, pursuit, blinks, winks and head gestures.
  events = new EventDetector()
  search(time: number, w: number, h: number) {
    const predicted = this.path.predict(time)
    if (!this.last || !predicted) return { anchor: this.last }
    const { center, offset } = predicted
    return {
      anchor: { x: this.last.x + offset.x / w, y: this.last.y + offset.y / h },
      center:
        Math.hypot(offset.x, offset.y) > predicted.span * 0.04
          ? { x: center.x / w, y: center.y / h }
          : undefined,
    }
  }
  private clearMotion() {
    this.history.clear()
    this.previous = undefined
    this.smooth = new Stabilizer()
  }
  reset(anchor?: Point) {
    this.path.reset()
    this.last = anchor
    this.pinned = !!anchor
    this.clearMotion()
    this.events.reset()
  }
  track(faces: Face[], w: number, h: number, time: number, response: Options['response'] = 'Balanced') {
    const last = this.last
    const all = faces
      .filter((f) => f.p.length >= 478 && f.m.length === 16)
      .map((face) => {
        const q = measure(face, w, h)
        const where = position(q)
        const d = last ? distance(last, { x: q.nx, y: q.ny }) : Infinity
        const score =
          this.path.score(where, time, w, h) ??
          (d < Math.min(0.16, Math.max(0.055, q.size * 2)) ? d : Infinity)
        return { face, q, where, score }
      })
      .filter(
        ({ where, q }) =>
          Number.isFinite(where.center.x + where.center.y + where.span + q.nx + q.ny) && where.span > 0
      )
    if (!all.length) {
      this.clearMotion()
      this.events.lost(time)
      if (!this.pinned && !this.path.predict(time)) this.last = undefined
      return
    }
    all.sort((a, b) => a.score - b.score || b.q.size - a.q.size)
    const near = Number.isFinite(all[0].score)
    const ambiguous =
      this.pinned && all.length > 1 && this.path.predict(time) && all[1].score - all[0].score < 0.06
    if (!near || ambiguous) {
      this.clearMotion()
      if (this.pinned) {
        this.events.lost(time)
        return
      }
      this.path.reset()
      // A different face starts its own event history.
      if (last) this.events.reset()
    }
    const { face, q, where } = all[0]
    this.path.observe(where, time)
    this.last = { x: q.nx, y: q.ny }
    const vector = !q.problem ? estimate(q, face, w, h) : undefined
    const raw = vector && project(q.center, vector, w, h)
    if (!raw || (this.previous && (time - this.previous.time > 350 || time < this.previous.time)))
      this.clearMotion()
    const moving = !!(raw && this.previous && confirmsMotion(this.previous, q, raw))
    const ray = raw && this.smooth.update(raw, time, 0.46, moving, response, q.quality)
    if (raw && ray) this.previous = { q, raw, time }
    if (!ray) this.history.clear()
    const movement = ray && this.history.observe(q, where, time)
    // Only a direction that produced a ray on this frame feeds gaze kinematics.
    const events = this.events.observe(time, q, ray ? vector : undefined, moving)
    return {
      q,
      moving,
      movement,
      events,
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
