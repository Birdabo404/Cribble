// Whether this user has been told, on this device, that tracking needs a
// desktop browser. Shared by the two surfaces that say it — the app's
// notice (ExtensionGate) and the /welcome handoff — so nobody hears it twice.
const noticeKey = (userId: number) => `cribble:ext-mobile-notice-dismissed:${userId}`

/** Reads as dismissed when storage is blocked: otherwise the notice would
 *  return on every load with no way to make closing it stick. */
export function isMobileNoticeDismissed(userId: number): boolean {
  try {
    return window.localStorage.getItem(noticeKey(userId)) === '1'
  } catch {
    return true
  }
}

export function dismissMobileNotice(userId: number): void {
  try {
    window.localStorage.setItem(noticeKey(userId), '1')
  } catch {
    // Best effort: the caller still hides it for this session.
  }
}
