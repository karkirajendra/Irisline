import { distance, mid, clamp, type Face, type Point } from './types.ts'
import { pose, relativeTurn } from './pose.ts'
export const contours = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398],
]
function eye(p: Point[], ids: number[], iris: number) {
  const [a, b] = [p[ids[0]], p[ids[8]]],
    landmark = p[iris],
    w = distance(a, b)
  const u = (b.x - a.x) / w,
    v = (b.y - a.y) / w
  const vertical = (q: Point, r: Point) => ((q.y - r.y) * u - (q.x - r.x) * v) / w
  const lids = [3, 4, 5].map((k) => [p[ids[k]], p[ids[16 - k]]])
  const ear = lids.reduce((s, [lo, hi]) => s + vertical(lo, hi) / 3, 0)
  const [r, t, l, d] = p.slice(iris + 1, iris + 5)
  const rx = distance(l, r) / 2,
    ry = distance(t, d) / 2
  const radius = (rx + ry) / 2
  const axis = Math.atan2(r.y - l.y, r.x - l.x)
  const ringError = Math.max(distance(mid(r, l), landmark), distance(mid(t, d), landmark)) / radius
  // The center landmark and the rim are regressed separately. Averaging the
  // center with both rim midpoints reduces per-frame jitter without lag. A
  // distorted ring keeps the raw landmark so a bad rim cannot move the origin.
  const rim = mid(mid(r, l), mid(t, d))
  const i = ringError <= 0.25 ? mid(landmark, rim) : landmark
  const y = lids.reduce((s, [lo, hi]) => s + vertical(i, mid(lo, hi)) / 3, 0)
  return {
    i,
    w,
    ear,
    y,
    radius,
    rx,
    ry,
    axis,
    ringError,
    x: ((i.x - a.x) * u + (i.y - a.y) * v) / w - 0.5,
  }
}
export function measure(face: Face, W: number, H: number) {
  const { shapes: s, m } = face
  const p = face.p.map((q) => ({ x: q.x * W, y: q.y * H }))
  const eyes = contours.map((ids, j) => eye(p, ids, 468 + 5 * j))
  const [a, b] = eyes
  const head = pose(m)
  const g = (k: string) => s['eye' + k] || 0
  const scale = face.sampleScale ?? 1
  const yaw = Math.abs(head.yaw)
  const signals = ['Right', 'Left'].map((side, j) => ({
    blink: g('Blink' + side),
    bx: (j ? 1 : -1) * (g('LookOut' + side) - g('LookIn' + side)),
    by: g('LookDown' + side) - g('LookUp' + side),
  }))
  // A side glance can bring an iris close to a corner. Allow the extra
  // displacement only if the other eye also looks in the same direction.
  const lateral = a.x * b.x > 0 && Math.min(Math.abs(a.x), Math.abs(b.x)) > 0.12
  const valid = eyes.map(
    ({ i, x, y, radius, w, rx, ry, ringError }) =>
      Number.isFinite(x + y + radius + ringError) &&
      ringError <= 0.45 &&
      Math.min(rx, ry) >= 0.45 * Math.max(rx, ry) &&
      Math.abs(x) <= (lateral ? 0.43 : 0.36) &&
      Math.abs(y) <= 0.2 &&
      radius / w >= 0.075 &&
      radius / w <= 0.34 &&
      i.x >= radius &&
      i.x <= W - radius &&
      i.y >= radius &&
      i.y <= H - radius
  )
  // In a three-quarter view foreshortening can obscure the far eye. Require
  // both the expected side of the turn and a measurable size difference.
  const near = head.yaw > 0 ? 0 : 1
  const far = 1 - near
  const ratio = eyes[far].w / eyes[near].w
  const weak = face.eyeStats?.[far]
  const farUnreliable =
    ratio < 0.52 ||
    !valid[far] ||
    eyes[far].w * scale < 14 ||
    eyes[far].ear < 0.105 ||
    signals[far].blink > 0.5 ||
    (weak && (weak.light < 27 || weak.contrast < 7.56))
  const single = yaw >= 0.45 && ratio < 0.8 && farUnreliable ? near : undefined
  const visible = single === undefined ? eyes : [eyes[single]]
  const stats = single === undefined ? face : (face.eyeStats?.[single] ?? face)
  const { light, contrast } = stats
  const blink =
    single === undefined ? Math.max(signals[0].blink, signals[1].blink) : signals[single].blink
  const bx = single === undefined ? (signals[0].bx + signals[1].bx) / 2 : signals[single].bx
  const by = single === undefined ? (signals[0].by + signals[1].by) / 2 : signals[single].by
  const width = Math.min(...visible.map((e) => e.w)) * scale
  const open = Math.min(...visible.map((e) => e.ear))
  const quality = Math.min(
    clamp((width - 9) / 12),
    clamp((open - 0.065) / 0.095),
    1 - blink,
    clamp((contrast - 3) / 12),
    clamp((light - 14) / 32),
    single === undefined ? clamp(1.5 - 4 * Math.abs(a.x - b.x)) : 0.65,
    clamp(2 - 1.5 * yaw),
    clamp(2 - 2 * Math.abs(head.pitch))
  )
  let problem = ''
  if (light < 27) problem = 'Low light · brighten your face'
  else if (!Number.isFinite(quality + head.roll) || width < 14) problem = 'Face detected · move closer'
  else if (blink > 0.5 || open < 0.105) problem = 'Blink or closed eye'
  else if (
    quality < 0.38 ||
    (single !== undefined
      ? !valid[single]
      : !valid.every(Boolean) ||
        Math.abs(a.y - b.y) > 0.11 ||
        Math.min(a.w, b.w) / Math.max(a.w, b.w) < 0.52)
  )
    problem = 'Low confidence · show both eyes'
  const center = single === undefined ? mid(a.i, b.i) : eyes[single].i
  return {
    eyes,
    single,
    visible,
    width,
    sampleScale: scale,
    cropSide: face.cropSide,
    p,
    head,
    blink,
    // Per-eye closure scores, ordered like eyes: subject's right, then left.
    blinks: signals.map((s) => s.blink),
    quality,
    problem,
    light,
    contrast,
    bx,
    by,
    x: single === undefined ? (a.x + b.x) / 2 : eyes[single].x,
    y: single === undefined ? (a.y + b.y) / 2 : eyes[single].y,
    center,
    relativeTurn: relativeTurn(m, center, W, H),
    size: (a.w + b.w) / 2 / W,
    nx: p[1].x / W,
    ny: p[1].y / H,
  }
}
export type Measurement = ReturnType<typeof measure>
