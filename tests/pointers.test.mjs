import test from 'node:test'
import assert from 'node:assert/strict'
import { stableTarget, Calibration } from '../src/calibration.ts'
import { Stabilizer } from '../src/smoothing.ts'
import { boundary, hasDirection, pictureBounds, pointers } from '../src/pointers.ts'
import { defaults } from '../src/types.ts'

test('small diagonal changes preserve slope and confirmed jumps arrive together', () => {
  const s = new Stabilizer()
  s.update({ x: 0, y: 0 }, 0)
  const p = s.update({ x: 0.08, y: 0.02 }, 33)
  assert.ok(p.x > 0 && p.x < 0.08)
  assert.ok(Math.abs(p.x - 4 * p.y) < 1e-9)
  const next = { x: -0.6, y: 0.3 }
  assert.deepEqual(s.update(next, 66, 0.46, true), next)
  assert.equal(s.update({ x: NaN, y: 0.1 }, 99), undefined)
  assert.deepEqual(s.update({ x: 0.3, y: 0.8 }, 132), { x: 0.3, y: 0.8 })
})

test('steady reduces hold noise, quick favors response, low confidence damps jitter', () => {
  const noise = (mode, quality = 1) => {
    const s = new Stabilizer()
    let sum = 0
    s.update({ x: 0.3, y: 0.1 }, 0)
    for (let i = 1; i <= 60; i++) {
      const p = s.update(
        { x: 0.3, y: 0.1 + (i % 2 ? 0.014 : -0.014) },
        i * 33,
        0.46,
        false,
        mode,
        quality
      )
      sum += Math.abs(p.y - 0.1)
    }
    return sum / 60
  }
  assert.ok(noise('Steady') < noise('Balanced'))
  assert.ok(noise('Balanced') < noise('Quick'))
  assert.ok(noise('Balanced', 0.45) < noise('Balanced'))
})

test('weak near-axis directions do not start an unstable pointer', () => {
  assert.equal(hasDirection({ x: 0.024, y: 0 }, 1, false), false)
  assert.equal(hasDirection({ x: 0.024, y: 0 }, 1, true), true)
  assert.equal(hasDirection({ x: 0.024, y: 0 }, 0.45, true), false)
  assert.equal(hasDirection(undefined, 1, true), false)
})

test('directional markers end at the picture boundary in portrait fit', () => {
  const b = pictureBounds(720, 1280, 0, 437.5)
  assert.deepEqual(boundary({ x: 360, y: 640 }, { x: 0, y: 1 }, b), { x: 360, y: 842.5 })
  assert.deepEqual(boundary({ x: 360, y: 640 }, { x: 0, y: -1 }, b), { x: 360, y: 437.5 })
  assert.deepEqual(pictureBounds(720, 1280, -600, 0), { x: 0, y: 0, w: 720, h: 1280 })
})

test('screen calibration draws one shared ring and never clamps an outside target', () => {
  const arcs = [],
    lines = []
  const ctx = {
    beginPath() {},
    stroke() {},
    fill() {},
    moveTo() {},
    lineTo(x, y) {
      lines.push([x, y])
    },
    arc(x, y, r) {
      arcs.push([x, y, r])
    },
  }
  const b = pictureBounds(640, 480, 0, 0)
  const origins = [
    { x: 240, y: 200 },
    { x: 340, y: 200 },
  ]
  pointers(ctx, origins, { x: 0.2, y: 0 }, { x: 450, y: 300 }, b, defaults, 1)
  assert.deepEqual(lines, [
    [450, 300],
    [450, 300],
  ])
  assert.equal(arcs.length, 2)
  assert.deepEqual(arcs[0], [450, 300, 11])
  arcs.length = 0
  pointers(ctx, origins, { x: 0.2, y: 0 }, { x: 450, y: 580 }, b, defaults, 1)
  assert.equal(arcs.length, 0)
})

test('calibration excludes stray samples and repeats an unstable dot', () => {
  const good = [0.05, 0.2, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.1]
  const stray = [-0.5, ...good.slice(1)]
  assert.deepEqual(stableTarget([...Array(7).fill(good), stray]), good)
  assert.equal(stableTarget([...Array(5).fill(good), ...Array(5).fill(stray)]), undefined)
  const c = new Calibration(5, 390, 844)
  const track = (x) => ({
    raw: { x, y: 0.2 },
    ray: { x, y: 0.2 },
    q: { x: 0, y: 0, bx: 0, by: 0, head: { yaw: 0, pitch: 0 }, nx: 0.5, ny: 0.5, size: 0.1 },
    others: [],
  })
  for (let i = 0; i <= 15; i++) c.collect(track(i % 2 ? -0.5 : 0.05), 100 + i * 100)
  assert.equal(c.rows.length, 0)
  assert.match(c.hint, /steady/)
  for (let i = 1; i <= 15; i++) c.collect(track(0.05), 1600 + i * 100)
  assert.equal(c.rows.length, 1)
  assert.equal(c.retry, false)
})
