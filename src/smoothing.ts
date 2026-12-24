import { clamp, distance, type Point, type Options } from './types.ts'

const presets = {
  Steady: { minimum: 0.55, beta: 1.8, step: 0.2 },
  Balanced: { minimum: 0.95, beta: 2.9, step: 0.15 },
  Quick: { minimum: 2.6, beta: 4.6, step: 0.1 },
}

// Two-dimensional One Euro filter. A single gain keeps diagonal changes straight.
// Sample times are in milliseconds. Invalid samples must never reuse an old tip.
export class Stabilizer {
  previous?: Point
  pending?: Point
  private filtered?: Point
  private velocity = { x: 0, y: 0 }
  private time = 0

  update(
    p: Point,
    time: number,
    threshold = 0.46,
    moving = false,
    response: Options['response'] = 'Balanced',
    quality = 1
  ) {
    if (!Number.isFinite(p.x + p.y + time + quality)) {
      this.previous = this.filtered = this.pending = undefined
      return
    }
    const { minimum, beta, step } = presets[response]
    const dt = (time - this.time) / 1000
    const last = this.previous
    if (last && dt === 0 && distance(last, p) < 1e-8) return this.filtered
    const change = last ? distance(last, p) : Infinity
    const fresh = !last || !this.filtered || dt <= 0 || dt > 0.35
    if (!fresh && !moving && change > threshold && (!this.pending || distance(p, this.pending) > 0.15)) {
      this.pending = p
      return
    }
    this.pending = undefined
    this.previous = p
    this.time = time
    if (fresh || !last || !this.filtered || change > threshold || (moving && change >= step)) {
      this.velocity = { x: 0, y: 0 }
      return (this.filtered = { ...p })
    }
    const alpha = (hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt))
    const derivative = alpha(1.5)
    this.velocity.x += derivative * ((p.x - last.x) / dt - this.velocity.x)
    this.velocity.y += derivative * ((p.y - last.y) / dt - this.velocity.y)
    const speed = Math.hypot(this.velocity.x, this.velocity.y)
    const residual = distance(p, this.filtered)
    // Damp tiny changes during a hold, especially with weak eye detail.
    // Open the filter on sustained movement or a corroborated eye/head step.
    const confidence = clamp(quality, 0.4, 1)
    const gain = clamp(residual / (0.035 + 0.035 * (1 - confidence)))
    const cutoff = minimum * (0.55 + 0.45 * confidence) + beta * speed * gain
    const a = moving ? Math.max(alpha(cutoff), alpha(9)) : alpha(cutoff * (0.65 + 0.35 * gain))
    return (this.filtered = {
      x: this.filtered.x + (p.x - this.filtered.x) * a,
      y: this.filtered.y + (p.y - this.filtered.y) * a,
    })
  }
}
