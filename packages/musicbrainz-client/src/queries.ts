import type { SqlExecutor } from "./pool.js";

export interface ReleaseGroupCandidate {
  id: number;
  gid: string;
  name: string;
  artistName: string;
  primaryType: string | null;
}

export interface RawReleaseRow extends Record<string, unknown> {
  release_id: number;
  release_gid: string;
  release_name: string;
  status_name: string | null;
  barcode: string | null;
  disc_count: string | number;
  track_count: string | number | null;
  primary_format: string | null;
  country_code: string | null;
  year: number | null;
  month: number | null;
  day: number | null;
  label_name: string | null;
  catalog_number: string | null;
}

/**
 * Stage 1: Exact barcode (UPC-12 / EAN-13) lookup in musicbrainz.release -> release_group.
 */
export const findReleaseGroupsByBarcode = async (
  db: SqlExecutor,
  barcodes: string[],
): Promise<ReleaseGroupCandidate[]> => {
  if (barcodes.length === 0) return [];

  const res = await db.query<{
    id: number;
    gid: string;
    name: string;
    artist_name: string;
    primary_type: string | null;
  }>(
    `
    SELECT DISTINCT
      rg.id,
      rg.gid::text AS gid,
      rg.name,
      ac.name AS artist_name,
      rgpt.name AS primary_type
    FROM musicbrainz.release r
    JOIN musicbrainz.release_group rg ON rg.id = r.release_group
    JOIN musicbrainz.artist_credit ac ON ac.id = rg.artist_credit
    LEFT JOIN musicbrainz.release_group_primary_type rgpt ON rgpt.id = rg.type
    WHERE r.barcode = ANY($1::text[])
    LIMIT 20
    `,
    [barcodes],
  );

  return res.rows.map(r => ({
    id: r.id,
    gid: r.gid,
    name: r.name,
    artistName: r.artist_name,
    primaryType: r.primary_type,
  }));
};

/**
 * Stage 2: Exact ISRC lookup returning candidate release groups (filtered strictly 1:1 by caller).
 */
export const findReleaseGroupsByIsrcs = async (
  db: SqlExecutor,
  isrcs: string[],
): Promise<ReleaseGroupCandidate[]> => {
  const normalized = isrcs.map(i => i.trim().toUpperCase()).filter(Boolean).slice(0, 15);
  if (normalized.length === 0) return [];

  const res = await db.query<{
    id: number;
    gid: string;
    name: string;
    artist_name: string;
    primary_type: string | null;
  }>(
    `
    SELECT DISTINCT
      rg.id,
      rg.gid::text AS gid,
      rg.name,
      ac.name AS artist_name,
      rgpt.name AS primary_type
    FROM musicbrainz.isrc i
    JOIN musicbrainz.recording rec ON rec.id = i.recording
    JOIN musicbrainz.track t ON t.recording = rec.id
    JOIN musicbrainz.medium m ON m.id = t.medium
    JOIN musicbrainz.release r ON r.id = m.release
    JOIN musicbrainz.release_group rg ON rg.id = r.release_group
    JOIN musicbrainz.artist_credit ac ON ac.id = rg.artist_credit
    LEFT JOIN musicbrainz.release_group_primary_type rgpt ON rgpt.id = rg.type
    WHERE i.isrc = ANY($1::bpchar[])
    LIMIT 50
    `,
    [normalized],
  );

  return res.rows.map(r => ({
    id: r.id,
    gid: r.gid,
    name: r.name,
    artistName: r.artist_name,
    primaryType: r.primary_type,
  }));
};

/**
 * Stage 3: Full-text Artist + Album lookup using MusicBrainz's built-in GIN indexes
 * (release_group_idx_txt, artist_credit_idx_txt) for ~5-100ms lookups over 4.7M+ release groups.
 */
export const findReleaseGroupsByArtistAlbum = async (
  db: SqlExecutor,
  artist: string,
  album: string,
): Promise<ReleaseGroupCandidate[]> => {
  if (!artist.trim() || !album.trim()) return [];

  const res = await db.query<{
    id: number;
    gid: string;
    name: string;
    artist_name: string;
    primary_type: string | null;
  }>(
    `
    SELECT DISTINCT
      rg.id,
      rg.gid::text AS gid,
      rg.name,
      ac.name AS artist_name,
      rgpt.name AS primary_type
    FROM musicbrainz.release_group rg
    JOIN musicbrainz.artist_credit ac ON ac.id = rg.artist_credit
    LEFT JOIN musicbrainz.release_group_primary_type rgpt ON rgpt.id = rg.type
    WHERE musicbrainz.mb_simple_tsvector(rg.name::text) @@ plainto_tsquery('musicbrainz.mb_simple', $1)
      AND musicbrainz.mb_simple_tsvector(ac.name::text) @@ plainto_tsquery('musicbrainz.mb_simple', $2)
    LIMIT 25
    `,
    [album, artist],
  );

  return res.rows.map(r => ({
    id: r.id,
    gid: r.gid,
    name: r.name,
    artistName: r.artist_name,
    primaryType: r.primary_type,
  }));
};

/**
 * Fetches all releases belonging to a release_group with format, status, barcode, label, catalog number, and country.
 */
export const getReleaseGroupReleases = async (
  db: SqlExecutor,
  releaseGroupId: number,
): Promise<RawReleaseRow[]> => {
  const res = await db.query<RawReleaseRow>(
    `
    SELECT
      r.id AS release_id,
      r.gid::text AS release_gid,
      r.name AS release_name,
      rs.name AS status_name,
      r.barcode,
      COUNT(DISTINCT m.id) AS disc_count,
      SUM(m.track_count) AS track_count,
      (array_agg(mf.name ORDER BY m.position) FILTER (WHERE mf.name IS NOT NULL))[1] AS primary_format,
      (array_agg(iso.code ORDER BY rc.date_year NULLS LAST, rc.date_month NULLS LAST, rc.date_day NULLS LAST) FILTER (WHERE iso.code IS NOT NULL))[1] AS country_code,
      MIN(rc.date_year) AS year,
      MIN(rc.date_month) AS month,
      MIN(rc.date_day) AS day,
      (array_agg(l.name ORDER BY rl.id) FILTER (WHERE l.name IS NOT NULL))[1] AS label_name,
      (array_agg(rl.catalog_number ORDER BY rl.id) FILTER (WHERE rl.catalog_number IS NOT NULL))[1] AS catalog_number
    FROM musicbrainz.release r
    LEFT JOIN musicbrainz.release_status rs ON rs.id = r.status
    LEFT JOIN musicbrainz.medium m ON m.release = r.id
    LEFT JOIN musicbrainz.medium_format mf ON mf.id = m.format
    LEFT JOIN musicbrainz.release_country rc ON rc.release = r.id
    LEFT JOIN musicbrainz.iso_3166_1 iso ON iso.area = rc.country
    LEFT JOIN musicbrainz.release_label rl ON rl.release = r.id
    LEFT JOIN musicbrainz.label l ON l.id = rl.label
    WHERE r.release_group = $1
    GROUP BY r.id, r.gid, r.name, rs.name, r.barcode
    LIMIT 200
    `,
    [releaseGroupId],
  );

  return res.rows;
};

/**
 * Fallback genre tags from MusicBrainz release_group_tag (used when genapire returns 404).
 */
export const getReleaseGroupTags = async (db: SqlExecutor, releaseGroupId: number, limit = 5): Promise<string[]> => {
  const res = await db.query<{ name: string }>(
    `
    SELECT t.name
    FROM musicbrainz.release_group_tag rgt
    JOIN musicbrainz.tag t ON t.id = rgt.tag
    WHERE rgt.release_group = $1
      AND rgt.count > 0
    ORDER BY rgt.count DESC
    LIMIT $2
    `,
    [releaseGroupId, limit],
  );

  return res.rows.map(r => r.name.trim().toLowerCase()).filter(Boolean);
};
