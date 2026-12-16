-- The boxes an award is judged on, ticked by the admin: ["12", "12:5"].
ALTER TABLE `special_award` ADD COLUMN `criteriaTicks` JSON NULL;
