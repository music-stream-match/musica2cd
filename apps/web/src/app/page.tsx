"use client";

import { detectPlatformFromUrl } from "@musica2cd/shared";
import { ArrowRight, Code2, Disc3, History, Layers, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { API_BASE_URL, submitPlaylistAnalysis } from "@/lib/api";
import { useMusica2CdStore } from "@/lib/storage";

const PLATFORM_LABELS: Record<string, { label: string; color: string }> = {
  spotify: { label: "Spotify detected", color: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  tidal: { label: "Tidal detected", color: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  deezer: { label: "Deezer detected", color: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30" },
  apple: { label: "Apple Music detected", color: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
};

const SAMPLES = [
  { label: "Spotify Top 50", url: "https://open.spotify.com/playlist/37i9dQZEVXbMDoHDwVN2tF" },
  { label: "Deezer Top 100", url: "https://www.deezer.com/playlist/3155776842" },
  { label: "Tidal Pop Hits", url: "https://tidal.com/browse/playlist/36ea71a8-445e-41a4-82ab-6628c581535d" },
];

export default function HomePage() {
  const router = useRouter();
  const { history, hydrated, includeDiscogsFallback, setIncludeDiscogsFallback, deleteAnalysis, recordAnalysis } =
    useMusica2CdStore();
  const [url, setUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detected = useMemo(() => detectPlatformFromUrl(url), [url]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!detected) {
      setError("Paste a valid public playlist URL from Spotify, Tidal, Deezer, or Apple Music.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await submitPlaylistAnalysis(url.trim(), includeDiscogsFallback);
      if (response.cached) {
        recordAnalysis(response.report);
        router.push(`/report/?id=${encodeURIComponent(response.report.reportId)}`);
      } else {
        router.push(`/report/?job=${encodeURIComponent(response.jobId)}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit playlist.");
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-12">
      <section className="mx-auto max-w-3xl space-y-6 pt-4 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1 text-xs font-medium text-[var(--accent)]">
          <Disc3 className="h-3.5 w-3.5" />
          No login required · Open REST API · Local MusicBrainz mirror
        </div>
        <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
          Turn your streaming playlist into a <span className="text-[var(--accent)]">physical CD shopping list</span>
        </h1>
        <p className="text-base text-[var(--text-muted)] sm:text-lg">
          Paste any public Spotify, Tidal, Deezer, or Apple Music playlist URL to discover official CD editions (EAN,
          catalog number, label, country, year, plus SACD / SHM-CD variants) and see which releases remain digital-only.
        </p>

        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left shadow-xl sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="Paste playlist link…"
              className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-strong)] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent)] disabled:opacity-50"
            >
              {submitting ? "Analyzing..." : "Find CDs"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {detected && PLATFORM_LABELS[detected] ? (
                <span className={`rounded-full border px-2.5 py-0.5 font-medium ${PLATFORM_LABELS[detected].color}`}>
                  {PLATFORM_LABELS[detected].label}
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">Try sample:</span>
              )}
              {SAMPLES.map(sample => (
                <button
                  key={sample.url}
                  type="button"
                  onClick={() => {
                    setUrl(sample.url);
                    setError(null);
                  }}
                  className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-[var(--text-muted)] transition hover:border-[var(--accent)] hover:text-white"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={includeDiscogsFallback}
                onChange={e => setIncludeDiscogsFallback(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Use Discogs fallback if missing in MusicBrainz
            </label>
          </div>

          {error && <p className="pt-1 text-xs font-medium text-[var(--danger)]">{error}</p>}
        </form>
      </section>

      {hydrated && history.length > 0 && (
        <section className="mx-auto max-w-3xl space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <History className="h-4 w-4 text-[var(--accent)]" />
            Previous analyses
          </div>
          <div className="space-y-2.5">
            {history.map(item => (
              <div
                key={item.reportId}
                className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 transition hover:border-[var(--accent)]/50"
              >
                <Link href={`/report/?id=${encodeURIComponent(item.reportId)}`} className="flex min-w-0 flex-1 items-center gap-3">
                  {item.playlistCoverUrl ? (
                    <img
                      src={item.playlistCoverUrl}
                      alt={item.playlistTitle}
                      className="h-12 w-12 shrink-0 rounded-lg border border-[var(--border)] object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)]">
                      <Disc3 className="h-6 w-6 text-[var(--accent)]" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{item.playlistTitle}</p>
                    <p className="text-xs text-[var(--success)]">
                      <span className="capitalize">{item.platform}</span> · {item.foundOnCdCount}/{item.totalAlbums} CD ({item.cdCoveragePercent}%)
                    </p>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => deleteAnalysis(item.reportId)}
                  aria-label={`Delete ${item.playlistTitle}`}
                  className="rounded-lg p-2 text-[var(--text-muted)] transition hover:bg-[var(--bg)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <Layers className="mb-3 h-5 w-5 text-[var(--accent)]" />
          <h2 className="mb-1.5 text-sm font-semibold text-white">Strict 1:1 album mapping</h2>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Matches albums directly from your playlist without substituting compilations. Digital-only singles are
            explicitly flagged with other detected formats.
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <ShieldCheck className="mb-3 h-5 w-5 text-[var(--success)]" />
          <h2 className="mb-1.5 text-sm font-semibold text-white">Official CD catalog + audiophile</h2>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Filters out bootlegs, promos, and CD-R. Ranks 1 canonical EU/PL/Worldwide CD while letting you expand all
            editions including SACD, SHM-CD, and HDCD.
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <Code2 className="mb-3 h-5 w-5 text-[var(--warn)]" />
          <h2 className="mb-1.5 text-sm font-semibold text-white">Free public REST API</h2>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Documented with OpenAPI 3.1. Protected by Cloudflare edge caching and generous per-IP rate limits — zero API
            key required.
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white">Quick REST API Example</h2>
          <a
            href={`${API_BASE_URL}/v1/docs`}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-[var(--accent)] hover:underline"
          >
            Open Swagger UI →
          </a>
        </div>
        <pre className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 text-xs text-slate-300">
          {`curl -X POST ${API_BASE_URL}/v1/analyze \\
  -H "Content-Type: application/json" \\
  -d '{"url": "https://www.deezer.com/playlist/3155776842"}'

curl "${API_BASE_URL}/v1/albums/lookup?artist=Pink+Floyd&album=The+Dark+Side+of+the+Moon"`}
        </pre>
      </section>
    </div>
  );
}
