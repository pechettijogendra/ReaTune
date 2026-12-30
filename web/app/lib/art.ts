/** Dominant-color extraction from album artwork. */

function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

/**
 * Average the most saturated pixels of an image (downscaled to 32x32).
 * Falls back to the ReaTune crimson when the art has no color.
 */
export async function dominantColor(url: string): Promise<string> {
  const fallback = '#e0112f'
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const S = 32
    const cv = document.createElement('canvas')
    cv.width = S
    cv.height = S
    const cx = cv.getContext('2d', { willReadFrequently: true })
    if (!cx) return fallback
    cx.drawImage(img, 0, 0, S, S)
    const d = cx.getImageData(0, 0, S, S).data

    let r = 0, g = 0, b = 0, wsum = 0
    for (let i = 0; i < d.length; i += 4) {
      const pr = d[i], pg = d[i + 1], pb = d[i + 2]
      const mx = Math.max(pr, pg, pb), mn = Math.min(pr, pg, pb)
      const sat = mx === 0 ? 0 : (mx - mn) / mx
      const lum = (pr + pg + pb) / 3
      // weight: prefer saturated, mid-luminance pixels (skip near-black/white)
      const w = sat * (1 - Math.abs(lum - 128) / 255)
      if (w <= 0.05) continue
      r += pr * w; g += pg * w; b += pb * w; wsum += w
    }
    if (wsum < 1) return fallback
    return rgbToHex(r / wsum, g / wsum, b / wsum)
  } catch {
    return fallback
  }
}
