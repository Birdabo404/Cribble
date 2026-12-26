import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ThemeToggle } from '@/components/ThemeToggle'
import { LiquidMark } from '@/components/brand/LiquidMark'
import { suggestHandle } from '@/lib/auth/handles'
import { openPendingSignup, PENDING_SIGNUP_COOKIE } from '@/lib/auth/pendingSignup'
import { createServiceClient } from '@/lib/supabaseServer'
import { SignupForm } from './SignupForm'

export const metadata: Metadata = {
  title: 'Create your account — cribble',
  robots: { index: false }
}

const supabase = createServiceClient()

// Where the Google callback sends someone who has no account yet. Only its
// cookie opens this page.
export default async function CompleteSignupPage() {
  const profile = openPendingSignup((await cookies()).get(PENDING_SIGNUP_COOKIE)?.value)
  if (!profile) redirect('/login?error=google_signup_expired')

  const { email, email_domain, is_edu } = profile.email
  const suggestion = await suggestHandle(supabase, { name: profile.name, email })

  return (
    <div className="ui-page min-h-screen">
      <div className="mx-auto max-w-[1024px] px-5 sm:px-6">
        <header className="flex h-16 items-center justify-between">
          <span className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.01em]">
            <LiquidMark size={24} still />
            Cribble
          </span>
          <ThemeToggle variant="icon" className="-mr-3" />
        </header>

        <main className="mx-auto max-w-[440px] pb-16 pt-4 sm:pt-12">
          <h1 className="ui-title">Create your account.</h1>
          <p className="ui-body mt-2">
            Your handle and name are public and can&apos;t be changed later.
          </p>

          <SignupForm
            suggestion={suggestion}
            name={profile.name}
            school={is_edu ? email_domain : null}
          />

          <div className="ui-small mt-5 space-y-3">
            <p>
              Your Google photo is public too.
              {email && (
                <>
                  {' '}
                  Your email, <span className="break-words text-ui-ink">{email}</span>, stays
                  private.
                </>
              )}
            </p>
            <p>
              Wrong account, or already here with GitHub or X?{' '}
              <Link href="/login" className="ui-link">
                Back to sign-in
              </Link>
            </p>
          </div>
        </main>
      </div>
    </div>
  )
}
