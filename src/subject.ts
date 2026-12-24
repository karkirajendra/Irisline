import { distance, type Face, type Point } from './types.ts'

export function faceAt(faces: Face[], tap: Point) {
  const hits = faces.filter(({ p }) => {
    if (p.length < 478) return false
    const xs = p.map((v) => v.x),
      ys = p.map((v) => v.y)
    return (
      tap.x >= Math.min(...xs) &&
      tap.x <= Math.max(...xs) &&
      tap.y >= Math.min(...ys) &&
      tap.y <= Math.max(...ys)
    )
  })
  return hits.sort((a, b) => distance(tap, a.p[1]) - distance(tap, b.p[1]))[0]?.p[1]
}

// Record selection changes against the source clock so an export can replay them.
export class Selection {
  cues: { time: number; point: Point }[] = []
  active = -1
  pick(time: number, point: Point) {
    this.cues = this.cues.filter((c) => c.time < time - 0.001)
    this.cues.push({ time, point })
    this.active = -1
  }
  at(time: number) {
    const index = this.cues.findLastIndex((c) => c.time <= time + 0.001)
    if (index === this.active) return
    this.active = index
    return { anchor: this.cues[index]?.point }
  }
}

export class Neutral {
  offset?: Point
  started?: number
  samples: Point[] = []
  start(now: number) {
    this.offset = undefined
    this.started = now
    this.samples = []
  }
  collect(ray: Point | undefined, now: number) {
    if (this.started === undefined) return
    if (now - this.started > 5500) {
      this.started = undefined
      return 'Could not center · look steadily into the lens and retry'
    }
    if (!ray) {
      this.samples = []
      return
    }
    if (now - this.started < 800) return
    if (this.samples.length && distance(ray, this.samples[0]) > 0.075) this.samples = []
    this.samples.push(ray)
    if (this.samples.length < 8) return
    const median = (axis: keyof Point) => this.samples.map((p) => p[axis]).sort((a, b) => a - b)[4]
    this.offset = { x: median('x'), y: median('y') }
    this.started = undefined
    return 'Neutral set · showing relative direction'
  }
  relative(ray: Point) {
    return this.offset ? { x: ray.x - this.offset.x, y: ray.y - this.offset.y } : ray
  }
}
