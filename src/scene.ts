import type { Box, Point, Joint, Result } from './types.ts'
import type { Track } from './gaze.ts'
function bounds(p: Point[], name: string, margin: number, score = 1): Box {
  const xs = p.map((a) => a.x),
    ys = p.map((a) => a.y)
  const x = Math.min(...xs) - margin,
    y = Math.min(...ys) - margin
  return { x, y, w: Math.max(...xs) - x + margin, h: Math.max(...ys) - y + margin, name, score }
}
export function regions(data: Result) {
  const boxes = [...(data.regions || [])]
  for (const p of data.poses || []) {
    for (const [label, ids, margin] of [
      ['Upper body', [11, 12, 23, 24], 0.015],
      ['Hand', [15, 17, 19, 21], 0.02],
      ['Hand', [16, 18, 20, 22], 0.02],
    ] as const) {
      const points = ids.map((i) => p[i]).filter((a) => a?.visibility > 0.55)
      if (points.length >= 3)
        boxes.push(bounds(points, label, margin, Math.min(...points.map((q) => q.visibility))))
    }
  }
  return boxes
}
// Slab intersection on the forward half-line. Reject boxes covering its origin.
export function hit(o: Point, d: Point, b: Box) {
  let near = -Infinity,
    far = Infinity
  for (const [start, v, min, size] of [
    [o.x, d.x, b.x, b.w],
    [o.y, d.y, b.y, b.h],
  ]) {
    if (Math.abs(v) < 1e-8) {
      if (start < min || start > min + size) return Infinity
      continue
    }
    const a = (min - start) / v,
      c = (min + size - start) / v
    near = Math.max(near, Math.min(a, c))
    far = Math.min(far, Math.max(a, c))
  }
  return near > 0 && near <= far ? near : Infinity
}
export function infer(track: Track, boxes: Box[], w: number, h: number) {
  const { q, ray, others } = track
  const o = { x: q.center.x / w, y: q.center.y / h }
  const all = [
    ...others.map((v) =>
      bounds(
        v.p.map((p) => ({ x: p.x / w, y: p.y / h })),
        'Face',
        0
      )
    ),
    ...boxes,
  ]
  if (!ray || Math.hypot(ray.x, ray.y) < 0.09) return { all, label: 'Unknown' }
  const d = { x: ray.x / w, y: ray.y / h }
  const candidates = all
    .filter((b) => b.x + b.w > 0 && b.y + b.h > 0 && b.x < 1 && b.y < 1)
    .map((b) => ({ b, t: hit(o, d, b) }))
    .filter(
      ({ t }) =>
        Number.isFinite(t) &&
        o.x + t * d.x >= 0 &&
        o.x + t * d.x <= 1 &&
        o.y + t * d.y >= 0 &&
        o.y + t * d.y <= 1
    )
    .sort((a, b) => a.t - b.t)
  const first = candidates[0]
  if (!first) return { all, label: 'Outside frame or unknown' }
  // Prefer a specific part inside a person box only if the ray also crosses that part.
  const specific =
    first.b.name === 'person' &&
    candidates.find(
      ({ b }) =>
        ['Face', 'Hand', 'Upper body'].includes(b.name) &&
        b.x + b.w / 2 > first.b.x &&
        b.x + b.w / 2 < first.b.x + first.b.w &&
        b.y + b.h / 2 > first.b.y &&
        b.y + b.h / 2 < first.b.y + first.b.h
    )
  return { all, label: (specific || first).b.name }
}
