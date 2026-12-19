import type { CdEdition, CdTier } from "./schemas/domain.js";

export const STANDARD_CD_FORMATS = new Set([
  "cd",
  "enhanced cd",
  "copy control cd",
  "mini-cd",
  "cccd",
  "data cd",
  "mixed mode cd",
]);

export const AUDIOPHILE_CD_FORMATS = new Set([
  "sacd",
  "hybrid sacd",
  "shm-sacd",
  "shm-cd",
  "hdcd",
  "blu-spec cd",
  "blu-spec cd 2",
  "hqcd",
  "uhqcd",
  "dualdisc",
  "gold cd",
  "xrcd",
  "xrcd2",
  "xrcd24",
]);

const PRIMARY_REGIONS = new Set(["XE", "PL", "XW"]);
const SECONDARY_REGIONS = new Set(["GB", "DE", "US", "FR", "NL", "AT"]);

/**
 * Classifies a MusicBrainz / Discogs medium format string.
 * Returns null for CD-R, Vinyl, Digital Media, Cassette, DVD, Blu-ray, etc.
 */
export const classifyCdFormat = (format: string | null | undefined): CdTier | null => {
  if (!format) return null;
  const normalized = format.trim().toLowerCase();
  if (normalized === "cd-r" || normalized === "cdr" || normalized.includes("cd-r")) return null;
  if (AUDIOPHILE_CD_FORMATS.has(normalized)) return "audiophile";
  if (STANDARD_CD_FORMATS.has(normalized)) return "standard";
  return null;
};

/**
 * Normalizes a UPC/EAN barcode into deduplicated lookup candidates (12-digit UPC <-> 13-digit EAN).
 */
export const normalizeBarcode = (rawBarcode: string | null | undefined): string[] => {
  if (!rawBarcode) return [];
  const digits = rawBarcode.replace(/\D/g, "");
  if (digits.length < 11 || digits.length > 14) return [];

  const candidates = new Set<string>([digits]);
  if (digits.length === 12) {
    candidates.add(`0${digits}`);
  } else if (digits.length === 13 && digits.startsWith("0")) {
    candidates.add(digits.slice(1));
  } else if (digits.length === 14 && digits.startsWith("00")) {
    candidates.add(digits.slice(1));
    candidates.add(digits.slice(2));
  }
  return [...candidates];
};

export const isValidBarcode = (barcode: string | null | undefined): boolean => {
  if (!barcode) return false;
  const digits = barcode.replace(/\D/g, "");
  return digits.length === 12 || digits.length === 13;
};

export const scoreCanonicalCdEdition = (
  edition: CdEdition,
  playlistTrackCount: number,
  earliestYear?: number,
): number => {
  let score = 0;

  if (isValidBarcode(edition.barcode)) score += 30;

  const country = edition.country?.toUpperCase();
  if (country && PRIMARY_REGIONS.has(country)) score += 25;
  else if (country && SECONDARY_REGIONS.has(country)) score += 15;
  else if (country) score += 5;

  if (edition.cdTier === "standard") score += 15;

  if (edition.label && edition.catalogNumber) score += 15;
  else if (edition.label || edition.catalogNumber) score += 6;

  if (edition.trackCount && edition.trackCount >= Math.max(1, playlistTrackCount)) score += 10;

  if (edition.year && earliestYear && edition.year === earliestYear) score += 5;

  return score;
};

export const rankCdEditions = (
  editions: CdEdition[],
  playlistTrackCount: number,
): { canonical: CdEdition | null; sorted: CdEdition[] } => {
  if (editions.length === 0) {
    return { canonical: null, sorted: [] };
  }

  const years = editions.map(e => e.year).filter((y): y is number => typeof y === "number" && y >= 1980);
  const earliestYear = years.length > 0 ? Math.min(...years) : undefined;

  const scored = editions
    .map(edition => ({
      ...edition,
      score: scoreCanonicalCdEdition(edition, playlistTrackCount, earliestYear),
    }))
    .sort((a, b) => {
      const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
      const yearA = a.year ?? 9999;
      const yearB = b.year ?? 9999;
      if (yearA !== yearB) return yearA - yearB;
      return a.title.localeCompare(b.title);
    });

  return {
    canonical: scored[0] ?? null,
    sorted: scored,
  };
};
