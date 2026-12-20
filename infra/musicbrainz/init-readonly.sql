-- Idempotent creation of read-only user for musica2cd API & worker.
-- NEVER modifies tables, indexes, or views inside the musicbrainz schema (preserves replication).
SELECT format('CREATE ROLE mb_readonly LOGIN PASSWORD %L', :'mb_readonly_password')
WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'mb_readonly')\gexec

SELECT format('ALTER ROLE mb_readonly WITH LOGIN PASSWORD %L', :'mb_readonly_password')
WHERE EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'mb_readonly')\gexec

GRANT CONNECT ON DATABASE musicbrainz_db TO mb_readonly;
GRANT USAGE ON SCHEMA musicbrainz TO mb_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA musicbrainz TO mb_readonly;
ALTER DEFAULT PRIVILEGES FOR ROLE musicbrainz IN SCHEMA musicbrainz GRANT SELECT ON TABLES TO mb_readonly;

-- Non-unique partial index for sub-millisecond UPC/EAN lookups (safe for hourly DML replication).
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_musica2cd_release_barcode
  ON musicbrainz.release (barcode)
  WHERE barcode IS NOT NULL AND barcode <> '';
