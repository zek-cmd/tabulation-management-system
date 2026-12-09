-- Penalties typed in by the admin, replacing the automatic over-time deduction.
-- A penalty is a name plus how many points it takes off, and it belongs to one
-- event. The second table records which contestant was given which penalty.

CREATE TABLE `penalty` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(191) NOT NULL,
    `points` DOUBLE NOT NULL DEFAULT 0,
    `eventId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `contestant_penalty` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `penaltyId` INTEGER NOT NULL,
    `contestantId` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `contestant_penalty_penaltyId_contestantId_key`(`penaltyId`, `contestantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `penalty` ADD CONSTRAINT `penalty_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `contestant_penalty` ADD CONSTRAINT `contestant_penalty_penaltyId_fkey` FOREIGN KEY (`penaltyId`) REFERENCES `penalty`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `contestant_penalty` ADD CONSTRAINT `contestant_penalty_contestantId_fkey` FOREIGN KEY (`contestantId`) REFERENCES `contestant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- The over-time rule is gone: the admin now states the penalty by hand.
ALTER TABLE `event` DROP COLUMN `timeLimitSeconds`;
ALTER TABLE `event` DROP COLUMN `penaltyBlockSeconds`;
ALTER TABLE `event` DROP COLUMN `penaltyPointsPerBlock`;
ALTER TABLE `event` DROP COLUMN `penaltyRoundUp`;
