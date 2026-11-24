-- Game types (rules / pub golf / scavenger hunt) and team-paced hunt routes. Safe to run twice.
ALTER TABLE Event
  ADD COLUMN IF NOT EXISTS game_type VARCHAR(8) NOT NULL DEFAULT 'rules',
  ADD COLUMN IF NOT EXISTS hunt_settings TEXT NULL DEFAULT NULL;
ALTER TABLE Pub
  ADD COLUMN IF NOT EXISTS clue VARCHAR(300) NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS clue_answers VARCHAR(300) NULL DEFAULT NULL;
ALTER TABLE HuntMission ADD COLUMN IF NOT EXISTS first_only TINYINT(1) NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS HuntTeamStop (
  event_id CHAR(36) NOT NULL,
  team_id CHAR(36) NOT NULL,
  pub_id CHAR(36) NOT NULL,
  seq INT NOT NULL,
  revealed_at DATETIME NULL DEFAULT NULL,
  arrived_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (team_id, pub_id),
  KEY idx_hts_event (event_id),
  CONSTRAINT fk_hts_event FOREIGN KEY (event_id) REFERENCES Event (id) ON DELETE CASCADE,
  CONSTRAINT fk_hts_pub FOREIGN KEY (pub_id) REFERENCES Pub (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
