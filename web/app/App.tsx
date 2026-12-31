import { useCallback, useEffect, useRef, useState } from 'react'
import { Sidebar } from '@/components/Sidebar'
import { TrackList } from '@/components/TrackList'
import { NowPlaying } from '@/components/NowPlaying'
import { LiquidWidget } from '@/components/LiquidWidget'
import { Equalizer } from '@/components/Equalizer'
import { engine } from '@/lib/engine'
import { scanDirectory, scanNative, loadRootHandle, saveRootHandle } from '@/lib/library'
import { isTauri, pickDirectoryNative, loadNativeRoot, saveNativeRoot } from '@/lib/native'
import { parseSpotifyUrl, searchItunes, fetchItunesArtwork, parseLocalTrackMetadata, fetchSpotifyEmbed } from '@/lib/spotify'
import { dominantColor } from '@/lib/art'
import type { Track } from '@/lib/types'
import type { FileSystemDirectoryHandle } from '@/lib/fs-types'
import { motion, AnimatePresence } from 'motion/react'
import { initFx } from '@/lib/fx'

interface WidgetSettings {
  beatStrength: number // 0 = subtle, 1 = moderate, 2 = intense
  colorMode: number // 0 = album, 1 = liquid red, 2 = custom
}

function WidgetOverlay({ track, playing, onClose, settings }: { track: Track | null; playing: boolean; onClose: () => void; settings: WidgetSettings }) {
  return (
    <motion.div
      className="widget"
      drag
      dragMomentum={false}
      initial={{ opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.85 }}
      transition={{ type: 'spring', stiffness: 300, damping: 26 }}
    >
      <div className="widget-ring">
        <LiquidWidget size={300} settings={settings} />
        <button className="widget-close" onClick={onClose} title="Close widget">×</button>
      </div>
      <div className="widget-caption">
        <span className="widget-title">{track ? track.title : 'ReaTune'}</span>
        <span className="widget-sub">{playing ? '● live' : 'idle'}</span>
      </div>
    </motion.div>
  )
}

export default function App() {
  const [tracks, setTracks] = useState<Track[]>([])
  const [current, setCurrent] = useState<Track | null>(null)
  const [playing, setPlaying] = useState(false)
  const [widgetOpen, setWidgetOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [hasRoot, setHasRoot] = useState(false)
  const [widgetSettings, setWidgetSettings] = useState<WidgetSettings>({
    beatStrength: 1,
    colorMode: 0,
  })
  const [showSettings, setShowSettings] = useState(false)
  const [showSpotifyInput, setShowSpotifyInput] = useState(false)
  const [eqGains, setEqGains] = useState<number[]>(() => engine.eqArray())
  const [enhance, setEnhance] = useState({ ...engine.enhance })
  const [spotifyUrl, setSpotifyUrl] = useState('')
  const rootRef = useRef<FileSystemDirectoryHandle | null>(null)
  const listRef = useRef<Track[]>([])
  listRef.current = tracks

  // anime.js interface animations
  useEffect(() => { initFx() }, [])

  // engine -> react bridge
  useEffect(() => engine.subscribe(() => {
    setPlaying(engine.playing)
    setCurrent(engine.track)
  }), [])

  // auto-advance on natural end
  useEffect(() => {
    const onEnded = () => {
      const list = listRef.current
      const cur = engine.track
      if (!cur || list.length === 0) return
      const ix = list.findIndex(t => t.id === cur.id)
      const nxt = list[(ix + 1) % list.length]
      if (nxt) void playTrack(nxt)
    }
    window.addEventListener('reatune:ended', onEnded)
    return () => window.removeEventListener('reatune:ended', onEnded)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const applyAccent = useCallback((t: Track | null) => {
    if (t?.color) document.documentElement.style.setProperty('--accent', t.color)
  }, [])

  const playTrack = useCallback(async (t: Track) => {
    setCurrent(t)
    applyAccent(t)
    try {
      await engine.play(t)
    } catch (e) {
      console.error('play failed', e)
      setStatus('Could not play track')
    }
  }, [applyAccent])

  const enrichLocalTracks = useCallback(async (tracks: Track[]) => {
    // Try to fetch iTunes metadata for tracks that have "Artist - Track" format
    for (const track of tracks) {
      if (track.artUrl) continue // already has art
      const meta = parseLocalTrackMetadata(track.title)
      if (meta.artist && meta.track) {
        const itunes = await searchItunes(meta.artist, meta.track)
        if (itunes) {
          const art = await fetchItunesArtwork(itunes.artworkUrl600)
          if (art) {
            track.artUrl = art
            track.color = await dominantColor(art)
          }
        }
      }
    }
    setTracks([...tracks])
  }, [])

  const applyScanned = useCallback((found: Track[]) => {
    setTracks(found)
    setStatus(found.length ? `${found.length} tracks` : 'No audio files found')
    // prefetch decode of first few for durations
    for (const t of found.slice(0, 30)) {
      void engine.decode(t).then(() => {
        t.duration = t.buffer?.duration
        setTracks(ts => [...ts])
      }).catch(() => {})
    }
    // enrich with iTunes metadata for tracks with "Artist - Track" format
    void enrichLocalTracks(found)
  }, [enrichLocalTracks])

  const scan = useCallback(async (root: FileSystemDirectoryHandle) => {
    rootRef.current = root
    setHasRoot(true)
    void saveRootHandle(root)
    setStatus('Scanning…')
    try {
      applyScanned(await scanDirectory(root))
    } catch (e) {
      console.error(e)
      setStatus('Scan failed')
    }
  }, [applyScanned])

  const scanPath = useCallback(async (path: string) => {
    setHasRoot(true)
    saveNativeRoot(path)
    setStatus('Scanning…')
    try {
      applyScanned(await scanNative(path))
    } catch (e) {
      console.error(e)
      setStatus('Scan failed')
    }
  }, [applyScanned])

  const pickFolder = useCallback(async () => {
    if (isTauri) {
      try {
        const p = await pickDirectoryNative()
        if (p) await scanPath(p)
      } catch (e) { console.error(e) }
      return
    }
    if (!window.showDirectoryPicker) {
      setStatus('This browser does not support folder picking — use Chrome/Edge.')
      return
    }
    try {
      const root = await window.showDirectoryPicker({ mode: 'read' })
      await scan(root)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') console.error(e)
    }
  }, [scan, scanPath])

  // resume last library on mount
  useEffect(() => {
    void (async () => {
      if (isTauri) {
        const p = loadNativeRoot()
        if (p) await scanPath(p)
        return
      }
      const root = await loadRootHandle()
      if (root) await scan(root)
    })()
  }, [scan, scanPath])

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (e.code === 'Space') { e.preventDefault(); engine.toggle() }
      else if (e.code === 'ArrowRight' && engine.track?.buffer) void engine.seek(engine.position() + 5)
      else if (e.code === 'ArrowLeft' && engine.track?.buffer) void engine.seek(engine.position() - 5)
      else if (e.code === 'ArrowUp') engine.setVolume(engine.volume + 0.05)
      else if (e.code === 'ArrowDown') engine.setVolume(engine.volume - 0.05)
      else if (e.code === 'KeyN') stepTrack(1)
      else if (e.code === 'KeyP') stepTrack(-1)
      else if (e.code === 'KeyW') setWidgetOpen(w => !w)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const stepTrack = useCallback((dir: 1 | -1) => {
    const list = listRef.current
    if (!list.length) return
    const ix = engine.track ? list.findIndex(t => t.id === engine.track!.id) : -1
    const nxt = list[((ix < 0 ? (dir === 1 ? 0 : list.length - 1) : ix + dir) % list.length + list.length) % list.length]
    void playTrack(nxt)
  }, [playTrack])

  const onSeek = useCallback((sec: number) => { void engine.seek(sec) }, [])

  const handleAddSpotify = useCallback(async () => {
    const raw = spotifyUrl.trim()
    const parsed = parseSpotifyUrl(raw)

    // direct audio file URL (mp3/flac/ogg/m4a/wav/aac)
    if (!parsed && /\.(mp3|flac|ogg|m4a|wav|aac|opus)(\?|#|$)/i.test(raw)) {
      const id = `url-${raw}`
      if (tracks.some(t => t.id === id)) {
        setStatus('Already in library')
        setShowSpotifyInput(false); setSpotifyUrl('')
        return
      }
      const name = decodeURIComponent(raw.split('/').pop()!.split('?')[0].replace(/\.[^.]+$/, '')) || 'Web track'
      const t: Track = { id, title: name, relPath: 'Web / Direct link', url: raw }
      setTracks(ts => [...ts, t])
      setStatus(`Added "${name}"`)
      void engine.decode(t).then(() => {
        t.duration = t.buffer?.duration
        setTracks(ts => [...ts])
      }).catch(() => setStatus('Added, but audio could not be decoded (CORS?)'))
      setShowSpotifyInput(false)
      setSpotifyUrl('')
      return
    }

    if (!parsed) {
      setStatus('Invalid URL — use a Spotify link or direct audio file URL')
      return
    }

    setShowSpotifyInput(false)
    setSpotifyUrl('')
    setStatus('Fetching Spotify…')
    const emb = await fetchSpotifyEmbed(parsed.type, parsed.id)
    if (!emb || !emb.tracks.length) {
      setStatus('Could not read that Spotify link')
      return
    }
    // build library tracks: iTunes artwork + 30s preview audio
    const made: Track[] = []
    const existing = new Set(tracks.map(t => t.id))
    let added = 0
    const limit = Math.min(emb.tracks.length, 100)
    for (const st of emb.tracks.slice(0, limit)) {
      const id = `sp-${st.uri.split(':').pop() ?? st.title}`
      if (existing.has(id)) continue
      const itunes = await searchItunes(st.artist, st.title)
      const t: Track = {
        id,
        title: st.title,
        relPath: `Spotify / ${emb.name}`,
        url: itunes?.previewUrl ?? st.previewUrl,
        duration: st.durationMs ? st.durationMs / 1000 : itunes ? itunes.trackTimeMillis / 1000 : undefined,
      }
      if (itunes) {
        const art = await fetchItunesArtwork(itunes.artworkUrl600)
        if (art) {
          t.artUrl = art
          t.color = await dominantColor(art)
        }
      }
      made.push(t)
      added++
      if (added % 10 === 0) setStatus(`Importing… ${added}/${limit}`)
    }
    if (made.length) {
      setTracks(ts => [...ts, ...made])
      setStatus(`Added ${made.length} tracks from "${emb.name}"`)
    } else {
      setStatus('All tracks already in library')
    }
  }, [spotifyUrl, tracks])

  return (
    <div className="app">
      <div className="aurora" aria-hidden="true" />
      <div className="app-body">
        <Sidebar
          trackCount={tracks.length}
          status={status}
          widgetOpen={widgetOpen}
          hasRoot={hasRoot}
          onToggleWidget={() => setWidgetOpen(w => !w)}
          onPickFolder={pickFolder}
          onRescan={() => {
            if (isTauri) {
              const p = loadNativeRoot()
              if (p) void scanPath(p)
            } else if (rootRef.current) void scan(rootRef.current)
          }}
          onAddSpotify={() => setShowSpotifyInput(true)}
        />
        <main className="main">
          <div className="topbar">
            <input
              className="search"
              placeholder="Search your library…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <button
              className={`settings-toggle${showSettings ? ' is-open' : ''}`}
              onClick={() => setShowSettings(s => !s)}
              title="Settings"
              aria-label="Settings"
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3.2" />
                <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" />
              </svg>
            </button>
          </div>
          <TrackList
            tracks={tracks}
            query={query}
            currentId={current?.id ?? null}
            onPlay={t => void playTrack(t)}
          />
        </main>
      </div>
      <NowPlaying
        track={current}
        playing={playing}
        onToggle={() => engine.toggle()}
        onNext={() => stepTrack(1)}
        onPrev={() => stepTrack(-1)}
        onSeek={onSeek}
      />
      <AnimatePresence>
        {widgetOpen && (
          <WidgetOverlay track={current} playing={playing} onClose={() => setWidgetOpen(false)} settings={widgetSettings} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showSettings && (
          <motion.div
            className="settings-panel"
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            transition={{ type: 'spring', stiffness: 300, damping: 26 }}
          >
            <div className="settings-header">
              <h3>Settings</h3>
              <button className="settings-close" onClick={() => setShowSettings(false)}>×</button>
            </div>
            <div className="settings-section">
              <label className="settings-label">Beat Reaction</label>
              <div className="settings-buttons">
                {(['Subtle', 'Moderate', 'Intense'] as const).map((label, i) => (
                  <button
                    key={label}
                    className={`settings-btn ${widgetSettings.beatStrength === i ? 'active' : ''}`}
                    onClick={() => setWidgetSettings(s => ({ ...s, beatStrength: i }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-section">
              <label className="settings-label">Color Source</label>
              <div className="settings-buttons">
                {(['Album Art', 'Liquid Red', 'Custom'] as const).map((label, i) => (
                  <button
                    key={label}
                    className={`settings-btn ${widgetSettings.colorMode === i ? 'active' : ''}`}
                    onClick={() => setWidgetSettings(s => ({ ...s, colorMode: i }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-section">
              <label className="settings-label">Audio Enhance</label>
              <div className="settings-buttons">
                {([['normalize', 'Loudness Normalize'], ['compress', 'Dynamic Glue']] as const).map(([key, label]) => (
                  <button
                    key={key}
                    className={`settings-btn ${enhance[key] ? 'active' : ''}`}
                    onClick={() => {
                      engine.setEnhance(key, !engine.enhance[key])
                      setEnhance({ ...engine.enhance })
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="settings-hint">Normalize evens out quiet/loud tracks. Glue adds gentle compression for punch.</p>
            </div>
            <div className="settings-section">
              <label className="settings-label">Equalizer</label>
              <Equalizer
                gains={eqGains}
                onBand={(i, db) => {
                  engine.setEqBand(i, db)
                  setEqGains(engine.eqArray())
                }}
                onPreset={g => {
                  engine.setEqAll(g)
                  setEqGains(engine.eqArray())
                }}
              />
            </div>
            {current?.color && (
              <div className="settings-section">
                <label className="settings-label">Current Album Color</label>
                <div className="color-preview" style={{ backgroundColor: current.color }} />
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showSpotifyInput && (
          <motion.div
            className="spotify-modal"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
          >
            <div className="spotify-modal-content">
              <h3>Add Music</h3>
              <p className="spotify-hint">Paste a Spotify track/album/playlist URL, or a direct audio file link (.mp3, .flac, .ogg…)</p>
              <input
                className="spotify-input"
                type="url"
                placeholder="https://open.spotify.com/… or https://…/song.mp3"
                value={spotifyUrl}
                onChange={e => setSpotifyUrl(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') void handleAddSpotify() }}
              />
              <div className="spotify-buttons">
                <button className="btn btn-ghost" onClick={() => setShowSpotifyInput(false)}>Cancel</button>
                <button className="btn btn-primary" onClick={() => void handleAddSpotify()}>Add</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
