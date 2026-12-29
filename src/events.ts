import type { Measurement } from './eyes.ts'
import { direction } from './motion.ts'
import { degrees } from './pose.ts'
import type { Point, Vector } from './types.ts'

// Classifies eye and head movements from per-frame measurements.
// Every event comes from current measurements. Nothing here can draw a ray
// or keep an old one visible. Times are source milliseconds, so playback
// speed and export do not change the results.

// Webcam gaze carries degrees of noise per frame, so these thresholds sit well
// above laboratory I-VT and I-DT values. They describe movements, not fixation
// targets.
export const limits = {
  saccadeVelocity: 90, // deg/s between consecutive frames
  saccadeStep: 3, // deg, smallest single-frame jump treated as a saccade
  uncorroboratedStep: 6, // deg, a jump without eye or head support must be this large
  fixationRadius: 3, // deg, dispersion around the running centroid
  fixationMinimum: 120, // ms
  pursuitWindow: 250, // ms
  pursuitDistance: 3, // deg of net travel in the window
  pursuitStraightness: 0.75,
  pursuitMinimum: 8, // deg/s
  blinkMinimum: 30, // ms, one frame at 30 fps
  blinkMaximum: 500, // ms, longer is a closure
  winkMinimum: 120,
  winkMaximum: 1000,
  gestureWindow: 1500, // ms
  gestureSwing: 0.05, // rad, about 3 degrees of reversal
  gestureCooldown: 700,
  shown: 1500, // ms an event label stays visible
  gap: 250, // ms, larger gaps restart kinematics
  lost: 1000, // ms without a face before closure tracking restarts
}

export type Phase = 'Fixation' | 'Saccade' | 'Pursuit' | 'Blink' | 'Eyes closed' | 'Settling'
export type EyeEvent = {
  kind: 'Saccade' | 'Pursuit' | 'Blink' | 'Closure' | 'Right wink' | 'Left wink' | 'Nod' | 'Shake'
  time: number
  // Saccade or pursuit displacement in image degrees, x right and y down.
  vector?: Point
  amplitude?: number
  duration?: number
}
export type EyeEvents = {
  detected: EyeEvent['kind'][]
  phase: Phase
  fixation: number
  saccades: number
  blinks: number
  winks: number
  rate?: number
  last?: EyeEvent
}

type Sample = Point & { time: number }
type Closure = { since: number; kind: 'both' | 0 | 1 }
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// Gaze direction as horizontal and vertical angles in degrees.
export function angles(v: Vector) {
  return { x: Math.atan2(v.x, v.z) * degrees, y: Math.asin(Math.max(-1, Math.min(1, v.y))) * degrees }
}

// Count direction reversals larger than the hysteresis h.
export function reversals(values: number[], h: number) {
  if (!values.length) return { count: 0, range: 0 }
  let dir = 0,
    ext = values[0],
    count = 0
  for (const v of values) {
    if (dir === 0) {
      if (Math.abs(v - ext) >= h) {
        dir = Math.sign(v - ext)
        ext = v
      }
    } else if ((v - ext) * dir > 0) ext = v
    else if ((ext - v) * dir >= h) {
      count++
      dir = -dir
      ext = v
    }
  }
  return { count, range: Math.max(...values) - Math.min(...values) }
}

// A short label that follows the preview's mirror setting for directions.
// Winks name the subject's own eye, which mirroring does not change.
export function describe(e: EyeEvent, mirror: boolean) {
  const way = e.vector ? direction(e.vector, 0.5, mirror).label.toLowerCase() : ''
  const size = e.amplitude !== undefined ? Math.round(e.amplitude) + '°' : ''
  if (e.kind === 'Saccade' || e.kind === 'Pursuit')
    return (e.kind === 'Saccade' ? 'Saccade ' : 'Following ') + [size, way].filter(Boolean).join(' ')
  if (e.kind === 'Closure') return 'Eyes closed ' + ((e.duration ?? 0) / 1000).toFixed(1) + ' s'
  if (e.kind === 'Nod' || e.kind === 'Shake') return e.kind + (size ? ' ' + size : '')
  return e.kind
}

export class EventDetector {
  private gaze: Sample[] = []
  private head: Sample[] = []
  private fixationStart?: Sample
  private centroid?: Point
  private count = 0
  private saccade?: { start: Sample; event: EyeEvent }
  private closure?: Closure
  private blinkTimes: number[] = []
  private started?: number
  private seen = 0
  private cooldown = -Infinity
  private phase: Phase = 'Settling'
  private last?: EyeEvent
  private detected: EyeEvent['kind'][] = []
  private totals = { saccades: 0, blinks: 0, winks: 0 }

  reset() {
    this.detected = []
    this.clearMotion()
    this.closure = undefined
    this.blinkTimes = []
    this.started = undefined
    this.last = undefined
    this.cooldown = -Infinity
    this.totals = { saccades: 0, blinks: 0, winks: 0 }
  }
  private clearMotion() {
    this.gaze = []
    this.head = []
    this.fixationStart = this.centroid = this.saccade = undefined
    this.count = 0
    this.phase = 'Settling'
  }
  private emit(event: EyeEvent) {
    this.detected.push(event.kind)
    this.last = event
  }
  // Call when no face is measured on this frame.
  lost(time: number) {
    this.gaze = []
    this.fixationStart = this.centroid = this.saccade = undefined
    this.phase = 'Settling'
    if (time - this.seen > limits.lost) {
      this.head = []
      this.closure = undefined
    }
  }

  observe(time: number, q: Measurement, vector?: Vector, moving = false): EyeEvents {
    this.detected = []
    if (this.started === undefined || time < this.seen) {
      if (this.started !== undefined) this.reset()
      this.started = time
    } else if (time - this.seen > limits.lost) {
      this.clearMotion()
      this.closure = undefined
    }
    this.seen = time
    const closed = this.closures(time, q)
    this.gestures(time, q)
    if (closed) {
      // Eyelid motion moves the iris landmarks. Restart kinematics after reopening.
      this.gaze = []
      this.fixationStart = this.centroid = this.saccade = undefined
    } else if (vector) this.kinematics(time, angles(vector), moving)
    else {
      this.gaze = []
      this.fixationStart = this.centroid = this.saccade = undefined
      this.phase = 'Settling'
    }
    return this.read(time)
  }

  read(time: number): EyeEvents {
    while (this.blinkTimes.length && time - this.blinkTimes[0] > 60000) this.blinkTimes.shift()
    const elapsed = this.started === undefined ? 0 : time - this.started
    return {
      phase: this.phase,
      detected: this.detected,
      fixation: this.phase === 'Fixation' && this.fixationStart ? time - this.fixationStart.time : 0,
      ...this.totals,
      rate: elapsed >= 10000 ? (this.blinkTimes.length * 60000) / Math.min(60000, elapsed) : undefined,
      last:
        this.last && time - this.last.time <= limits.shown && time >= this.last.time
          ? this.last
          : undefined,
    }
  }

  private closures(time: number, q: Measurement) {
    const closed = (j: number) => q.blinks[j] > 0.5 || q.eyes[j].ear < 0.1
    const open = (j: number) => q.blinks[j] < 0.35 && q.eyes[j].ear > 0.13
    let state: Closure['kind'] | 'open' | undefined
    if (q.single !== undefined) {
      // One resolvable eye: a wink cannot be separated from a blink.
      state = closed(q.single) ? 'both' : open(q.single) ? 'open' : undefined
    } else if (closed(0) && closed(1)) state = 'both'
    else if (open(0) && open(1)) state = 'open'
    else if (closed(0) && open(1)) state = 0
    else if (closed(1) && open(0)) state = 1
    const c = this.closure
    if (state === 'open') {
      if (c) {
        const duration = time - c.since
        if (c.kind === 'both') {
          if (duration >= limits.blinkMinimum && duration <= limits.blinkMaximum) {
            this.totals.blinks++
            this.blinkTimes.push(time)
            this.emit({ kind: 'Blink', time, duration })
          } else if (duration > limits.blinkMaximum) this.emit({ kind: 'Closure', time, duration })
        } else if (duration >= limits.winkMinimum && duration <= limits.winkMaximum) {
          this.totals.winks++
          this.emit({ kind: c.kind === 0 ? 'Right wink' : 'Left wink', time, duration })
        }
      }
      this.closure = undefined
    } else if (state !== undefined) {
      // A blink that reopens one eye first stays a blink. A wink that closes
      // both eyes becomes a blink from its original start.
      if (!c) this.closure = { since: time, kind: state }
      else if (state === 'both') c.kind = 'both'
    }
    const now = this.closure
    if (now?.kind === 'both') {
      this.phase = time - now.since > limits.blinkMaximum ? 'Eyes closed' : 'Blink'
      return true
    }
    if (now) this.phase = 'Settling'
    return !!now
  }

  private kinematics(time: number, a: Point, moving: boolean) {
    const prev = this.gaze.at(-1)
    if (prev && (time <= prev.time || time - prev.time > limits.gap)) {
      if (time === prev.time) return
      this.gaze = []
      this.fixationStart = this.centroid = this.saccade = undefined
    }
    const sample = { ...a, time }
    const before = this.gaze.at(-1)
    this.gaze.push(sample)
    while (this.gaze.length > 2 && time - this.gaze[1].time >= limits.pursuitWindow) this.gaze.shift()
    if (!before) {
      this.startFixation(sample)
      this.phase = 'Settling'
      return
    }
    const step = gap(sample, before)
    const velocity = (step * 1000) / (time - before.time)
    const fast =
      velocity >= limits.saccadeVelocity &&
      step >= limits.saccadeStep &&
      (moving || step >= limits.uncorroboratedStep)
    // A saccade spanning several frames continues while it stays fast.
    const continuing =
      this.saccade &&
      velocity >= limits.saccadeVelocity / 2 &&
      (sample.x - before.x) * (before.x - this.saccade.start.x) +
        (sample.y - before.y) * (before.y - this.saccade.start.y) >
        0
    if (fast || continuing) {
      if (!this.saccade) {
        const event: EyeEvent = { kind: 'Saccade', time }
        this.saccade = { start: before, event }
        this.totals.saccades++
        this.emit(event)
      }
      const { start, event } = this.saccade
      event.vector = { x: sample.x - start.x, y: sample.y - start.y }
      event.amplitude = gap(sample, start)
      event.duration = time - start.time
      event.time = time
      this.last = event
      this.phase = 'Saccade'
      this.startFixation(sample)
      return
    }
    this.saccade = undefined
    const first = this.gaze[0]
    const span = time - first.time
    if (span >= limits.pursuitWindow * 0.8) {
      const net = gap(sample, first)
      let path = 0
      for (let i = 1; i < this.gaze.length; i++) path += gap(this.gaze[i], this.gaze[i - 1])
      const speed = (net * 1000) / span
      if (
        net >= limits.pursuitDistance &&
        net >= limits.pursuitStraightness * path &&
        speed >= limits.pursuitMinimum &&
        speed < limits.saccadeVelocity
      ) {
        if (this.phase !== 'Pursuit' || !this.last || this.last.kind !== 'Pursuit')
          this.emit({ kind: 'Pursuit', time })
        const event = this.last!
        event.vector = { x: sample.x - first.x, y: sample.y - first.y }
        event.amplitude = net
        event.time = time
        this.phase = 'Pursuit'
        this.startFixation(sample)
        return
      }
    }
    const c = this.centroid!
    if (gap(sample, c) <= limits.fixationRadius) {
      this.count++
      this.centroid = {
        x: c.x + (sample.x - c.x) / this.count,
        y: c.y + (sample.y - c.y) / this.count,
      }
    } else this.startFixation(sample)
    this.phase = time - this.fixationStart!.time >= limits.fixationMinimum ? 'Fixation' : 'Settling'
  }
  private startFixation(s: Sample) {
    this.fixationStart = s
    this.centroid = { x: s.x, y: s.y }
    this.count = 1
  }

  private gestures(time: number, q: Measurement) {
    const t = q.relativeTurn
    if (!Number.isFinite(t.x + t.y)) return
    const prev = this.head.at(-1)
    if (prev && (time <= prev.time || time - prev.time > limits.gap)) {
      if (time === prev.time) return
      this.head = []
    }
    this.head.push({ ...t, time })
    while (this.head.length && time - this.head[0].time > limits.gestureWindow) this.head.shift()
    if (time < this.cooldown || this.head.length < 4) return
    const yaw = reversals(
      this.head.map((s) => s.x),
      limits.gestureSwing
    )
    const pitch = reversals(
      this.head.map((s) => s.y),
      limits.gestureSwing
    )
    const kind =
      pitch.count >= 2 && pitch.range > 1.3 * yaw.range
        ? 'Nod'
        : yaw.count >= 2 && yaw.range > 1.3 * pitch.range
          ? 'Shake'
          : undefined
    if (!kind) return
    this.emit({ kind, time, amplitude: (kind === 'Nod' ? pitch.range : yaw.range) * degrees })
    this.head = []
    this.cooldown = time + limits.gestureCooldown
  }
}
