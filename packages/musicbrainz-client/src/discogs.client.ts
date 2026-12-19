import type { CdEdition } from "@musica2cd/shared";
import { classifyCdFormat } from "@musica2cd/shared";

export interface DiscogsFallbackConfig {
  token?: string;
  userAgent?: string;
  fetchImpl?: typeof fetch;
}

interface DiscogsSearchResult {
  id: number;
  title: string;
  year?: string;
  country?: string;
  label?: string[];
  catno?: string;
  barcode?: string[];
  format?: string[];
}

const DISCOGS_API_BASE = "https://api.discogs.com";

const detectCdFormatFromDiscogs = (formats: string[] = []): { format: string; tier: "standard" | "audiophile" } | null => {
  for (const raw of formats) {
    const lower = raw.toLowerCase();
    if (lower.includes("cd-r") || lower === "cdr") return null;
  }
  for (const raw of formats) {
    const tier = classifyCdFormat(raw);
    if (tier === "audiophile") return { format: raw, tier };
  }
  for (const raw of formats) {
    const tier = classifyCdFormat(raw);
    if (tier === "standard") return { format: raw, tier };
  }
  return null;
};

/**
 * Optional fallback called ONLY when MusicBrainz returns 0 official CD editions.
 */
export const searchDiscogsCdEditions = async (
  artist: string,
  album: string,
  upc: string | undefined,
  config: DiscogsFallbackConfig,
): Promise<CdEdition[]> => {
  if (!config.token) return [];
  const fetchImpl = config.fetchImpl ?? fetch;
  const userAgent = config.userAgent ?? "musica2cd/0.1 (+https://musica2cd.mobulum.com)";

  const url = new URL(`${DISCOGS_API_BASE}/database/search`);
  url.searchParams.set("type", "release");
  url.searchParams.set("format", "CD");
  url.searchParams.set("per_page", "10");
  if (upc) {
    url.searchParams.set("barcode", upc);
  } else {
    url.searchParams.set("artist", artist);
    url.searchParams.set("release_title", album);
  }

  try {
    const res = await fetchImpl(url.toString(), {
      headers: {
        Authorization: `Discogs token=${config.token}`,
        "User-Agent": userAgent,
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: DiscogsSearchResult[] };

    const editions: CdEdition[] = [];
    for (const item of data.results ?? []) {
      const detected = detectCdFormatFromDiscogs(item.format);
      if (!detected) continue;

      const year = item.year ? Number.parseInt(item.year, 10) : undefined;
      editions.push({
        source: "discogs",
        discogsId: item.id,
        title: item.title,
        format: detected.format,
        cdTier: detected.tier,
        discCount: 1,
        country: item.country || undefined,
        date: item.year || undefined,
        year: Number.isFinite(year) ? year : undefined,
        label: item.label?.[0],
        catalogNumber: item.catno && item.catno !== "none" ? item.catno : undefined,
        barcode: item.barcode?.[0]?.replace(/\D/g, "") || undefined,
        referenceUrl: `https://www.discogs.com/release/${item.id}`,
      });
    }
    return editions;
  } catch {
    return [];
  }
};
