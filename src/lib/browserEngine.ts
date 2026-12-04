// Rendering-engine detection for the handful of paint paths where Gecko's
// WebRender needs a cheaper equivalent than Blink does. The root layout's
// boot script stamps <html data-engine="gecko"> before first paint (see
// NAV_BOOT_SCRIPT), so CSS can gate on the attribute with no flash; these
// helpers are for the few JS-driven effects that need the same answer.

// "Gecko/<digits>" is the engine's own build token. WebKit and Blink only
// carry the "like Gecko" boilerplate, and iOS Firefox (FxiOS) is WebKit
// underneath, so neither matches. Keep in sync with NAV_BOOT_SCRIPT.
export function isGeckoUserAgent(ua: string): boolean {
  return /Gecko\/\d/.test(ua) && !/like Gecko/i.test(ua)
}

/** False on the server; on the client, the boot script's stamp with a UA
 *  fallback for the rare caller that runs before the stamp exists. */
export function isGeckoEngine(): boolean {
  if (typeof document === 'undefined') return false
  if (document.documentElement.dataset.engine === 'gecko') return true
  return typeof navigator !== 'undefined' && isGeckoUserAgent(navigator.userAgent)
}
