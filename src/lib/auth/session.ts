import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { NextResponse } from 'next/server'

const SESSION_SECONDS = 30 * 24 * 60 * 60

/**
 * Sign the user in on this response, for the Google routes. Writes the same
 * row and cookie as the GitHub and X callbacks. False means no session was
 * created and the response must not be sent.
 */
export async function startSession(
  supabase: SupabaseClient,
  response: NextResponse,
  userId: number
): Promise<boolean> {
  const sessionToken = randomUUID()
  const { error } = await supabase.from('user_sessions').insert({
    user_id: userId,
    session_token: sessionToken,
    expires_at: new Date(Date.now() + SESSION_SECONDS * 1000).toISOString(),
    created_at: new Date().toISOString()
  })
  if (error) {
    console.error('Failed to create session (google):', error)
    return false
  }
  response.cookies.set('cribble_session', sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_SECONDS
  })
  return true
}
