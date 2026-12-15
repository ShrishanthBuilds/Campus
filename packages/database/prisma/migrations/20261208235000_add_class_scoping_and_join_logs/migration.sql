ALTER TABLE "files" ADD COLUMN "class_id" TEXT;
ALTER TABLE "events" ADD COLUMN "class_id" TEXT;
ALTER TABLE "notifications" ADD COLUMN "class_id" TEXT;

CREATE INDEX "files_class_id_idx" ON "files"("class_id");
CREATE INDEX "events_class_id_idx" ON "events"("class_id");
CREATE INDEX "notifications_class_id_idx" ON "notifications"("class_id");

ALTER TABLE "files" ADD CONSTRAINT "files_class_id_fkey"
  FOREIGN KEY ("class_id") REFERENCES "association_classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "events" ADD CONSTRAINT "events_class_id_fkey"
  FOREIGN KEY ("class_id") REFERENCES "association_classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "class_join_logs" (
  "id" TEXT NOT NULL,
  "class_id" TEXT NOT NULL,
  "student_user_id" TEXT NOT NULL,
  "student_name" TEXT NOT NULL,
  "invited_by_user_id" TEXT,
  "invited_by_name" TEXT,
  "invited_by_role" TEXT,
  "invite_code" TEXT NOT NULL,
  "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "class_join_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "class_join_logs_class_id_joined_at_idx" ON "class_join_logs"("class_id", "joined_at");

ALTER TABLE "class_join_logs" ADD CONSTRAINT "class_join_logs_class_id_fkey"
  FOREIGN KEY ("class_id") REFERENCES "association_classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
