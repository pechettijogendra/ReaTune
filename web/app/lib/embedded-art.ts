/**
 * Embedded cover-art extraction for FLAC, OGG/Opus (Vorbis comments)
 * and M4A/MP4 (covr atom). MP3 ID3 APIC stays in id3.ts.
 */

interface Pic { bytes: Uint8Array; mime: string }

const u32be = (d: DataView, o: number) => d.getUint32(o, false)

// ---------------------------------------------------------------- FLAC ----

/** Parse a FLAC PICTURE block body -> image bytes + mime. */
function parseFlacPicture(d: Uint8Array): Pic | null {
  if (d.length < 32) return null
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let o = 0
  o += 4 + u32be(v, o)              // type(4) + description
  const mimeLen = u32be(v, o); o += 4
  const mime = new TextDecoder().decode(d.subarray(o, o + mimeLen)); o += mimeLen
  o += 16                            // width height depth colors
  const dataLen = u32be(v, o); o += 4
  if (!mime.startsWith('image/') || o + dataLen > d.length) return null
  return { bytes: d.subarray(o, o + dataLen), mime }
}

/** FLAC: "fLaC" + metadata blocks; type 6 = PICTURE. */
export function extractFlacArt(buf: ArrayBuffer): Pic | null {
  const b = new Uint8Array(buf)
  if (b.length < 8 || b[0] !== 0x66 || b[1] !== 0x4c || b[2] !== 0x61 || b[3] !== 0x43) return null // fLaC
  let o = 4 // skip "fLaC"
  while (o + 4 <= b.length) {
    const last = (b[o] & 0x80) !== 0
    const type = b[o] & 0x7f
    const len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]
    const body = o + 4
    if (type === 6 && body + len <= b.length) {
      const pic = parseFlacPicture(b.subarray(body, body + len))
      if (pic) return pic
    }
    o = body + len
    if (last) break
  }
  return null
}

// ------------------------------------------------- OGG / Opus comments ----

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function b64decode(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '')
  const out = new Uint8Array(Math.floor(clean.length * 3 / 4))
  let op = 0
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64.indexOf(clean[i]), c1 = B64.indexOf(clean[i + 1])
    const c2 = i + 2 < clean.length ? B64.indexOf(clean[i + 2]) : 64
    const c3 = i + 3 < clean.length ? B64.indexOf(clean[i + 3]) : 64
    const n = (c0 << 18) | (c1 << 12) | ((c2 < 0 ? 0 : c2) << 6) | (c3 < 0 ? 0 : c3)
    if (op < out.length) out[op++] = (n >> 16) & 255
    if (op < out.length) out[op++] = (n >> 8) & 255
    if (op < out.length) out[op++] = n & 255
  }
  return out.subarray(0, op)
}

/** Scan Vorbis/Opus comment packets for METADATA_BLOCK_PICTURE= (base64 FLAC picture). */
export function extractVorbisArt(buf: ArrayBuffer): Pic | null {
  const b = new Uint8Array(buf)
  const needle = new TextEncoder().encode('METADATA_BLOCK_PICTURE=')
  outer: for (let i = 0; i + needle.length < b.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (b[i + j] !== needle[j]) continue outer
    }
    // value runs until a non-base64 byte
    let e = i + needle.length
    while (e < b.length && /[A-Za-z0-9+/=]/.test(String.fromCharCode(b[e]))) e++
    const raw = b64decode(new TextDecoder().decode(b.subarray(i + needle.length, e)))
    const pic = parseFlacPicture(raw)
    if (pic) return pic
    return null // first match wins even if malformed
  }
  return null
}

// ------------------------------------------------------------- MP4/M4A ----

const CONTAINERS = new Set(['moov', 'udta', 'meta', 'ilst', '----'])

function readAtoms(b: Uint8Array, start: number, end: number, visit: (type: string, off: number, size: number) => boolean | void): boolean {
  let o = start
  while (o + 8 <= end) {
    const v = new DataView(b.buffer, b.byteOffset + o)
    let size = v.getUint32(0)
    let hdr = 8
    const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7])
    if (size === 1) { size = Number(v.getBigUint64(8)); hdr = 16 }
    else if (size === 0) size = end - o
    if (size < hdr || o + size > end) break
    const stop = visit(type, o + hdr, size - hdr)
    if (stop) return true
    o += size
  }
  return false
}

/** M4A/MP4: find covr atom -> embedded 'data' atom -> image bytes. */
export function extractMp4Art(buf: ArrayBuffer): Pic | null {
  const b = new Uint8Array(buf)
  let found: Pic | null = null

  const walk = (start: number, end: number, depth: number): void => {
    if (depth > 6 || found) return
    readAtoms(b, start, end, (type, off, size) => {
      if (type === 'covr') {
        // covr may wrap a 'data' atom, or hold raw image bytes after a type header
        const inner = b.subarray(off, off + size)
        if (inner[4] === 0x64 && inner[5] === 0x61 && inner[6] === 0x74 && inner[7] === 0x61) {
          // 'data' atom: 8-byte header + 4-byte type + image
          const img = inner.subarray(16)
          found = sniffMime(img)
        } else {
          found = sniffMime(inner.subarray(8))
        }
        return true
      }
      if (CONTAINERS.has(type)) {
        // 'meta' has a 4-byte version/flags prefix before its children
        const childStart = type === 'meta' ? off + 4 : off
        walk(childStart, off + size, depth + 1)
        return found !== null
      }
      return false
    })
  }

  walk(0, b.length, 0)
  return found
}

function sniffMime(img: Uint8Array): Pic | null {
  if (img.length < 16) return null
  const mime = img[0] === 0xff && img[1] === 0xd8 ? 'image/jpeg'
    : img[0] === 0x89 ? 'image/png'
    : img[0] === 0x47 ? 'image/gif'
    : img[0] === 0x52 && img[1] === 0x49 ? 'image/webp'
    : null
  return mime ? { bytes: img, mime } : null
}

// ------------------------------------------------------------ dispatcher ----

/** Pick the right extractor by file extension. Reads from a File (slices as needed). */
export async function extractEmbeddedArt(file: File, ext: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const headSize = ext === 'mp3' ? 256 * 1024 : 1024 * 1024
  const head = await file.slice(0, Math.min(file.size, headSize)).arrayBuffer()
  switch (ext) {
    case 'flac': return extractFlacArt(head)
    case 'ogg': case 'oga': case 'opus': return extractVorbisArt(head)
    case 'm4a': case 'mp4': case 'aac': return extractMp4Art(head)
    default: return null
  }
}
