import type { PlaylistTrack } from "@musica2cd/shared";
import { chunkArray, extractYear, StreamingClientError, type FetchedPlaylist, type PlaylistFetcherOptions } from "./types.js";

interface TidalAuthConfig {
  clientId?: string;
  clientSecret?: string;
}

interface TidalJsonApiResource {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: Array<{ id: string; type: string }> | { id: string; type: string } }>;
}

const TIDAL_AUTH_URL = "https://auth.tidal.com/v1/oauth2/token";
const TIDAL_API_BASE = "https://openapi.tidal.com/v2";

let cachedToken: { value: string; expiresAt: number } | null = null;

const getTidalAccessToken = async (auth: TidalAuthConfig, fetchImpl: typeof fetch): Promise<string> => {
  if (!auth.clientId || !auth.clientSecret) {
    throw new StreamingClientError("CREDENTIALS_MISSING", "TIDAL_CLIENT_ID and TIDAL_CLIENT_SECRET are required");
  }
  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) {
    return cachedToken.value;
  }

  const basic = Buffer.from(`${auth.clientId}:${auth.clientSecret}`).toString("base64");
  const res = await fetchImpl(TIDAL_AUTH_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });

  if (!res.ok) {
    throw new StreamingClientError("UPSTREAM_ERROR", `Tidal auth failed (${res.status})`, res.status);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return cachedToken.value;
};

const indexIncluded = (included: TidalJsonApiResource[] = []): Map<string, TidalJsonApiResource> => {
  const map = new Map<string, TidalJsonApiResource>();
  for (const res of included) {
    map.set(`${res.type}:${res.id}`, res);
  }
  return map;
};

const extractCoverUrl = (attributes?: Record<string, unknown>): string | undefined => {
  const links = attributes?.imageLinks;
  if (!Array.isArray(links) || links.length === 0) return undefined;
  const first = links.find(l => typeof l === "object" && l !== null && "href" in l) as { href?: string } | undefined;
  return first?.href;
};

export const fetchTidalPlaylist = async (
  playlistId: string,
  auth: TidalAuthConfig,
  options: PlaylistFetcherOptions = {},
): Promise<FetchedPlaylist> => {
  const maxTracks = options.maxTracks ?? 500;
  const fetchImpl = options.fetchImpl ?? fetch;
  const token = await getTidalAccessToken(auth, fetchImpl);
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.api+json",
  };

  // Fetch playlist metadata
  const metaRes = await fetchImpl(`${TIDAL_API_BASE}/playlists/${encodeURIComponent(playlistId)}?countryCode=US`, { headers });
  if (metaRes.status === 404) {
    throw new StreamingClientError("NOT_FOUND", `Tidal playlist ${playlistId} not found`, 404);
  }
  if (!metaRes.ok) {
    throw new StreamingClientError("UPSTREAM_ERROR", `Tidal API error (${metaRes.status})`, metaRes.status);
  }
  const metaJson = (await metaRes.json()) as { data?: TidalJsonApiResource };
  const playlistTitle = String(metaJson.data?.attributes?.name ?? "Tidal Playlist");
  const totalFromMeta = Number(metaJson.data?.attributes?.numberOfItems ?? 0);
  const coverUrl = extractCoverUrl(metaJson.data?.attributes);

  // Page through track IDs in playlist
  const trackIds: string[] = [];
  let cursor: string | undefined;

  while (trackIds.length < maxTracks) {
    const url = new URL(`${TIDAL_API_BASE}/playlists/${encodeURIComponent(playlistId)}/relationships/items`);
    url.searchParams.set("countryCode", "US");
    if (cursor) url.searchParams.set("page[cursor]", cursor);

    const res = await fetchImpl(url.toString(), { headers });
    if (!res.ok) break;
    const body = (await res.json()) as {
      data?: Array<{ id: string; type: string }>;
      links?: { next?: string };
    };
    const items = (body.data ?? []).filter(item => item.type === "tracks");
    for (const item of items) {
      if (trackIds.length < maxTracks) trackIds.push(item.id);
    }
    const nextLink = body.links?.next;
    const cursorMatch = nextLink?.match(/page%5Bcursor%5D=([^&]+)/i) ?? nextLink?.match(/page\[cursor\]=([^&]+)/i);
    cursor = cursorMatch?.[1] ? decodeURIComponent(cursorMatch[1]) : undefined;
    if (!cursor || items.length === 0) break;
  }

  // Batch fetch tracks with artists & albums included (max 20 IDs per request)
  const tracks: PlaylistTrack[] = [];
  for (const batch of chunkArray(trackIds, 20)) {
    const url = new URL(`${TIDAL_API_BASE}/tracks`);
    url.searchParams.set("countryCode", "US");
    url.searchParams.set("filter[id]", batch.join(","));
    url.searchParams.set("include", "artists,albums");

    const res = await fetchImpl(url.toString(), { headers });
    if (!res.ok) continue;
    const body = (await res.json()) as {
      data?: TidalJsonApiResource[];
      included?: TidalJsonApiResource[];
    };
    const includedMap = indexIncluded(body.included);

    for (const track of body.data ?? []) {
      const attrs = track.attributes ?? {};
      const artistRefs = track.relationships?.artists?.data;
      const artistList = (Array.isArray(artistRefs) ? artistRefs : artistRefs ? [artistRefs] : [])
        .map(ref => String(includedMap.get(`${ref.type}:${ref.id}`)?.attributes?.name ?? ""))
        .filter(Boolean);

      const albumRefs = track.relationships?.albums?.data;
      const albumRef = Array.isArray(albumRefs) ? albumRefs[0] : albumRefs;
      const albumResource = albumRef ? includedMap.get(`${albumRef.type}:${albumRef.id}`) : undefined;
      const albumAttrs = albumResource?.attributes;

      tracks.push({
        providerTrackId: track.id,
        title: String(attrs.title ?? "Unknown Title"),
        artist: artistList[0] ?? "Unknown Artist",
        artists: artistList,
        albumId: albumResource?.id,
        albumTitle: String(albumAttrs?.title ?? "Unknown Album"),
        albumType: albumAttrs?.type ? String(albumAttrs.type).toLowerCase() : undefined,
        upc: albumAttrs?.barcodeId ? String(albumAttrs.barcodeId) : undefined,
        isrc: attrs.isrc ? String(attrs.isrc) : undefined,
        releaseYear: extractYear(albumAttrs?.releaseDate ? String(albumAttrs.releaseDate) : undefined),
        coverUrl: extractCoverUrl(albumAttrs),
      });
    }
  }

  const totalPlaylistTracks = Math.max(totalFromMeta, trackIds.length);
  return {
    platform: "tidal",
    playlistId,
    title: playlistTitle,
    coverUrl,
    totalPlaylistTracks,
    truncated: totalPlaylistTracks > maxTracks,
    tracks,
    sourceMode: "official_api",
  };
};

export const resetTidalTokenCache = (): void => {
  cachedToken = null;
};
