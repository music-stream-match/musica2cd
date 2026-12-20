import type { AnalysisReport } from "@musica2cd/shared";
import type { LibraryCdItem } from "@/lib/storage";

const escapeCsv = (value: string | number | undefined | null): string => {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const reportToCsv = (report: AnalysisReport): string => {
  const headers = [
    "Artist",
    "Album",
    "CD Status",
    "Match Method",
    "Playlist Tracks Count",
    "Genres",
    "Format",
    "CD Tier",
    "Country",
    "Year",
    "Label",
    "Catalog Number",
    "EAN/Barcode",
    "Reference URL",
  ];

  const rows = report.albums.map(album => {
    const ed = album.canonicalEdition;
    return [
      album.artist,
      album.albumTitle,
      album.cdStatus,
      album.matchMethod,
      album.playlistTracks.length,
      album.genres.join("; "),
      ed?.format ?? "",
      ed?.cdTier ?? "",
      ed?.country ?? "",
      ed?.year ?? "",
      ed?.label ?? "",
      ed?.catalogNumber ?? "",
      ed?.barcode ?? "",
      ed?.referenceUrl ?? "",
    ]
      .map(escapeCsv)
      .join(",");
  });

  return [headers.join(","), ...rows].join("\n");
};

export const reportToMarkdown = (report: AnalysisReport): string => {
  const lines = [
    `# ${report.playlistTitle} — CD Shopping List`,
    "",
    `- **Platform:** ${report.platform}`,
    `- **Albums on CD:** ${report.summary.foundOnCdCount} / ${report.summary.totalAlbums} (${report.summary.cdCoveragePercent}%)`,
    `- **Audiophile editions available:** ${report.summary.audiophileAvailableCount}`,
    "",
    "| Artist | Album | Status | Format | Country | Year | Label | Cat# | EAN |",
    "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
  ];

  for (const album of report.albums) {
    const ed = album.canonicalEdition;
    const status = album.cdStatus === "FOUND" ? "CD" : "No CD";
    lines.push(
      `| ${album.artist} | ${album.albumTitle} | ${status} | ${ed?.format ?? "-"} | ${ed?.country ?? "-"} | ${ed?.year ?? "-"} | ${ed?.label ?? "-"} | ${ed?.catalogNumber ?? "-"} | ${ed?.barcode ?? "-"} |`,
    );
  }

  return lines.join("\n");
};

export const libraryToMarkdown = (items: LibraryCdItem[]): string => {
  const lines = [
    `# musica2cd — CD Shopping List (${items.length})`,
    "",
    "| Artist | Album | Format | Country | Year | EAN | Tracks | Sources |",
    "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
  ];

  for (const item of items) {
    const ed = item.canonicalEdition;
    lines.push(
      `| ${item.artist} | ${item.albumTitle} | ${ed?.format ?? "-"} | ${ed?.country ?? "-"} | ${ed?.year ?? "-"} | ${item.barcode ?? "-"} | ${item.matchedTracksCount} | ${item.sources.join(", ") || "-"} |`,
    );
  }

  return lines.join("\n");
};

export const triggerDownload = (filename: string, content: string, mimeType: string): void => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
