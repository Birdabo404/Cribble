-- Migration 076: Index on users(last_extension_sync) for the 5-minute PLAYING NOW
-- count on the leaderboard (and the 24-hour active-today count).
-- Run as a single statement outside any transaction block (required by CONCURRENTLY).

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_last_extension_sync
    ON public.users (last_extension_sync);
