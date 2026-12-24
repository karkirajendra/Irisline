import type { Options, Point } from './types.ts'
import { edge } from './pose.ts'

// Very small projections magnify pixel noise into large endpoint swings.
// Require a clearer signal to start than to continue a direction.
export function hasDirection(ray: Point | undefined, quality: number, active: boolean) {
  return !!ray && Math.hypot(ray.x, ray.y) >= (active ? 0.017 : 0.028) + (1 - quality) * 0.018
}

type Bounds = { x: number; y: number; w: number; h: number }
export function pictureBounds(w: number, h: number, dx: number, dy: number): Bounds {
  const x = Math.max(0, dx),
    y = Math.max(0, dy)
  return { x, y, w: w - 2 * x, h: h - 2 * y }
}

export function inside(p: Point, b: Bounds) {
  return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
}
// Clip to the actual picture. In 9:16 Fit, the canvas also contains padding.
export function boundary(origin: Point, direction: Point, b: Bounds) {
  const p = edge({ x: origin.x - b.x, y: origin.y - b.y }, direction, b.w, b.h)
  return p && { x: p.x + b.x, y: p.y + b.y }
}

function ring(ctx: CanvasRenderingContext2D, p: Point, r: number, color: string) {
  ctx.beginPath()
  ctx.arc(p.x, p.y, r, 0, 2 * Math.PI)
  ctx.strokeStyle = '#081116c9'
  ctx.lineWidth = r * 0.5
  ctx.stroke()
  ctx.lineWidth = r * 0.27
  ctx.strokeStyle = color
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(p.x, p.y, r * 0.33, 0, 2 * Math.PI)
  ctx.lineWidth = Math.max(0.75, r * 0.13)
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.fillStyle = color
  ctx.fill()
}

export function pointers(
  ctx: CanvasRenderingContext2D,
  origins: Point[],
  ray: Point,
  screen: Point | undefined,
  b: Bounds,
  opt: Options,
  scale: number
) {
  if (!origins.length) return
  const size = scale * opt.tipSize
  const target = screen && inside(screen, b) ? screen : undefined
  const tips: { p: Point; ux: number; uy: number }[] = []
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = ctx.shadowColor = opt.color
  ctx.lineWidth = opt.thickness * scale
  ctx.shadowBlur = opt.glow ? 6 * scale : 0
  ctx.beginPath()
  for (const a of origins) {
    const end = screen ?? boundary(a, ray, b)
    if (!end) continue
    const length = Math.hypot(end.x - a.x, end.y - a.y)
    if (length < 1e-6) continue
    const ux = (end.x - a.x) / length,
      uy = (end.y - a.y) / length
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(end.x, end.y)
    if (screen || opt.pointer === 'Lines' || length < 18 * size) continue
    // Keep the tip on the measured ray even when the exit is near a corner.
    const inset = opt.pointer === 'Rings' ? 10 * size : 6 * size
    const inner = { x: b.x + inset, y: b.y + inset, w: b.w - 2 * inset, h: b.h - 2 * inset }
    const p = inside(a, inner) && boundary(a, ray, inner)
    if (
      p &&
      Math.hypot(p.x - a.x, p.y - a.y) > 16 * size &&
      tips.every((t) => Math.hypot(t.p.x - p.x, t.p.y - p.y) > 12 * size)
    )
      tips.push({ p, ux, uy })
  }
  ctx.stroke()
  if (opt.pointer === 'Lines') return
  ctx.shadowBlur = 0
  // Only a screen calibration provides a common point. Direction markers
  // stay at the picture boundary and never use a scene label as a target.
  if (target) ring(ctx, target, 11 * size, opt.color)
  for (const { p, ux, uy } of tips) {
    if (opt.pointer === 'Rings') {
      ring(ctx, p, 8 * size, opt.color)
      continue
    }
    const back = 19 * size,
      side = 8 * size
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(p.x - ux * back - uy * side, p.y - uy * back + ux * side)
    ctx.lineTo(p.x - ux * back * 0.72, p.y - uy * back * 0.72)
    ctx.lineTo(p.x - ux * back + uy * side, p.y - uy * back - ux * side)
    ctx.closePath()
    ctx.lineWidth = Math.max(1, 1.6 * size)
    ctx.strokeStyle = '#071119ab'
    ctx.stroke()
    ctx.fillStyle = opt.color
    ctx.fill()
  }
}
