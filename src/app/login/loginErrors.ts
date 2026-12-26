const ERROR_MESSAGES: Record<string, string> = {
  github_oauth_denied: 'GitHub sign-in was cancelled. Try again when you are ready.',
  twitter_oauth_denied: 'X sign-in was cancelled. Try again when you are ready.',
  google_oauth_denied: 'Google sign-in was cancelled. Try again when you are ready.',
  twitter_not_configured: 'X sign-in is not available right now. Use GitHub instead.',
  google_not_configured: 'Google sign-in is not available right now. Use GitHub or X instead.',
  google_signup_expired: 'That sign-up has expired. Continue with Google to start again.',
  github_account_conflict:
    "We can't sign you in with this GitHub account: its ID is already on a Cribble account from another provider. Use a different sign-in, or contact support.",
  twitter_account_conflict:
    "We can't sign you in with this X account: its ID is already on a Cribble account from another provider. Use a different sign-in, or contact support.",
  session_creation_failed: 'Something went wrong creating your session. Please try again.',
  github_rate_limited: 'Too many sign-in attempts. Wait a few minutes and try again.',
  twitter_rate_limited: 'Too many sign-in attempts. Wait a few minutes and try again.',
  google_rate_limited: 'Too many sign-in attempts. Wait a minute and try again.',
  account_banned:
    'This account has been banned. Contact support if you believe this is a mistake.'
}

/** Copy for the ?error= key an OAuth route sent back, or null for none. */
export function loginErrorMessage(key: string | null): string | null {
  if (!key) return null
  if (Object.hasOwn(ERROR_MESSAGES, key)) return ERROR_MESSAGES[key]
  if (key.startsWith('github_')) return 'GitHub sign-in failed. Please try again in a moment.'
  if (key.startsWith('twitter_')) return 'X sign-in failed. Please try again in a moment.'
  if (key.startsWith('google_')) return 'Google sign-in failed. Please try again in a moment.'
  return null
}
