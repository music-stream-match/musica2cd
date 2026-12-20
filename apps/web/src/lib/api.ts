import type { AnalysisJob, AnalysisReport, CdEdition, CdStatus, MatchMethod } from "@musica2cd/shared";

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "https://api.musica2cd.mobulum.com").replace(/\/+$/, "");

export type AnalyzeResponse =
  | { cached: true; report: AnalysisReport }
  | { cached: false; jobId: string; status: string; statusUrl: string };

export interface AlbumLookupResponse {
  query: {
    artist?: string;
    album?: string;
    upc?: string;
    isrc?: string;
  };
  cdStatus: CdStatus;
  matchMethod: MatchMethod;
  matchConfidence: number;
  musicBrainzReleaseGroupId?: string;
  canonicalEdition: CdEdition | null;
  editions: CdEdition[];
  hasAudiophileEdition: boolean;
  availableOtherFormats: string[];
  musicBrainzTags: string[];
}

export const submitPlaylistAnalysis = async (url: string, includeDiscogsFallback = true): Promise<AnalyzeResponse> => {
  const res = await fetch(`${API_BASE_URL}/v1/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, includeDiscogsFallback }),
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Request failed (${res.status})`);
  }

  return (await res.json()) as AnalyzeResponse;
};

export const fetchAnalysisJob = async (jobId: string): Promise<AnalysisJob> => {
  const res = await fetch(`${API_BASE_URL}/v1/jobs/${encodeURIComponent(jobId)}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Job lookup failed (${res.status})`);
  }
  return (await res.json()) as AnalysisJob;
};

export const fetchAnalysisReport = async (reportId: string): Promise<AnalysisReport> => {
  const res = await fetch(`${API_BASE_URL}/v1/reports/${encodeURIComponent(reportId)}`);
  if (!res.ok) {
    throw new Error(res.status === 404 ? "Report not found or expired." : `Failed to load report (${res.status})`);
  }
  return (await res.json()) as AnalysisReport;
};

export const lookupAlbum = async (props: {
  artist?: string;
  album?: string;
  upc?: string;
  includeDiscogsFallback?: boolean;
}): Promise<AlbumLookupResponse> => {
  const params = new URLSearchParams();
  if (props.artist?.trim()) params.set("artist", props.artist.trim());
  if (props.album?.trim()) params.set("album", props.album.trim());
  if (props.upc?.trim()) params.set("upc", props.upc.trim());
  if (props.includeDiscogsFallback === false) params.set("includeDiscogsFallback", "false");

  const res = await fetch(`${API_BASE_URL}/v1/albums/lookup?${params.toString()}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Lookup failed (${res.status})`);
  }
  return (await res.json()) as AlbumLookupResponse;
};
