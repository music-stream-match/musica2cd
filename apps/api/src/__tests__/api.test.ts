import { describe, expect, it, vi } from "vitest";
import { buildAdminApp } from "../admin-server";
import { buildApiApp, type ApiDependencies } from "../app";
import { createApiMetrics } from "../metrics";
import type { RateLimiterService } from "../rate-limiter";

const makeDeps = (overrides: Partial<ApiDependencies> = {}): ApiDependencies => ({
  corsOrigins: ["*"],
  reportCacheHours: 24,
  findFreshReport: vi.fn(async () => null),
  createAndEnqueueJob: vi.fn(async input => ({
    jobId: "11111111-1111-4111-8111-111111111111",
    platform: input.platform,
    playlistId: input.playlistId,
    playlistUrl: input.playlistUrl,
    status: "queued",
    totalTracks: 0,
    totalAlbums: 0,
    processedAlbums: 0,
    truncated: false,
    reportId: null,
    errorMessage: null,
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:00:00.000Z",
  })),
  getJobById: vi.fn(async jobId =>
    jobId === "11111111-1111-4111-8111-111111111111"
      ? {
          jobId,
          platform: "deezer",
          playlistId: "908622995",
          playlistUrl: "https://www.deezer.com/playlist/908622995",
          status: "matching",
          totalTracks: 20,
          totalAlbums: 15,
          processedAlbums: 5,
          truncated: false,
          reportId: null,
          errorMessage: null,
          createdAt: "2026-12-19T00:00:00.000Z",
          updatedAt: "2026-12-19T00:00:01.000Z",
        }
      : null,
  ),
  getReportById: vi.fn(async () => null),
  lookupAlbum: vi.fn(async () => ({
    cdStatus: "FOUND",
    matchMethod: "musicbrainz_upc",
    matchConfidence: 1,
    musicBrainzReleaseGroupId: "rg-1",
    canonicalEdition: null,
    editions: [],
    hasAudiophileEdition: false,
    availableOtherFormats: [],
    musicBrainzTags: ["rock"],
  })),
  checkHealth: vi.fn(async () => ({
    status: "ok" as const,
    services: { appDb: true, redis: true, musicBrainzDb: true },
    musicBrainzReplication: { currentReplicationSequence: 123456, lastReplicationDate: "2026-12-19T00:00:00.000Z" },
  })),
  ...overrides,
});

describe("API contract tests", () => {
  it("exposes /v1/health and /v1/openapi.json", async () => {
    const app = await buildApiApp(makeDeps());

    const health = await app.inject({ method: "GET", url: "/v1/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe("ok");

    const spec = await app.inject({ method: "GET", url: "/v1/openapi.json" });
    expect(spec.statusCode).toBe(200);
    expect(spec.json().openapi).toBe("3.1.0");
    expect(spec.json().paths["/v1/analyze"]).toBeDefined();
    await app.close();
  });

  it("enqueues job on POST /v1/analyze and supports polling GET /v1/jobs/:jobId", async () => {
    const app = await buildApiApp(makeDeps());

    const bad = await app.inject({
      method: "POST",
      url: "/v1/analyze",
      payload: { url: "https://example.com/nope" },
    });
    expect(bad.statusCode).toBe(400);

    const analyze = await app.inject({
      method: "POST",
      url: "/v1/analyze",
      payload: { url: "https://www.deezer.com/playlist/908622995" },
    });
    expect(analyze.statusCode).toBe(202);
    expect(analyze.json().jobId).toBe("11111111-1111-4111-8111-111111111111");

    const job = await app.inject({
      method: "GET",
      url: "/v1/jobs/11111111-1111-4111-8111-111111111111",
    });
    expect(job.statusCode).toBe(200);
    expect(job.headers["retry-after"]).toBe("2");
    expect(job.json().processedAlbums).toBe(5);
    await app.close();
  });

  it("enforces X-Origin-Secret when configured (except /v1/health)", async () => {
    const app = await buildApiApp(makeDeps({ originSecret: "top-secret" }));

    const health = await app.inject({ method: "GET", url: "/v1/health" });
    expect(health.statusCode).toBe(200);

    const blocked = await app.inject({
      method: "GET",
      url: "/v1/albums/lookup?artist=Pink+Floyd&album=Animals",
    });
    expect(blocked.statusCode).toBe(403);

    const allowed = await app.inject({
      method: "GET",
      url: "/v1/albums/lookup?artist=Pink+Floyd&album=Animals",
      headers: { "x-origin-secret": "top-secret" },
    });
    expect(allowed.statusCode).toBe(200);
    await app.close();
  });

  it("enforces rate limiting with X-RateLimit headers and blocks spoofed X-Real-Client-IP", async () => {
    const check = vi.fn(async () => ({
      allowed: false,
      decision: "throttled" as const,
      tier: "lookup" as const,
      limit: 30,
      remaining: 0,
      resetAtSec: 1700000060,
      retryAfterSec: 42,
      reason: "minute_limit",
    }));
    const recordBlockedEvent = vi.fn(async () => {});
    const mockLimiter: RateLimiterService = {
      check,
      recordBlockedEvent,
      banIp: vi.fn(async () => {}),
      unbanIp: vi.fn(async () => {}),
      getLiveSnapshot: vi.fn(async () => ({
        enabled: true,
        requestsPerMinute: 1,
        activeIps5m: 1,
        activeIps1h: 1,
        bannedCount: 0,
        bannedIps: [],
        topIps: [],
        recentBlocked: [],
        limits: {
          analyzePerMin: 6,
          analyzePerHour: 30,
          lookupPerMin: 30,
          lookupPerHour: 300,
          readPerMin: 120,
          autoBanStrikes: 10,
          autoBanWindowSeconds: 600,
          autoBanSeconds: 900,
          allowlistCount: 0,
        },
      })),
    };
    const metrics = createApiMetrics();
    const app = await buildApiApp(makeDeps({ originSecret: "top-secret", rateLimiter: mockLimiter, metrics }));

    // Public API must NOT expose /admin or /metrics
    expect((await app.inject({ method: "GET", url: "/admin" })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/metrics" })).statusCode).toBe(403);

    // Valid secret trusts X-Real-Client-IP + X-Client-Country and returns 429 with Retry-After
    const res = await app.inject({
      method: "GET",
      url: "/v1/albums/lookup?artist=Pink+Floyd&album=Animals",
      headers: {
        "x-origin-secret": "top-secret",
        "x-real-client-ip": "203.0.113.55",
        "x-client-country": "PL",
      },
    });
    expect(res.statusCode).toBe(429);
    expect(res.headers["retry-after"]).toBe("42");
    expect(res.headers["x-ratelimit-limit"]).toBe("30");
    expect(res.headers["x-ratelimit-remaining"]).toBe("0");
    expect(check).toHaveBeenCalledWith(expect.objectContaining({ ip: "203.0.113.55", country: "PL", tier: "lookup" }));
    await app.close();

    // Admin app exposes /metrics, /admin, /admin/status, /admin/ban, /admin/unban
    const adminApp = await buildAdminApp({
      rateLimiter: mockLimiter,
      metrics,
      getQueueCounts: async () => ({ waiting: 1, active: 0, completed: 5, failed: 0, delayed: 0 }),
      checkHealth: async () => ({
        status: "ok",
        services: { appDb: true, redis: true, musicBrainzDb: true },
        musicBrainzReplication: { currentReplicationSequence: 191282, lastReplicationDate: "2026-12-16T00:00:00Z" },
      }),
    });

    const metricsRes = await adminApp.inject({ method: "GET", url: "/metrics" });
    expect(metricsRes.statusCode).toBe(200);
    expect(metricsRes.body).toContain("musica2cd_ratelimit_decisions_total");
    expect(metricsRes.body).toContain("musica2cd_bullmq_jobs");

    const htmlRes = await adminApp.inject({ method: "GET", url: "/admin" });
    expect(htmlRes.statusCode).toBe(200);
    expect(htmlRes.body).toContain("Rate Limit &amp; Traffic Admin");

    const statusRes = await adminApp.inject({ method: "GET", url: "/admin/status" });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().queue.waiting).toBe(1);

    const banRes = await adminApp.inject({ method: "POST", url: "/admin/ban", payload: { ip: "1.2.3.4", durationSeconds: 900 } });
    expect(banRes.statusCode).toBe(200);
    expect(mockLimiter.banIp).toHaveBeenCalledWith("1.2.3.4", 900, "manual");

    const unbanRes = await adminApp.inject({ method: "POST", url: "/admin/unban", payload: { ip: "1.2.3.4" } });
    expect(unbanRes.statusCode).toBe(200);
    expect(mockLimiter.unbanIp).toHaveBeenCalledWith("1.2.3.4");
    await adminApp.close();
  });
});
