import type { PlaylistTrack } from "@musica2cd/shared";
import { chunkArray, extractYear, StreamingClientError, type FetchedPlaylist, type PlaylistFetcherOptions } from "./types.js";

export interface AppleMusicAuthConfig {
  enabled?: boolean;
  developerToken?: string;
}

interface AppleTrackResource {
  id: string;
  attributes?: {
    name?: string;
    artistName?: string;
    albumName?: string;
    isrc?: string;
    releaseDate?: string;
    artwork?: { url?: string };
  };
  relationships?: {
    albums?: { data?: Array<{ id: string }> };
  };
}

const formatArtworkUrl = (template?: string): string | undefined => {
  if (!template) return undefined;
  return template.replace("{w}", "300").replace("{h}", "300");
};

export const fetchAppleMusicPlaylist = async (
  playlistId: string,
  storefront: string,
  auth: AppleMusicAuthConfig,
  options: PlaylistFetcherOptions = {},
): Promise<FetchedPlaylist> => {
  if (!auth.enabled || !auth.developerToken) {
    throw new StreamingClientError(
      "APPLE_MUSIC_NOT_CONFIGURED",
      "Apple Music integration is disabled until APPLE_MUSIC_ENABLED=true and APPLE_MUSIC_DEVELOPER_TOKEN are set",
      501,
    );
  }

  const maxTracks = options.maxTracks ?? 500;
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers = { Authorization: `Bearer ${auth.developerToken}` };

  const res = await fetchImpl(
    `https://api.music.apple.com/v1/catalog/${encodeURIComponent(storefront)}/playlists/${encodeURIComponent(playlistId)}?include=tracks`,
    { headers },
  );

  if (res.status === 404) {
    throw new StreamingClientError("NOT_FOUND", `Apple Music playlist ${playlistId} not found`, 404);
  }
  if (!res.ok) {
    throw new StreamingClientError("UPSTREAM_ERROR", `Apple Music API error (${res.status})`, res.status);
  }

  const body = (await res.json()) as {
    data?: Array<{
      attributes?: { name?: string; artwork?: { url?: string } };
      relationships?: { tracks?: { data?: AppleTrackResource[]; next?: string } };
    }>;
  };

  const playlist = body.data?.[0];
  const collected: AppleTrackResource[] = [...(playlist?.relationships?.tracks?.data ?? [])];
  let nextPath = playlist?.relationships?.tracks?.next;

  while (nextPath && collected.length < maxTracks) {
    const nextRes = await fetchImpl(`https://api.music.apple.com${nextPath}`, { headers });
    if (!nextRes.ok) break;
    const nextBody = (await nextRes.json()) as { data?: AppleTrackResource[]; next?: string };
    const items = nextBody.data ?? [];
    if (items.length === 0) break;
    collected.push(...items);
    nextPath = nextBody.next;
  }

  const sliced = collected.slice(0, maxTracks);
  const albumIds = [...new Set(sliced.map(t => t.relationships?.albums?.data?.[0]?.id ?? "").filter(Boolean))];
  const albumMeta = new Map<string, { upc?: string; isSingle?: boolean; releaseYear?: number }>();

  for (const batch of chunkArray(albumIds, 100)) {
    const albRes = await fetchImpl(
      `https://api.music.apple.com/v1/catalog/${encodeURIComponent(storefront)}/albums?ids=${batch.join(",")}`,
      { headers },
    );
    if (!albRes.ok) continue;
    const albBody = (await albRes.json()) as {
      data?: Array<{ id: string; attributes?: { upc?: string; isSingle?: boolean; releaseDate?: string } }>;
    };
    for (const album of albBody.data ?? []) {
      albumMeta.set(album.id, {
        upc: album.attributes?.upc,
        isSingle: album.attributes?.isSingle,
        releaseYear: extractYear(album.attributes?.releaseDate),
      });
    }
  }

  const tracks: PlaylistTrack[] = sliced.map(t => {
    const albumId = t.relationships?.albums?.data?.[0]?.id;
    const meta = albumId ? albumMeta.get(albumId) : undefined;
    const artist = t.attributes?.artistName ?? "Unknown Artist";

    return {
      providerTrackId: t.id,
      title: t.attributes?.name ?? "Unknown Title",
      artist,
      artists: [artist],
      albumId,
      albumTitle: t.attributes?.albumName ?? "Unknown Album",
      albumType: meta?.isSingle ? "single" : undefined,
      upc: meta?.upc,
      isrc: t.attributes?.isrc,
      releaseYear: meta?.releaseYear ?? extractYear(t.attributes?.releaseDate),
      coverUrl: formatArtworkUrl(t.attributes?.artwork?.url),
    };
  });

  return {
    platform: "apple",
    playlistId,
    title: playlist?.attributes?.name ?? "Apple Music Playlist",
    coverUrl: formatArtworkUrl(playlist?.attributes?.artwork?.url),
    totalPlaylistTracks: collected.length,
    truncated: collected.length > maxTracks,
    tracks,
    sourceMode: "official_api",
  };
};
