-- Clear automatically assigned Tamil values from existing restaurants
UPDATE "Restaurant"
SET "nativeLanguage" = NULL
WHERE "nativeLanguage" = 'ta';