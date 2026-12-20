"use client";

import type { AlbumCdResult, AnalysisReport } from "@musica2cd/shared";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Disc3,
  Download,
  ExternalLink,
  Search,
  Share2,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { fetchAnalysisJob, fetchAnalysisReport } from "@/lib/api";
import { reportToCsv, reportToMarkdown, triggerDownload } from "@/lib/exporters";

type FilterMode = "all" | "found" | "missing" | "audiophile";
type SortBy = "playlist" | "artist" | "tracks";
type SortDir = "asc" | "desc";

const STORAGE_PREFIX = "musica2cd:owned:";

export const ReportView = () => {
  const searchParams = useSearchParams();
  const router = useRouter();
  const jobId = searchParams.get("job");
  const reportId = searchParams.get("id");

  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [genreFilter, setGenreFilter] = useState<string | null>(null);
  const [queryText, setQueryText] = useState("");
  const [sortBy, setSortBy] = useState<SortBy>("playlist");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ownedKeys, setOwnedKeys] = useState<Set<string>>(new Set());

  const jobQuery = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => fetchAnalysisJob(jobId!),
    enabled: Boolean(jobId && !reportId),
    refetchInterval: q => {
      const status = q.state.data?.status;
      return status === "completed" || status === "failed" ? false : 1500;
    },
  });

  useEffect(() => {
    if (jobQuery.data?.status === "completed" && jobQuery.data.reportId) {
      router.replace(`/report?id=${encodeURIComponent(jobQuery.data.reportId)}`);
    }
  }, [jobQuery.data, router]);

  const reportQuery = useQuery({
    queryKey: ["report", reportId],
    queryFn: () => fetchAnalysisReport(reportId!),
    enabled: Boolean(reportId),
  });

  useEffect(() => {
    if (!reportId) return;
    try {
      const saved = localStorage.getItem(`${STORAGE_PREFIX}${reportId}`);
      if (saved) setOwnedKeys(new Set(JSON.parse(saved) as string[]));
    } catch {
      // Ignore storage errors.
    }
  }, [reportId]);

  const toggleOwned = (albumKey: string) => {
    setOwnedKeys(prev => {
      const next = new Set(prev);
      if (next.has(albumKey)) next.delete(albumKey);
      else next.add(albumKey);
      if (reportId) {
        try {
          localStorage.setItem(`${STORAGE_PREFIX}${reportId}`, JSON.stringify([...next]));
        } catch {
          // Ignore storage errors.
        }
      }
      return next;
    });
  };

  const toggleExpand = (albumKey: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(albumKey)) next.delete(albumKey);
      else next.add(albumKey);
      return next;
    });
  };

  const copyText = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1500);
  };

  const report: AnalysisReport | undefined = reportQuery.data;

  const filteredAlbums = useMemo(() => {
    if (!report) return [];
    const q = queryText.trim().toLowerCase();
    const dirMultiplier = sortDir === "asc" ? 1 : -1;

    return report.albums
      .map((album, index) => ({ album, index }))
      .filter(({ album }) => {
        if (filterMode === "found" && album.cdStatus !== "FOUND") return false;
        if (filterMode === "missing" && album.cdStatus !== "NOT_FOUND_ON_CD") return false;
        if (filterMode === "audiophile" && !album.hasAudiophileEdition) return false;
        if (genreFilter && !album.genres.includes(genreFilter)) return false;
        if (q) {
          const hay = `${album.artist} ${album.albumTitle} ${album.canonicalEdition?.barcode ?? ""} ${album.canonicalEdition?.label ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortBy === "playlist") {
          cmp = a.index - b.index;
        } else if (sortBy === "artist") {
          cmp =
            a.album.artist.localeCompare(b.album.artist, undefined, { sensitivity: "base" }) ||
            a.album.albumTitle.localeCompare(b.album.albumTitle, undefined, { sensitivity: "base" });
        } else {
          cmp = a.album.playlistTracks.length - b.album.playlistTracks.length;
        }
        if (cmp !== 0) return cmp * dirMultiplier;
        return a.index - b.index;
      })
      .map(({ album }) => album);
  }, [report, filterMode, genreFilter, queryText, sortBy, sortDir]);

  if (!jobId && !reportId) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
        <p className="mb-4 text-sm text-[var(--text-muted)]">No playlist report selected.</p>
        <Link href="/" className="text-sm font-medium text-[var(--accent)] hover:underline">
          ← Back to analyzer
        </Link>
      </div>
    );
  }

  if (jobId && !reportId) {
    const job = jobQuery.data;
    const pct =
      job && job.totalAlbums > 0 ? Math.min(100, Math.round((job.processedAlbums / job.totalAlbums) * 100)) : 12;

    if (job?.status === "failed") {
      return (
        <div className="rounded-2xl border border-[var(--danger)]/40 bg-[var(--surface)] p-8 text-center">
          <h1 className="mb-2 text-lg font-semibold text-white">Analysis failed</h1>
          <p className="mb-6 text-sm text-[var(--danger)]">{job.errorMessage ?? "Unexpected error."}</p>
          <Link href="/" className="text-sm font-medium text-[var(--accent)] hover:underline">
            ← Try another playlist
          </Link>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
        <Disc3 className="mx-auto mb-4 h-10 w-10 animate-spin text-[var(--accent)]" />
        <h1 className="mb-1 text-lg font-semibold text-white">Analyzing playlist…</h1>
        <p className="mb-6 text-sm text-[var(--text-muted)]">
          Status: <span className="font-medium text-white">{job?.status ?? "queued"}</span>
          {job && job.totalAlbums > 0 ? ` · ${job.processedAlbums} / ${job.totalAlbums} albums` : ""}
        </p>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
          <div className="h-full bg-[var(--accent)] transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }

  if (reportQuery.isLoading) {
    return <p className="py-16 text-center text-sm text-[var(--text-muted)]">Loading report…</p>;
  }

  if (reportQuery.error || !report) {
    return (
      <div className="rounded-2xl border border-[var(--danger)]/40 bg-[var(--surface)] p-8 text-center">
        <p className="mb-4 text-sm text-[var(--danger)]">
          {reportQuery.error instanceof Error ? reportQuery.error.message : "Report unavailable."}
        </p>
        <Link href="/" className="text-sm font-medium text-[var(--accent)] hover:underline">
          ← Back to analyzer
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          {report.playlistCoverUrl ? (
            <img
              src={report.playlistCoverUrl}
              alt={report.playlistTitle}
              className="h-16 w-16 rounded-xl border border-[var(--border)] object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg)]">
              <Disc3 className="h-8 w-8 text-[var(--accent)]" />
            </div>
          )}
          <div>
            <p className="text-xs uppercase tracking-wider text-[var(--accent)]">{report.platform}</p>
            <h1 className="text-xl font-bold text-white sm:text-2xl">{report.playlistTitle}</h1>
            <p className="text-xs text-[var(--text-muted)]">
              {report.summary.totalTracks} tracks · {report.summary.totalAlbums} unique albums
              {report.summary.truncated ? ` (truncated from ${report.summary.totalPlaylistTracks})` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => copyText("permalink", window.location.href)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs font-medium text-white hover:border-[var(--accent)]"
          >
            {copiedId === "permalink" ? <Check className="h-3.5 w-3.5 text-[var(--success)]" /> : <Share2 className="h-3.5 w-3.5" />}
            Copy link
          </button>
          <button
            type="button"
            onClick={() => triggerDownload(`musica2cd-${report.reportId}.csv`, reportToCsv(report), "text/csv;charset=utf-8")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs font-medium text-white hover:border-[var(--accent)]"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(`musica2cd-${report.reportId}.md`, reportToMarkdown(report), "text/markdown;charset=utf-8")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs font-medium text-white hover:border-[var(--accent)]"
          >
            <Download className="h-3.5 w-3.5" /> MD
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(`musica2cd-${report.reportId}.json`, JSON.stringify(report, null, 2), "application/json")
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs font-medium text-white hover:border-[var(--accent)]"
          >
            <Download className="h-3.5 w-3.5" /> JSON
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--text-muted)]">CD Coverage</p>
          <p className="mt-1 text-2xl font-bold text-[var(--success)]">{report.summary.cdCoveragePercent}%</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--text-muted)]">Available on CD</p>
          <p className="mt-1 text-2xl font-bold text-white">{report.summary.foundOnCdCount}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--text-muted)]">Digital / No CD</p>
          <p className="mt-1 text-2xl font-bold text-[var(--warn)]">{report.summary.notFoundOnCdCount}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--text-muted)]">Audiophile (SACD/SHM)</p>
          <p className="mt-1 text-2xl font-bold text-[var(--accent)]">{report.summary.audiophileAvailableCount}</p>
        </div>
      </div>

      {report.summary.genreBreakdown.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <span className="mr-1 text-xs font-medium text-[var(--text-muted)]">Genres:</span>
          {genreFilter && (
            <button
              type="button"
              onClick={() => setGenreFilter(null)}
              className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-semibold text-black"
            >
              Clear ×
            </button>
          )}
          {report.summary.genreBreakdown.map(item => (
            <button
              key={item.genre}
              type="button"
              onClick={() => setGenreFilter(prev => (prev === item.genre ? null : item.genre))}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition ${
                genreFilter === item.genre
                  ? "border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--accent)]"
                  : "border-[var(--border)] text-[var(--text-muted)] hover:text-white"
              }`}
            >
              {item.genre} ({item.count})
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["all", `All (${report.albums.length})`],
              ["found", `On CD (${report.summary.foundOnCdCount})`],
              ["missing", `No CD (${report.summary.notFoundOnCdCount})`],
              ["audiophile", `Audiophile (${report.summary.audiophileAvailableCount})`],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                filterMode === mode
                  ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5">
            <select
              value={sortBy}
              onChange={e => {
                const next = e.target.value as SortBy;
                setSortBy(next);
                setSortDir(next === "tracks" ? "desc" : "asc");
              }}
              aria-label="Sort albums by"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-white focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="playlist">Playlist order</option>
              <option value="artist">Artist name</option>
              <option value="tracks">Matched tracks</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir(prev => (prev === "asc" ? "desc" : "asc"))}
              title="Toggle sort direction"
              aria-label={`Sort direction: ${sortDir.toUpperCase()}. Toggle sort direction`}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-white transition hover:border-[var(--accent)]"
            >
              {sortDir === "asc" ? (
                <>
                  <ArrowUp className="h-3.5 w-3.5 text-[var(--accent)]" /> ASC
                </>
              ) : (
                <>
                  <ArrowDown className="h-3.5 w-3.5 text-[var(--accent)]" /> DESC
                </>
              )}
            </button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={queryText}
              onChange={e => setQueryText(e.target.value)}
              placeholder="Filter artist, album, EAN, label..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-1.5 pr-3 pl-8 text-xs text-white placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:w-56"
            />
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {filteredAlbums.map(album => (
          <AlbumCard
            key={album.albumKey}
            album={album}
            owned={ownedKeys.has(album.albumKey)}
            expanded={expandedKeys.has(album.albumKey)}
            copiedId={copiedId}
            onToggleOwned={() => toggleOwned(album.albumKey)}
            onToggleExpand={() => toggleExpand(album.albumKey)}
            onCopy={copyText}
          />
        ))}
        {filteredAlbums.length === 0 && (
          <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] py-10 text-center text-sm text-[var(--text-muted)]">
            No albums match the current filter.
          </p>
        )}
      </div>
    </div>
  );
};

const AlbumCard = ({
  album,
  owned,
  expanded,
  copiedId,
  onToggleOwned,
  onToggleExpand,
  onCopy,
}: {
  album: AlbumCdResult;
  owned: boolean;
  expanded: boolean;
  copiedId: string | null;
  onToggleOwned: () => void;
  onToggleExpand: () => void;
  onCopy: (id: string, value: string) => void;
}) => {
  const ed = album.canonicalEdition;
  const copyKey = `ean-${album.albumKey}`;

  return (
    <article
      className={`rounded-2xl border bg-[var(--surface)] p-4 transition sm:p-5 ${
        owned ? "border-[var(--success)]/40 opacity-80" : "border-[var(--border)]"
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="flex shrink-0 items-start gap-3">
          <input
            type="checkbox"
            checked={owned}
            onChange={onToggleOwned}
            title="Already own on shelf (saved locally)"
            className="mt-1 h-4 w-4 accent-[var(--success)]"
          />
          {album.coverUrl ? (
            <img
              src={album.coverUrl}
              alt={album.albumTitle}
              className="h-16 w-16 rounded-lg border border-[var(--border)] object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)]">
              <Disc3 className="h-7 w-7 text-[var(--text-muted)]" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className={`text-base font-semibold text-white ${owned ? "line-through decoration-[var(--success)]" : ""}`}>
                {album.albumTitle}
              </h3>
              <p className="text-sm text-[var(--text-muted)]">
                {album.artist}
                {album.releaseYear ? ` · ${album.releaseYear}` : ""}
                {` · ${album.playlistTracks.length} track${album.playlistTracks.length === 1 ? "" : "s"} in playlist`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {album.cdStatus === "FOUND" ? (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                  CD Available
                </span>
              ) : (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                  No Official CD
                </span>
              )}
              {album.hasAudiophileEdition && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-300">
                  <Sparkles className="h-3 w-3" /> SACD/SHM
                </span>
              )}
            </div>
          </div>

          {album.genres.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {album.genres.slice(0, 4).map(g => (
                <span key={g} className="rounded bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                  {g}
                </span>
              ))}
            </div>
          )}

          {ed ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs">
              <span className="font-medium text-white">
                {ed.format} ({ed.discCount} disc{ed.discCount > 1 ? "s" : ""})
              </span>
              {ed.country && <span className="text-[var(--text-muted)]">Region: {ed.country}</span>}
              {ed.year && <span className="text-[var(--text-muted)]">Year: {ed.year}</span>}
              {ed.label && <span className="text-[var(--text-muted)]">Label: {ed.label}</span>}
              {ed.catalogNumber && <span className="text-[var(--text-muted)]">Cat#: {ed.catalogNumber}</span>}
              {ed.barcode && (
                <button
                  type="button"
                  onClick={() => onCopy(copyKey, ed.barcode!)}
                  className="inline-flex items-center gap-1 font-mono text-[var(--accent)] hover:underline"
                >
                  EAN {ed.barcode}
                  {copiedId === copyKey ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
                </button>
              )}
              <a
                href={ed.referenceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
              >
                {ed.source === "musicbrainz" ? "MusicBrainz" : "Discogs"}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3.5 py-2 text-xs text-amber-200/80">
              No official CD edition found in MusicBrainz{album.availableOtherFormats.length > 0 ? `. Other formats detected: ${album.availableOtherFormats.join(", ")}.` : "."}
            </div>
          )}

          {album.editions.length > 1 && (
            <div>
              <button
                type="button"
                onClick={onToggleExpand}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
              >
                {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                {expanded ? "Hide" : "Show"} all {album.editions.length} official CD editions
              </button>

              {expanded && (
                <div className="mt-2 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-3 py-2">Format</th>
                        <th className="px-3 py-2">Country</th>
                        <th className="px-3 py-2">Year</th>
                        <th className="px-3 py-2">Label</th>
                        <th className="px-3 py-2">Cat#</th>
                        <th className="px-3 py-2">EAN</th>
                        <th className="px-3 py-2">Link</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {album.editions.map((edition, idx) => (
                        <tr key={edition.mbid ?? edition.discogsId ?? idx}>
                          <td className="px-3 py-2 text-white">
                            {edition.format}
                            {edition.cdTier === "audiophile" && (
                              <span className="ml-1.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                                Audiophile
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[var(--text-muted)]">{edition.country ?? "-"}</td>
                          <td className="px-3 py-2 text-[var(--text-muted)]">{edition.year ?? "-"}</td>
                          <td className="px-3 py-2 text-[var(--text-muted)]">{edition.label ?? "-"}</td>
                          <td className="px-3 py-2 font-mono text-[var(--text-muted)]">{edition.catalogNumber ?? "-"}</td>
                          <td className="px-3 py-2 font-mono text-[var(--text-muted)]">{edition.barcode ?? "-"}</td>
                          <td className="px-3 py-2">
                            <a
                              href={edition.referenceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[var(--accent)] hover:underline"
                            >
                              Open
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
