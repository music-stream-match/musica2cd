import { describe, expect, it, vi } from "vitest";
import { buildApiApp, type ApiDependencies } from "../app";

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
});
