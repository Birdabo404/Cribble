-- Migration 075: Composite index for keyset-paginated events_raw reads by twitter_user_id.
-- Run as a single statement outside any transaction block (required by CONCURRENTLY).
-- Keep idx_events_raw_twitter_user for now; drop only in a later cleanup after verification.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_events_raw_twitter_user_timestamp_id
    ON public.events_raw (twitter_user_id, "timestamp", id);
