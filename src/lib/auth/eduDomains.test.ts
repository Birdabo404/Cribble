import { describe, expect, it } from 'vitest'
import { isAcademicDomain, readVerifiedEmail } from './eduDomains'

describe('isAcademicDomain', () => {
  it.each([
    'stanford.edu',
    'cs.stanford.edu',
    'carsu.edu.ph',
    'student.carsu.edu.ph',
    'usp.edu.br',
    'tsinghua.edu.cn',
    'unimelb.edu.au',
    'metu.edu.tr',
    'tu.edu.np',
    'ox.ac.uk',
    'cs.ox.ac.uk',
    'u-tokyo.ac.jp',
    'kaist.ac.kr',
    'iitb.ac.in',
    'auckland.ac.nz',
    'univie.ac.at',
    'STANFORD.EDU'
  ])('accepts %s', (domain) => {
    expect(isAcademicDomain(domain)).toBe(true)
  })

  it.each([
    // Lookalikes.
    'myedu.com',
    'fake-edu.org',
    'fake-edu',
    'stanfordedu.com',
    'stanford.edu.com',
    'stanford.edu.evil.com',
    'edu.stanford.com',
    'carsu.edu.ph.evil.com',
    'myedu.ph',
    'mac.uk',
    'big-mac.uk',
    // Second-level names anyone could register: not run by a registry.
    'stanford.edu.ai',
    'mit.edu.eu',
    'tum.edu.de',
    'stanford.ac.ai',
    'mit.ac.io',
    'mit.edu.app',
    // A Swedish county code.
    'umea.ac.se',
    // The suffixes themselves.
    'edu',
    'edu.ph',
    'ac.uk',
    // Not schools, and not domains.
    'gmail.com',
    'stanford.edu.',
    '.edu',
    'stanford..edu',
    'stanford.edu/evil.com',
    'ѕtanford.edu',
    ''
  ])('rejects %s', (domain) => {
    expect(isAcademicDomain(domain)).toBe(false)
  })
})

describe('readVerifiedEmail', () => {
  it.each([
    ['student@stanford.edu', 'stanford.edu'],
    ['student@carsu.edu.ph', 'carsu.edu.ph'],
    ['student@ox.ac.uk', 'ox.ac.uk'],
    [' Student@CARSU.edu.PH ', 'carsu.edu.ph']
  ])('tags %s as a school address', (email, domain) => {
    expect(readVerifiedEmail({ email, email_verified: true })).toEqual({
      email: email.trim().toLowerCase(),
      email_verified: true,
      email_domain: domain,
      hosted_domain: null,
      is_edu: true
    })
  })

  it.each([false, undefined, null, 'true', 1])(
    'keeps nothing about unverified@mit.edu when email_verified is %s',
    (email_verified) => {
      expect(
        readVerifiedEmail({ email: 'unverified@mit.edu', email_verified, hd: 'mit.edu' })
      ).toEqual({
        email: null,
        email_verified: false,
        email_domain: null,
        hosted_domain: null,
        is_edu: false
      })
    }
  )

  it.each(['student@myedu.com', 'student@fake-edu.org', 'student@gmail.com'])(
    'stores %s without tagging it',
    (email) => {
      expect(readVerifiedEmail({ email, email_verified: true })).toMatchObject({
        email,
        email_verified: true,
        is_edu: false
      })
    }
  )

  it('reads the domain after the last @', () => {
    expect(
      readVerifiedEmail({ email: '"x@mit.edu"@evil.com', email_verified: true })
    ).toMatchObject({ email_domain: 'evil.com', is_edu: false })
  })

  it('stores the Workspace domain but does not go by it', () => {
    expect(
      readVerifiedEmail({ email: 'a@gmail.com', email_verified: true, hd: 'Stanford.edu' })
    ).toMatchObject({ email_domain: 'gmail.com', hosted_domain: 'stanford.edu', is_edu: false })
  })

  it.each([undefined, '', 'nobody', '@mit.edu', 'a@', 'a@localhost', 42])(
    'keeps nothing from the malformed address %s',
    (email) => {
      expect(readVerifiedEmail({ email, email_verified: true })).toMatchObject({
        email: null,
        email_verified: false,
        is_edu: false
      })
    }
  )
})
