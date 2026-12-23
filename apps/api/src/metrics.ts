import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";

export interface ApiMetrics {
  register: Registry;
  httpRequestsTotal: Counter<"tier" | "route" | "status_code" | "country">;
  httpRequestDurationSeconds: Histogram<"tier" | "route">;
  rateLimitDecisionsTotal: Counter<"tier" | "decision">;
  rateLimitActiveIps: Gauge<"window">;
  rateLimitBlockedIps: Gauge;
  mbLookupDurationSeconds: Histogram<"method" | "status">;
  analyzeCacheTotal: Counter<"result">;
  bullmqJobs: Gauge<"state">;
}

export const createApiMetrics = (): ApiMetrics => {
  const register = new Registry();
  collectDefaultMetrics({ register, prefix: "musica2cd_nodejs_" });

  const httpRequestsTotal = new Counter({
    name: "musica2cd_http_requests_total",
    help: "Total HTTP requests served by musica2cd-api",
    labelNames: ["tier", "route", "status_code", "country"],
    registers: [register],
  });

  const httpRequestDurationSeconds = new Histogram({
    name: "musica2cd_http_request_duration_seconds",
    help: "HTTP request duration in seconds",
    labelNames: ["tier", "route"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [register],
  });

  const rateLimitDecisionsTotal = new Counter({
    name: "musica2cd_ratelimit_decisions_total",
    help: "Rate limiter decisions per tier",
    labelNames: ["tier", "decision"],
    registers: [register],
  });

  const rateLimitActiveIps = new Gauge({
    name: "musica2cd_ratelimit_active_ips",
    help: "Unique active client IPs seen in window",
    labelNames: ["window"],
    registers: [register],
  });

  const rateLimitBlockedIps = new Gauge({
    name: "musica2cd_ratelimit_blocked_ips",
    help: "Number of currently banned client IPs",
    registers: [register],
  });

  const mbLookupDurationSeconds = new Histogram({
    name: "musica2cd_mb_lookup_duration_seconds",
    help: "MusicBrainz album lookup latency in seconds",
    labelNames: ["method", "status"],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
    registers: [register],
  });

  const analyzeCacheTotal = new Counter({
    name: "musica2cd_analyze_cache_total",
    help: "Playlist analysis cache hits and misses",
    labelNames: ["result"],
    registers: [register],
  });

  const bullmqJobs = new Gauge({
    name: "musica2cd_bullmq_jobs",
    help: "Current BullMQ analysis queue job counts by state",
    labelNames: ["state"],
    registers: [register],
  });

  return {
    register,
    httpRequestsTotal,
    httpRequestDurationSeconds,
    rateLimitDecisionsTotal,
    rateLimitActiveIps,
    rateLimitBlockedIps,
    mbLookupDurationSeconds,
    analyzeCacheTotal,
    bullmqJobs,
  };
};
