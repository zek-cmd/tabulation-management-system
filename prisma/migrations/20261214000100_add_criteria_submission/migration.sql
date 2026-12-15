-- One row per main criteria a judge has finished, for events that submit one
-- criteria at a time.
CREATE TABLE `criteria_submission` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `judgeId` INTEGER NOT NULL,
    `eventId` INTEGER NOT NULL,
    `criteriaId` INTEGER NOT NULL,
    `phase` VARCHAR(191) NOT NULL DEFAULT 'PRELIMINARY',
    `submittedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `criteria_submission_judgeId_criteriaId_phase_key`(`judgeId`, `criteriaId`, `phase`),
    INDEX `criteria_submission_eventId_judgeId_phase_idx`(`eventId`, `judgeId`, `phase`),
    INDEX `criteria_submission_criteriaId_fkey`(`criteriaId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `criteria_submission` ADD CONSTRAINT `criteria_submission_judgeId_fkey` FOREIGN KEY (`judgeId`) REFERENCES `judge`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `criteria_submission` ADD CONSTRAINT `criteria_submission_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `criteria_submission` ADD CONSTRAINT `criteria_submission_criteriaId_fkey` FOREIGN KEY (`criteriaId`) REFERENCES `criteria`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
