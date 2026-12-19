import { parsePlaylistUrl } from "@musica2cd/shared";
import { fetchAppleMusicPlaylist } from "./apple.client.js";
import { fetchDeezerPlaylist } from "./deezer.client.js";
import { fetchSpotifyPlaylist } from "./spotify.client.js";
import { fetchTidalPlaylist } from "./tidal.client.js";
import { StreamingClientError, type FetchedPlaylist, type PlaylistFetcherOptions, type StreamingClientsConfig } from "./types.js";

export const fetchPublicPlaylist = async (
  url: string,
  config: StreamingClientsConfig = {},
  options: PlaylistFetcherOptions = {},
): Promise<FetchedPlaylist> => {
  const parsed = parsePlaylistUrl(url);
  if (!parsed) {
    throw new StreamingClientError(
      "INVALID_URL",
      "Unsupported or invalid playlist URL. Supported: Spotify, Tidal, Deezer, Apple Music.",
      400,
    );
  }

  switch (parsed.platform) {
    case "deezer":
      return fetchDeezerPlaylist(parsed.playlistId, options);
    case "tidal":
      return fetchTidalPlaylist(
        parsed.playlistId,
        { clientId: config.tidalClientId, clientSecret: config.tidalClientSecret },
        options,
      );
    case "spotify":
      return fetchSpotifyPlaylist(
        parsed.playlistId,
        {
          clientId: config.spotifyClientId,
          clientSecret: config.spotifyClientSecret,
          pathfinderHash: config.spotifyPathfinderHash,
        },
        options,
      );
    case "apple":
      return fetchAppleMusicPlaylist(
        parsed.playlistId,
        parsed.storefront ?? "us",
        {
          enabled: config.appleMusicEnabled,
          developerToken: config.appleMusicDeveloperToken,
        },
        options,
      );
  }
};
