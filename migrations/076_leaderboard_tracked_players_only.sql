-- ============================================================
-- Migration 076: Only tracked players on the leaderboard
-- ============================================================
-- Every account gets a user_scores row the first time it opens the app
-- (ensureUserStatsRollup), so the board and the public player count were
-- mostly accounts that never synced anything. A row now ranks only once
-- it has real tracked score:
--
--   season    season_score > 0 (season scores are events only)
--   all-time  total_score - bonus_score > 0, so referral points add to a
--             player's score but cannot put an untracked account on the
--             board by themselves
--
-- Ordering, tie-breaks, limits and the returned columns are unchanged
-- from 060. No users or user_scores row is deleted: an excluded account
-- appears by itself after its first scored sync.
-- Safe to run multiple times.
-- ============================================================

CREATE OR REPLACE FUNCTION public.leaderboard_standings(
    p_board TEXT DEFAULT 'season',
    p_limit INTEGER DEFAULT 1000
)
RETURNS TABLE (
    user_id INTEGER,
    rank INTEGER,
    score BIGINT,
    total_score BIGINT,
    today_score BIGINT,
    week_score BIGINT,
    season_score BIGINT,
    last_calculated_at TIMESTAMPTZ,
    top_tools JSONB,
    twitter_username TEXT,
    twitter_name TEXT,
    twitter_profile_image TEXT,
    created_at TIMESTAMPTZ,
    last_extension_sync TIMESTAMPTZ,
    subscription_tier TEXT,
    user_type TEXT,
    metadata JSONB,
    device_last_sync_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_season_start TIMESTAMPTZ;
BEGIN
    IF p_board IS NULL OR p_board NOT IN ('season', 'alltime') THEN
        RAISE EXCEPTION 'Invalid leaderboard board: %', p_board
            USING ERRCODE = '22023';
    END IF;
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION 'Leaderboard limit must be between 1 and 1000'
            USING ERRCODE = '22023';
    END IF;

    IF p_board = 'season' THEN
        SELECT season.starts_at
        INTO v_season_start
        FROM public.seasons AS season
        WHERE season.status = 'active'
        ORDER BY season.number
        LIMIT 1;
    END IF;

    RETURN QUERY
    WITH ranked AS (
        SELECT
            scores.user_id AS ranked_user_id,
            ROW_NUMBER() OVER (
                ORDER BY
                    CASE
                        WHEN p_board = 'season' AND v_season_start IS NOT NULL
                            THEN COALESCE(scores.season_score, 0)
                        ELSE COALESCE(scores.total_score, 0)
                    END DESC,
                    scores.user_id ASC
            )::INTEGER AS canonical_rank,
            CASE
                WHEN p_board = 'season' AND v_season_start IS NOT NULL
                    THEN COALESCE(scores.season_score, 0)::BIGINT
                ELSE COALESCE(scores.total_score, 0)::BIGINT
            END AS canonical_score
        FROM public.user_scores AS scores
        INNER JOIN public.users AS account
            ON account.id = scores.user_id
        WHERE (account.status IS NULL OR account.status = 'active')
          AND CASE
              WHEN p_board = 'season' AND v_season_start IS NOT NULL
                  THEN scores.last_calculated_at >= v_season_start
                      AND scores.season_score > 0
              ELSE COALESCE(scores.total_score, 0)
                  - COALESCE(scores.bonus_score, 0) > 0
          END
    ),
    top_ranked AS MATERIALIZED (
        SELECT
            ranked.ranked_user_id,
            ranked.canonical_rank,
            ranked.canonical_score
        FROM ranked
        WHERE ranked.canonical_rank <= p_limit
    )
    SELECT
        top_ranked.ranked_user_id,
        top_ranked.canonical_rank,
        top_ranked.canonical_score,
        COALESCE(scores.total_score, 0)::BIGINT,
        COALESCE(scores.today_score, 0)::BIGINT,
        COALESCE(scores.week_score, 0)::BIGINT,
        COALESCE(scores.season_score, 0)::BIGINT,
        scores.last_calculated_at,
        scores.top_tools,
        account.twitter_username::TEXT,
        account.twitter_name::TEXT,
        account.twitter_profile_image,
        account.created_at AT TIME ZONE 'UTC',
        account.last_extension_sync,
        account.subscription_tier::TEXT,
        account.user_type::TEXT,
        account.metadata,
        (
            SELECT MAX(device.last_sync_at)
            FROM public.user_devices AS device
            WHERE device.user_id = top_ranked.ranked_user_id
        )
    FROM top_ranked
    INNER JOIN public.user_scores AS scores
        ON scores.user_id = top_ranked.ranked_user_id
    INNER JOIN public.users AS account
        ON account.id = top_ranked.ranked_user_id
    ORDER BY top_ranked.canonical_rank;
END;
$$;

COMMENT ON FUNCTION public.leaderboard_standings(TEXT, INTEGER) IS
    'Canonical live leaderboard ranking. Owns eligibility (active account with tracked score), season staleness, score ordering, user-id tie-break and top-N limiting (max 1000).';

REVOKE ALL ON FUNCTION public.leaderboard_standings(TEXT, INTEGER)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leaderboard_standings(TEXT, INTEGER)
    TO service_role;

-- The public player count: everyone the all-time board would list, without
-- its 1000-row cap. Keep the WHERE clause in step with the all-time branch
-- above.
CREATE OR REPLACE FUNCTION public.leaderboard_player_count()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT COUNT(*)::INTEGER
    FROM public.user_scores AS scores
    INNER JOIN public.users AS account
        ON account.id = scores.user_id
    WHERE (account.status IS NULL OR account.status = 'active')
      AND COALESCE(scores.total_score, 0) - COALESCE(scores.bonus_score, 0) > 0;
$$;

COMMENT ON FUNCTION public.leaderboard_player_count() IS
    'Number of active accounts with tracked score: the uncapped length of the all-time leaderboard.';

REVOKE ALL ON FUNCTION public.leaderboard_player_count()
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leaderboard_player_count()
    TO service_role;

-- Drop the unscored rows from the rank ledger now instead of waiting for
-- the next refresh: /api/user/me reads its "rank of N" total from here.
-- They sat below every scored player, so no remaining rank moves.
DELETE FROM public.leaderboard_ranks WHERE score <= 0;

-- PostgREST caches function signatures; without a reload the new RPC
-- returns PGRST202 until the API restarts.
NOTIFY pgrst, 'reload schema';
