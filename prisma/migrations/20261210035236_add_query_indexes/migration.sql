-- CreateIndex
CREATE INDEX `criteria_eventId_phase_idx` ON `criteria`(`eventId`, `phase`);

-- CreateIndex
CREATE INDEX `penalty_eventId_createdAt_idx` ON `penalty`(`eventId`, `createdAt`);

-- CreateIndex
CREATE INDEX `score_judgeId_eventId_phase_idx` ON `score`(`judgeId`, `eventId`, `phase`);

-- CreateIndex
CREATE INDEX `score_eventId_phase_idx` ON `score`(`eventId`, `phase`);

-- CreateIndex
CREATE INDEX `score_submission_eventId_judgeId_phase_idx` ON `score_submission`(`eventId`, `judgeId`, `phase`);
