import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center">
      <h1 className="mb-2 text-2xl font-bold text-white">404</h1>
      <p className="mb-6 text-sm text-[var(--text-muted)]">Page not found.</p>
      <Link href="/" className="text-sm font-medium text-[var(--accent)] hover:underline">
        ← Back to musica2cd
      </Link>
    </div>
  );
}
