import { createServer } from "node:http"

const id = process.env.SPOTIFY_CLIENT_ID
const secret = process.env.SPOTIFY_CLIENT_SECRET
if (!id || !secret) throw new Error("Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env")

const redirect = "http://127.0.0.1:8888/callback"
const state = crypto.randomUUID()

const authorize = new URL("https://accounts.spotify.com/authorize")
authorize.search = new URLSearchParams({
  client_id: id,
  response_type: "code",
  redirect_uri: redirect,
  scope: "user-read-currently-playing",
  state
}).toString()

console.log(`Open this URL and approve:\n\n${authorize}\n`)

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirect)
  const reply = (status: number, text: string) => res.writeHead(status).end(text)

  if (url.pathname !== "/callback") return reply(404, "Not found")
  if (url.searchParams.get("state") !== state) return reply(400, "State mismatch")

  const code = url.searchParams.get("code")
  if (!code) return reply(400, `Spotify error: ${url.searchParams.get("error")}`)

  const resp = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect })
  })
  const body = (await resp.json()) as { refresh_token?: string }

  if (body.refresh_token) {
    console.log(`Add this to .env:\n\nSPOTIFY_REFRESH_TOKEN=${body.refresh_token}\n`)
    reply(200, "Done, you can close this tab.")
  } else {
    console.error("Token exchange failed:", body)
    reply(500, "Token exchange failed, see terminal")
  }
  server.close()
})

server.listen(8888, "127.0.0.1")
