export type RateLimitTier = "analyze" | "lookup" | "read";

export type RateLimitDecisionKind = "allowed" | "throttled" | "banned" | "allowlisted";

export interface RateLimitConfig {
  enabled: boolean;
  analyzePerMin: number;
  analyzePerHour: number;
  lookupPerMin: number;
  lookupPerHour: number;
  readPerMin: number;
  autoBanStrikes: number;
  autoBanWindowSeconds: number;
  autoBanSeconds: number;
  allowlistIps: string[];
}

export interface RateLimitCheckInput {
  ip: string;
  country: string;
  tier: RateLimitTier;
  method: string;
  path: string;
}

export interface RateLimitDecision {
  allowed: boolean;
  decision: RateLimitDecisionKind;
  tier: RateLimitTier;
  limit: number;
  remaining: number;
  resetAtSec: number;
  retryAfterSec: number;
  reason?: string;
}

export interface IpTrafficSummary {
  ip: string;
  country: string;
  lastSeen: number;
  lastPath: string;
  total: number;
  analyze: number;
  lookup: number;
  read: number;
  blocked: number;
}

export interface BannedIpEntry {
  ip: string;
  reason: string;
  strikes: number;
  bannedAt: number;
  ttlSeconds: number;
}

export interface BlockedEventEntry {
  ts: number;
  ip: string;
  country: string;
  method: string;
  path: string;
  tier: string;
  statusCode: number;
  reason: string;
}

export interface LiveStatusSnapshot {
  enabled: boolean;
  requestsPerMinute: number;
  activeIps5m: number;
  activeIps1h: number;
  bannedCount: number;
  bannedIps: BannedIpEntry[];
  topIps: IpTrafficSummary[];
  recentBlocked: BlockedEventEntry[];
  limits: {
    analyzePerMin: number;
    analyzePerHour: number;
    lookupPerMin: number;
    lookupPerHour: number;
    readPerMin: number;
    autoBanStrikes: number;
    autoBanWindowSeconds: number;
    autoBanSeconds: number;
    allowlistCount: number;
  };
}

export interface RateLimiterService {
  check(input: RateLimitCheckInput): Promise<RateLimitDecision>;
  recordBlockedEvent(event: Omit<BlockedEventEntry, "ts">): Promise<void>;
  getLiveSnapshot(): Promise<LiveStatusSnapshot>;
  banIp(ip: string, durationSeconds: number, reason?: string): Promise<void>;
  unbanIp(ip: string): Promise<void>;
}

/** Minimal subset of ioredis used by the rate limiter (keeps unit tests lightweight). */
export interface RedisRateLimitClient {
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: "EX", time: number): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  ttl(key: string): Promise<number>;
  sadd(key: string, ...members: string[]): Promise<number>;
  srem(key: string, ...members: string[]): Promise<number>;
  smembers(key: string): Promise<string[]>;
  zadd(key: string, score: number, member: string): Promise<number | string>;
  zremrangebyscore(key: string, min: number | string, max: number | string): Promise<number>;
  zcount(key: string, min: number | string, max: number | string): Promise<number>;
  zrevrange(key: string, start: number, stop: number): Promise<string[]>;
  hgetall(key: string): Promise<Record<string, string>>;
  hincrby(key: string, field: string, increment: number): Promise<number>;
  hset(key: string, data: Record<string, string | number>): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  incr(key: string): Promise<number>;
  lpush(key: string, value: string): Promise<number>;
  ltrim(key: string, start: number, stop: number): Promise<unknown>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
}

/**
 * Atomic fixed-window limiter with progressive auto-ban.
 * KEYS: [1] banKey, [2] minKey, [3] hrKey, [4] strikesKey, [5] bansSetKey
 * ARGV: [1] minLimit, [2] hrLimit, [3] minTtl, [4] hrTtl, [5] autoBanStrikes,
 *       [6] autoBanWindowSec, [7] autoBanSec, [8] ip, [9] nowMs
 * Returns: [statusCode(0=allowed,1=throttled,2=banned), minCount, hrCount, ttlSec, strikes, reason]
 */
const RATE_LIMIT_LUA = `
local banKey = KEYS[1]
local minKey = KEYS[2]
local hrKey = KEYS[3]
local strikesKey = KEYS[4]
local bansSetKey = KEYS[5]

local minLimit = tonumber(ARGV[1])
local hrLimit = tonumber(ARGV[2])
local minTtl = tonumber(ARGV[3])
local hrTtl = tonumber(ARGV[4])
local autoBanStrikes = tonumber(ARGV[5])
local autoBanWindowSec = tonumber(ARGV[6])
local autoBanSec = tonumber(ARGV[7])
local ip = ARGV[8]
local nowMs = tonumber(ARGV[9])

if redis.call("EXISTS", banKey) == 1 then
  local ttl = redis.call("TTL", banKey)
  if ttl < 1 then ttl = 1 end
  local strikes = tonumber(redis.call("GET", strikesKey) or "0")
  return {2, minLimit, hrLimit, ttl, strikes, "banned"}
end

local minCount = redis.call("INCR", minKey)
if minCount == 1 then
  redis.call("EXPIRE", minKey, minTtl)
end

local hrCount = 0
if hrLimit > 0 then
  hrCount = redis.call("INCR", hrKey)
  if hrCount == 1 then
    redis.call("EXPIRE", hrKey, hrTtl)
  end
end

local minExceeded = minCount > minLimit
local hrExceeded = hrLimit > 0 and hrCount > hrLimit

if minExceeded or hrExceeded then
  local reason = minExceeded and "minute_limit" or "hour_limit"
  local ttl = redis.call("TTL", minExceeded and minKey or hrKey)
  if ttl < 1 then ttl = 60 end

  local strikes = redis.call("INCR", strikesKey)
  if strikes == 1 then
    redis.call("EXPIRE", strikesKey, autoBanWindowSec)
  end

  if strikes >= autoBanStrikes then
    local payload = cjson.encode({ reason = "auto-ban (" .. reason .. ")", strikes = strikes, bannedAt = nowMs })
    redis.call("SET", banKey, payload, "EX", autoBanSec)
    redis.call("SADD", bansSetKey, ip)
    return {2, minCount, hrCount, autoBanSec, strikes, "auto-ban"}
  end

  return {1, minCount, hrCount, ttl, strikes, reason}
end

local minRemainingTtl = redis.call("TTL", minKey)
if minRemainingTtl < 1 then minRemainingTtl = 60 end
return {0, minCount, hrCount, minRemainingTtl, 0, "ok"}
`;

const ACTIVE_IPS_KEY = "rl:active_ips";
const BANS_SET_KEY = "rl:bans";
const RECENT_BLOCKS_KEY = "rl:recent_blocks";
const MAX_RECENT_BLOCKS = 50;
const IP_TTL_SECONDS = 3600;
const RECENT_BLOCKS_TTL_SECONDS = 86_400;

export const createRedisRateLimiter = (
  redis: RedisRateLimitClient,
  config: RateLimitConfig,
  nowFn: () => number = Date.now,
): RateLimiterService => {
  const allowlist = new Set(config.allowlistIps.map(s => s.trim()).filter(Boolean));

  const limitsForTier = (tier: RateLimitTier): { minLimit: number; hrLimit: number } => {
    if (tier === "analyze") return { minLimit: config.analyzePerMin, hrLimit: config.analyzePerHour };
    if (tier === "lookup") return { minLimit: config.lookupPerMin, hrLimit: config.lookupPerHour };
    return { minLimit: config.readPerMin, hrLimit: 0 };
  };

  const recordTelemetry = async (input: RateLimitCheckInput, blocked: boolean, nowMs: number): Promise<void> => {
    const minBucket = Math.floor(nowMs / 60_000);
    const ipKey = `rl:ip:${input.ip}`;
    const rpmKey = `rl:rpm:${minBucket}`;

    await Promise.all([
      redis.zadd(ACTIVE_IPS_KEY, nowMs, input.ip),
      redis.zremrangebyscore(ACTIVE_IPS_KEY, 0, nowMs - IP_TTL_SECONDS * 1000),
      redis.hset(ipKey, {
        country: input.country || "XX",
        lastSeen: nowMs,
        lastPath: input.path.slice(0, 120),
      }),
      redis.hincrby(ipKey, "total", 1),
      redis.hincrby(ipKey, input.tier, 1),
      blocked ? redis.hincrby(ipKey, "blocked", 1) : Promise.resolve(0),
      redis.expire(ipKey, IP_TTL_SECONDS),
      redis.incr(rpmKey).then(c => (c === 1 ? redis.expire(rpmKey, 180) : 0)),
    ]);
  };

  const recordBlockedEvent = async (event: Omit<BlockedEventEntry, "ts">): Promise<void> => {
    try {
      const payload: BlockedEventEntry = {
        ts: nowFn(),
        ...event,
        path: event.path.slice(0, 160),
      };
      await redis.lpush(RECENT_BLOCKS_KEY, JSON.stringify(payload));
      await redis.ltrim(RECENT_BLOCKS_KEY, 0, MAX_RECENT_BLOCKS - 1);
      await redis.expire(RECENT_BLOCKS_KEY, RECENT_BLOCKS_TTL_SECONDS);
    } catch {
      // Telemetry failures must never break request handling.
    }
  };

  const check = async (input: RateLimitCheckInput): Promise<RateLimitDecision> => {
    const nowMs = nowFn();
    const minBucket = Math.floor(nowMs / 60_000);
    const hrBucket = Math.floor(nowMs / 3_600_000);
    const { minLimit, hrLimit } = limitsForTier(input.tier);
    const resetAtSec = (minBucket + 1) * 60;

    if (!config.enabled || allowlist.has(input.ip)) {
      recordTelemetry(input, false, nowMs).catch(() => {});
      return {
        allowed: true,
        decision: allowlist.has(input.ip) ? "allowlisted" : "allowed",
        tier: input.tier,
        limit: minLimit,
        remaining: minLimit,
        resetAtSec,
        retryAfterSec: 0,
      };
    }

    try {
      const raw = (await redis.eval(
        RATE_LIMIT_LUA,
        5,
        `rl:ban:${input.ip}`,
        `rl:min:${input.tier}:${input.ip}:${minBucket}`,
        `rl:hr:${input.tier}:${input.ip}:${hrBucket}`,
        `rl:strikes:${input.ip}`,
        BANS_SET_KEY,
        minLimit,
        hrLimit,
        120,
        7200,
        config.autoBanStrikes,
        config.autoBanWindowSeconds,
        config.autoBanSeconds,
        input.ip,
        nowMs,
      )) as [number, number, number, number, number, string];

      const [statusCode, minCount, , ttlSec, , reason] = raw;
      const allowed = statusCode === 0;
      const decision: RateLimitDecisionKind =
        statusCode === 0 ? "allowed" : statusCode === 1 ? "throttled" : "banned";

      recordTelemetry(input, !allowed, nowMs).catch(() => {});

      if (!allowed) {
        recordBlockedEvent({
          ip: input.ip,
          country: input.country,
          method: input.method,
          path: input.path,
          tier: input.tier,
          statusCode: 429,
          reason,
        }).catch(() => {});
      }

      return {
        allowed,
        decision,
        tier: input.tier,
        limit: minLimit,
        remaining: Math.max(0, minLimit - minCount),
        resetAtSec: Math.ceil(nowMs / 1000) + Math.max(1, ttlSec),
        retryAfterSec: allowed ? 0 : Math.max(1, ttlSec),
        reason: allowed ? undefined : reason,
      };
    } catch {
      // Fail-open on transient Redis issues so API stays available.
      return {
        allowed: true,
        decision: "allowed",
        tier: input.tier,
        limit: minLimit,
        remaining: minLimit,
        resetAtSec,
        retryAfterSec: 0,
      };
    }
  };

  const banIp = async (ip: string, durationSeconds: number, reason = "manual"): Promise<void> => {
    const cleanIp = ip.trim();
    if (!cleanIp) return;
    const ttl = Math.max(60, Math.min(durationSeconds, 30 * 86_400));
    const payload = JSON.stringify({
      reason,
      strikes: 0,
      bannedAt: nowFn(),
    });
    await redis.set(`rl:ban:${cleanIp}`, payload, "EX", ttl);
    await redis.sadd(BANS_SET_KEY, cleanIp);
  };

  const unbanIp = async (ip: string): Promise<void> => {
    const cleanIp = ip.trim();
    if (!cleanIp) return;
    await redis.del(`rl:ban:${cleanIp}`, `rl:strikes:${cleanIp}`);
    await redis.srem(BANS_SET_KEY, cleanIp);
  };

  const getLiveSnapshot = async (): Promise<LiveStatusSnapshot> => {
    const nowMs = nowFn();
    const minBucket = Math.floor(nowMs / 60_000);

    await redis.zremrangebyscore(ACTIVE_IPS_KEY, 0, nowMs - IP_TTL_SECONDS * 1000);

    const [activeIps5m, activeIps1h, activeIpMembers, banMembers, recentRaw, rpmRaw] = await Promise.all([
      redis.zcount(ACTIVE_IPS_KEY, nowMs - 5 * 60_000, nowMs + 1000),
      redis.zcount(ACTIVE_IPS_KEY, nowMs - IP_TTL_SECONDS * 1000, nowMs + 1000),
      redis.zrevrange(ACTIVE_IPS_KEY, 0, 99),
      redis.smembers(BANS_SET_KEY),
      redis.lrange(RECENT_BLOCKS_KEY, 0, MAX_RECENT_BLOCKS - 1),
      redis.get(`rl:rpm:${minBucket}`),
    ]);

    const bannedIps: BannedIpEntry[] = [];
    const staleBans: string[] = [];
    await Promise.all(
      banMembers.map(async ip => {
        const [rawVal, ttl] = await Promise.all([redis.get(`rl:ban:${ip}`), redis.ttl(`rl:ban:${ip}`)]);
        if (!rawVal || ttl <= 0) {
          staleBans.push(ip);
          return;
        }
        try {
          const parsed = JSON.parse(rawVal) as { reason?: string; strikes?: number; bannedAt?: number };
          bannedIps.push({
            ip,
            reason: parsed.reason ?? "banned",
            strikes: parsed.strikes ?? 0,
            bannedAt: parsed.bannedAt ?? nowMs,
            ttlSeconds: ttl,
          });
        } catch {
          bannedIps.push({ ip, reason: "banned", strikes: 0, bannedAt: nowMs, ttlSeconds: ttl });
        }
      }),
    );
    if (staleBans.length > 0) {
      await redis.srem(BANS_SET_KEY, ...staleBans);
    }
    bannedIps.sort((a, b) => b.ttlSeconds - a.ttlSeconds);

    const ipSummaries: IpTrafficSummary[] = [];
    await Promise.all(
      activeIpMembers.map(async ip => {
        const data = await redis.hgetall(`rl:ip:${ip}`);
        if (!data || Object.keys(data).length === 0) return;
        ipSummaries.push({
          ip,
          country: data.country ?? "XX",
          lastSeen: Number(data.lastSeen ?? 0),
          lastPath: data.lastPath ?? "",
          total: Number(data.total ?? 0),
          analyze: Number(data.analyze ?? 0),
          lookup: Number(data.lookup ?? 0),
          read: Number(data.read ?? 0),
          blocked: Number(data.blocked ?? 0),
        });
      }),
    );
    ipSummaries.sort((a, b) => b.total - a.total || b.lastSeen - a.lastSeen);

    const recentBlocked: BlockedEventEntry[] = [];
    for (const rawEntry of recentRaw) {
      try {
        recentBlocked.push(JSON.parse(rawEntry) as BlockedEventEntry);
      } catch {
        // Skip malformed entries.
      }
    }

    return {
      enabled: config.enabled,
      requestsPerMinute: Number(rpmRaw ?? 0),
      activeIps5m,
      activeIps1h,
      bannedCount: bannedIps.length,
      bannedIps,
      topIps: ipSummaries.slice(0, 50),
      recentBlocked,
      limits: {
        analyzePerMin: config.analyzePerMin,
        analyzePerHour: config.analyzePerHour,
        lookupPerMin: config.lookupPerMin,
        lookupPerHour: config.lookupPerHour,
        readPerMin: config.readPerMin,
        autoBanStrikes: config.autoBanStrikes,
        autoBanWindowSeconds: config.autoBanWindowSeconds,
        autoBanSeconds: config.autoBanSeconds,
        allowlistCount: allowlist.size,
      },
    };
  };

  return {
    check,
    recordBlockedEvent,
    getLiveSnapshot,
    banIp,
    unbanIp,
  };
};
