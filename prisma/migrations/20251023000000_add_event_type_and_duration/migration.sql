-- Add an event category (pageant or general) and a performance duration
ALTER TABLE `event` ADD COLUMN `eventType` ENUM('PAGEANT', 'GENERAL') NOT NULL DEFAULT 'PAGEANT';
ALTER TABLE `contestant` ADD COLUMN `durationSeconds` INTEGER NULL;
