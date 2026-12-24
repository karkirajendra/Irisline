import { useEffect, useState } from 'react'
import type { Session, State } from './session.ts'
import { level } from './lens.ts'

export function Level() {
  const [tilt, setTilt] = useState<number>()
  useEffect(() => {
    const read = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity
      if (a?.x == null || a?.y == null) return
      setTilt(level(a.x, a.y, screen.orientation?.angle || 0))
    }
    window.addEventListener('devicemotion', read)
    return () => window.removeEventListener('devicemotion', read)
  }, [])
  return (
    <div className={'level ' + (tilt !== undefined && Math.abs(tilt) < 3 ? 'balanced' : '')}>
      <div>
        <i style={{ transform: 'rotate(' + (tilt ?? 0) + 'deg)' }} />
      </div>
      <span>{tilt === undefined ? 'Eye-level guide' : Math.abs(tilt) + '° tilt'}</span>
    </div>
  )
}

export function CameraTools({ session, state }: { session: Session; state: State }) {
  const lens = state.lens
  if (!lens) return null
  const { zoomRange: z, focusRange: f } = lens
  return (
    <>
      <h3>Camera</h3>
      <p>
        {session.camera.video.videoWidth} × {session.camera.video.videoHeight} · Focus {lens.focus}
      </p>
      {z && (
        <label>
          Zoom · {lens.zoom.toFixed(1)}×
          <input
            type="range"
            {...z}
            value={lens.zoom}
            onChange={(e) => session.lensControl('zoom', +e.target.value)}
          />
        </label>
      )}
      {f && (
        <label>
          Manual focus
          <input
            type="range"
            {...f}
            value={lens.focusDistance ?? f.min}
            onChange={(e) => session.lensControl('focus', +e.target.value)}
          />
        </label>
      )}
      {lens.continuous && lens.focus !== 'continuous' && (
        <button onClick={() => session.lensControl('auto')}>Continuous autofocus</button>
      )}
      {state.lensError && <p className="error">{state.lensError}</p>}
    </>
  )
}
