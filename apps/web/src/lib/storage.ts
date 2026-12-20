"use client";

import type { AnalysisReport, CdEdition, StreamingPlatform } from "@musica2cd/shared";
import { useCallback, useEffect, useState } from "react";
import type { AlbumLookupResponse } from "@/lib/api";

export interface SavedAnalysisSummary {
  reportId: string;
  platform: StreamingPlatform;
  playlistTitle: string;
  playlistCoverUrl?: string;
  playlistUrl: string;
  totalTracks: number;
  totalAlbums: number;
  foundOnCdCount: number;
  cdCoveragePercent: number;
  audiophileCount: number;
  savedAt: number;
}

export interface LibraryCdItem {
  albumKey: string;
  artist: string;
  albumTitle: string;
  coverUrl?: string;
  barcode?: string;
  mbReleaseGroupId?: string;
  canonicalEdition: CdEdition | null;
  hasAudiophileEdition: boolean;
  sources: string[];
  matchedTracksCount: number;
  timestamp: number;
}

export interface RecentSearchItem {
  id: string;
  queryLabel: string;
  artist: string;
  albumTitle: string;
  barcode?: string;
  result: AlbumLookupResponse;
  createdAt: number;
}

interface Musica2CdStoreState {
  history: SavedAnalysisSummary[];
  recentSearches: RecentSearchItem[];
  wishlist: LibraryCdItem[];
  owned: LibraryCdItem[];
  includeDiscogsFallback: boolean;
}

const KEYS = {
  history: "musica2cd:history",
  searches: "musica2cd:searches",
  wishlist: "musica2cd:wishlist",
  owned: "musica2cd:owned-library",
  discogs: "musica2cd:discogs-fallback",
} as const;

const STORE_EVENT = "musica2cd:store-change";

const EMPTY_STATE: Musica2CdStoreState = {
  history: [],
  recentSearches: [],
  wishlist: [],
  owned: [],
  includeDiscogsFallback: true,
};

const safeReadJson = <T,>(key: string, fallback: T): T => {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const safeWriteJson = (key: string, value: unknown): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
};

const emitChange = (): void => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STORE_EVENT));
  }
};

const readStore = (): Musica2CdStoreState => {
  if (typeof window === "undefined") return EMPTY_STATE;
  const history = safeReadJson<SavedAnalysisSummary[]>(KEYS.history, []).sort((a, b) => b.savedAt - a.savedAt);
  const recentSearches = safeReadJson<RecentSearchItem[]>(KEYS.searches, []).sort((a, b) => b.createdAt - a.createdAt);
  const wishlist = safeReadJson<LibraryCdItem[]>(KEYS.wishlist, []).sort((a, b) => b.timestamp - a.timestamp);
  const owned = safeReadJson<LibraryCdItem[]>(KEYS.owned, []).sort((a, b) => b.timestamp - a.timestamp);
  const discogsRaw = window.localStorage.getItem(KEYS.discogs);
  const includeDiscogsFallback = discogsRaw === null ? true : discogsRaw === "true";

  return { history, recentSearches, wishlist, owned, includeDiscogsFallback };
};

export const albumKeyForLookup = (artist: string, albumTitle: string, res: AlbumLookupResponse): string => {
  if (res.musicBrainzReleaseGroupId) return `mb:${res.musicBrainzReleaseGroupId}`;
  const cleanArtist = (artist || res.query.artist || "").trim().toLowerCase();
  const cleanAlbum = (albumTitle || res.query.album || res.canonicalEdition?.title || "").trim().toLowerCase();
  if (cleanArtist || cleanAlbum) return `${cleanArtist}::${cleanAlbum}`;
  return `ean:${res.canonicalEdition?.barcode || res.query.upc || "unknown"}`;
};

export const recordAnalysis = (report: AnalysisReport): void => {
  const existing = safeReadJson<SavedAnalysisSummary[]>(KEYS.history, []);
  const entry: SavedAnalysisSummary = {
    reportId: report.reportId,
    platform: report.platform,
    playlistTitle: report.playlistTitle,
    playlistCoverUrl: report.playlistCoverUrl,
    playlistUrl: report.playlistUrl,
    totalTracks: report.summary.totalTracks,
    totalAlbums: report.summary.totalAlbums,
    foundOnCdCount: report.summary.foundOnCdCount,
    cdCoveragePercent: report.summary.cdCoveragePercent,
    audiophileCount: report.summary.audiophileAvailableCount,
    savedAt: Date.now(),
  };
  const next = [entry, ...existing.filter(item => item.reportId !== report.reportId)].slice(0, 50);
  safeWriteJson(KEYS.history, next);
  emitChange();
};

export const deleteAnalysis = (reportId: string): void => {
  const existing = safeReadJson<SavedAnalysisSummary[]>(KEYS.history, []);
  safeWriteJson(
    KEYS.history,
    existing.filter(item => item.reportId !== reportId),
  );
  emitChange();
};

export const recordSearch = (props: {
  queryLabel: string;
  artist: string;
  albumTitle: string;
  barcode?: string;
  result: AlbumLookupResponse;
}): void => {
  const existing = safeReadJson<RecentSearchItem[]>(KEYS.searches, []);
  const id = props.barcode?.trim()
    ? `search:upc:${props.barcode.trim()}`
    : `search:${props.artist.trim().toLowerCase()}::${props.albumTitle.trim().toLowerCase()}`;
  const entry: RecentSearchItem = {
    id,
    queryLabel: props.queryLabel,
    artist: props.artist,
    albumTitle: props.albumTitle,
    barcode: props.barcode || props.result.canonicalEdition?.barcode,
    result: props.result,
    createdAt: Date.now(),
  };
  const next = [entry, ...existing.filter(item => item.id !== id)].slice(0, 50);
  safeWriteJson(KEYS.searches, next);
  emitChange();
};

export const deleteSearch = (id: string): void => {
  const existing = safeReadJson<RecentSearchItem[]>(KEYS.searches, []);
  safeWriteJson(
    KEYS.searches,
    existing.filter(item => item.id !== id),
  );
  emitChange();
};

/** Strictly opt-in: adds/removes a CD-available album from the "To buy" wishlist. Returns true if added. */
export const toggleWishlist = (item: Omit<LibraryCdItem, "timestamp">): boolean => {
  const owned = safeReadJson<LibraryCdItem[]>(KEYS.owned, []);
  if (owned.some(o => o.albumKey === item.albumKey)) return false;

  const existing = safeReadJson<LibraryCdItem[]>(KEYS.wishlist, []);
  const found = existing.some(w => w.albumKey === item.albumKey);
  if (found) {
    safeWriteJson(
      KEYS.wishlist,
      existing.filter(w => w.albumKey !== item.albumKey),
    );
    emitChange();
    return false;
  }

  const next: LibraryCdItem[] = [{ ...item, timestamp: Date.now() }, ...existing];
  safeWriteJson(KEYS.wishlist, next);
  emitChange();
  return true;
};

export const removeFromWishlist = (albumKey: string): void => {
  const existing = safeReadJson<LibraryCdItem[]>(KEYS.wishlist, []);
  safeWriteJson(
    KEYS.wishlist,
    existing.filter(w => w.albumKey !== albumKey),
  );
  emitChange();
};

/** Adds/removes an album from "Owned" CDs. Adding to Owned automatically removes from "To buy". Returns true if now owned. */
export const toggleOwned = (item: Omit<LibraryCdItem, "timestamp">): boolean => {
  const existing = safeReadJson<LibraryCdItem[]>(KEYS.owned, []);
  const found = existing.some(o => o.albumKey === item.albumKey);
  if (found) {
    safeWriteJson(
      KEYS.owned,
      existing.filter(o => o.albumKey !== item.albumKey),
    );
    emitChange();
    return false;
  }

  const next: LibraryCdItem[] = [{ ...item, timestamp: Date.now() }, ...existing];
  safeWriteJson(KEYS.owned, next);

  const wishlist = safeReadJson<LibraryCdItem[]>(KEYS.wishlist, []);
  if (wishlist.some(w => w.albumKey === item.albumKey)) {
    safeWriteJson(
      KEYS.wishlist,
      wishlist.filter(w => w.albumKey !== item.albumKey),
    );
  }
  emitChange();
  return true;
};

export const setIncludeDiscogsFallback = (enabled: boolean): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEYS.discogs, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors.
  }
  emitChange();
};

export const clearAllData = (): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEYS.history);
    window.localStorage.removeItem(KEYS.searches);
    window.localStorage.removeItem(KEYS.wishlist);
    window.localStorage.removeItem(KEYS.owned);
    window.localStorage.removeItem(KEYS.discogs);

    const legacyKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("musica2cd:owned:")) legacyKeys.push(k);
    }
    legacyKeys.forEach(k => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage errors.
  }
  emitChange();
};

export const useMusica2CdStore = () => {
  const [state, setState] = useState<Musica2CdStoreState>(EMPTY_STATE);
  const [hydrated, setHydrated] = useState(false);

  const sync = useCallback(() => {
    setState(readStore());
    setHydrated(true);
  }, []);

  useEffect(() => {
    sync();
    window.addEventListener(STORE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(STORE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [sync]);

  return {
    ...state,
    hydrated,
    recordAnalysis,
    deleteAnalysis,
    recordSearch,
    deleteSearch,
    toggleWishlist,
    removeFromWishlist,
    toggleOwned,
    setIncludeDiscogsFallback,
    clearAllData,
  };
};
