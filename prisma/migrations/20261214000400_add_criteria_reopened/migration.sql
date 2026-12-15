-- A submitted criteria can be reopened for one judge without losing the fact
-- that it was submitted. After the judge submits it again the mark clears.
ALTER TABLE `criteria_submission` ADD COLUMN `reopenedAt` DATETIME(3) NULL;
ALTER TABLE `criteria_submission` ADD COLUMN `reopenSubCriteriaIds` JSON NULL;
