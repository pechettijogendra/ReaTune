import type { Track } from '@/lib/types'

/**
 * ReaTune playback engine: Web Audio decode + AnalyserNode spectrum tap.
 * Singleton; React subscribes via `subscribe`/`getSnapshot`.
 *
 * The analyser feeds 24 log-spaced magnitude bands (40 Hz..Nyquist) that the
 * liquid widget maps onto its blob edge — real beat-reactive visuals.
 */

export const BANDS = 24
const BAND_LO = 40

/** 10-band ISO EQ: centre frequencies (Hz) and gain limits (dB). */
export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
export const EQ_DB_MAX = 12

type Listener = () => void

class Engine {
  private ctx: AudioContext | null = null
  private gain: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private eqNodes: BiquadFilterNode[] = []
  private comp: DynamicsCompressorNode | null = null
  private normGain: GainNode | null = null
  private source: AudioBufferSourceNode | null = null
  private freq: Uint8Array<ArrayBuffer> | null = null

  track: Track | null = null
  playing = false
  /** Seek offset within the buffer when (re)starting, seconds. */
  private offset = 0
  private startedAt = 0

  volume = 0.8
  /** Per-band EQ gain in dB (-12..+12). */
  readonly eq = new Float32Array(EQ_FREQS.length)
  /** Audio enhancement toggles. */
  readonly enhance = { normalize: true, compress: true }
  /** Smoothed band energies 0..1 for the widget. */
  readonly bands = new Float32Array(BANDS)
  /** Smoothed overall level 0..1. */
  level = 0

  private listeners = new Set<Listener>()

  constructor() {
    // Load persisted enhance flags early so UI state is correct pre-decode.
    try {
      const raw = localStorage.getItem('reatune-enhance')
      if (raw) {
        const s = JSON.parse(raw) as Partial<typeof this.enhance>
        if (typeof s.normalize === 'boolean') this.enhance.normalize = s.normalize
        if (typeof s.compress === 'boolean') this.enhance.compress = s.compress
      }
    } catch { /* noop */ }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit() {
    for (const fn of this.listeners) fn()
  }

  /** Lazily create the AudioContext (must be called from a user gesture once). */
  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.gain = this.ctx.createGain()
      this.gain.gain.value = this.volume
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 2048
      this.analyser.smoothingTimeConstant = 0.55
      this.freq = new Uint8Array(this.analyser.frequencyBinCount)
      // EQ chain: source -> analyser -> 10 biquads -> gain -> out
      let prev: AudioNode = this.analyser
      const saved = this.loadEq()
      this.eqNodes = EQ_FREQS.map((f, i) => {
        const n = this.ctx!.createBiquadFilter()
        n.type = 'peaking'
        n.frequency.value = f
        n.Q.value = f <= 250 ? 0.9 : 1.1
        const db = saved?.[i] ?? 0
        this.eq[i] = db
        n.gain.value = db
        prev.connect(n)
        prev = n
        return n
      })
      // chain tail: last eq node -> compressor -> normalization gain -> volume gain
      const lastEq = this.eqNodes[this.eqNodes.length - 1] ?? this.analyser
      this.comp = this.ctx.createDynamicsCompressor()
      this.normGain = this.ctx.createGain()
      lastEq.connect(this.comp)
      this.comp.connect(this.normGain)
      this.normGain.connect(this.gain)
      this.gain.connect(this.ctx.destination)
      this.initEnhance()
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  /** Decode (and cache) a track's audio. Call after a user gesture. */
  async decode(t: Track): Promise<AudioBuffer> {
    if (t.buffer) return t.buffer
    const ctx = this.ensureCtx()
    const raw = t.url
      ? await (await fetch(t.url)).arrayBuffer()
      : t.nativePath
        ? await (async () => {
            const { readBytes } = await import('@/lib/native')
            const bytes = await readBytes(t.nativePath!)
            return new Uint8Array(bytes).buffer as ArrayBuffer
          })()
        : await (await t.handle!.getFile()).arrayBuffer()
    const audio = await ctx.decodeAudioData(raw)
    t.buffer = audio
    t.duration = audio.duration
    this.measureLoudness(t, audio)
    return audio
  }

  /** Decimated RMS/peak scan for loudness normalization (cached on the track). */
  private measureLoudness(t: Track, buf: AudioBuffer): void {
    if (t.rms !== undefined) return
    const ch = buf.getChannelData(0)
    const step = Math.max(1, Math.floor(ch.length / 400_000))
    let sum = 0, peak = 0, n = 0
    for (let i = 0; i < ch.length; i += step) {
      const v = ch[i]
      sum += v * v
      const a = v < 0 ? -v : v
      if (a > peak) peak = a
      n++
    }
    t.rms = n ? Math.sqrt(sum / n) : 0
    t.peak = peak
  }

  /** Target RMS for normalization (~-16 LUFS-ish for typical masters). */
  private static readonly NORM_TARGET = 0.16

  /** Gain needed to bring this track to the target loudness, peak-safe. */
  private normGainFor(t: Track): number {
    if (!this.enhance.normalize || !t.rms || t.rms <= 0.001) return 1
    let g = Engine.NORM_TARGET / t.rms
    // never clip: keep peak under ~-0.2 dBFS
    if (t.peak && t.peak * g > 0.98) g = 0.98 / t.peak
    return Math.max(0.5, Math.min(3.5, g))
  }

  /** Apply enhance toggles to the live nodes + persistence. */
  applyEnhance(): void {
    if (this.comp && this.ctx) {
      const on = this.enhance.compress
      this.comp.threshold.setTargetAtTime(on ? -18 : 0, this.ctx.currentTime, 0.05)
      this.comp.knee.setTargetAtTime(on ? 12 : 0, this.ctx.currentTime, 0.05)
      this.comp.ratio.setTargetAtTime(on ? 4 : 1, this.ctx.currentTime, 0.05)
      this.comp.attack.setTargetAtTime(on ? 0.003 : 0.02, this.ctx.currentTime, 0.05)
      this.comp.release.setTargetAtTime(on ? 0.25 : 0.3, this.ctx.currentTime, 0.05)
    }
    try { localStorage.setItem('reatune-enhance', JSON.stringify(this.enhance)) } catch { /* noop */ }
  }

  /** Apply persisted enhance settings once nodes exist. */
  initEnhance(): void {
    this.applyEnhance()
  }

  setEnhance(key: 'normalize' | 'compress', on: boolean): void {
    this.enhance[key] = on
    this.applyEnhance()
    this.emit()
  }

  /** Current playback position in seconds. */
  position(): number {
    if (!this.track?.buffer) return 0
    if (!this.playing) return this.offset
    const el = this.ctx ? this.ctx.currentTime - this.startedAt : 0
    return Math.min(this.offset + el, this.track.buffer.duration)
  }

  /** Play a track from `offsetSec` (default: resume/0). */
  async play(t: Track, offsetSec = 0): Promise<void> {
    const ctx = this.ensureCtx()
    const buf = await this.decode(t)
    this.stopSource()
    this.track = t
    this.offset = Math.max(0, Math.min(offsetSec, buf.duration - 0.05))
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(this.analyser!)
    src.onended = () => {
      // Natural end (not a manual stop): report to UI for auto-advance.
      if (this.source === src) {
        this.playing = false
        this.offset = buf.duration
        this.emit()
        window.dispatchEvent(new CustomEvent('reatune:ended'))
      }
    }
    this.source = src
    this.startedAt = ctx.currentTime - this.offset
    if (this.normGain) {
      const g = this.normGainFor(t)
      this.normGain.gain.cancelScheduledValues(ctx.currentTime)
      this.normGain.gain.setTargetAtTime(g, ctx.currentTime, 0.08)
    }
    src.start(0, this.offset)
    this.playing = true
    this.emit()
  }

  pause(): void {
    if (!this.playing || !this.ctx) return
    this.offset = this.position()
    this.stopSource()
    this.playing = false
    this.emit()
  }

  resume(): void {
    if (!this.track || this.playing) return
    void this.play(this.track, this.offset)
  }

  /** Play/pause toggle. Returns nothing; UI reads `playing`. */
  toggle(): void {
    if (this.playing) this.pause()
    else this.resume()
  }

  /** Seek within the current track (seconds). */
  async seek(sec: number): Promise<void> {
    if (!this.track) return
    const wasPlaying = this.playing
    const off = Math.max(0, Math.min(sec, (this.track.buffer?.duration ?? sec)))
    this.offset = off
    if (wasPlaying) {
      await this.play(this.track, off)
    } else {
      this.emit()
    }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v))
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02)
    }
    this.emit()
  }

  /** Current EQ gains as a plain array (for React state). */
  eqArray(): number[] {
    return Array.from(this.eq)
  }

  private loadEq(): number[] | null {
    try {
      const raw = localStorage.getItem('reatune-eq')
      if (!raw) return null
      const arr = JSON.parse(raw) as number[]
      return arr.length === EQ_FREQS.length ? arr : null
    } catch { return null }
  }

  private saveEq(): void {
    try { localStorage.setItem('reatune-eq', JSON.stringify(Array.from(this.eq))) } catch { /* noop */ }
  }

  /** Set one EQ band's gain in dB. */
  setEqBand(i: number, db: number): void {
    if (i < 0 || i >= EQ_FREQS.length) return
    const v = Math.max(-EQ_DB_MAX, Math.min(EQ_DB_MAX, db))
    this.eq[i] = v
    const node = this.eqNodes[i]
    if (node && this.ctx) node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03)
    this.saveEq()
    this.emit()
  }

  /** Set all EQ bands at once (preset or reset). */
  setEqAll(gains: number[]): void {
    gains.forEach((db, i) => this.setEqBand(i, db))
  }

  private stopSource(): void {
    if (this.source) {
      const s = this.source
      this.source = null
      s.onended = null
      try { s.stop() } catch { /* already stopped */ }
      try { s.disconnect() } catch { /* noop */ }
    }
  }

  /** Stop everything (used on library reset). */
  stop(): void {
    this.stopSource()
    this.track = null
    this.playing = false
    this.offset = 0
    this.emit()
  }

  /**
   * Refresh `bands`/`level` from the analyser. Call once per animation frame.
   * Bands are log-spaced 40 Hz..Nyquist, normalized 0..1 with a soft gamma.
   */
  sample(): void {
    if (!this.analyser || !this.freq) {
      this.bands.fill(0)
      this.level = 0
      return
    }
    this.analyser.getByteFrequencyData(this.freq)
    const nyq = this.ctx ? this.ctx.sampleRate / 2 : 24000
    const binHz = nyq / this.freq.length
    const logLo = Math.log(BAND_LO)
    const logHi = Math.log(nyq)
    let sum = 0
    let cnt = 0
    for (let bIdx = 0; bIdx < BANDS; bIdx++) {
      const f0 = Math.exp(logLo + ((logHi - logLo) * bIdx) / BANDS)
      const f1 = Math.exp(logLo + ((logHi - logLo) * (bIdx + 1)) / BANDS)
      const i0 = Math.max(1, Math.floor(f0 / binHz))
      const i1 = Math.min(this.freq.length - 1, Math.max(i0 + 1, Math.ceil(f1 / binHz)))
      let acc = 0
      for (let i = i0; i <= i1; i++) acc += this.freq[i]
      const v = acc / ((i1 - i0 + 1) * 255)
      // perceptual lift + smooth attack/decay
      const target = Math.pow(v, 0.7)
      const cur = this.bands[bIdx]
      this.bands[bIdx] = cur + (target - cur) * (target > cur ? 0.55 : 0.18)
      if (bIdx < 6) { sum += this.bands[bIdx]; cnt++ }
    }
    const lvl = cnt ? sum / cnt : 0
    this.level += (lvl - this.level) * (lvl > this.level ? 0.5 : 0.1)
  }
}

export const engine = new Engine()
