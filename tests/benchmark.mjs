import { chromium } from 'playwright'
import { preview } from 'vite'
const server = await preview({ preview: { port: 5220, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage()
  await page.route('**/portrait.jpg', (r) => r.fulfill({ path: '/tmp/iris-portrait.jpg' }))
  await page.goto('http://127.0.0.1:5220/')
  for (const config of [
    { lite: false, scene: false },
    { lite: true, scene: false },
    { lite: false, scene: true },
  ]) {
    const stats = await page.evaluate(async (config) => {
      const worker = new Worker('./worker.js')
      const ask = (msg, transfer = []) =>
        new Promise((resolve, reject) => {
          worker.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data))
          worker.onerror = (e) => reject(Error(e.message))
          worker.postMessage(msg, transfer)
        })
      const init = await ask({ init: config })
      const img = await createImageBitmap(await (await fetch('/portrait.jpg')).blob(), 140, 20, 540, 540)
      const ms = []
      let detected = 0,
        nets = 0,
        regions = 0,
        poses = 0,
        start
      for (let i = -5; i < 60; i++) {
        if (!i) start = performance.now()
        const frame = await createImageBitmap(img)
        const data = await ask({ frame, time: performance.now(), scene: config.scene && i % 8 === 0 }, [
          frame,
        ])
        if (i < 0) continue
        ms.push(data.ms)
        if (data.faces.length) detected++
        if (data.faces[0]?.vector) nets++
        if (data.poses?.length) poses++
        if (data.regions?.length) regions++
      }
      const fps = 60000 / (performance.now() - start)
      worker.terminate()
      ms.sort((a, b) => a - b)
      return { engine: init.engine, fps, median: ms[30], p95: ms[56], detected, nets, regions, poses }
    }, config)
    console.log(config, stats)
  }
} finally {
  await browser.close()
  server.httpServer.close()
}
