import type { AlbumCdResult, AnalysisSummary, CdEdition } from "@musica2cd/shared";
import { boolean, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const analysisJobs = pgTable("analysis_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  platform: text("platform").notNull(),
  playlistId: text("playlist_id").notNull(),
  playlistUrl: text("playlist_url").notNull(),
  includeDiscogsFallback: boolean("include_discogs_fallback").notNull().default(true),
  status: text("status").notNull().default("queued"),
  totalTracks: integer("total_tracks").notNull().default(0),
  totalAlbums: integer("total_albums").notNull().default(0),
  processedAlbums: integer("processed_albums").notNull().default(0),
  truncated: boolean("truncated").notNull().default(false),
  reportId: text("report_id"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const reports = pgTable("reports", {
  id: text("id").primaryKey(),
  platform: text("platform").notNull(),
  playlistId: text("playlist_id").notNull(),
  playlistUrl: text("playlist_url").notNull(),
  playlistTitle: text("playlist_title").notNull(),
  playlistCoverUrl: text("playlist_cover_url"),
  playlistSnapshotHash: text("playlist_snapshot_hash").notNull(),
  summaryJson: jsonb("summary_json").$type<AnalysisSummary>().notNull(),
  albumsJson: jsonb("albums_json").$type<AlbumCdResult[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const albumCdCache = pgTable("album_cd_cache", {
  cacheKey: text("cache_key").primaryKey(),
  upc: text("upc"),
  mbReleaseGroupId: text("mb_release_group_id"),
  cdStatus: text("cd_status").notNull(),
  matchMethod: text("match_method").notNull(),
  matchConfidence: text("match_confidence").notNull().default("0"),
  canonicalEditionJson: jsonb("canonical_edition_json").$type<CdEdition | null>(),
  editionsJson: jsonb("editions_json").$type<CdEdition[]>().notNull(),
  otherFormatsJson: jsonb("other_formats_json").$type<string[]>().notNull(),
  discogsReleaseId: integer("discogs_release_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const genreCache = pgTable("genre_cache", {
  cacheKey: text("cache_key").primaryKey(),
  genres: jsonb("genres").$type<string[]>().notNull(),
  source: text("source").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
