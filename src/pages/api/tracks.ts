import type { APIRoute } from "astro"
import { LISTENBRAINZ_USERNAME } from "../../lib/config"
import { getSpotifyNowPlaying } from "../../lib/spotify"
import type { Option, Track } from "../../types"

export const prerender = false

const BASE = "https://api.listenbrainz.org/1"
const COVER_ART = "https://coverartarchive.org/release"
const MAX_AGE = 20_000
const NOW_PLAYING_MAX_AGE = 5_000

const cache = new Map<number, { at: number; tracks: Track[] }>()

type Listen = {
  listened_at?: number
  track_metadata: {
    artist_name: string
    track_name: string
    additional_info?: {
      recording_mbid?: string
      release_mbid?: string
      origin_url?: string
    }
    mbid_mapping?: {
      recording_mbid?: string
      caa_release_mbid?: string
      release_mbid?: string
    }
  }
}

const get = async <T>(path: string): Promise<T> => {
  const token = process.env.LISTENBRAINZ_TOKEN ?? import.meta.env.LISTENBRAINZ_TOKEN
  const resp = await fetch(`${BASE}/user/${LISTENBRAINZ_USERNAME}/${path}`, {
    headers: token ? { Authorization: `Token ${token}` } : {}
  })
  if (!resp.ok) throw new Error(`ListenBrainz responded with ${resp.status}`)

  return ((await resp.json()) as { payload: T }).payload
}

const toTrack = (listen: Listen, nowplaying = false): Track => {
  const { track_metadata: meta } = listen
  const recording = meta.mbid_mapping?.recording_mbid ?? meta.additional_info?.recording_mbid
  const release =
    meta.mbid_mapping?.caa_release_mbid ?? meta.mbid_mapping?.release_mbid ?? meta.additional_info?.release_mbid

  return {
    name: meta.track_name,
    artist: meta.artist_name,
    image: release ? `${COVER_ART}/${release}/front-250` : null,
    url: meta.additional_info?.origin_url ?? (recording ? `https://musicbrainz.org/recording/${recording}` : ""),
    date: { uts: nowplaying ? "0" : String(listen.listened_at ?? 0) }, // keeps the {name, date} key unique per listen
    nowplaying
  }
}

const getRecentTracks = async (limit: number): Promise<Track[]> => {
  const [playing, recent] = await Promise.all([
    get<{ playing_now: boolean; listens: Listen[] }>("playing-now"),
    get<{ listens: Listen[] }>(`listens?count=${limit}`)
  ])

  const current = playing.playing_now ? playing.listens.slice(0, 1).map(l => toTrack(l, true)) : []
  return [...current, ...recent.listens.map(l => toTrack(l))]
}

let spotifyCache: { at: number; track: Option<Track> } | undefined

// undefined means Spotify is unavailable; null means nothing is playing
const getNowPlaying = async (): Promise<Option<Track> | undefined> => {
  if (spotifyCache && Date.now() - spotifyCache.at < NOW_PLAYING_MAX_AGE) return spotifyCache.track

  try {
    const track = await getSpotifyNowPlaying()
    spotifyCache = { at: Date.now(), track }
    return track
  } catch {
    return undefined
  }
}

const getTracks = async (limit: number): Promise<Track[]> => {
  const cached = cache.get(limit)
  let recent: Track[]

  if (cached && Date.now() - cached.at < MAX_AGE) {
    recent = cached.tracks
  } else {
    try {
      recent = (await getRecentTracks(limit)).slice(0, limit)
      cache.set(limit, { at: Date.now(), tracks: recent })
    } catch (e) {
      if (!cached) throw e
      recent = cached.tracks
    }
  }

  const spotify = await getNowPlaying()
  if (spotify === undefined) return recent

  // Spotify is live while ListenBrainz lags behind, so trust it over ListenBrainz's playing-now
  const history = recent.filter(t => !t.nowplaying)
  return (spotify ? [spotify, ...history] : history).slice(0, limit)
}

export const GET: APIRoute = async ({ url }) => {
  const limit = Number(url.searchParams.get("limit") ?? 15)
  const clamped = Math.max(1, Math.min(Number.isFinite(limit) ? limit : 15, 100))

  try {
    return Response.json(await getTracks(clamped))
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 })
  }
}
