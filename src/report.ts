import { angles, limits, type EyeEvent, type Phase } from './events.ts'
import type { Track } from './gaze.ts'
import { degrees } from './pose.ts'
import type { Point } from './types.ts'

export const sampleLimit = 100_000
export type Reading = {
  time: number
  gaze?: Point
  head?: Point
  screen?: Point
  quality?: number
  phase: Phase | 'No face' | 'Unavailable'
  events: EyeEvent['kind'][]
  boundary: boolean
}

// Keep just the numeric measurements and classifications, never the source
// image, face mesh, device ID, pairing code or calibration profile.
export class Report {
  rows: Reading[] = []
  viewport?: { width: number; height: number }
  private origin?: number

  add(time: number, t?: Track, screen?: Point, boundary = false) {
    if (this.rows.length >= sampleLimit) throw Error('Report sample limit reached')
    this.origin ??= this.viewport ? time : 0
    const gaze = t?.ray && t.vector ? angles(t.vector) : undefined
    const phase = t?.events.phase
    const head = t?.q.head
    this.rows.push({
      time: time - this.origin,
      gaze,
      screen: gaze && screen,
      head:
        head && Number.isFinite(head.yaw + head.pitch)
          ? { x: head.yaw * degrees, y: head.pitch * degrees }
          : undefined,
      quality: t?.q.quality,
      phase: !phase
        ? 'No face'
        : gaze || phase === 'Blink' || phase === 'Eyes closed'
          ? phase
          : 'Unavailable',
      events: t?.events.detected ?? [],
      boundary: boundary || !!t?.changed,
    })
  }
}

export function marker(row: Reading, previous?: Reading) {
  if (row.events.length) return row.events.join(' + ')
  if (row.boundary) return 'Face selection changed'
  if (!row.gaze && previous?.gaze) return 'Tracking gap'
  if (row.gaze && previous && !previous.gaze) return 'Tracking resumed'
  return ''
}

export function summarize(rows: Reading[]) {
  let tracked = 0,
    blinks = 0,
    saccades = 0,
    longest = 0
  const events: number[] = []
  let previous: Reading | undefined
  let since = 0
  for (const [i, row] of rows.entries()) {
    if (row.gaze) tracked++
    if (row.events.includes('Blink')) blinks++
    if (row.events.includes('Saccade')) saccades++
    if (marker(row, previous)) events.push(i)
    if (row.gaze) {
      if (row.boundary || !previous?.gaze || row.time - previous.time > limits.gap) since = row.time
      longest = Math.max(longest, row.time - since)
    }
    previous = row
  }
  return { tracked, blinks, saccades, longest, events }
}

export function density({ rows, viewport }: Report) {
  if (!viewport) return
  const k = 32 / Math.max(viewport.width, viewport.height)
  const width = Math.max(1, Math.round(viewport.width * k))
  const height = Math.max(1, Math.round(viewport.height * k))
  const cells = new Uint32Array(width * height)
  let peak = 0,
    count = 0
  for (const { screen } of rows) {
    if (!screen || !(screen.x >= 0 && screen.x <= 1 && screen.y >= 0 && screen.y <= 1)) continue
    const x = Math.min(width - 1, Math.floor(screen.x * width))
    const y = Math.min(height - 1, Math.floor(screen.y * height))
    peak = Math.max(peak, ++cells[y * width + x])
    count++
  }
  return { width, height, cells, peak, count }
}

// Source time is in milliseconds. The slider and plot share the same axis,
// including intervals with dropped frames and variable frame rates.
export function nearest(rows: Reading[], time: number) {
  let lo = 0,
    hi = rows.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid].time < time) lo = mid + 1
    else hi = mid
  }
  return lo && time - rows[lo - 1].time < rows[lo].time - time ? lo - 1 : lo
}

export function reportCsv(rows: Reading[]) {
  const number = (v?: number) => (v !== undefined && Number.isFinite(v) ? +v.toFixed(5) : '')
  const header =
    'time_ms,tracked,gaze_x_deg,gaze_y_deg,head_yaw_deg,head_pitch_deg,quality,phase,events,screen_x,screen_y,subject_change'
  const lines = rows.map((r) =>
    [
      number(r.time),
      +!!r.gaze,
      number(r.gaze?.x),
      number(r.gaze?.y),
      number(r.head?.x),
      number(r.head?.y),
      number(r.quality),
      r.phase,
      r.events.join('|'),
      number(r.screen?.x),
      number(r.screen?.y),
      +r.boundary,
    ].join(',')
  )
  return [header, ...lines].join('\r\n') + '\r\n'
}
