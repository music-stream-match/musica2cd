const DEFAULT_GENAPIRE_BASE_URL = "https://genapire.mobulum.com";

export interface GenapireGenreResult {
  genres: string[];
  level: "album" | "artist" | "none";
}

const fetchGenresJson = async (url: string, fetchImpl: typeof fetch): Promise<string[] | null> => {
  const res = await fetchImpl(url);
  if (res.status === 404 || !res.ok) return null;
  const data = (await res.json()) as { genres?: unknown };
  if (!Array.isArray(data.genres)) return null;
  const cleaned = data.genres
    .filter((g): g is string => typeof g === "string")
    .map(g => g.trim().toLowerCase())
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : null;
};

/**
 * Queries genapire.mobulum.com for album genres first, falling back to artist genres.
 */
export const fetchGenapireGenres = async (
  artist: string,
  album: string,
  options: { baseUrl?: string; fetchImpl?: typeof fetch } = {},
): Promise<GenapireGenreResult> => {
  const baseUrl = (options.baseUrl ?? DEFAULT_GENAPIRE_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const albumUrl = `${baseUrl}/artists/${encodeURIComponent(artist)}/albums/${encodeURIComponent(album)}.json`;
    const albumGenres = await fetchGenresJson(albumUrl, fetchImpl);
    if (albumGenres) {
      return { genres: albumGenres.slice(0, 6), level: "album" };
    }

    const artistUrl = `${baseUrl}/artists/${encodeURIComponent(artist)}.json`;
    const artistGenres = await fetchGenresJson(artistUrl, fetchImpl);
    if (artistGenres) {
      return { genres: artistGenres.slice(0, 6), level: "artist" };
    }
  } catch {
    // Graceful degradation when genapire is unreachable.
  }

  return { genres: [], level: "none" };
};
