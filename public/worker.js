// Classic worker because this MediaPipe distribution loads its glue via importScripts.
let engine
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      const { Engine } = await import('./engine.mjs')
      engine = new Engine()
      self.postMessage(await engine.start(data.init))
    } else {
      self.postMessage(await engine.detect(data.frame, data.time, data.scene))
    }
  } catch (error) {
    self.postMessage({ error: String(error) })
  } finally {
    data.frame?.close()
  }
}
