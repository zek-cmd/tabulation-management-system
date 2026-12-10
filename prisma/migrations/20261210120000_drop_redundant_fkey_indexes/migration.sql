-- Drop five standalone indexes that only ever existed on the live database.
--
-- A database built from this migration history never creates them, while the
-- live one carried them as leftovers. That mismatch is what made
-- `prisma migrate dev` report drift and offer a full reset. Each of the five
-- repeats the leading column of an index this project already declares, so
-- dropping them costs no query speed and touches no rows:
--
--   criteria.eventId          -> criteria_eventId_phase_idx (eventId, phase)
--   score.eventId             -> score_eventId_phase_idx    (eventId, phase)
--   score.judgeId             -> score_judgeId_eventId_phase_idx (judgeId, eventId, phase)
--   penalty.eventId           -> penalty_eventId_createdAt_idx (eventId, createdAt)
--   score_submission.eventId  -> score_submission_eventId_judgeId_phase_idx (eventId, judgeId, phase)
--
-- MySQL has no "DROP INDEX IF EXISTS", so every drop is guarded: on a fresh
-- database the index is absent and the statement becomes a no-op instead of
-- failing the migration.

SET @sql = (SELECT IF(COUNT(*) > 0, 'DROP INDEX `criteria_eventId_fkey` ON `criteria`', 'DO 0') FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'criteria' AND INDEX_NAME = 'criteria_eventId_fkey');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(COUNT(*) > 0, 'DROP INDEX `penalty_eventId_fkey` ON `penalty`', 'DO 0') FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'penalty' AND INDEX_NAME = 'penalty_eventId_fkey');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(COUNT(*) > 0, 'DROP INDEX `score_eventId_fkey` ON `score`', 'DO 0') FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'score' AND INDEX_NAME = 'score_eventId_fkey');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(COUNT(*) > 0, 'DROP INDEX `score_judgeId_fkey` ON `score`', 'DO 0') FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'score' AND INDEX_NAME = 'score_judgeId_fkey');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (SELECT IF(COUNT(*) > 0, 'DROP INDEX `score_submission_eventId_fkey` ON `score_submission`', 'DO 0') FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'score_submission' AND INDEX_NAME = 'score_submission_eventId_fkey');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
