import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { readFile } from 'node:fs/promises'
import { BlobSource, Input, ALL_FORMATS, EncodedPacketSink } from 'mediabunny'
const server = process.env.URL
  ? null
  : await preview({ preview: { port: 5219, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-video-capture=/tmp/iris-test.y4m',
  ],
})
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    ignoreHTTPSErrors: !!process.env.TEST_TOKEN,
  })
  page.setDefaultTimeout(30000)
  if (process.env.WEBM) {
    // Exercise real WebM encoders on a browser that also advertises AVC.
    await page.addInitScript(() => {
      const canRecord = MediaRecorder.isTypeSupported.bind(MediaRecorder)
      MediaRecorder.isTypeSupported = (type) => !type.includes('mp4') && canRecord(type)
      const canEncode = VideoEncoder.isConfigSupported.bind(VideoEncoder)
      VideoEncoder.isConfigSupported = (config) =>
        config.codec.startsWith('avc')
          ? Promise.resolve({ supported: false, config })
          : canEncode(config)
    })
  }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && m.text().includes('Retrying')))
      console.log(m.text().slice(0, 160))
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const shot = (name) => page.screenshot({ path: '/tmp/iris-' + name + '.png' })
  await page.goto(process.env.URL || 'http://127.0.0.1:5219/')
  await shot('home')
  await click('Tracking settings')
  await page.getByLabel('Scene targets').check()
  if (process.env.TEST_TOKEN) {
    await page.getByLabel('Laptop inference').check()
    await page.getByLabel('Pairing code').fill(process.env.TEST_TOKEN)
  }
  await click('Debug')
  await click('Done')
  await page.locator('input[type=file]').setInputFiles(process.env.CLIP || '/tmp/iris-test.webm')
  const info = async () => page.locator('body').innerText()
  await page.waitForTimeout(3600)
  console.log(await info())
  await shot('preview')
  await page.getByText('Eyes detected', { exact: false }).first().waitFor()
  assert.match(await info(), /ONNX/)
  await click('Next frame')
  await page.getByText(/Frame 2$/).waitFor()
  await click('Previous frame')
  await page.getByText(/Frame 1$/).waitFor()
  await click('Tracking settings')
  await click('Lines')
  await click('Done')
  await page.waitForTimeout(700)
  const png = page.waitForEvent('download')
  await click('Screenshot')
  assert.match((await png).suggestedFilename(), /png$/)
  const seek = async (time) =>
    page.getByLabel('Seek', { exact: true }).evaluate((input, time) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(time))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, time)
  await seek(3.5)
  await page.getByText(/2 faces · tap to select/).waitFor()
  await click('Tracking settings')
  await page.getByLabel('Format').selectOption('Fit')
  await page.getByLabel('Mirror').selectOption('On')
  await click('Done')
  await page.waitForFunction(() => document.querySelector('canvas').width === 720)
  const canvas = page.getByLabel('Processed camera preview')
  const rect = await canvas.boundingBox()
  await page.mouse.click(rect.x + rect.width * 0.5, rect.y + rect.height * 0.16)
  assert.doesNotMatch(await info(), /Face selected/)
  await page.mouse.click(rect.x + rect.width * 0.25, rect.y + rect.height * 0.44)
  await page.getByText(/Selected · 2 faces/).waitFor()
  await shot('selected')
  await click('Tracking settings')
  await page.getByLabel('Format').selectOption('Original')
  await page.getByLabel('Mirror').selectOption('Auto')
  await click('Done')
  await seek(0)
  await page.getByText(/Frame 1$/).waitFor()
  await click('Play')
  await page.waitForTimeout(1200)
  console.log('Playback', await info())
  await click('Pause')
  await click('Export')
  const down = page.getByRole('button', { name: /Download/ })
  await down.waitFor({ timeout: 90000 })
  const event = page.waitForEvent('download')
  await down.click()
  const file = await event
  const path = '/tmp/' + file.suggestedFilename()
  await file.saveAs(path)
  if (process.env.WEBM) assert.match(path, /webm$/)
  const track = await new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(new Blob([await readFile(path)])),
  }).getPrimaryVideoTrack()
  const times = []
  for await (const p of new EncodedPacketSink(track).packets()) times.push(p.timestamp)
  times.sort((a, b) => a - b)
  console.log('Export', path, track.displayWidth, track.displayHeight, times.length, times.at(-1))
  assert.equal(times.length, 48)
  times.forEach((t, i) => assert.ok(Math.abs(t - i / 12) < 0.003))
  // Red overlay should disappear on blank and underexposed source frames.
  if (process.env.PYTHON) {
    const { execFileSync } = await import('node:child_process')
    console.log(execFileSync(process.env.PYTHON, ['tests/export.py', path], { encoding: 'utf8' }))
  }
  await click('Stop')
  await click('Tracking settings')
  await page.getByLabel('Scene targets').uncheck()
  await page.getByLabel('Multiple faces').check()
  await page.getByLabel('Format').selectOption('Crop')
  await page.getByLabel('Performance').selectOption('Lite')
  await click('Done')
  await click('Start camera')
  await page.getByRole('button', { name: 'Record', exact: true }).waitFor()
  await page.getByText('Eyes detected', { exact: false }).first().waitFor()
  await page.waitForTimeout(1500)
  await shot('camera')
  console.log('Browser test camera', await info())
  await click('Tracking settings')
  await click('Set neutral')
  await page.getByText('Relative to neutral').waitFor({ timeout: 9000 })
  await click('Tracking settings')
  await click('Clear neutral')
  await click('Calibrate')
  await click('5 points · Quick')
  await click('Cancel')
  await click('Record')
  await page.waitForTimeout(900)
  await click('Pause or resume recording')
  await click('Pause or resume recording')
  await page.waitForTimeout(600)
  await click('Stop recording')
  await page.waitForTimeout(500)
  const live = page.waitForEvent('download')
  await down.click()
  const recording = await live
  const livePath = '/tmp/' + recording.suggestedFilename()
  await recording.saveAs(livePath)
  if (process.env.WEBM) assert.match(livePath, /webm$/)
  const liveTrack = await new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(new Blob([await readFile(livePath)])),
  }).getPrimaryVideoTrack()
  console.log('Camera recording', livePath, liveTrack.displayWidth, liveTrack.displayHeight)
  assert.equal(liveTrack.displayWidth * 16, liveTrack.displayHeight * 9)
  await click('Stop')
  await page.setViewportSize({ width: 800, height: 380 })
  await shot('landscape')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server?.httpServer.close()
}
