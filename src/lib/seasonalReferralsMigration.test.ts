import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const migration078 = readFileSync(
  join(process.cwd(), 'migrations/078_seasonal_referrals.sql'),
  'utf8'
)
const statements = migration078.replace(/^\s*--.*$/gm, '')

describe('Seasonal referrals migration', () => {
  it('is additive and can run again', () => {
    expect(statements).not.toMatch(/\b(DELETE\s+FROM|TRUNCATE|DROP|RENAME)\b/i)
    expect(statements).toContain('ADD COLUMN IF NOT EXISTS season_id')
    expect(statements).toContain('CREATE INDEX IF NOT EXISTS')
    expect(statements).toContain('WHERE reward.season_id IS NULL')
  })

  it('counts only the season it stores against the cap', () => {
    expect(statements).toMatch(
      /AND points > 0\s+AND season_id IS NOT DISTINCT FROM v_season_id/
    )
    expect(statements).toContain('VALUES (p_referrer, p_referred, v_points, v_season_id)')
  })

  it('rewards a friend once across seasons', () => {
    expect(statements).toContain('ON CONFLICT (referred_user_id) DO NOTHING')
  })

  it('replaces the RPC in place and keeps it service-role only', () => {
    // A new argument would add an overload, and PostgREST could no longer
    // tell which one the app means.
    expect(statements).toMatch(
      /grant_referral_reward\(\s*p_referrer INTEGER,\s*p_referred INTEGER,\s*p_points INTEGER,\s*p_cap INTEGER\s*\)/
    )
    expect(statements.match(/GRANT .*;/g)).toEqual([
      'GRANT EXECUTE ON FUNCTION public.grant_referral_reward(INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;'
    ])
  })
})
