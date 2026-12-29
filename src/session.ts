import { hasDirection } from './pointers.ts'
import type { Movement } from './motion.ts'
import { describe, type EyeEvents } from './events.ts'
import { RangeSearch } from './range.ts'
import { lensInfo, quantize, type LensInfo } from './lens.ts'
import { Camera } from './camera.ts'
import { Detector } from './inference.ts'
import { Tracker, type Track } from './gaze.ts'
import { regions, infer } from './scene.ts'
import { Calibration, features, loadProfile, moved, predict, type Profile } from './calibration.ts'
import { Stabilizer } from './smoothing.ts'
import { draw, inspectEyes } from './render.ts'
import { framing } from './framing.ts'
import { Neutral, Selection, faceAt } from './subject.ts'
import type { Face } from './types.ts'
import { Monitor } from './performance.ts'
import { degrees } from './pose.ts'
import { record, download } from './record.ts'
import { clamp, type Options, type Mode, type Box, type Point } from './types.ts'
import type { Clip } from './video.ts'
import { Report, sampleLimit } from './report.ts'

export const idle = {
  mode: '' as Mode | '',
  busy: false,
  status: '',
  engine: '',
  fps: 0,
  ms: 0,
  debug: '',
  movement: undefined as Movement | undefined,
  events: undefined as EyeEvents | undefined,
  target: '',
  cal: '',
  dot: undefined as Point | undefined,
  marginTip: undefined as Point | undefined,
  paused: false,
  time: 0,
  duration: 0,
  rate: 1,
  ready: false,
  recording: '',
  job: '' as '' | 'export' | 'analysis',
  processed: 0,
  report: undefined as Report | undefined,
  samples: 0,
  frame: 0,
  indexed: false,
  indexFailed: false,
  decoder: false,
  notice: '',
  tracked: false,
  faces: 0,
  selected: false,
  centered: false,
  centering: false,
  lens: undefined as LensInfo | undefined,
  lensError: '',
  detail: '',
  guidance: '',
}
export type State = typeof idle
export class Session {
  canvas: HTMLCanvasElement
  eyePreview?: HTMLCanvasElement
  opt: Options
  notify: (state: State) => void
  save: (b: Blob) => void
  state = { ...idle }
  camera = new Camera()
  detector = new Detector()
  tracker = new Tracker()
  selection = new Selection()
  neutral = new Neutral()
  lastFace = 0
  faces: Face[] = []
  manualSubject = false
  range = new RangeSearch()
  get distant() {
    return this.opt.performance === 'Distance'
  }
  async lensControl(kind: 'zoom' | 'focus' | 'auto', value = 0) {
    const lens = this.camera.lens
    if (!lens || this.calibration) return
    const before = lensInfo(lens.track)
    try {
      if (kind === 'zoom' && before.zoomRange)
        await lens.apply({ zoom: quantize(before.zoomRange, value) })
      if (kind === 'focus' && before.focusRange)
        await lens.apply({ focusMode: 'manual', focusDistance: quantize(before.focusRange, value) })
      if (kind === 'auto') await lens.auto()
      if (this.camera.lens !== lens || lens.track.readyState !== 'live') return
      const actual = lensInfo(lens.track)
      if (actual.zoom !== before.zoom) {
        this.neutral = new Neutral()
        this.selection = new Selection()
        this.manualSubject = false
        this.reset()
      }
      this.patch({ lens: actual, lensError: '' })
    } catch {
      if (this.camera.lens === lens && lens.track.readyState === 'live')
        this.patch({ lens: lensInfo(lens.track), lensError: 'Camera rejected this adjustment' })
    }
  }
  get mirror() {
    return this.opt.mirror === 'Auto' ? this.state.mode === 'user' : this.opt.mirror === 'On'
  }
  selectFace(x: number, y: number) {
    if (
      !(this.distant || this.opt.scene || this.opt.multi || this.camera.lens) ||
      this.state.job ||
      this.calibration ||
      !this.state.ready
    )
      return
    const rect = this.canvas.getBoundingClientRect()
    const tap = framing(this.frame.width, this.frame.height, this.opt.format, this.mirror).source(
      (x - rect.left) / rect.width,
      (y - rect.top) / rect.height
    )
    if (!tap) return
    const lens = this.camera.lens
    if (lens && this.state.lens?.focus !== 'manual') {
      void lens
        .point(tap)
        .then((requested) => {
          if (
            !this.distant &&
            !this.opt.scene &&
            !this.opt.multi &&
            this.camera.lens === lens &&
            this.state.ready
          )
            this.message(requested ? 'Focus point requested' : 'Tap focus unavailable on this camera')
        })
        .catch(() => {
          if (this.camera.lens === lens && this.state.ready) this.message('Focus point unavailable')
        })
    }
    if (this.distant) {
      this.range.aim(tap)
      this.revision++
      this.dirty = true
      if (!faceAt(this.faces, tap)) {
        this.message('Searching around tap…')
        this.holdUntil = performance.now() + 1200
        return
      }
    }
    if (!this.opt.scene && !this.opt.multi) return
    const anchor = faceAt(this.faces, tap)
    if (!anchor) {
      this.message('Tap inside a detected face')
      return
    }
    // A paused element may sit between two frame timestamps.
    const time = this.clip?.times[this.state.frame] ?? this.state.time
    if (this.state.mode !== 'video') this.selection = new Selection()
    this.selection.pick(time, anchor)
    this.manualSubject = true
    this.neutral = new Neutral()
    this.filter = new Stabilizer()
    this.message('Face selected · following movement')
    this.holdUntil = performance.now() + 1600
    this.revision++
    this.dirty = true
  }
  autoFace() {
    this.selection = new Selection()
    this.neutral = new Neutral()
    this.manualSubject = false
    this.reset()
    this.message('Automatic face selection')
  }
  setNeutral() {
    if (!this.state.ready || this.state.mode === 'video' || this.calibration) return
    if (this.neutral.offset || this.neutral.started !== undefined) {
      this.neutral = new Neutral()
      this.message('Neutral cleared')
    } else {
      this.neutral.start(performance.now())
      this.holdUntil = 0
    }
    this.dirty = true
  }
  monitor = new Monitor()
  frame = document.createElement('canvas')
  small = document.createElement('canvas')
  clip?: Clip
  private capture?: Report
  profile?: Profile
  calibration?: Calibration
  recorder?: MediaRecorder
  generation = 0
  key = ''
  filter = new Stabilizer()
  private directionActive = false
  last = -1
  sceneTime = -Infinity
  boxes: Box[] = []
  running = false
  cancel = false
  dirty = false
  revision = 0
  presented = -1
  warning = ''
  holdUntil = 0
  lock?: WakeLockSentinel
  constructor(
    canvas: HTMLCanvasElement,
    options: Options,
    notify: (s: State) => void,
    save: (b: Blob) => void
  ) {
    this.canvas = canvas
    this.opt = options
    this.notify = notify
    this.save = save
  }
  patch(p: Partial<State>) {
    this.state = { ...this.state, ...p }
    this.notify(this.state)
  }
  message(notice: string) {
    this.holdUntil = performance.now() + 6000
    this.patch({ notice })
  }
  reset() {
    this.directionActive = false
    this.tracker.reset()
    this.range = new RangeSearch()
    this.selection.active = -1
    this.filter = new Stabilizer()
    this.last = -1
    this.boxes = []
    this.sceneTime = -Infinity
    this.revision++
    this.dirty = true
  }
  stop(notice = '') {
    this.generation++
    this.cancel = true
    this.stopRecord()
    this.camera.close()
    this.detector.close()
    this.lock?.release().catch(() => {})
    this.lock = undefined
    this.calibration = this.profile = this.clip = undefined
    this.capture = undefined
    this.key = ''
    this.selection = new Selection()
    this.faces = []
    this.lastFace = 0
    this.manualSubject = false
    this.neutral = new Neutral()
    this.running = false
    this.reset()
    this.canvas.width = 0
    this.patch({ ...idle, notice })
  }
  async launch(mode: Mode, token: string, file?: File) {
    this.stop()
    const id = this.generation
    this.cancel = false
    this.monitor = new Monitor()
    this.presented = -1
    const camera = (this.camera = new Camera()),
      detector = (this.detector = new Detector())
    this.patch({ mode, busy: true, status: file ? 'Opening video…' : 'Opening camera…' })
    try {
      mode = await camera.open(mode, file, this.distant)
      if (id !== this.generation) return
      const v = camera.video
      if (camera.stream)
        camera.stream.getVideoTracks()[0].onended = () => {
          if (id === this.generation) this.stop('Camera disconnected')
        }
      this.patch({ mode, status: 'Loading tracking models…' })
      const init = await detector.start(this.opt, token, !!file || this.distant)
      if (id !== this.generation) return
      this.warning = init.warning
      if (file) {
        import('./video.ts')
          .then((m) => m.openClip(file))
          .then((clip) => {
            if (id !== this.generation) return
            this.clip = clip
            this.patch({ indexed: true, decoder: !!clip.sink })
            this.dirty = true
          })
          .catch(() => {
            if (id === this.generation) {
              this.patch({ indexFailed: true })
              this.message('Frame index unavailable · use playback recording')
            }
          })
        v.onended = () => {
          this.stopRecord()
          this.patch({ paused: true })
        }
        v.onseeked = () => {
          this.dirty = true
        }
      }
      navigator.wakeLock
        ?.request('screen')
        .then((lock) => {
          if (id === this.generation) this.lock = lock
          else lock.release()
        })
        .catch(() => {})
      this.patch({
        busy: false,
        engine: init.engine,
        lens: camera.lens ? lensInfo(camera.lens.track) : undefined,
        paused: v.paused,
        duration: Number.isFinite(v.duration) ? v.duration : 0,
        status: 'Detecting face…',
        notice: init.warning,
      })
      if (typeof v.requestVideoFrameCallback === 'function') {
        const presented: VideoFrameRequestCallback = (_, metadata) => {
          if (id !== this.generation) return
          this.presented = metadata.mediaTime
          v.requestVideoFrameCallback(presented)
        }
        v.requestVideoFrameCallback(presented)
      }
      this.loop(id)
    } catch (e) {
      if (id === this.generation)
        this.stop(
          e instanceof DOMException
            ? (
                {
                  NotAllowedError: 'Allow camera permission or open a video',
                  OverconstrainedError: 'Requested camera unavailable · try the front camera',
                  NotFoundError: 'Camera not found · open a video instead',
                  NotReadableError: 'Close other apps using the camera and try again',
                } as Record<string, string>
              )[e.name] || e.message
            : String(e)
        )
    }
  }
  settings(opt: Options) {
    this.opt = opt
    this.dirty = true
    this.revision++
  }
  loop(id: number) {
    if (id !== this.generation) return
    requestAnimationFrame(() => this.loop(id))
    const v = this.camera.video
    const stamp =
      v.paused || typeof v.requestVideoFrameCallback !== 'function' ? v.currentTime : this.presented
    if (
      this.running ||
      this.state.job ||
      v.readyState < 2 ||
      v.seeking ||
      stamp < 0 ||
      (!this.dirty && stamp === this.last)
    )
      return
    this.last = stamp
    this.dirty = false
    this.running = true
    this.paint(v, this.last, id)
      .catch((e) => {
        if (id === this.generation) this.stop(String(e))
      })
      .finally(() => {
        if (id === this.generation) this.running = false
      })
  }
  syncProfile() {
    if (this.state.mode !== 'user') return
    const device = this.camera.stream?.getVideoTracks()[0].getSettings().deviceId
    const key = JSON.stringify([
      'irisline-v3',
      this.opt.profile.trim(),
      device,
      innerWidth,
      innerHeight,
      screen.orientation?.angle,
      this.camera.video.videoWidth,
      this.camera.video.videoHeight,
      this.state.engine,
      this.opt.performance,
      this.state.lens?.zoom ?? 1,
    ])
    if (this.key === key) return
    if (this.key) this.message('Profile or view changed · check calibration')
    this.key = key
    this.profile = loadProfile(key)
    this.calibration = undefined
    this.filter = new Stabilizer()
  }
  calibrate(count: 5 | 9) {
    if (this.state.mode !== 'user' || this.state.recording || this.capture) return
    this.syncProfile()
    this.neutral = new Neutral()
    this.calibration = new Calibration(count, innerWidth, innerHeight)
    this.patch({ dot: this.calibration.dot })
  }
  clearProfile() {
    try {
      localStorage.removeItem(this.key)
    } catch {}
    this.profile = undefined
    this.filter = new Stabilizer()
  }
  screen(t: Track | undefined, now: number) {
    if (this.state.mode !== 'user') return
    this.syncProfile()
    const session = this.calibration
    if (session) {
      try {
        const profile = session.collect(t, now)
        if (!profile) return
        this.manualSubject = false
        this.profile = profile
        this.filter = new Stabilizer()
        try {
          localStorage.setItem(this.key, JSON.stringify(profile))
        } catch {
          this.message('Profile available for this session only')
        }
      } catch (e) {
        this.message((e as Error).message)
      }
      this.calibration = undefined
      return
    }
    if (
      !t?.ray ||
      t.q.single !== undefined ||
      !this.profile ||
      this.manualSubject ||
      this.neutral.offset ||
      this.neutral.started !== undefined
    ) {
      this.filter = new Stabilizer()
      return
    }
    const f = features(t)
    if (moved(this.profile.reference, f) || t.others.length) {
      this.filter = new Stabilizer()
      return
    }
    const p = this.filter.update(
      predict(this.profile.model, f),
      now,
      0.66,
      t.moving,
      this.opt.response,
      t.q.quality
    )
    if (!p) return
    const rect = this.canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    return {
      viewport: p,
      x: (p.x * innerWidth - rect.left) / rect.width,
      y: (p.y * innerHeight - rect.top) / rect.height,
    }
  }
  async paint(
    source: HTMLVideoElement | HTMLCanvasElement | OffscreenCanvas,
    seconds: number,
    id: number,
    report = this.capture
  ) {
    const revision = this.revision
    const video = source instanceof HTMLVideoElement
    const w = video ? source.videoWidth : source.width,
      h = video ? source.videoHeight : source.height
    if (!w || !h) return
    const k = Math.min(1, 1920 / Math.max(w, h))
    const frame = this.frame
    if (frame.width !== Math.round(w * k) || frame.height !== Math.round(h * k)) {
      if (this.state.recording) {
        this.stopRecord()
        this.message('Recording saved before frame size changed')
      }
      if (frame.width && this.state.mode !== 'video') {
        this.neutral = new Neutral()
        this.selection = new Selection()
      }
      frame.width = Math.round(w * k)
      frame.height = Math.round(h * k)
      this.tracker.reset()
      this.boxes = []
      this.sceneTime = -Infinity
    }
    frame.getContext('2d', { alpha: false })!.drawImage(source, 0, 0, frame.width, frame.height)
    const limit = this.monitor.size(this.opt.performance)
    const s = Math.min(1, limit / Math.max(w, h))
    const small = this.small
    if (small.width !== Math.round(w * s) || small.height !== Math.round(h * s)) {
      small.width = Math.round(w * s)
      small.height = Math.round(h * s)
    }
    small
      .getContext('2d', { alpha: false, willReadFrequently: true })!
      .drawImage(frame, 0, 0, small.width, small.height)
    const time = seconds * 1000,
      start = performance.now()
    const scene =
      this.opt.scene &&
      (!!this.state.job ||
        this.camera.video.paused ||
        time - this.sceneTime >= 330 ||
        time < this.sceneTime)
    const cue = this.selection.at(seconds)
    if (cue) {
      this.tracker.reset(cue.anchor)
      if (cue.anchor) this.range.aim(cue.anchor)
    }
    const search = this.tracker.search(time, frame.width, frame.height)
    // Every mode follows a small face with a native-resolution crop, so the
    // eyes keep their pixels when the detector input is downscaled. Distance
    // additionally opens 1920 × 1080. Lite skips the sweep for faces the full
    // frame cannot find, which costs an extra inference per frame.
    const data = await this.range.detect(
      frame,
      small,
      (input, includeScene) => this.detector.run(input, includeScene),
      scene,
      this.opt.scene || this.opt.multi,
      this.camera.video.paused && !this.state.job,
      search.anchor,
      () => id !== this.generation || revision !== this.revision,
      search.center,
      this.opt.performance !== 'Lite'
    )
    if (id !== this.generation || revision !== this.revision) return
    const now = performance.now()
    const fps = this.monitor.sample(now - start)
    if (scene) {
      this.boxes = regions(data)
      this.sceneTime = time
    }
    // All positions are normalized to the source. Keep resolution tests in detector pixels.
    this.faces = data.faces
    // RangeSearch sets the scale: 1 for native crops, small/frame for the full frame.
    const t = this.tracker.track(data.faces, frame.width, frame.height, time, this.opt.response)
    if (t?.changed || (!t && now - this.lastFace > 750 && this.neutral.offset)) {
      this.neutral = new Neutral()
      this.filter = new Stabilizer()
    }
    if (t) this.lastFace = now
    const result = this.neutral.collect(t?.ray && t.q.single === undefined ? t.raw : undefined, now)
    if (result) this.message(result)
    if (t?.ray) t.ray = this.neutral.relative(t.ray)
    const selfie = this.state.mode === 'user'
    const screen = this.screen(t, now)
    if (report && (this.state.job === 'analysis' || report === this.capture)) {
      const viewport = report.viewport
      if (viewport && (viewport.width !== innerWidth || viewport.height !== innerHeight)) {
        this.finishCapture()
        this.message('View changed · analysis ended')
      } else {
        report.add(time, t, screen?.viewport, !!cue)
        if (viewport && report.rows.length >= sampleLimit) {
          this.finishCapture()
          this.message('Sample limit reached · report ready')
        }
      }
    }
    let dark = false
    if (!t) {
      const ctx = small.getContext('2d')!
      const rgb = ctx.getImageData(0, 0, small.width, small.height).data
      let light = 0,
        n = 0
      for (let i = 0; i < rgb.length; i += 4 * 137) {
        light += rgb[i + 1]
        n++
      }
      dark = light / n < 29
    }
    const sceneData = this.opt.scene && t ? infer(t, this.boxes, frame.width, frame.height) : undefined
    this.directionActive =
      !screen && !!t && hasDirection(t.ray, t.q.quality, this.directionActive && !t.changed && !cue)
    const tipInVideo = draw(
      this.canvas,
      frame,
      t,
      sceneData?.all || [],
      this.mirror,
      this.opt,
      screen,
      this.directionActive
    )
    if (this.eyePreview && this.opt.view === 'Eyes' && t?.ray && !this.state.job && !this.calibration)
      inspectEyes(this.eyePreview, frame, t, this.mirror)
    const c = this.calibration
    const detail =
      t && Number.isFinite(t.q.width)
        ? 'Eye width ' +
          Math.floor(t.q.width) +
          ' px · Iris ' +
          t.q.visible.map((e) => Math.round(2 * e.radius * t.q.sampleScale)).join(' / ') +
          ' px'
        : ''
    const guidance = t
      ? t.q.width < 14
        ? this.distant
          ? 'Too few pixels · move closer or zoom'
          : 'Too few pixels · move closer or try Distance'
        : !t.ray && Math.abs(t.q.head.yaw) > 0.48
          ? 'Face the lens more directly'
          : Math.abs(t.q.head.pitch) > 0.37
            ? 'Bring camera to eye level'
            : Math.abs(t.q.head.roll) > 0.25
              ? 'Align the eyes horizontally'
              : t.q.width < 21
                ? this.distant
                  ? 'Fine detail limited · try more light or zoom'
                  : 'Fine detail limited · try Distance or more light'
                : ''
      : ''

    const angle = (v: number) => Math.round(degrees * v) + '°'
    let debug = ''
    if (t?.vector && ['Debug', 'Angles'].includes(this.opt.view)) {
      const { vector: v, q } = t
      const x = (this.mirror ? -1 : 1) * v.x
      debug =
        'Gaze ' +
        (Math.abs(x) < 0.05 ? 'center' : x > 0 ? 'right' : 'left') +
        ' ' +
        angle(Math.atan2(x, v.z)) +
        ' · ' +
        (v.y >= 0 ? 'down ' : 'up ') +
        angle(Math.abs(Math.asin(v.y)))
      if (this.opt.view === 'Debug')
        debug +=
          '\nHead Y / P / R ' +
          [q.head.yaw, q.head.pitch, q.head.roll].map(angle).join('  ') +
          '\nEAR ' +
          q.eyes.map((e) => e.ear.toFixed(2)).join(' / ') +
          ' · quality ' +
          q.quality.toFixed(2) +
          ' · light ' +
          Math.round(q.light) +
          '\n' +
          this.state.engine +
          ' · ' +
          (t.q.cropSide ? t.q.cropSide + ' px crop' : small.width + ' × ' + small.height)
    }
    if (this.opt.view === 'Debug' && t && !debug)
      debug =
        'Blink ' +
        t.q.blink.toFixed(2) +
        ' · quality ' +
        t.q.quality.toFixed(2) +
        ' · light ' +
        Math.round(t.q.light)
    if (this.opt.view === 'Debug' && t?.events) {
      const e = t.events
      if (debug) debug += '\n'
      debug +=
        e.phase +
        (e.phase === 'Fixation' ? ' ' + (e.fixation / 1000).toFixed(1) + ' s' : '') +
        ' · saccades ' +
        e.saccades +
        ' · blinks ' +
        e.blinks +
        (e.rate !== undefined ? ' (' + Math.round(e.rate) + '/min)' : '') +
        (e.last ? ' · ' + describe(e.last, this.mirror) : '')
    }
    const times = this.clip?.times
    const index = times ? findFrame(times, seconds) : 0
    this.patch({
      fps,
      samples: this.capture?.rows.length ?? 0,
      processed: video ? 0 : this.state.processed + 1,
      ms: Math.round(data.ms),
      ready: true,
      time: seconds,
      frame: index,
      debug,
      movement: t?.movement,
      events: t?.events,
      faces: this.faces.length,
      detail,
      guidance:
        t?.ray && !screen && !this.directionActive && !c ? 'Near center · direction unclear' : guidance,
      selected: this.tracker.pinned,
      centered: !!this.neutral.offset,
      centering: this.neutral.started !== undefined,
      tracked: !!t?.ray,
      status: c
        ? t?.problem ||
          (!t
            ? 'Show your face'
            : t.q.single !== undefined
              ? 'Show both eyes'
              : t.others.length
                ? 'One face only'
                : c.hint)
        : this.neutral.started !== undefined
          ? 'Look steadily into the lens…'
          : !t && this.tracker.pinned
            ? 'Selected face lost · tap a face'
            : !t
              ? dark
                ? 'Tracking lost · low light'
                : this.distant
                  ? 'Searching · tap the face'
                  : 'Tracking lost · no face'
              : t.problem ||
                (t.q.single !== undefined
                  ? 'Side view · one eye tracked'
                  : t.q.size > 0.19
                    ? 'Move farther back'
                    : t.q.light < 50
                      ? 'Eyes detected · low light'
                      : 'Eyes detected'),
      dot: c?.dot,
      marginTip:
        screen &&
        !tipInVideo &&
        screen.viewport.x >= 0 &&
        screen.viewport.x <= 1 &&
        screen.viewport.y >= 0 &&
        screen.viewport.y <= 1
          ? screen.viewport
          : undefined,
      cal: this.neutral.offset
        ? 'Relative to neutral'
        : selfie &&
            !c &&
            !this.manualSubject &&
            this.neutral.started === undefined &&
            t?.q.single === undefined
          ? !this.profile
            ? 'Calibrate for screen gaze'
            : !screen && t?.ray
              ? 'Position changed · recalibrate'
              : Math.round(this.profile.error) + ' px validation error'
          : '',
      target: sceneData && !screen ? 'Possible target · ' + sceneData.label : '',
      notice: now > this.holdUntil ? this.warning : this.state.notice,
    })
  }
  async play() {
    const v = this.camera.video
    if (v.paused) {
      this.monitor.times = []
      if (v.ended) this.reset()
      try {
        await v.play()
        this.recorder?.state === 'paused' && this.recorder.resume()
        this.patch({ paused: false, recording: this.recorder ? 'Recording' : '' })
      } catch (e) {
        this.message(String(e))
      }
    } else {
      v.pause()
      if (this.recorder?.state === 'recording') this.pauseRecord()
      this.patch({ paused: true })
    }
  }
  seek(time: number) {
    const v = this.camera.video
    v.pause()
    this.holdUntil = 0
    this.reset()
    v.currentTime = clamp(time, 0, this.state.duration)
    this.patch({ paused: true, time: v.currentTime })
  }
  step(by: number) {
    const times = this.clip?.times
    if (!times) return
    const i = clamp(this.state.frame + by, 0, times.length - 1)
    this.seek(times[i] + 0.0001)
  }
  startRecord() {
    try {
      this.recorder = record(this.canvas, this.save, (msg) => {
        this.stopRecord()
        this.message(msg)
      })
      this.patch({ recording: 'Recording' })
      if (this.state.mode === 'video' && this.camera.video.paused) void this.play()
    } catch (e) {
      this.message(String(e))
    }
  }
  pauseRecord() {
    if (this.recorder?.state === 'recording') {
      this.recorder.pause()
      this.patch({ recording: 'Paused' })
    } else if (this.recorder?.state === 'paused') {
      this.recorder.resume()
      this.patch({ recording: 'Recording' })
    }
  }
  stopRecord() {
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    this.recorder = undefined
    this.patch({ recording: '' })
  }
  snapshot() {
    this.canvas.toBlob((b) => (b ? download(b) : this.message('Capture failed')), 'image/png')
  }
  startCapture() {
    if (!this.state.ready || this.state.mode === 'video' || this.calibration || this.capture) return
    this.capture = new Report()
    this.capture.viewport = { width: innerWidth, height: innerHeight }
    this.patch({ samples: 0, report: undefined })
  }
  get collecting() {
    return !!this.capture
  }
  finishCapture() {
    const report = this.capture
    this.capture = undefined
    this.patch({ report: report?.rows.length ? report : undefined, samples: 0 })
  }
  async process(job: 'analysis' | 'export') {
    const id = this.generation
    const clip = this.clip
    if (!clip || this.state.job || this.recorder) return
    this.camera.video.pause()
    this.holdUntil = 0
    this.cancel = false
    this.patch({ job, paused: true, processed: 0 })
    try {
      while (this.running && id === this.generation) await new Promise((r) => setTimeout(r, 20))
      if (id !== this.generation) return
      this.reset()
      this.monitor.times = []
      const { processClip, scanClip } = await import('./video.ts')
      const cancelled = () => this.cancel || this.generation !== id
      if (cancelled()) return
      const report = job === 'analysis' ? new Report() : undefined
      const paint = (source: HTMLCanvasElement | OffscreenCanvas, time: number) =>
        this.paint(source, time, id, report)
      if (report) {
        const complete = await scanClip(clip, paint, cancelled)
        if (complete && !cancelled()) {
          this.patch({ report })
          return report
        }
        return
      }
      const blob = await processClip(clip, this.canvas, paint, cancelled)
      if (blob && !cancelled()) {
        this.save(blob)
        this.message('Export ready · download below')
      }
    } catch (e) {
      if (id === this.generation) this.message(String(e))
    } finally {
      if (id === this.generation) {
        this.reset()
        this.patch({ job: '' })
      }
    }
  }
}
export function findFrame(times: number[], t: number) {
  let lo = 0,
    hi = times.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t + 0.0005) lo = mid
    else hi = mid
  }
  return lo
}
