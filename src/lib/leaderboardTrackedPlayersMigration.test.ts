import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const migration076 = readFileSync(
  join(process.cwd(), 'migrations/076_leaderboard_tracked_players_only.sql'),
  'utf8'
)
const statements = migration076.replace(/^\s*--.*$/gm, '')

describe('Leaderboard tracked-players migration', () => {
  it('ranks only accounts with tracked score on both boards', () => {
    expect(statements).toContain('AND scores.season_score > 0')
    // Once in the ranker's all-time branch, once in the player count.
    const tracked =
      /COALESCE\(scores\.total_score, 0\)\s*-\s*COALESCE\(scores\.bonus_score, 0\) > 0/g
    expect(statements.match(tracked)).toHaveLength(2)
  })

  it('never deletes an account or its scores', () => {
    const deletes = statements.match(/DELETE FROM [\w.]+/g)
    expect(deletes).toEqual(['DELETE FROM public.leaderboard_ranks'])
    expect(statements).not.toMatch(/\b(TRUNCATE|DROP)\b/)
  })

  it('keeps both functions service-role only', () => {
    for (const fn of [
      'public.leaderboard_standings(TEXT, INTEGER)',
      'public.leaderboard_player_count()'
    ]) {
      expect(statements).toContain(
        `REVOKE ALL ON FUNCTION ${fn}\n    FROM PUBLIC, anon, authenticated;`
      )
      expect(statements).toContain(`GRANT EXECUTE ON FUNCTION ${fn}\n    TO service_role;`)
    }
  })
})
