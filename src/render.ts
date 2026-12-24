import type { Options, Point, Box } from './types.ts'
import type { Track } from './gaze.ts'
import mesh from './mesh.json'
import { edge } from './pose.ts'
import { contours } from './eyes.ts'
import { framing } from './framing.ts'

// Show the camera pixels used for the current estimate, before any rays are drawn.
// This canvas is separate from the recorded preview.
export function inspectEyes(
  canvas: HTMLCanvasElement,
  frame: HTMLCanvasElement,
  track: Track,
  mirror: boolean
) {
  const ctx = canvas.getContext('2d', { alpha: false })!
  const w = canvas.width / 2,
    h = canvas.height
  ctx.save()
  ctx.fillStyle = '#070c0e'
  ctx.fillRect(0, 0, canvas.width, h)
  if (mirror) {
    ctx.translate(canvas.width, 0)
    ctx.scale(-1, 1)
  }
  track.q.eyes.forEach((eye, j) => {
    if (track.q.single !== undefined && track.q.single !== j) return
    const ids = contours[j]
    const a = track.q.p[ids[0]],
      b = track.q.p[ids[8]]
    const k = w / (1.65 * eye.w)
    ctx.save()
    ctx.beginPath()
    ctx.rect(j * w + 1, 0, w - 2, h)
    ctx.clip()
    ctx.translate((j + 0.5) * w, h / 2)
    ctx.scale(k, k)
    ctx.translate(-(a.x + b.x) / 2, -(a.y + b.y) / 2)
    ctx.drawImage(frame, 0, 0)
    ctx.beginPath()
    ctx.ellipse(eye.i.x, eye.i.y, eye.rx, eye.ry, eye.axis, 0, 2 * Math.PI)
    ctx.strokeStyle = '#94ffe4'
    ctx.lineWidth = 2 / k
    ctx.stroke()
    ctx.restore()
  })
  ctx.restore()
}

export function draw(
  canvas: HTMLCanvasElement,
  frame: HTMLCanvasElement,
  track: Track | undefined,
  boxes: Box[],
  mirror: boolean,
  opt: Options,
  screen?: Point
) {
  const { w, h, k, dx, dy, map } = framing(frame.width, frame.height, opt.format, mirror)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
    canvas.style.width = `min(100vw, ${(100 * w) / h}dvh)`
  }
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.save()
  if (opt.format === 'Fit') {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
    ctx.beginPath()
    ctx.rect(dx, dy, frame.width * k, frame.height * k)
    ctx.clip()
  }
  if (mirror) {
    ctx.save()
    ctx.translate(w, 0)
    ctx.scale(-1, 1)
  }
  ctx.drawImage(frame, dx, dy, frame.width * k, frame.height * k)
  if (mirror) ctx.restore()
  if (!track) {
    ctx.restore()
    return
  }
  const { q, ray } = track
  const scale = Math.max(0.6, Math.max(w, h) / 1000)
  function segment(a: Point, b: Point) {
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
  }
  if (opt.view === 'Debug') {
    ctx.lineWidth = scale
    ctx.strokeStyle = ctx.fillStyle = '#ffce72'
    ctx.font = 15 * scale + 'px monospace'
    for (const b of boxes) {
      const pos = map({ x: (mirror ? b.x + b.w : b.x) * frame.width, y: b.y * frame.height })
      ctx.strokeRect(pos.x, pos.y, b.w * frame.width * k, b.h * frame.height * k)
      ctx.fillText(b.name, pos.x + 3, pos.y + 16 * scale)
    }
  }
  if (opt.view === 'Mesh' || opt.view === 'Debug') {
    ctx.beginPath()
    ctx.strokeStyle = '#bbfff452'
    ctx.lineWidth = 0.7 * scale
    for (const [a, b] of mesh) segment(map(q.p[a]), map(q.p[b]))
    ctx.stroke()
  }
  if (['Eyes', 'Debug', 'Mesh'].includes(opt.view)) {
    ctx.lineWidth = 1.2 * scale
    ctx.strokeStyle = '#94ffe4'
    for (const [j, ids] of contours.entries()) {
      if (q.single !== undefined && q.single !== j) continue
      ctx.beginPath()
      ids.forEach((i, j) => segment(map(q.p[i]), map(q.p[ids[(j + 1) % ids.length]])))
      ctx.stroke()
    }
    for (const eye of q.visible) {
      const a = map(eye.i)
      ctx.beginPath()
      ctx.ellipse(a.x, a.y, eye.rx * k, eye.ry * k, mirror ? -eye.axis : eye.axis, 0, 2 * Math.PI)
      ctx.stroke()
    }
  }
  if (!ray || (!screen && Math.hypot(ray.x, ray.y) < 0.016)) {
    ctx.restore()
    return
  }
  ctx.strokeStyle = ctx.shadowColor = opt.color
  ctx.lineWidth = opt.thickness * scale
  ctx.shadowBlur = opt.glow ? 6 * scale : 0
  ctx.beginPath()
  for (const eye of q.visible) {
    const a = map(eye.i)
    if (a.x < 0 || a.x > w || a.y < 0 || a.y > h) continue
    const end = screen
      ? { x: screen.x * w, y: screen.y * h }
      : edge(a, { x: mirror ? -ray.x : ray.x, y: ray.y }, w, h)
    if (end) segment(a, end)
  }
  ctx.stroke()
  ctx.restore()
}
