import type { PlaylistTrack } from "@musica2cd/shared";
import { extractYear, StreamingClientError, type FetchedPlaylist, type PlaylistFetcherOptions } from "./types.js";

interface DeezerTrackPayload {
  id: number;
  title: string;
  isrc?: string;
  artist?: { id?: number; name: string };
  album?: { id?: number; title: string; cover_medium?: string };
}

interface DeezerPlaylistPayload {
  id: number;
  title: string;
  nb_tracks: number;
  picture_medium?: string;
  tracks?: { data?: DeezerTrackPayload[]; next?: string };
  error?: { type?: string; message?: string; code?: number };
}

interface DeezerAlbumPayload {
  id: number;
  title?: string;
  upc?: string;
  record_type?: string;
  release_date?: string;
  cover_medium?: string;
}

const DEEZER_API_BASE = "https://api.deezer.com";

export const fetchDeezerAlbumDetails = async (
  albumId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DeezerAlbumPayload | null> => {
  const res = await fetchImpl(`${DEEZER_API_BASE}/album/${encodeURIComponent(albumId)}`);
  if (!res.ok) return null;
  const data = (await res.json()) as DeezerAlbumPayload & { error?: unknown };
  if (data.error) return null;
  return data;
};

export const fetchDeezerTrackDetails = async (
  trackId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; isrc?: string; albumId?: string; albumTitle?: string; upc?: string; releaseYear?: number } | null> => {
  const res = await fetchImpl(`${DEEZER_API_BASE}/track/${encodeURIComponent(trackId)}`);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    id?: number;
    isrc?: string;
    album?: { id?: number; title?: string };
    error?: unknown;
  };
  if (data.error || !data.id) return null;

  let upc: string | undefined;
  let releaseYear: number | undefined;
  if (data.album?.id) {
    const album = await fetchDeezerAlbumDetails(String(data.album.id), fetchImpl);
    upc = album?.upc || undefined;
    releaseYear = extractYear(album?.release_date);
  }

  return {
    id: String(data.id),
    isrc: data.isrc || undefined,
    albumId: data.album?.id ? String(data.album.id) : undefined,
    albumTitle: data.album?.title || undefined,
    upc,
    releaseYear,
  };
};

const enrichAlbumsWithConcurrency = async (
  albumIds: string[],
  fetchImpl: typeof fetch,
  concurrency = 6,
): Promise<Map<string, DeezerAlbumPayload>> => {
  const map = new Map<string, DeezerAlbumPayload>();
  let index = 0;

  const worker = async () => {
    while (index < albumIds.length) {
      const current = albumIds[index++];
      if (!current) continue;
      try {
        const album = await fetchDeezerAlbumDetails(current, fetchImpl);
        if (album) map.set(current, album);
      } catch {
        // Ignore single album enrichment failure; track remains intact.
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, albumIds.length) }, () => worker()));
  return map;
};

export const fetchDeezerPlaylist = async (
  playlistId: string,
  options: PlaylistFetcherOptions = {},
): Promise<FetchedPlaylist> => {
  const maxTracks = options.maxTracks ?? 500;
  const fetchImpl = options.fetchImpl ?? fetch;

  const initialRes = await fetchImpl(`${DEEZER_API_BASE}/playlist/${encodeURIComponent(playlistId)}`);
  if (initialRes.status === 404) {
    throw new StreamingClientError("NOT_FOUND", `Deezer playlist ${playlistId} not found`, 404);
  }
  if (!initialRes.ok) {
    throw new StreamingClientError("UPSTREAM_ERROR", `Deezer API error (${initialRes.status})`, initialRes.status);
  }

  const playlist = (await initialRes.json()) as DeezerPlaylistPayload;
  if (playlist.error) {
    const code = playlist.error.code === 800 ? "NOT_FOUND" : playlist.error.code === 4 ? "RATE_LIMITED" : "UPSTREAM_ERROR";
    throw new StreamingClientError(code, playlist.error.message ?? "Deezer API error");
  }

  const collected: DeezerTrackPayload[] = [...(playlist.tracks?.data ?? [])];
  let nextUrl = playlist.tracks?.next;

  while (nextUrl && collected.length < maxTracks) {
    const pageRes = await fetchImpl(nextUrl);
    if (!pageRes.ok) break;
    const page = (await pageRes.json()) as { data?: DeezerTrackPayload[]; next?: string };
    const items = page.data ?? [];
    if (items.length === 0) break;
    collected.push(...items);
    nextUrl = page.next;
  }

  const sliced = collected.slice(0, maxTracks);
  const totalPlaylistTracks = playlist.nb_tracks ?? collected.length;
  const truncated = totalPlaylistTracks > sliced.length;

  const uniqueAlbumIds = [...new Set(sliced.map(t => (t.album?.id ? String(t.album.id) : "")).filter(Boolean))];
  const albumDetailsMap = await enrichAlbumsWithConcurrency(uniqueAlbumIds, fetchImpl);

  const tracks: PlaylistTrack[] = sliced.map(t => {
    const albumId = t.album?.id ? String(t.album.id) : undefined;
    const albumDetail = albumId ? albumDetailsMap.get(albumId) : undefined;
    const artistName = t.artist?.name ?? "Unknown Artist";

    return {
      providerTrackId: String(t.id),
      title: t.title,
      artist: artistName,
      artists: [artistName],
      albumId,
      albumTitle: t.album?.title ?? albumDetail?.title ?? "Unknown Album",
      albumType: albumDetail?.record_type,
      upc: albumDetail?.upc || undefined,
      isrc: t.isrc || undefined,
      releaseYear: extractYear(albumDetail?.release_date),
      coverUrl: t.album?.cover_medium ?? albumDetail?.cover_medium,
    };
  });

  return {
    platform: "deezer",
    playlistId,
    title: playlist.title,
    coverUrl: playlist.picture_medium,
    totalPlaylistTracks,
    truncated,
    tracks,
    sourceMode: "official_api",
  };
};
