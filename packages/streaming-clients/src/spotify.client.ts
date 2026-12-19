import type { PlaylistTrack } from "@musica2cd/shared";
import { chunkArray, extractYear, StreamingClientError, type FetchedPlaylist, type PlaylistFetcherOptions } from "./types.js";

export interface SpotifyAuthConfig {
  clientId?: string;
  clientSecret?: string;
  pathfinderHash?: string;
}

interface SpotifyApiTrack {
  id: string;
  name: string;
  artists: Array<{ id: string; name: string }>;
  external_ids?: { isrc?: string };
  album: {
    id: string;
    name: string;
    album_type?: string;
    release_date?: string;
    images?: Array<{ url: string }>;
  };
}

const DEFAULT_PATHFINDER_HASH = "a65e12194ed5fc443a1cdebed5fabe33ca5b07b987185d63c72483867ad13cb4";
const WEB_USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

let cachedAppToken: { value: string; expiresAt: number } | null = null;

const getSpotifyAppToken = async (auth: SpotifyAuthConfig, fetchImpl: typeof fetch): Promise<string> => {
  if (!auth.clientId || !auth.clientSecret) {
    throw new StreamingClientError("CREDENTIALS_MISSING", "SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are required");
  }
  if (cachedAppToken && cachedAppToken.expiresAt > Date.now() + 30_000) {
    return cachedAppToken.value;
  }

  const basic = Buffer.from(`${auth.clientId}:${auth.clientSecret}`).toString("base64");
  const res = await fetchImpl("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    throw new StreamingClientError("UPSTREAM_ERROR", `Spotify auth failed (${res.status})`, res.status);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedAppToken = {
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return cachedAppToken.value;
};

const fetchSpotifyOfficialPlaylist = async (
  playlistId: string,
  auth: SpotifyAuthConfig,
  maxTracks: number,
  fetchImpl: typeof fetch,
): Promise<FetchedPlaylist> => {
  const token = await getSpotifyAppToken(auth, fetchImpl);
  const headers = { Authorization: `Bearer ${token}` };

  const metaRes = await fetchImpl(
    `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}?fields=name,images,tracks.total`,
    { headers },
  );
  if (metaRes.status === 404 || metaRes.status === 403) {
    throw new StreamingClientError(
      metaRes.status === 404 ? "NOT_FOUND" : "FORBIDDEN",
      `Spotify playlist ${playlistId} unavailable via official API (${metaRes.status})`,
      metaRes.status,
    );
  }
  if (!metaRes.ok) {
    throw new StreamingClientError("UPSTREAM_ERROR", `Spotify API error (${metaRes.status})`, metaRes.status);
  }

  const meta = (await metaRes.json()) as {
    name?: string;
    images?: Array<{ url: string }>;
    tracks?: { total?: number };
  };

  const collected: SpotifyApiTrack[] = [];
  let offset = 0;
  const pageSize = 100;
  let totalPlaylistTracks = meta.tracks?.total ?? 0;

  while (collected.length < maxTracks) {
    const url = new URL(`https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/tracks`);
    url.searchParams.set("limit", String(Math.min(pageSize, maxTracks - collected.length)));
    url.searchParams.set("offset", String(offset));
    url.searchParams.set(
      "fields",
      "total,items(track(id,name,external_ids(isrc),artists(id,name),album(id,name,album_type,release_date,images)))",
    );

    const res = await fetchImpl(url.toString(), { headers });
    if (!res.ok) break;
    const body = (await res.json()) as { total?: number; items?: Array<{ track?: SpotifyApiTrack | null }> };
    if (typeof body.total === "number") totalPlaylistTracks = body.total;

    const items = body.items ?? [];
    if (items.length === 0) break;

    for (const item of items) {
      if (item.track?.id && item.track.album?.id) {
        collected.push(item.track);
      }
    }
    offset += items.length;
    if (offset >= totalPlaylistTracks) break;
  }

  // Batch fetch UPC codes from /v1/albums?ids=... (max 20 per request)
  const uniqueAlbumIds = [...new Set(collected.map(t => t.album.id))];
  const albumUpcMap = new Map<string, string>();

  for (const batch of chunkArray(uniqueAlbumIds, 20)) {
    const res = await fetchImpl(`https://api.spotify.com/v1/albums?ids=${batch.join(",")}`, { headers });
    if (!res.ok) continue;
    const data = (await res.json()) as { albums?: Array<{ id: string; external_ids?: { upc?: string; ean?: string } } | null> };
    for (const album of data.albums ?? []) {
      const code = album?.external_ids?.upc ?? album?.external_ids?.ean;
      if (album?.id && code) albumUpcMap.set(album.id, code);
    }
  }

  const tracks: PlaylistTrack[] = collected.slice(0, maxTracks).map(t => ({
    providerTrackId: t.id,
    title: t.name,
    artist: t.artists[0]?.name ?? "Unknown Artist",
    artists: t.artists.map(a => a.name),
    albumId: t.album.id,
    albumTitle: t.album.name,
    albumType: t.album.album_type,
    upc: albumUpcMap.get(t.album.id),
    isrc: t.external_ids?.isrc,
    releaseYear: extractYear(t.album.release_date),
    coverUrl: t.album.images?.[0]?.url,
  }));

  return {
    platform: "spotify",
    playlistId,
    title: meta.name ?? "Spotify Playlist",
    coverUrl: meta.images?.[0]?.url,
    totalPlaylistTracks: Math.max(totalPlaylistTracks, tracks.length),
    truncated: totalPlaylistTracks > maxTracks,
    tracks,
    sourceMode: "official_api",
  };
};

/**
 * Fallback for Spotify editorial playlists (e.g., 37i9dQZF1...) that return 404/403 on Client Credentials API.
 * Mirrors the web Pathfinder pattern used in radiomore's @radiomore/spotify library.
 */
const fetchSpotifyPathfinderPlaylist = async (
  playlistId: string,
  hash: string,
  maxTracks: number,
  fetchImpl: typeof fetch,
): Promise<FetchedPlaylist> => {
  const tokenRes = await fetchImpl(
    "https://open.spotify.com/get_access_token?reason=transport&productType=web_player",
    { headers: { "user-agent": WEB_USER_AGENT } },
  );
  if (!tokenRes.ok) {
    throw new StreamingClientError("UPSTREAM_ERROR", `Spotify web token failed (${tokenRes.status})`, tokenRes.status);
  }
  const tokenJson = (await tokenRes.json()) as { accessToken?: string };
  if (!tokenJson.accessToken) {
    throw new StreamingClientError("UPSTREAM_ERROR", "Spotify web token missing accessToken");
  }

  const clientTokenRes = await fetchImpl("https://clienttoken.spotify.com/v1/clienttoken", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_data: {
        client_version: "1.2.60.0",
        client_id: "d8a5ed958d274c2e8ee717e6a4b0971d",
        js_sdk_data: { device_brand: "unknown", device_model: "unknown", os: "macos", os_version: "unknown", device_id: "web", device_type: "computer" },
      },
    }),
  });
  const clientTokenJson = clientTokenRes.ok
    ? ((await clientTokenRes.json()) as { granted_token?: { token?: string } })
    : undefined;
  const clientToken = clientTokenJson?.granted_token?.token ?? "";

  const tracks: PlaylistTrack[] = [];
  let offset = 0;
  let totalCount = 0;
  let playlistName = "Spotify Playlist";
  let coverUrl: string | undefined;

  while (tracks.length < maxTracks) {
    const payload = {
      variables: {
        uri: `spotify:playlist:${playlistId}`,
        offset,
        limit: Math.min(100, maxTracks - tracks.length),
      },
      operationName: "fetchPlaylistContents",
      extensions: {
        persistedQuery: { version: 1, sha256Hash: hash },
      },
    };

    const res = await fetchImpl("https://api-partner.spotify.com/pathfinder/v2/query", {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${tokenJson.accessToken}`,
        "client-token": clientToken,
        "content-type": "application/json;charset=UTF-8",
        origin: "https://open.spotify.com",
        referer: "https://open.spotify.com/",
        "user-agent": WEB_USER_AGENT,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new StreamingClientError("UPSTREAM_ERROR", `Spotify Pathfinder error (${res.status})`, res.status);
    }

    const data = (await res.json()) as {
      data?: {
        playlistV2?: {
          name?: string;
          images?: { items?: Array<{ sources?: Array<{ url?: string }> }> };
          content?: {
            totalCount?: number;
            items?: Array<{
              itemV2?: {
                data?: {
                  __typename?: string;
                  uri?: string;
                  name?: string;
                  albumOfTrack?: {
                    uri?: string;
                    name?: string;
                    coverArt?: { sources?: Array<{ url?: string }> };
                  };
                  artists?: { items?: Array<{ profile?: { name?: string } }> };
                };
              };
            }>;
          };
        };
      };
    };

    const pl = data.data?.playlistV2;
    if (pl?.name) playlistName = pl.name;
    if (!coverUrl) coverUrl = pl?.images?.items?.[0]?.sources?.[0]?.url;

    const content = pl?.content;
    if (!content) break;
    totalCount = content.totalCount ?? totalCount;
    const items = content.items ?? [];
    if (items.length === 0) break;

    for (const item of items) {
      const td = item.itemV2?.data;
      if (td?.__typename !== "Track" || !td.uri || !td.name) continue;
      const artistNames = (td.artists?.items ?? []).map(a => a.profile?.name ?? "").filter(Boolean);
      tracks.push({
        providerTrackId: td.uri.replace("spotify:track:", ""),
        title: td.name,
        artist: artistNames[0] ?? "Unknown Artist",
        artists: artistNames,
        albumId: td.albumOfTrack?.uri?.replace("spotify:album:", ""),
        albumTitle: td.albumOfTrack?.name ?? "Unknown Album",
        coverUrl: td.albumOfTrack?.coverArt?.sources?.[0]?.url,
      });
    }

    offset += items.length;
    if (offset >= totalCount) break;
  }

  return {
    platform: "spotify",
    playlistId,
    title: playlistName,
    coverUrl,
    totalPlaylistTracks: Math.max(totalCount, tracks.length),
    truncated: totalCount > maxTracks,
    tracks: tracks.slice(0, maxTracks),
    sourceMode: "web_pathfinder",
  };
};

export const fetchSpotifyPlaylist = async (
  playlistId: string,
  auth: SpotifyAuthConfig,
  options: PlaylistFetcherOptions = {},
): Promise<FetchedPlaylist> => {
  const maxTracks = options.maxTracks ?? 500;
  const fetchImpl = options.fetchImpl ?? fetch;
  const hash = auth.pathfinderHash || DEFAULT_PATHFINDER_HASH;

  if (auth.clientId && auth.clientSecret) {
    try {
      return await fetchSpotifyOfficialPlaylist(playlistId, auth, maxTracks, fetchImpl);
    } catch (err) {
      if (err instanceof StreamingClientError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) {
        return fetchSpotifyPathfinderPlaylist(playlistId, hash, maxTracks, fetchImpl);
      }
      throw err;
    }
  }

  return fetchSpotifyPathfinderPlaylist(playlistId, hash, maxTracks, fetchImpl);
};

export const resetSpotifyTokenCache = (): void => {
  cachedAppToken = null;
};
