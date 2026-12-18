ALTER TABLE "users"
ADD COLUMN "student_include_study_blocks" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "student_schedule_version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "student_schedule_hash" TEXT,
ADD COLUMN "student_schedule_json" JSONB;

ALTER TABLE "audit_logs"
ADD COLUMN "prev_hash" TEXT,
ADD COLUMN "row_hash" TEXT;

CREATE TABLE "student_schedule_prefs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "batch" TEXT,
    "elective_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_schedule_prefs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_schedule_prefs_user_id_class_id_key" ON "student_schedule_prefs"("user_id", "class_id");
CREATE INDEX "student_schedule_prefs_class_id_idx" ON "student_schedule_prefs"("class_id");

ALTER TABLE "student_schedule_prefs" ADD CONSTRAINT "student_schedule_prefs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "student_schedule_prefs" ADD CONSTRAINT "student_schedule_prefs_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "files_class_id_created_at_id_idx" ON "files"("class_id", "created_at" DESC, "id" DESC);

-- Full-text search + trigram acceleration for class-scoped notes
CREATE EXTENSION IF NOT EXISTS pg_trgm;
ALTER TABLE "files"
ADD COLUMN IF NOT EXISTS "search_tsv" tsvector GENERATED ALWAYS AS (
  to_tsvector('english', coalesce("generated_name", '') || ' ' || coalesce("original_name", '') || ' ' || coalesce("module_name", ''))
) STORED;
CREATE INDEX IF NOT EXISTS "files_search_tsv_gin_idx" ON "files" USING GIN ("search_tsv");
CREATE INDEX IF NOT EXISTS "files_title_trgm_idx" ON "files" USING GIN ((coalesce("generated_name", "original_name")) gin_trgm_ops);
