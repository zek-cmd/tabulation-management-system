-- The admin now writes the phases of a contest themselves, so a phase is no
-- longer a fixed database value. Every phase column becomes plain text holding
-- the phase id ("PRELIMINARY", "FINALS", ...), and the event keeps its own list.

-- 1. The phases of the event, as a JSON list.
ALTER TABLE `event` ADD COLUMN `phases` JSON NULL;

-- 2. The current phase becomes plain text.
ALTER TABLE `event`
  MODIFY `currentPhase` VARCHAR(191) NOT NULL DEFAULT 'PRELIMINARY';

-- 3. Criteria, scores and submissions follow the same phase id.
ALTER TABLE `criteria`
  MODIFY `phase` VARCHAR(191) NOT NULL DEFAULT 'PRELIMINARY';

ALTER TABLE `score`
  MODIFY `phase` VARCHAR(191) NOT NULL DEFAULT 'PRELIMINARY';

ALTER TABLE `score_submission`
  MODIFY `phase` VARCHAR(191) NOT NULL DEFAULT 'PRELIMINARY';

-- 4. A judge's closed sheets become one per phase id, in JSON.
ALTER TABLE `judge` ADD COLUMN `lockedPhases` JSON NULL;

-- Existing events: keep the two phases they always had, so nothing on screen
-- changes until the admin edits them.
UPDATE `event`
SET `phases` = JSON_ARRAY(
  JSON_OBJECT('id', 'PRELIMINARY', 'name', 'Preliminary'),
  JSON_OBJECT('id', 'FINAL', 'name', 'Final')
)
WHERE `phases` IS NULL;

-- Existing closed sheets carry over to the new per-phase record.
UPDATE `judge`
SET `lockedPhases` = JSON_OBJECT(
  'PRELIMINARY', COALESCE(`lockedPreliminary`, FALSE),
  'FINAL', COALESCE(`lockedFinal`, FALSE)
)
WHERE `lockedPhases` IS NULL;
