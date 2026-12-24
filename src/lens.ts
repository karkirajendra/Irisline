import { clamp, type Point } from './types.ts'

type Range = { min: number; max: number; step: number }
type Capabilities = { focusMode?: string[]; focusDistance?: Range; zoom?: Range }
type Settings = { focusMode?: string; focusDistance?: number; zoom?: number; pointsOfInterest?: Point[] }
export type LensInfo = {
  continuous: boolean
  focus: string
  focusRange?: Range
  focusDistance?: number
  zoomRange?: Range
  zoom: number
}
export function lensInfo(track: MediaStreamTrack): LensInfo {
  const caps: Capabilities = (track.getCapabilities?.() as Capabilities) || {}
  const s = track.getSettings() as Settings
  const usable = (r?: Range) =>
    r && Number.isFinite(r.min + r.max + r.step) && r.max > r.min && r.step > 0
      ? { min: r.min, max: r.max, step: r.step }
      : undefined
  return {
    continuous: !!caps.focusMode?.includes('continuous'),
    focus: s.focusMode || 'device default',
    focusRange: caps.focusMode?.includes('manual') ? usable(caps.focusDistance) : undefined,
    focusDistance: s.focusDistance,
    zoomRange: usable(caps.zoom),
    zoom: s.zoom ?? 1,
  }
}
export function quantize(r: Range, v: number) {
  return clamp(r.min + Math.round((v - r.min) / r.step) * r.step, r.min, r.max)
}
export class Lens {
  track: MediaStreamTrack
  private pending = Promise.resolve()
  private current: Settings = {}
  constructor(track: MediaStreamTrack) {
    this.track = track
  }
  apply(changes: Settings) {
    const work = this.pending.then(async () => {
      if (this.track.readyState !== 'live') throw Error('Camera stopped')
      const next = { ...this.current, ...changes }
      if (next.focusMode !== 'manual') delete next.focusDistance
      if (next.focusMode === 'manual') delete next.pointsOfInterest
      // Chromium rejects lens constraints mixed with video size or frame rate.
      // The stream was already configured in Camera.open.
      await this.track.applyConstraints({ advanced: [next as MediaTrackConstraintSet] })
      const actual = lensInfo(this.track)
      if (changes.focusMode && actual.focus !== changes.focusMode)
        throw Error('Camera did not accept focus mode')
      if (
        changes.zoom !== undefined &&
        Math.abs(actual.zoom - changes.zoom) > (actual.zoomRange?.step ?? 0.01) * 0.55
      )
        throw Error('Camera did not accept zoom')
      if (
        changes.focusDistance !== undefined &&
        Math.abs((actual.focusDistance ?? Infinity) - changes.focusDistance) >
          (actual.focusRange?.step ?? 0.01) * 0.55
      )
        throw Error('Camera did not accept focus distance')
      this.current = next
    })
    this.pending = work.catch(() => {})
    return work
  }
  async auto() {
    if (lensInfo(this.track).continuous) await this.apply({ focusMode: 'continuous' })
  }
  async point(p: Point) {
    const caps = this.track.getCapabilities?.() as Capabilities & { pointsOfInterest?: unknown }
    const supported = navigator.mediaDevices.getSupportedConstraints() as { pointsOfInterest?: boolean }
    if (
      !caps?.focusMode?.includes('continuous') ||
      (!supported.pointsOfInterest && !caps.pointsOfInterest)
    )
      return false
    await this.apply({ focusMode: 'continuous', pointsOfInterest: [p] })
    return true
  }
}

// Use the gravity vector in screen coordinates. A flat phone has no measurable horizon.
export function level(x: number, y: number, screenAngle: number) {
  if (!Number.isFinite(x + y + screenAngle) || Math.hypot(x, y) < 3) return
  const angle = (Math.atan2(x, y) * 180) / Math.PI + screenAngle
  return Math.round(((angle + 450) % 180) - 90)
}
