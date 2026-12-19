import { describe, expect, it, vi } from "vitest";
import { resolveAlbumCdEditions, type SqlExecutor } from "../index";

const makeMockDb = (responder: (sql: string, values?: unknown[]) => Record<string, unknown>[]): SqlExecutor => ({
  query: vi.fn(async (sql: string, values?: unknown[]) => ({ rows: responder(sql, values) as never[] })),
});

describe("resolveAlbumCdEditions", () => {
  it("matches by UPC, excludes bootlegs/CD-R, keeps official CD and audiophile SACD", async () => {
    const db = makeMockDb(sql => {
      if (sql.includes("WHERE r.barcode = ANY")) {
        return [
          {
            id: 100,
            gid: "rg-100",
            name: "The Dark Side of the Moon",
            artist_name: "Pink Floyd",
            primary_type: "Album",
          },
        ];
      }
      if (sql.includes("WHERE r.release_group = $1")) {
        return [
          {
            release_id: 1,
            release_gid: "rel-bootleg",
            release_name: "DSOTM Bootleg",
            status_name: "Bootleg",
            barcode: null,
            disc_count: 1,
            track_count: 10,
            primary_format: "CD",
            country_code: "US",
            year: 1990,
            month: null,
            day: null,
            label_name: null,
            catalog_number: null,
          },
          {
            release_id: 2,
            release_gid: "rel-cdr",
            release_name: "DSOTM CD-R",
            status_name: "Official",
            barcode: null,
            disc_count: 1,
            track_count: 10,
            primary_format: "CD-R",
            country_code: "US",
            year: 2010,
            month: null,
            day: null,
            label_name: null,
            catalog_number: null,
          },
          {
            release_id: 3,
            release_gid: "rel-sacd",
            release_name: "The Dark Side of the Moon",
            status_name: "Official",
            barcode: "4988006880000",
            disc_count: 1,
            track_count: 10,
            primary_format: "Hybrid SACD",
            country_code: "JP",
            year: 2003,
            month: 3,
            day: 24,
            label_name: "EMI",
            catalog_number: "TOCP-67001",
          },
          {
            release_id: 4,
            release_gid: "rel-eu-cd",
            release_name: "The Dark Side of the Moon",
            status_name: "Official",
            barcode: "5099902987620",
            disc_count: 1,
            track_count: 10,
            primary_format: "CD",
            country_code: "XE",
            year: 2011,
            month: 9,
            day: 26,
            label_name: "EMI",
            catalog_number: "50999 029876 2 0",
          },
          {
            release_id: 5,
            release_gid: "rel-digital",
            release_name: "The Dark Side of the Moon",
            status_name: "Official",
            barcode: null,
            disc_count: 1,
            track_count: 10,
            primary_format: "Digital Media",
            country_code: "XW",
            year: 2016,
            month: null,
            day: null,
            label_name: "Pink Floyd Records",
            catalog_number: null,
          },
        ];
      }
      if (sql.includes("release_group_tag")) {
        return [{ name: "progressive rock" }, { name: "art rock" }];
      }
      return [];
    });

    const result = await resolveAlbumCdEditions(db, {
      artist: "Pink Floyd",
      albumTitle: "The Dark Side of the Moon",
      cleanAlbumTitle: "The Dark Side of the Moon",
      upc: "5099902987620",
      playlistTrackCount: 2,
    });

    expect(result.cdStatus).toBe("FOUND");
    expect(result.matchMethod).toBe("musicbrainz_upc");
    expect(result.canonicalEdition?.mbid).toBe("rel-eu-cd");
    expect(result.editions.map(e => e.mbid)).toEqual(["rel-eu-cd", "rel-sacd"]);
    expect(result.hasAudiophileEdition).toBe(true);
    expect(result.availableOtherFormats).toEqual(["CD-R", "Digital Media"]);
    expect(result.musicBrainzTags).toEqual(["progressive rock", "art rock"]);
  });

  it("rejects compilation jumps during ISRC lookup and marks digital-only single NOT_FOUND_ON_CD", async () => {
    const db = makeMockDb(sql => {
      if (sql.includes("FROM musicbrainz.isrc")) {
        return [
          {
            id: 200,
            gid: "rg-comp",
            name: "Now That's What I Call Music! 120",
            artist_name: "Various Artists",
            primary_type: "Compilation",
          },
          {
            id: 201,
            gid: "rg-single",
            name: "Midnight Pulse",
            artist_name: "Indie Band",
            primary_type: "Single",
          },
        ];
      }
      if (sql.includes("WHERE r.release_group = $1")) {
        return [
          {
            release_id: 21,
            release_gid: "rel-dig-only",
            release_name: "Midnight Pulse",
            status_name: "Official",
            barcode: null,
            disc_count: 1,
            track_count: 1,
            primary_format: "Digital Media",
            country_code: "XW",
            year: 2025,
            month: 5,
            day: 1,
            label_name: "Self-Released",
            catalog_number: null,
          },
        ];
      }
      return [];
    });

    const result = await resolveAlbumCdEditions(db, {
      artist: "Indie Band",
      albumTitle: "Midnight Pulse - Single",
      cleanAlbumTitle: "Midnight Pulse",
      isSingleOrEp: true,
      isrcs: ["PLXYZ2500001"],
    });

    expect(result.cdStatus).toBe("NOT_FOUND_ON_CD");
    expect(result.matchMethod).toBe("musicbrainz_isrc");
    expect(result.musicBrainzReleaseGroupId).toBe("rg-single");
    expect(result.availableOtherFormats).toEqual(["Digital Media"]);
  });

  it("uses Discogs fallback when MusicBrainz returns 0 official CDs", async () => {
    const db = makeMockDb(() => []);
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            results: [
              {
                id: 98765,
                title: "Rare Artist - Rare Album",
                year: "2001",
                country: "Poland",
                label: ["Independent"],
                catno: "IND-001",
                barcode: ["5901234567890"],
                format: ["CD", "Album"],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    const result = await resolveAlbumCdEditions(
      db,
      {
        artist: "Rare Artist",
        albumTitle: "Rare Album",
        cleanAlbumTitle: "Rare Album",
      },
      { token: "discogs-test-token", fetchImpl: mockFetch },
    );

    expect(result.cdStatus).toBe("FOUND");
    expect(result.matchMethod).toBe("discogs_fallback");
    expect(result.canonicalEdition?.discogsId).toBe(98765);
    expect(result.canonicalEdition?.barcode).toBe("5901234567890");
  });
});
