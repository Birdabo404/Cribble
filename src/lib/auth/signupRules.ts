// What the Google signup form accepts, shared with the route behind it.
// GitHub and X accounts bring their own handle and name instead.

export const HANDLE_MIN = 3
export const HANDLE_MAX = 20
export const DISPLAY_NAME_MAX = 50

/** What is wrong with a handle, or null. */
export function handleProblem(handle: string): string | null {
  if (!/^[A-Za-z0-9_-]*$/.test(handle)) return 'Use only letters, numbers, _ and -.'
  if (handle.length < HANDLE_MIN) return `Use at least ${HANDLE_MIN} characters.`
  if (handle.length > HANDLE_MAX) return `Use at most ${HANDLE_MAX} characters.`
  if (/^[_-]|[_-]$/.test(handle)) return 'Start and end with a letter or number.'
  return null
}
