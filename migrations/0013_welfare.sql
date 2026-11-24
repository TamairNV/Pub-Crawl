-- Welfare kit: event plan details, headcount at each pub, heading home / home safe. Safe to run twice.
ALTER TABLE Event ADD COLUMN IF NOT EXISTS plan_info TEXT NULL DEFAULT NULL;
ALTER TABLE Participant
  ADD COLUMN IF NOT EXISTS left_at DATETIME NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS home_safe_at DATETIME NULL DEFAULT NULL;
CREATE TABLE IF NOT EXISTS Checkin (
  event_id CHAR(36) NOT NULL,
  pub_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  checked_by CHAR(36) NULL DEFAULT NULL,
  at DATETIME NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (pub_id, user_id),
  KEY idx_checkin_event (event_id),
  CONSTRAINT fk_checkin_event FOREIGN KEY (event_id) REFERENCES Event (id) ON DELETE CASCADE,
  CONSTRAINT fk_checkin_pub FOREIGN KEY (pub_id) REFERENCES Pub (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
