"use client";

import { BookmarkPlus, Check, Copy, ExternalLink, History, Search, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { lookupAlbum, type AlbumLookupResponse } from "@/lib/api";
import { albumKeyForLookup, useMusica2CdStore, type RecentSearchItem } from "@/lib/storage";

export default function SearchPage() {
  const {
    recentSearches,
    wishlist,
    owned,
    hydrated,
    includeDiscogsFallback,
    setIncludeDiscogsFallback,
    recordSearch,
    deleteSearch,
    toggleWishlist,
    toggleOwned,
  } = useMusica2CdStore();

  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [upc, setUpc] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ artist: string; albumTitle: string; data: AlbumLookupResponse } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const wishlistKeys = useMemo(() => new Set(wishlist.map(i => i.albumKey)), [wishlist]);
  const ownedKeys = useMemo(() => new Set(owned.map(i => i.albumKey)), [owned]);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const hasUpc = upc.trim().length >= 8;
    const hasPair = artist.trim().length > 0 && album.trim().length > 0;
    if (!hasUpc && !hasPair) {
      setError("Enter a barcode (8+ digits) or both artist and album.");
      return;
    }

    setLoading(true);
    try {
      const data = await lookupAlbum({
        artist: artist.trim() || undefined,
        album: album.trim() || undefined,
        upc: upc.trim() || undefined,
        includeDiscogsFallback,
      });
      const resolvedArtist = artist.trim() || data.query.artist || "";
      const resolvedAlbum = album.trim() || data.canonicalEdition?.title || data.query.album || upc.trim();
      setResult({ artist: resolvedArtist, albumTitle: resolvedAlbum, data });
      recordSearch({
        queryLabel: [artist.trim(), album.trim(), upc.trim()].filter(Boolean).join(" — "),
        artist: resolvedArtist,
        albumTitle: resolvedAlbum,
        barcode: upc.trim() || data.canonicalEdition?.barcode,
        result: data,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lookup failed.");
    } finally {
      setLoading(false);
    }
  };

  const openRecent = (item: RecentSearchItem) => {
    setArtist(item.artist);
    setAlbum(item.albumTitle);
    setUpc(item.barcode ?? "");
    setResult({ artist: item.artist, albumTitle: item.albumTitle, data: item.result });
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const copyEan = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1500);
  };

  const activeKey = result ? albumKeyForLookup(result.artist, result.albumTitle, result.data) : null;
  const isOwned = activeKey ? ownedKeys.has(activeKey) : false;
  const isWishlisted = activeKey ? wishlistKeys.has(activeKey) : false;
  const isCdFound = result?.data.cdStatus === "FOUND";

  const handleToggleOwned = () => {
    if (!result || !activeKey) return;
    const nowOwned = toggleOwned({
      albumKey: activeKey,
      artist: result.artist,
      albumTitle: result.albumTitle,
      barcode: result.data.canonicalEdition?.barcode ?? result.data.query.upc,
      mbReleaseGroupId: result.data.musicBrainzReleaseGroupId,
      canonicalEdition: result.data.canonicalEdition,
      hasAudiophileEdition: result.data.hasAudiophileEdition,
      sources: ["Search"],
      matchedTracksCount: result.data.canonicalEdition?.trackCount || 1,
    });
    showToast(nowOwned ? "Marked as Owned" : "Removed from Owned");
  };

  const handleToggleWishlist = () => {
    if (!result || !activeKey || !isCdFound || isOwned) return;
    const added = toggleWishlist({
      albumKey: activeKey,
      artist: result.artist,
      albumTitle: result.albumTitle,
      barcode: result.data.canonicalEdition?.barcode ?? result.data.query.upc,
      mbReleaseGroupId: result.data.musicBrainzReleaseGroupId,
      canonicalEdition: result.data.canonicalEdition,
      hasAudiophileEdition: result.data.hasAudiophileEdition,
      sources: ["Search"],
      matchedTracksCount: result.data.canonicalEdition?.trackCount || 1,
    });
    showToast(added ? "Added to 'To buy' list" : "Removed from 'To buy' list");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">Search CD Editions</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Look up official CD, SACD, and SHM-CD editions directly in our local MusicBrainz catalog by artist and album or EAN/UPC barcode.
        </p>
      </div>

      <form
        onSubmit={handleSearch}
        className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={artist}
            onChange={e => setArtist(e.target.value)}
            placeholder="Artist (e.g. Pink Floyd)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <input
            type="text"
            value={album}
            onChange={e => setAlbum(e.target.value)}
            placeholder="Album (e.g. The Dark Side of the Moon)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={upc}
            onChange={e => setUpc(e.target.value)}
            placeholder="Barcode / EAN / UPC (optional)"
            className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-strong)] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent)] disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {loading ? "Searching..." : "Search CDs"}
          </button>
        </div>

        <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-[var(--text-muted)]">
          <input
            type="checkbox"
            checked={includeDiscogsFallback}
            onChange={e => setIncludeDiscogsFallback(e.target.checked)}
            className="accent-[var(--accent)]"
          />
          Use Discogs fallback if missing in MusicBrainz
        </label>

        {error && <p className="text-xs font-medium text-[var(--danger)]">{error}</p>}
      </form>

      {result && (
        <section className="space-y-4">
          <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-white">{result.albumTitle || "Lookup result"}</h2>
                {result.artist && <p className="text-sm text-[var(--text-muted)]">{result.artist}</p>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {isCdFound ? (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                    CD Available
                  </span>
                ) : (
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                    No Official CD
                  </span>
                )}
                {result.data.hasAudiophileEdition && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-300">
                    <Sparkles className="h-3 w-3" /> SACD/SHM
                  </span>
                )}
              </div>
            </div>

            {result.data.musicBrainzTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {result.data.musicBrainzTags.slice(0, 6).map(tag => (
                  <span key={tag} className="rounded bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                    {tag}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleToggleOwned}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold transition ${
                  isOwned
                    ? "border-[var(--success)]/50 bg-[var(--success)]/15 text-[var(--success)]"
                    : "border-[var(--border)] bg-[var(--bg)] text-white hover:border-[var(--success)]"
                }`}
              >
                {isOwned && <Check className="h-3.5 w-3.5" />}
                Owned
              </button>
              {!isOwned && isCdFound && (
                <button
                  type="button"
                  onClick={handleToggleWishlist}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold transition ${
                    isWishlisted
                      ? "border-[var(--accent)]/60 bg-[var(--accent)]/20 text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--bg)] text-white hover:border-[var(--accent)]"
                  }`}
                >
                  {isWishlisted ? <Check className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                  To buy
                </button>
              )}
            </div>
          </div>

          {result.data.editions.length > 0 ? (
            <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-3.5 py-2.5">Format</th>
                    <th className="px-3.5 py-2.5">Country</th>
                    <th className="px-3.5 py-2.5">Year</th>
                    <th className="px-3.5 py-2.5">Label</th>
                    <th className="px-3.5 py-2.5">Cat#</th>
                    <th className="px-3.5 py-2.5">EAN</th>
                    <th className="px-3.5 py-2.5">Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {result.data.editions.map((edition, idx) => {
                    const cKey = `search-ean-${idx}`;
                    return (
                      <tr key={edition.mbid ?? edition.discogsId ?? idx}>
                        <td className="px-3.5 py-2.5 text-white">
                          {edition.format}
                          {edition.cdTier === "audiophile" && (
                            <span className="ml-1.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                              Audiophile
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-[var(--text-muted)]">{edition.country ?? "-"}</td>
                        <td className="px-3.5 py-2.5 text-[var(--text-muted)]">{edition.year ?? "-"}</td>
                        <td className="px-3.5 py-2.5 text-[var(--text-muted)]">{edition.label ?? "-"}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[var(--text-muted)]">{edition.catalogNumber ?? "-"}</td>
                        <td className="px-3.5 py-2.5 font-mono">
                          {edition.barcode ? (
                            <button
                              type="button"
                              onClick={() => copyEan(cKey, edition.barcode!)}
                              className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                            >
                              {edition.barcode}
                              {copiedId === cKey ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
                            </button>
                          ) : (
                            <span className="text-[var(--text-muted)]">-</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <a
                            href={edition.referenceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                          >
                            {edition.source === "discogs" ? "Discogs" : "MB"}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/80">
              No official CD edition found
              {result.data.availableOtherFormats.length > 0
                ? `. Other formats detected: ${result.data.availableOtherFormats.join(", ")}.`
                : "."}
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <History className="h-4 w-4 text-[var(--accent)]" />
          Recent searches
        </div>
        {!hydrated || recentSearches.length === 0 ? (
          <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
            No searched CDs yet.
          </p>
        ) : (
          <div className="space-y-2">
            {recentSearches.map(item => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 transition hover:border-[var(--accent)]/50"
              >
                <button
                  type="button"
                  onClick={() => openRecent(item)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <Search className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{item.albumTitle || item.queryLabel}</p>
                    <p className="truncate text-xs text-[var(--text-muted)]">
                      {[item.artist, item.result.canonicalEdition?.format, item.result.cdStatus === "FOUND" ? "CD Available" : "No CD"]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => deleteSearch(item.id)}
                  aria-label={`Delete ${item.albumTitle}`}
                  className="rounded-lg p-2 text-[var(--text-muted)] transition hover:bg-[var(--bg)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-[var(--accent)]/40 bg-[var(--surface-muted)] px-5 py-2.5 text-xs font-semibold text-white shadow-2xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
