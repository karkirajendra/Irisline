import { FaceLandmarker, FilesetResolver, ObjectDetector, PoseLandmarker } from './vision_bundle.mjs'
const root = new URL('.', import.meta.url).href
const canvas = (w, h) =>
  typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h })
const deg = 180 / Math.PI
export class Engine {
  async start({ lite, scene, multi, gpu, still }) {
    this.still = still
    const runningMode = still ? 'IMAGE' : 'VIDEO'
    const files = await FilesetResolver.forVisionTasks(root + 'wasm')
    const create = (delegate) =>
      FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: root + 'face.task', delegate },
        // Read the current iris and eyelid positions directly. Temporal filtering
        // happens in Tracker, after blink and movement checks.
        runningMode: 'IMAGE',
        numFaces: scene || multi ? 3 : 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        minFacePresenceConfidence: 0.6,
      })
    if (gpu)
      try {
        this.face = await create('GPU')
      } catch {
        gpu = false
      }
    if (!this.face) this.face = await create('CPU')
    this.ctx = canvas(60, 60).getContext('2d', { willReadFrequently: true })
    // Distant or high-resolution eyes are downscaled by large factors. Filtered
    // resampling avoids aliasing the iris edge in the network's 60 px patch.
    this.ctx.imageSmoothingEnabled = true
    this.ctx.imageSmoothingQuality = 'high'
    let warning = ''
    if (!lite) {
      try {
        this.ort = await import('./ort/ort.wasm.min.mjs')
        this.ort.env.wasm.numThreads = 1
        this.ort.env.wasm.wasmPaths = root + 'ort/'
        this.net = await this.ort.InferenceSession.create(root + 'gaze.onnx', {
          executionProviders: ['wasm'],
        })
      } catch (error) {
        console.warn(error)
        warning = 'Gaze model unavailable · using geometry'
      }
    }
    if (scene) {
      this.objects = await ObjectDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: root + 'objects.tflite' },
        runningMode,
        scoreThreshold: 0.42,
        maxResults: 12,
      })
      this.pose = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: root + 'pose.task' },
        runningMode,
        numPoses: 3,
      })
    }
    return { engine: (gpu ? 'GPU' : 'CPU') + (this.net ? ' + ONNX' : ' + geometry'), warning }
  }
  crop(frame, a, b) {
    const x = ((a.x + b.x) * frame.width) / 2,
      y = ((a.y + b.y) * frame.height) / 2
    const side = 1.8 * Math.hypot((a.x - b.x) * frame.width, (a.y - b.y) * frame.height)
    const c = this.ctx
    c.clearRect(0, 0, 60, 60)
    c.drawImage(frame, x - side / 2, y - side / 2, side, side, 0, 0, 60, 60)
    const data = c.getImageData(0, 0, 60, 60).data
    const bgr = new Float32Array(10800)
    let sum = 0,
      sq = 0
    for (let i = 0; i < 3600; i++) {
      const j = 4 * i
      bgr[i] = data[j + 2]
      bgr[3600 + i] = data[j + 1]
      bgr[7200 + i] = data[j]
      const l = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]
      sum += l
      sq += l * l
    }
    return { bgr, light: sum / 3600, contrast: Math.sqrt(Math.max(0, sq / 3600 - (sum / 3600) ** 2)) }
  }
  async detect(frame, time, scene) {
    const start = performance.now()
    const run = (model) => (this.still ? model.detect(frame) : model.detectForVideo(frame, time))
    const r = this.face.detect(frame)
    const faces = []
    for (const [index, p] of r.faceLandmarks.entries()) {
      const m = Array.from(r.facialTransformationMatrixes[index].data)
      const shapes = Object.fromEntries(
        r.faceBlendshapes[index].categories
          .filter((c) => c.categoryName.startsWith('eye'))
          .map((c) => [c.categoryName, c.score])
      )
      const left = this.crop(frame, p[33], p[133]),
        right = this.crop(frame, p[362], p[263])
      let vector
      if (this.net) {
        const tensor = (data, dims) => new this.ort.Tensor('float32', data, dims)
        const angles = [
          Math.atan2(m[8], m[10]),
          Math.atan2(-m[9], Math.hypot(m[8], m[10])),
          Math.atan2(-m[1], m[5]),
        ]
        const out = await this.net.run({
          left_eye_image: tensor(left.bgr, [1, 3, 60, 60]),
          right_eye_image: tensor(right.bgr, [1, 3, 60, 60]),
          head_pose_angles: tensor(
            Float32Array.from(angles, (x) => x * deg),
            [1, 3]
          ),
        })
        vector = Array.from(out.gaze_vector.data)
      }
      faces.push({
        p,
        m,
        shapes,
        vector,
        eyeStats: [left, right].map(({ light, contrast }) => ({ light, contrast })),
        light: Math.min(left.light, right.light),
        contrast: Math.min(left.contrast, right.contrast),
      })
    }
    let regions, poses
    if (scene && this.objects) {
      regions = run(this.objects).detections.map(({ boundingBox: b, categories: [c] }) => ({
        name: c.categoryName,
        x: b.originX / frame.width,
        y: b.originY / frame.height,
        w: b.width / frame.width,
        h: b.height / frame.height,
        score: c.score,
      }))
      poses = run(this.pose).landmarks
    }
    return { faces, regions, poses, ms: performance.now() - start }
  }
  close() {
    this.face?.close()
    this.objects?.close()
    this.pose?.close()
    this.net?.release()
  }
}
