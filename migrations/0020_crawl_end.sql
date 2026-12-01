-- End of the night: the ref taps "End the crawl" and every phone shows the results (lobby.py /api/end-crawl).
-- NULL = still going (or never started). Crawls made before this stay NULL: they just never showed the wrap card.
ALTER TABLE Event ADD COLUMN IF NOT EXISTS ended_at DATETIME NULL;
