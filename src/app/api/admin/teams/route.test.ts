import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { db } = await vi.hoisted(async () => {
  const { createMemoryDb } = await import('@/lib/auth/__fixtures__/memoryDb')
  return { db: createMemoryDb() }
})

vi.mock('@/lib/supabaseServer', () => ({ createServiceClient: () => db.client }))
vi.mock('@/lib/staffAuth', () => ({ getStaffUser: async () => ({ ok: true }) }))
vi.mock('@/lib/teams', () => ({ getTeamSeatUsage: async () => 0 }))

import { GET } from './route'

const team = (values: Record<string, unknown>) => ({
  team_review_status: 'pending',
  twitter_profile_image: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
  ...values
})

async function providers() {
  const response = await GET(new NextRequest('http://localhost:3000/api/admin/teams'))
  const { teams } = await response.json()
  return teams.map((row: Record<string, unknown>) => [
    row.userId,
    row.provider_hint,
    row.provider_user_id
  ])
}

beforeEach(() => {
  db.reset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.tables.users = [
    team({ id: 3, twitter_id: '30' }),
    team({ id: 2, twitter_id: '20' }),
    team({ id: 1, twitter_id: 'google:10', twitter_profile_image: null })
  ]
  db.tables.user_identities = [
    // Not what the avatar suggests: the identity is what counts.
    { user_id: 3, provider: 'github', provider_user_id: '30', last_login_at: '2026-01-01' },
    { user_id: 1, provider: 'google', provider_user_id: '10', last_login_at: '2026-01-01' }
  ]
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('GET /api/admin/teams provider identity', () => {
  it('comes from user_identities, or from the account when it has none', async () => {
    expect(await providers()).toEqual([
      [3, 'github', '30'],
      [2, 'x', '20'],
      [1, 'google', '10']
    ])
  })

  it('still lists the queue when identities cannot be read', async () => {
    db.failReads.add('user_identities')

    expect(await providers()).toEqual([
      [3, 'x', '30'],
      [2, 'x', '20'],
      [1, 'unknown', 'google:10']
    ])
  })
})
