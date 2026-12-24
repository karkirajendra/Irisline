// Eye landmark indices (MediaPipe face mesh, 478 points with iris)
// [outer corner, inner corner, upper lid, lower lid, iris centre, iris edge]
const EYE_IDS = [[33, 133, 159, 145, 468, 469], [362, 263, 386, 374, 473, 474]]
export const CONTOURS = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]
]
export const IRIS = [468, 473]

// p: landmarks in pixels; shapes: blendshape categories; m: 4x4 column-major face matrix
export function measure(p, shapes, m, W, H) {
  const eyes = EYE_IDS.map(ids => {
    const [a, b, t, d, i, r] = ids.map(k => p[k]), u = b.x - a.x, v = b.y - a.y, w = u * u + v * v
    return {
      x: ((i.x - a.x) * u + (i.y - a.y) * v) / w - .5,
      y: ((i.y - (t.y + d.y) / 2) * u - (i.x - (t.x + d.x) / 2) * v) / w,
      open: ((d.y - t.y) * u - (d.x - t.x) * v) / w,
      width: Math.sqrt(w), i, r: Math.hypot(r.x - i.x, r.y - i.y)
    }
  })
  if (eyes.some(e => e.width < 12 || !Number.isFinite(e.x + e.y))) return
  const s = {}
  for (const c of shapes || []) s[c.categoryName] = c.score
  const g = k => s[k] || 0
  // Positive bx = looking toward the subject's right; positive by = looking down
  const bx = (g('eyeLookInLeft') + g('eyeLookOutRight') - g('eyeLookOutLeft') - g('eyeLookInRight')) / 2
  const by = (g('eyeLookDownLeft') + g('eyeLookDownRight') - g('eyeLookUpLeft') - g('eyeLookUpRight')) / 2
  const blink = Math.max(g('eyeBlinkLeft'), g('eyeBlinkRight'), eyes.some(e => e.open < .045) ? 1 : 0)
  let yaw = 0, pitch = 0
  if (m) { yaw = Math.atan2(m[8], m[10]); pitch = Math.asin(Math.max(-1, Math.min(1, -m[9]))) }
  return {
    x: (eyes[0].x + eyes[1].x) / 2, y: (eyes[0].y + eyes[1].y) / 2, bx, by, yaw, pitch, blink,
    nx: p[1].x / W, ny: p[1].y / H, size: (eyes[0].width + eyes[1].width) / 2 / W,
    eyes: eyes.map(e => ({ x: e.i.x, y: e.i.y, r: e.r }))
  }
}

export const features = q => [q.x, q.y, q.bx, q.by, q.yaw, q.pitch, q.nx, q.ny, q.x * q.x, q.y * q.y, q.bx * q.by]

// Solve M·x = b (in place) by Gaussian elimination with partial pivoting
function solve(M, b) {
  const n = b.length
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return;
    [M[c], M[p]] = [M[p], M[c]];[b[c], b[p]] = [b[p], b[c]]
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      for (let k = c; k < n; k++) M[r][k] -= f * M[c][k]
      b[r] -= f * b[c]
    }
  }
  const x = Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

// Ridge regression from calibration rows {f, x, y} to screen fractions
export function train(rows, lambda = .02) {
  if (rows.length < 20) return
  const k = rows[0].f.length, n = rows.length
  const mean = Array(k).fill(0), sd = Array(k).fill(0)
  for (const r of rows) r.f.forEach((v, j) => mean[j] += v / n)
  for (const r of rows) r.f.forEach((v, j) => sd[j] += (v - mean[j]) ** 2 / n)
  for (let j = 0; j < k; j++) sd[j] = Math.sqrt(sd[j]) || 1
  const z = f => [1, ...f.map((v, j) => (v - mean[j]) / sd[j])]
  const K = k + 1, A = Array.from({ length: K }, () => Array(K).fill(0)), bx = Array(K).fill(0), by = Array(K).fill(0)
  for (const r of rows) {
    const v = z(r.f)
    for (let i = 0; i < K; i++) {
      bx[i] += v[i] * r.x; by[i] += v[i] * r.y
      for (let j = 0; j < K; j++) A[i][j] += v[i] * v[j]
    }
  }
  for (let i = 1; i < K; i++) A[i][i] += lambda * n
  const wx = solve(A.map(r => [...r]), bx), wy = solve(A.map(r => [...r]), by)
  if (!wx || !wy || wx.some(v => !Number.isFinite(v)) || wy.some(v => !Number.isFinite(v))) return
  const predict = f => { const v = z(f); let x = 0, y = 0; for (let i = 0; i < K; i++) { x += v[i] * wx[i]; y += v[i] * wy[i] } return [x, y] }
  // Fit quality: distance between each target and the median prediction for it
  const groups = new Map()
  for (const r of rows) { const key = r.x + ',' + r.y; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(predict(r.f)) }
  let err = 0
  for (const [key, ps] of groups) {
    const [tx, ty] = key.split(',').map(Number), med = i => ps.map(p => p[i]).sort((a, b) => a - b)[ps.length >> 1]
    err += Math.hypot(med(0) - tx, med(1) - ty) / groups.size
  }
  // A very large error means the eyes barely moved between targets
  if (err > .3) return
  return { predict, err }
}

// One Euro filter: steady when still, responsive on fast eye jumps
export function oneEuro(minCutoff = .8, beta = .9, dCutoff = 1) {
  let x = null, dx = 0, t0 = 0
  const a = (fc, dt) => 1 / (1 + 1 / (2 * Math.PI * fc * dt))
  return (v, t) => {
    if (x === null) { x = v; t0 = t; return v }
    const dt = Math.max((t - t0) / 1000, 1e-3); t0 = t
    dx += a(dCutoff, dt) * ((v - x) / dt - dx)
    x += a(minCutoff + beta * Math.abs(dx), dt) * (v - x)
    return x
  }
}
