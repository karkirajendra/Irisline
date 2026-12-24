export type Point = { x: number; y: number }
export type Vector = Point & { z: number }
export type Box = Point & { w: number; h: number; name: string; score: number }
export type Joint = Point & { visibility: number }
export type Face = {
  p: Point[]
  m: number[]
  shapes: Record<string, number>
  vector?: number[]
  eyeStats?: { light: number; contrast: number }[]
  sampleScale?: number
  cropSide?: number
  light: number
  contrast: number
}
export type Result = { faces: Face[]; regions?: Box[]; poses?: Joint[][]; ms: number }
export type Mode = 'user' | 'environment' | 'video'
export type Options = {
  view: 'Lines' | 'Eyes' | 'Motion' | 'Mesh' | 'Angles' | 'Debug'
  color: string
  pointer: 'Arrows' | 'Rings' | 'Lines'
  response: 'Balanced' | 'Steady' | 'Quick'
  tipSize: number
  thickness: number
  glow: boolean
  performance: 'Auto' | 'Lite' | 'Quality' | 'Distance'
  multi: boolean
  scene: boolean
  format: 'Original' | 'Crop' | 'Fit'
  mirror: 'Auto' | 'On' | 'Off'
  profile: string
  remote: boolean
  gpu: boolean
}
export const defaults: Options = {
  view: 'Lines',
  color: '#ff151f',
  pointer: 'Arrows',
  response: 'Balanced',
  tipSize: 1,
  thickness: 1.6,
  glow: false,
  performance: 'Auto',
  multi: false,
  scene: false,
  format: 'Original',
  mirror: 'Auto',
  profile: 'Default',
  remote: false,
  gpu: false,
}
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
