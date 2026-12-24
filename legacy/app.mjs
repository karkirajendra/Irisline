import { measure, features, train, oneEuro, CONTOURS, IRIS } from './math.mjs'

const $ = s => document.querySelector(s), body = document.body
const v = $('video'), c = $('#c'), g = c.getContext('2d'), ec = $('#eyes'), eg = ec.getContext('2d'), sec = $('section')
const start = $('#start'), open = $('#open'), stopB = $('#stop'), cal = $('#cal'), flip = $('#flip'), viewB = $('#view')
const dot = $('#dot'), cancel = $('#cancel'), input = $('input'), fpsEl = $('#fps'), tag = $('#tag')

const TARGETS = [[50, 50], [8, 8], [50, 8], [92, 8], [92, 50], [92, 92], [50, 92], [8, 92], [8, 50]]
const VIEWS = ['Lines', 'Trail', 'Heatmap']
const clamp = n => Math.max(.02, Math.min(.98, n))

let modelP, model, mode = '', url, run = 0, color, lock, portrait
let calib = null, step = -1, since = 0, samples = [], rows = [], ref = [], warning = ''
let fx, fy, gaze = null, trail = [], view = 0, heat, hg, fps = 0, lastT = 0, last = -1

for (const [i, hex] of ['#cbff66', '#ff466b', '#53eaff', '#b299ff'].entries()) {
  const b = document.createElement('button')
  b.style.background = hex; b.ariaLabel = ['Lime', 'Red', 'Cyan', 'Purple'][i]; $('#colors').append(b)
  b.onclick = () => { color = hex; heat = null; for (const k of $('#colors').children) k.setAttribute('aria-pressed', k === b) }
  if (!i) b.click()
}

function say(s) { $('#state').hidden = !s; $('#state').textContent = s }

function loadModel() {
  return modelP ||= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('./vision_bundle.mjs')
    const files = await FilesetResolver.forVisionTasks('./wasm')
    const opts = delegate => ({
      baseOptions: { modelAssetPath: './face.task', delegate }, runningMode: 'VIDEO', numFaces: 1,
      outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true
    })
    try { return model = await FaceLandmarker.createFromOptions(files, opts('GPU')) }
    catch { return model = await FaceLandmarker.createFromOptions(files, opts('CPU')) }
  })().catch(e => { modelP = null; throw e })
}

function endCal() { step = -1; body.classList.remove('calib'); cancel.hidden = dot.hidden = true }

function stop(msg = '', relaunch = false) {
  run++; mode = ''; endCal(); calib = null; gaze = null; fx = fy = null; trail = []; heat = null; warning = ''; last = -1
  v.srcObject?.getTracks().forEach(t => t.stop()); v.srcObject = null; v.removeAttribute('src'); v.load()
  if (url) URL.revokeObjectURL(url); url = null
  g.clearRect(0, 0, c.width, c.height)
  if (!relaunch) {
    body.classList.remove('live'); lock?.release().catch(() => { }); lock = null
    if (document.fullscreenElement) document.exitFullscreen().catch(() => { })
    $('#intro').hidden = false; fpsEl.hidden = ec.hidden = true; tag.textContent = '●  CAMERA OFF'
  }
  say(msg)
}

async function launch(m, file) {
  stop('', true); const id = run; mode = m
  body.classList.add('live')
  if (!document.fullscreenElement) sec.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => { })
  say('Opening ' + (file ? 'video' : 'camera') + '…')
  const ready = loadModel()
  try {
    if (!document.createElement('canvas').getContext('webgl2')) throw Error('WebGL 2 is unavailable. Try Chrome with graphics acceleration enabled.')
    if (file) { v.src = url = URL.createObjectURL(file); v.loop = true }
    else {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera needs HTTPS. Open the https:// link directly in Chrome or Safari.')
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: m }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false })
      if (id !== run) { stream.getTracks().forEach(t => t.stop()); return }
      v.srcObject = stream
      const track = stream.getVideoTracks()[0]
      track.onended = () => { if (id === run) stop('Camera disconnected.') }
      mode = track.getSettings().facingMode || m
    }
    await v.play(); if (id !== run) return
    $('#intro').hidden = true; v.style.transform = mode === 'user' ? 'scaleX(-1)' : 'none'
    tag.textContent = file ? '●  VIDEO' : mode === 'user' ? '●  FRONT' : '●  REAR'
    say('Loading eye tracker…')
    await ready; if (id !== run) return
    lock = await navigator.wakeLock?.request('screen').catch(() => null)
    flip.textContent = file ? 'Pause' : 'Flip'; cal.hidden = mode !== 'user'; fpsEl.hidden = ec.hidden = false
    tick(id)
  } catch (e) {
    if (id === run) stop(e.name === 'NotAllowedError' ? 'Allow camera access in browser settings, or open a video.'
      : e.name === 'NotFoundError' ? 'No camera found. Try Open video.'
        : e.name === 'NotReadableError' ? 'Close other camera apps and try again.' : String(e.message || e).slice(0, 110))
  }
}

start.onclick = () => launch('user')
stopB.onclick = () => stop()
open.onclick = () => input.click()
input.onchange = () => { const f = input.files[0]; if (f) launch('video', f); input.value = '' }
flip.onclick = () => {
  if (mode === 'video') { v.paused ? v.play() : v.pause(); flip.textContent = v.paused ? 'Resume' : 'Pause' }
  else launch(mode === 'user' ? 'environment' : 'user')
}
viewB.onclick = () => { view = (view + 1) % VIEWS.length; viewB.textContent = VIEWS[view]; trail = []; heat = null }
window.onpagehide = () => stop()
document.onvisibilitychange = () => { if (document.hidden && mode && mode !== 'video') stop() }

// ---------- Calibration ----------
function next() {
  step++
  if (step >= TARGETS.length) return finish()
  const [x, y] = TARGETS[step]
  dot.style.left = x + '%'; dot.style.top = y + '%'
  dot.classList.remove('run'); void dot.offsetWidth; dot.classList.add('run')
  since = performance.now() + 450; samples = []
}
cal.onclick = () => {
  if (mode !== 'user') return
  calib = null; rows = []; ref = []; warning = ''; step = -1
  body.classList.add('calib'); cancel.hidden = dot.hidden = false
  dot.style.left = '50%'; dot.style.top = '50%'; next()
}
cancel.onclick = () => { endCal(); say('') }

function calibrate(q, now) {
  const t = now - since
  if (q.blink > .45) { since = Math.max(since, now - 650); return say('Keep your eyes open · ' + (step + 1) + '/9') }
  say('Look at the dot · ' + (step + 1) + '/' + TARGETS.length)
  if (t > 650) { samples.push(features(q)); ref.push(q) }
  if (t > 1750 && (samples.length >= 8 || t > 4500)) {
    if (samples.length >= 8) for (const f of samples) rows.push({ f, x: TARGETS[step][0] / 100, y: TARGETS[step][1] / 100 })
    next()
  }
}

function finish() {
  endCal()
  const res = train(rows)
  fx = fy = null; gaze = null
  if (!res) { warning = 'Calibration failed. Keep your head still, move only your eyes, then try again.'; return }
  const avg = k => ref.reduce((s, q) => s + q[k], 0) / ref.length
  calib = { ...res, nx: avg('nx'), ny: avg('ny'), size: avg('size') }
  if (navigator.vibrate) navigator.vibrate(40)
}

// ---------- Tracking loop ----------
function tick(id) {
  if (id !== run) return
  requestAnimationFrame(() => tick(id))
  if (v.readyState < 2 || v.currentTime === last) return
  last = v.currentTime
  try { frame(performance.now()) } catch (e) { stop('Tracking stopped. ' + String(e.message || e).slice(0, 90)) }
}

function frame(now) {
  const w = sec.clientWidth, h = sec.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2), W = v.videoWidth, H = v.videoHeight
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); heat = null
    if (portrait !== undefined && portrait !== h > w && calib) { calib = null; warning = 'Screen rotated. Tap Calibrate again.' }
    portrait = h > w
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h)
  if (lastT) fps = fps ? fps * .9 + 100 / (now - lastT) : 1000 / (now - lastT)
  lastT = now; fpsEl.textContent = Math.round(fps) + ' FPS'

  const r = model.detectForVideo(v, now), lm = r.faceLandmarks?.[0]
  const mirror = mode === 'user', s = Math.max(w / W, h / H)
  const toS = p => [w / 2 + (p.x - W / 2) * s * (mirror ? -1 : 1), h / 2 + (p.y - H / 2) * s]
  if (!lm) {
    gaze = null; fx = fy = null; drawEyes(null, mirror)
    if (step >= 0) since = now + 200
    return say('Bring your face into view')
  }
  const P = lm.map(o => ({ x: o.x * W, y: o.y * H }))
  const q = measure(P, r.faceBlendshapes?.[0]?.categories, r.facialTransformationMatrixes?.[0]?.data, W, H)
  drawEyes(P, mirror)
  if (!q) return say('Move closer so both eyes are clear')
  if (step >= 0) return calibrate(q, now)

  if (q.blink > .5) say('Blink')
  else {
    let [x, y] = calib ? calib.predict(features(q)) : [.5 + (mirror ? -1 : 1) * q.x * 4, .5 + q.by * 1.3]
    fx ||= oneEuro(); fy ||= oneEuro()
    gaze = [fx(clamp(x), now), fy(clamp(y), now)]
    const dir = (gaze[0] < .35 ? 'Left' : gaze[0] > .65 ? 'Right' : 'Center') + (gaze[1] < .35 ? ' · Up' : gaze[1] > .65 ? ' · Down' : '')
    const moved = calib && (Math.abs(q.nx - calib.nx) > .12 || Math.abs(q.ny - calib.ny) > .12 || Math.abs(q.size / calib.size - 1) > .25)
    say(warning || (moved ? 'You moved. Tap Calibrate again' : calib ? `Calibrated ±${Math.max(1, Math.round(calib.err * 100))}% · ${dir}`
      : mode === 'user' ? `Rough · ${dir} · tap Calibrate` : `Direction · ${dir}`))
  }
  if (gaze) drawGaze(q, toS, w, h, now)
}

// ---------- Drawing ----------
function drawGaze(q, toS, w, h, now) {
  const X = gaze[0] * w, Y = gaze[1] * h
  if (view === 2) {
    const k = 4
    if (!heat) { heat = document.createElement('canvas'); heat.width = Math.ceil(w / k); heat.height = Math.ceil(h / k); hg = heat.getContext('2d') }
    hg.globalCompositeOperation = 'destination-out'; hg.fillStyle = 'rgba(0,0,0,.012)'; hg.fillRect(0, 0, heat.width, heat.height)
    hg.globalCompositeOperation = 'lighter'
    const R = 16, gr = hg.createRadialGradient(X / k, Y / k, 0, X / k, Y / k, R)
    gr.addColorStop(0, color + '30'); gr.addColorStop(1, color + '00')
    hg.fillStyle = gr; hg.fillRect(X / k - R, Y / k - R, 2 * R, 2 * R)
    g.drawImage(heat, 0, 0, w, h)
  }
  if (view === 1) {
    trail.push([X, Y, now]); while (trail.length && now - trail[0][2] > 1600) trail.shift()
    g.lineCap = g.lineJoin = 'round'
    for (let i = 1; i < trail.length; i++) {
      g.globalAlpha = i / trail.length; g.lineWidth = 1 + 5 * i / trail.length; g.strokeStyle = color
      g.beginPath(); g.moveTo(trail[i - 1][0], trail[i - 1][1]); g.lineTo(trail[i][0], trail[i][1]); g.stroke()
    }
    g.globalAlpha = 1
  }
  // Lines from each iris to the gaze point
  for (const e of q.eyes) {
    const [a, b] = toS(e), gr = g.createLinearGradient(a, b, X, Y)
    gr.addColorStop(0, color + 'ff'); gr.addColorStop(1, color + '55')
    g.strokeStyle = gr; g.lineWidth = 2.2; g.shadowBlur = 0
    g.beginPath(); g.moveTo(a, b); g.lineTo(X, Y); g.stroke()
    g.strokeStyle = color; g.lineWidth = 2; g.beginPath(); g.arc(a, b, Math.max(4, e.r * Math.max(w / v.videoWidth, h / v.videoHeight)), 0, 7); g.stroke()
  }
  // Gaze marker
  g.shadowColor = color; g.shadowBlur = 16; g.strokeStyle = color; g.fillStyle = color
  g.lineWidth = 3; g.beginPath(); g.arc(X, Y, 20, 0, 7); g.stroke()
  g.shadowBlur = 0; g.lineWidth = 2
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.beginPath(); g.moveTo(X + dx * 26, Y + dy * 26); g.lineTo(X + dx * 34, Y + dy * 34); g.stroke() }
  g.fillStyle = '#fff'; g.beginPath(); g.arc(X, Y, 4.5, 0, 7); g.fill()
}

// Magnified view of both eyes with the detected eyelids and irises
function drawEyes(P, mirror) {
  const ew = ec.clientWidth, eh = ec.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2)
  if (!ew) return
  if (ec.width !== Math.round(ew * dpr)) { ec.width = Math.round(ew * dpr); ec.height = Math.round(eh * dpr) }
  eg.setTransform(dpr, 0, 0, dpr, 0, 0); eg.fillStyle = '#000'; eg.fillRect(0, 0, ew, eh)
  if (!P) { eg.fillStyle = '#888'; eg.font = '12px system-ui'; eg.textAlign = 'center'; eg.fillText('No face', ew / 2, eh / 2 + 4); return }
  const xs = [33, 133, 362, 263].map(k => P[k].x), ys = [33, 133, 362, 263].map(k => P[k].y)
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = ys.reduce((a, b) => a + b) / 4
  const sw = (Math.max(...xs) - Math.min(...xs)) * 1.45, sh = sw * eh / ew, sx = cx - sw / 2, sy = cy - sh / 2
  eg.save()
  if (mirror) { eg.translate(ew, 0); eg.scale(-1, 1) }
  eg.drawImage(v, sx, sy, sw, sh, 0, 0, ew, eh)
  const m = p => [(p.x - sx) / sw * ew, (p.y - sy) / sh * eh], k = ew / sw
  eg.strokeStyle = '#ffffffa0'; eg.lineWidth = 1.2
  for (const ids of CONTOURS) { eg.beginPath(); ids.forEach((id, i) => eg[i ? 'lineTo' : 'moveTo'](...m(P[id]))); eg.closePath(); eg.stroke() }
  for (const id of IRIS) {
    const [x, y] = m(P[id]), r = Math.hypot(P[id + 1].x - P[id].x, P[id + 1].y - P[id].y) * k
    eg.strokeStyle = color; eg.lineWidth = 2; eg.beginPath(); eg.arc(x, y, r, 0, 7); eg.stroke()
    eg.fillStyle = color; eg.beginPath(); eg.arc(x, y, 2.2, 0, 7); eg.fill()
  }
  eg.restore()
}
