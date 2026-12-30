import { useRef, useState } from 'react'
import { EQ_FREQS, EQ_DB_MAX } from '@/lib/engine'

export const EQ_PRESETS: { name: string; gains: number[] }[] = [
  { name: 'Flat', gains: EQ_FREQS.map(() => 0) },
  { name: 'Bass Boost', gains: [8, 8, 7, 5, 3, 1, 0, -1, -2, -2] },
  { name: 'Vocal', gains: [-4, -3, -1, 1, 3, 4, 4, 3, 1, 0] },
  { name: 'Treble', gains: [-2, -2, -1, 0, 1, 2, 4, 6, 8, 8] },
  { name: 'Electronic', gains: [6, 7, 5, 2, 0, 1, 3, 5, 6, 4] },
]

const FREQ_LABEL = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']

function EqSlider({ index, db, onChange }: { index: number; db: number; onChange: (i: number, db: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState(false)

  const setFromY = (clientY: number) => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, 1 - (clientY - r.top) / r.height))
    const v = Math.round((t * 2 * EQ_DB_MAX - EQ_DB_MAX) * 2) / 2
    onChange(index, v)
  }

  return (
    <div className="eq-band">
      <div
        ref={ref}
        className={`eq-track${drag ? ' is-drag' : ''}`}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag(true)
          setFromY(e.clientY)
        }}
        onPointerMove={e => { if (drag) setFromY(e.clientY) }}
        onPointerUp={() => setDrag(false)}
        onPointerCancel={() => setDrag(false)}
      >
        <div className="eq-center" />
        {db > 0 && <div className="eq-fill eq-fill-up" style={{ height: `${(db / EQ_DB_MAX) * 50}%` }} />}
        {db < 0 && <div className="eq-fill eq-fill-down" style={{ height: `${(-db / EQ_DB_MAX) * 50}%` }} />}
        <div className="eq-thumb" style={{ bottom: `${((db + EQ_DB_MAX) / (2 * EQ_DB_MAX)) * 100}%` }} />
      </div>
      <span className="eq-freq">{FREQ_LABEL[index]}</span>
    </div>
  )
}

export function Equalizer({ gains, onBand, onPreset }: {
  gains: number[]
  onBand: (i: number, db: number) => void
  onPreset: (gains: number[]) => void
}) {
  const [active, setActive] = useState<number | null>(null)
  const pick = (i: number, g: number[]) => { setActive(i); onPreset(g) }
  const band = (i: number, db: number) => { setActive(null); onBand(i, db) }
  return (
    <div className="eq-wrap">
      <div className="settings-buttons eq-presets">
        {EQ_PRESETS.map((p, i) => (
          <button
            key={p.name}
            className={`settings-btn ${active === i ? 'active' : ''}`}
            onClick={() => pick(i, p.gains)}
          >
            {p.name}
          </button>
        ))}
      </div>
      <div className="eq-strip">
        {EQ_FREQS.map((_, i) => (
          <EqSlider key={i} index={i} db={gains[i] ?? 0} onChange={band} />
        ))}
      </div>
      <div className="eq-scale"><span>-12</span><span>0</span><span>+12</span></div>
    </div>
  )
}
