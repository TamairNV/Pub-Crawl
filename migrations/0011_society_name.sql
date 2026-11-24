-- Name the organiser gives after buying a Society crawl (shown on the reveal, recap, poster and player screens).
-- Safe to run twice.
ALTER TABLE Event ADD COLUMN IF NOT EXISTS society_name VARCHAR(80) NULL DEFAULT NULL;
