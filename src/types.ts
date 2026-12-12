export type Option<T> = T | null

export type Track = {
  name: string
  artist: string
  image: Option<string>
  url: string
  date: {
    uts: string
  }
  nowplaying?: boolean
}

export type Friend = {
  name: string
  href: string
  githubID: number
}

export type Repo = {
  name: string
  description: Option<string>
  url: string
  homepageUrl: Option<string>
  stargazerCount: number
  forkCount: number
  primaryLanguage: Option<{
    name: string
    color: Option<string>
  }>
}
