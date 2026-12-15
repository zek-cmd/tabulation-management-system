-- Which boxes a judge submitted inside a finished criteria, so only those lock.
ALTER TABLE `criteria_submission`
  ADD COLUMN `submittedSubCriteriaIds` JSON NULL;
