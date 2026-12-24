import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'vite'
import { defaults } from '../src/types.ts'

// Load the renderer via a build that also imports MediaPipe's tessellation table.
const output = await build({
  configFile: false,
  logLevel: 'error',
  build: { write: false, lib: { entry: 'src/render.ts', formats: ['es'] } },
})
const { draw } = await import(
  'data:text/javascript;base64,' + Buffer.from(output[0].output[0].code).toString('base64')
)
function strokes(mirror, vertical, ray, screen, single) {
  const lines = []
  const ctx = {
    save() {},
    restore() {},
    scale() {},
    translate() {},
    drawImage() {},
    beginPath() {},
    stroke() {},
    moveTo(x, y) {
      lines.push([x, y])
    },
    lineTo(x, y) {
      lines.at(-1).push(x, y)
    },
  }
  const canvas = { style: {}, getContext: () => ctx }
  const eyes = [{ i: { x: 300, y: 220 } }, { i: { x: 360, y: 230 } }]
  const track = { q: { eyes, single, visible: single === undefined ? eyes : [eyes[single]] }, ray }
  draw(
    canvas,
    { width: 640, height: 480 },
    track,
    [],
    mirror,
    { ...defaults, pointer: 'Lines', format: vertical ? 'Crop' : 'Original' },
    screen
  )
  return { lines, width: canvas.width, height: canvas.height }
}
test('mirroring flips origins and directions exactly once', () => {
  const ray = { x: 0.25, y: 0 }
  assert.deepEqual(strokes(false, false, ray).lines, [
    [300, 220, 640, 220],
    [360, 230, 640, 230],
  ])
  assert.deepEqual(strokes(true, false, ray).lines, [
    [340, 220, 0, 220],
    [280, 230, 0, 230],
  ])
})
test('9:16 crop and screen convergence preserve actual iris anchors', () => {
  const a = strokes(false, true, { x: 0.2, y: 0 }, { x: 0.5, y: 0.5 })
  assert.equal(a.width * 16, a.height * 9)
  assert.deepEqual(a.lines, [
    [115, 220, 135, 240],
    [175, 230, 135, 240],
  ])
})
test('suppressed or unprojectable measurements draw no rays', () => {
  assert.equal(strokes(false, false, undefined).lines.length, 0)
  assert.equal(strokes(false, false, { x: 0, y: 0 }).lines.length, 0)
})
import { framing } from '../src/framing.ts'
test('9:16 fit letterboxes instead of clipping and rejects taps outside the image', () => {
  for (const format of ['Original', 'Fit', 'Crop']) {
    for (const mirror of [false, true]) {
      const f = framing(640, 480, format, mirror)
      const mapped = f.map({ x: 375, y: 255 })
      const p = f.source(mapped.x / f.w, mapped.y / f.h)
      assert.ok(Math.abs(p.x - 375 / 640) < 1e-6 && Math.abs(p.y - 255 / 480) < 1e-6)
      if (format === 'Fit') {
        assert.equal(f.source(0.5, 0.1), undefined)
        assert.deepEqual([f.w, f.h, f.dx, f.dy], [720, 1280, 0, 370])
      }
    }
  }
})
test('a side view draws only from the measured eye, including in a mirrored preview', () => {
  const ray = { x: 0.7, y: 0 }
  assert.deepEqual(strokes(false, false, ray, undefined, 0).lines, [[300, 220, 640, 220]])
  assert.deepEqual(strokes(true, false, ray, undefined, 1).lines, [[280, 230, 0, 230]])
})
