import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchDeezerPlaylist,
  fetchGenapireGenres,
  fetchPublicPlaylist,
  fetchSpotifyPlaylist,
  fetchTidalPlaylist,
  lookupMusicaTrackMapping,
  resetSpotifyTokenCache,
  resetTidalTokenCache,
  StreamingClientError,
} from "../index";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("streaming-clients", () => {
  beforeEach(() => {
    resetSpotifyTokenCache();
    resetTidalTokenCache();
  });

  it("fetches Deezer playlist and enriches UPC from /album/:id", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/playlist/908622995")) {
        return jsonResponse({
          id: 908622995,
          title: "Test Deezer",
          nb_tracks: 1,
          picture_medium: "https://img/pl.jpg",
          tracks: {
            data: [
              {
                id: 111,
                title: "Time",
                isrc: "GBN9Y1100076",
                artist: { name: "Pink Floyd" },
                album: { id: 222, title: "The Dark Side of the Moon", cover_medium: "https://img/alb.jpg" },
              },
            ],
          },
        });
      }
      if (url.includes("/album/222")) {
        return jsonResponse({
          id: 222,
          upc: "5099902987620",
          record_type: "album",
          release_date: "1973-03-01",
        });
      }
      return jsonResponse({}, 404);
    });

    const playlist = await fetchDeezerPlaylist("908622995", { fetchImpl: mockFetch });
    expect(playlist.platform).toBe("deezer");
    expect(playlist.tracks).toHaveLength(1);
    expect(playlist.tracks[0]?.upc).toBe("5099902987620");
    expect(playlist.tracks[0]?.releaseYear).toBe(1973);
  });

  it("fetches Tidal v2 playlist with barcodeId and ISRC", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("auth.tidal.com")) {
        return jsonResponse({ access_token: "tidal-tok", expires_in: 3600 });
      }
      if (url.includes("/relationships/items")) {
        return jsonResponse({ data: [{ id: "tr1", type: "tracks" }] });
      }
      if (url.includes("/v2/playlists/")) {
        return jsonResponse({ data: { id: "pl1", type: "playlists", attributes: { name: "Tidal Mix", numberOfItems: 1 } } });
      }
      if (url.includes("/v2/tracks")) {
        return jsonResponse({
          data: [
            {
              id: "tr1",
              type: "tracks",
              attributes: { title: "Money", isrc: "GBN9Y1100078" },
              relationships: {
                artists: { data: [{ id: "ar1", type: "artists" }] },
                albums: { data: [{ id: "al1", type: "albums" }] },
              },
            },
          ],
          included: [
            { id: "ar1", type: "artists", attributes: { name: "Pink Floyd" } },
            { id: "al1", type: "albums", attributes: { title: "DSOTM", barcodeId: "5099902987620", releaseDate: "1973-03-01", type: "ALBUM" } },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    const playlist = await fetchTidalPlaylist("pl1", { clientId: "id", clientSecret: "sec" }, { fetchImpl: mockFetch });
    expect(playlist.tracks[0]?.upc).toBe("5099902987620");
    expect(playlist.tracks[0]?.isrc).toBe("GBN9Y1100078");
  });

  it("falls back to Spotify Pathfinder when official API returns 404 (editorial playlist)", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("accounts.spotify.com/api/token")) {
        return jsonResponse({ access_token: "sp-app-tok", expires_in: 3600 });
      }
      if (url.includes("api.spotify.com/v1/playlists/")) {
        return jsonResponse({ error: { status: 404, message: "Not found" } }, 404);
      }
      if (url.includes("open.spotify.com/api/token")) {
        return jsonResponse({ accessToken: "sp-web-tok" });
      }
      if (url.includes("open.spotify.com/oembed")) {
        return jsonResponse({ title: "Editorial Playlist", thumbnail_url: "https://img/cover.jpg" });
      }
      if (url.includes("clienttoken.spotify.com")) {
        return jsonResponse({ granted_token: { token: "sp-client-tok" } });
      }
      if (url.includes("pathfinder/v2/query")) {
        return jsonResponse({
          data: {
            playlistV2: {
              name: "Editorial Playlist",
              content: {
                totalCount: 1,
                items: [
                  {
                    itemV2: {
                      data: {
                        __typename: "Track",
                        uri: "spotify:track:abc123",
                        name: "Echoes",
                        albumOfTrack: { uri: "spotify:album:alb1", name: "Meddle" },
                        artists: { items: [{ profile: { name: "Pink Floyd" } }] },
                      },
                    },
                  },
                ],
              },
            },
          },
        });
      }
      return jsonResponse({}, 404);
    });

    const playlist = await fetchSpotifyPlaylist("37i9dQZF1DXc", { clientId: "id", clientSecret: "sec" }, { fetchImpl: mockFetch });
    expect(playlist.sourceMode).toBe("web_pathfinder");
    expect(playlist.title).toBe("Editorial Playlist");
    expect(playlist.tracks[0]?.providerTrackId).toBe("abc123");
  });

  it("returns APPLE_MUSIC_NOT_CONFIGURED when Apple Music feature flag is off", async () => {
    await expect(
      fetchPublicPlaylist("https://music.apple.com/pl/playlist/test/pl.u-12345", { appleMusicEnabled: false }),
    ).rejects.toMatchObject({ code: "APPLE_MUSIC_NOT_CONFIGURED" } satisfies Partial<StreamingClientError>);
  });

  it("queries api-musica.mobulum.com and genapire.mobulum.com with fallback", async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("api-musica.mobulum.com")) {
        return jsonResponse({ id: "abc", providers: { spotifyTrackId: "abc", deezerTrackId: "999" } });
      }
      if (url.includes("/albums/")) {
        return jsonResponse({}, 404);
      }
      if (url.includes("genapire.mobulum.com/artists/Pink%20Floyd.json")) {
        return jsonResponse({ genres: ["Progressive Rock", "Psychedelic Rock"] });
      }
      return jsonResponse({}, 404);
    });

    const mapping = await lookupMusicaTrackMapping("spotify", "abc", { fetchImpl: mockFetch });
    expect(mapping?.deezerTrackId).toBe("999");

    const genres = await fetchGenapireGenres("Pink Floyd", "Unknown Album", { fetchImpl: mockFetch });
    expect(genres).toEqual({ genres: ["progressive rock", "psychedelic rock"], level: "artist" });
  });
});
