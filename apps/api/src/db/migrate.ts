import pg from "pg";

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS analysis_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL,
  playlist_id text NOT NULL,
  playlist_url text NOT NULL,
  include_discogs_fallback boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'queued',
  total_tracks integer NOT NULL DEFAULT 0,
  total_albums integer NOT NULL DEFAULT 0,
  processed_albums integer NOT NULL DEFAULT 0,
  truncated boolean NOT NULL DEFAULT false,
  report_id text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reports (
  id text PRIMARY KEY,
  platform text NOT NULL,
  playlist_id text NOT NULL,
  playlist_url text NOT NULL,
  playlist_title text NOT NULL,
  playlist_cover_url text,
  playlist_snapshot_hash text NOT NULL,
  summary_json jsonb NOT NULL,
  albums_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_platform_playlist_created
  ON reports (platform, playlist_id, created_at DESC);

CREATE TABLE IF NOT EXISTS album_cd_cache (
  cache_key text PRIMARY KEY,
  upc text,
  mb_release_group_id text,
  cd_status text NOT NULL,
  match_method text NOT NULL,
  match_confidence text NOT NULL DEFAULT '0',
  canonical_edition_json jsonb,
  editions_json jsonb NOT NULL,
  other_formats_json jsonb NOT NULL,
  discogs_release_id integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS genre_cache (
  cache_key text PRIMARY KEY,
  genres jsonb NOT NULL,
  source text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
`;

export const ensureAppDatabaseSchema = async (pool: pg.Pool): Promise<void> => {
  await pool.query(BOOTSTRAP_SQL);
};
