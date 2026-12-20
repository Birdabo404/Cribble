import { describe, expect, it } from 'vitest'
import { isXAvatarUrl, xAvatarCandidateUrls, xAvatarRefreshUrl } from '@/lib/avatarRefresh'

describe('isXAvatarUrl', () => {
  it('matches pbs.twimg.com avatars only', () => {
    expect(
      isXAvatarUrl('https://pbs.twimg.com/profile_images/123/abc_normal.jpg')
    ).toBe(true)
    expect(
      isXAvatarUrl('https://avatars.githubusercontent.com/u/9919?v=4')
    ).toBe(false)
    // Suffix spoof must not take the refresh hop.
    expect(isXAvatarUrl('https://evil.example/pbs.twimg.com/x.jpg')).toBe(false)
    expect(isXAvatarUrl('not a url')).toBe(false)
  })
})

describe('xAvatarRefreshUrl', () => {
  it('builds an unavatar URL that 404s instead of placeholding', () => {
    expect(xAvatarRefreshUrl('emzerielo')).toBe(
      'https://unavatar.io/x/emzerielo?fallback=false'
    )
  })

  it('rejects strings that cannot be X handles', () => {
    // GitHub logins allow hyphens; X handles never do.
    expect(xAvatarRefreshUrl('some-github-user')).toBeNull()
    expect(xAvatarRefreshUrl('sixteen_chars_xx1')).toBeNull()
    expect(xAvatarRefreshUrl('')).toBeNull()
    expect(xAvatarRefreshUrl('  ')).toBeNull()
    expect(xAvatarRefreshUrl(null)).toBeNull()
    expect(xAvatarRefreshUrl(undefined)).toBeNull()
  })
})

describe('xAvatarCandidateUrls', () => {
  it('tries 400px, stored original, then unavatar refresh for X avatars', () => {
    expect(
      xAvatarCandidateUrls(
        'https://pbs.twimg.com/profile_images/2083017751715831808/aOQ0JYTq_normal.jpg',
        'cribble_ai'
      )
    ).toEqual([
      'https://pbs.twimg.com/profile_images/2083017751715831808/aOQ0JYTq_400x400.jpg',
      'https://pbs.twimg.com/profile_images/2083017751715831808/aOQ0JYTq_normal.jpg',
      'https://unavatar.io/x/cribble_ai?fallback=false'
    ])
  })

  it('skips duplicate stored URL when no _normal suffix is present', () => {
    expect(
      xAvatarCandidateUrls(
        'https://pbs.twimg.com/profile_images/123/abc.jpg',
        'cribble_ai'
      )
    ).toEqual([
      'https://pbs.twimg.com/profile_images/123/abc.jpg',
      'https://unavatar.io/x/cribble_ai?fallback=false'
    ])
  })

  it('omits unavatar for missing/invalid handles and non-X hosts', () => {
    expect(
      xAvatarCandidateUrls(
        'https://pbs.twimg.com/profile_images/123/abc_normal.jpg',
        'some-github-user'
      )
    ).toEqual([
      'https://pbs.twimg.com/profile_images/123/abc_400x400.jpg',
      'https://pbs.twimg.com/profile_images/123/abc_normal.jpg'
    ])
    expect(
      xAvatarCandidateUrls('https://avatars.githubusercontent.com/u/123?v=4', 'cribble_ai')
    ).toEqual(['https://avatars.githubusercontent.com/u/123?v=4'])
    expect(xAvatarCandidateUrls(null, 'cribble_ai')).toEqual([])
    expect(xAvatarCandidateUrls('http://pbs.twimg.com/x.jpg', 'cribble_ai')).toEqual([])
  })
})
