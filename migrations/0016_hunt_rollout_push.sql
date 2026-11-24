-- Hunt rollout (missions unlock over the night) and web push subscriptions. Safe to run twice.
ALTER TABLE HuntMission
  ADD COLUMN IF NOT EXISTS pub_id CHAR(36) NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS released_at DATETIME NULL DEFAULT NULL;
ALTER TABLE Event ADD COLUMN IF NOT EXISTS hunt_rollout VARCHAR(8) NOT NULL DEFAULT 'start';

CREATE TABLE IF NOT EXISTS PushSubscription (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  endpoint VARCHAR(700) NOT NULL,
  p256dh VARCHAR(200) NOT NULL,
  auth VARCHAR(100) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT current_timestamp(),
  last_ok_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_endpoint (endpoint(255)),
  KEY idx_push_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
