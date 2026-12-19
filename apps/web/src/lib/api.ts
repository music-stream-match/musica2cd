import type { AnalysisJob, AnalysisReport } from "@musica2cd/shared";

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "https://api.musica2cd.mobulum.com").replace(/\/+$/, "");

export type AnalyzeResponse =
  | { cached: true; report: AnalysisReport }
  | { cached: false; jobId: string; status: string; statusUrl: string };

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
