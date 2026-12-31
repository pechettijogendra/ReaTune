import type { FileSystemFileHandle } from '@/lib/fs-types'

/** A playable library track. */
export interface Track {
  /** Stable id (relative path or name). */
  id: string
  /** Display title (file stem). */
  title: string
  /** Path relative to the scanned root. */
  relPath: string
  /** Browser file handle for reading bytes (local files, web build). */
  handle?: FileSystemFileHandle
  /** Absolute file path (desktop/mobile build via Tauri). */
  nativePath?: string
  /** Remote audio URL (e.g. iTunes preview) for stream tracks. */
  url?: string
  /** Embedded/folder artwork as object URL, if found. */
  artUrl?: string
  /** Dominant album color as #rrggbb, if art exists. */
  color?: string
  /** Duration seconds, once decoded. */
  duration?: number
  /** Cached decoded AudioBuffer (current/prefetched tracks only). */
  buffer?: AudioBuffer
  /** Measured RMS loudness 0..1, for normalization. */
  rms?: number
  /** Measured peak amplitude 0..1, for normalization ceiling. */
  peak?: number
}
