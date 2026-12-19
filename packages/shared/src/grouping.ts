import { BUILTIN_COMPOSITE_ARTISTS, normalizeText, splitArtistsWithWhitelist, stripAlbumEditionSuffix } from "./normalization.js";
import type { PlaylistTrack, ReportTrack } from "./schemas/domain.js";

export interface GroupedAlbum {
  albumKey: string;
  providerAlbumId?: string;
  artist: string;
  normalizedArtist: string;
  albumTitle: string;
  cleanAlbumTitle: string;
  isSingleOrEp: boolean;
  albumType?: string;
  upc?: string;
  releaseYear?: number;
  coverUrl?: string;
  isrcs: string[];
  playlistTracks: ReportTrack[];
}

/**
 * Strict 1:1 album grouping keyed primarily by providerAlbumId and deduplicated by
 * (normalizedArtist, normalizedRawAlbumTitle) to merge regional duplicates of the exact same release.
 */
export const groupTracksByAlbum = (
  tracks: PlaylistTrack[],
  compositeArtists: ReadonlySet<string> = BUILTIN_COMPOSITE_ARTISTS,
): GroupedAlbum[] => {
  const groups = new Map<string, GroupedAlbum>();
  const providerIdToKey = new Map<string, string>();

  for (const track of tracks) {
    const primaryArtist = splitArtistsWithWhitelist(track.artist, compositeArtists)[0] ?? track.artist;
    const normalizedArtist = normalizeText(primaryArtist);
    const normalizedRawAlbum = normalizeText(track.albumTitle);
    const semanticKey = `${normalizedArtist}::${normalizedRawAlbum}`;

    const existingKey = (track.albumId ? providerIdToKey.get(track.albumId) : undefined) ?? (groups.has(semanticKey) ? semanticKey : undefined);
    const key = existingKey ?? semanticKey;

    if (track.albumId && !providerIdToKey.has(track.albumId)) {
      providerIdToKey.set(track.albumId, key);
    }

    const reportTrack: ReportTrack = {
      title: track.title,
      artist: track.artist,
      isrc: track.isrc,
      providerTrackId: track.providerTrackId,
    };

    const existing = groups.get(key);
    if (existing) {
      if (!existing.playlistTracks.some(t => t.providerTrackId === reportTrack.providerTrackId)) {
        existing.playlistTracks.push(reportTrack);
      }
      if (!existing.upc && track.upc) existing.upc = track.upc;
      if (!existing.coverUrl && track.coverUrl) existing.coverUrl = track.coverUrl;
      if (!existing.releaseYear && track.releaseYear) existing.releaseYear = track.releaseYear;
      if (!existing.albumType && track.albumType) existing.albumType = track.albumType;
      if (track.isrc && !existing.isrcs.includes(track.isrc)) existing.isrcs.push(track.isrc);
      continue;
    }

    const cleaned = stripAlbumEditionSuffix(track.albumTitle, track.albumType);

    groups.set(key, {
      albumKey: key,
      providerAlbumId: track.albumId,
      artist: primaryArtist,
      normalizedArtist,
      albumTitle: track.albumTitle,
      cleanAlbumTitle: cleaned.cleanTitle,
      isSingleOrEp: cleaned.isSingleOrEp,
      albumType: track.albumType,
      upc: track.upc,
      releaseYear: track.releaseYear,
      coverUrl: track.coverUrl,
      isrcs: track.isrc ? [track.isrc] : [],
      playlistTracks: [reportTrack],
    });
  }

  return [...groups.values()];
};
