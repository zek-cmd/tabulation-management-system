-- Per-event over-time deduction rule (Article IV, Section 5).
-- Each event can now carry its own time limit and penalty rate, so Jingle Beats
-- (10 min, 1 point per started 30 s), Fitmas Zumba (15 min, 0.5 point per
-- completed minute) and Sleigh the Dance Floor (9 min, 0.5 per minute) can each
-- be scored with their own rule. Existing events keep the Jingle Beats default.

ALTER TABLE `event` ADD COLUMN `timeLimitSeconds` INTEGER NOT NULL DEFAULT 600;
ALTER TABLE `event` ADD COLUMN `penaltyBlockSeconds` INTEGER NOT NULL DEFAULT 30;
ALTER TABLE `event` ADD COLUMN `penaltyPointsPerBlock` DOUBLE NOT NULL DEFAULT 1;
ALTER TABLE `event` ADD COLUMN `penaltyRoundUp` BOOLEAN NOT NULL DEFAULT true;
