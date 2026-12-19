import { Suspense } from "react";
import { ReportView } from "@/components/report-view";

export default function ReportPage() {
  return (
    <Suspense fallback={<p className="py-16 text-center text-sm text-[var(--text-muted)]">Loading…</p>}>
      <ReportView />
    </Suspense>
  );
}
