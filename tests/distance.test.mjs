import test from 'node:test'
import assert from 'node:assert/strict'
import { RangeSearch, searchGrid, windowAt, restore } from '../src/range.ts'
import { level, Lens, lensInfo, quantize } from '../src/lens.ts'
import { project, rotate } from '../src/pose.ts'

test('distance search covers center and edges in landscape, portrait and small frames', () => {
  for (const [w, h] of [
    [1920, 1080],
    [1080, 1920],
    [480, 480],
    [854, 480],
  ]) {
    const grid = searchGrid(w, h)
    assert.deepEqual(grid[0], windowAt({ x: 0.5, y: 0.5 }, w, h, 560))
    assert.equal(new Set(grid.map((t) => JSON.stringify(t))).size, grid.length)
    for (const { x, y, side } of grid) assert.ok(x >= 0 && y >= 0 && x + side <= w && y + side <= h)
    for (let x = 0; x <= w; x += 32)
      for (let y = 0; y <= h; y += 32) {
        assert.ok(grid.some((t) => x >= t.x && x <= t.x + t.side && y >= t.y && y <= t.y + t.side))
      }
  }
  assert.deepEqual(windowAt({ x: 1, y: 0 }, 1080, 1920, 444), { x: 636, y: 0, side: 444 })
})

test('off-center crop preserves iris anchors and a lens-facing direction', () => {
  const face = {
    p: Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 })),
    m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  }
  face.p[468].x = 0.4
  face.p[473].x = 0.6
  const f = restore(face, { x: 1250, y: 90, side: 480 }, 1920, 1080)
  assert.equal(f.p[468].x * 1920, 1442)
  assert.equal(f.p[473].x * 1920, 1538)
  assert.equal(f.sampleScale, 1)
  const d = project({ x: 1490, y: 330 }, rotate(f.m, 0, 0), 1920, 1080)
  assert.ok(Math.hypot(d.x, d.y) < 1e-8)
  assert.equal(face.m[8], 0)
})

test('gravity guide handles both screen orientations and a phone lying flat', () => {
  assert.equal(level(0, 9.8, 0), 0)
  assert.equal(level(-9.8, 0, 90), 0)
  assert.equal(level(9.8, 0, 270), 0)
  assert.equal(level(4.9, 8.49, 0), 30)
  assert.equal(level(0, 0, 0), undefined)
  assert.equal(level(NaN, 8, 0), undefined)
})

test('lens requests keep zoom across focus changes and separate video constraints', async () => {
  const settings = { zoom: 1 }
  const caps = {
    zoom: { min: 1, max: 4, step: 0.25 },
    focusMode: ['manual', 'continuous'],
    focusDistance: { min: 0, max: 10, step: 0.1 },
  }
  const track = {
    readyState: 'live',
    getSettings: () => settings,
    getCapabilities: () => caps,
    getConstraints: () => ({ width: { ideal: 1920 } }),
    async applyConstraints(c) {
      assert.deepEqual(Object.keys(c), ['advanced'])
      Object.assign(settings, c.advanced[0])
      if (settings.focusMode === 'continuous') assert.ok(!('focusDistance' in c.advanced[0]))
    },
  }
  const lens = new Lens(track)
  await lens.auto()
  assert.equal(lensInfo(track).focus, 'continuous')
  await Promise.all([
    lens.apply({ zoom: quantize(caps.zoom, 2.2) }),
    lens.apply({ focusMode: 'manual', focusDistance: 2 }),
  ])
  assert.equal(settings.zoom, 2.25)
  assert.equal(settings.focusMode, 'manual')
  assert.equal(quantize(caps.zoom, 7), 4)
  await lens.auto()
  assert.equal(settings.zoom, 2.25)
  assert.equal(settings.focusMode, 'continuous')
})

test('unsupported lens controls are hidden and silently ignored settings are rejected', async () => {
  const track = {
    readyState: 'live',
    getSettings: () => ({}),
    getConstraints: () => ({}),
    async applyConstraints() {},
  }
  const lens = new Lens(track)
  assert.equal(lensInfo(track).zoomRange, undefined)
  assert.equal(lensInfo(track).focusRange, undefined)
  await lens.auto()
  await assert.rejects(lens.apply({ zoom: 2 }), /did not accept zoom/)
  await assert.rejects(lens.apply({ focusMode: 'manual' }), /did not accept focus mode/)
})

test('a missed distance crop immediately searches a wider area on the current frame', async () => {
  const frame = { width: 1920, height: 1080 }
  const small = { width: 960, height: 540 }
  const widths = []
  const tile = {
    getContext: () => ({
      drawImage(source) {
        assert.equal(source, frame)
      },
    }),
  }
  const saved = globalThis.document
  let search
  try {
    globalThis.document = { createElement: () => tile }
    search = new RangeSearch()
  } finally {
    if (saved === undefined) delete globalThis.document
    else globalThis.document = saved
  }
  const face = {
    p: Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 })),
    m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  }
  face.p[234].x = 0.4
  face.p[454].x = 0.6
  const run = async (image) => {
    widths.push(image.width)
    return { faces: image.width === 320 ? [] : [face], ms: 1 }
  }
  search.aim({ x: 0.5, y: 0.5 })
  await search.detect(frame, small, run, false, false, false)
  const result = await search.detect(frame, small, run, false, false, false)
  assert.deepEqual(widths, [444, 320, 512])
  assert.equal(result.faces[0].cropSide, 512)
  assert.equal(result.ms, 2)
})

test('every mode follows a small face in a native crop and Lite skips the empty-frame sweep', async () => {
  const frame = { width: 1280, height: 720 }
  const small = { width: 480, height: 270 }
  const tile = { getContext: () => ({ drawImage() {} }) }
  const saved = globalThis.document
  const make = () => {
    try {
      globalThis.document = { createElement: () => tile }
      return new RangeSearch()
    } finally {
      if (saved === undefined) delete globalThis.document
      else globalThis.document = saved
    }
  }
  // A distant face: 12% of the frame width, so its eyes shrink below the gate at 480 px.
  const face = {
    p: Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 })),
    m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  }
  face.p[234].x = 0.44
  face.p[454].x = 0.56
  const seen = []
  const run = async (image) => {
    seen.push(image.width)
    return { faces: [structuredClone(face)], ms: 1 }
  }
  const search = make()
  const first = await search.detect(frame, small, run, false, false, false)
  assert.equal(first.faces[0].sampleScale, 1, 'the crop keeps native pixels')
  seen.length = 0
  await search.detect(frame, small, run, false, false, false)
  assert.equal(seen.length, 1, 'a locked face costs one inference')
  assert.notEqual(seen[0], small.width)

  for (const [sweep, extra] of [
    [true, 1],
    [false, 0],
  ]) {
    const empty = make()
    const counts = []
    const none = async (image) => (counts.push(image.width), { faces: [], ms: 1 })
    await empty.detect(frame, small, none, false, false, false, undefined, () => false, undefined, sweep)
    assert.equal(counts.length, 1 + extra)
  }
})
