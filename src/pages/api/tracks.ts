import type { APIRoute } from "astro"
import { LISTENBRAINZ_USERNAME } from "../../lib/config"
import type { Track } from "../../types"

export const prerender = false

const BASE = "https://api.listenbrainz.org/1"
const COVER_ART = "https://coverartarchive.org/release"
const MAX_AGE = 20_000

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

export const GET: APIRoute = async ({ url }) => {
  const limit = Number(url.searchParams.get("limit") ?? 15)
  const clamped = Math.max(1, Math.min(Number.isFinite(limit) ? limit : 15, 100))

  const cached = cache.get(clamped)
  if (cached && Date.now() - cached.at < MAX_AGE) {
    return Response.json(cached.tracks)
  }

  try {
    const tracks = (await getRecentTracks(clamped)).slice(0, clamped)
    cache.set(clamped, { at: Date.now(), tracks })

    return Response.json(tracks)
  } catch (e) {
    if (cached) return Response.json(cached.tracks)
    return Response.json({ error: (e as Error).message }, { status: 502 })
  }
}
