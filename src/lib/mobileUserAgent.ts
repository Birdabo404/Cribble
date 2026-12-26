// Phones and tablets, from the UA string alone. One test shared by the
// signup guard and the extension's browser classifier: if they disagreed,
// a phone could be turned away at signup and then offered the desktop
// extension, or the reverse. iOS shells (CriOS, FxiOS) carry "Mobile".
// iPadOS Safari reports a desktop Mac and can only be told apart in the
// browser — see isTouchMac below.
export function isMobileUserAgent(ua: string | null | undefined): boolean {
  return /Mobi|Android/i.test(ua ?? '')
}

/** iPadOS Safari sends a desktop Mac UA; only touch points give it away.
 *  Reads navigator, so effect-only. */
export function isTouchMac(): boolean {
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
}

/** The running browser is on a phone or tablet. Effect-only as well. */
export function isPhoneOrTablet(): boolean {
  return isMobileUserAgent(navigator.userAgent) || isTouchMac()
}
