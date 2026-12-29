import test from 'node:test'
import assert from 'node:assert/strict'
import { Report, summarize, nearest, density, reportCsv, sampleLimit } from '../src/report.ts'
import { EventDetector } from '../src/events.ts'

const measurement = {
  head: { yaw: Math.PI / 4, pitch: 0 },
  quality: 0.81,
  relativeTurn: { x: 0, y: 0 },
  blinks: [0, 0],
  eyes: [{ ear: 0.3 }, { ear: 0.3 }],
}
const vector = (a) => ({ x: Math.sin(a), y: 0, z: Math.cos(a) })
const track = {
  q: measurement,
  ray: { x: 1, y: 0 },
  vector: vector(Math.PI / 6),
  events: { phase: 'Fixation', detected: [] },
}

test('multi-frame saccades and lingering blink notifications count once', () => {
  const detector = new EventDetector()
  const report = new Report()
  function add(time, x, closed = false) {
    const q = closed ? { ...measurement, blinks: [1, 1] } : measurement
    report.add(time, {
      ...track,
      q,
      ray: closed ? undefined : track.ray,
      events: detector.observe(time, q, vector(x)),
    })
  }
  add(0, 0)
  add(33, 0.2)
  add(66, 0.4)
  add(99, 0.4, true)
  add(132, 0.4, true)
  add(165, 0.4)
  add(198, 0.4)
  assert.deepEqual(summarize(report.rows), {
    tracked: 5,
    blinks: 1,
    saccades: 1,
    longest: 66,
    events: [1, 3, 5],
  })
  assert.equal(report.rows[3].phase, 'Blink')
})

test('source clock, selection boundaries, dropouts and irregular frame gaps', () => {
  const report = new Report()
  for (const time of [200, 220, 330, 390, 710, 780]) report.add(time, track, undefined, time === 330)
  report.add(800)
  report.add(888, track)
  assert.equal(report.rows[0].time, 200)
  assert.equal(summarize(report.rows).longest, 70)
  assert.deepEqual(summarize(report.rows).events, [2, 6, 7])
  assert.equal(nearest(report.rows, -10), 0)
  assert.equal(nearest(report.rows, 320), 2)
  assert.equal(nearest(report.rows, 410), 3)
  assert.equal(nearest(report.rows, 9999), 7)
  assert.equal(density(report), undefined)
})

test('screen density includes edge coordinates and discards off-screen or untracked samples', () => {
  const report = new Report()
  report.viewport = { width: 400, height: 800 }
  for (const x of [0, 0, 1, -0.01, 1.01, NaN])
    report.add(400 + report.rows.length * 20, track, { x, y: 1 })
  report.add(550, undefined, { x: 0, y: 1 })
  const grid = density(report)
  assert.equal(grid.count, 3)
  assert.equal(grid.peak, 2)
  assert.equal(grid.width, 16)
  assert.equal(grid.cells.at(-1), 1)
  assert.equal(grid.cells.at(-16), 2)
  assert.equal(report.rows[0].time, 0)
  assert.equal(report.rows.at(-1).time, 150)
})

test('CSV separates absent estimates from numerical zeros and omits raw data', () => {
  const report = new Report()
  report.add(125, track)
  report.add(165)
  report.add(200, {
    ...track,
    ray: undefined,
    events: { phase: 'Settling', detected: ['Blink', 'Nod'] },
  })
  const [header, valid, lost, rejected] = reportCsv(report.rows).trim().split('\r\n')
  assert.equal(header.split(',').length, 12)
  assert.equal(valid, '125,1,30,0,45,0,0.81,Fixation,,,,0')
  assert.equal(lost, '165,0,,,,,,No face,,,,0')
  assert.equal(rejected, '200,0,,,45,0,0.81,Unavailable,Blink|Nod,,,0')
  report.rows.length = sampleLimit
  assert.throws(() => report.add(300, track), /limit/)
})
