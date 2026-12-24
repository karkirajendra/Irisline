import test from 'node:test'
import assert from 'node:assert/strict'
import { measure } from '../src/eyes.ts'
import { Tracker } from '../src/gaze.ts'
import { edge, pose, fromIntel, project } from '../src/pose.ts'
import { fit, predict, validate, moved, Calibration } from '../src/calibration.ts'
import { hit } from '../src/scene.ts'
import { Stabilizer } from '../src/smoothing.ts'

function sample(dx = 0, dy = 0, yaw = 0) {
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
    s = Math.sin(yaw)
  return {
    p,
    m: [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1],
    shapes: {},
    light: 120,
    contrast: 30,
  }
}
for (const [x, y] of [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [-1, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
]) {
  test('eye-only motion ' + [x, y], () => {
    const t = new Tracker().track([sample(0.01 * x, 0.005 * y)], 640, 640, 1)
    assert.ok(t.ray)
    if (x) assert.equal(Math.sign(t.ray.x), x)
    if (y) assert.equal(Math.sign(t.ray.y), y)
    assert.equal(t.q.eyes[0].i.x, (0.4 + 0.01 * x) * 640)
    const end = edge(t.q.center, t.ray, 640, 640)
    assert.ok(Math.min(end.x, end.y, 640 - end.x, 640 - end.y) < 1e-6)
  })
}
test('rotated head with compensating eye displacement', () => {
  const f = sample((-Math.tan(0.2) * 0.1) / 1.9, 0, 0.2)
  assert.ok(Math.abs(pose(f.m).yaw - 0.2) < 1e-6)
  const t = new Tracker().track([f], 500, 500, 1)
  assert.ok(Math.abs(t.vector.x) < 1e-5)
  assert.ok(Math.abs(t.ray.x) < 0.016)
})
test('Intel signed depth and off-axis projection', () => {
  const o = { x: 25, y: 120 }
  const v = fromIntel([0, 0, -1], o, 640, 480)
  assert.ok(v.z > 0)
  const d = project(o, v, 640, 480)
  assert.ok(Math.hypot(d.x, d.y) < 1e-7)
  assert.ok(project(o, fromIntel([0.25, 0, -1], o, 640, 480), 640, 480).x > 0)
})
test('blink, dim eye, occluded iris, loss and recovery', () => {
  const tracker = new Tracker()
  const good = () => tracker.track([sample(0.01)], 640, 640, 1)
  assert.ok(good().ray)
  for (const f of [
    { ...sample(), shapes: { eyeBlinkLeft: 0.98 } },
    { ...sample(), light: 10 },
    { ...sample(), contrast: 1 },
  ]) {
    assert.equal(tracker.track([f], 640, 640, 2).ray, undefined)
  }
  const f = sample()
  f.p[469].x = 0.9
  assert.ok(measure(f, 640, 640).problem)
  assert.equal(tracker.track([], 640, 640, 3), undefined)
  assert.ok(good().ray)
})
test('forward intersection rejects self and behind', () => {
  const b = { x: 3, y: 1, w: 1, h: 1 },
    o = { x: 1, y: 1.5 }
  assert.equal(hit(o, { x: 1, y: 0 }, b), 2)
  assert.equal(hit(o, { x: -1, y: 0 }, b), Infinity)
  assert.equal(hit({ x: 3.5, y: 1.2 }, { x: 1, y: 0 }, b), Infinity)
})
test('reject a single spike and accept sustained change', () => {
  const s = new Stabilizer()
  s.update({ x: 0, y: 0 }, 0)
  assert.equal(s.update({ x: 0.6, y: 0 }, 30), undefined)
  assert.ok(s.update({ x: 0.61, y: 0 }, 60).x > 0)
})
test('held-out pixel errors, serialization and movement gate', () => {
  const rows = [
    [0.5, 0.5],
    [0, 0],
    [1, 1],
    [0, 1],
    [1, 0],
  ].map(([x, y]) => ({ f: [x, y, 0, 0, 0, 0, 0, 0, 0, 0, 1], x, y }))
  const m = JSON.parse(JSON.stringify(fit(rows)))
  const f = rows[0].f
  assert.ok(Math.abs(predict(m, f).x - 0.5) < 1e-7)
  assert.ok(Math.abs(validate(m, [{ f, x: 0.6, y: 0.6 }], 300, 400) - 50) < 1e-6)
  assert.ok(moved(f, [...f.slice(0, 10), 2]))
  for (const n of [5, 9]) {
    const c = new Calibration(n, 300, 400)
    assert.equal(c.points.length, n + 4)
    assert.equal(new Set(c.points.map(String)).size, n + 4)
  }
})

import { faceAt, Selection, Neutral } from '../src/subject.ts'
import { checkMotion } from '../src/calibration.ts'
test('subject selection ignores nearby strangers and recovers a selected face', () => {
  const left = sample(),
    right = sample()
  for (const p of left.p) p.x -= 0.24
  for (const p of right.p) p.x += 0.24
  const t = new Tracker()
  const pick = faceAt([left, right], { x: 0.73, y: 0.5 })
  assert.equal(pick, right.p[1])
  assert.equal(faceAt([left, right], { x: 0.5, y: 0.2 }), undefined)
  t.reset(pick)
  assert.equal(t.track([left, right], 500, 500, 1).q.nx, 0.74)
  assert.equal(t.track([left], 500, 500, 2), undefined)
  assert.equal(t.track([], 500, 500, 3), undefined)
  assert.equal(t.track([right, left], 500, 500, 4).q.nx, 0.74)
})
test('selection replays at its timestamp after seek and export restart', () => {
  const cues = new Selection()
  const a = { x: 0.7, y: 0.5 },
    b = { x: 0.2, y: 0.5 }
  cues.pick(1, a)
  cues.pick(2, b)
  assert.equal(cues.at(0), undefined)
  assert.equal(cues.at(1).anchor, a)
  assert.equal(cues.at(1.5), undefined)
  assert.equal(cues.at(2).anchor, b)
  assert.equal(cues.at(0.5).anchor, undefined)
  assert.equal(cues.at(1).anchor, a)
})
test('neutral uses eight consecutive valid measurements after settling', () => {
  const n = new Neutral()
  n.start(0)
  for (let i = 0; i < 7; i++) n.collect({ x: 0.1, y: 0.1 }, 900 + 30 * i)
  n.collect(undefined, 1200)
  assert.equal(n.offset, undefined)
  for (let i = 0; i < 8; i++) n.collect({ x: 0.2, y: 0.4 }, 1300 + 30 * i)
  assert.deepEqual(n.relative({ x: 0.2, y: 0.4 }), { x: 0, y: 0 })
  assert.ok(n.relative({ x: 0.1, y: 0.4 }).x < 0)
  n.start(2000)
  assert.match(n.collect(undefined, 8000), /retry/)
  assert.equal(n.offset, undefined)
})
test('flat and collinear calibration trajectories are rejected', () => {
  const rows = new Calibration(5, 360, 720).points
    .slice(0, 5)
    .map(([x, y]) => ({ x, y, f: [-x * 0.18, y * 0.08] }))
  checkMotion(rows)
  assert.throws(() => checkMotion(rows.map((r) => ({ ...r, f: [0, 0] }))))
  assert.throws(() => checkMotion(rows.map((r) => ({ ...r, f: [r.x, 2 * r.x] }))))
})

test('enlarging a low-resolution detection cannot bypass the eye width gate', () => {
  const f = sample()
  const full = measure(f, 400, 400)
  assert.equal(full.problem, '')
  const small = measure({ ...f, sampleScale: 0.25 }, 400, 400)
  assert.ok(Math.abs(small.width - 10) < 1e-6)
  assert.match(small.problem, /move closer/)
  assert.equal(new Tracker().track([{ ...f, sampleScale: 0.25 }], 400, 400, 1).ray, undefined)
})

test('iris measurement uses both opposing rim pairs and rejects a collapsed ring', () => {
  const f = sample()
  f.p[470].y = 0.49
  f.p[472].y = 0.51
  const { eyes, problem } = measure(f, 1000, 1000)
  assert.equal(problem, '')
  assert.ok(Math.abs(eyes[0].rx - 17) < 1e-6)
  assert.ok(Math.abs(eyes[0].ry - 10) < 1e-6)
  f.p[470].y = f.p[472].y = 0.5
  assert.match(measure(f, 1000, 1000).problem, /confidence/)
})

test('quick glances, reversals and head turns stay responsive at phone frame rates', () => {
  for (const dt of [33, 100, 170]) {
    const tracker = new Tracker()
    let ms = 0
    for (const [dx, yaw, sign] of [
      [0, 0, 0],
      [0.031, 0, 1],
      [-0.031, 0, -1],
      [0, 0.7, 1],
      [0, -0.7, -1],
    ]) {
      const t = tracker.track([sample(dx, 0, yaw)], 640, 640, ms)
      assert.ok(t.ray)
      if (sign) assert.ok(sign * t.ray.x > 0.4)
      ms += dt
    }
  }
})
test('horizontal iris limits allow a corroborated side glance only', () => {
  for (const sign of [-1, 1]) {
    const f = sample(sign * 0.039)
    const t = new Tracker().track([f], 640, 640, 0)
    assert.ok(t.ray.x * sign > 0.45)
    f.p.splice(473, 5, ...sample().p.slice(473))
    assert.ok(measure(f, 640, 640).problem)
  }
})
test('a jump from the neural model alone stays suppressed', () => {
  const t = new Tracker()
  t.track([sample()], 640, 640, 0)
  const jump = { ...sample(), vector: [0.8, 0, -0.6] }
  assert.equal(t.track([jump], 640, 640, 100).ray, undefined)
  assert.ok(Math.abs(t.track([sample()], 640, 640, 200).ray.x) < 0.01)
})
test('side view uses only a resolvable near iris, resets on loss and respects a blink', () => {
  for (const sign of [-1, 1]) {
    const near = sign > 0 ? 0 : 1
    const f = sample(0, 0, sign * 0.83)
    const [a, b] = near === 0 ? [362, 263] : [33, 133]
    f.p[b].x = f.p[a].x + 0.012
    f.eyeStats = [
      { light: 0, contrast: 0 },
      { light: 0, contrast: 0 },
    ]
    f.eyeStats[near] = { light: 120, contrast: 24 }
    f.light = 0
    f.contrast = 0
    f.vector = [-sign, 0, 0]
    const tracker = new Tracker()
    const t = tracker.track([f], 640, 640, 0)
    assert.equal(t.q.single, near)
    assert.equal(t.q.visible.length, 1)
    assert.equal(t.q.center.x, f.p[468 + 5 * near].x * 640)
    assert.ok(t.ray.x * sign > 0.6)
    assert.equal(tracker.track([], 640, 640, 50), undefined)
    f.shapes[near === 0 ? 'eyeBlinkRight' : 'eyeBlinkLeft'] = 0.94
    assert.equal(tracker.track([f], 640, 640, 100).ray, undefined)
    f.shapes = {}
    f.eyeStats[near].contrast = 1
    assert.equal(tracker.track([f], 640, 640, 200).ray, undefined)
  }
})
test('a hidden eye straight ahead and a full profile both suppress the overlay', () => {
  const f = sample()
  f.p[263].x = f.p[362].x + 0.01
  assert.equal(new Tracker().track([f], 640, 640, 0).ray, undefined)
  assert.equal(new Tracker().track([sample(0, 0, 1.35)], 640, 640, 0).ray, undefined)
})

import { direction } from '../src/motion.ts'

function atX(x, scale = 1, dx = 0, yaw = 0) {
  const face = sample(dx, 0, yaw)
  for (const p of face.p) {
    p.x = x + (p.x - 0.5) * scale
    p.y = 0.5 + (p.y - 0.5) * scale
  }
  return face
}

test('moving subject remains selected when a different face enters its old position', () => {
  const t = new Tracker()
  t.reset({ x: 0.2, y: 0.5 })
  for (const [i, x] of [0.2, 0.29, 0.38, 0.47].entries())
    assert.ok(t.track([atX(x)], 800, 600, i * 100)?.ray)
  const projected = t.search(400, 800, 600)
  assert.ok(projected.center.x > 0.54)
  const next = t.track([atX(0.47), atX(0.56)], 800, 600, 400)
  assert.equal(next.q.nx, 0.56)
  assert.equal(next.changed, false)
  assert.equal(next.q.eyes[0].i.x, atX(0.56).p[468].x * 800)
  assert.ok(next.movement.travel.x > 0.25)
  assert.equal(t.track([atX(0.65, 0.4)], 800, 600, 500), undefined)
})
test('motion can direct a search after a short miss but never supplies a missing ray', () => {
  const t = new Tracker()
  t.reset({ x: 0.2, y: 0.5 })
  for (const [i, x] of [0.2, 0.29, 0.38].entries()) t.track([atX(x)], 800, 600, i * 100)
  assert.equal(t.track([], 800, 600, 300), undefined)
  assert.ok(t.search(400, 800, 600).center.x > 0.51)
  const hit = t.track([atX(0.56)], 800, 600, 400)
  assert.ok(hit?.ray)
  assert.equal(hit.movement, undefined)
  assert.equal(t.search(800, 800, 600).center, undefined)
  assert.equal(t.track([atX(0.82)], 800, 600, 800), undefined)
  t.reset()
  assert.deepEqual(t.search(900, 800, 600), { anchor: undefined })
})
test('iris motion, head turn and movement through the frame are separate measurements', () => {
  for (const [face, key] of [
    [atX(0.5, 1, 0.012), 'eyes'],
    [atX(0.5, 1, 0, 0.23), 'turn'],
    [atX(0.57, 1, 0, -Math.atan(0.07 / 0.866)), 'travel'],
  ]) {
    const t = new Tracker()
    assert.equal(t.track([atX(0.5)], 800, 600, 0).movement, undefined)
    const sample = t.track([face], 800, 600, 120)
    for (const [name, v] of Object.entries(sample.movement)) {
      assert.equal(direction(v, 0.04, false).label, key === name ? 'Right' : 'Steady')
      assert.equal(direction(v, 0.04, true).label, key === name ? 'Left' : 'Steady')
    }
    assert.equal(
      t.track([{ ...face, shapes: { eyeBlinkRight: 0.96 } }], 800, 600, 200).movement,
      undefined
    )
    assert.equal(t.track([face], 800, 600, 300).movement, undefined)
    assert.equal(t.track([face], 800, 600, 20).movement, undefined)
  }
  assert.equal(direction({ x: 1, y: -1 }, 0.1, true).label, 'Up left')
})
test('a selected subject with two equally plausible matches waits for an unambiguous frame', () => {
  const t = new Tracker()
  t.reset({ x: 0.5, y: 0.5 })
  assert.ok(t.track([atX(0.5)], 800, 600, 0).ray)
  assert.equal(t.track([atX(0.44), atX(0.56)], 800, 600, 100), undefined)
  assert.ok(t.track([atX(0.51)], 800, 600, 200).ray)
})

test('a moving crop requires the nose to corroborate a simultaneous head turn', () => {
  for (const turn of [false, true]) {
    const t = new Tracker()
    t.track([atX(0.4)], 800, 600, 0)
    const face = atX(0.5, 1, 0, 0.22)
    if (turn) face.p[1].x += 0.045
    const m = t.track([face], 800, 600, 150).movement
    assert.equal(direction(m.turn, 0.065, false).label, turn ? 'Right' : 'Steady')
    assert.equal(direction(m.travel, 0.06, false).label, 'Right')
  }
})
