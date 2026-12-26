BEGIN;
CREATE TABLE documents (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  digest TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','ready','failed')),
  revision INTEGER NOT NULL DEFAULT 1,
  leased_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX documents_user_id_digest_key ON documents(user_id,digest);
CREATE INDEX documents_status_leased_at_id_idx ON documents(status,leased_at,id);

CREATE TABLE document_chunks (
  id SERIAL PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE ON UPDATE CASCADE,
  position INTEGER NOT NULL,
  content TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  embedding REAL[] NOT NULL CHECK (cardinality(embedding) BETWEEN 1 AND 16000)
);
CREATE UNIQUE INDEX document_chunks_document_id_position_key ON document_chunks(document_id,position);

-- Store float32 arrays consistently across installations. Use pgvector for
-- exact cosine ranking where available, including Neon.
DO $migration$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    CREATE EXTENSION IF NOT EXISTS vector;
    EXECUTE $sql$
      CREATE FUNCTION rag_cosine(a real[], b real[]) RETURNS double precision
      LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE AS $fn$
        SELECT CASE WHEN cardinality(a) = cardinality(b)
          THEN 1 - (a::vector <=> b::vector) END
      $fn$
    $sql$;
  ELSE
    EXECUTE $sql$
      CREATE FUNCTION rag_cosine(a real[], b real[]) RETURNS double precision
      LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE AS $fn$
        SELECT CASE WHEN cardinality(a) = cardinality(b) THEN
          sum(x*y) / nullif(sqrt(sum(x*x)*sum(y*y)),0) END
        FROM unnest(a::double precision[], b::double precision[]) AS pairs(x,y)
      $fn$
    $sql$;
  END IF;
END
$migration$;
COMMIT;
