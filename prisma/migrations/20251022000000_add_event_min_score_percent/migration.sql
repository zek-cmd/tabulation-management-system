-- Judges may never score below a share of each criteria's weight.
-- The share is now a per-event setting, defaulting to the old 70%.
ALTER TABLE `event` ADD COLUMN `minScorePercent` INTEGER NOT NULL DEFAULT 70;
