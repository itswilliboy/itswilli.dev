import type { Option, Track } from "../types"

const ACCOUNTS = "https://accounts.spotify.com/api/token"
const API = "https://api.spotify.com/v1"

const env = (key: string) => process.env[key] ?? (import.meta.env as Record<string, string | undefined>)[key]

let access: Option<{ token: string; expires: number }> = null

const getAccessToken = async (): Promise<string> => {
  if (access && Date.now() < access.expires) return access.token

  const id = env("SPOTIFY_CLIENT_ID")
  const secret = env("SPOTIFY_CLIENT_SECRET")
  const refresh = env("SPOTIFY_REFRESH_TOKEN")
  if (!id || !secret || !refresh) throw new Error("Spotify is not configured")

  const resp = await fetch(ACCOUNTS, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh })
  })
  if (!resp.ok) throw new Error(`Spotify auth responded with ${resp.status}`)

  const { access_token, expires_in } = (await resp.json()) as { access_token: string; expires_in: number }
  access = { token: access_token, expires: Date.now() + (expires_in - 60) * 1000 }
  return access.token
}

// The track currently playing on Spotify, or null if nothing is playing (or it's paused)
export const getSpotifyNowPlaying = async (): Promise<Option<Track>> => {
  const resp = await fetch(`${API}/me/player/currently-playing`, {
    headers: { Authorization: `Bearer ${await getAccessToken()}` }
  })
  if (resp.status === 204) return null
  if (!resp.ok) throw new Error(`Spotify responded with ${resp.status}`)

  const data = (await resp.json()) as {
    is_playing: boolean
    currently_playing_type: string
    item: Option<{
      name: string
      artists: { name: string }[]
      album: { images: { url: string; width: number }[] }
      external_urls: { spotify: string }
    }>
  }
  if (!data.is_playing || data.currently_playing_type !== "track" || !data.item) return null

  const { item } = data
  // images come largest first; pick the smallest that still covers the 80px card at 2x
  const image = [...item.album.images].reverse().find(i => i.width >= 160) ?? item.album.images[0]

  return {
    name: item.name,
    artist: item.artists.map(a => a.name).join(", "),
    image: image?.url ?? null,
    url: item.external_urls.spotify,
    date: { uts: "0" },
    nowplaying: true
  }
}
