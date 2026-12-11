-- CreateTable
CREATE TABLE `chat_thread` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `judgeId` INTEGER NOT NULL,
    `eventId` INTEGER NULL,
    `judgeUnread` INTEGER NOT NULL DEFAULT 0,
    `adminUnread` INTEGER NOT NULL DEFAULT 0,
    `lastMessageAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `chat_thread_judgeId_key`(`judgeId`),
    INDEX `chat_thread_lastMessageAt_idx`(`lastMessageAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_message` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `threadId` INTEGER NOT NULL,
    `authorRole` VARCHAR(191) NOT NULL,
    `authorName` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `chat_message_threadId_createdAt_idx`(`threadId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `chat_thread` ADD CONSTRAINT `chat_thread_judgeId_fkey` FOREIGN KEY (`judgeId`) REFERENCES `judge`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `chat_message` ADD CONSTRAINT `chat_message_threadId_fkey` FOREIGN KEY (`threadId`) REFERENCES `chat_thread`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
