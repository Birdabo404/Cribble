/** An ID token the way Google's token endpoint returns one, for the client
 *  "client-id". The signature isn't real, and nothing reads it. */
export function googleIdToken(claims: Record<string, unknown> = {}): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return [
    part({ alg: 'RS256', typ: 'JWT' }),
    part({
      iss: 'https://accounts.google.com',
      aud: 'client-id',
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: '108176814619778619437',
      name: 'Maria Santos',
      picture: 'https://lh3.googleusercontent.com/a/maria=s96-c',
      email: 'Maria.Santos@carsu.edu.ph',
      email_verified: true,
      hd: 'carsu.edu.ph',
      ...claims
    }),
    'signature'
  ].join('.')
}
