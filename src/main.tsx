import { MotionPanel } from './MotionPanel.tsx'
import { Analysis } from './Analysis.tsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Aperture,
  Camera,
  Video,
  VideoOff,
  SwitchCamera,
  SlidersHorizontal,
  Maximize,
  Minimize,
  ScanEye,
  Download,
  Upload,
  Pause,
  Play,
  StepForward,
  StepBack,
  X,
  LockKeyhole,
  Crosshair,
  Clapperboard,
  Trash2,
  MonitorUp,
  Check,
  Focus,
  ChartNoAxesCombined,
  Square,
} from 'lucide-react'
import { Session, idle } from './session.ts'
import { defaults, type Options } from './types.ts'
import { download } from './record.ts'
import { Level, CameraTools } from './CameraTools.tsx'
import './style.css'

function Icon({
  label,
  children,
  action,
  disabled = false,
}: {
  label: string
  children: ReactNode
  action: () => void
  disabled?: boolean
}) {
  return (
    <button className="icon" aria-label={label} title={label} onClick={action} disabled={disabled}>
      {children}
    </button>
  )
}
function Iris() {
  return (
    <svg className="iris" viewBox="-190 -115 380 230" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="fiber">
          <stop offset=".33" stopColor="#416860" />
          <stop offset=".55" stopColor="#86f6d3" />
          <stop offset=".82" stopColor="#249386" />
          <stop offset="1" stopColor="#13302f" />
        </radialGradient>
        <linearGradient id="edge">
          <stop stopColor="#6ef5cf" stopOpacity=".12" />
          <stop offset=".5" stopColor="#adffec" />
          <stop offset="1" stopColor="#6ef5cf" stopOpacity=".12" />
        </linearGradient>
      </defs>
      <g stroke="#78b9aa" opacity=".35">
        <circle r="97" strokeDasharray="1 5.35" />
        <circle r="86" strokeWidth=".6" />
        <path d="M-176 0h352M0-114v228" strokeDasharray="3 6" />
      </g>
      <g stroke="#88deca" strokeWidth=".8">
        {Array.from({ length: 120 }, (_, i) => (
          <path
            key={i}
            opacity={i % 5 ? 0.28 : 0.85}
            transform={'rotate(' + i * 3 + ')'}
            d={i % 5 ? 'M0 -101v3' : 'M0 -106v8'}
          />
        ))}
      </g>
      <path
        d="M-139 0 Q0 -139 139 0 Q0 139 -139 0Z"
        stroke="url(#edge)"
        strokeWidth="1.7"
        fill="#0b1819"
      />
      <circle r="66" fill="url(#fiber)" />
      {Array.from({ length: 280 }, (_, i) => (
        <path
          key={i}
          transform={'rotate(' + (i * 360) / 280 + ')'}
          d={`M0 ${22 + (i % 9)} Q${3 * Math.sin(i)} 41 0 ${52 + 12 * Math.cos(i * 1.9)}`}
          stroke={i % 4 === 0 ? '#d2fff6' : '#071c1c'}
          strokeWidth={i % 3 === 0 ? 1.35 : 0.75}
          opacity=".6"
        />
      ))}
      <circle r="63" stroke="#60ccb2" opacity=".45" />
      <circle r="54" stroke="#afffea" opacity=".45" strokeDasharray="1 3" />
      <circle r="27" fill="#050c0f" stroke="#68cdb2" />
      <circle cx="-15" cy="-16" r="6" fill="white" opacity=".9" />
      <circle cx="-5" cy="-24" r="2" fill="white" />
      <path
        d="M-169-52v-21h21m296 0h21v21m0 104v21h-21m-296 0h-21V52"
        stroke="#82e4cd"
        strokeWidth="1.5"
      />
    </svg>
  )
}
const fmt = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')
const views = ['Lines', 'Eyes', 'Motion', 'Mesh', 'Angles', 'Debug'] as const
function App() {
  const canvas = useRef<HTMLCanvasElement>(null),
    eyePreview = useRef<HTMLCanvasElement>(null),
    file = useRef<HTMLInputElement>(null),
    session = useRef<Session>(null)
  const [state, set] = useState(idle),
    [opt, update] = useState(defaults),
    [panel, show] = useState(''),
    [dragging, drag] = useState(false),
    [token, code] = useState(''),
    [clip, save] = useState<Blob>(),
    [full, expand] = useState(false)
  const live = !!state.mode,
    video = state.mode === 'video',
    rec = !!state.recording,
    busy = state.busy || !!state.job
  const distant = opt.performance === 'Distance'
  const showDetail = distant || opt.view === 'Eyes' || opt.view === 'Debug'
  const s = () => session.current!
  const collecting = live && s().collecting
  useEffect(() => {
    if (!live && panel === 'analysis') show('')
  }, [live, panel])
  function change<K extends keyof Options>(key: K, value: Options[K]) {
    const next = { ...opt, [key]: value }
    update(next)
    s().settings(next)
  }
  useEffect(() => {
    const app = (session.current = new Session(canvas.current!, defaults, set, save))
    app.eyePreview = eyePreview.current!
    const hidden = () => {
      if (document.hidden && app.state.mode && app.state.mode !== 'video')
        app.stop('Camera stopped in background')
    }
    const leave = () => app.stop()
    const onFull = () => expand(!!document.fullscreenElement)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') show('')
    }
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', hidden)
    document.addEventListener('fullscreenchange', onFull)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', hidden)
      document.removeEventListener('fullscreenchange', onFull)
      window.removeEventListener('keydown', escape)
      app.stop()
    }
  }, [])
  const downloadButton = clip && (
    <button className="secondary" onClick={() => download(clip)}>
      <Download />
      Download {clip.type.includes('mp4') ? 'MP4' : 'WebM'}
    </button>
  )
  const check = (
    key: 'multi' | 'scene' | 'glow' | 'remote' | 'gpu',
    label: string,
    disabled = false
  ) => (
    <label>
      {label}
      <input
        type="checkbox"
        checked={opt[key]}
        disabled={disabled}
        onChange={(e) => change(key, e.target.checked)}
      />
    </label>
  )
  return (
    <main
      className={live ? 'live' : ''}
      onDragOver={(e) => {
        e.preventDefault()
        const allowed = !live && !panel && !opt.remote && e.dataTransfer.types.includes('Files')
        e.dataTransfer.dropEffect = allowed ? 'copy' : 'none'
        drag(allowed)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) drag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        drag(false)
        if (live || panel || opt.remote) return
        const files = e.dataTransfer.files
        if (files.length !== 1 || !files[0].type.startsWith('video/')) {
          s().message('Drop one video file or choose Open video')
          return
        }
        s().launch('video', token, files[0])
      }}
    >
      <input
        ref={file}
        type="file"
        accept="video/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) s().launch('video', token, f)
          e.target.value = ''
        }}
      />
      <canvas
        ref={canvas}
        aria-label="Processed camera preview"
        hidden={!state.ready}
        onClick={(e) => s().selectFace(e.clientX, e.clientY)}
        style={{ cursor: (opt.multi || opt.scene || distant) && !busy ? 'crosshair' : 'default' }}
      />
      <canvas
        ref={eyePreview}
        className={'eye-preview' + (video ? ' video' : '')}
        aria-label="Magnified eyes"
        width={480}
        height={112}
        hidden={opt.view !== 'Eyes' || !state.tracked || !!state.dot || busy || !state.ready}
      />
      {state.marginTip && state.tracked && !state.dot && !busy && opt.pointer !== 'Lines' && (
        <div
          className="margin-tip"
          aria-label="Estimated screen point"
          style={{
            left: state.marginTip.x * 100 + 'vw',
            top: state.marginTip.y * 100 + 'dvh',
            color: opt.color,
            transform: 'translate(-50%,-50%) scale(' + opt.tipSize + ')',
          }}
        />
      )}
      {!state.dot && (
        <header>
          {!live ? (
            <div className="brand">
              <Aperture />
              Irisline
            </div>
          ) : (
            <Icon label="Stop" action={() => s().stop()}>
              <X />
            </Icon>
          )}
          <div className={'badge ' + (live && state.ready ? 'on' : '')}>
            <i />
            {!live ? 'Camera off' : state.mode === 'user' ? 'Front' : video ? 'Video' : 'Rear'}
            {opt.remote ? ' · Laptop' : ''}
          </div>
          <div className="tools">
            {live && state.ready && (
              <small>
                {state.paused && !state.job ? 'Paused' : (state.fps || '–') + ' FPS'}
                <br />
                {state.ms} ms
              </small>
            )}
            {state.ready && !busy && (
              <button
                className="analyze"
                disabled={rec && !collecting}
                onClick={() => {
                  if (collecting) {
                    s().finishCapture()
                    if (rec) {
                      s().message('Report ready · stop recording to review')
                      return
                    }
                  } else if (video && !state.paused) void s().play()
                  show('analysis')
                }}
              >
                {collecting ? <Square fill="currentColor" /> : <ChartNoAxesCombined />}
                {collecting ? 'Finish' : state.report ? 'Report' : 'Analyze'}
              </button>
            )}
            <Icon label="Tracking settings" disabled={busy} action={() => show('settings')}>
              <SlidersHorizontal />
            </Icon>
            {document.fullscreenEnabled && (
              <Icon
                label={full ? 'Exit fullscreen' : 'Fullscreen'}
                action={() => {
                  ;(full
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen()
                  ).catch((e) => s().message(String(e)))
                }}
              >
                {full ? <Minimize /> : <Maximize />}
              </Icon>
            )}
          </div>
        </header>
      )}
      {!live && (
        <div className={'home' + (dragging ? ' dragging' : '')}>
          <div className="stage">
            <Iris />
            <h1>
              Real-time <span>gaze tracking</span>
            </h1>
            <p>
              Follow eye movement live or review a video frame by frame. Choose <b>Analyze</b> to chart
              gaze angles, count blinks and save a CSV.
            </p>
            <div className="actions">
              <button className="primary" onClick={() => s().launch('user', token)}>
                <Video />
                Start camera
              </button>
              <button className="secondary" onClick={() => file.current?.click()}>
                <Upload />
                Open video
              </button>
            </div>
            <div className="quick">
              <label>
                <ScanEye />
                <select
                  aria-label="Preview overlay"
                  value={opt.view}
                  onChange={(e) => change('view', e.target.value as Options['view'])}
                >
                  {views.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <button
                className="distance-toggle"
                aria-pressed={distant}
                onClick={() => change('performance', distant ? 'Auto' : 'Distance')}
              >
                <Focus />
                Distance mode {distant ? 'on' : 'off'}
              </button>
            </div>
            {!opt.remote && <small className="drop-hint">Or drop a video anywhere on this screen</small>}
            {downloadButton}
            {state.notice && (
              <p className="error" role="alert">
                {state.notice}
              </p>
            )}
          </div>
          <footer>
            {opt.remote ? (
              <>
                <MonitorUp />
                Frames sent to the paired laptop
              </>
            ) : (
              <>
                <LockKeyhole />
                Processed on this device
              </>
            )}
          </footer>
        </div>
      )}
      {live && !state.dot && (
        <>
          {!video && state.ready && opt.view !== 'Motion' && (distant || opt.view === 'Eyes') && (
            <Level />
          )}
          {opt.view === 'Motion' && (state.tracked || state.events) && !busy && (
            <MotionPanel reading={state.movement} events={state.events} mirror={s().mirror} />
          )}
          {state.debug && <pre>{state.debug}</pre>}
          <section>
            <div className="status" role="status">
              {state.notice && <strong>{state.notice}</strong>}
              {collecting && <span>Analyzing · {state.samples.toLocaleString()} samples</span>}
              <span>
                <i className={state.tracked ? 'good' : ''} />
                {state.status}
              </span>
              {video && state.ready && !state.decoder && !state.job && (
                <span>
                  {state.indexed || state.indexFailed
                    ? 'Use Record for playback export'
                    : 'Reading frame index…'}
                </span>
              )}
              {showDetail && state.detail && <span>{state.detail}</span>}
              {showDetail && state.guidance && <span>{state.guidance}</span>}
              {state.cal && <span>{state.cal}</span>}
              {state.target && <span>{state.target}</span>}
              {state.faces > 1 && !state.job && (
                <span>
                  {state.selected ? 'Selected · ' : ''}
                  {state.faces} faces · tap to select
                </span>
              )}
            </div>
            {state.ready && (
              <>
                {video && (
                  <div className="player">
                    <input
                      aria-label="Seek"
                      type="range"
                      disabled={rec || busy}
                      min="0"
                      max={state.duration || 1}
                      step=".001"
                      value={state.time}
                      onChange={(e) => s().seek(+e.target.value)}
                    />
                    <div className="row">
                      <Icon
                        label="Previous frame"
                        disabled={!state.indexed || rec || busy || state.frame === 0}
                        action={() => s().step(-1)}
                      >
                        <StepBack />
                      </Icon>
                      <Icon
                        label={state.paused ? 'Play' : 'Pause'}
                        disabled={busy}
                        action={() => s().play()}
                      >
                        {state.paused ? <Play /> : <Pause />}
                      </Icon>
                      <Icon
                        label="Next frame"
                        disabled={
                          !state.indexed ||
                          rec ||
                          busy ||
                          state.frame + 1 >= (s().clip?.times.length || 0)
                        }
                        action={() => s().step(1)}
                      >
                        <StepForward />
                      </Icon>
                      <small>
                        {fmt(state.time)} / {fmt(state.duration)}
                        {state.indexed && (
                          <>
                            <br />
                            Frame {state.frame + 1}
                          </>
                        )}
                      </small>
                      <select
                        aria-label="Playback speed"
                        value={state.rate}
                        disabled={busy}
                        onChange={(e) => {
                          s().camera.video.playbackRate = +e.target.value
                          s().patch({ rate: +e.target.value })
                        }}
                      >
                        {[0.25, 0.5, 1, 1.5, 2].map((n) => (
                          <option key={n} value={n}>
                            {n}×
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {state.job ? (
                  <div className="job">
                    <progress
                      value={state.processed}
                      max={s().clip!.times.length}
                      aria-label="Frames processed"
                    />
                    <button className="secondary" onClick={() => (s().cancel = true)}>
                      Cancel {state.job} · {state.processed} / {s().clip!.times.length}
                    </button>
                  </div>
                ) : (
                  <>
                    {rec && <b className="recording">● {state.recording}</b>}
                    <div className="controls">
                      {!video && (
                        <Icon
                          label="Flip camera"
                          disabled={rec || collecting}
                          action={() =>
                            s().launch(state.mode === 'user' ? 'environment' : 'user', token)
                          }
                        >
                          <SwitchCamera />
                        </Icon>
                      )}
                      <Icon label="Screenshot" action={() => s().snapshot()}>
                        <Camera />
                      </Icon>
                      <button
                        aria-label={rec ? 'Stop recording' : 'Record'}
                        title={rec ? 'Stop recording' : 'Record'}
                        className={'shutter ' + (rec ? 'rec' : '')}
                        onClick={() => (rec ? s().stopRecord() : s().startRecord())}
                      >
                        <span />
                      </button>
                      {rec && !video ? (
                        <Icon label="Pause or resume recording" action={() => s().pauseRecord()}>
                          {state.recording === 'Recording' ? <Pause /> : <Play />}
                        </Icon>
                      ) : video ? (
                        <button
                          className="text"
                          disabled={rec || !state.decoder}
                          title={
                            state.decoder
                              ? 'Process all frames'
                              : 'If unavailable, use Record while playing'
                          }
                          onClick={() => s().process('export')}
                        >
                          <Clapperboard />
                          Export
                        </button>
                      ) : state.mode === 'user' ? (
                        <button className="text" disabled={collecting} onClick={() => show('calibrate')}>
                          <Crosshair />
                          Calibrate
                        </button>
                      ) : (
                        <Icon label="Stop camera" action={() => s().stop()}>
                          <VideoOff />
                        </Icon>
                      )}
                      {!video && (
                        <Icon label="Display mode" action={() => show('display')}>
                          <ScanEye />
                        </Icon>
                      )}
                    </div>
                    {!rec && downloadButton}
                  </>
                )}
              </>
            )}
          </section>
        </>
      )}
      {state.dot && (
        <div className="calibration">
          <button
            onClick={() => {
              s().calibration = undefined
              s().patch({ dot: undefined })
            }}
          >
            Cancel
          </button>
          <div className="dot" style={{ left: state.dot.x * 100 + '%', top: state.dot.y * 100 + '%' }} />
          <span>{state.status}</span>
        </div>
      )}
      {panel === 'analysis' && live && (
        <Analysis session={s()} close={() => show('')} open={() => show('analysis')} />
      )}
      {panel && panel !== 'analysis' && (
        <div className="shade" onClick={() => show('')}>
          <article
            role="dialog"
            aria-modal="true"
            aria-label={panel}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row">
              <h2>
                {panel === 'calibrate'
                  ? 'Screen calibration'
                  : panel === 'display'
                    ? 'Display mode'
                    : 'Tracking settings'}
              </h2>
              <Icon label="Close settings" action={() => show('')}>
                <X />
              </Icon>
            </div>
            {panel === 'calibrate' ? (
              <>
                <p>
                  Keep one face in view. Hold still and look at each dot. Four extra points measure
                  error.
                </p>
                <label>
                  Profile
                  <input
                    value={opt.profile}
                    maxLength={30}
                    onChange={(e) => change('profile', e.target.value)}
                  />
                </label>
                {[9, 5].map((n) => (
                  <button
                    key={n}
                    className={n === 9 ? 'primary' : 'secondary'}
                    onClick={() => {
                      s().calibrate(n as 5 | 9)
                      show('')
                    }}
                  >
                    <Focus />
                    {n} points {n === 5 ? '· Quick' : ''}
                  </button>
                ))}
                <button
                  onClick={() => {
                    s().syncProfile()
                    s().clearProfile()
                    show('')
                  }}
                >
                  <Trash2 />
                  Forget current profile
                </button>
              </>
            ) : (
              <>
                <div className="modes">
                  {views.map((v) => (
                    <button
                      aria-pressed={opt.view === v}
                      key={v}
                      onClick={() => {
                        change('view', v)
                        if (panel === 'display') show('')
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {opt.view === 'Motion' && (
                  <p>
                    Arrows show recent changes in iris position, head angle and face position in the
                    preview. A dot means steady. The indicators stay out of recordings.
                  </p>
                )}
                <label>
                  Pointer tips
                  <select
                    value={opt.pointer}
                    onChange={(e) => change('pointer', e.target.value as Options['pointer'])}
                  >
                    <option value="Arrows">Arrows</option>
                    <option value="Rings">Rings</option>
                    <option value="Lines">Lines only</option>
                  </select>
                </label>
                {opt.pointer !== 'Lines' && (
                  <label>
                    Tip size · {Math.round(opt.tipSize * 100)}%
                    <input
                      type="range"
                      min="0.7"
                      max="2"
                      step="0.1"
                      value={opt.tipSize}
                      onChange={(e) => change('tipSize', +e.target.value)}
                    />
                  </label>
                )}
                <label>
                  Pointer response
                  <select
                    value={opt.response}
                    onChange={(e) => change('response', e.target.value as Options['response'])}
                  >
                    <option>Balanced</option>
                    <option>Steady</option>
                    <option>Quick</option>
                  </select>
                </label>
                <p>
                  {opt.response === 'Steady'
                    ? 'More smoothing for a steady look.'
                    : opt.response === 'Quick'
                      ? 'Less smoothing for quick glances.'
                      : 'Smooth small movements and follow quick glances.'}{' '}
                  {!video &&
                    opt.pointer !== 'Lines' &&
                    'Calibrate the front camera to see a single screen point.'}
                </p>
                <label>
                  Line color
                  <input
                    type="color"
                    value={opt.color}
                    onChange={(e) => change('color', e.target.value)}
                  />
                </label>
                <label>
                  Thickness · {opt.thickness.toFixed(1)}
                  <input
                    type="range"
                    min=".5"
                    max="5"
                    step=".1"
                    value={opt.thickness}
                    onChange={(e) => change('thickness', +e.target.value)}
                  />
                </label>
                {check('glow', 'Subtle glow')}
                <label>
                  Format
                  <select
                    disabled={rec}
                    value={opt.format}
                    onChange={(e) => change('format', e.target.value as Options['format'])}
                  >
                    <option value="Original">Original</option>
                    <option value="Crop">9:16 center crop</option>
                    <option value="Fit">9:16 fit full frame</option>
                  </select>
                </label>
                <label>
                  Mirror
                  <select
                    value={opt.mirror}
                    onChange={(e) => change('mirror', e.target.value as Options['mirror'])}
                  >
                    <option value="Auto">Front only</option>
                    <option value="On">Always</option>
                    <option value="Off">Never</option>
                  </select>
                </label>
                {live && !video && panel === 'settings' && <CameraTools session={s()} state={state} />}
                {live && !video && (
                  <>
                    <button
                      disabled={!state.tracked && !state.centering && !state.centered}
                      onClick={() => {
                        s().setNeutral()
                        show('')
                      }}
                    >
                      <Focus />
                      {state.centered
                        ? 'Clear neutral'
                        : state.centering
                          ? 'Cancel neutral'
                          : 'Set neutral'}
                    </button>
                    <p>Look into the lens to set straight ahead. This pauses screen calibration.</p>
                  </>
                )}
                {live && (opt.multi || opt.scene) && (
                  <button
                    onClick={() => {
                      s().autoFace()
                      show('')
                    }}
                  >
                    Reset face selection
                  </button>
                )}
                {panel === 'settings' && (
                  <>
                    <h3>Inference</h3>
                    {live && <p>Stop the source to change models. {state.engine}</p>}
                    <label>
                      Performance
                      <select
                        disabled={live}
                        value={opt.performance}
                        onChange={(e) => change('performance', e.target.value as Options['performance'])}
                      >
                        {['Auto', 'Distance', 'Quality', 'Lite'].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <p>
                      {distant
                        ? 'Distance searches full-detail crops. Tap a far face to aim. Keep the phone at eye level.'
                        : opt.performance === 'Lite'
                          ? 'Landmark geometry only. Reduced resolution.'
                          : 'Intel gaze model and MediaPipe landmarks.'}
                    </p>
                    {!opt.scene && check('multi', 'Multiple faces', live)}
                    {check('scene', 'Scene targets', live)}
                    <p>
                      Tap a face to track it. Debug shows possible intersections. Scene analysis uses
                      more power.
                    </p>
                    {check('gpu', 'Try WebGL acceleration', live || opt.remote)}
                    {check('remote', 'Laptop inference', live)}
                    {opt.remote && (
                      <>
                        <p>
                          Send frames to this HTTPS host over WSS. Use only with your trusted Irisline
                          server.
                        </p>
                        <label>
                          Pairing code
                          <input
                            type="password"
                            disabled={live}
                            autoComplete="off"
                            value={token}
                            onChange={(e) => code(e.target.value)}
                          />
                        </label>
                      </>
                    )}
                    <button className="primary" onClick={() => show('')}>
                      <Check />
                      Done
                    </button>
                  </>
                )}
              </>
            )}
          </article>
        </div>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
