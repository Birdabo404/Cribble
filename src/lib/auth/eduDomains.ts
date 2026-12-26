// Which verified email addresses belong to a school.
//
// Matched label by label against suffixes a registry sets aside for
// education, never by looking for "edu" in the text. .edu is one such
// suffix. Under country codes it depends on the country: edu.ph is run by
// the Philippine registry, while edu.ai is an ordinary domain whose owner
// can hand out any address below it. Schools without an academic suffix,
// most of those in Canada and continental Europe, are not recognised.

const codes = (list: string) => new Set(list.split(' '))

// Both from the ICANN section of publicsuffix.org, 2026-12-23.
const EDU_COUNTRIES = codes(
  'ac af al ao ar au az ba bb bd bh bi bj bm bn bo br bs bt bz ci ck cn co cu cv cw dm do dz ec ' +
    'ee eg er es et fj fk fm gd ge gh gi gl gn gp gr gt gu gy hk hn ht in io iq it jm jo kg kh ki ' +
    'km kn kp kw ky kz la lb lc lk lr ls lv ly me mg mk ml mm mn mo ms mt mv mw mx my mz ng ni np ' +
    'nr om pa pe pf pg ph pk pl pn pr ps pt py qa rs sa sb sc sd sg sl sn so ss st sv sy tj tm to ' +
    'tr tt tw ua ug uy vc ve vg vn vu ws ye za zm'
)
// Without Sweden, where ac.se is there for a county (code AC), not for schools.
const AC_COUNTRIES = codes(
  'ae at bd be bw ci ck cn cr cy eg er fj fk gn id il im in ir jm jp ke kr lk ls ma me ml mm mu ' +
    'mw mz ni np nz pa pg pk pr rs rw sz th tz ug uk vn za zm zw'
)

const LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/

/** Lowercased, or null when it isn't a plain ASCII domain name. */
function normalizeDomain(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const domain = value.trim().toLowerCase()
  const labels = domain.split('.')
  return labels.length > 1 && labels.every((label) => LABEL.test(label)) ? domain : null
}

export function isAcademicDomain(value: string): boolean {
  const labels = normalizeDomain(value)?.split('.')
  if (!labels) return false

  const [suffix, top] = labels.slice(-2)
  if (top === 'edu') return true
  // Two labels are the suffix itself, "edu.ph", with no school in front.
  if (labels.length < 3) return false
  return (
    (suffix === 'edu' && EDU_COUNTRIES.has(top)) || (suffix === 'ac' && AC_COUNTRIES.has(top))
  )
}

/** What a provider vouches for about an email, named as user_identities
 *  stores it. */
export interface VerifiedEmail {
  email: string | null
  email_verified: boolean
  email_domain: string | null
  hosted_domain: string | null
  is_edu: boolean
}

/**
 * The email facts worth keeping from a Google profile: none of them unless
 * Google says the address is verified, since an unverified stranger@mit.edu
 * proves nothing. The school is read off that address. hd (the Workspace
 * domain) is only stored.
 */
export function readVerifiedEmail(claims: {
  email?: unknown
  email_verified?: unknown
  hd?: unknown
}): VerifiedEmail {
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : ''
  const at = email.lastIndexOf('@')
  const domain = at > 0 ? normalizeDomain(email.slice(at + 1)) : null

  if (claims.email_verified !== true || !domain) {
    return {
      email: null,
      email_verified: false,
      email_domain: null,
      hosted_domain: null,
      is_edu: false
    }
  }
  return {
    email,
    email_verified: true,
    email_domain: domain,
    hosted_domain: normalizeDomain(claims.hd),
    is_edu: isAcademicDomain(domain)
  }
}
