import { matchAllowedApiRoute } from "./route-allowlist";

export interface Env {
  ORIGIN_API_URL: string;
  ORIGIN_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  ANALYZE_RATE_LIMIT_PER_MIN?: string;
  READ_RATE_LIMIT_PER_MIN?: string;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, RateBucket>();

export const resetRateLimitBuckets = (): void => {
  memoryBuckets.clear();
};

const checkRateLimit = (key: string, limit: number, windowMs = 60_000): { allowed: boolean; retryAfterSec: number } => {
  const now = Date.now();
  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.count >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
};

const buildCorsHeaders = (request: Request, env: Env): Record<string, string> => {
  const allowed = (env.ALLOWED_ORIGINS ?? "*").split(",").map(s => s.trim()).filter(Boolean);
  const origin = request.headers.get("Origin");
  const allowOrigin =
    allowed.includes("*") ? "*" : origin && allowed.includes(origin) ? origin : (allowed[0] ?? "*");

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Expose-Headers": "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After, X-Edge-Cache",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
};

const getEdgeCacheTtl = (method: string, pathname: string): number => {
  if (method !== "GET") return 0;
  if (pathname.startsWith("/v1/reports/")) return 3600;
  if (pathname === "/v1/albums/lookup") return 86_400;
  if (pathname === "/v1/openapi.json") return 3600;
  return 0;
};

const getCache = (): Cache | null => {
  try {
    return (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default ?? null;
  } catch {
    return null;
  }
};

export const handleEdgeRequest = async (
  request: Request,
  env: Env,
  ctx?: { waitUntil: (promise: Promise<unknown>) => void },
  fetchImpl: typeof fetch = fetch,
): Promise<Response> => {
  const corsHeaders = buildCorsHeaders(request, env);
  const url = new URL(request.url);
  const routeMatch = matchAllowedApiRoute(request.method, url.pathname);

  if (!routeMatch.allowed) {
    if (routeMatch.statusCode === 405) {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          Allow: routeMatch.allow,
          "Cache-Control": "no-store",
          "X-Edge-Blocked": "disallowed-method",
        },
      });
    }
    return new Response(JSON.stringify({ error: "Not found" }), {
      status: 404,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Edge-Blocked": "disallowed-path",
      },
    });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { ...corsHeaders, Allow: routeMatch.allow } });
  }

  const clientIp = request.headers.get("CF-Connecting-IP") ?? request.headers.get("X-Forwarded-For") ?? "local";
  const isAnalyze = request.method === "POST" && url.pathname === "/v1/analyze";
  const limit = Number(isAnalyze ? env.ANALYZE_RATE_LIMIT_PER_MIN ?? 20 : env.READ_RATE_LIMIT_PER_MIN ?? 240);
  const bucketKey = `${isAnalyze ? "analyze" : "read"}:${clientIp}`;

  const rate = checkRateLimit(bucketKey, limit);
  if (!rate.allowed) {
    return new Response(
      JSON.stringify({ error: "Rate limit exceeded. Please retry shortly." }),
      {
        status: 429,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "Retry-After": String(rate.retryAfterSec),
        },
      },
    );
  }

  const cacheTtl = getEdgeCacheTtl(request.method, url.pathname);
  const cache = cacheTtl > 0 ? getCache() : null;
  const cacheKey = cache ? new Request(url.toString(), { method: "GET" }) : null;

  if (cache && cacheKey) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      for (const [k, v] of Object.entries(corsHeaders)) headers.set(k, v);
      headers.set("X-Edge-Cache", "HIT");
      return new Response(cached.body, { status: cached.status, headers });
    }
  }

  const cfCountry =
    request.headers.get("CF-IPCountry") ??
    ((request as Request & { cf?: { country?: string } }).cf?.country) ??
    "XX";

  const originBase = env.ORIGIN_API_URL.replace(/\/+$/, "");
  const upstreamUrl = `${originBase}${url.pathname}${url.search}`;
  const upstreamHeaders = new Headers(request.headers);
  upstreamHeaders.delete("host");
  upstreamHeaders.set("X-Real-Client-IP", clientIp);
  upstreamHeaders.set("X-Client-Country", cfCountry.toUpperCase());
  if (env.ORIGIN_SECRET) {
    upstreamHeaders.set("X-Origin-Secret", env.ORIGIN_SECRET);
  }

  const upstreamRes = await fetchImpl(upstreamUrl, {
    method: request.method,
    headers: upstreamHeaders,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
  });

  const responseHeaders = new Headers(upstreamRes.headers);
  for (const [k, v] of Object.entries(corsHeaders)) responseHeaders.set(k, v);
  if (cacheTtl > 0 && upstreamRes.ok) {
    responseHeaders.set("Cache-Control", `public, max-age=${cacheTtl}`);
    responseHeaders.set("X-Edge-Cache", "MISS");
  }

  const finalResponse = new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: responseHeaders,
  });

  if (cache && cacheKey && upstreamRes.ok && ctx) {
    ctx.waitUntil(cache.put(cacheKey, finalResponse.clone()));
  }

  return finalResponse;
};

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handleEdgeRequest(request, env, ctx);
  },
};
