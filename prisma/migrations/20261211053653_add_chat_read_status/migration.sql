-- AlterTable
ALTER TABLE `chat_message` ADD COLUMN `deliveredAt` DATETIME(3) NULL,
    ADD COLUMN `seenAt` DATETIME(3) NULL;
