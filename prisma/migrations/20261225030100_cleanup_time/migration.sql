-- Existing Prisma retry deadlines are UTC. Preserve them independently of session time zone.
ALTER TABLE file_removals ALTER COLUMN retry_at TYPE TIMESTAMPTZ(3)
  USING retry_at AT TIME ZONE 'UTC';
