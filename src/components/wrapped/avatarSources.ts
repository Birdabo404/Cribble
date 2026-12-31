/** Always the same-origin proxy, so photographing the card never taints a
 *  canvas, and the host allowlist lives in one place. */
export const proxiedAvatar = (url: string) => `/api/img/card-proxy?u=${encodeURIComponent(url)}`

/** Sources to try in order. X stores a blurry 48px file, so ask for the 400px
 *  one first and keep the stored one behind it. */
export function avatarSources(url: string | null): string[] {
  if (!url) return []
  const sharp = url.includes('pbs.twimg.com')
    ? url.replace(/_normal(\.[a-z]+)(\?.*)?$/i, '_400x400$1$2')
    : url
  return (sharp === url ? [url] : [sharp, url]).map(proxiedAvatar)
}
