import { direction, type Movement } from './motion.ts'
import { describe, type EyeEvents } from './events.ts'

const fields = [
  ['eyes', 'Eyes', 0.045],
  ['turn', 'Head turn', 0.065],
  ['travel', 'In frame', 0.06],
] as const

export function MotionPanel({
  reading,
  events,
  mirror,
}: {
  reading?: Movement
  events?: EyeEvents
  mirror: boolean
}) {
  return (
    <aside className="motion-panel" aria-label="Movement">
      {fields.map(([key, title, threshold]) => {
        const value = reading && direction(reading[key], threshold, mirror)
        return (
          <div key={key}>
            <span>{title}</span>
            <svg viewBox="-18 -18 36 36" aria-hidden="true" fill="none">
              <circle r="16" stroke="currentColor" opacity=".3" />
              <path d="M0-16v3M16 0h-3M0 16v-3M-16 0h3" stroke="currentColor" opacity=".6" />
              {value &&
                (value.angle === undefined ? (
                  <circle r="3" fill="currentColor" />
                ) : (
                  <path
                    transform={'rotate(' + value.angle + ')'}
                    d="M-9 0H9M2 -7L9 0L2 7"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
            </svg>
            <strong>{value?.label ?? '—'}</strong>
          </div>
        )
      })}
      {events && (
        <p className="events" aria-live="polite">
          <b data-phase={events.phase}>
            {events.phase === 'Fixation'
              ? 'Fixation ' + (events.fixation / 1000).toFixed(1) + ' s'
              : events.phase}
          </b>
          <span>{events.last ? describe(events.last, mirror) : ' '}</span>
          <small>
            Blinks {events.blinks}
            {events.rate !== undefined && ' · ' + Math.round(events.rate) + '/min'}
            {' · '}Saccades {events.saccades}
          </small>
        </p>
      )}
    </aside>
  )
}
