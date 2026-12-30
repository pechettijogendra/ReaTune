/**
 * Minimal ID3v2 parser: extracts the first APIC (attached picture) frame
 * from an MP3 file's leading bytes. Covers v2.2/2.3/2.4 header layouts.
 */

function synchsafe(b: Uint8Array, o: number): number {
  return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)
}

/** Returns image bytes for the first APIC frame, or null. */
export function extractApic(buf: ArrayBuffer): Uint8Array | null {
  const b = new Uint8Array(buf)
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return null // "ID3"
  const major = b[3]
  const size = synchsafe(b, 6)
  let off = 10
  const end = Math.min(10 + size, b.length)

  // Skip extended header if present (v2.3+ flag bit 0x40, v2.4 flag bit 0x40 too)
  while (off + 10 <= end) {
    const id = String.fromCharCode(b[off], b[off + 1], b[off + 2], b[off + 3])
    if (id === 'APIC') {
      let size: number
      let hdr = 10
      if (major === 4) {
        size = synchsafe(b, off + 4)
      } else if (major === 3) {
        size = (b[off + 4] << 24) | (b[off + 5] << 16) | (b[off + 6] << 8) | b[off + 7]
        hdr = 10
      } else {
        // v2.2: 3-char frame ids, 3-byte size
        size = (b[off + 4] << 16) | (b[off + 5] << 8) | b[off + 6]
        hdr = 6
      }
      const body = off + hdr
      if (body >= end) return null
      let p = body
      const enc = b[p++] // text encoding byte
      const isUtf16 = enc === 1 || enc === 2
      const mimeEnd = isUtf16 ? indexOf16(b, 0, p) : b.indexOf(0, p)
      if (mimeEnd < 0) return null
      const mime = new TextDecoder().decode(b.subarray(p, mimeEnd))
      p = mimeEnd + (isUtf16 ? 2 : 1)
      p += isUtf16 ? 2 : 1 // picture type
      const descEnd = isUtf16 ? indexOf16(b, 0, p) : b.indexOf(0, p)
      if (descEnd < 0) return null
      p = descEnd + (isUtf16 ? 2 : 1)
      if (!mime.startsWith('image/')) return null
      const img = b.subarray(p, Math.min(body + size, end))
      return img.length > 0 ? img : null
    }
    // skip this frame
    let fsize: number
    let fhdr: number
    if (major === 4) {
      fsize = synchsafe(b, off + 4)
      fhdr = 10
    } else if (major === 3) {
      fsize = (b[off + 4] << 24) | (b[off + 5] << 16) | (b[off + 6] << 8) | b[off + 7]
      fhdr = 10
    } else {
      // shouldn't happen: v2.2 ids are 3 chars, 'APIC' is 4 — bail
      return null
    }
    off += fhdr + fsize
  }
  return null
}

function indexOf16(b: Uint8Array, val: number, from: number): number {
  for (let i = from; i + 1 < b.length; i += 2) {
    if (b[i] === val && b[i + 1] === 0) return i
  }
  return -1
}
