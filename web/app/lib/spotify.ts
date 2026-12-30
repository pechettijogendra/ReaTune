export interface SpotifyTrack {
  id: string
  title: string
  artist: string
  album: string
  albumArt?: string
  previewUrl?: string
  duration?: number
}

export interface ItunesResult {
  trackId: number
  trackName: string
  artistName: string
  collectionName: string
  artworkUrl100: string
  artworkUrl600: string
  previewUrl: string
  trackTimeMillis: number
}

/** Parse Spotify URL to extract track/album/playlist ID */
export function parseSpotifyUrl(url: string): { type: 'track' | 'album' | 'playlist'; id: string } | null {
  const patterns = {
    track: /open\.spotify\.com\/track\/([a-zA-Z0-9]+)/,
    album: /open\.spotify\.com\/album\/([a-zA-Z0-9]+)/,
    playlist: /open\.spotify\.com\/playlist\/([a-zA-Z0-9]+)/,
  }

  for (const [type, pattern] of Object.entries(patterns)) {
    const match = url.match(pattern)
    if (match) {
      return { type: type as 'track' | 'album' | 'playlist', id: match[1] }
    }
  }
  return null
}

/** Search iTunes for metadata by artist + track name */
export async function searchItunes(artist: string, track: string): Promise<ItunesResult | null> {
  try {
    const query = encodeURIComponent(`${artist} ${track}`)
    const url = `https://itunes.apple.com/search?term=${query}&media=music&limit=1`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    if (data.results && data.results.length > 0) {
      return data.results[0] as ItunesResult
    }
    return null
  } catch (e) {
    console.error('iTunes search failed', e)
    return null
  }
}

/** Get track metadata from iTunes by track ID */
export async function getItunesTrack(trackId: number): Promise<ItunesResult | null> {
  try {
    const url = `https://itunes.apple.com/lookup?id=${trackId}&entity=song`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    if (data.results && data.results.length > 0) {
      return data.results[0] as ItunesResult
    }
    return null
  } catch (e) {
    console.error('iTunes lookup failed', e)
    return null
  }
}

/** Extract metadata from local track filename */
export function parseLocalTrackMetadata(title: string): { artist?: string; track?: string } {
  // Common patterns: "Artist - Track", "Artist - Album - Track", "Track"
  const parts = title.split(/\s*-\s*/).map(p => p.trim())
  if (parts.length >= 2) {
    return {
      artist: parts[0],
      track: parts.slice(1).join(' - '),
    }
  }
  return { track: title }
}

/** Fetch album art from iTunes and return as blob URL */
export async function fetchItunesArtwork(url: string): Promise<string | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return URL.createObjectURL(blob)
  } catch (e) {
    console.error('Failed to fetch artwork', e)
    return null
  }
}

export interface SpotifyEmbedTrack {
  uri: string
  title: string
  artist: string
  durationMs?: number
  previewUrl?: string
}

export interface SpotifyEmbedResult {
  name: string
  type: string
  tracks: SpotifyEmbedTrack[]
}

/**
 * Fetch a Spotify track/album/playlist via the public embed page
 * (proxied through the dev server — Spotify has no CORS).
 * Returns track names, artists, durations and 30s preview URLs.
 */
export async function fetchSpotifyEmbed(
  type: 'track' | 'album' | 'playlist',
  id: string,
): Promise<SpotifyEmbedResult | null> {
  try {
    const res = await fetch(`/spotify-embed/embed/${type}/${id}`)
    if (!res.ok) return null
    const html = await res.text()
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/)
    if (!m) return null
    // script JSON may contain HTML entities — decode via textarea
    const ta = document.createElement('textarea')
    ta.innerHTML = m[1]
    const data = JSON.parse(ta.value)
    const entity = data?.props?.pageProps?.state?.data?.entity
    if (!entity?.trackList) return null
    const tracks: SpotifyEmbedTrack[] = entity.trackList
      .filter((t: any) => t?.entityType === 'track' || t?.title)
      .map((t: any) => ({
        uri: t.uri ?? '',
        title: t.title ?? '',
        artist: (t.subtitle ?? '').replace(/ /g, ', '),
        durationMs: t.duration,
        previewUrl: t.audioPreview?.url,
      }))
      .filter((t: SpotifyEmbedTrack) => t.title)
    return {
      name: entity.name ?? entity.title ?? 'Spotify',
      type: entity.type ?? type,
      tracks,
    }
  } catch (e) {
    console.error('Spotify embed fetch failed', e)
    return null
  }
}
