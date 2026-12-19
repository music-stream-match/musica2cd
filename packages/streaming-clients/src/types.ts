import type { PlaylistTrack, StreamingPlatform } from "@musica2cd/shared";

export interface FetchedPlaylist {
  platform: StreamingPlatform;
  playlistId: string;
  title: string;
  coverUrl?: string;
  totalPlaylistTracks: number;
  truncated: boolean;
  tracks: PlaylistTrack[];
  sourceMode: "official_api" | "web_pathfinder";
}

export interface PlaylistFetcherOptions {
  maxTracks?: number;
  fetchImpl?: typeof fetch;
}

export interface StreamingClientsConfig {
  spotifyClientId?: string;
  spotifyClientSecret?: string;
  spotifyPathfinderHash?: string;
  tidalClientId?: string;
  tidalClientSecret?: string;
  appleMusicEnabled?: boolean;
  appleMusicDeveloperToken?: string;
  musicaApiBaseUrl?: string;
  genapireBaseUrl?: string;
}

export type StreamingErrorCode =
  | "INVALID_URL"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "CREDENTIALS_MISSING"
  | "APPLE_MUSIC_NOT_CONFIGURED"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR";

export class StreamingClientError extends Error {
  public readonly code: StreamingErrorCode;
  public readonly status?: number;

  constructor(code: StreamingErrorCode, message: string, status?: number) {
    super(message);
    this.name = "StreamingClientError";
    this.code = code;
    this.status = status;
  }
}

export const extractYear = (dateStr?: string | null): number | undefined => {
  if (!dateStr) return undefined;
  const match = dateStr.match(/^(\d{4})/);
  if (!match?.[1]) return undefined;
  const year = Number.parseInt(match[1], 10);
  return year >= 1900 && year <= 2100 ? year : undefined;
};

export const chunkArray = <T>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};
