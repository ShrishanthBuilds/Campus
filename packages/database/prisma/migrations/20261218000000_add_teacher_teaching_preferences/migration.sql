ALTER TABLE "users"
ADD COLUMN "teaching_subjects" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "teaching_class_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "teaching_classes_custom" BOOLEAN NOT NULL DEFAULT false;
