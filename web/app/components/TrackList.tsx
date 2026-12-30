import { memo } from 'react'
import type { Track } from '../lib/types'
import { motion } from 'motion/react'
import { fallbackArt } from '../lib/art'

interface Props {
  tracks: Track[]
  query: string
  currentId: string | null
  onPlay: (t: Track) => void
}

function fmtDur(sec?: number): string {
  if (!sec || !isFinite(sec)) return '—:——'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export const TrackList = memo(function TrackList({ tracks, query, currentId, onPlay }: Props) {
  const q = query.trim().toLowerCase()
  const shown = q
    ? tracks.filter(t => t.title.toLowerCase().includes(q) || t.relPath.toLowerCase().includes(q))
    : tracks

  if (shown.length === 0) {
    return (
      <div className="empty">
        {tracks.length === 0
          ? 'No music yet — choose a folder in the sidebar.'
          : 'No matches.'}
      </div>
    )
  }

  return (
    <div className="track-list">
      {shown.map((t, i) => (
        <motion.button
          key={t.id}
          className={`track-row${t.id === currentId ? ' playing' : ''}`}
          onClick={() => onPlay(t)}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, delay: Math.min(i * 0.012, 0.3) }}
          layout
        >
          {t.artUrl ? (
            <img className="track-art" src={t.artUrl} alt="" draggable={false} />
          ) : (
            <div
              className="track-art track-art-fallback"
              style={{ background: fallbackArt(t.id).bg }}
            >
              <span>{(t.title[0] ?? '?').toUpperCase()}</span>
            </div>
          )}
          <span className="track-title">{t.title}</span>
          <span className="track-dur">{fmtDur(t.duration)}</span>
        </motion.button>
      ))}
    </div>
  )
})
