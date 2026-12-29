import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { port: 5222, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-video-capture=/tmp/iris-range.y4m',
  ],
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const body = () => page.locator('body').innerText()
  const pixels = () =>
    page.evaluate(() => {
      const c = document.querySelector('canvas')
      const rgb = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let n = 0,
        xMin = c.width,
        xMax = 0
      for (let j = 0; j < rgb.length; j += 4) {
        if (rgb[j] > 210 && rgb[j + 1] < 70 && rgb[j + 2] < 80) {
          const x = (j / 4) % c.width
          xMin = Math.min(x, xMin)
          xMax = Math.max(x, xMax)
          n++
        }
      }
      return { n, xMin, xMax }
    })
  const clip = async () => {
    await page.locator('input[type=file]').setInputFiles('/tmp/iris-range.webm')
    await page.getByText(/Frame 1$/).waitFor()
  }
  const seek = async (time) => {
    await page.getByLabel('Seek', { exact: true }).evaluate((input, time) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(time))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, time)
    await page.getByText(new RegExp('Frame ' + (1 + time * 10) + '$')).waitFor()
  }
  await page.goto('http://127.0.0.1:5222/')
  await clip()
  console.log('Auto', await body(), await pixels())
  // Auto also sweeps native-resolution tiles on paused video.
  assert.match(await body(), /Eyes detected/)
  assert.ok((await pixels()).n > 20)
  await seek(3.2)
  assert.match(await body(), /no face/)
  assert.equal((await pixels()).n, 0)
  await click('Stop')
  await click('Distance mode off')
  await clip()
  console.log('Distance', await body(), await pixels())
  await page.screenshot({ path: '/tmp/iris-distance.png' })
  assert.match(await body(), /Eyes detected/)
  assert.ok((await pixels()).n > 20)
  await seek(1.2)
  console.log('Off-axis', await body(), await pixels())
  assert.match(await body(), /Eyes detected/)
  assert.ok((await pixels()).n > 20)
  await seek(2.2)
  console.log('Tiny eyes', await body(), await pixels())
  assert.match(await body(), /Too few pixels/)
  assert.equal((await pixels()).n, 0)
  await seek(3.2)
  console.log('Blank', await body())
  assert.equal((await pixels()).n, 0)
  await click('Stop')
  await click('Start camera')
  await page
    .getByText(/Eyes detected/)
    .first()
    .waitFor()
  await click('Display mode')
  await click('Eyes')
  await page.getByLabel('Magnified eyes').waitFor()
  const preview = page.getByLabel('Processed camera preview')
  const box = await preview.boundingBox()
  // Tap the small portrait on the mirrored camera view.
  await preview.click({ position: { x: box.width * (1 - 1490 / 1920), y: (box.height * 330) / 1080 } })
  await page.waitForTimeout(900)
  await page.getByLabel('Magnified eyes').waitFor()
  assert.ok(
    await page.getByLabel('Magnified eyes').evaluate((c) => {
      const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      return [0, 240].every((start) => {
        let count = 0
        for (let y = 0; y < c.height; y++)
          for (let x = start; x < start + 240; x++) {
            const i = (y * c.width + x) * 4
            if (p[i] < 170 && p[i + 1] > 235 && p[i + 2] > 200) count++
          }
        return count > 50
      })
    })
  )
  console.log('Live mirrored crop', await body())
  await page.screenshot({ path: '/tmp/iris-eyes.png' })
  await click('Tracking settings')
  await page
    .getByText(/Focus /)
    .first()
    .waitFor()
  assert.match(await body(), /1920 × 1080 · Focus/)
  console.log('Camera resolution and settings passed')
  await click('Close settings')
  await click('Stop')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.httpServer.close()
}
