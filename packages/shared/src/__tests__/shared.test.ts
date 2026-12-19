import { describe, expect, it } from "vitest";
import {
  classifyCdFormat,
  computeSimilarity,
  groupTracksByAlbum,
  normalizeBarcode,
  normalizeText,
  parsePlaylistUrl,
  rankCdEditions,
  splitArtistsWithWhitelist,
  stripAlbumEditionSuffix,
  type CdEdition,
} from "../index";

describe("parsePlaylistUrl", () => {
  it("parses Spotify URL and URI", () => {
    expect(parsePlaylistUrl("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc")).toEqual({
      platform: "spotify",
      playlistId: "37i9dQZF1DXcBWIGoYBM5M",
      normalizedUrl: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
    });

    expect(parsePlaylistUrl("spotify:playlist:1xcrsgU7Su44sUzrrWxMs9")).toEqual({
      platform: "spotify",
      playlistId: "1xcrsgU7Su44sUzrrWxMs9",
      normalizedUrl: "https://open.spotify.com/playlist/1xcrsgU7Su44sUzrrWxMs9",
    });
  });

  it("parses Tidal, Deezer, and Apple Music URLs", () => {
    expect(parsePlaylistUrl("https://tidal.com/browse/playlist/f2c7b1e0-1234-4a5b-8c9d-0123456789ab")).toEqual({
      platform: "tidal",
      playlistId: "f2c7b1e0-1234-4a5b-8c9d-0123456789ab",
      normalizedUrl: "https://tidal.com/browse/playlist/f2c7b1e0-1234-4a5b-8c9d-0123456789ab",
    });

    expect(parsePlaylistUrl("https://www.deezer.com/pl/playlist/908622995")).toEqual({
      platform: "deezer",
      playlistId: "908622995",
      normalizedUrl: "https://www.deezer.com/playlist/908622995",
    });

    expect(parsePlaylistUrl("https://music.apple.com/pl/playlist/test-list/pl.u-abc123XYZ")).toEqual({
      platform: "apple",
      playlistId: "pl.u-abc123XYZ",
      storefront: "pl",
      normalizedUrl: "https://music.apple.com/pl/playlist/playlist/pl.u-abc123XYZ",
    });
  });

  it("rejects invalid URLs", () => {
    expect(parsePlaylistUrl("https://example.com/playlist/123")).toBeNull();
    expect(parsePlaylistUrl("not a url")).toBeNull();
  });
});

describe("normalization", () => {
  it("normalizes Polish diacritics and punctuation", () => {
    expect(normalizeText("Łódź & Kraków!")).toBe("lodz and krakow");
  });

  it("strips streaming edition suffixes while detecting singles", () => {
    expect(stripAlbumEditionSuffix("The Dark Side of the Moon (Remastered 2011)")).toEqual({
      cleanTitle: "The Dark Side of the Moon",
      isSingleOrEp: false,
      removedSuffixes: ["(Remastered 2011)"],
    });

    const single = stripAlbumEditionSuffix("Midnight Pulse - Single", "single");
    expect(single.cleanTitle).toBe("Midnight Pulse");
    expect(single.isSingleOrEp).toBe(true);
  });

  it("respects composite artists whitelist", () => {
    expect(splitArtistsWithWhitelist("Earth, Wind & Fire")).toEqual(["Earth, Wind & Fire"]);
    expect(splitArtistsWithWhitelist("Simon & Garfunkel")).toEqual(["Simon & Garfunkel"]);
    expect(splitArtistsWithWhitelist("Artist One, Artist Two")).toEqual(["Artist One", "Artist Two"]);
  });

  it("computes similarity accurately", () => {
    expect(computeSimilarity("The Dark Side of the Moon", "Dark Side of the Moon")).toBeGreaterThan(0.85);
    expect(computeSimilarity("Now That's What I Call Music! 99", "The Dark Side of the Moon")).toBeLessThan(0.4);
  });
});

describe("groupTracksByAlbum", () => {
  it("groups tracks strictly 1:1 by album and merges regional duplicates", () => {
    const groups = groupTracksByAlbum([
      {
        providerTrackId: "t1",
        title: "Time",
        artist: "Pink Floyd",
        albumId: "a1",
        albumTitle: "The Dark Side of the Moon",
        upc: "5099902987620",
        isrc: "GBN9Y1100076",
      },
      {
        providerTrackId: "t2",
        title: "Money",
        artist: "Pink Floyd",
        albumId: "a1",
        albumTitle: "The Dark Side of the Moon",
        isrc: "GBN9Y1100078",
      },
      {
        providerTrackId: "t3",
        title: "Single Track",
        artist: "New Artist",
        albumId: "s1",
        albumTitle: "Single Track - Single",
        albumType: "single",
      },
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0]?.playlistTracks).toHaveLength(2);
    expect(groups[0]?.upc).toBe("5099902987620");
    expect(groups[1]?.isSingleOrEp).toBe(true);
  });
});

describe("cd-ranking", () => {
  it("classifies standard and audiophile formats and rejects CD-R / Digital / Vinyl", () => {
    expect(classifyCdFormat("CD")).toBe("standard");
    expect(classifyCdFormat("Enhanced CD")).toBe("standard");
    expect(classifyCdFormat("Hybrid SACD")).toBe("audiophile");
    expect(classifyCdFormat("SHM-CD")).toBe("audiophile");
    expect(classifyCdFormat("HDCD")).toBe("audiophile");
    expect(classifyCdFormat("CD-R")).toBeNull();
    expect(classifyCdFormat("Digital Media")).toBeNull();
    expect(classifyCdFormat("12\" Vinyl")).toBeNull();
  });

  it("normalizes UPC-12 and EAN-13 barcode variants", () => {
    expect(normalizeBarcode("094638246824")).toEqual(["094638246824", "0094638246824"]);
    expect(normalizeBarcode("0094638246824")).toEqual(["0094638246824", "094638246824"]);
    expect(normalizeBarcode("5099902987620")).toEqual(["5099902987620"]);
    expect(normalizeBarcode("abc")).toEqual([]);
  });

  it("selects canonical EU/standard CD over audiophile or missing-barcode release", () => {
    const editions: CdEdition[] = [
      {
        source: "musicbrainz",
        mbid: "jp-sacd",
        title: "Album",
        format: "SHM-SACD",
        cdTier: "audiophile",
        discCount: 1,
        country: "JP",
        year: 2020,
        label: "Universal",
        catalogNumber: "UIGY-1",
        barcode: "4988031123456",
        trackCount: 10,
        referenceUrl: "https://musicbrainz.org/release/jp-sacd",
      },
      {
        source: "musicbrainz",
        mbid: "eu-cd",
        title: "Album",
        format: "CD",
        cdTier: "standard",
        discCount: 1,
        country: "XE",
        year: 1995,
        label: "EMI",
        catalogNumber: "7243 8 12345 2",
        barcode: "0724381234525",
        trackCount: 10,
        referenceUrl: "https://musicbrainz.org/release/eu-cd",
      },
    ];

    const ranked = rankCdEditions(editions, 2);
    expect(ranked.canonical?.mbid).toBe("eu-cd");
    expect(ranked.sorted).toHaveLength(2);
  });
});
