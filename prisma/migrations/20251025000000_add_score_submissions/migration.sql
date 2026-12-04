-- Scores are now submitted (and locked) one contestant at a time, so each
-- submitted contestant gets its own row instead of locking the whole judge.
CREATE TABLE `score_submission` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `judgeId` INTEGER NOT NULL,
    `contestantId` INTEGER NOT NULL,
    `eventId` INTEGER NOT NULL,
    `phase` ENUM('PRELIMINARY', 'FINAL') NOT NULL DEFAULT 'PRELIMINARY',
    `submittedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `score_submission_judgeId_contestantId_phase_key`(`judgeId`, `contestantId`, `phase`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `score_submission`
  ADD CONSTRAINT `score_submission_judgeId_fkey` FOREIGN KEY (`judgeId`) REFERENCES `judge`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `score_submission_contestantId_fkey` FOREIGN KEY (`contestantId`) REFERENCES `contestant`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `score_submission_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
