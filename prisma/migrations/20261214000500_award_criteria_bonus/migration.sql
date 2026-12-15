-- Special awards can now be judged on a criteria, and may carry extra bonus points.
ALTER TABLE `special_award`
  ADD COLUMN `bonusPoints` DOUBLE NOT NULL DEFAULT 0,
  ADD COLUMN `criteriaId` INTEGER NULL,
  ADD COLUMN `subCriteriaId` INTEGER NULL;
