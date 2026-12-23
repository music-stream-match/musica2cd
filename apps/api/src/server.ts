import {
  createMusicBrainzPool,
  getMusicBrainzReplicationStatus,
  resolveAlbumCdEditions,
} from "@musica2cd/musicbrainz-client";
import type { AnalysisJob, AnalysisReport, StreamingPlatform } from "@musica2cd/shared";
import { Queue } from "bullmq";
import { and, desc, eq, gte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import IORedis from "ioredis";
import pg from "pg";
import { buildAdminApp } from "./admin-server.js";
import { buildApiApp } from "./app.js";
import { loadApiConfig } from "./config.js";
import { ensureAppDatabaseSchema } from "./db/migrate.js";
import { analysisJobs, reports } from "./db/schema.js";
import { createApiMetrics } from "./metrics.js";
import { createRedisRateLimiter } from "./rate-limiter.js";

export const ANALYZE_QUEUE_NAME = "musica2cd-analyze";

const config = loadApiConfig();

const appPool = new pg.Pool({ connectionString: config.APP_DATABASE_URL, max: 10 });
await ensureAppDatabaseSchema(appPool);
const db = drizzle(appPool);

const mbPool = createMusicBrainzPool(config.MUSICBRAINZ_DATABASE_URL, 10);
const redis = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null });
const analyzeQueue = new Queue(ANALYZE_QUEUE_NAME, { connection: redis });
const metrics = createApiMetrics();
const rateLimiter = createRedisRateLimiter(redis, {
  enabled: config.RATE_LIMIT_ENABLED,
  analyzePerMin: config.RATE_LIMIT_ANALYZE_PER_MIN,
  analyzePerHour: config.RATE_LIMIT_ANALYZE_PER_HOUR,
  lookupPerMin: config.RATE_LIMIT_LOOKUP_PER_MIN,
  lookupPerHour: config.RATE_LIMIT_LOOKUP_PER_HOUR,
  readPerMin: config.RATE_LIMIT_READ_PER_MIN,
  autoBanStrikes: config.RATE_LIMIT_AUTOBAN_STRIKES,
  autoBanWindowSeconds: config.RATE_LIMIT_AUTOBAN_WINDOW_SECONDS,
  autoBanSeconds: config.RATE_LIMIT_AUTOBAN_SECONDS,
  allowlistIps: config.RATE_LIMIT_ALLOWLIST_IPS.split(",").map(s => s.trim()).filter(Boolean),
});

const checkHealth = async () => {
  let appDbOk = false;
  let redisOk = false;
  let mbOk = false;
  let replication: { currentReplicationSequence: number | null; lastReplicationDate: string | null } | null = null;

  await Promise.all([
    appPool.query("SELECT 1").then(() => { appDbOk = true; }).catch(() => {}),
    redis.ping().then(res => { redisOk = res === "PONG"; }).catch(() => {}),
    getMusicBrainzReplicationStatus(mbPool)
      .then(status => {
        mbOk = true;
        replication = status;
      })
      .catch(() => {}),
  ]);

  return {
    status: (appDbOk && redisOk && mbOk ? "ok" : "degraded") as "ok" | "degraded",
    services: { appDb: appDbOk, redis: redisOk, musicBrainzDb: mbOk },
    musicBrainzReplication: replication,
  };
};

const getQueueCounts = async () => {
  const counts = await analyzeQueue.getJobCounts("waiting", "active", "completed", "failed", "delayed");
  return {
    waiting: counts.waiting ?? 0,
    active: counts.active ?? 0,
    completed: counts.completed ?? 0,
    failed: counts.failed ?? 0,
    delayed: counts.delayed ?? 0,
  };
};

const mapJobRow = (row: typeof analysisJobs.$inferSelect): AnalysisJob => ({
  jobId: row.id,
  platform: row.platform as StreamingPlatform,
  playlistId: row.playlistId,
  playlistUrl: row.playlistUrl,
  status: row.status as AnalysisJob["status"],
  totalTracks: row.totalTracks,
  totalAlbums: row.totalAlbums,
  processedAlbums: row.processedAlbums,
  truncated: row.truncated,
  reportId: row.reportId,
  errorMessage: row.errorMessage,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const mapReportRow = (row: typeof reports.$inferSelect): AnalysisReport => ({
  reportId: row.id,
  platform: row.platform as StreamingPlatform,
  playlistId: row.playlistId,
  playlistUrl: row.playlistUrl,
  playlistTitle: row.playlistTitle,
  playlistCoverUrl: row.playlistCoverUrl ?? undefined,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  summary: row.summaryJson,
  albums: row.albumsJson,
});

const app = await buildApiApp({
  originSecret: config.ORIGIN_SECRET,
  corsOrigins: config.CORS_ORIGINS.split(",").map(s => s.trim()).filter(Boolean),
  reportCacheHours: config.REPORT_CACHE_HOURS,
  rateLimiter,
  metrics,
  findFreshReport: async (platform, playlistId, maxAgeHours) => {
    const threshold = new Date(Date.now() - maxAgeHours * 3600_000);
    const rows = await db
      .select()
      .from(reports)
      .where(and(eq(reports.platform, platform), eq(reports.playlistId, playlistId), gte(reports.createdAt, threshold)))
      .orderBy(desc(reports.createdAt))
      .limit(1);
    return rows[0] ? mapReportRow(rows[0]) : null;
  },
  createAndEnqueueJob: async input => {
    const inserted = await db
      .insert(analysisJobs)
      .values({
        platform: input.platform,
        playlistId: input.playlistId,
        playlistUrl: input.playlistUrl,
        includeDiscogsFallback: input.includeDiscogsFallback,
        status: "queued",
      })
      .returning();

    const row = inserted[0];
    if (!row) throw new Error("Failed to create analysis job");

    await analyzeQueue.add(
      "analyze-playlist",
      {
        jobId: row.id,
        platform: input.platform,
        playlistId: input.playlistId,
        playlistUrl: input.playlistUrl,
        includeDiscogsFallback: input.includeDiscogsFallback,
      },
      {
        jobId: row.id,
        attempts: 2,
        backoff: { type: "exponential", delay: 3000 },
        removeOnComplete: { age: 3600 },
        removeOnFail: { age: 86_400 },
      },
    );

    return mapJobRow(row);
  },
  getJobById: async jobId => {
    const rows = await db.select().from(analysisJobs).where(eq(analysisJobs.id, jobId)).limit(1);
    return rows[0] ? mapJobRow(rows[0]) : null;
  },
  getReportById: async reportId => {
    const rows = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
    const row = rows[0];
    if (!row || row.expiresAt.getTime() < Date.now()) return null;
    return mapReportRow(row);
  },
  lookupAlbum: async input => {
    return resolveAlbumCdEditions(
      mbPool,
      {
        artist: input.artist,
        albumTitle: input.albumTitle,
        cleanAlbumTitle: input.cleanAlbumTitle,
        isSingleOrEp: input.isSingleOrEp,
        upc: input.upc,
        isrcs: input.isrcs,
        includeDiscogsFallback: input.includeDiscogsFallback,
      },
      { token: config.DISCOGS_TOKEN },
    );
  },
  checkHealth,
});

const adminApp = await buildAdminApp({
  rateLimiter,
  metrics,
  getQueueCounts,
  checkHealth,
});

const shutdown = async () => {
  await Promise.allSettled([adminApp.close(), app.close()]);
  await analyzeQueue.close();
  await redis.quit();
  await appPool.end();
  await mbPool.end();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
await adminApp.listen({ port: config.ADMIN_PORT, host: config.ADMIN_HOST });
app.log.info({ adminPort: config.ADMIN_PORT }, "LAN-only admin & Prometheus metrics server listening");
