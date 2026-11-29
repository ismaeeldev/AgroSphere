-- Module 11.1/11.2 RAG improvements (tag rg1). ADDITIVE and safe for existing rows:
--   * "metadata" jsonb (title, keywords) and "searchVec" tsvector are NULLABLE columns; old rows stay valid and keep working with the
--     vector-only path. NULL searchVec rows are simply not matched by full-text search until the batched backfill fills them in.
--   * A BEFORE INSERT/UPDATE trigger keeps "searchVec" in sync (a generated column would rewrite the whole table incl. vectors).
--   * RLS is untouched: the table policy (tenant_isolation, FORCE RLS) is row based and covers every column, index and trigger below.
-- 'simple' config (no stemming: product names, active ingredients and doses are matched literally) + unaccent when the extension
-- can be created, else a plain lower() wrapper. Either way the function is IMMUTABLE so it is usable by the trigger and the query.

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS unaccent;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'unaccent not available (%): using plain simple config', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'unaccent') THEN
    EXECUTE $f$CREATE OR REPLACE FUNCTION rag_fts_text(t text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
               AS 'SELECT lower(public.unaccent(''public.unaccent''::regdictionary, t))'$f$;
  ELSE
    EXECUTE $f$CREATE OR REPLACE FUNCTION rag_fts_text(t text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
               AS 'SELECT lower(t)'$f$;
  END IF;
END $$;

ALTER TABLE "DocumentChunk" ADD COLUMN IF NOT EXISTS "metadata" JSONB;
ALTER TABLE "DocumentChunk" ADD COLUMN IF NOT EXISTS "searchVec" tsvector;

CREATE OR REPLACE FUNCTION rag_chunk_search_vec() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  kw text;
BEGIN
  kw := coalesce(array_to_string(ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(NEW."metadata"->'keywords') = 'array' THEN NEW."metadata"->'keywords' ELSE '[]'::jsonb END)), ' '), '');
  NEW."searchVec" :=
    setweight(to_tsvector('simple', rag_fts_text(coalesce(NEW."metadata"->>'title', '') || ' ' || coalesce(NEW."sectionTitle", '') || ' ' || kw)), 'A') ||
    setweight(to_tsvector('simple', rag_fts_text(NEW."content")), 'B');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS "DocumentChunk_search_vec_trg" ON "DocumentChunk";
CREATE TRIGGER "DocumentChunk_search_vec_trg"
  BEFORE INSERT OR UPDATE OF "content", "sectionTitle", "metadata" ON "DocumentChunk"
  FOR EACH ROW EXECUTE FUNCTION rag_chunk_search_vec();

CREATE INDEX IF NOT EXISTS "DocumentChunk_searchVec_idx" ON "DocumentChunk" USING GIN ("searchVec");

-- Backfill of existing rows is done in batches by scripts/backfill-rag-metadata.mts (per tenant, RLS-scoped, no re-embedding).
