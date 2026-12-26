// The extension stage's two link tables: where the extension installs
// from, and where a freshly linked user goes to earn a first signal. Both
// are data only — the stage renders them — so the derivations can be
// pinned in vitest without a browser.
import {
  EXTENSION_INSTALL_URL,
  FIREFOX_EXTENSION_INSTALL_URL,
  type ChromiumForkName,
  type ExtensionBrowserFamily
} from '@/lib/extensionInstall'
import type { BrandId } from '@/components/brand/brandMarks'

export interface ExtensionStore {
  family: ExtensionBrowserFamily
  storeName: string
  cta: string
  url: string
}

// One entry per live store listing. The Firefox one appears the moment
// NEXT_PUBLIC_FIREFOX_EXTENSION_STORE_URL ships, the same switch that turns
// on the Firefox gate and nudge.
export const EXTENSION_STORES: ExtensionStore[] = [
  ...(EXTENSION_INSTALL_URL !== null
    ? [
        {
          family: 'chrome' as const,
          storeName: 'Chrome Web Store',
          cta: 'Add to Chrome',
          url: EXTENSION_INSTALL_URL
        }
      ]
    : []),
  ...(FIREFOX_EXTENSION_INSTALL_URL !== null
    ? [
        {
          family: 'firefox' as const,
          storeName: 'Firefox Add-ons',
          cta: 'Add to Firefox',
          url: FIREFOX_EXTENSION_INSTALL_URL
        }
      ]
    : [])
]

/** The browser this is, in its own name and mark. Google Chrome also stands in
 *  for Chromium builds nothing here recognises. */
export function runningBrowser(
  family: ExtensionBrowserFamily | null,
  forkName: ChromiumForkName | null
): { name: string; brand: BrandId } {
  if (family === 'firefox') return { name: 'Firefox', brand: 'firefox' }
  if (forkName === null) return { name: 'Chrome', brand: 'chrome' }
  return { name: forkName, brand: FORK_BRANDS[forkName] }
}

const FORK_BRANDS: Record<ChromiumForkName, BrandId> = {
  Brave: 'brave',
  Edge: 'edge',
  Arc: 'arc',
  Opera: 'opera',
  Vivaldi: 'vivaldi'
}

/** The line under the store's name. A bare "Chrome Web Store" reads as an
 *  exclusion to a Brave or Edge user, so a fork is told it is welcome; in
 *  Chrome and Firefox it says what the click leads to. */
export function storeNote(
  store: Pick<ExtensionStore, 'family'>,
  forkName: ChromiumForkName | null
): string {
  if (store.family === 'firefox') return 'One click, then Firefox asks you to confirm.'
  if (forkName === null) return 'One click, then Chrome asks you to confirm.'
  if (forkName === 'Edge') return 'Edge installs from this store too. It asks once to allow it.'
  return `${forkName} installs from this store too.`
}

/** The install button names the running browser: "Add to Chrome" reads as
 *  the wrong button to someone in Brave. */
export function storeCta(
  store: Pick<ExtensionStore, 'family' | 'cta'>,
  forkName: ChromiumForkName | null
): string {
  return store.family === 'chrome' && forkName !== null ? `Add to ${forkName}` : store.cta
}

/** How the starter prompt reaches a tool: `prefill` tools take it in the
 *  URL, `paste` tools get it from the clipboard, and `none` marks the ones
 *  a chat prompt makes no sense in (image, app builders). */
export type PromptDelivery =
  | { kind: 'prefill'; href: (encodedPrompt: string) => string }
  | { kind: 'paste' }
  | { kind: 'none' }

/** A tool the extension counts in a browser tab, as a link the FIRST
 *  SIGNAL beat can open. `host` is the domain the extension will name in
 *  the CRIBBLE_POINTS_EARNED it pushes from there. */
export interface SignalSurface {
  id: string
  label: string
  host: string
  href: string
  brand: BrandId
  prompt: PromptDelivery
}

// Keyed by the onboarding API's tool ids. Every entry is a domain the
// extension's own registry (cribble-extension/config/ai-tools.js) tracks,
// so a click here can actually produce a signal. Tools without a browser
// surface — Cursor, Claude Code, Codex, Windsurf — are deliberately
// absent: the CLI counts those, and sending someone to a marketing page
// would earn nothing.
const SURFACES: Record<string, Omit<SignalSurface, 'id'>> = {
  chatgpt: {
    label: 'ChatGPT',
    host: 'chatgpt.com',
    href: 'https://chatgpt.com',
    brand: 'chatgpt',
    // `?q=` sends the prompt on arrival; `?prompt=` leaves it in the box.
    prompt: { kind: 'prefill', href: (q) => `https://chatgpt.com/?prompt=${q}` }
  },
  claude: {
    label: 'Claude',
    host: 'claude.ai',
    href: 'https://claude.ai',
    brand: 'claude',
    prompt: { kind: 'prefill', href: (q) => `https://claude.ai/new?q=${q}` }
  },
  gemini: {
    label: 'Gemini',
    host: 'gemini.google.com',
    href: 'https://gemini.google.com',
    brand: 'gemini',
    prompt: { kind: 'paste' }
  },
  perplexity: {
    label: 'Perplexity',
    host: 'perplexity.ai',
    href: 'https://www.perplexity.ai',
    brand: 'perplexity',
    prompt: {
      kind: 'prefill',
      href: (q) => `https://www.perplexity.ai/search?q=${q}`
    }
  },
  grok: {
    label: 'Grok',
    host: 'grok.com',
    href: 'https://grok.com',
    brand: 'grok',
    prompt: { kind: 'prefill', href: (q) => `https://grok.com/?q=${q}` }
  },
  deepseek: {
    label: 'DeepSeek',
    host: 'chat.deepseek.com',
    href: 'https://chat.deepseek.com',
    brand: 'deepseek',
    prompt: { kind: 'paste' }
  },
  copilot: {
    label: 'Copilot',
    host: 'github.com/copilot',
    href: 'https://github.com/copilot',
    brand: 'copilot',
    prompt: { kind: 'paste' }
  },
  v0: {
    label: 'v0',
    host: 'v0.app',
    href: 'https://v0.app',
    brand: 'v0',
    prompt: { kind: 'none' }
  },
  lovable: {
    label: 'Lovable',
    host: 'lovable.dev',
    href: 'https://lovable.dev',
    brand: 'lovable',
    prompt: { kind: 'none' }
  },
  bolt: {
    label: 'Bolt',
    host: 'bolt.new',
    href: 'https://bolt.new',
    brand: 'bolt',
    prompt: { kind: 'none' }
  },
  replit: {
    label: 'Replit',
    host: 'replit.com',
    href: 'https://replit.com',
    brand: 'replit',
    prompt: { kind: 'none' }
  },
  midjourney: {
    label: 'Midjourney',
    host: 'midjourney.com',
    href: 'https://www.midjourney.com',
    brand: 'midjourney',
    prompt: { kind: 'none' }
  }
}

// What fills the row when the loadout names fewer than five web surfaces
// (or none — a returning user bounced here by the gate has no answers
// this session).
const FALLBACK_SURFACES = [
  'chatgpt',
  'claude',
  'gemini',
  'perplexity',
  'grok',
  'deepseek'
]

/** One primary button and four secondary ones: a full loadout, on one line. */
export const SIGNAL_ROW_SIZE = 5

/** The FIRST SIGNAL row: the user's own tools first (those with a web
 *  surface, in the order they were picked), topped up from the fallback
 *  list to five, never repeating. */
export function signalSurfaces(topTools: readonly string[]): SignalSurface[] {
  const out: SignalSurface[] = []
  for (const id of [...topTools, ...FALLBACK_SURFACES]) {
    if (out.length >= SIGNAL_ROW_SIZE) break
    const surface = SURFACES[id]
    if (!surface || out.some((s) => s.id === id)) continue
    out.push({ id, ...surface })
  }
  return out
}

/** Splits the row into the one big button and the rest. The lead is the
 *  user's first tool that can take a prompt. */
export function launchPlan(topTools: readonly string[]): {
  lead: SignalSurface
  others: SignalSurface[]
} {
  const surfaces = signalSurfaces(topTools)
  const lead =
    surfaces.find((s) => s.prompt.kind !== 'none') ?? { id: 'chatgpt', ...SURFACES.chatgpt }
  return { lead, others: surfaces.filter((s) => s.id !== lead.id) }
}

/** Where a click goes, carrying the prompt when the tool accepts one. */
export function launchHref(surface: SignalSurface, prompt: string): string {
  return surface.prompt.kind === 'prefill'
    ? surface.prompt.href(encodeURIComponent(prompt))
    : surface.href
}
