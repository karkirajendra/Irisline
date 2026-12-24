import type { Options, Result } from './types.ts'
type Init = { engine: string; warning: string }
type Local = {
  start: (config: unknown) => Promise<Init>
  detect: (frame: HTMLCanvasElement, time: number, scene: boolean) => Promise<Result>
  close: () => void
}
export class Detector {
  worker?: Worker
  local?: Local
  socket?: WebSocket
  pending?: (data: any) => void
  closed = false
  last = 0
  async request<T>(send: () => void): Promise<T> {
    if (this.closed) throw Error('Detector closed')
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => this.pending?.({ error: 'Inference timed out' }), 30000)
      this.pending = (data) => {
        clearTimeout(timer)
        this.pending = undefined
        if (data.error) reject(Error(data.error))
        else resolve(data)
      }
      try {
        send()
      } catch (e) {
        this.pending?.({ error: String(e) })
      }
    })
  }
  async start(o: Options, token: string, still: boolean): Promise<Init> {
    const config = { still, lite: o.performance === 'Lite', multi: o.multi, scene: o.scene, gpu: o.gpu }
    if (o.remote) {
      if (location.protocol !== 'https:' || !token)
        throw Error('Laptop mode needs HTTPS and the server pairing code')
      const ws = (this.socket = new WebSocket('wss://' + location.host + '/infer'))
      ws.onmessage = (e) => this.pending?.(JSON.parse(e.data))
      ws.onclose = ws.onerror = () =>
        this.pending?.({ error: 'Laptop disconnected · check server and pairing code' })
      return this.request(() => {
        ws.onopen = () => ws.send(JSON.stringify({ ...config, token }))
      })
    }
    if (
      typeof Worker !== 'undefined' &&
      typeof OffscreenCanvas !== 'undefined' &&
      typeof createImageBitmap !== 'undefined'
    ) {
      try {
        const worker = (this.worker = new Worker('./worker.js'))
        worker.onmessage = (e) => this.pending?.(e.data)
        worker.onerror = (e) => this.pending?.({ error: e.message || 'Worker failed' })
        return await this.request(() => worker.postMessage({ init: config }))
      } catch (e) {
        this.worker?.terminate()
        this.worker = undefined
        if (this.closed) throw e
        console.warn('Retrying on main thread', e)
      }
    }
    const path = new URL('./engine.mjs', document.baseURI).href
    const { Engine } = await import(/* @vite-ignore */ path)
    const engine: Local = (this.local = new Engine())
    const init = await engine.start(config)
    if (this.closed) engine.close()
    return { ...init, engine: init.engine + ' · main thread' }
  }
  async run(frame: HTMLCanvasElement, scene: boolean): Promise<Result> {
    const time = (this.last = Math.max(this.last + 1, Math.round(performance.now())))
    if (this.socket) {
      const jpeg = await new Promise<Blob>((res, rej) =>
        frame.toBlob((b) => (b ? res(b) : rej(Error('JPEG failed'))), 'image/jpeg', 0.9)
      )
      return this.request(() => {
        if (this.socket?.readyState !== WebSocket.OPEN) throw Error('Laptop disconnected')
        this.socket.send(new Blob([new Uint8Array([Number(scene)]), jpeg]))
      })
    }
    if (this.worker) {
      const image = await createImageBitmap(frame)
      return this.request(() => this.worker!.postMessage({ frame: image, time, scene }, [image]))
    }
    return this.local!.detect(frame, time, scene)
  }
  close() {
    this.closed = true
    this.pending?.({ error: 'Stopped' })
    this.worker?.terminate()
    this.socket?.close()
    this.local?.close()
  }
}
