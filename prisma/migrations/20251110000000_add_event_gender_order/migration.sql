-- Order of the gender groups on the judges' live scoring sheet.
-- The admin dashboard can now pick which group comes first: for example
-- "MIX,MALE,FEMALE" opens the sheet with the mix contestants, then males,
-- then females. Existing events keep the old order (males first).

ALTER TABLE `event` ADD COLUMN `genderOrder` VARCHAR(191) NOT NULL DEFAULT 'MALE,FEMALE,MIX';
