import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import type { ApiMetrics } from "./metrics.js";
import type { RateLimiterService } from "./rate-limiter.js";

export interface QueueCounts {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
}

export interface AdminHealthSnapshot {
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
}

export interface AdminServerDependencies {
  rateLimiter: RateLimiterService;
  metrics: ApiMetrics;
  getQueueCounts(): Promise<QueueCounts>;
  checkHealth(): Promise<AdminHealthSnapshot>;
}

const BanBodySchema = z.object({
  ip: z.string().trim().min(3).max(64),
  durationSeconds: z.coerce.number().int().min(60).max(30 * 86_400).default(900),
  reason: z.string().trim().max(120).default("manual"),
});

const UnbanBodySchema = z.object({
  ip: z.string().trim().min(3).max(64),
});

const ADMIN_DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>musica2cd — Rate Limit &amp; Traffic Admin</title>
  <style>
    :root {
      --bg: #0b0d12;
      --surface: #131722;
      --surface-muted: #1b2130;
      --border: #273043;
      --text: #eef1f7;
      --muted: #98a2b8;
      --accent: #38bdf8;
      --success: #34d399;
      --warn: #fbbf24;
      --danger: #f87171;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.45;
      padding: 20px;
    }
    .wrap { max-width: 1280px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    header {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px 18px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .dot { width: 10px; height: 10px; border-radius: 999px; background: var(--success); box-shadow: 0 0 10px var(--success); }
    .dot.degraded { background: var(--danger); box-shadow: 0 0 10px var(--danger); }
    h1 { font-size: 18px; font-weight: 700; }
    .accent { color: var(--accent); }
    .meta { color: var(--muted); font-size: 12px; }
    .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    button, select, input {
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 6px 10px; font-size: 12px; font-family: inherit;
    }
    button { cursor: pointer; font-weight: 600; transition: border-color .15s, background .15s; }
    button:hover { border-color: var(--accent); }
    button.danger { color: var(--danger); border-color: rgba(248,113,113,.35); }
    button.danger:hover { background: rgba(248,113,113,.12); border-color: var(--danger); }
    button.success { color: var(--success); border-color: rgba(52,211,153,.35); }
    button.success:hover { background: rgba(52,211,153,.12); border-color: var(--success); }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px;
    }
    .kpi-label { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
    .kpi-value { font-size: 24px; font-weight: 700; margin-top: 4px; }
    .kpi-sub { color: var(--muted); font-size: 11px; margin-top: 2px; }
    .strip {
      display: flex; flex-wrap: wrap; gap: 14px; align-items: center; font-size: 12px; color: var(--muted);
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 10px 14px;
    }
    .strip strong { color: var(--text); }
    .section-head {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
      margin-bottom: 10px;
    }
    h2 { font-size: 14px; font-weight: 600; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid var(--border); white-space: nowrap; }
    th { color: var(--muted); font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; }
    tr:last-child td { border-bottom: none; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .badge {
      display: inline-block; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 600;
      border: 1px solid var(--border); background: var(--surface-muted); color: var(--text);
    }
    .badge.ok { color: var(--success); border-color: rgba(52,211,153,.35); background: rgba(52,211,153,.1); }
    .badge.warn { color: var(--warn); border-color: rgba(251,191,36,.35); background: rgba(251,191,36,.1); }
    .badge.danger { color: var(--danger); border-color: rgba(248,113,113,.35); background: rgba(248,113,113,.12); }
    .badge.accent { color: var(--accent); border-color: rgba(56,189,248,.35); background: rgba(56,189,248,.1); }
    .empty { color: var(--muted); padding: 14px 10px; text-align: center; }
    .ban-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .toast {
      position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%);
      background: var(--surface-muted); border: 1px solid var(--accent); color: var(--text);
      padding: 8px 16px; border-radius: 999px; font-size: 12px; font-weight: 600; display: none;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <span id="health-dot" class="dot"></span>
        <div>
          <h1>musica<span class="accent">2cd</span> · Rate Limit &amp; Traffic Admin</h1>
          <div class="meta" id="header-meta">LAN-only live console (:4101) · Loading…</div>
        </div>
      </div>
      <div class="controls">
        <a href="/metrics" target="_blank">/metrics</a>
        <a href="/admin/status" target="_blank">/admin/status</a>
        <button id="toggle-auto" type="button">Pause</button>
        <button id="btn-refresh" type="button">Refresh</button>
      </div>
    </header>

    <section class="kpis">
      <div class="card">
        <div class="kpi-label">Req / min</div>
        <div class="kpi-value" id="kpi-rpm">-</div>
        <div class="kpi-sub">Current minute bucket</div>
      </div>
      <div class="card">
        <div class="kpi-label">Active IPs</div>
        <div class="kpi-value" id="kpi-ips">-</div>
        <div class="kpi-sub" id="kpi-ips-sub">5m / 1h window</div>
      </div>
      <div class="card">
        <div class="kpi-label">Banned IPs</div>
        <div class="kpi-value" id="kpi-banned">-</div>
        <div class="kpi-sub">Active in Redis banlist</div>
      </div>
      <div class="card">
        <div class="kpi-label">BullMQ Queue</div>
        <div class="kpi-value" id="kpi-queue">-</div>
        <div class="kpi-sub" id="kpi-queue-sub">wait / act / fail</div>
      </div>
      <div class="card">
        <div class="kpi-label">MusicBrainz DB</div>
        <div class="kpi-value" id="kpi-mb">-</div>
        <div class="kpi-sub" id="kpi-mb-sub">replication seq</div>
      </div>
    </section>

    <div class="strip" id="limits-strip">Loading configured limits…</div>

    <section class="card">
      <div class="section-head">
        <h2>Currently Banned IPs (<span id="banned-count">0</span>)</h2>
        <form class="ban-form" id="manual-ban-form">
          <input type="text" id="ban-ip" placeholder="IP to ban (e.g. 1.2.3.4)" required />
          <select id="ban-duration">
            <option value="900">15 min</option>
            <option value="3600">1 hour</option>
            <option value="86400">24 hours</option>
            <option value="604800">7 days</option>
          </select>
          <input type="text" id="ban-reason" placeholder="Reason" value="manual" />
          <button type="submit" class="danger">Ban IP</button>
        </form>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>IP</th><th>Reason</th><th>Strikes</th><th>Expires In</th><th>Action</th>
            </tr>
          </thead>
          <tbody id="banned-tbody"><tr><td colspan="5" class="empty">No banned IPs.</td></tr></tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="section-head">
        <h2>Top Active IPs (last 1 hour)</h2>
        <span class="meta">Ordered by total requests</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>IP</th><th>Country</th><th>Total</th><th>Analyze</th><th>Lookup</th><th>Read</th><th>429</th><th>Last Path</th><th>Last Seen</th><th>Action</th>
            </tr>
          </thead>
          <tbody id="top-ips-tbody"><tr><td colspan="10" class="empty">No traffic recorded yet.</td></tr></tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <div class="section-head">
        <h2>Recent Blocked Events (429 / 403)</h2>
        <span class="meta">Last 50 events</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th><th>IP</th><th>Country</th><th>Code</th><th>Tier</th><th>Request</th><th>Reason</th>
            </tr>
          </thead>
          <tbody id="blocked-tbody"><tr><td colspan="7" class="empty">No blocked events.</td></tr></tbody>
        </table>
      </div>
    </section>
  </div>
  <div id="toast" class="toast"></div>

  <script>
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    const fmtDuration = (sec) => {
      sec = Math.max(0, Math.round(sec));
      if (sec >= 3600) return Math.floor(sec / 3600) + "h " + Math.floor((sec % 3600) / 60) + "m";
      if (sec >= 60) return Math.floor(sec / 60) + "m " + (sec % 60) + "s";
      return sec + "s";
    };
    const fmtTime = (ms) => ms ? new Date(ms).toLocaleTimeString() : "-";
    const showToast = (msg) => {
      const el = document.getElementById("toast");
      el.textContent = msg;
      el.style.display = "block";
      setTimeout(() => { el.style.display = "none"; }, 2200);
    };

    let autoRefresh = true;
    const toggleBtn = document.getElementById("toggle-auto");
    toggleBtn.addEventListener("click", () => {
      autoRefresh = !autoRefresh;
      toggleBtn.textContent = autoRefresh ? "Pause" : "Resume";
    });
    document.getElementById("btn-refresh").addEventListener("click", loadStatus);

    async function banIp(ip, durationSeconds, reason) {
      const res = await fetch("/admin/ban", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip, durationSeconds, reason: reason || "manual" }),
      });
      if (!res.ok) { showToast("Ban failed"); return; }
      showToast("Banned " + ip + " (" + fmtDuration(durationSeconds) + ")");
      loadStatus();
    }

    async function unbanIp(ip) {
      const res = await fetch("/admin/unban", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip }),
      });
      if (!res.ok) { showToast("Unban failed"); return; }
      showToast("Unblocked " + ip);
      loadStatus();
    }

    document.getElementById("manual-ban-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const ip = document.getElementById("ban-ip").value.trim();
      const duration = Number(document.getElementById("ban-duration").value);
      const reason = document.getElementById("ban-reason").value.trim();
      if (!ip) return;
      await banIp(ip, duration, reason);
      document.getElementById("ban-ip").value = "";
    });

    async function loadStatus() {
      try {
        const res = await fetch("/admin/status", { cache: "no-store" });
        const data = await res.json();
        const t = data.traffic;
        const h = data.health;
        const q = data.queue;

        const dot = document.getElementById("health-dot");
        dot.className = "dot" + (h.status === "ok" ? "" : " degraded");
        document.getElementById("header-meta").textContent =
          "Uptime " + fmtDuration(data.uptimeSeconds) +
          " · AppDB: " + (h.services.appDb ? "OK" : "DOWN") +
          " · Redis: " + (h.services.redis ? "OK" : "DOWN") +
          " · Updated " + new Date().toLocaleTimeString();

        document.getElementById("kpi-rpm").textContent = String(t.requestsPerMinute);
        document.getElementById("kpi-ips").textContent = t.activeIps5m + " / " + t.activeIps1h;
        document.getElementById("kpi-banned").textContent = String(t.bannedCount);
        document.getElementById("kpi-banned").style.color = t.bannedCount > 0 ? "var(--danger)" : "var(--success)";
        document.getElementById("kpi-queue").textContent = (q.waiting + q.active) + " active";
        document.getElementById("kpi-queue-sub").textContent =
          "wait " + q.waiting + " · active " + q.active + " · failed " + q.failed;
        document.getElementById("kpi-mb").textContent = h.services.musicBrainzDb ? "OK" : "DOWN";
        document.getElementById("kpi-mb").style.color = h.services.musicBrainzDb ? "var(--success)" : "var(--danger)";
        document.getElementById("kpi-mb-sub").textContent = h.musicBrainzReplication
          ? "seq #" + (h.musicBrainzReplication.currentReplicationSequence ?? "-") + " (" + String(h.musicBrainzReplication.lastReplicationDate ?? "").slice(0, 10) + ")"
          : "replication unavailable";

        const lim = t.limits;
        document.getElementById("limits-strip").innerHTML =
          "<span>Status: <strong>" + (t.enabled ? "ENABLED" : "DISABLED") + "</strong></span>" +
          "<span>Analyze: <strong>" + lim.analyzePerMin + "/min, " + lim.analyzePerHour + "/h</strong></span>" +
          "<span>Lookup: <strong>" + lim.lookupPerMin + "/min, " + lim.lookupPerHour + "/h</strong></span>" +
          "<span>Read: <strong>" + lim.readPerMin + "/min</strong></span>" +
          "<span>Auto-ban: <strong>" + lim.autoBanStrikes + " strikes / " + fmtDuration(lim.autoBanWindowSeconds) + " → " + fmtDuration(lim.autoBanSeconds) + "</strong></span>" +
          "<span>Allowlist: <strong>" + lim.allowlistCount + " IPs</strong></span>";

        document.getElementById("banned-count").textContent = String(t.bannedCount);
        const bannedBody = document.getElementById("banned-tbody");
        if (!t.bannedIps.length) {
          bannedBody.innerHTML = '<tr><td colspan="5" class="empty">No banned IPs.</td></tr>';
        } else {
          bannedBody.innerHTML = t.bannedIps.map(b =>
            '<tr>' +
              '<td class="mono">' + esc(b.ip) + '</td>' +
              '<td><span class="badge danger">' + esc(b.reason) + '</span></td>' +
              '<td>' + esc(b.strikes) + '</td>' +
              '<td class="mono">' + fmtDuration(b.ttlSeconds) + '</td>' +
              '<td><button class="success" onclick="unbanIp(' + JSON.stringify(b.ip) + ')">Unblock</button></td>' +
            '</tr>'
          ).join("");
        }

        const topBody = document.getElementById("top-ips-tbody");
        if (!t.topIps.length) {
          topBody.innerHTML = '<tr><td colspan="10" class="empty">No traffic recorded yet.</td></tr>';
        } else {
          topBody.innerHTML = t.topIps.map(r =>
            '<tr>' +
              '<td class="mono">' + esc(r.ip) + '</td>' +
              '<td><span class="badge accent">' + esc(r.country) + '</span></td>' +
              '<td><strong>' + r.total + '</strong></td>' +
              '<td>' + r.analyze + '</td>' +
              '<td>' + r.lookup + '</td>' +
              '<td>' + r.read + '</td>' +
              '<td>' + (r.blocked > 0 ? '<span class="badge danger">' + r.blocked + '</span>' : '0') + '</td>' +
              '<td class="mono">' + esc(r.lastPath) + '</td>' +
              '<td class="meta">' + fmtTime(r.lastSeen) + '</td>' +
              '<td>' +
                '<button class="danger" onclick="banIp(' + JSON.stringify(r.ip) + ', 900, \'manual-15m\')">Ban 15m</button> ' +
                '<button class="danger" onclick="banIp(' + JSON.stringify(r.ip) + ', 86400, \'manual-24h\')">Ban 24h</button>' +
              '</td>' +
            '</tr>'
          ).join("");
        }

        const blockedBody = document.getElementById("blocked-tbody");
        if (!t.recentBlocked.length) {
          blockedBody.innerHTML = '<tr><td colspan="7" class="empty">No blocked events.</td></tr>';
        } else {
          blockedBody.innerHTML = t.recentBlocked.map(e =>
            '<tr>' +
              '<td class="meta">' + fmtTime(e.ts) + '</td>' +
              '<td class="mono">' + esc(e.ip) + '</td>' +
              '<td><span class="badge">' + esc(e.country) + '</span></td>' +
              '<td><span class="badge ' + (e.statusCode === 429 ? 'warn' : 'danger') + '">' + e.statusCode + '</span></td>' +
              '<td>' + esc(e.tier) + '</td>' +
              '<td class="mono">' + esc(e.method) + ' ' + esc(e.path) + '</td>' +
              '<td>' + esc(e.reason) + '</td>' +
            '</tr>'
          ).join("");
        }
      } catch (err) {
        document.getElementById("header-meta").textContent = "Error loading status: " + (err && err.message ? err.message : err);
      }
    }

    loadStatus();
    setInterval(() => { if (autoRefresh) loadStatus(); }, 5000);
  </script>
</body>
</html>`;

export const buildAdminApp = async (deps: AdminServerDependencies): Promise<FastifyInstance> => {
  const app = Fastify({ logger: false });

  const refreshGauges = async (): Promise<void> => {
    const [snapshot, queue] = await Promise.all([
      deps.rateLimiter.getLiveSnapshot().catch(() => null),
      deps.getQueueCounts().catch(() => null),
    ]);
    if (snapshot) {
      deps.metrics.rateLimitActiveIps.set({ window: "5m" }, snapshot.activeIps5m);
      deps.metrics.rateLimitActiveIps.set({ window: "1h" }, snapshot.activeIps1h);
      deps.metrics.rateLimitBlockedIps.set(snapshot.bannedCount);
    }
    if (queue) {
      deps.metrics.bullmqJobs.set({ state: "waiting" }, queue.waiting);
      deps.metrics.bullmqJobs.set({ state: "active" }, queue.active);
      deps.metrics.bullmqJobs.set({ state: "completed" }, queue.completed);
      deps.metrics.bullmqJobs.set({ state: "failed" }, queue.failed);
      deps.metrics.bullmqJobs.set({ state: "delayed" }, queue.delayed);
    }
  };

  app.get("/metrics", async (_req, reply) => {
    await refreshGauges();
    reply.header("Content-Type", deps.metrics.register.contentType);
    reply.header("Cache-Control", "no-store");
    return reply.send(await deps.metrics.register.metrics());
  });

  app.get("/admin/status", async (_req, reply) => {
    const [traffic, queue, health] = await Promise.all([
      deps.rateLimiter.getLiveSnapshot(),
      deps.getQueueCounts(),
      deps.checkHealth(),
    ]);
    reply.header("Cache-Control", "no-store");
    return reply.send({
      uptimeSeconds: Math.floor(process.uptime()),
      health,
      queue,
      traffic,
    });
  });

  app.post("/admin/ban", async (req, reply) => {
    const parsed = BanBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "Invalid ban request", details: parsed.error.flatten() });
    }
    await deps.rateLimiter.banIp(parsed.data.ip, parsed.data.durationSeconds, parsed.data.reason);
    return reply.send({ ok: true, ip: parsed.data.ip, durationSeconds: parsed.data.durationSeconds });
  });

  app.post("/admin/unban", async (req, reply) => {
    const parsed = UnbanBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: "Invalid unban request", details: parsed.error.flatten() });
    }
    await deps.rateLimiter.unbanIp(parsed.data.ip);
    return reply.send({ ok: true, ip: parsed.data.ip });
  });

  app.get("/admin", async (_req, reply) => {
    reply.header("Content-Type", "text/html; charset=utf-8");
    reply.header("Cache-Control", "no-store");
    return reply.send(ADMIN_DASHBOARD_HTML);
  });

  app.get("/admin/", async (_req, reply) => {
    reply.header("Content-Type", "text/html; charset=utf-8");
    reply.header("Cache-Control", "no-store");
    return reply.send(ADMIN_DASHBOARD_HTML);
  });

  return app;
};
