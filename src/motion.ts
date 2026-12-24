import { clamp, distance, mid, type Point } from './types.ts'
import type { Measurement } from './eyes.ts'

// Positions and distances here are in source pixels, even for portrait video.
// Cheek midpoint is less sensitive to head rotation than the nose.
export function position(q: Measurement) {
  return {
    center: mid(q.p[234], q.p[454]),
    span: Math.max(
      distance(q.p[234], q.p[454]),
      0.74 * distance(q.p[10], q.p[152]),
      (3.5 * q.width) / q.sampleScale
    ),
  }
}
type Position = ReturnType<typeof position>
type Observation = Position & { time: number }
const delta = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
const scaled = (p: Point, k: number) => ({ x: p.x * k, y: p.y * k })
const add = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y })
const length = (p: Point) => Math.hypot(p.x, p.y)
const zero = { x: 0, y: 0 }
const expiry = 350

// Prediction is only for association and choosing the next search region.
// All measurements and rendered rays must come from the current detection.
export class FaceMotion {
  private sample?: Observation
  private velocity = zero
  reset() {
    this.sample = undefined
    this.velocity = zero
  }
  predict(time: number) {
    const prev = this.sample
    if (!prev || time < prev.time || time - prev.time > expiry) return
    const dt = Math.min(time - prev.time, 240)
    const step = scaled(this.velocity, dt)
    const offset = scaled(step, Math.min(1, (1.5 * prev.span) / Math.max(1, length(step))))
    return { center: add(prev.center, offset), offset, span: prev.span, previous: prev.center }
  }
  score(current: Position, time: number, w: number, h: number) {
    const predicted = this.predict(time)
    if (!predicted) return
    const ratio = current.span / predicted.span
    if (!Number.isFinite(ratio) || ratio < 0.56 || ratio > 1.8) return Infinity
    const gate = clamp(0.82 * predicted.span, 0.045 * Math.max(w, h), 0.16 * Math.max(w, h))
    const forecast = distance(current.center, predicted.center)
    const prior = distance(current.center, predicted.previous)
    // Allow a short reversal or stop. Prefer a continuation over a bystander
    // at the previous location, penalizing abrupt changes in apparent size.
    const cost = Math.min(forecast, prior + 0.55 * length(predicted.offset))
    if (Math.min(forecast, prior) > gate) return Infinity
    return cost / gate + Math.abs(Math.log(ratio)) * 0.8
  }
  observe(current: Position, time: number) {
    const last = this.sample
    const dt = last ? time - last.time : 0
    if (last && dt === 0) return
    if (!last || dt < 8 || dt > expiry) this.velocity = zero
    else {
      const movement = delta(current.center, last.center)
      const v = length(movement) < Math.max(1.5, last.span * 0.012) ? zero : scaled(movement, 1 / dt)
      const weight = length(v) === 0 ? 0.85 : clamp(1 - Math.exp(-dt / 65), 0.35, 0.9)
      this.velocity = add(scaled(this.velocity, 1 - weight), scaled(v, weight))
    }
    this.sample = { ...current, time }
  }
}

type Reading = {
  nose: Point
  time: number
  eyes: Point
  turn: Point
  center: Point
  span: number
  single?: number
}
export type Movement = { eyes: Point; turn: Point; travel: Point }
export class MovementHistory {
  private samples: Reading[] = []
  clear() {
    this.samples = []
  }
  observe(q: Measurement, where: Position, time: number): Movement | undefined {
    const last = this.samples.at(-1)
    if (last && (time < last.time || time - last.time > expiry || q.single !== last.single)) this.clear()
    if (this.samples.at(-1)?.time === time) this.samples.pop()
    const current = {
      ...where,
      time,
      single: q.single,
      eyes: { x: q.x, y: q.y },
      turn: q.relativeTurn,
      nose: scaled(delta(q.p[1], where.center), 1 / where.span),
    }
    this.samples.push(current)
    // Compare measurements over about 160 ms of source time at any FPS.
    while (this.samples.length > 2 && time - this.samples[1].time >= 160) this.samples.shift()
    const first = this.samples[0]
    if (time - first.time < 65) return
    const d = delta(current.eyes, first.eyes)
    const c = Math.cos(q.head.roll),
      s = Math.sin(q.head.roll)
    const travel = scaled(delta(current.center, first.center), 2 / (current.span + first.span))
    const turn = delta(current.turn, first.turn)
    // When the face travels, a changing crop can perturb the estimated pose.
    // Check that the nose also moved relative to the cheeks along the turn.
    const nose = delta(current.nose, first.nose)
    const supported = length(travel) < 0.06 || nose.x * turn.x + nose.y * turn.y >= 0.025 * length(turn)
    return {
      eyes: { x: c * d.x - s * d.y, y: s * d.x + c * d.y },
      turn: supported ? turn : zero,
      travel,
    }
  }
}

const directions = ['Right', 'Down right', 'Down', 'Down left', 'Left', 'Up left', 'Up', 'Up right']
export function direction(vector: Point, threshold: number, mirror: boolean) {
  if (length(vector) < threshold) return { label: 'Steady', angle: undefined }
  const angle = Math.atan2(vector.y, mirror ? -vector.x : vector.x)
  return {
    label: directions[(Math.round((angle * 4) / Math.PI) + 8) % 8],
    angle: (angle * 180) / Math.PI,
  }
}
