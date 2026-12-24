import test from 'node:test'
import assert from 'node:assert/strict'
import { Tracker } from '../src/gaze.ts'
import { measure } from '../src/eyes.ts'
import { describe, reversals } from '../src/events.ts'

// Synthetic face matching tests/geometry.test.mjs, with optional head pitch.
function sample(dx = 0, dy = 0, yaw = 0, pitch = 0) {
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }))
  for (const [center, ids, id] of [
    [0.4, [33, 133, 144, 145, 153, 160, 159, 158], 468],
    [0.6, [362, 263, 373, 374, 380, 387, 386, 385], 473],
  ]) {
    ids.forEach((k, j) => {
      p[k] = {
        x: center + (j === 0 ? -0.05 : j === 1 ? 0.05 : 0),
        y: 0.5 + (j < 2 ? 0 : j < 5 ? 0.015 : -0.015),
      }
    })
    ;[
      [0, 0],
      [0.017, 0],
      [0, -0.017],
      [-0.017, 0],
      [0, 0.017],
    ].forEach(([x, y], k) => {
      p[id + k] = { x: center + dx + x, y: 0.5 + dy + y }
    })
  }
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch)
  // Yaw about y, then pitch about x. Columns are orthonormal.
  const m = [c, 0, -s, 0, -s * sp, cp, -c * sp, 0, s * cp, -sp, c * cp, 0, 0, 0, 0, 1]
  return { p, m, shapes: {}, light: 120, contrast: 30 }
}
const closed = (right, left) => ({
  ...sample(),
  shapes: { eyeBlinkRight: right ? 0.95 : 0.02, eyeBlinkLeft: left ? 0.95 : 0.02 },
})
// Feed frames at a fixed interval and return the last track.
function run(tracker, frames, start = 0, dt = 33) {
  let t
  frames.forEach((f, k) => (t = tracker.track([f], 640, 640, start + k * dt)))
  return t
}
const repeat = (n, f) => Array.from({ length: n }, (_, k) => f(k))

test('iris center averages the rim but keeps the landmark when the ring is distorted', () => {
  const f = sample()
  f.p[469].x += 0.004 // one rim point shifted
  const shifted = measure(f, 1000, 1000).eyes[0].i.x
  assert.ok(Math.abs(shifted - 400.5) < 1e-6, 'a quarter of the rim midpoint shift reaches the center')
  f.p[469].x += 0.02
  assert.equal(measure(f, 1000, 1000).eyes[0].i.x, 400, 'a distorted rim is ignored')
})

test('a short closure of both eyes is one blink, a long one is a closure', () => {
  const t = new Tracker()
  run(
    t,
    repeat(5, () => sample())
  )
  const during = run(
    t,
    repeat(4, () => closed(1, 1)),
    165
  )
  assert.equal(during.events.phase, 'Blink')
  assert.equal(during.ray, undefined, 'a blink still clears the pointer')
  const after = run(t, [sample()], 297)
  assert.equal(after.events.blinks, 1)
  assert.equal(after.events.last.kind, 'Blink')
  const long = run(
    t,
    repeat(22, () => closed(1, 1)),
    330
  )
  assert.equal(long.events.phase, 'Eyes closed')
  const reopened = run(t, [sample()], 330 + 22 * 33)
  assert.equal(reopened.events.blinks, 1, 'a closure is not counted as a blink')
  assert.equal(reopened.events.last.kind, 'Closure')
  assert.match(describe(reopened.events.last, false), /Eyes closed 0\.7 s/)
})

test('a wink names the subject eye and never mirrors', () => {
  for (const [right, left, kind] of [
    [1, 0, 'Right wink'],
    [0, 1, 'Left wink'],
  ]) {
    const t = new Tracker()
    run(
      t,
      repeat(4, () => sample())
    )
    run(
      t,
      repeat(7, () => closed(right, left)),
      132
    )
    const e = run(t, [sample()], 132 + 7 * 33).events
    assert.equal(e.last.kind, kind)
    assert.equal(e.winks, 1)
    assert.equal(e.blinks, 0)
    assert.equal(describe(e.last, true), kind)
  }
  // A one-frame flicker of one eye is too short for a wink.
  const t = new Tracker()
  run(
    t,
    repeat(4, () => sample())
  )
  run(t, [closed(1, 0)], 132)
  assert.equal(run(t, [sample()], 165).events.winks, 0)
})

test('a blink that starts as one eye closing still counts once as a blink', () => {
  const t = new Tracker()
  run(
    t,
    repeat(4, () => sample())
  )
  run(t, [closed(1, 0), closed(1, 1), closed(1, 1), closed(0, 1)], 132)
  const e = run(t, [sample()], 264).events
  assert.equal(e.blinks, 1)
  assert.equal(e.winks, 0)
})

test('a hold becomes a fixation and small jitter does not create saccades', () => {
  const t = new Tracker()
  const e = run(
    t,
    repeat(20, (k) => sample(0.0006 * Math.sin(k * 2.1), 0.0004 * Math.cos(k * 1.7)))
  ).events
  assert.equal(e.phase, 'Fixation')
  assert.ok(e.fixation >= 500)
  assert.equal(e.saccades, 0)
})

test('a corroborated jump is a saccade with amplitude and direction, then a new fixation', () => {
  for (const sign of [1, -1]) {
    const t = new Tracker()
    run(
      t,
      repeat(8, () => sample())
    )
    const jump = run(t, [sample(sign * 0.03)], 264)
    assert.equal(jump.events.phase, 'Saccade')
    assert.equal(jump.events.saccades, 1)
    const { last } = jump.events
    assert.ok(last.amplitude > 10)
    assert.equal(Math.sign(last.vector.x), sign)
    assert.match(describe(last, false), sign > 0 ? /right$/ : /left$/)
    assert.match(describe(last, true), sign > 0 ? /left$/ : /right$/)
    const hold = run(
      t,
      repeat(8, () => sample(sign * 0.03)),
      297
    )
    assert.equal(hold.events.phase, 'Fixation')
    assert.equal(hold.events.saccades, 1)
  }
})

test('a slow steady sweep is pursuit, not a saccade', () => {
  const t = new Tracker()
  const e = run(
    t,
    repeat(24, (k) => sample(0.0007 * k))
  ).events
  assert.equal(e.phase, 'Pursuit')
  assert.equal(e.saccades, 0)
  assert.equal(e.last.kind, 'Pursuit')
  assert.ok(e.last.vector.x > 0)
})

test('repeated pitch is a nod, repeated yaw is a shake, one turn is neither', () => {
  const swing = [0, 0.05, 0.1, 0.05, 0, 0.05, 0.1, 0.05, 0]
  const nod = run(
    new Tracker(),
    swing.map((v) => sample(0, 0, 0, v)),
    0,
    100
  ).events
  assert.equal(nod.last?.kind, 'Nod')
  const shake = run(
    new Tracker(),
    swing.map((v) => sample(0, 0, v)),
    0,
    100
  ).events
  assert.equal(shake.last?.kind, 'Shake')
  const turn = run(
    new Tracker(),
    [0, 0.05, 0.1, 0.15, 0.2, 0.2, 0.2].map((v) => sample(0, 0, v)),
    0,
    100
  ).events
  assert.notEqual(turn.last?.kind, 'Shake')
  assert.equal(reversals([0, 0.1, 0, 0.1], 0.05).count, 2)
  assert.equal(reversals([0, 0.02, 0, 0.02], 0.05).count, 0)
})

test('blink rate appears after ten seconds and seeking backward restarts the history', () => {
  const t = new Tracker()
  let ms = 0
  for (let b = 0; b < 4; b++) {
    for (let k = 0; k < 75; k++, ms += 40) t.track([sample()], 640, 640, ms)
    for (let k = 0; k < 4; k++, ms += 40) t.track([closed(1, 1)], 640, 640, ms)
  }
  const e = t.track([sample()], 640, 640, ms).events
  assert.equal(e.blinks, 4)
  assert.ok(e.rate > 15 && e.rate < 22, 'four blinks in about 12.6 s is about 19/min')
  const back = t.track([sample()], 640, 640, 100).events
  assert.equal(back.blinks, 0)
  assert.equal(back.rate, undefined)
})

test('losing the face keeps counts, a reset clears them', () => {
  const t = new Tracker()
  run(
    t,
    repeat(4, () => sample())
  )
  run(
    t,
    repeat(4, () => closed(1, 1)),
    132
  )
  run(t, [sample()], 264)
  assert.equal(t.track([], 640, 640, 300), undefined)
  assert.equal(t.track([sample()], 640, 640, 400).events.blinks, 1)
  t.reset()
  assert.equal(t.track([sample()], 640, 640, 500).events.blinks, 0)
})
