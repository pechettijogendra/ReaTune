import type { FileSystemDirectoryHandle, FileSystemFileHandle, FileSystemHandleLike } from '@/lib/fs-types'
import type { Track } from '@/lib/types'
import { extractApic } from '@/lib/id3'
import { extractEmbeddedArt } from '@/lib/embedded-art'
import { dominantColor } from '@/lib/art'
import { listMedia, readHead, readBytes, type MediaEntry } from '@/lib/native'

const AUDIO_EXT = /\.(mp3|flac|wav|ogg|m4a|aac|aiff?|opus|wma)$/i
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i
const MAX_DEPTH = 10
const SKIP_DIRS = new Set(['node_modules', '.git', '$recycle.bin', 'system volume information'])

function stem(name: string): string {
  const base = name.replace(/\\/g, '/')
  const file = base.slice(base.lastIndexOf('/') + 1)
  const dot = file.lastIndexOf('.')
  const s = dot > 0 ? file.slice(0, dot) : file
  return s.replace(/[_-]+/g, ' ').trim() || file
}

/** Recursively collect audio file handles under `dir`. */
async function walk(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  depth: number,
  out: { handle: FileSystemFileHandle; relPath: string }[],
): Promise<void> {
  if (depth > MAX_DEPTH) return
  for await (const h of dir.values() as AsyncIterable<FileSystemHandleLike>) {
    if (h.kind === 'directory') {
      const d = h as FileSystemDirectoryHandle
      if (SKIP_DIRS.has(d.name.toLowerCase()) || d.name.startsWith('.')) continue
      await walk(d, `${prefix}${d.name}/`, depth + 1, out)
    } else {
      const f = h as FileSystemFileHandle
      if (AUDIO_EXT.test(f.name)) out.push({ handle: f, relPath: `${prefix}${f.name}` })
    }
  }
}

/**
 * Scan a directory handle for audio files. Also collects sibling cover art
 * (cover.*, folder.*, *.jpg matching the audio stem) per directory.
 */
export async function scanDirectory(root: FileSystemDirectoryHandle): Promise<Track[]> {
  const files: { handle: FileSystemFileHandle; relPath: string }[] = []
  await walk(root, '', 0, files)

  // Second pass: for each directory level we saw, note image files.
  // Simpler: walk again collecting images per directory prefix.
  const imagesByDir = new Map<string, { name: string; handle: FileSystemFileHandle }[]>()
  async function walkImgs(dir: FileSystemDirectoryHandle, prefix: string, depth: number) {
    if (depth > MAX_DEPTH) return
    for await (const h of dir.values() as AsyncIterable<FileSystemHandleLike>) {
      if (h.kind === 'directory') {
        const d = h as FileSystemDirectoryHandle
        if (SKIP_DIRS.has(d.name.toLowerCase()) || d.name.startsWith('.')) continue
        await walkImgs(d, `${prefix}${d.name}/`, depth + 1)
      } else {
        const f = h as FileSystemFileHandle
        if (IMAGE_EXT.test(f.name)) {
          const dir = prefix.slice(0, -1)
          const arr = imagesByDir.get(dir) ?? []
          arr.push({ name: f.name, handle: f })
          imagesByDir.set(dir, arr)
        }
      }
    }
  }
  await walkImgs(root, '/', 0)

  const tracks: Track[] = []
  for (const { handle, relPath } of files) {
    const t: Track = { id: relPath, title: stem(handle.name), relPath, handle }

    // Try embedded art (ID3 APIC / FLAC picture / Vorbis comment / MP4 covr), then sibling cover.
    try {
      const file = await handle.getFile()
      const ext = handle.name.split('.').pop()?.toLowerCase() ?? ''
      let pic: Uint8Array | null = null
      let mime = 'image/jpeg'
      if (ext === 'mp3') {
        const head = file.slice(0, Math.min(file.size, 256 * 1024))
        pic = extractApic(await head.arrayBuffer())
        if (pic) {
          mime = pic[0] === 0xff && pic[1] === 0xd8 ? 'image/jpeg'
            : pic[0] === 0x89 ? 'image/png'
            : pic[0] === 0x47 ? 'image/gif'
            : 'image/jpeg'
        }
      } else {
        const head = await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer()
        const e = extractEmbeddedArt(head, ext)
        if (e) { pic = e.bytes; mime = e.mime }
      }
      if (pic) {
        t.artUrl = URL.createObjectURL(new Blob([pic.buffer as ArrayBuffer], { type: mime }))
      }
    } catch { /* no embedded art */ }

    if (!t.artUrl) {
      const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : ''
      const imgs = imagesByDir.get(dir) ?? []
      const base = handle.name.replace(/\.[^.]+$/, '').toLowerCase()
      const cover =
        imgs.find(i => /^(cover|folder|album|front)/i.test(i.name)) ??
        imgs.find(i => i.name.toLowerCase().startsWith(base)) ??
        imgs[0]
      if (cover) {
        try {
          const f = await cover.handle.getFile()
          t.artUrl = URL.createObjectURL(f)
        } catch { /* ignore */ }
      }
    }

    tracks.push(t)
  }

  tracks.sort((a, b) => a.title.localeCompare(b.title))

  // Kick off dominant-color extraction in the background.
  for (const t of tracks) {
    if (t.artUrl) {
      const url = t.artUrl
      void dominantColor(url).then(c => { t.color = c })
    }
  }

  return tracks
}

/**
 * Native (Tauri) scan: same result as scanDirectory but uses Rust commands
 * for the recursive walk and byte reads. Tracks carry `nativePath` instead
 * of a FileSystemFileHandle.
 */
export async function scanNative(root: string): Promise<Track[]> {
  const entries = await listMedia(root)
  const audios = entries.filter(e => e.kind === 'audio')

  const imagesByDir = new Map<string, MediaEntry[]>()
  for (const e of entries) {
    if (e.kind !== 'image') continue
    const dir = e.rel.includes('/') ? e.rel.slice(0, e.rel.lastIndexOf('/')) : ''
    const arr = imagesByDir.get(dir) ?? []
    arr.push(e)
    imagesByDir.set(dir, arr)
  }

  const tracks: Track[] = []
  for (const e of audios) {
    const name = e.rel.slice(e.rel.lastIndexOf('/') + 1)
    const t: Track = { id: e.rel, title: stem(name), relPath: e.rel, nativePath: e.path }
    const ext = name.split('.').pop()?.toLowerCase() ?? ''

    try {
      const headLen = ext === 'mp3' ? 256 * 1024 : 1024 * 1024
      const head = new Uint8Array(await readHead(e.path, headLen)).buffer
      let pic: Uint8Array | null = null
      let mime = 'image/jpeg'
      if (ext === 'mp3') {
        pic = extractApic(head)
        if (pic) {
          mime = pic[0] === 0xff && pic[1] === 0xd8 ? 'image/jpeg'
            : pic[0] === 0x89 ? 'image/png'
            : pic[0] === 0x47 ? 'image/gif'
            : 'image/jpeg'
        }
      } else {
        const p = extractEmbeddedArt(head, ext)
        if (p) { pic = p.bytes; mime = p.mime }
      }
      if (pic) {
        t.artUrl = URL.createObjectURL(new Blob([pic.buffer as ArrayBuffer], { type: mime }))
      }
    } catch { /* no embedded art */ }

    if (!t.artUrl) {
      const dir = e.rel.includes('/') ? e.rel.slice(0, e.rel.lastIndexOf('/')) : ''
      const imgs = imagesByDir.get(dir) ?? []
      const base = name.replace(/\.[^.]+$/, '').toLowerCase()
      const cover =
        imgs.find(i => /^(cover|folder|album|front)/i.test(i.rel.slice(i.rel.lastIndexOf('/') + 1))) ??
        imgs.find(i => i.rel.slice(i.rel.lastIndexOf('/') + 1).toLowerCase().startsWith(base)) ??
        imgs[0]
      if (cover) {
        try {
          const bytes = await readBytes(cover.path)
          const u8 = new Uint8Array(bytes)
          const mime = cover.rel.match(/\.(png|jpe?g|webp|gif|bmp)$/i)?.[1].toLowerCase()
          const type = mime === 'png' ? 'image/png' : mime === 'webp' ? 'image/webp' : mime === 'gif' ? 'image/gif' : 'image/jpeg'
          t.artUrl = URL.createObjectURL(new Blob([u8.buffer as ArrayBuffer], { type }))
        } catch { /* ignore */ }
      }
    }

    tracks.push(t)
  }

  tracks.sort((a, b) => a.title.localeCompare(b.title))
  for (const t of tracks) {
    if (t.artUrl) {
      const url = t.artUrl
      void dominantColor(url).then(c => { t.color = c })
    }
  }
  return tracks
}

// ---------------------------------------------------------------------------
// Persistence: remember the last scanned root directory handle in IndexedDB.
// ---------------------------------------------------------------------------

const DB_NAME = 'reatune'
const STORE = 'kv'

function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE) }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

export async function loadRootHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDb()
    const h = await new Promise<any>((res, rej) => {
      const tx = db.transaction(STORE, 'readonly')
      const q = tx.objectStore(STORE).get('root')
      q.onsuccess = () => res(q.result)
      q.onerror = () => rej(q.error)
    })
    db.close()
    if (h && typeof h === 'object' && 'values' in h) {
      const perm = await (h as FileSystemDirectoryHandle).queryPermission?.({ mode: 'read' })
      if (perm === 'granted') return h as FileSystemDirectoryHandle
    }
    return null
  } catch {
    return null
  }
}

export async function saveRootHandle(h: FileSystemDirectoryHandle | null): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite')
      if (h) tx.objectStore(STORE).put(h, 'root')
      else tx.objectStore(STORE).delete('root')
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
    })
    db.close()
  } catch { /* persistence is best-effort */ }
}

