import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Tracker } from '../src/gaze.ts'
import { direction } from '../src/motion.ts'

const server = await preview({ preview: { port: 5224, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:5224/')
  const init = await page.evaluate(async () => {
    const worker = new Worker('./worker.js')
    window.ask = (message, transfer = []) =>
      new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data))
        worker.onerror = reject
        worker.postMessage(message, transfer)
      })
    return window.ask({ init: { still: false, lite: false, scene: false, multi: false, gpu: false } })
  })
  assert.match(init.engine, /ONNX/)
  const tracker = new Tracker()
  const samples = []
  const issues = {}
  for (let i = 0; i < 842; i += 3) {
    const jpg = await readFile(process.argv[2] + '/' + i + '.jpg', 'base64')
    const time = (i / 3) * 100
    const { faces } = await page.evaluate(
      async ({ jpg, time }) => {
        const frame = await createImageBitmap(
          await (await fetch('data:image/jpeg;base64,' + jpg)).blob()
        )
        return window.ask({ frame, time, scene: false }, [frame])
      },
      { jpg, time }
    )
    const t = tracker.track(faces, 640, 480, time)
    samples.push(t)
    const status = t?.ray ? 'tracked' : t?.problem || 'missing'
    issues[status] = (issues[status] || 0) + 1
  }
  console.log(init.engine, issues)
  const at = (i) => samples[i / 3]
  for (const [i, sign] of [
    [54, 1],
    [81, -1],
    [216, -1],
    [252, 1],
    [291, -1],
    [360, -1],
    [378, 1],
  ]) {
    assert.ok(at(i)?.ray?.x * sign > 0.2, 'Side glance at ' + i)
  }
  for (const [i, sign] of [
    [432, -1],
    [486, 1],
  ]) {
    assert.ok(at(i)?.q.head.yaw * sign > 0.24 && at(i).ray, 'Head turn at ' + i)
  }
  for (const [i, eyes, head] of [
    [51, 'Right', 'Steady'],
    [75, 'Left', 'Steady'],
    [414, 'Steady', 'Left'],
    [477, 'Steady', 'Right'],
  ]) {
    const m = at(i).movement
    assert.equal(direction(m.eyes, 0.045, false).label, eyes)
    assert.equal(direction(m.turn, 0.065, false).label, head)
    assert.equal(direction(m.travel, 0.06, false).label, 'Steady')
  }
  assert.ok(!at(132)?.ray && !at(135)?.ray, 'Near-closed eye suppression')
  assert.ok(at(141)?.ray, 'Reacquired after opening eyes')
  assert.ok(issues.tracked >= 275)
  assert.ok((issues['Low confidence · reacquiring'] || 0) <= 1)
} finally {
  await browser.close()
  server.httpServer.close()
}
