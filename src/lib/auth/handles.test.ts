import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryDb } from '@/lib/auth/__fixtures__/memoryDb'
import { checkHandle, suggestHandle } from './handles'
import { handleProblem } from './signupRules'

const db = createMemoryDb()
const taken = (...handles: string[]) => {
  db.tables.users = handles.map((twitter_username, i) => ({ id: i + 1, twitter_username }))
}

beforeEach(() => {
  db.reset()
  vi.stubEnv('ADMIN_USERNAMES', 'TheOwner')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('handleProblem', () => {
  it.each(['ada', 'Ada_Lovelace', 'ada-1815', '1815', 'a'.repeat(20)])('allows %s', (handle) => {
    expect(handleProblem(handle)).toBeNull()
  })

  it.each([
    ['', 'at least 3'],
    ['ab', 'at least 3'],
    ['a'.repeat(21), 'at most 20'],
    ['ada lovelace', 'only letters'],
    ['ada.lovelace', 'only letters'],
    ['adá', 'only letters'],
    ['ada%', 'only letters'],
    ['@ada', 'only letters'],
    ['_ada', 'Start and end'],
    ['ada-', 'Start and end']
  ])('refuses "%s"', (handle, reason) => {
    expect(handleProblem(handle)).toContain(reason)
  })
})

describe('checkHandle', () => {
  it('finds a handle taken in any casing, by any kind of account', async () => {
    taken('AdaLovelace')
    expect(await checkHandle(db.client, 'adalovelace')).toBe('unavailable')
    expect(await checkHandle(db.client, 'ADALOVELACE')).toBe('unavailable')
    expect(await checkHandle(db.client, 'ada')).toBe('available')
  })

  it('does not trip over a handle two accounts already share', async () => {
    taken('ada', 'Ada')
    expect(await checkHandle(db.client, 'ada')).toBe('unavailable')
  })

  it('takes an underscore literally', async () => {
    taken('adaXlovelace')
    expect(await checkHandle(db.client, 'ada_lovelace')).toBe('available')
  })

  it.each(['theowner', 'TheOwner', 'birdabo', 'Cribble_AI', 'cribble', 'realCribble', 'Support'])(
    'keeps %s back',
    async (handle) => {
      expect(await checkHandle(db.client, handle)).toBe('unavailable')
    }
  )

  it('says so when it could not check', async () => {
    db.failReads.add('users')
    expect(await checkHandle(db.client, 'ada')).toBe('unknown')
  })
})

describe('suggestHandle', () => {
  const suggest = (name: string, email: string | null = null) =>
    suggestHandle(db.client, { name, email })

  it.each([
    ['Maria Santos', 'mariasantos'],
    ['José Ñandú-Peña', 'josenandupena'],
    ['Maria Isabella Concepcion Villanueva', 'mariaisabella'],
    ['Wolfeschlegelsteinhausenberger', 'wolfeschlegelsteinha'],
    ['2021-00123 Maria Santos', 'mariasantos'],
    ['Bo Li', 'boli']
  ])('makes one from the name %s', async (name, handle) => {
    expect(await suggest(name, 'someone@example.com')).toBe(handle)
  })

  it.each([
    ['is in another script', '李小龍', 'bruce.lee+cribble@example.com', 'brucelee'],
    ['would lose a letter', 'Łukasz Nowak', 'lukasz@example.com', 'lukasz'],
    ['is too short', 'Jo', 'jo.tan@example.com', 'jotan'],
    ['is missing', '', 'ada@example.com', 'ada']
  ])('goes by the address when the name %s', async (_case, name, email, handle) => {
    expect(await suggest(name, email)).toBe(handle)
  })

  it('never offers a student number', async () => {
    expect(await suggest('李小龍', '202100123@carsu.edu.ph')).toBe('')
  })

  it('numbers a name that is taken, whatever its casing', async () => {
    taken('MariaSantos', 'mariasantos2', 'mariasantos4')
    expect(await suggest('Maria Santos')).toBe('mariasantos3')
  })

  it('only ever offers a handle the form accepts', async () => {
    taken('wolfeschlegelsteinha')
    const handle = await suggest('Wolfeschlegelsteinhausenberger')
    expect(handle).toBe('wolfeschlegelstein2')
    expect(handleProblem(handle)).toBeNull()
  })

  it('steps around a reserved handle', async () => {
    expect(await suggest('The Owner')).toBe('theowner2')
    expect(await suggest('Cribble Team')).toBe('')
  })

  it('still offers the plain name when taken ones cannot be read', async () => {
    db.failReads.add('users')
    expect(await suggest('Maria Santos')).toBe('mariasantos')
  })
})
