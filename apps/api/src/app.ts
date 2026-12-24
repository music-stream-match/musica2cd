import cors from "@fastify/cors";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { AlbumLookupOutput } from "@musica2cd/musicbrainz-client";
import {
  AlbumLookupQuerySchema,
  AnalysisJobSchema,
  AnalysisReportSchema,
  AnalyzeRequestSchema,
  parsePlaylistUrl,
  stripAlbumEditionSuffix,
  type AnalysisJob,
  type AnalysisReport,
  type StreamingPlatform,
} from "@musica2cd/shared";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ApiMetrics } from "./metrics.js";
import type { RateLimiterService } from "./rate-limiter.js";
import { matchAllowedApiRoute } from "./route-allowlist.js";

export interface ApiDependencies {
  originSecret?: string;
  corsOrigins: string[];
  reportCacheHours: number;
  rateLimiter?: RateLimiterService;
  metrics?: ApiMetrics;
  findFreshReport(platform: StreamingPlatform, playlistId: string, maxAgeHours: number): Promise<AnalysisReport | null>;
  createAndEnqueueJob(input: {
    platform: StreamingPlatform;
    playlistId: string;
    playlistUrl: string;
    includeDiscogsFallback: boolean;
  }): Promise<AnalysisJob>;
  getJobById(jobId: string): Promise<AnalysisJob | null>;
  getReportById(reportId: string): Promise<AnalysisReport | null>;
  lookupAlbum(input: {
    artist: string;
    albumTitle: string;
    cleanAlbumTitle: string;
    isSingleOrEp: boolean;
    upc?: string;
    isrcs?: string[];
    includeDiscogsFallback: boolean;
  }): Promise<AlbumLookupOutput>;
  checkHealth(): Promise<{
    status: "ok" | "degraded";
    services: {
      appDb: boolean;
      redis: boolean;
      musicBrainzDb: boolean;
    };
    musicBrainzReplication: {
      currentReplicationSequence: number | null;
      lastReplicationDate: string | null;
    } | null;
  }>;
}

export const buildApiApp = async (deps: ApiDependencies): Promise<FastifyInstance> => {
  const app = Fastify({
    logger: true,
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, {
    origin: deps.corsOrigins.includes("*") ? true : deps.corsOrigins,
    methods: ["GET", "POST", "OPTIONS"],
  });

  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "musica2cd API",
        description:
          "Free, open REST API converting public streaming playlists (Spotify, Tidal, Deezer, Apple Music) into official physical CD editions using a local MusicBrainz mirror.",
        version: "0.1.0",
      },
      servers: [{ url: "https://api.musica2cd.mobulum.com", description: "Production Edge API" }],
      tags: [
        { name: "analysis", description: "Playlist analysis jobs and reports" },
        { name: "albums", description: "Direct single-album CD lookup" },
        { name: "system", description: "Health and replication telemetry" },
      ],
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: "/v1/docs",
    uiConfig: { docExpansion: "list", deepLinking: true },
  });

  // Track per-request context for rate limiting and Prometheus metrics.
  const requestStartMap = new WeakMap<FastifyRequest, { startNs: bigint; tier: string; route: string; country: string }>();

  const headerValue = (val: string | string[] | undefined): string | undefined => {
    if (!val) return undefined;
    return Array.isArray(val) ? val[0] : val;
  };

  const resolveClientContext = (req: FastifyRequest, hasValidOriginSecret: boolean): { ip: string; country: string } => {
    const trustedIp = hasValidOriginSecret ? headerValue(req.headers["x-real-client-ip"]) : undefined;
    const rawIp =
      trustedIp?.split(",")[0]?.trim() ||
      headerValue(req.headers["cf-connecting-ip"])?.trim() ||
      req.ip ||
      "unknown";
    const trustedCountry = hasValidOriginSecret ? headerValue(req.headers["x-client-country"]) : undefined;
    const rawCountry =
      trustedCountry?.trim() ||
      headerValue(req.headers["cf-ipcountry"])?.trim() ||
      "XX";
    return { ip: rawIp, country: rawCountry.toUpperCase().slice(0, 8) || "XX" };
  };

  app.addHook("onRequest", async (req, reply) => {
    const pathname = (req.url.split("?")[0] ?? req.url) || "/";
    const routeMatch = matchAllowedApiRoute(req.method, pathname);
    const hasValidSecret = !deps.originSecret || req.headers["x-origin-secret"] === deps.originSecret;
    const { ip, country } = resolveClientContext(req, hasValidSecret);
    const tier = routeMatch.allowed ? routeMatch.tier : "blocked";

    requestStartMap.set(req, { startNs: process.hrtime.bigint(), tier, route: routeMatch.normalizedRoute, country });

    if (!routeMatch.allowed) {
      if (deps.rateLimiter) {
        deps.rateLimiter
          .recordBlockedEvent({
            ip,
            country,
            method: req.method,
            path: pathname,
            tier: "blocked",
            statusCode: routeMatch.statusCode,
            reason: routeMatch.reason,
          })
          .catch(() => {});
      }
      if (routeMatch.statusCode === 405) {
        reply.header("Allow", routeMatch.allow);
        return reply.status(405).send({ error: "Method not allowed" });
      }
      return reply.status(404).send({ error: "Not found" });
    }

    const skipAuthAndRateLimit = routeMatch.tier === "exempt" || req.method === "OPTIONS";

    // Optional Cloudflare Worker shared secret enforcement (keeps tunnel inaccessible directly).
    if (deps.originSecret && !skipAuthAndRateLimit && req.headers["x-origin-secret"] !== deps.originSecret) {
      if (deps.rateLimiter) {
        deps.rateLimiter
          .recordBlockedEvent({
            ip,
            country,
            method: req.method,
            path: pathname,
            tier: routeMatch.tier,
            statusCode: 403,
            reason: "invalid_origin_secret",
          })
          .catch(() => {});
      }
      return reply.status(403).send({ error: "Forbidden: invalid origin secret" });
    }

    if (deps.rateLimiter && !skipAuthAndRateLimit && routeMatch.tier !== "exempt") {
      const decision = await deps.rateLimiter.check({
        ip,
        country,
        tier: routeMatch.tier,
        method: req.method,
        path: pathname,
      });

      reply.header("X-RateLimit-Limit", String(decision.limit));
      reply.header("X-RateLimit-Remaining", String(decision.remaining));
      reply.header("X-RateLimit-Reset", String(decision.resetAtSec));
      deps.metrics?.rateLimitDecisionsTotal.inc({ tier: routeMatch.tier, decision: decision.decision });

      if (!decision.allowed) {
        reply.header("Retry-After", String(decision.retryAfterSec));
        return reply.status(429).send({
          error: "Rate limit exceeded. Please retry shortly.",
          retryAfterSec: decision.retryAfterSec,
          reason: decision.reason ?? "rate_limit",
        });
      }
    }
  });

  app.addHook("onResponse", async (req, reply) => {
    if (!deps.metrics) return;
    const ctx = requestStartMap.get(req);
    if (!ctx) return;
    const durationSec = Number(process.hrtime.bigint() - ctx.startNs) / 1e9;
    deps.metrics.httpRequestsTotal.inc({
      tier: ctx.tier,
      route: ctx.route,
      status_code: String(reply.statusCode),
      country: ctx.country,
    });
    deps.metrics.httpRequestDurationSeconds.observe({ tier: ctx.tier, route: ctx.route }, durationSec);
  });

  app.get("/v1/openapi.json", { schema: { hide: true } }, async (_req, reply) => {
    reply.header("Cache-Control", "public, max-age=3600");
    return app.swagger();
  });

  app.get(
    "/v1/health",
    {
      schema: {
        tags: ["system"],
        summary: "Service health and MusicBrainz replication status",
      },
    },
    async (_req, reply) => {
      const health = await deps.checkHealth();
      reply.header("Cache-Control", "no-store");
      return reply.status(health.status === "ok" ? 200 : 503).send(health);
    },
  );

  app.post(
    "/v1/analyze",
    {
      schema: {
        tags: ["analysis"],
        summary: "Submit a public streaming playlist URL for CD edition analysis",
        body: AnalyzeRequestSchema,
        response: {
          200: z.object({ cached: z.literal(true), report: AnalysisReportSchema }),
          202: z.object({
            cached: z.literal(false),
            jobId: z.string(),
            status: z.string(),
            statusUrl: z.string(),
          }),
          400: z.object({ error: z.string() }),
        },
      },
    },
    async (req, reply) => {
      const parsed = parsePlaylistUrl(req.body.url);
      if (!parsed) {
        return reply.status(400).send({
          error: "Unsupported or invalid playlist URL. Supported platforms: Spotify, Tidal, Deezer, Apple Music.",
        });
      }

      if (!req.body.forceRefresh) {
        const cached = await deps.findFreshReport(parsed.platform, parsed.playlistId, deps.reportCacheHours);
        if (cached) {
          deps.metrics?.analyzeCacheTotal.inc({ result: "hit" });
          reply.header("Cache-Control", "public, max-age=3600");
          return reply.status(200).send({ cached: true, report: cached });
        }
        deps.metrics?.analyzeCacheTotal.inc({ result: "miss" });
      } else {
        deps.metrics?.analyzeCacheTotal.inc({ result: "miss" });
      }

      const job = await deps.createAndEnqueueJob({
        platform: parsed.platform,
        playlistId: parsed.playlistId,
        playlistUrl: parsed.normalizedUrl,
        includeDiscogsFallback: req.body.includeDiscogsFallback,
      });

      return reply.status(202).send({
        cached: false,
        jobId: job.jobId,
        status: job.status,
        statusUrl: `/v1/jobs/${job.jobId}`,
      });
    },
  );

  app.get(
    "/v1/jobs/:jobId",
    {
      schema: {
        tags: ["analysis"],
        summary: "Poll playlist analysis job progress",
        params: z.object({ jobId: z.string().uuid() }),
        response: {
          200: AnalysisJobSchema,
          404: z.object({ error: z.string() }),
        },
      },
    },
    async (req, reply) => {
      const job = await deps.getJobById(req.params.jobId);
      if (!job) {
        return reply.status(404).send({ error: "Analysis job not found" });
      }
      reply.header("Cache-Control", "no-store");
      if (job.status !== "completed" && job.status !== "failed") {
        reply.header("Retry-After", "2");
      }
      return reply.send(job);
    },
  );

  app.get(
    "/v1/reports/:reportId",
    {
      schema: {
        tags: ["analysis"],
        summary: "Fetch a completed playlist-to-CD analysis report",
        params: z.object({ reportId: z.string().min(4).max(32) }),
        response: {
          200: AnalysisReportSchema,
          404: z.object({ error: z.string() }),
        },
      },
    },
    async (req, reply) => {
      const report = await deps.getReportById(req.params.reportId);
      if (!report) {
        return reply.status(404).send({ error: "Report not found or expired" });
      }
      reply.header("Cache-Control", "public, max-age=3600");
      return reply.send(report);
    },
  );

  app.get(
    "/v1/albums/lookup",
    {
      schema: {
        tags: ["albums"],
        summary: "Direct lookup of official CD editions for a single album",
        querystring: AlbumLookupQuerySchema,
      },
    },
    async (req, reply) => {
      const artist = req.query.artist ?? "";
      const albumTitle = req.query.album ?? "";
      const cleaned = stripAlbumEditionSuffix(albumTitle);

      const mbStartNs = process.hrtime.bigint();
      const result = await deps.lookupAlbum({
        artist,
        albumTitle,
        cleanAlbumTitle: cleaned.cleanTitle,
        isSingleOrEp: cleaned.isSingleOrEp,
        upc: req.query.upc,
        isrcs: req.query.isrc ? [req.query.isrc] : undefined,
        includeDiscogsFallback: req.query.includeDiscogsFallback,
      });
      if (deps.metrics) {
        const mbDurationSec = Number(process.hrtime.bigint() - mbStartNs) / 1e9;
        deps.metrics.mbLookupDurationSeconds.observe(
          { method: result.matchMethod, status: result.cdStatus },
          mbDurationSec,
        );
      }

      reply.header("Cache-Control", "public, max-age=86400");
      return reply.send({
        query: { artist: artist || undefined, album: albumTitle || undefined, upc: req.query.upc, isrc: req.query.isrc },
        ...result,
      });
    },
  );

  return app;
};
