-- Start button: a crawl waits in a lobby until the leader starts it (Event.started_at, may be a few seconds in the
-- future for the countdown). Crawls made before this are treated as already started. Safe to run twice.
ALTER TABLE Event ADD COLUMN IF NOT EXISTS started_at DATETIME NULL DEFAULT NULL;
UPDATE Event SET started_at = created_at WHERE started_at IS NULL AND created_at < NOW() - INTERVAL 1 MINUTE
  AND NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '0019_crawl_start.sql');
