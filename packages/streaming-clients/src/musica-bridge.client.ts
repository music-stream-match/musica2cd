import type { StreamingPlatform } from "@musica2cd/shared";

export interface MusicaTrackMapping {
  deezerTrackId?: string;
  tidalTrackId?: string;
  spotifyTrackId?: string;
  appleTrackId?: string;
}

const DEFAULT_BASE_URL = "https://api-musica.mobulum.com";

/**
 * Fetches cross-platform track ID mapping from the static api-musica.mobulum.com API (2.09M+ tracks).
 * Used primarily to recover Deezer/Tidal IDs (and thus UPC/ISRC) for Spotify Pathfinder fallback tracks.
 */
export const lookupMusicaTrackMapping = async (
  provider: StreamingPlatform,
  trackId: string,
  options: { baseUrl?: string; fetchImpl?: typeof fetch } = {},
): Promise<MusicaTrackMapping | null> => {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  const res = await fetchImpl(`${baseUrl}/api/providers/${provider}/tracks/${encodeURIComponent(trackId)}.json`);
  if (res.status === 404 || !res.ok) return null;

  const body = (await res.json()) as { providers?: MusicaTrackMapping };
  return body.providers ?? null;
};
