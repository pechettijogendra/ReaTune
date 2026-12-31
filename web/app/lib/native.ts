/**
 * Tauri native bridge: directory picking + file reads when running inside
 * the desktop/mobile shell. The web build keeps using the File System
 * Access API instead.
 */
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'

export const isTauri =
  typeof window !== 'undefined' &&
  ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)

export interface MediaEntry {
  path: string
  rel: string
  kind: 'audio' | 'image'
}

/** Native folder picker -> absolute path, or null if cancelled. */
export async function pickDirectoryNative(): Promise<string | null> {
  const sel = await open({ directory: true, multiple: false, title: 'Choose your music folder' })
  return typeof sel === 'string' ? sel : null
}

export const listMedia = (dir: string) => invoke<MediaEntry[]>('list_media', { dir })
export const readHead = (path: string, len: number) => invoke<number[]>('read_head', { path, len })
export const readBytes = (path: string) => invoke<number[]>('read_bytes', { path })

export const NATIVE_ROOT_KEY = 'reatune-native-root'

export function loadNativeRoot(): string | null {
  try { return localStorage.getItem(NATIVE_ROOT_KEY) } catch { return null }
}
export function saveNativeRoot(p: string | null): void {
  try {
    if (p) localStorage.setItem(NATIVE_ROOT_KEY, p)
    else localStorage.removeItem(NATIVE_ROOT_KEY)
  } catch { /* noop */ }
}
