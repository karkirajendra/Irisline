import type { Options } from './types.ts'
export class Monitor {
  times: number[] = []
  latency = 0
  limit = 960
  count = 0
  sample(ms: number) {
    const now = performance.now()
    this.times = this.times.filter((t) => t > now - 1500)
    this.times.push(now)
    this.latency = this.count ? this.latency * 0.85 + ms * 0.15 : ms
    if (++this.count % 30 === 0) {
      if (this.latency > 42) this.limit = Math.max(480, this.limit - 160)
      if (this.latency < 24) this.limit = Math.min(1280, this.limit + 160)
    }
    return this.times.length > 1
      ? Math.round(((this.times.length - 1) * 1000) / (now - this.times[0]))
      : 0
  }
  size(mode: Options['performance']) {
    return mode === 'Distance' ? 960 : mode === 'Quality' ? 1280 : mode === 'Lite' ? 576 : this.limit
  }
}
