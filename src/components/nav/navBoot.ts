// Shared between the server root layout (boot script) and the client
// NavPrefs provider — deliberately not a client module so the script
// string can be inlined during SSR.

export const NAV_POSITION_KEY = 'cribble.nav.pos'
export const NAV_EXPANDED_KEY = 'cribble.nav.exp'

export type NavPosition = 'left' | 'top'

/** Product default — left command rail on desktop. Stored 'top' is still
 *  honored so Appearance → Top bar survives reloads. */
export const NAV_POSITION_DEFAULT: NavPosition = 'left'

export function resolveNavPosition(stored: string | null | undefined): NavPosition {
  if (stored === 'left' || stored === 'top') return stored
  return NAV_POSITION_DEFAULT
}

/** Reduce-motion preference ('reduced' | 'auto'), set from the settings
 *  modal's Appearance section and mirrored onto <html data-motion>. */
export const MOTION_KEY = 'cribble.motion'

/**
 * Inlined at the top of <body> in the root layout. Runs before first paint
 * so the CSS-driven content inset (padding for the rail / top bar) is
 * correct on load — no layout flash while React boots. Also seeds the
 * reduce-motion attribute so the global animation kill-switch applies
 * before anything animates, and stamps data-engine="gecko" on Firefox
 * and its forks so the few Gecko-only paint fallbacks apply from the
 * first frame (same predicate as isGeckoUserAgent in lib/browserEngine).
 */
export const NAV_BOOT_SCRIPT = `(function(){var d=document.documentElement,p=null,e=null,m=null,u=navigator.userAgent;try{p=localStorage.getItem('${NAV_POSITION_KEY}');e=localStorage.getItem('${NAV_EXPANDED_KEY}');m=localStorage.getItem('${MOTION_KEY}')}catch(_){}d.dataset.navPos=p==='left'||p==='top'?p:'${NAV_POSITION_DEFAULT}';d.dataset.navExp=e==='1'?'1':'0';if(m==='reduced')d.dataset.motion='reduced';if(/Gecko\\/\\d/.test(u)&&!/like Gecko/i.test(u))d.dataset.engine='gecko'})()`
