// Phones and tablets, from the UA string alone. One test shared by the
// signup guard and the extension's browser classifier: if they disagreed,
// a phone could be turned away at signup and then offered the desktop
// extension, or the reverse. iOS shells (CriOS, FxiOS) carry "Mobile".
// iPadOS Safari reports a desktop Mac and can only be told apart in the
// browser — see isTouchMac in LoginPanel.
export function isMobileUserAgent(ua: string | null | undefined): boolean {
  return /Mobi|Android/i.test(ua ?? '')
}
