import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { port: 5228, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const shot = (label) => page.screenshot({ path: '/tmp/iris-tips-' + label + '.png' })
  await page.goto('http://127.0.0.1:5228/')
  await page.locator('input[type=file]').setInputFiles('/tmp/iris-test.webm')
  await page
    .getByText(/Eyes detected/)
    .first()
    .waitFor()
  await page.getByText(/Frame 1$/).waitFor()
  const pixels = () =>
    page.getByLabel('Processed camera preview').evaluate((canvas) => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
      let n = 0
      for (let j = 0; j < data.length; j += 4)
        if (data[j] > 210 && data[j + 1] < 65 && data[j + 2] < 80) n++
      return n
    })
  await shot('arrows')
  const arrows = await pixels()
  await click('Tracking settings')
  const tips = page.getByLabel('Pointer tips')
  const response = page.getByLabel('Pointer response')
  assert.equal(await tips.inputValue(), 'Arrows')
  assert.equal(await response.inputValue(), 'Balanced')
  await tips.selectOption('Rings')
  await response.selectOption('Steady')
  await page.getByLabel(/Tip size/).fill('1.6')
  await shot('settings')
  await click('Done')
  await page.waitForTimeout(600)
  await shot('rings')
  const rings = await pixels()
  await click('Tracking settings')
  await tips.selectOption('Lines')
  await response.selectOption('Quick')
  assert.equal(await page.getByLabel(/Tip size/).count(), 0)
  await click('Done')
  await page.waitForTimeout(600)
  const lines = await pixels()
  console.log({ arrows, rings, lines })
  assert.ok(lines > 10 && arrows > lines && rings > lines)
  await click('Tracking settings')
  await tips.selectOption('Arrows')
  await page.getByLabel('Format').selectOption('Fit')
  await page.getByLabel('Mirror').selectOption('On')
  await click('Done')
  await page.waitForFunction(() => document.querySelector('canvas').height === 1280)
  await shot('fit')
  assert.ok((await pixels()) > 10)
  await click('Stop')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.httpServer.close()
}
