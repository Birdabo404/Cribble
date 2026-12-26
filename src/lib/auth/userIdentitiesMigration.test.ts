import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const migration077 = readFileSync(
  join(process.cwd(), 'migrations/077_user_identities.sql'),
  'utf8'
)
const statements = migration077.replace(/^\s*--.*$/gm, '')

describe('User identities migration', () => {
  it('leaves every existing account and session alone', () => {
    // Rolling back is redeploying the previous release, which only works
    // while users rows still look the way that release wrote them.
    expect(statements).not.toMatch(/\b(UPDATE\s+public|DELETE\s+FROM|TRUNCATE|DROP|RENAME)\b/i)
    expect(statements).not.toMatch(/ALTER TABLE (?!public\.user_identities\b)/)
    expect(statements).not.toContain('user_sessions')
  })

  it('can run again without moving an identity', () => {
    expect(statements).toContain('CREATE TABLE IF NOT EXISTS public.user_identities')
    expect(statements).toContain('ON CONFLICT (provider, provider_user_id) DO NOTHING')
    expect(statements.match(/CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/g)).toBeNull()
  })

  it('keys an identity by provider as well as id', () => {
    expect(statements).toContain("CHECK (provider IN ('github', 'x', 'google'))")
    expect(statements).toContain('UNIQUE (provider, provider_user_id)')
  })

  it('is service-role only', () => {
    expect(statements).toContain('ALTER TABLE public.user_identities ENABLE ROW LEVEL SECURITY;')
    expect(statements).not.toContain('CREATE POLICY')
    for (const object of ['TABLE public.user_identities', 'SEQUENCE public.user_identities_id_seq']) {
      expect(statements).toContain(`REVOKE ALL ON ${object} FROM PUBLIC, anon, authenticated;`)
    }
    expect(statements.match(/GRANT .*;/g)).toEqual([
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_identities TO service_role;',
      'GRANT USAGE, SELECT ON SEQUENCE public.user_identities_id_seq TO service_role;'
    ])
  })

  it('makes handles unique for Google accounts only', () => {
    // Pairs of GitHub and X accounts already share one, so an index over
    // every account could not be built.
    expect(statements).toMatch(
      /UNIQUE INDEX IF NOT EXISTS users_google_handle_key\s+ON public\.users \(LOWER\(twitter_username\)\)\s+WHERE twitter_id LIKE 'google:%';/
    )
  })
})
