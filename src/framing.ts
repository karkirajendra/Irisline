import type { Options, Point } from './types.ts'

// The inverse is used by tap selection, including taps on mirrored or cropped video.
export function framing(width: number, height: number, format: Options['format'], mirror: boolean) {
  const unit = Math.max(1, Math.floor(Math.min(width / 18, height / 32)))
  const [w, h] =
    format === 'Fit'
      ? [720, 1280]
      : format === 'Crop'
        ? [18 * unit, 32 * unit]
        : [2 * Math.floor(width / 2), 2 * Math.floor(height / 2)]
  const k = format === 'Fit' ? Math.min(w / width, h / height) : Math.max(w / width, h / height)
  const dx = (w - width * k) / 2,
    dy = (h - height * k) / 2
  const map = (p: Point) => ({ x: mirror ? w - dx - p.x * k : dx + p.x * k, y: dy + p.y * k })
  function source(u: number, v: number) {
    const x = ((mirror ? 1 - u : u) * w - dx) / (k * width)
    const y = (v * h - dy) / (k * height)
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) return { x, y }
  }
  return { w, h, k, dx, dy, map, source }
}
