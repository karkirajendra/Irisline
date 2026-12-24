import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({ preview: { port: 5226, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-video-capture=/tmp/iris-travel.y4m',
  ],
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(16000)
  await page.goto('http://127.0.0.1:5226/')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await click('Distance mode off')
  await click('Start camera')
  await page
    .getByText(/Eyes detected/)
    .first()
    .waitFor()
  await click('Display mode')
  await click('Motion')
  const panel = page.getByRole('complementary', { name: 'Movement' })
  const travel = panel.locator('div').last()
  await page.evaluate(() => {
    window.readings = []
    let previousTime = 0
    const observe = (now) => {
      if (now - previousTime >= 85) {
        const rows = document.querySelectorAll('.motion-panel strong')
        if (rows.length === 3 && ['Left', 'Right'].includes(rows[2].textContent)) {
          window.readings.push(Array.from(rows, (r) => r.textContent))
        }
        previousTime = now
      }
      requestAnimationFrame(observe)
    }
    requestAnimationFrame(observe)
  })
  await travel.getByText('Left', { exact: true }).waitFor()
  await panel.locator('div').nth(1).getByText('Steady').waitFor()
  await page.screenshot({ path: '/tmp/iris-travel.png' })
  console.log('Travel', await panel.innerText())
  await travel.getByText('Right', { exact: true }).waitFor()
  await page
    .getByText(/Searching/)
    .first()
    .waitFor()
  await panel.waitFor({ state: 'hidden' })
  await travel.getByText('Left', { exact: true }).waitFor()
  await page.setViewportSize({ width: 844, height: 390 })
  await travel.getByText('Right', { exact: true }).waitFor()
  await page.screenshot({ path: '/tmp/iris-travel-landscape.png' })
  const readings = await page.evaluate(() => window.readings)
  const steady = readings.filter(([, head]) => head === 'Steady').length
  console.log('Steady head during horizontal travel', steady, '/', readings.length)
  assert.ok(readings.length > 8 && steady / readings.length > 0.85)
  await click('Stop')
  assert.deepEqual(errors, [])
  console.log('Motion panel, left and right movement, loss, reacquisition and landscape passed.')
} finally {
  await browser.close()
  server.httpServer.close()
}
