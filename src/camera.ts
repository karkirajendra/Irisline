import type { Mode } from './types.ts'
import { Lens } from './lens.ts'
export class Camera {
  video = document.createElement('video')
  stream?: MediaStream
  lens?: Lens
  url?: string
  closed = false
  async open(mode: Mode, file?: File, distant = false) {
    const v = this.video
    v.muted = true
    v.playsInline = true
    if (file) {
      v.src = this.url = URL.createObjectURL(file)
    } else {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera access requires HTTPS or localhost')
      const stream = (this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: mode === 'environment' ? { exact: 'environment' } : { ideal: 'user' },
          width: { ideal: distant ? 1920 : 1280 },
          height: { ideal: distant ? 1080 : 720 },
          frameRate: { ideal: 30 },
        },
      }))
      if (this.closed) {
        this.close()
        throw Error('Stopped')
      }
      v.srcObject = stream
      if (stream.getVideoTracks()[0].getSettings().facingMode === 'environment') mode = 'environment'
    }
    await v.play()
    if (this.stream && !this.closed) {
      this.lens = new Lens(this.stream.getVideoTracks()[0])
      await this.lens.auto().catch(() => {})
    }
    if (file) {
      v.pause()
      v.currentTime = 0
    }
    return mode
  }
  close() {
    this.closed = true
    this.stream?.getTracks().forEach((t) => t.stop())
    this.video.pause()
    this.video.srcObject = null
    this.video.removeAttribute('src')
    this.video.load()
    if (this.url) URL.revokeObjectURL(this.url)
  }
}
