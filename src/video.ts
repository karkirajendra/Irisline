import {
  Input,
  BlobSource,
  ALL_FORMATS,
  EncodedPacketSink,
  CanvasSink,
  Output,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  WebMOutputFormat,
  canEncodeVideo,
} from 'mediabunny'
export async function openClip(file: File) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
  const track = await input.getPrimaryVideoTrack()
  if (!track) throw Error('No video track')
  const times: number[] = []
  for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, {
    metadataOnly: true,
  }))
    times.push(packet.timestamp)
  times.sort((a, b) => a - b)
  if (!times.length) throw Error('No readable frames')
  const sink = (await track.canDecode()) ? new CanvasSink(track, { poolSize: 3 }) : undefined
  return { times, sink }
}
export type Clip = Awaited<ReturnType<typeof openClip>>
export async function scanClip(
  clip: Clip,
  paint: (src: HTMLCanvasElement | OffscreenCanvas, t: number) => Promise<void>,
  cancel: () => boolean,
  encode?: (time: number, duration: number) => Promise<void>
) {
  if (!clip.sink) throw Error('Use Record during playback · decoder unavailable')
  let first: number | undefined
  for await (const { canvas, timestamp, duration } of clip.sink.canvases()) {
    if (cancel()) return false
    first ??= timestamp
    await paint(canvas, timestamp)
    if (cancel()) return false
    if (encode) await encode(timestamp - first, duration)
  }
  if (first === undefined) throw Error('No frames decoded')
  return true
}

export async function processClip(
  clip: Clip,
  out: HTMLCanvasElement,
  paint: (src: HTMLCanvasElement | OffscreenCanvas, t: number) => Promise<void>,
  cancel: () => boolean
) {
  if (!clip.sink) throw Error('Use Record during playback · decoder unavailable')
  const settings = { width: out.width, height: out.height, bitrate: 5500000 }
  const mp4 = await canEncodeVideo('avc', settings)
  const codec = mp4 ? 'avc' : (await canEncodeVideo('vp9', settings)) ? 'vp9' : 'vp8'
  if (!mp4 && !(await canEncodeVideo(codec, settings)))
    throw Error('Use Record during playback · encoder unavailable')
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(),
    target: new BufferTarget(),
  })
  const source = new CanvasSource(out, { codec, bitrate: settings.bitrate })
  output.addVideoTrack(source)
  await output.start()
  try {
    if (!(await scanClip(clip, paint, cancel, (t, d) => source.add(t, d)))) return
    await output.finalize()
    return new Blob([output.target.buffer!], { type: mp4 ? 'video/mp4' : 'video/webm' })
  } finally {
    if (output.state === 'started') await output.cancel()
  }
}
