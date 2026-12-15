-- Absent contestants stay in the list but are left off every judge's sheet.
ALTER TABLE `contestant` ADD COLUMN `absent` BOOLEAN NOT NULL DEFAULT false;
