export function download(blob: Blob) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = 'Irisline-' + Date.now() + '.' + blob.type.split(/[;/]/)[1]
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export function record(canvas: HTMLCanvasElement, done: (b: Blob) => void, error: (s: string) => void) {
  if (!canvas.captureStream || typeof MediaRecorder === 'undefined')
    throw Error('Recording is unavailable in this browser')
  for (const mimeType of ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (!MediaRecorder.isTypeSupported(mimeType)) continue
    const stream = canvas.captureStream(30)
    try {
      return start(stream, mimeType, done, error)
    } catch {
      stream.getTracks().forEach((t) => t.stop())
    }
  }
  throw Error('This browser could not start MP4 or WebM recording')
}
function start(
  stream: MediaStream,
  mimeType: string,
  done: (b: Blob) => void,
  error: (s: string) => void
) {
  const chunks: Blob[] = []
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6000000 })
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  recorder.onerror = () => error('Recording failed')
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop())
    if (chunks.length) done(new Blob(chunks, { type: chunks[0].type || recorder.mimeType }))
    else error('No frames recorded')
  }
  recorder.start(1000)
  return recorder
}
