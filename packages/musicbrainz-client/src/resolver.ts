import {
  classifyCdFormat,
  computeSimilarity,
  normalizeBarcode,
  rankCdEditions,
  type CdEdition,
  type CdStatus,
  type MatchMethod,
} from "@musica2cd/shared";
import { searchDiscogsCdEditions, type DiscogsFallbackConfig } from "./discogs.client.js";
import type { SqlExecutor } from "./pool.js";
import {
  findReleaseGroupsByArtistAlbum,
  findReleaseGroupsByBarcode,
  findReleaseGroupsByIsrcs,
  getReleaseGroupReleases,
  getReleaseGroupTags,
  type RawReleaseRow,
  type ReleaseGroupCandidate,
} from "./queries.js";

export interface AlbumLookupInput {
  artist: string;
  albumTitle: string;
  cleanAlbumTitle: string;
  isSingleOrEp?: boolean;
  upc?: string;
  isrcs?: string[];
  playlistTrackCount?: number;
  includeDiscogsFallback?: boolean;
}

export interface AlbumLookupOutput {
  cdStatus: CdStatus;
  matchMethod: MatchMethod;
  matchConfidence: number;
  musicBrainzReleaseGroupId?: string;
  canonicalEdition: CdEdition | null;
  editions: CdEdition[];
  hasAudiophileEdition: boolean;
  availableOtherFormats: string[];
  musicBrainzTags: string[];
  discogsReleaseId?: number;
}

const formatReleaseDate = (year: number | null, month: number | null, day: number | null): string | undefined => {
  if (!year) return undefined;
  const parts = [String(year).padStart(4, "0")];
  if (month) parts.push(String(month).padStart(2, "0"));
  if (month && day) parts.push(String(day).padStart(2, "0"));
  return parts.join("-");
};

const pickBestCandidate = (
  candidates: ReleaseGroupCandidate[],
  artist: string,
  cleanAlbumTitle: string,
  isSingleOrEp: boolean,
  minTitleScore: number,
  minArtistScore: number,
): { candidate: ReleaseGroupCandidate; confidence: number } | null => {
  let best: { candidate: ReleaseGroupCandidate; confidence: number } | null = null;

  for (const candidate of candidates) {
    const typeLower = candidate.primaryType?.toLowerCase() ?? "";
    // Strict 1:1 guard: never let a Single jump onto a Compilation or full Album, or vice versa.
    if (isSingleOrEp && typeLower === "compilation") continue;
    if (!isSingleOrEp && typeLower === "single" && minTitleScore < 0.95) continue;

    const titleScore = computeSimilarity(candidate.name, cleanAlbumTitle);
    const artistScore = computeSimilarity(candidate.artistName, artist);

    if (titleScore < minTitleScore || artistScore < minArtistScore) continue;

    let combined = 0.65 * titleScore + 0.35 * artistScore;
    if (isSingleOrEp && typeLower === "single") combined += 0.05;
    if (!isSingleOrEp && typeLower === "album") combined += 0.05;
    const clamped = Math.min(1, Number(combined.toFixed(3)));

    if (!best || clamped > best.confidence) {
      best = { candidate, confidence: clamped };
    }
  }

  return best;
};

const extractEditionsFromRows = (
  rows: RawReleaseRow[],
  playlistTrackCount: number,
): {
  canonical: CdEdition | null;
  sorted: CdEdition[];
  otherFormats: string[];
  hasAudiophile: boolean;
} => {
  const cdEditions: CdEdition[] = [];
  const otherFormatSet = new Set<string>();

  for (const row of rows) {
    const status = (row.status_name ?? "").toLowerCase();
    const format = row.primary_format ?? "";
    if (!format) continue;

    if (status !== "official") {
      continue;
    }

    const tier = classifyCdFormat(format);
    if (!tier) {
      otherFormatSet.add(format);
      continue;
    }

    const discCount = Math.max(1, Number(row.disc_count) || 1);
    const trackCount = row.track_count !== null ? Number(row.track_count) : undefined;

    cdEditions.push({
      source: "musicbrainz",
      mbid: row.release_gid,
      title: row.release_name,
      format,
      cdTier: tier,
      discCount,
      country: row.country_code || undefined,
      date: formatReleaseDate(row.year, row.month, row.day),
      year: row.year ?? undefined,
      label: row.label_name || undefined,
      catalogNumber: row.catalog_number || undefined,
      barcode: row.barcode || undefined,
      trackCount: trackCount && Number.isFinite(trackCount) ? trackCount : undefined,
      referenceUrl: `https://musicbrainz.org/release/${row.release_gid}`,
    });
  }

  const ranked = rankCdEditions(cdEditions, playlistTrackCount);
  return {
    canonical: ranked.canonical,
    sorted: ranked.sorted,
    otherFormats: [...otherFormatSet].sort(),
    hasAudiophile: ranked.sorted.some(e => e.cdTier === "audiophile"),
  };
};

/**
 * 3-stage strict 1:1 MusicBrainz resolver (+ optional rate-limited Discogs fallback).
 *   1. UPC/EAN barcode -> release_group -> official CD editions
 *   2. ISRC -> release_group (strictly filtered by title >= 0.85 & artist >= 0.75)
 *   3. Artist + Album name (title >= 0.88 & artist >= 0.80)
 *   4. Discogs CD fallback (only when 0 CD editions found and token configured)
 */
export const resolveAlbumCdEditions = async (
  db: SqlExecutor,
  input: AlbumLookupInput,
  discogsConfig?: DiscogsFallbackConfig,
): Promise<AlbumLookupOutput> => {
  const isSingleOrEp = Boolean(input.isSingleOrEp);
  const playlistTrackCount = input.playlistTrackCount ?? 1;

  let matchedGroup: ReleaseGroupCandidate | null = null;
  let matchMethod: MatchMethod = "none";
  let matchConfidence = 0;

  // Stage 1: UPC / EAN barcode match
  if (input.upc) {
    const barcodes = normalizeBarcode(input.upc);
    if (barcodes.length > 0) {
      const candidates = await findReleaseGroupsByBarcode(db, barcodes);
      if (candidates.length === 1 && candidates[0]) {
        matchedGroup = candidates[0];
        matchMethod = "musicbrainz_upc";
        matchConfidence = 1;
      } else if (candidates.length > 1) {
        const picked = pickBestCandidate(candidates, input.artist, input.cleanAlbumTitle, isSingleOrEp, 0.7, 0.6);
        if (picked) {
          matchedGroup = picked.candidate;
          matchMethod = "musicbrainz_upc";
          matchConfidence = picked.confidence;
        }
      }
    }
  }

  // Stage 2: ISRC match with strict 1:1 album similarity guard (prevents jumping to compilations)
  if (!matchedGroup && input.isrcs && input.isrcs.length > 0) {
    const candidates = await findReleaseGroupsByIsrcs(db, input.isrcs);
    const picked = pickBestCandidate(candidates, input.artist, input.cleanAlbumTitle, isSingleOrEp, 0.85, 0.75);
    if (picked) {
      matchedGroup = picked.candidate;
      matchMethod = "musicbrainz_isrc";
      matchConfidence = picked.confidence;
    }
  }

  // Stage 3: Artist + Album name match
  if (!matchedGroup && input.artist && input.cleanAlbumTitle) {
    const candidates = await findReleaseGroupsByArtistAlbum(db, input.artist, input.cleanAlbumTitle);
    const picked = pickBestCandidate(candidates, input.artist, input.cleanAlbumTitle, isSingleOrEp, 0.88, 0.8);
    if (picked) {
      matchedGroup = picked.candidate;
      matchMethod = "musicbrainz_artist_album";
      matchConfidence = picked.confidence;
    }
  }

  let otherFormats: string[] = [];
  let musicBrainzTags: string[] = [];

  if (matchedGroup) {
    const [rows, tags] = await Promise.all([
      getReleaseGroupReleases(db, matchedGroup.id),
      getReleaseGroupTags(db, matchedGroup.id),
    ]);
    musicBrainzTags = tags;
    const extracted = extractEditionsFromRows(rows, playlistTrackCount);
    otherFormats = extracted.otherFormats;

    if (extracted.canonical) {
      return {
        cdStatus: "FOUND",
        matchMethod,
        matchConfidence,
        musicBrainzReleaseGroupId: matchedGroup.gid,
        canonicalEdition: extracted.canonical,
        editions: extracted.sorted,
        hasAudiophileEdition: extracted.hasAudiophile,
        availableOtherFormats: otherFormats,
        musicBrainzTags,
      };
    }
  }

  // Stage 4: Optional Discogs CD fallback (only when 0 official CDs found in MusicBrainz)
  if (input.includeDiscogsFallback !== false && discogsConfig?.token) {
    const discogsEditions = await searchDiscogsCdEditions(input.artist, input.cleanAlbumTitle, input.upc, discogsConfig);
    if (discogsEditions.length > 0) {
      const ranked = rankCdEditions(discogsEditions, playlistTrackCount);
      return {
        cdStatus: "FOUND",
        matchMethod: "discogs_fallback",
        matchConfidence: 0.8,
        musicBrainzReleaseGroupId: matchedGroup?.gid,
        canonicalEdition: ranked.canonical,
        editions: ranked.sorted,
        hasAudiophileEdition: ranked.sorted.some(e => e.cdTier === "audiophile"),
        availableOtherFormats: otherFormats,
        musicBrainzTags,
        discogsReleaseId: ranked.canonical?.discogsId,
      };
    }
  }

  return {
    cdStatus: "NOT_FOUND_ON_CD",
    matchMethod: matchedGroup ? matchMethod : "none",
    matchConfidence: matchedGroup ? matchConfidence : 0,
    musicBrainzReleaseGroupId: matchedGroup?.gid,
    canonicalEdition: null,
    editions: [],
    hasAudiophileEdition: false,
    availableOtherFormats: otherFormats,
    musicBrainzTags,
  };
};
