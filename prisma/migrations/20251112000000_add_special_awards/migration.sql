-- Special awards (for example "Most Facebook Reaction") with a percentage each.
-- A qualifying contestant gets that percentage added as points to the weighted
-- score, so an award worth 5 adds 5.00 points.

CREATE TABLE `special_award` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `eventId` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `percentage` DOUBLE NOT NULL,
    `phase` VARCHAR(191) NOT NULL DEFAULT 'PRELIMINARY',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `special_award_eventId_idx`(`eventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- The candidates the admin marked as qualified for one award. One row per
-- contestant, and the same contestant can qualify for several awards.
CREATE TABLE `special_award_winner` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `awardId` INTEGER NOT NULL,
    `contestantId` INTEGER NOT NULL,
    `eventId` INTEGER NOT NULL,

    UNIQUE INDEX `special_award_winner_awardId_contestantId_key`(`awardId`, `contestantId`),
    INDEX `special_award_winner_eventId_idx`(`eventId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `special_award`
  ADD CONSTRAINT `special_award_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `special_award_winner`
  ADD CONSTRAINT `special_award_winner_awardId_fkey` FOREIGN KEY (`awardId`) REFERENCES `special_award`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `special_award_winner_contestantId_fkey` FOREIGN KEY (`contestantId`) REFERENCES `contestant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `special_award_winner_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
