import { describe, expect, it } from "vitest";
import { createRedisRateLimiter, type RedisRateLimitClient } from "../rate-limiter";

/** Lightweight in-memory Redis mock emulating the Lua script and telemetry commands. */
const createFakeRedis = (getNow: () => number): RedisRateLimitClient => {
  const strings = new Map<string, { value: string; expiresAt: number | null }>();
  const sets = new Map<string, Set<string>>();
  const zsets = new Map<string, Map<string, number>>();
  const hashes = new Map<string, Map<string, string>>();
  const lists = new Map<string, string[]>();

  const prune = (key: string) => {
    const entry = strings.get(key);
    if (entry && entry.expiresAt !== null && entry.expiresAt <= getNow()) {
      strings.delete(key);
    }
  };

  const getStr = (key: string): string | null => {
    prune(key);
    return strings.get(key)?.value ?? null;
  };

  const getTtl = (key: string): number => {
    prune(key);
    const entry = strings.get(key);
    if (!entry) return -2;
    if (entry.expiresAt === null) return -1;
    return Math.max(0, Math.ceil((entry.expiresAt - getNow()) / 1000));
  };

  const incrKey = (key: string): number => {
    const current = Number(getStr(key) ?? "0") + 1;
    const prev = strings.get(key);
    strings.set(key, { value: String(current), expiresAt: prev?.expiresAt ?? null });
    return current;
  };

  const setExpiry = (key: string, sec: number) => {
    const entry = strings.get(key);
    if (entry) entry.expiresAt = getNow() + sec * 1000;
  };

  return {
    async eval(_script, _numkeys, ...args) {
      const [banKey, minKey, hrKey, strikesKey, bansSetKey, minLimit, hrLimit, minTtl, hrTtl, autoBanStrikes, autoBanWindowSec, autoBanSec, ip, nowMs] =
        args as [string, string, string, string, string, number, number, number, number, number, number, number, string, number];

      if (getStr(banKey) !== null) {
        return [2, minLimit, hrLimit, Math.max(1, getTtl(banKey)), Number(getStr(strikesKey) ?? "0"), "banned"];
      }

      const minCount = incrKey(minKey);
      if (minCount === 1) setExpiry(minKey, minTtl);

      let hrCount = 0;
      if (hrLimit > 0) {
        hrCount = incrKey(hrKey);
        if (hrCount === 1) setExpiry(hrKey, hrTtl);
      }

      const minExceeded = minCount > minLimit;
      const hrExceeded = hrLimit > 0 && hrCount > hrLimit;
      if (minExceeded || hrExceeded) {
        const reason = minExceeded ? "minute_limit" : "hour_limit";
        const ttl = Math.max(1, getTtl(minExceeded ? minKey : hrKey));
        const strikes = incrKey(strikesKey);
        if (strikes === 1) setExpiry(strikesKey, autoBanWindowSec);
        if (strikes >= autoBanStrikes) {
          strings.set(banKey, {
            value: JSON.stringify({ reason: `auto-ban (${reason})`, strikes, bannedAt: nowMs }),
            expiresAt: getNow() + autoBanSec * 1000,
          });
          if (!sets.has(bansSetKey)) sets.set(bansSetKey, new Set());
          sets.get(bansSetKey)!.add(ip);
          return [2, minCount, hrCount, autoBanSec, strikes, "auto-ban"];
        }
        return [1, minCount, hrCount, ttl, strikes, reason];
      }

      return [0, minCount, hrCount, Math.max(1, getTtl(minKey)), 0, "ok"];
    },
    async get(key) {
      return getStr(key);
    },
    async set(key, value, _mode, sec) {
      strings.set(key, { value, expiresAt: getNow() + sec * 1000 });
      return "OK";
    },
    async del(...keys) {
      let deleted = 0;
      for (const k of keys) {
        if (strings.delete(k)) deleted += 1;
      }
      return deleted;
    },
    async ttl(key) {
      return getTtl(key);
    },
    async sadd(key, ...members) {
      if (!sets.has(key)) sets.set(key, new Set());
      const s = sets.get(key)!;
      let added = 0;
      for (const m of members) {
        if (!s.has(m)) {
          s.add(m);
          added += 1;
        }
      }
      return added;
    },
    async srem(key, ...members) {
      const s = sets.get(key);
      if (!s) return 0;
      let removed = 0;
      for (const m of members) {
        if (s.delete(m)) removed += 1;
      }
      return removed;
    },
    async smembers(key) {
      return [...(sets.get(key) ?? [])];
    },
    async zadd(key, score, member) {
      if (!zsets.has(key)) zsets.set(key, new Map());
      zsets.get(key)!.set(member, score);
      return 1;
    },
    async zremrangebyscore(key, min, max) {
      const z = zsets.get(key);
      if (!z) return 0;
      let removed = 0;
      for (const [m, score] of z.entries()) {
        if (score >= Number(min) && score <= Number(max)) {
          z.delete(m);
          removed += 1;
        }
      }
      return removed;
    },
    async zcount(key, min, max) {
      const z = zsets.get(key);
      if (!z) return 0;
      let count = 0;
      for (const score of z.values()) {
        if (score >= Number(min) && score <= Number(max)) count += 1;
      }
      return count;
    },
    async zrevrange(key, start, stop) {
      const z = zsets.get(key);
      if (!z) return [];
      return [...z.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(start, stop + 1)
        .map(([m]) => m);
    },
    async hgetall(key) {
      const h = hashes.get(key);
      if (!h) return {};
      return Object.fromEntries(h.entries());
    },
    async hincrby(key, field, inc) {
      if (!hashes.has(key)) hashes.set(key, new Map());
      const h = hashes.get(key)!;
      const next = Number(h.get(field) ?? "0") + inc;
      h.set(field, String(next));
      return next;
    },
    async hset(key, data) {
      if (!hashes.has(key)) hashes.set(key, new Map());
      const h = hashes.get(key)!;
      for (const [k, v] of Object.entries(data)) {
        h.set(k, String(v));
      }
      return Object.keys(data).length;
    },
    async expire(key, sec) {
      setExpiry(key, sec);
      return 1;
    },
    async incr(key) {
      return incrKey(key);
    },
    async lpush(key, value) {
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key)!.unshift(value);
      return lists.get(key)!.length;
    },
    async ltrim(key, start, stop) {
      const l = lists.get(key);
      if (l) lists.set(key, l.slice(start, stop + 1));
      return "OK";
    },
    async lrange(key, start, stop) {
      return (lists.get(key) ?? []).slice(start, stop + 1);
    },
  };
};

describe("Redis rate limiter", () => {
  it("enforces per-minute limits and progressive auto-ban", async () => {
    let now = 1_700_000_000_000;
    const redis = createFakeRedis(() => now);
    const limiter = createRedisRateLimiter(
      redis,
      {
        enabled: true,
        analyzePerMin: 2,
        analyzePerHour: 10,
        lookupPerMin: 5,
        lookupPerHour: 20,
        readPerMin: 10,
        autoBanStrikes: 2,
        autoBanWindowSeconds: 600,
        autoBanSeconds: 900,
        allowlistIps: ["192.168.2.50"],
      },
      () => now,
    );

    const input = { ip: "1.2.3.4", country: "DE", tier: "analyze" as const, method: "POST", path: "/v1/analyze" };
    expect((await limiter.check(input)).allowed).toBe(true);
    expect((await limiter.check(input)).allowed).toBe(true);

    const strike1 = await limiter.check(input);
    expect(strike1.allowed).toBe(false);
    expect(strike1.decision).toBe("throttled");
    expect(strike1.reason).toBe("minute_limit");

    const strike2 = await limiter.check(input);
    expect(strike2.allowed).toBe(false);
    expect(strike2.decision).toBe("banned");
    expect(strike2.reason).toBe("auto-ban");
    expect(strike2.retryAfterSec).toBe(900);

    // Allowlisted IP bypasses enforcement while still appearing in telemetry
    const lan = await limiter.check({ ip: "192.168.2.50", country: "PL", tier: "analyze", method: "POST", path: "/v1/analyze" });
    expect(lan.allowed).toBe(true);
    expect(lan.decision).toBe("allowlisted");

    // Snapshot reflects active IPs, ban entry, and recent blocked events
    const snap = await limiter.getLiveSnapshot();
    expect(snap.activeIps5m).toBe(2);
    expect(snap.bannedCount).toBe(1);
    expect(snap.bannedIps[0]?.ip).toBe("1.2.3.4");
    expect(snap.recentBlocked.length).toBe(2);

    // Unban lifts block immediately
    await limiter.unbanIp("1.2.3.4");
    now += 61_000;
    const afterUnban = await limiter.check(input);
    expect(afterUnban.allowed).toBe(true);
    expect((await limiter.getLiveSnapshot()).bannedCount).toBe(0);
  });

  it("supports manual banIp and unbanIp", async () => {
    const now = 1_700_000_000_000;
    const redis = createFakeRedis(() => now);
    const limiter = createRedisRateLimiter(
      redis,
      {
        enabled: true,
        analyzePerMin: 10,
        analyzePerHour: 100,
        lookupPerMin: 30,
        lookupPerHour: 300,
        readPerMin: 120,
        autoBanStrikes: 10,
        autoBanWindowSeconds: 600,
        autoBanSeconds: 900,
        allowlistIps: [],
      },
      () => now,
    );

    await limiter.banIp("9.8.7.6", 3600, "scraper");
    const blocked = await limiter.check({ ip: "9.8.7.6", country: "US", tier: "lookup", method: "GET", path: "/v1/albums/lookup" });
    expect(blocked.allowed).toBe(false);
    expect(blocked.decision).toBe("banned");
    expect(blocked.retryAfterSec).toBe(3600);

    await limiter.unbanIp("9.8.7.6");
    const allowed = await limiter.check({ ip: "9.8.7.6", country: "US", tier: "lookup", method: "GET", path: "/v1/albums/lookup" });
    expect(allowed.allowed).toBe(true);
  });
});
