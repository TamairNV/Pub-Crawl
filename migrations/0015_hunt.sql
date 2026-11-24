-- Hunt mode: missions teams complete during the crawl (photo, quiz answer, or show the ref). Safe to run twice.
CREATE TABLE IF NOT EXISTS HuntMission (
  id CHAR(36) NOT NULL,
  event_id CHAR(36) NOT NULL,
  title VARCHAR(120) NOT NULL,
  description VARCHAR(400) NULL DEFAULT NULL,
  kind VARCHAR(10) NOT NULL DEFAULT 'photo',
  answers VARCHAR(400) NULL DEFAULT NULL,
  points SMALLINT NOT NULL DEFAULT 2,
  flash_until DATETIME NULL DEFAULT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (id),
  KEY idx_hunt_event (event_id),
  CONSTRAINT fk_hunt_event FOREIGN KEY (event_id) REFERENCES Event (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS HuntSubmission (
  id CHAR(36) NOT NULL,
  mission_id CHAR(36) NOT NULL,
  event_id CHAR(36) NOT NULL,
  team_id CHAR(36) NULL DEFAULT NULL,
  user_id CHAR(36) NOT NULL,
  photo_id VARCHAR(255) NULL DEFAULT NULL,
  answer VARCHAR(200) NULL DEFAULT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'pending',
  bonus SMALLINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (id),
  KEY idx_hsub_event (event_id, status),
  KEY idx_hsub_mission (mission_id, team_id),
  CONSTRAINT fk_hsub_mission FOREIGN KEY (mission_id) REFERENCES HuntMission (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
