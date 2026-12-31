import type { Metadata } from 'next'
import { WRAP_USERNAME_RE } from '@/components/wrapped/loadWrap'
import { wrapPath } from '@/components/wrapped/shareText'
import { WrapExperience } from '@/components/wrapped/WrapExperience'
import { resolveShareOrigin } from '@/lib/appUrl'

interface Props {
  params: Promise<{ username: string }>
}

/** Route params arrive percent-encoded. */
function readHandle(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const username = readHandle((await params).username)
  if (!WRAP_USERNAME_RE.test(username)) {
    return { title: { absolute: 'Wrap not found on Cribble' }, robots: { index: false } }
  }
  // Only what the URL already says. Whether the wrap exists, or is private,
  // is for the API to tell.
  const title = `@${username}'s 2026 on Cribble`
  const description = 'A year with AI tools: hours, top tools, streaks, tokens and current rank.'
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: wrapPath(username) },
    openGraph: { title, description, url: wrapPath(username), siteName: 'Cribble', type: 'website' },
    twitter: { card: 'summary_large_image', site: '@cribble_ai', title, description }
  }
}

export default async function PublicWrapPage({ params }: Props) {
  const username = readHandle((await params).username)
  return <WrapExperience username={username} origin={resolveShareOrigin()} />
}
