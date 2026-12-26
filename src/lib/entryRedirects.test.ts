import { describe, expect, it } from 'vitest'
import nextConfig from '../../next.config.mjs'

describe('signup path redirects', () => {
  it.each(['/signup', '/register', '/auth/login'])('sends %s to /login', async (source) => {
    const redirects = (await nextConfig.redirects?.()) ?? []
    const match = redirects.find((entry) => entry.source === source)
    // A bare destination: Next appends the incoming query, so ?invite= survives.
    expect(match).toEqual({ source, destination: '/login', permanent: false })
  })
})
