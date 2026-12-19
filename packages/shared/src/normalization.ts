const DIACRITICS_RE = /\p{Diacritic}/gu;
const NON_ALNUM_RE = /[^a-z0-9\s]/g;
const MULTI_SPACE_RE = /\s+/g;

const EDITION_SUFFIX_PATTERNS: RegExp[] = [
  /\s*[([](?:\d{4}\s+)?(?:super\s+)?(?:deluxe|expanded|special|collector'?s|anniversary|limited|legacy|ultimate|complete|standard|bonus\s+track|international|japanese|uk|us|eu)(?:\s+(?:edition|version|remaster(?:ed)?|reissue|mix|cut|deluxe|box\s*set))?(?:\s+\d{4})?[)\]]\s*$/i,
  /\s*[([](?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+(?:edition|version))?[)\]]\s*$/i,
  /\s*[-–—]\s*(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?\s*$/i,
  /\s*[-–—]\s*(?:deluxe|expanded|special|anniversary|collector'?s)(?:\s+(?:edition|version))?\s*$/i,
  /\s*[-–—]\s*(?:single|ep)\s*$/i,
  /\s*[([](?:single|ep)[)\]]\s*$/i,
  /\s*[([](?:explicit|clean)(?:\s+version)?[)\]]\s*$/i,
];

const SINGLE_OR_EP_RE = /(?:[-–—]\s*|\()(single|ep)\)?\s*$/i;

export const BUILTIN_COMPOSITE_ARTISTS: ReadonlySet<string> = new Set([
  "simon & garfunkel",
  "earth, wind & fire",
  "nick cave & the bad seeds",
  "raz, dwa, trzy",
  "florence + the machine",
  "polo & pan",
  "crosby, stills & nash",
  "crosby, stills, nash & young",
  "daryl hall & john oates",
  "hall & oates",
  "tom petty and the heartbreakers",
  "bob marley & the wailers",
  "bruce springsteen & the e street band",
  "iggy & the stooges",
  "florence and the machine",
  "marvin gaye & tammi terrell",
  "sonny & cher",
  "brodka",
  "myslovitz",
]);

export const normalizeText = (value: string): string => {
  return value
    .normalize("NFKD")
    .replace(DIACRITICS_RE, "")
    .replace(/ł/gi, "l")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(NON_ALNUM_RE, " ")
    .replace(MULTI_SPACE_RE, " ")
    .trim();
};

export interface CleanedAlbumTitle {
  cleanTitle: string;
  isSingleOrEp: boolean;
  removedSuffixes: string[];
}

export const stripAlbumEditionSuffix = (albumTitle: string, albumType?: string): CleanedAlbumTitle => {
  const original = albumTitle.trim();
  const normalizedType = albumType?.toLowerCase();
  const isSingleOrEp =
    normalizedType === "single" || normalizedType === "ep" || SINGLE_OR_EP_RE.test(original);

  let current = original;
  const removedSuffixes: string[] = [];

  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const pattern of EDITION_SUFFIX_PATTERNS) {
      const match = current.match(pattern);
      if (match?.[0]) {
        const candidate = current.slice(0, current.length - match[0].length).trim();
        if (candidate.length >= 2) {
          removedSuffixes.push(match[0].trim());
          current = candidate;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  return {
    cleanTitle: current || original,
    isSingleOrEp,
    removedSuffixes,
  };
};

export const splitArtistsWithWhitelist = (
  artist: string,
  compositeArtists: ReadonlySet<string> = BUILTIN_COMPOSITE_ARTISTS,
): string[] => {
  const trimmed = artist.trim();
  if (!trimmed) return [];

  const canonicalKey = trimmed.normalize("NFKC").toLowerCase().replace(MULTI_SPACE_RE, " ").trim();
  if (compositeArtists.has(canonicalKey)) {
    return [trimmed];
  }

  const parts = trimmed
    .split(/\s*(?:,|;|feat\.?|ft\.?|featuring)\s*/i)
    .map(p => p.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [trimmed];
};

const levenshteinDistance = (a: string, b: string): number => {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j] ?? 0;
  }

  return prev[b.length] ?? 0;
};

/**
 * Combined normalized Levenshtein + token Jaccard similarity in [0, 1].
 */
export const computeSimilarity = (rawA: string, rawB: string): number => {
  const a = normalizeText(rawA);
  const b = normalizeText(rawB);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const maxLen = Math.max(a.length, b.length);
  const levSim = 1 - levenshteinDistance(a, b) / maxLen;

  const tokensA = new Set(a.split(" ").filter(Boolean));
  const tokensB = new Set(b.split(" ").filter(Boolean));
  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;

  return Math.max(levSim, 0.55 * levSim + 0.45 * jaccard);
};
