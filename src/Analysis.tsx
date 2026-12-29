import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  Download,
  LocateFixed,
  Trash2,
  X,
} from 'lucide-react'
import { limits } from './events.ts'
import { download } from './record.ts'
import {
  density,
  marker,
  nearest,
  reportCsv,
  sampleLimit,
  summarize,
  type Reading,
  type Report,
} from './report.ts'
import type { Session } from './session.ts'
import './analysis.css'

const seconds = (ms: number) => (ms / 1000).toFixed(3) + ' s'
const angle = (value?: number) => (value === undefined ? '—' : value.toFixed(1) + '°')

function Plot({
  rows,
  index,
  select,
}: {
  rows: Reading[]
  index: number
  select: (index: number) => void
}) {
  const [series, setSeries] = useState<'gaze' | 'head'>('gaze')
  const canvas = useRef<HTMLCanvasElement>(null)
  const first = rows[0].time,
    last = rows.at(-1)!.time
  const span = last - first || 1
  const scale = useMemo(() => {
    let peak = 10
    for (const reading of rows) {
      const point = reading[series]
      if (point) peak = Math.max(peak, Math.abs(point.x), Math.abs(point.y))
    }
    return Math.ceil(peak / 5) * 5
  }, [rows, series])
  useEffect(() => {
    const { width, height } = canvas.current!
    const ctx = canvas.current!.getContext('2d')!
    ctx.clearRect(0, 0, width, height)
    for (const axis of ['x', 'y'] as const) {
      ctx.beginPath()
      ctx.lineWidth = 3
      ctx.lineJoin = ctx.lineCap = 'round'
      ctx.strokeStyle = axis === 'x' ? '#71f0cd' : '#ffbf73'
      let previous: Reading | undefined
      for (const r of rows) {
        const x = ((r.time - first) / span) * width
        if (axis === 'x' && marker(r, previous)) {
          ctx.fillStyle = '#bdd1e6'
          ctx.fillRect(x - 2, height - 12, 4, 12)
        }
        const point = r[series]
        if (point) {
          const y = height / 2 - ((height / 2 - 16) * point[axis]) / scale
          if (!previous?.[series] || r.boundary || r.time - previous.time > limits.gap)
            ctx.moveTo(x - 0.5, y)
          ctx.lineTo(x, y)
        }
        previous = r
      }
      ctx.stroke()
    }
  }, [rows, first, span, scale, series])
  const row = rows[index]
  return (
    <div className="trace">
      <div className="row">
        <select
          aria-label="Angle series"
          value={series}
          onChange={(e) => setSeries(e.target.value as typeof series)}
        >
          <option value="gaze">Gaze</option>
          <option value="head">Head</option>
        </select>
        <span>X {angle(row[series]?.x)}</span>
        <span>Y {angle(row[series]?.y)}</span>
      </div>
      <div
        className="plot"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          select(nearest(rows, first + ((e.clientX - rect.left) / rect.width) * span))
        }}
      >
        <canvas ref={canvas} width="1100" height="240" aria-hidden="true" />
        <div className="cursor" style={{ left: ((row.time - first) / span) * 100 + '%' }} />
        <small>±{scale}°</small>
      </div>
      <input
        type="range"
        aria-label="Report sample"
        min={first}
        max={last}
        step="any"
        value={row.time}
        onKeyDown={(e) => {
          const delta =
            e.key === 'ArrowRight' || e.key === 'ArrowUp'
              ? 1
              : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                ? -1
                : 0
          if (!delta) return
          e.preventDefault()
          if (rows[index + delta]) select(index + delta)
        }}
        aria-valuetext={seconds(row.time) + ' · ' + row.phase}
        onChange={(e) => select(nearest(rows, +e.target.value))}
      />
      <div className="row">
        <small>{seconds(first)}</small>
        <small>{seconds(last)}</small>
      </div>
    </div>
  )
}

const Heatmap = memo(function Heatmap({ report }: { report: Report }) {
  const grid = useMemo(() => density(report), [report])
  if (!grid?.count)
    return (
      <p>
        No calibrated on-screen samples. Calibrate before starting a front-camera analysis and stay in
        the fitted position.
      </p>
    )
  return (
    <details>
      <summary>Screen heatmap · {grid.count} samples</summary>
      <div
        className="heatmap"
        style={{
          gridTemplateColumns: 'repeat(' + grid.width + ',1fr)',
          aspectRatio: grid.width / grid.height,
          width: 'min(100%, ' + (270 * grid.width) / grid.height + 'px)',
        }}
      >
        {Array.from(grid.cells, (n, i) => (
          <div
            key={i}
            title={n + ' samples'}
            style={{ opacity: n ? 0.12 + 0.88 * Math.sqrt(n / grid.peak) : 0 }}
          />
        ))}
      </div>
      <p>
        Brighter cells contain more calibrated samples. The busiest cell has {grid.peak}. Off-screen
        estimates are excluded.
      </p>
    </details>
  )
})

function Review({ report, session, close }: { report: Report; session: Session; close: () => void }) {
  const { rows } = report
  const video = session.state.mode === 'video'
  const [index, select] = useState(() =>
    video ? nearest(rows, session.camera.video.currentTime * 1000) : 0
  )
  const stats = useMemo(() => summarize(rows), [rows])
  const row = rows[index]
  const label = marker(row, rows[index - 1])
  const prev = stats.events.findLast((i) => i < index)
  const next = stats.events.find((i) => i > index)
  return (
    <>
      <div className="metrics">
        <div>
          <b>{Math.round((stats.tracked / rows.length) * 100)}%</b>Tracked
        </div>
        <div>
          <b>{stats.blinks}</b>Blinks
        </div>
        <div>
          <b>{stats.saccades}</b>Saccades
        </div>
        <div>
          <b>{(stats.longest / 1000).toFixed(1)}s</b>Longest run
        </div>
      </div>
      <p>
        {stats.tracked.toLocaleString()} of {rows.length.toLocaleString()} samples had a gaze estimate.
        Longest run measures continuous tracking.
      </p>
      <Plot rows={rows} index={index} select={select} />
      <div className="row sample">
        <button
          className="icon"
          aria-label="Previous event"
          disabled={prev === undefined}
          onClick={() => select(prev!)}
        >
          <ChevronLeft />
        </button>
        <div>
          <b>
            {seconds(row.time)} · {label || row.phase}
          </b>
          <p>
            Sample {index + 1}
            {label && label !== row.phase && ' · ' + row.phase}
            {Number.isFinite(row.quality) && ' · Quality ' + row.quality!.toFixed(2)}
          </p>
        </div>
        <button
          className="icon"
          aria-label="Next event"
          disabled={next === undefined}
          onClick={() => select(next!)}
        >
          <ChevronRight />
        </button>
      </div>
      {video && (
        <button
          onClick={() => {
            session.seek(row.time / 1000 + 0.0001)
            close()
          }}
        >
          <LocateFixed />
          View frame
        </button>
      )}
      <p>
        Drag to inspect samples. Arrows jump to events, tracking gaps and face changes. Positive X points
        right and positive Y points down in the original image, before mirroring.
      </p>
      {session.state.mode === 'user' && <Heatmap report={report} />}
      <div className="row report-actions">
        <button onClick={() => session.patch({ report: undefined })}>
          <Trash2 />
          Clear report
        </button>
        <button
          className="primary"
          onClick={() => download(new Blob([reportCsv(rows)], { type: 'text/csv;charset=utf-8' }))}
        >
          <Download />
          Save CSV
        </button>
      </div>
      <p>Stopping or switching the source clears this report.</p>
    </>
  )
}

export function Analysis({
  session,
  close,
  open,
}: {
  session: Session
  close: () => void
  open: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const { report, mode, indexed, decoder, indexFailed } = session.state
  const video = mode === 'video'
  const unavailable =
    video &&
    (indexFailed
      ? 'Frame index unavailable for this video.'
      : !indexed
        ? 'Waiting for the frame index…'
        : !decoder
          ? 'This browser cannot decode the clip for analysis.'
          : session.clip!.times.length > sampleLimit
            ? 'Choose a shorter clip with at most 100,000 frames.'
            : '')
  return (
    <dialog ref={dialog} className="analysis" aria-labelledby="analysis-title" onCancel={close}>
      <div className="row">
        <h2 id="analysis-title">{report ? 'Session report' : 'Gaze analysis'}</h2>
        <button aria-label="Close analysis" className="icon" onClick={close}>
          <X />
        </button>
      </div>
      {report ? (
        <Review report={report} session={session} close={close} />
      ) : (
        <>
          <p>
            {video
              ? 'Analyze the full clip frame by frame, including your face selections. Playback stays paused at your current position.'
              : 'Collect gaze and head angles, blinks and eye movements. Choose Finish to inspect your timeline and save the measurements as CSV.'}
          </p>
          {mode === 'user' && (
            <p>
              Calibrate first for a screen heatmap. Keep the window size and orientation fixed during
              analysis.
            </p>
          )}
          <p>
            Reports stay in memory until you clear them or stop the source. No images are saved.{' '}
            {session.opt.remote && 'Laptop inference sends frames to your paired server.'}
          </p>
          {unavailable && <p role="status">{unavailable}</p>}
          <button
            className="primary"
            disabled={!!unavailable}
            onClick={async () => {
              close()
              if (video) {
                if (await session.process('analysis')) open()
              } else session.startCapture()
            }}
          >
            <ChartNoAxesCombined />
            {video ? 'Analyze full video' : 'Start analysis'}
          </button>
        </>
      )}
    </dialog>
  )
}
