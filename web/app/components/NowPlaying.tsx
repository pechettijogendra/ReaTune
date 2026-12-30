import { useEffect, useRef, useState } from 'react'
import { engine } from '../lib/engine'
import { fallbackArt } from '../lib/art'
import type { Track } from '../lib/types'

interface Props {
  track: Track | null
  playing: boolean
  onToggle: () => void
  onNext: () => void
  onPrev: () => void
  onSeek: (sec: number) => void
}

function fmt(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function NowPlaying({ track, playing, onToggle, onNext, onPrev, onSeek }: Props) {
  const [pos, setPos] = useState(0)
  const [dur, setDur] = useState(0)
  const barRef = useRef<HTMLDivElement>(null)
  const volRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const volDrag = useRef(false)
  const [vol, setVol] = useState(engine.volume)

  const setVolFromX = (clientX: number) => {
    const el = volRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const v = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    engine.setVolume(v)
    setVol(v)
  }

  // ~15 fps position refresh while playing
  useEffect(() => {
    if (!playing) { setPos(engine.position()); return }
    const id = window.setInterval(() => {
      setPos(engine.position())
      setDur(engine.track?.buffer?.duration ?? track?.duration ?? 0)
    }, 66)
    return () => window.clearInterval(id)
  }, [playing, track])

  useEffect(() => {
    setDur(engine.track?.buffer?.duration ?? track?.duration ?? 0)
    setPos(engine.position())
  }, [track])

  const seekFromEvent = (clientX: number) => {
    const el = barRef.current
    if (!el || dur <= 0) return
    const r = el.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    onSeek(t * dur)
  }

  const accent = track?.color ?? '#e0112f'

  return (
    <footer className="nowbar" style={{ ['--accent' as string]: accent }}>
      <div className="np-info">
        {track?.artUrl ? (
          <img className="np-art" src={track.artUrl} alt="" />
        ) : (
          <div
            className="np-art np-art-fallback"
            style={{ background: track ? fallbackArt(track.id).bg : undefined }}
          >
            {track && <span>{(track.title[0] ?? '?').toUpperCase()}</span>}
          </div>
        )}
        <div className="np-text">
          <div className="np-title">{track ? track.title : 'Nothing playing'}</div>
          <div className="np-sub">{track ? track.relPath : 'Pick a folder to begin'}</div>
        </div>
      </div>

      <div className="np-controls">
        {playing && (
          <div className="eq" aria-hidden="true">
            <i /><i /><i />
          </div>
        )}
        <button className="tbtn" onClick={onPrev} title="Previous">|&lt;</button>
        <button className="tbtn tbtn-play" onClick={onToggle} title={playing ? 'Pause' : 'Play'}>
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="tbtn" onClick={onNext} title="Next">&gt;|</button>
      </div>

      <div className="np-progress">
        <span className="np-time">{fmt(pos)}</span>
        <div
          ref={barRef}
          className="seek"
          onPointerDown={e => { dragging.current = true; seekFromEvent(e.clientX); e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={e => { if (dragging.current) seekFromEvent(e.clientX) }}
          onPointerUp={() => { dragging.current = false }}
        >
          <div className="seek-fill" style={{ width: `${dur > 0 ? (pos / dur) * 100 : 0}%` }} />
          <div
            className="seek-thumb"
            style={{ left: `${dur > 0 ? (pos / dur) * 100 : 0}%` }}
          />
        </div>
        <span className="np-time">{fmt(dur)}</span>
      </div>

      <div className="np-vol">
        <span className="np-vol-lbl">VOL</span>
        <div
          ref={volRef}
          className="vol-slider"
          onPointerDown={e => { volDrag.current = true; volRef.current?.setPointerCapture(e.pointerId); setVolFromX(e.clientX) }}
          onPointerMove={e => { if (volDrag.current) setVolFromX(e.clientX) }}
          onPointerUp={() => { volDrag.current = false }}
        >
          <div className="vol-fill" style={{ width: `${vol * 100}%` }} />
          <div className="vol-thumb" style={{ left: `${vol * 100}%` }} />
        </div>
      </div>
    </footer>
  )
}
