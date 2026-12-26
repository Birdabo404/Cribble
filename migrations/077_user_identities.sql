-- ============================================================
-- Migration 077: Sign-in identities, keyed by provider
-- ============================================================
-- users.twitter_id holds a raw provider id for GitHub and X alike, with
-- nothing saying whose it is. The two number their accounts from
-- overlapping ranges, so a login on one could open an account made on
-- the other (#82). This table keys every sign-in by provider as well,
-- and gives Google accounts a place for their verified email and school
-- domain.
--
-- Additive only. No users row is changed: twitter_id keeps its raw value
-- and the previous release still runs against this schema, so rolling
-- back is just redeploying it.
--
-- The backfill reads the provider off the avatar host, which every OAuth
-- login has always re-synced. An account on any other host gets no row;
-- the callbacks look those up by twitter_id and decide there.
--
-- Run this BEFORE the release that reads the table. That release treats
-- a failed identity lookup as "try again", never as "new user", so
-- without the table nobody could sign in.
-- Safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.user_identities (
    id BIGSERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('github', 'x', 'google')),
    provider_user_id TEXT NOT NULL,
    email TEXT NULL,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    email_domain TEXT NULL,
    hosted_domain TEXT NULL,
    is_edu BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_identities_user_id
    ON public.user_identities (user_id);
CREATE INDEX IF NOT EXISTS idx_user_identities_email_domain
    ON public.user_identities (email_domain)
    WHERE email_domain IS NOT NULL;

COMMENT ON TABLE public.user_identities IS
    'One row per provider account that can sign in. The provider half of the key is what users.twitter_id lacks.';
COMMENT ON COLUMN public.user_identities.email IS
    'Set only when the provider says it is verified, which today means Google. Private: never leaves the server.';
COMMENT ON COLUMN public.user_identities.hosted_domain IS
    'Google Workspace domain (the hd claim). Kept for reference; is_edu is decided by email_domain.';
COMMENT ON COLUMN public.user_identities.is_edu IS
    'email_domain is a school''s, by the rules in src/lib/auth/eduDomains.ts. Re-evaluated on every Google login.';

-- RLS with no policies + revoked grants: service-role only, like users.
ALTER TABLE public.user_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_identities FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.user_identities_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_identities TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.user_identities_id_seq TO service_role;

-- users.created_at and last_login are UTC stored without a time zone.
INSERT INTO public.user_identities
    (user_id, provider, provider_user_id, created_at, last_login_at)
SELECT
    account.id,
    account.provider,
    account.twitter_id,
    COALESCE(account.created_at AT TIME ZONE 'UTC', NOW()),
    COALESCE(account.last_login, account.created_at, NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
FROM (
    SELECT
        users.id,
        users.twitter_id,
        users.created_at,
        users.last_login,
        CASE
            WHEN avatar.host ~ '(^|\.)githubusercontent\.com$' THEN 'github'
            WHEN avatar.host ~ '(^|\.)twimg\.com$' THEN 'x'
        END AS provider
    FROM public.users
    CROSS JOIN LATERAL (
        SELECT LOWER(SUBSTRING(users.twitter_profile_image FROM '^https?://([^/?#]+)')) AS host
    ) AS avatar
) AS account
WHERE account.provider IS NOT NULL
ORDER BY account.id
ON CONFLICT (provider, provider_user_id) DO NOTHING;

-- GitHub and X hand us a handle. Google accounts choose theirs, so it has
-- to be unique, and this settles two people submitting the same one at
-- once. Limited to Google rows: it matches nothing today, and the pairs of
-- GitHub and X accounts that already share a handle stay as they are.
CREATE UNIQUE INDEX IF NOT EXISTS users_google_handle_key
    ON public.users (LOWER(twitter_username))
    WHERE twitter_id LIKE 'google:%';

NOTIFY pgrst, 'reload schema';
