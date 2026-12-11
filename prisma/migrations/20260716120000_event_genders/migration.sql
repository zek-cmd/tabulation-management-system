-- Per-event gender labels: each event carries its own list (["Male","Female","Mix"]
-- by default, plus any the admin added), and a contestant's sex becomes the label
-- itself instead of a fixed database enum.
ALTER TABLE `event` ADD COLUMN `genders` JSON NULL;

ALTER TABLE `contestant` MODIFY `sex` VARCHAR(191) NULL;

-- Map the old fixed values to their labels so existing sheets keep grouping.
UPDATE `contestant`
SET `sex` = CASE `sex`
  WHEN 'MALE' THEN 'Male'
  WHEN 'FEMALE' THEN 'Female'
  WHEN 'MIX' THEN 'Mix'
  ELSE `sex`
END;

-- FEMALE first, so replacing MALE cannot mangle it into "FEMale".
UPDATE `event`
SET `genderOrder` = REPLACE(REPLACE(REPLACE(`genderOrder`, 'FEMALE', 'Female'), 'MIX', 'Mix'), 'MALE', 'Male');

UPDATE `event` SET `genders` = JSON_ARRAY('Male', 'Female', 'Mix') WHERE `genders` IS NULL;
