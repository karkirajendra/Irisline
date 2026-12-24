import { clamp, distance, mid, type Face, type Point, type Result } from './types.ts'
import { restoreRotation } from './pose.ts'

export type Tile = { x: number; y: number; side: number }
export function windowAt(point: Point, w: number, h: number, side: number): Tile {
  side = Math.min(w, h, Math.round(side))
  return {
    x: clamp(Math.round(point.x * w - side / 2), 0, w - side),
    y: clamp(Math.round(point.y * h - side / 2), 0, h - side),
    side,
  }
}

// Search the center first, then cover the edges with overlapping native-pixel windows.
export function searchGrid(w: number, h: number) {
  const side = Math.min(w, h, 560)
  const nx = Math.ceil((w - side) / (0.66 * side)),
    ny = Math.ceil((h - side) / (0.66 * side))
  const center = { x: 0.5, y: 0.5 }
  const tiles = [windowAt(center, w, h, side)]
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const x = Math.round((i * (w - side)) / Math.max(1, nx)),
        y = Math.round((j * (h - side)) / Math.max(1, ny))
      if (!tiles.some((t) => t.x === x && t.y === y)) tiles.push({ x, y, side })
    }
  const offset = (t: Tile) => Math.hypot(t.x + (side - w) / 2, t.y + (side - h) / 2)
  return tiles.sort((a, b) => offset(a) - offset(b))
}

export function restore(face: Face, tile: Tile, w: number, h: number) {
  const p = face.p.map(({ x, y }) => ({
    x: (tile.x + x * tile.side) / w,
    y: (tile.y + y * tile.side) / h,
  }))
  const center = mid(face.p[468], face.p[473])
  const local = { x: center.x * tile.side, y: center.y * tile.side }
  const full = { x: tile.x + local.x, y: tile.y + local.y }
  const m = restoreRotation(face.m, local, tile.side, full, w, h)
  return { ...face, p, m, cropSide: tile.side, sampleScale: 1 }
}

function faceWidth(face: Face, w: number, h: number) {
  const a = face.p[234],
    b = face.p[454]
  return Math.hypot((a.x - b.x) * w, (a.y - b.y) * h)
}
function follow(face: Face, w: number, h: number) {
  // The nose moves toward the edge during yaw. Keep the crop on the head
  // and use its height as a lower bound when the cheeks foreshorten.
  const center = mid(face.p[234], face.p[454])
  const a = face.p[10],
    b = face.p[152]
  const height = Math.hypot((a.x - b.x) * w, (a.y - b.y) * h)
  return windowAt(center, w, h, clamp(Math.max(faceWidth(face, w, h) * 3, height * 2.1), 320, 640))
}
type Detect = (image: HTMLCanvasElement, scene: boolean) => Promise<Result>

export class RangeSearch {
  private index = 0
  private lock?: Tile
  private tile = document.createElement('canvas')
  private grid: Tile[] = []
  private size = ''
  private hint?: Point

  aim(point: Point) {
    this.hint = point
    this.lock = undefined
  }
  async detect(
    frame: HTMLCanvasElement,
    small: HTMLCanvasElement,
    run: Detect,
    scene: boolean,
    multi: boolean,
    paused: boolean,
    anchor?: Point,
    stale = () => false,
    predicted?: Point,
    // Sweep native-resolution tiles for a face too small for the full frame.
    sweep = true
  ) {
    const { width: w, height: h } = frame
    if (this.size !== w + 'x' + h) {
      this.size = w + 'x' + h
      this.grid = searchGrid(w, h)
      this.index = 0
      this.lock = undefined
    }
    const hint = this.hint
    this.hint = undefined
    let ms = 0
    const scan = async (t: Tile) => {
      if (this.tile.width !== t.side || this.tile.height !== t.side)
        this.tile.width = this.tile.height = t.side
      const ctx = this.tile.getContext('2d', { alpha: false })!
      ctx.drawImage(frame, t.x, t.y, t.side, t.side, 0, 0, t.side, t.side)
      const part = await run(this.tile, false)
      ms += part.ms
      // Discard truncated crops. The next tile or full frame can recover them.
      return part.faces
        .filter(
          (f) =>
            f.p.length >= 478 &&
            [33, 133, 362, 263, 468, 473, 1].every((i) => {
              const p = f.p[i]
              return p.x > 0.02 && p.x < 0.98 && p.y > 0.02 && p.y < 0.98
            })
        )
        .map((f) => restore(f, t, w, h))
    }
    const best = (faces: Face[], target?: Point) =>
      [...faces].sort((a, b) =>
        target
          ? distance(a.p[1], target) - distance(b.p[1], target)
          : faceWidth(b, w, h) - faceWidth(a, w, h)
      )[0]
    let near: Face[] = []
    let first = hint ? windowAt(hint, w, h, 444) : this.lock
    if (!hint && first && predicted) {
      const next = windowAt(predicted, w, h, first.side)
      if (Math.hypot(next.x - first.x, next.y - first.y) > first.side * 0.07) first = next
    }
    if (first) near = await scan(first)
    if (first && !hint && !near.length && !stale()) {
      // A fast movement may leave the tracking crop between processed frames.
      const origin = this.lock ?? first
      const center = {
        x: (first.x + origin.x + first.side) / (2 * w),
        y: (first.y + origin.y + first.side) / (2 * h),
      }
      const wider = windowAt(center, w, h, Math.min(800, first.side * 1.6))
      if (wider.side > first.side) near = await scan(wider)
    }
    let full: Result = { faces: [], ms: 0 }
    if ((!near.length || scene || multi) && !stale()) {
      full = await run(small, scene)
      ms += full.ms
      for (const face of full.faces) face.sampleScale = small.width / w
    }
    const found = best(full.faces, anchor)
    if (!near.length && found && faceWidth(found, w, h) < Math.min(w, h) * 0.48 && !stale()) {
      near = await scan(follow(found, w, h))
    }
    if (sweep && !near.length && !found && this.grid.length > 1) {
      // Bound live work. A paused clip has no future camera frames to complete the sweep.
      const count = paused ? this.grid.length : 1
      for (let i = 0; i < count && !near.length && !stale(); i++) {
        near = await scan(this.grid[this.index++ % this.grid.length])
      }
    }
    const chosen = best(near, hint || anchor)
    if (chosen && faceWidth(chosen, w, h) < Math.min(w, h) * 0.48) {
      const box = follow(chosen, w, h)
      const old = this.lock
      // Keep the crop stationary for subpixel eye movement.
      if (
        !old ||
        Math.abs(old.side - box.side) > old.side * 0.18 ||
        Math.hypot(
          old.x + old.side / 2 - box.x - box.side / 2,
          old.y + old.side / 2 - box.y - box.side / 2
        ) >
          old.side * 0.1
      )
        this.lock = box
    } else if (found || chosen || !predicted) this.lock = undefined
    const faces = multi
      ? [
          ...near,
          ...full.faces.filter(
            (f) =>
              !near.some(
                (n) =>
                  Math.hypot((f.p[1].x - n.p[1].x) * w, (f.p[1].y - n.p[1].y) * h) <
                  faceWidth(n, w, h) * 0.42
              )
          ),
        ].slice(0, 3)
      : chosen
        ? [chosen]
        : full.faces
    return { ...full, ms, faces }
  }
}
