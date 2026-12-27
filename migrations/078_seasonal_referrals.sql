-- ============================================================
-- Migration 078: Seasonal referral rewards
-- ============================================================
-- The referral cap resets every season. Each reward now records the
-- season it was granted in, and grant_referral_reward() counts only
-- that season's point-carrying rewards against the cap.
--
-- Points and cap stay arguments: the app passes 1,600 and 25
-- (src/lib/referralConfig.ts). referred_user_id stays UNIQUE, so a
-- friend is still rewarded once, ever.
--
-- Additive. No existing points change, and the RPC keeps its
-- signature, so the previous release runs against this schema.
-- Run this BEFORE the release that reads season_id.
-- Safe to run multiple times.
-- ============================================================

-- 1. The season a reward was granted in. NULL only when the calendar
--    was empty at grant time.
ALTER TABLE public.referral_rewards
    ADD COLUMN IF NOT EXISTS season_id INTEGER NULL
    REFERENCES public.seasons(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_referral_rewards_referrer_season
    ON public.referral_rewards(referrer_user_id, season_id);

-- 2. Backfill by grant time. Rewards granted outside every season
--    window go to the active season, or the latest started one.
UPDATE public.referral_rewards AS reward
SET season_id = COALESCE(
    (
        SELECT season.id
        FROM public.seasons AS season
        WHERE reward.created_at >= season.starts_at
          AND reward.created_at < season.ends_at
        ORDER BY season.number DESC
        LIMIT 1
    ),
    (
        SELECT season.id
        FROM public.seasons AS season
        WHERE season.status IN ('active', 'complete')
        ORDER BY (season.status = 'active') DESC, season.number DESC
        LIMIT 1
    )
)
WHERE reward.season_id IS NULL;

-- 3. Same grant as migration 026, with the cap scoped to one season.
CREATE OR REPLACE FUNCTION public.grant_referral_reward(
    p_referrer INTEGER,
    p_referred INTEGER,
    p_points INTEGER,
    p_cap INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_season_id INTEGER;
    v_rewarded_count INTEGER;
    v_points INTEGER;
    v_inserted_points INTEGER;
BEGIN
    IF p_referrer IS NULL OR p_referrer <= 0 OR p_referred IS NULL OR p_referred <= 0 THEN
        RAISE EXCEPTION 'Invalid user id' USING ERRCODE = '22023';
    END IF;
    IF p_referrer = p_referred THEN
        RAISE EXCEPTION 'Self-referral is not allowed' USING ERRCODE = '22023';
    END IF;
    IF p_points IS NULL OR p_points NOT BETWEEN 0 AND 1000000 THEN
        RAISE EXCEPTION 'Invalid reward points' USING ERRCODE = '22023';
    END IF;
    IF p_cap IS NULL OR p_cap NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION 'Invalid reward cap' USING ERRCODE = '22023';
    END IF;

    -- Serialize grants per referrer so the cap count below cannot race
    -- two concurrent first-syncs into extra point-carrying rewards.
    PERFORM pg_advisory_xact_lock(
        hashtextextended('cribble:referral-reward:' || p_referrer, 0)
    );

    -- The active season, or during intermission the one that just
    -- closed: its cap holds until the next season starts. This is the
    -- same season deriveSeasonState() (src/lib/season.ts) calls current,
    -- so the profile counts the rows this function counts.
    SELECT id
    INTO v_season_id
    FROM public.seasons
    WHERE status IN ('active', 'complete')
    ORDER BY
        (status = 'active') DESC,
        CASE WHEN status = 'active' THEN number END ASC,
        number DESC
    LIMIT 1;

    -- Capped rows (points=0) don't use a slot, but they keep the check
    -- terminal for that friend.
    SELECT COUNT(*)::INT
    INTO v_rewarded_count
    FROM public.referral_rewards
    WHERE referrer_user_id = p_referrer
      AND points > 0
      AND season_id IS NOT DISTINCT FROM v_season_id;

    v_points := CASE WHEN v_rewarded_count >= p_cap THEN 0 ELSE p_points END;

    -- The UNIQUE on referred_user_id makes replays a no-op, in this
    -- season or any later one.
    INSERT INTO public.referral_rewards (referrer_user_id, referred_user_id, points, season_id)
    VALUES (p_referrer, p_referred, v_points, v_season_id)
    ON CONFLICT (referred_user_id) DO NOTHING
    RETURNING points INTO v_inserted_points;

    IF v_inserted_points IS NULL THEN
        RETURN NULL;
    END IF;

    IF v_points > 0 THEN
        INSERT INTO public.user_scores AS scores (user_id, total_score, bonus_score)
        VALUES (p_referrer, v_points, v_points)
        ON CONFLICT (user_id) DO UPDATE
        SET bonus_score = COALESCE(scores.bonus_score, 0) + v_points,
            total_score = COALESCE(scores.total_score, 0) + v_points,
            updated_at = NOW();
    END IF;

    RETURN v_points;
END;
$$;

-- Only the service role (the app's API routes) may grant rewards.
REVOKE ALL ON FUNCTION public.grant_referral_reward(INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.grant_referral_reward(INTEGER, INTEGER, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.grant_referral_reward(INTEGER, INTEGER, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.grant_referral_reward(INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;

NOTIFY pgrst, 'reload schema';
