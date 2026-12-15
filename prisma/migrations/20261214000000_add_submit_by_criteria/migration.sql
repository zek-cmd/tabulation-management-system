-- Turning this on makes the judges' live sheet work one main criteria at a time.
ALTER TABLE `event` ADD COLUMN `submitByCriteria` BOOLEAN NOT NULL DEFAULT false;
