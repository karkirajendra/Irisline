import { distance, type Point } from './types.ts'
export function oneEuro(min = 1.6, beta = 4) {
  let time = 0,
    raw = 0,
    filtered = 0,
    velocity = 0,
    ready = false
  return (v: number, t: number) => {
    const dt = (t - time) / 1000
    time = t
    if (!ready || dt <= 0 || dt > 0.35) {
      ready = true
      velocity = 0
      return (filtered = raw = v)
    }
    const alpha = (f: number) => 1 / (1 + 1 / (2 * Math.PI * f * dt))
    velocity += alpha(1.5) * ((v - raw) / dt - velocity)
    raw = v
    filtered += alpha(min + beta * Math.abs(velocity)) * (v - filtered)
    return filtered
  }
}
export class Stabilizer {
  x = oneEuro()
  y = oneEuro()
  previous?: Point
  pending?: Point
  update(p: Point, time: number, threshold = 0.46, moving = false) {
    // A step supported by the measured eyes or head needs no second frame.
    // Restart the low-pass filter at the new fixation to avoid dragging across it.
    if (moving && this.previous && distance(p, this.previous) > 0.18) {
      this.x = oneEuro()
      this.y = oneEuro()
      this.previous = undefined
    }
    if (
      this.previous &&
      distance(p, this.previous) > threshold &&
      (!this.pending || distance(p, this.pending) > 0.15)
    ) {
      this.pending = p
      return
    }
    this.pending = undefined
    this.previous = p
    return { x: this.x(p.x, time), y: this.y(p.y, time) }
  }
}
