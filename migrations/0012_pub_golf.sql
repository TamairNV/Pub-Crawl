-- Pub golf: a par per pub (hole) and strokes per player per pub. Safe to run twice.
ALTER TABLE Pub
  ADD COLUMN IF NOT EXISTS par TINYINT NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS par_drink VARCHAR(30) NULL DEFAULT NULL;

CREATE TABLE IF NOT EXISTS GolfScore (
  event_id CHAR(36) NOT NULL,
  pub_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  strokes SMALLINT NOT NULL DEFAULT 0,
  penalties SMALLINT NOT NULL DEFAULT 0,
  updated_by CHAR(36) NULL DEFAULT NULL,
  updated_at DATETIME NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (pub_id, user_id),
  KEY idx_golf_event (event_id),
  CONSTRAINT fk_golf_event FOREIGN KEY (event_id) REFERENCES Event (id) ON DELETE CASCADE,
  CONSTRAINT fk_golf_pub FOREIGN KEY (pub_id) REFERENCES Pub (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
