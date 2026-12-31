export type WrapPersonaId =
  | 'night-owl' | 'early-bird' | 'marathoner' | 'sprinter'
  | 'explorer' | 'loyalist' | 'token-burner' | 'newcomer'

export type WrapDay = { date: string; activeMs: number; tokens: number }

export type WrapTool = { name: string; company: string | null; activeMs: number; share: number }

export type WrapData = {
  version: 1
  user: { username: string; displayName: string | null; avatarUrl: string | null; isPro: boolean }
  range: {
    kind: 'year' | 'season'
    label: string
    start: string
    end: string
    timezone: string
    trackedSince: string | null
  }
  totals: { activeMs: number; activeDays: number; sessions: number; visits: number }
  topTools: WrapTool[]
  busiestDay: WrapDay | null
  longestStreak: { days: number; start: string; end: string } | null
  peakHour: number | null
  tokens: { total: number; costUsd: number | null; topModel: string | null; topAgent: string | null } | null
  rank: { position: number; outOf: number; percentile: number } | null
  daily: WrapDay[]
  persona: WrapPersonaId | null
  empty: boolean
}
