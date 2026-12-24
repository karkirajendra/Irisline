import type { Track } from './gaze.ts'
import type { Point } from './types.ts'
const targets = [
  [0.5, 0.5],
  [0.09, 0.09],
  [0.91, 0.09],
  [0.91, 0.91],
  [0.09, 0.91],
  [0.5, 0.09],
  [0.91, 0.5],
  [0.5, 0.91],
  [0.09, 0.5],
]
const checks = [
  [0.27, 0.39],
  [0.72, 0.24],
  [0.62, 0.76],
  [0.22, 0.69],
]
export type Row = { f: number[]; x: number; y: number }
export type Fit = { mean: number[]; scale: number[]; wx: number[]; wy: number[] }
export type Profile = { model: Fit; error: number; reference: number[]; count: number }
export function features(t: Track) {
  const { q, raw } = t
  if (!raw) throw Error('Missing direction')
  return [raw.x, raw.y, q.x, q.y, q.bx, q.by, q.head.yaw, q.head.pitch, q.nx, q.ny, q.size]
}
function median(a: number[]) {
  return [...a].sort((x, y) => x - y)[a.length >> 1]
}
function center(samples: number[][]) {
  return samples[0].map((_, i) => median(samples.map((s) => s[i])))
}
// A fast glance or a head shift during a dot must not redefine the target.
// Use the same acceptance rule on training and held-out dots.
export function stableTarget(samples: number[][]) {
  if (samples.length < 6) return
  const ref = center(samples)
  const good = samples.filter(
    (f) =>
      f.every(Number.isFinite) &&
      Math.hypot(f[0] - ref[0], f[1] - ref[1]) <= 0.085 &&
      Math.hypot(f[2] - ref[2], f[3] - ref[3]) <= 0.055 &&
      Math.hypot(f[6] - ref[6], f[7] - ref[7]) <= 0.09
  )
  if (good.length < 6 || good.length < 0.7 * samples.length) return
  return center(good)
}
function dot(a: number[], b: number[]) {
  return a.reduce((s, v, i) => s + v * b[i], 0)
}
function standard(f: number[], mean: number[], scale: number[]) {
  return [1, ...f.map((x, i) => (x - mean[i]) / scale[i])]
}
export function predict(m: Fit, f: number[]) {
  const v = standard(f, m.mean, m.scale)
  return { x: dot(m.wx, v), y: dot(m.wy, v) }
}
// Project measured directions onto the two target axes. Reject flat and collinear responses.
export function checkMotion(rows: Row[]) {
  const response = (axis: 'x' | 'y') => {
    const targets = rows.map((r) => r[axis] - 0.5)
    const denom = dot(targets, targets)
    return [0, 1].map(
      (j) =>
        dot(
          targets,
          rows.map((r) => r.f[j])
        ) / denom
    )
  }
  const [a, b] = response('x'),
    [c, d] = response('y')
  const sx = Math.hypot(a, b),
    sy = Math.hypot(c, d)
  if (!Number.isFinite(sx + sy) || Math.min(sx, sy) < 0.018 || Math.abs(a * d - b * c) < 0.2 * sx * sy)
    throw Error('Too little independent eye movement · follow the dots again')
}
// Ridge regression. Scale floors keep tiny head tremors from dominating eye motion.
export function fit(rows: Row[]): Fit {
  const mean = rows[0].f.map((_, i) => rows.reduce((s, r) => s + r.f[i] / rows.length, 0))
  const floors = [0.045, 0.045, 0.019, 0.013, 0.07, 0.07, 0.16, 0.16, 0.12, 0.12, 0.04]
  const scale = mean.map((m, i) =>
    Math.max(floors[i], Math.sqrt(rows.reduce((s, r) => s + (r.f[i] - m) ** 2 / rows.length, 0)))
  )
  const x = rows.map((r) => standard(r.f, mean, scale))
  const columns = x[0].map((_, i) => x.map((v) => v[i]))
  const a = columns.map((col, i) => [
    ...columns.map((c, j) => dot(c, col) + (i === j && i > 0 ? 0.09 * rows.length : 0)),
    dot(
      col,
      rows.map((r) => r.x)
    ),
    dot(
      col,
      rows.map((r) => r.y)
    ),
  ])
  // X'X + regularization is positive definite.
  for (let i = 0; i < a.length; i++) {
    const pivot = a[i][i]
    a[i] = a[i].map((n) => n / pivot)
    for (let j = 0; j < a.length; j++) {
      if (i === j) continue
      const factor = a[j][i]
      a[j] = a[j].map((v, k) => v - factor * a[i][k])
    }
  }
  return { mean, scale, wx: a.map((r) => r.at(-2)!), wy: a.map((r) => r.at(-1)!) }
}
export function validate(model: Fit, rows: Row[], w: number, h: number) {
  return rows.reduce((s, r) => {
    const p = predict(model, r.f)
    return s + Math.hypot((p.x - r.x) * w, (p.y - r.y) * h) / rows.length
  }, 0)
}
export function moved(ref: number[], f: number[]) {
  return (
    Math.abs(f[8] - ref[8]) > 0.11 ||
    Math.abs(f[9] - ref[9]) > 0.11 ||
    Math.abs(f[10] / ref[10] - 1) > 0.25 ||
    Math.abs(f[6] - ref[6]) > 0.33 ||
    Math.abs(f[7] - ref[7]) > 0.3
  )
}
export class Calibration {
  count: number
  w: number
  h: number
  points: number[][]
  rows: Row[] = []
  samples: number[][] = []
  retry = false
  since = 0
  started = 0
  constructor(count: 5 | 9, w: number, h: number) {
    this.count = count
    this.w = w
    this.h = h
    this.points = targets.slice(0, count).concat(checks)
  }
  get dot() {
    const [x, y] = this.points[this.rows.length]
    return { x, y }
  }
  get hint() {
    return (
      (this.retry
        ? 'Hold your gaze steady'
        : this.rows.length < this.count
          ? 'Look at the dot'
          : 'Validation') +
      ' · ' +
      (this.rows.length + 1) +
      ' / ' +
      this.points.length
    )
  }
  collect(t: Track | undefined, now: number): Profile | undefined {
    if (!this.started) this.started = now
    if (now - this.started > 18000) throw Error('Calibration timed out · try brighter light')
    if (!t?.ray || t.q.single !== undefined || t.others.length) {
      this.samples = []
      this.since = now
      return
    }
    if (!this.since) this.since = now
    if (now - this.since < 700) return
    this.samples.push(features(t))
    if (now - this.since < 1450 || this.samples.length < 6) return
    const f = stableTarget(this.samples)
    if (!f) {
      this.retry = true
      this.samples = []
      this.since = now
      return
    }
    this.retry = false
    if (this.rows.length && moved(this.rows[0].f, f)) throw Error('Head moved · retry calibration')
    this.rows.push({ ...this.dot, f })
    this.since = this.started = now
    this.samples = []
    if (this.rows.length === this.count) checkMotion(this.rows)
    if (this.rows.length < this.points.length) return
    const train = this.rows.slice(0, this.count)
    const model = fit(train)
    const error = validate(model, this.rows.slice(this.count), this.w, this.h)
    if (!Number.isFinite(error) || error > 0.18 * Math.hypot(this.w, this.h))
      throw Error('Calibration too uncertain · ' + Math.round(error) + ' px validation error')
    return { model, error, reference: center(train.map((r) => r.f)), count: this.count }
  }
}
export function loadProfile(key: string): Profile | undefined {
  try {
    const p = JSON.parse(localStorage.getItem(key) || 'null')
    if (
      p &&
      p.reference?.length === 11 &&
      p.model?.wx?.length === 12 &&
      p.model?.wy?.length === 12 &&
      Number.isFinite(p.error) &&
      Number.isFinite(predict(p.model, p.reference).x + predict(p.model, p.reference).y)
    )
      return p
  } catch {}
}
