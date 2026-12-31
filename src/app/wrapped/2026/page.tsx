import type { Metadata } from 'next'
import { WrapExperience } from '@/components/wrapped/WrapExperience'
import { resolveShareOrigin } from '@/lib/appUrl'

export const metadata: Metadata = {
  title: { absolute: 'Your 2026 on Cribble' },
  description: 'Your year with AI tools: hours, top tools, streaks, tokens and where you stand.',
  // The page is different for everyone who opens it.
  robots: { index: false }
}

export default function OwnWrapPage() {
  return <WrapExperience username={null} origin={resolveShareOrigin()} />
}
