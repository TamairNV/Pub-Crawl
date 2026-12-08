-- Usage insights (plan_cc8014ffb93bd71f): anonymous usage events and in-app feedback.
-- No IPs, nothing typed (except Feedback.text, which people write to us on purpose). Events are deleted after
-- 90 days (usage.py prunes; `python -m app.maintenance usage --apply`). No foreign keys: purging a crawl or user
-- must never be blocked by its analytics.
CREATE TABLE IF NOT EXISTS UsageEvent (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ts DATETIME(3) NOT NULL,
  sid CHAR(16) NOT NULL,
  user_id CHAR(36) NULL,
  event_id CHAR(36) NULL,
  role VARCHAR(12) NOT NULL DEFAULT 'anon',
  name VARCHAR(40) NOT NULL,
  route VARCHAR(80) NOT NULL DEFAULT '',
  props TEXT NULL,
  device VARCHAR(8) NOT NULL DEFAULT '',
  ua VARCHAR(16) NOT NULL DEFAULT '',
  build VARCHAR(16) NOT NULL DEFAULT '',
  staff TINYINT(1) NOT NULL DEFAULT 0,
  KEY ix_usage_ts (ts),
  KEY ix_usage_name_ts (name, ts),
  KEY ix_usage_event_ts (event_id, ts)
);

CREATE TABLE IF NOT EXISTS Feedback (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ts DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sid CHAR(16) NOT NULL DEFAULT '',
  user_id CHAR(36) NULL,
  event_id CHAR(36) NULL,
  kind VARCHAR(16) NOT NULL,
  screen VARCHAR(80) NOT NULL DEFAULT '',
  rating TINYINT NULL,
  text VARCHAR(500) NULL,
  staff TINYINT(1) NOT NULL DEFAULT 0,
  KEY ix_feedback_ts (ts)
);
