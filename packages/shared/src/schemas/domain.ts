import { z } from "zod";

export const StreamingPlatformSchema = z.enum(["spotify", "tidal", "deezer", "apple"]);
export type StreamingPlatform = z.infer<typeof StreamingPlatformSchema>;

export const CdTierSchema = z.enum(["standard", "audiophile"]);
export type CdTier = z.infer<typeof CdTierSchema>;

export const CdStatusSchema = z.enum(["FOUND", "NOT_FOUND_ON_CD"]);
export type CdStatus = z.infer<typeof CdStatusSchema>;

export const MatchMethodSchema = z.enum([
  "musicbrainz_upc",
  "musicbrainz_isrc",
  "musicbrainz_artist_album",
  "discogs_fallback",
  "none",
]);
export type MatchMethod = z.infer<typeof MatchMethodSchema>;

export const GenreSourceSchema = z.enum(["genapire", "musicbrainz", "none"]);
export type GenreSource = z.infer<typeof GenreSourceSchema>;

export const JobStatusSchema = z.enum(["queued", "fetching", "matching", "enriching", "completed", "failed"]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const PlaylistTrackSchema = z.object({
  providerTrackId: z.string(),
  title: z.string(),
  artist: z.string(),
  artists: z.array(z.string()).default([]),
  albumId: z.string().optional(),
  albumTitle: z.string(),
  albumType: z.string().optional(),
  upc: z.string().optional(),
  isrc: z.string().optional(),
  releaseYear: z.number().int().optional(),
  coverUrl: z.string().optional(),
});
export type PlaylistTrack = z.infer<typeof PlaylistTrackSchema>;

export const ReportTrackSchema = z.object({
  title: z.string(),
  artist: z.string(),
  isrc: z.string().optional(),
  providerTrackId: z.string(),
});
export type ReportTrack = z.infer<typeof ReportTrackSchema>;

export const CdEditionSchema = z.object({
  source: z.enum(["musicbrainz", "discogs"]),
  mbid: z.string().optional(),
  discogsId: z.number().int().optional(),
  title: z.string(),
  format: z.string(),
  cdTier: CdTierSchema,
  discCount: z.number().int().positive(),
  country: z.string().optional(),
  date: z.string().optional(),
  year: z.number().int().optional(),
  label: z.string().optional(),
  catalogNumber: z.string().optional(),
  barcode: z.string().optional(),
  trackCount: z.number().int().nonnegative().optional(),
  referenceUrl: z.string(),
  score: z.number().optional(),
});
export type CdEdition = z.infer<typeof CdEditionSchema>;

/** Phase 2 extension contract for digital lossless (FLAC) store offers. */
export const DigitalFlacOfferSchema = z.object({
  store: z.enum(["bandcamp", "qobuz", "7digital", "hdtracks", "other"]),
  url: z.string().url(),
  quality: z.enum(["cd_lossless", "hires", "unknown"]).default("unknown"),
  region: z.string().optional(),
  albumOnly: z.boolean().optional(),
});
export type DigitalFlacOffer = z.infer<typeof DigitalFlacOfferSchema>;

export const AlbumCdResultSchema = z.object({
  albumKey: z.string(),
  artist: z.string(),
  albumTitle: z.string(),
  cleanAlbumTitle: z.string(),
  isSingleOrEp: z.boolean(),
  coverUrl: z.string().optional(),
  releaseYear: z.number().int().optional(),
  upc: z.string().optional(),
  genres: z.array(z.string()),
  genreSource: GenreSourceSchema,
  playlistTracks: z.array(ReportTrackSchema),
  cdStatus: CdStatusSchema,
  matchMethod: MatchMethodSchema,
  matchConfidence: z.number().min(0).max(1),
  musicBrainzReleaseGroupId: z.string().optional(),
  canonicalEdition: CdEditionSchema.nullable(),
  editionsCount: z.number().int().nonnegative(),
  editions: z.array(CdEditionSchema),
  hasAudiophileEdition: z.boolean(),
  availableOtherFormats: z.array(z.string()),
  digitalFlacOffers: z.array(DigitalFlacOfferSchema).optional(),
});
export type AlbumCdResult = z.infer<typeof AlbumCdResultSchema>;

export const GenreCountSchema = z.object({
  genre: z.string(),
  count: z.number().int().nonnegative(),
  percentage: z.number().min(0).max(100),
});
export type GenreCount = z.infer<typeof GenreCountSchema>;

export const AnalysisSummarySchema = z.object({
  totalTracks: z.number().int().nonnegative(),
  totalAlbums: z.number().int().nonnegative(),
  foundOnCdCount: z.number().int().nonnegative(),
  notFoundOnCdCount: z.number().int().nonnegative(),
  cdCoveragePercent: z.number().min(0).max(100),
  audiophileAvailableCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  totalPlaylistTracks: z.number().int().nonnegative(),
  genreBreakdown: z.array(GenreCountSchema),
});
export type AnalysisSummary = z.infer<typeof AnalysisSummarySchema>;

export const AnalysisReportSchema = z.object({
  reportId: z.string(),
  platform: StreamingPlatformSchema,
  playlistId: z.string(),
  playlistUrl: z.string(),
  playlistTitle: z.string(),
  playlistCoverUrl: z.string().optional(),
  createdAt: z.string(),
  expiresAt: z.string(),
  summary: AnalysisSummarySchema,
  albums: z.array(AlbumCdResultSchema),
});
export type AnalysisReport = z.infer<typeof AnalysisReportSchema>;

export const AnalysisJobSchema = z.object({
  jobId: z.string(),
  platform: StreamingPlatformSchema,
  playlistId: z.string(),
  playlistUrl: z.string(),
  status: JobStatusSchema,
  totalTracks: z.number().int().nonnegative(),
  totalAlbums: z.number().int().nonnegative(),
  processedAlbums: z.number().int().nonnegative(),
  truncated: z.boolean(),
  reportId: z.string().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AnalysisJob = z.infer<typeof AnalysisJobSchema>;

export const AnalyzeRequestSchema = z.object({
  url: z.string().min(5).max(500),
  includeDiscogsFallback: z.boolean().optional().default(true),
  forceRefresh: z.boolean().optional().default(false),
});
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

export const AlbumLookupQuerySchema = z
  .object({
    artist: z.string().min(1).max(300).optional(),
    album: z.string().min(1).max(300).optional(),
    upc: z.string().min(8).max(20).optional(),
    isrc: z.string().min(10).max(20).optional(),
    includeDiscogsFallback: z.coerce.boolean().optional().default(true),
  })
  .refine(data => Boolean(data.upc || data.isrc || (data.artist && data.album)), {
    message: "Provide upc, isrc, or both artist and album",
  });
export type AlbumLookupQuery = z.infer<typeof AlbumLookupQuerySchema>;
