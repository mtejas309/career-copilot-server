BEGIN;
ALTER TABLE resumes ADD COLUMN file_meta JSONB;
ALTER TABLE documents ADD COLUMN file_meta JSONB;

CREATE TABLE file_removals (
  id SERIAL PRIMARY KEY,
  file_meta JSONB NOT NULL,
  retry_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX file_removals_retry_at_idx ON file_removals(retry_at);

-- Capture the previous immutable object even on account cascade or concurrent replacement.
CREATE FUNCTION queue_file_removal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.file_meta IS NOT NULL AND
     (TG_OP = 'DELETE' OR OLD.file_meta->>'key' IS DISTINCT FROM NEW.file_meta->>'key') THEN
    INSERT INTO file_removals(file_meta) VALUES (OLD.file_meta);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER resume_file_removal AFTER DELETE OR UPDATE OF file_meta ON resumes
  FOR EACH ROW EXECUTE FUNCTION queue_file_removal();
CREATE TRIGGER document_file_removal AFTER DELETE OR UPDATE OF file_meta ON documents
  FOR EACH ROW EXECUTE FUNCTION queue_file_removal();
COMMIT;
