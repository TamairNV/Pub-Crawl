-- Scavenger hunt: a hint per clue, and teams that are stuck can use the hint or give up (both cost points). Safe to run twice.
ALTER TABLE Pub ADD COLUMN IF NOT EXISTS clue_hint VARCHAR(300) NULL DEFAULT NULL;
ALTER TABLE HuntTeamStop
  ADD COLUMN IF NOT EXISTS hint_at DATETIME NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS gave_up_at DATETIME NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS wrong_guesses INT NOT NULL DEFAULT 0;
