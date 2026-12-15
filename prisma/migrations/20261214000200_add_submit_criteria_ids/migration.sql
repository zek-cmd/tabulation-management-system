-- The criteria a judge's sheet shows when the event submits one criteria at a
-- time. Null means every criteria, so existing events keep working as they are.
ALTER TABLE `event` ADD COLUMN `submitCriteriaIds` JSON NULL;
