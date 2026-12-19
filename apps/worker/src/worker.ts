import { createHash } from "node:crypto";
import { createMusicBrainzPool, resolveAlbumCdEditions } from "@musica2cd/musicbrainz-client";
import {
  BUILTIN_COMPOSITE_ARTISTS,
  groupTracksByAlbum,
  type AlbumCdResult,
  type AnalysisSummary,
  type CdEdition,
  type CdStatus,
  type GenreCount,
  type GenreSource,
  type MatchMethod,
  type StreamingPlatform,
} from "@musica2cd/shared";
import {
  fetchDeezerTrackDetails,
  fetchGenapireGenres,
  fetchPublicPlaylist,
  lookupMusicaTrackMapping,
} from "@musica2cd/streaming-clients";
import { Worker } from "bullmq";
import { eq } from "drizzle-orm";
import { jsonb, pgTable, boolean, integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import IORedis from "ioredis";
import { nanoid } from "nanoid";
import pg from "pg";
import { loadWorkerConfig } from "./config.js";

const ANALYZE_QUEUE_NAME = "musica2cd-analyze";

const analysisJobs = pgTable("analysis_jobs", {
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

const reports = pgTable("reports", {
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

const albumCdCache = pgTable("album_cd_cache", {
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

const genreCache = pgTable("genre_cache", {
  cacheKey: text("cache_key").primaryKey(),
  genres: jsonb("genres").$type<string[]>().notNull(),
  source: text("source").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

interface AnalyzeJobPayload {
  jobId: string;
  platform: StreamingPlatform;
  playlistId: string;
  playlistUrl: string;
  includeDiscogsFallback: boolean;
}

const config = loadWorkerConfig();
const appPool = new pg.Pool({ connectionString: config.APP_DATABASE_URL, max: 10 });
const db = drizzle(appPool);
const mbPool = createMusicBrainzPool(config.MUSICBRAINZ_DATABASE_URL, 10);
const redis = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null });

const updateJob = async (jobId: string, patch: Partial<typeof analysisJobs.$inferInsert>) => {
  await db
    .update(analysisJobs)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(analysisJobs.id, jobId));
};

const computeSnapshotHash = (trackIds: string[]): string =>
  createHash("sha256").update(trackIds.join("|")).digest("hex").slice(0, 16);

const buildGenreBreakdown = (albums: AlbumCdResult[]): GenreCount[] => {
  const counts = new Map<string, number>();
  for (const album of albums) {
    for (const genre of album.genres) {
      counts.set(genre, (counts.get(genre) ?? 0) + 1);
    }
  }
  const total = albums.length || 1;
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([genre, count]) => ({
      genre,
      count,
      percentage: Number(((count / total) * 100).toFixed(1)),
    }));
};

const processPlaylistJob = async (payload: AnalyzeJobPayload): Promise<void> => {
  const { jobId, playlistUrl, includeDiscogsFallback } = payload;

  try {
    await updateJob(jobId, { status: "fetching" });

    const fetched = await fetchPublicPlaylist(
      playlistUrl,
      {
        spotifyClientId: config.SPOTIFY_CLIENT_ID,
        spotifyClientSecret: config.SPOTIFY_CLIENT_SECRET,
        spotifyPathfinderHash: config.SPOTIFY_PATHFINDER_HASH,
        tidalClientId: config.TIDAL_CLIENT_ID,
        tidalClientSecret: config.TIDAL_CLIENT_SECRET,
        appleMusicEnabled: config.APPLE_MUSIC_ENABLED,
        appleMusicDeveloperToken: config.APPLE_MUSIC_DEVELOPER_TOKEN,
      },
      { maxTracks: config.MAX_PLAYLIST_TRACKS },
    );

    const groupedAlbums = groupTracksByAlbum(fetched.tracks, BUILTIN_COMPOSITE_ARTISTS);
    await updateJob(jobId, {
      status: "matching",
      totalTracks: fetched.tracks.length,
      totalAlbums: groupedAlbums.length,
      processedAlbums: 0,
      truncated: fetched.truncated,
    });

    const albumResults: AlbumCdResult[] = [];
    let processed = 0;

    for (const album of groupedAlbums) {
      let upc = album.upc;
      const isrcs = [...album.isrcs];

      // Bridge Spotify Pathfinder tracks lacking UPC/ISRC via api-musica.mobulum.com -> Deezer API
      if (fetched.platform === "spotify" && fetched.sourceMode === "web_pathfinder" && !upc && isrcs.length === 0) {
        const firstTrackId = album.playlistTracks[0]?.providerTrackId;
        if (firstTrackId) {
          const mapping = await lookupMusicaTrackMapping("spotify", firstTrackId, {
            baseUrl: config.MUSICA_API_BASE_URL,
          });
          if (mapping?.deezerTrackId) {
            const deezerTrack = await fetchDeezerTrackDetails(mapping.deezerTrackId);
            if (deezerTrack?.upc) upc = deezerTrack.upc;
            if (deezerTrack?.isrc) isrcs.push(deezerTrack.isrc);
          }
        }
      }

      const cdCacheKey = upc ? `upc:${upc}` : `aa:${album.albumKey}:${album.isSingleOrEp ? "s" : "a"}`;
      const cachedRows = await db.select().from(albumCdCache).where(eq(albumCdCache.cacheKey, cdCacheKey)).limit(1);
      const cachedCd = cachedRows[0] && cachedRows[0].expiresAt.getTime() > Date.now() ? cachedRows[0] : null;

      let cdStatus: CdStatus;
      let matchMethod: MatchMethod;
      let matchConfidence: number;
      let mbReleaseGroupId: string | undefined;
      let canonicalEdition: CdEdition | null;
      let editions: CdEdition[];
      let otherFormats: string[];
      let mbTags: string[] = [];

      if (cachedCd) {
        cdStatus = cachedCd.cdStatus as CdStatus;
        matchMethod = cachedCd.matchMethod as MatchMethod;
        matchConfidence = Number(cachedCd.matchConfidence) || 0;
        mbReleaseGroupId = cachedCd.mbReleaseGroupId ?? undefined;
        canonicalEdition = cachedCd.canonicalEditionJson;
        editions = cachedCd.editionsJson;
        otherFormats = cachedCd.otherFormatsJson;
      } else {
        const resolved = await resolveAlbumCdEditions(
          mbPool,
          {
            artist: album.artist,
            albumTitle: album.albumTitle,
            cleanAlbumTitle: album.cleanAlbumTitle,
            isSingleOrEp: album.isSingleOrEp,
            upc,
            isrcs,
            playlistTrackCount: album.playlistTracks.length,
            includeDiscogsFallback,
          },
          { token: config.DISCOGS_TOKEN },
        );

        cdStatus = resolved.cdStatus;
        matchMethod = resolved.matchMethod;
        matchConfidence = resolved.matchConfidence;
        mbReleaseGroupId = resolved.musicBrainzReleaseGroupId;
        canonicalEdition = resolved.canonicalEdition;
        editions = resolved.editions;
        otherFormats = resolved.availableOtherFormats;
        mbTags = resolved.musicBrainzTags;

        const cacheExpires = new Date(Date.now() + config.CACHE_TTL_DAYS * 86_400_000);
        await db
          .insert(albumCdCache)
          .values({
            cacheKey: cdCacheKey,
            upc: upc ?? null,
            mbReleaseGroupId: mbReleaseGroupId ?? null,
            cdStatus,
            matchMethod,
            matchConfidence: String(matchConfidence),
            canonicalEditionJson: canonicalEdition,
            editionsJson: editions,
            otherFormatsJson: otherFormats,
            discogsReleaseId: resolved.discogsReleaseId ?? null,
            updatedAt: new Date(),
            expiresAt: cacheExpires,
          })
          .onConflictDoUpdate({
            target: albumCdCache.cacheKey,
            set: {
              cdStatus,
              matchMethod,
              matchConfidence: String(matchConfidence),
              canonicalEditionJson: canonicalEdition,
              editionsJson: editions,
              otherFormatsJson: otherFormats,
              discogsReleaseId: resolved.discogsReleaseId ?? null,
              updatedAt: new Date(),
              expiresAt: cacheExpires,
            },
          });
      }

      // Genre enrichment: cache -> genapire.mobulum.com -> MusicBrainz tags
      const genreCacheKey = `${album.normalizedArtist}::${album.cleanAlbumTitle.toLowerCase()}`;
      const cachedGenreRows = await db.select().from(genreCache).where(eq(genreCache.cacheKey, genreCacheKey)).limit(1);
      const cachedGenre =
        cachedGenreRows[0] && cachedGenreRows[0].expiresAt.getTime() > Date.now() ? cachedGenreRows[0] : null;

      let genres: string[] = [];
      let genreSource: GenreSource = "none";

      if (cachedGenre) {
        genres = cachedGenre.genres;
        genreSource = cachedGenre.source as GenreSource;
      } else {
        const genapire = await fetchGenapireGenres(album.artist, album.cleanAlbumTitle, {
          baseUrl: config.GENAPIRE_BASE_URL,
        });
        if (genapire.genres.length > 0) {
          genres = genapire.genres;
          genreSource = "genapire";
        } else if (mbTags.length > 0) {
          genres = mbTags;
          genreSource = "musicbrainz";
        }

        const genreExpires = new Date(Date.now() + config.GENRE_CACHE_TTL_DAYS * 86_400_000);
        await db
          .insert(genreCache)
          .values({ cacheKey: genreCacheKey, genres, source: genreSource, updatedAt: new Date(), expiresAt: genreExpires })
          .onConflictDoUpdate({
            target: genreCache.cacheKey,
            set: { genres, source: genreSource, updatedAt: new Date(), expiresAt: genreExpires },
          });
      }

      albumResults.push({
        albumKey: album.albumKey,
        artist: album.artist,
        albumTitle: album.albumTitle,
        cleanAlbumTitle: album.cleanAlbumTitle,
        isSingleOrEp: album.isSingleOrEp,
        coverUrl: album.coverUrl,
        releaseYear: album.releaseYear ?? canonicalEdition?.year,
        upc,
        genres,
        genreSource,
        playlistTracks: album.playlistTracks,
        cdStatus,
        matchMethod,
        matchConfidence,
        musicBrainzReleaseGroupId: mbReleaseGroupId,
        canonicalEdition,
        editionsCount: editions.length,
        editions,
        hasAudiophileEdition: editions.some(e => e.cdTier === "audiophile"),
        availableOtherFormats: otherFormats,
      });

      processed++;
      if (processed % 3 === 0 || processed === groupedAlbums.length) {
        await updateJob(jobId, { processedAlbums: processed });
      }
    }

    await updateJob(jobId, { status: "enriching", processedAlbums: processed });

    const foundOnCdCount = albumResults.filter(a => a.cdStatus === "FOUND").length;
    const notFoundOnCdCount = albumResults.length - foundOnCdCount;
    const audiophileAvailableCount = albumResults.filter(a => a.hasAudiophileEdition).length;

    const summary: AnalysisSummary = {
      totalTracks: fetched.tracks.length,
      totalAlbums: albumResults.length,
      foundOnCdCount,
      notFoundOnCdCount,
      cdCoveragePercent: albumResults.length > 0 ? Number(((foundOnCdCount / albumResults.length) * 100).toFixed(1)) : 0,
      audiophileAvailableCount,
      truncated: fetched.truncated,
      totalPlaylistTracks: fetched.totalPlaylistTracks,
      genreBreakdown: buildGenreBreakdown(albumResults),
    };

    const reportId = nanoid(12);
    const expiresAt = new Date(Date.now() + config.REPORT_TTL_DAYS * 86_400_000);
    await db.insert(reports).values({
      id: reportId,
      platform: fetched.platform,
      playlistId: fetched.playlistId,
      playlistUrl,
      playlistTitle: fetched.title,
      playlistCoverUrl: fetched.coverUrl ?? null,
      playlistSnapshotHash: computeSnapshotHash(fetched.tracks.map(t => t.providerTrackId)),
      summaryJson: summary,
      albumsJson: albumResults,
      expiresAt,
    });

    await updateJob(jobId, { status: "completed", reportId, processedAlbums: albumResults.length });
    console.log(`[worker] Job ${jobId} completed -> report ${reportId} (${foundOnCdCount}/${albumResults.length} on CD)`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown worker error";
    await updateJob(jobId, { status: "failed", errorMessage: message });
    throw err;
  }
};

const worker = new Worker<AnalyzeJobPayload>(ANALYZE_QUEUE_NAME, async job => processPlaylistJob(job.data), {
  connection: redis,
  concurrency: config.WORKER_CONCURRENCY,
});

worker.on("failed", (job, err) => {
  console.error(`[worker] Job ${job?.id} failed:`, err.message);
});

console.log(`[worker] Listening on queue "${ANALYZE_QUEUE_NAME}" (concurrency=${config.WORKER_CONCURRENCY})`);

const shutdown = async () => {
  await worker.close();
  await redis.quit();
  await appPool.end();
  await mbPool.end();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
