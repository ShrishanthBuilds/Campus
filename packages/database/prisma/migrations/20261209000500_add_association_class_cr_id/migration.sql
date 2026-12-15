ALTER TABLE "association_classes" ADD COLUMN IF NOT EXISTS "cr_id" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'association_classes_cr_id_fkey'
  ) THEN
    ALTER TABLE "association_classes" ADD CONSTRAINT "association_classes_cr_id_fkey"
      FOREIGN KEY ("cr_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
