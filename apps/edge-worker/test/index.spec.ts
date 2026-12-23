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
});
