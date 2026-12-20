import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const TEAM_AVATAR_FILES = [
  'src/components/premium/TeamMiniLogo.tsx',
  'src/components/leaderboard/TeamBoard.tsx',
  'src/components/teams/TeamsDirectory.tsx',
  'src/components/teams/ApplyModal.tsx',
  'src/components/teams/TeamDashboard.tsx',
  'src/app/(app)/team/invites/page.tsx',
  'src/app/(app)/team/page.tsx',
  'src/app/(app)/u/[username]/panes/AffiliatesPane.tsx'
]

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

describe('team avatar live-refresh handles', () => {
  it('passes handle on every Avatar rendered in team surfaces', () => {
    for (const relPath of TEAM_AVATAR_FILES) {
      const code = stripComments(readFileSync(path.resolve(process.cwd(), relPath), 'utf8'))
      const avatars = code.match(/<Avatar\b[^>]*\/>/g) ?? []
      expect(avatars.length, `${relPath} should contain at least one <Avatar />`).toBeGreaterThan(0)
      for (const tag of avatars) {
        expect(tag, `${relPath}: ${tag}`).toMatch(/\bhandle=/)
      }
    }
  })

  it('passes handle on team notifications and admin team review avatars', () => {
    const adminTeams = stripComments(
      readFileSync(path.resolve(process.cwd(), 'src/app/admin/teams/page.tsx'), 'utf8')
    )
    expect(adminTeams).toMatch(/<AdminAvatar\b[^>]*\bhandle=/)

    const notifBell = stripComments(
      readFileSync(
        path.resolve(process.cwd(), 'src/components/dashboard-v3/NotificationBell.tsx'),
        'utf8'
      )
    )
    expect(notifBell).toMatch(/src=\{team\.avatarUrl\}[\s\S]{0,160}\bhandle=\{team\.username\}/)
  })
})
