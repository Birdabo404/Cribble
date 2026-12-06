// Classification and response headers for transient database / PostgREST
// timeouts and unavailability (pool exhaustion PGRST003, schema-cache failure
// PGRST002, statement timeout 57014, AbortSignal timeouts, gateway 502-504).

export const DB_UNAVAILABLE_RETRY_AFTER_SECONDS = 30

const UNAVAILABLE_ERROR_CODES = new Set([
  // PostgREST infrastructure / pool / schema-cache errors
  'PGRST000',
  'PGRST001',
  'PGRST002',
  'PGRST003',
  // PostgreSQL statement / lock timeout (query_canceled)
  '57014',
  // PostgreSQL shutdown / cannot connect now
  '57P01',
  '57P02',
  '57P03',
  // PostgreSQL resource exhaustion (too_many_connections, etc.)
  '53000',
  '53100',
  '53200',
  '53300',
  '53400',
  // PostgreSQL connection exceptions
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '08P01'
])

const UNAVAILABLE_MESSAGE_PATTERN =
  /\b(?:TimeoutError|AbortError|FetchError)\b|statement timeout|canceling statement|timed out|timeout|aborted due to timeout|operation was aborted|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_|socket hang up|too many connections|connection pool|schema cache|service unavailable|bad gateway|gateway time-?out/i

const UNAVAILABLE_HTTP_STATUSES = new Set([408, 502, 503, 504, 520, 521, 522, 523, 524])

interface ErrorLike {
  name?: unknown
  code?: unknown
  message?: unknown
  details?: unknown
  status?: unknown
}

/**
 * Returns true when an error from Supabase/PostgREST or fetch indicates
 * transient database timeout or unavailability rather than an application bug
 * or constraint/validation failure.
 */
export function isDbUnavailableError(error: unknown, httpStatus?: number): boolean {
  if (typeof httpStatus === 'number' && UNAVAILABLE_HTTP_STATUSES.has(httpStatus)) {
    return true
  }
  if (!error || typeof error !== 'object') return false

  const err = error as ErrorLike
  if (typeof err.status === 'number' && UNAVAILABLE_HTTP_STATUSES.has(err.status)) {
    return true
  }

  const name = typeof err.name === 'string' ? err.name : ''
  if (name === 'AbortError' || name === 'TimeoutError' || name === 'FetchError') {
    return true
  }

  const code = typeof err.code === 'string' ? err.code.trim().toUpperCase() : ''
  if (code && UNAVAILABLE_ERROR_CODES.has(code)) {
    return true
  }

  const message = typeof err.message === 'string' ? err.message : ''
  const details = typeof err.details === 'string' ? err.details : ''
  return UNAVAILABLE_MESSAGE_PATTERN.test(message) || UNAVAILABLE_MESSAGE_PATTERN.test(details)
}

export function dbUnavailableHeaders(
  retryAfterSeconds = DB_UNAVAILABLE_RETRY_AFTER_SECONDS
): Record<string, string> {
  return { 'Retry-After': String(Math.max(1, Math.round(retryAfterSeconds))) }
}
