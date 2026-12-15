ALTER TABLE "association_classes" ADD COLUMN IF NOT EXISTS "timetable_json" JSONB;
ALTER TABLE "association_classes" ADD COLUMN IF NOT EXISTS "timetable_source_name" TEXT;
ALTER TABLE "association_classes" ADD COLUMN IF NOT EXISTS "timetable_updated_at" TIMESTAMP(3);
