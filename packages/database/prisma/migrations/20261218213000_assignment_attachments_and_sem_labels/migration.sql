ALTER TABLE "assignments"
  ADD COLUMN IF NOT EXISTS "attachment_key" TEXT,
  ADD COLUMN IF NOT EXISTS "attachment_name" TEXT,
  ADD COLUMN IF NOT EXISTS "attachment_mime_type" TEXT,
  ADD COLUMN IF NOT EXISTS "attachment_size_bytes" INTEGER;

UPDATE "semesters"
  SET "name" = REGEXP_REPLACE("name", '^Semester\s+', 'Sem ', 'i')
  WHERE "name" ~* '^Semester\s+';

UPDATE "semesters"
  SET "academic_year" = ''
  WHERE "academic_year" IN ('2026-27', '2026-2027', '2026');
