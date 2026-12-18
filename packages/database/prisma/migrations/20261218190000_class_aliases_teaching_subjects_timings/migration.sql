ALTER TABLE "users"
ADD COLUMN IF NOT EXISTS "teaching_class_subjects" JSONB;

ALTER TABLE "classes"
ADD COLUMN IF NOT EXISTS "timetable_timings" JSONB;

ALTER TABLE "assignments"
ADD COLUMN IF NOT EXISTS "subject_label" TEXT;

CREATE TABLE IF NOT EXISTS "user_class_aliases" (
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "custom_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_class_aliases_pkey" PRIMARY KEY ("user_id", "class_id")
);

CREATE INDEX IF NOT EXISTS "user_class_aliases_class_id_idx" ON "user_class_aliases"("class_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'user_class_aliases_user_id_fkey'
    ) THEN
        ALTER TABLE "user_class_aliases" ADD CONSTRAINT "user_class_aliases_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'user_class_aliases_class_id_fkey'
    ) THEN
        ALTER TABLE "user_class_aliases" ADD CONSTRAINT "user_class_aliases_class_id_fkey"
        FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
