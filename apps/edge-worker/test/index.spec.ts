import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleEdgeRequest, resetRateLimitBuckets, type Env } from "../src/index";

const baseEnv: Env = {
  ORIGIN_API_URL: "https://origin-api.internal",
  ORIGIN_SECRET: "shared-secret",
  ALLOWED_ORIGINS: "https://musica2cd.mobulum.com",
  ANALYZE_RATE_LIMIT_PER_MIN: "2",
  READ_RATE_LIMIT_PER_MIN: "100",
};

describe("edge-worker", () => {
  beforeEach(() => {
    resetRateLimitBuckets();
  });

  it("handles CORS preflight", async () => {
    const req = new Request("https://api.musica2cd.mobulum.com/v1/analyze", {
      method: "OPTIONS",
      headers: { Origin: "https://musica2cd.mobulum.com" },
    });
    const res = await handleEdgeRequest(req, baseEnv);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://musica2cd.mobulum.com");
  });

  it("injects X-Origin-Secret, X-Real-Client-IP, and X-Client-Country when forwarding to origin", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(String(input)).toBe("https://origin-api.internal/v1/reports/abc123");
      expect(headers.get("X-Origin-Secret")).toBe("shared-secret");
      expect(headers.get("X-Real-Client-IP")).toBe("203.0.113.42");
      expect(headers.get("X-Client-Country")).toBe("PL");
      return new Response(JSON.stringify({ reportId: "abc123" }), { status: 200 });
    });

    const req = new Request("https://api.musica2cd.mobulum.com/v1/reports/abc123", {
      headers: {
        Origin: "https://musica2cd.mobulum.com",
        "CF-Connecting-IP": "203.0.113.42",
        "CF-IPCountry": "pl",
      },
    });
    const res = await handleEdgeRequest(req, baseEnv, undefined, mockFetch);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
    expect(res.headers.get("Access-Control-Expose-Headers")).toContain("X-RateLimit-Limit");
    expect(res.headers.get("Access-Control-Expose-Headers")).toContain("Retry-After");
  });

  it("rate limits POST /v1/analyze per IP with 429", async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ jobId: "1" }), { status: 202 }));
    const makeReq = () =>
      new Request("https://api.musica2cd.mobulum.com/v1/analyze", {
        method: "POST",
        headers: { "CF-Connecting-IP": "1.2.3.4", "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://www.deezer.com/playlist/908622995" }),
      });

    expect((await handleEdgeRequest(makeReq(), baseEnv, undefined, mockFetch)).status).toBe(202);
    expect((await handleEdgeRequest(makeReq(), baseEnv, undefined, mockFetch)).status).toBe(202);
    const blocked = await handleEdgeRequest(makeReq(), baseEnv, undefined, mockFetch);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
  });

  it("blocks disallowed/scanner paths at edge with 404 without calling origin", async () => {
    const mockFetch = vi.fn(async () => new Response("should not happen", { status: 200 }));
    const blockedPaths = [
      { method: "GET", path: "/.env" },
      { method: "GET", path: "/.git/config" },
      { method: "GET", path: "/config.php" },
      { method: "GET", path: "/js/twint_ch.js" },
      { method: "GET", path: "/" },
      { method: "GET", path: "/favicon.ico" },
      { method: "GET", path: "/v1/jobs/../../.env" },
      { method: "GET", path: "/v1/jobs/%2e%2e/secret" },
      { method: "GET", path: "/v1/docs/.env" },
      { method: "OPTIONS", path: "/.env" },
    ];

    for (const { method, path } of blockedPaths) {
      const req = new Request(`https://api.musica2cd.mobulum.com${path}`, {
        method,
        headers: { "CF-Connecting-IP": "45.138.12.16" },
      });
      const res = await handleEdgeRequest(req, baseEnv, undefined, mockFetch);
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(res.headers.get("X-Edge-Blocked")).toBe("disallowed-path");
    }

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("blocks disallowed HTTP methods on valid paths at edge with 405 and Allow header", async () => {
    const mockFetch = vi.fn(async () => new Response("should not happen", { status: 200 }));
    const disallowed = [
      { method: "GET", path: "/v1/analyze", allow: "POST, OPTIONS" },
      { method: "DELETE", path: "/v1/analyze", allow: "POST, OPTIONS" },
      { method: "POST", path: "/v1/albums/lookup", allow: "GET, HEAD, OPTIONS" },
      { method: "PUT", path: "/v1/reports/abc123", allow: "GET, HEAD, OPTIONS" },
      { method: "DELETE", path: "/v1/health", allow: "GET, HEAD, OPTIONS" },
    ];

    for (const { method, path, allow } of disallowed) {
      const req = new Request(`https://api.musica2cd.mobulum.com${path}`, {
        method,
        headers: { "CF-Connecting-IP": "45.138.12.16" },
      });
      const res = await handleEdgeRequest(req, baseEnv, undefined, mockFetch);
      expect(res.status, `${method} ${path}`).toBe(405);
      expect(res.headers.get("Allow")).toBe(allow);
      expect(res.headers.get("X-Edge-Blocked")).toBe("disallowed-method");
    }

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("allows all documented API routes and CORS preflight on allowed paths", async () => {
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const allowed = [
      { method: "GET", path: "/v1/health" },
      { method: "GET", path: "/v1/docs" },
      { method: "GET", path: "/v1/docs/static/index.html" },
      { method: "GET", path: "/v1/openapi.json" },
      { method: "GET", path: "/v1/jobs/11111111-1111-4111-8111-111111111111" },
      { method: "GET", path: "/v1/reports/abc123" },
      { method: "GET", path: "/v1/albums/lookup?artist=Pink+Floyd&album=Animals" },
      { method: "POST", path: "/v1/analyze" },
    ];

    for (const { method, path } of allowed) {
      const req = new Request(`https://api.musica2cd.mobulum.com${path}`, {
        method,
        headers: { "CF-Connecting-IP": "203.0.113.10" },
      });
      const res = await handleEdgeRequest(req, baseEnv, undefined, mockFetch);
      expect(res.status, `${method} ${path}`).toBe(200);
    }

    const preflight = await handleEdgeRequest(
      new Request("https://api.musica2cd.mobulum.com/v1/analyze", {
        method: "OPTIONS",
        headers: { Origin: "https://musica2cd.mobulum.com" },
      }),
      baseEnv,
      undefined,
      mockFetch,
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Allow")).toBe("POST, OPTIONS");
    expect(mockFetch).toHaveBeenCalledTimes(allowed.length);
  });
});
