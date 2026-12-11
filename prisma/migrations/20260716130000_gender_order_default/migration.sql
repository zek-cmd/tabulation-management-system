-- The event_genders migration relabeled the stored genderOrder values
-- (MALE,FEMALE,MIX -> Male,Female,Mix) but left the column default as
-- MALE,FEMALE,MIX, so the schema default "Male,Female,Mix" drifted from
-- the migration history. Align the default with the labels.
ALTER TABLE `event` MODIFY `genderOrder` VARCHAR(191) NOT NULL DEFAULT 'Male,Female,Mix';
