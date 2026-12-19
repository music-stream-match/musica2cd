import type { StreamingPlatform } from "./schemas/domain.js";

export interface ParsedPlaylistUrl {
  platform: StreamingPlatform;
  playlistId: string;
  normalizedUrl: string;
  storefront?: string;
}

const SPOTIFY_URI_RE = /^spotify:playlist:([A-Za-z0-9]{10,40})$/i;
const SPOTIFY_PATH_RE = /\/playlist\/([A-Za-z0-9]{10,40})(?:\/|$)/;
const TIDAL_PATH_RE = /\/(?:browse\/)?playlist\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;
const DEEZER_PATH_RE = /\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?playlist\/(\d{4,20})(?:\/|$)/i;
const APPLE_PATH_RE = /^\/([a-z]{2})\/playlist\/[^/]+\/(pl\.[A-Za-z0-9-]+)(?:\/|$)/i;

export const parsePlaylistUrl = (input: string): ParsedPlaylistUrl | null => {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const spotifyUri = trimmed.match(SPOTIFY_URI_RE);
  if (spotifyUri?.[1]) {
    const id = spotifyUri[1];
    return {
      platform: "spotify",
      playlistId: id,
      normalizedUrl: `https://open.spotify.com/playlist/${id}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");

  if (host === "open.spotify.com") {
    const match = parsed.pathname.match(SPOTIFY_PATH_RE);
    if (match?.[1]) {
      return {
        platform: "spotify",
        playlistId: match[1],
        normalizedUrl: `https://open.spotify.com/playlist/${match[1]}`,
      };
    }
    return null;
  }

  if (host === "tidal.com" || host === "listen.tidal.com") {
    const match = parsed.pathname.match(TIDAL_PATH_RE);
    if (match?.[1]) {
      const id = match[1].toLowerCase();
      return {
        platform: "tidal",
        playlistId: id,
        normalizedUrl: `https://tidal.com/browse/playlist/${id}`,
      };
    }
    return null;
  }

  if (host === "deezer.com") {
    const match = parsed.pathname.match(DEEZER_PATH_RE);
    if (match?.[1]) {
      return {
        platform: "deezer",
        playlistId: match[1],
        normalizedUrl: `https://www.deezer.com/playlist/${match[1]}`,
      };
    }
    return null;
  }

  if (host === "music.apple.com") {
    const match = parsed.pathname.match(APPLE_PATH_RE);
    if (match?.[1] && match[2]) {
      const storefront = match[1].toLowerCase();
      const id = match[2];
      return {
        platform: "apple",
        playlistId: id,
        storefront,
        normalizedUrl: `https://music.apple.com/${storefront}/playlist/playlist/${id}`,
      };
    }
    return null;
  }

  return null;
};

export const detectPlatformFromUrl = (input: string): StreamingPlatform | null => parsePlaylistUrl(input)?.platform ?? null;
