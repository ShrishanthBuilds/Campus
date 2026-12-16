-- Remove HOD role/tables/associations and evolve AssociationClass into ClassRoom (`classes`)
-- with co-teachers (`class_teachers`), WhatsApp-like permissions, separate teacher invite codes,
-- and WhatsApp-like class messages (`class_messages`).

DROP TABLE IF EXISTS "class_teacher_requests";

ALTER TABLE "association_classes" DROP CONSTRAINT IF EXISTS "association_classes_association_id_fkey";
DROP INDEX IF EXISTS "association_classes_association_id_idx";
ALTER TABLE "association_classes" DROP COLUMN IF EXISTS "association_id";

ALTER TABLE "association_classes" RENAME TO "classes";
ALTER INDEX IF EXISTS "association_classes_pkey" RENAME TO "classes_pkey";
ALTER INDEX IF EXISTS "association_classes_invite_code_key" RENAME TO "classes_invite_code_key";
ALTER INDEX IF EXISTS "association_classes_teacher_id_idx" RENAME TO "classes_teacher_id_idx";
ALTER INDEX IF EXISTS "association_classes_college_id_idx" RENAME TO "classes_college_id_idx";

ALTER TABLE "classes"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "logo_url" TEXT,
  ADD COLUMN "teacher_invite_code" TEXT,
  ADD COLUMN "who_can_send_messages" TEXT NOT NULL DEFAULT 'everyone',
  ADD COLUMN "who_can_edit_info" TEXT NOT NULL DEFAULT 'teachers_only',
  ADD COLUMN "who_can_post_resources" TEXT NOT NULL DEFAULT 'everyone';

UPDATE "classes"
SET "teacher_invite_code" = 'TCH-' || UPPER(SUBSTRING(MD5("id" || clock_timestamp()::text) FROM 1 FOR 8))
WHERE "teacher_invite_code" IS NULL;

ALTER TABLE "classes" ALTER COLUMN "teacher_invite_code" SET NOT NULL;
CREATE UNIQUE INDEX "classes_teacher_invite_code_key" ON "classes"("teacher_invite_code");
CREATE INDEX "classes_branch_id_idx" ON "classes"("branch_id");

ALTER TABLE "classes"
  ADD CONSTRAINT "classes_college_id_fkey"
  FOREIGN KEY ("college_id") REFERENCES "colleges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "classes"
  ADD CONSTRAINT "classes_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "class_teachers" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "teacher_id" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'teacher',
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_teachers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "class_teachers_teacher_id_idx" ON "class_teachers"("teacher_id");
CREATE UNIQUE INDEX "class_teachers_class_id_teacher_id_key" ON "class_teachers"("class_id", "teacher_id");

ALTER TABLE "class_teachers"
  ADD CONSTRAINT "class_teachers_class_id_fkey"
  FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "class_teachers"
  ADD CONSTRAINT "class_teachers_teacher_id_fkey"
  FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "class_teachers" ("id", "class_id", "teacher_id", "role", "joined_at")
SELECT gen_random_uuid()::text, "id", "teacher_id", 'owner', CURRENT_TIMESTAMP
FROM "classes"
WHERE "teacher_id" IS NOT NULL
ON CONFLICT ("class_id", "teacher_id") DO NOTHING;

CREATE TABLE "class_messages" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "attachment_url" TEXT,
    "attachment_name" TEXT,
    "attachment_type" TEXT,
    "linked_resource_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "class_messages_class_id_created_at_idx" ON "class_messages"("class_id", "created_at");

ALTER TABLE "class_messages"
  ADD CONSTRAINT "class_messages_class_id_fkey"
  FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "class_messages"
  ADD CONSTRAINT "class_messages_sender_id_fkey"
  FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP TABLE IF EXISTS "associations";
DROP TABLE IF EXISTS "hod_branches";
DROP TABLE IF EXISTS "hod_requests";

DELETE FROM "users" WHERE "role_id" IN (SELECT "id" FROM "roles" WHERE "name"::text = 'hod');
DELETE FROM "roles" WHERE "name"::text = 'hod';

CREATE TYPE "RoleName_new" AS ENUM ('admin', 'teacher', 'cr', 'student');
ALTER TABLE "roles" ALTER COLUMN "name" TYPE "RoleName_new" USING ("name"::text::"RoleName_new");
DROP TYPE "RoleName";
ALTER TYPE "RoleName_new" RENAME TO "RoleName";
