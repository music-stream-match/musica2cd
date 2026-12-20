"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Check, Copy, Disc3, Download, ExternalLink, Search, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { libraryToMarkdown, triggerDownload } from "@/lib/exporters";
import { useMusica2CdStore, type LibraryCdItem } from "@/lib/storage";

type LibraryTab = "to_buy" | "owned";
type LibrarySortBy = "recent" | "artist" | "tracks";
type SortDir = "asc" | "desc";

export default function LibraryPage() {
  const { wishlist, owned, hydrated, removeFromWishlist, toggleOwned, clearAllData } = useMusica2CdStore();
  const [tab, setTab] = useState<LibraryTab>("to_buy");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<LibrarySortBy>("recent");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const visibleItems = useMemo(() => {
    const raw = tab === "to_buy" ? wishlist : owned;
    const q = query.trim().toLowerCase();
    const dir = sortDir === "asc" ? 1 : -1;

    return raw
      .filter(item => {
        if (!q) return true;
        const hay = `${item.artist} ${item.albumTitle} ${item.barcode ?? ""} ${item.sources.join(" ")}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortBy === "recent") {
          cmp = a.timestamp - b.timestamp;
        } else if (sortBy === "artist") {
          cmp =
            a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }) ||
            a.albumTitle.localeCompare(b.albumTitle, undefined, { sensitivity: "base" });
        } else {
          cmp = a.matchedTracksCount - b.matchedTracksCount;
        }
        if (cmp !== 0) return cmp * dir;
        return b.timestamp - a.timestamp;
      });
  }, [tab, wishlist, owned, query, sortBy, sortDir]);

  const copyEan = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1500);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">CD Library</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Manage your opt-in &ldquo;To buy&rdquo; shopping list and &ldquo;Owned&rdquo; shelf locally in your browser.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {hydrated && wishlist.length > 0 && (
            <button
              type="button"
              onClick={() => triggerDownload("musica2cd-shopping-list.md", libraryToMarkdown(wishlist), "text/markdown;charset=utf-8")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-white hover:border-[var(--accent)]"
            >
              <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
              Export Markdown
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--danger)]/40 bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger)]/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear all saved data
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 text-sm font-medium">
        <button
          type="button"
          onClick={() => setTab("to_buy")}
          className={`rounded-lg py-2 transition ${
            tab === "to_buy" ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-white"
          }`}
        >
          To buy ({hydrated ? wishlist.length : 0})
        </button>
        <button
          type="button"
          onClick={() => setTab("owned")}
          className={`rounded-lg py-2 transition ${
            tab === "owned" ? "bg-[var(--success)]/15 text-[var(--success)]" : "text-[var(--text-muted)] hover:text-white"
          }`}
        >
          Owned ({hydrated ? owned.length : 0})
        </button>
      </div>

      {/* Search + Sort */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filter artist, album, EAN, source…"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] py-1.5 pr-3 pl-8 text-xs text-white placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          <ArrowUpDown className="h-3.5 w-3.5 text-[var(--accent)]" />
          <select
            value={sortBy}
            onChange={e => {
              const next = e.target.value as LibrarySortBy;
              setSortBy(next);
              setSortDir(next === "artist" ? "asc" : "desc");
            }}
            aria-label="Sort library by"
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-white focus:border-[var(--accent)] focus:outline-none"
          >
            <option value="recent">Recently added</option>
            <option value="artist">Artist name</option>
            <option value="tracks">Matched tracks</option>
          </select>
          <button
            type="button"
            onClick={() => setSortDir(prev => (prev === "asc" ? "desc" : "asc"))}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-white hover:border-[var(--accent)]"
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
      </div>

      {/* Items */}
      {!hydrated || visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-sm text-[var(--text-muted)]">
          {tab === "to_buy"
            ? "No CDs on your shopping list yet. Check official CD albums in any analysis or add one from Search."
            : "Your shelf is empty. Mark CDs as Owned in any analysis, Search, or your To buy list."}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleItems.map(item => (
            <LibraryItemCard
              key={`${tab}:${item.albumKey}`}
              item={item}
              isOwned={tab === "owned"}
              copied={copiedKey === item.albumKey}
              onCopy={() => item.barcode && copyEan(item.albumKey, item.barcode)}
              onMarkOwned={() => toggleOwned(item)}
              onDelete={() => {
                if (tab === "owned") toggleOwned(item);
                else removeFromWishlist(item.albumKey);
              }}
            />
          ))}
        </div>
      )}

      {confirmClear && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-white">Clear all saved data?</h2>
            <p className="text-sm text-[var(--text-muted)]">
              This permanently deletes all previous analyses, search history, your &ldquo;To buy&rdquo; shopping list, and &ldquo;Owned&rdquo; CDs stored in this browser.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-[var(--border)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--bg)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  clearAllData();
                  setConfirmClear(false);
                }}
                className="rounded-lg bg-[var(--danger)] px-4 py-2 text-xs font-semibold text-black hover:opacity-90"
              >
                Clear all
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const LibraryItemCard = ({
  item,
  isOwned,
  copied,
  onCopy,
  onMarkOwned,
  onDelete,
}: {
  item: LibraryCdItem;
  isOwned: boolean;
  copied: boolean;
  onCopy: () => void;
  onMarkOwned: () => void;
  onDelete: () => void;
}) => {
  const ed = item.canonicalEdition;

  return (
    <article
      className={`space-y-3 rounded-2xl border bg-[var(--surface)] p-4 sm:p-5 ${
        isOwned ? "border-[var(--success)]/40" : "border-[var(--border)]"
      }`}
    >
      <div className="flex items-start gap-3">
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt={item.albumTitle}
            className="h-14 w-14 shrink-0 rounded-lg border border-[var(--border)] object-cover"
          />
        ) : (
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)]">
            <Disc3 className="h-6 w-6 text-[var(--text-muted)]" />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <h2 className="truncate text-base font-semibold text-white">{item.albumTitle}</h2>
          <p className="truncate text-sm text-[var(--text-muted)]">{item.artist}</p>
          <p className="text-xs text-[var(--text-muted)]">Matched tracks: {item.matchedTracksCount}</p>
          {item.sources.length > 0 && (
            <p className="truncate text-xs text-[var(--accent)]">From: {item.sources.join(", ")}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Remove ${item.albumTitle}`}
          className="rounded-lg p-2 text-[var(--text-muted)] transition hover:bg-[var(--bg)] hover:text-[var(--danger)]"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {item.hasAudiophileEdition && (
        <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-300">
          <Sparkles className="h-3 w-3" /> SACD/SHM
        </span>
      )}

      {ed && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs">
          <span className="font-medium text-white">
            {ed.format} ({ed.discCount} disc{ed.discCount > 1 ? "s" : ""})
          </span>
          {ed.country && <span className="text-[var(--text-muted)]">Region: {ed.country}</span>}
          {ed.year && <span className="text-[var(--text-muted)]">Year: {ed.year}</span>}
          {ed.label && <span className="text-[var(--text-muted)]">Label: {ed.label}</span>}
          {ed.catalogNumber && <span className="text-[var(--text-muted)]">Cat#: {ed.catalogNumber}</span>}
          {item.barcode && (
            <button type="button" onClick={onCopy} className="inline-flex items-center gap-1 font-mono text-[var(--accent)] hover:underline">
              EAN {item.barcode}
              {copied ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
            </button>
          )}
          <a href={ed.referenceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline">
            {ed.source === "discogs" ? "Discogs" : "MusicBrainz"}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {!isOwned && (
        <button
          type="button"
          onClick={onMarkOwned}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2 text-xs font-semibold text-white transition hover:border-[var(--success)] hover:text-[var(--success)]"
        >
          <Check className="h-3.5 w-3.5 text-[var(--success)]" />
          Owned
        </button>
      )}
    </article>
  );
};
