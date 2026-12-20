import { Disc3 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { API_BASE_URL } from "@/lib/api";
import "./globals.css";

export const metadata: Metadata = {
  title: "musica2cd — Turn Streaming Playlists into Physical CD Lists",
  description:
    "Free, open-source web portal & REST API that maps public Spotify, Tidal, Deezer, and Apple Music playlists to official physical CD editions using MusicBrainz.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>
          <header className="border-b border-[var(--border)] bg-[var(--surface)]/80 backdrop-blur">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
              <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-white">
                <Disc3 className="h-6 w-6 text-[var(--accent)]" />
                <span>
                  musica<span className="text-[var(--accent)]">2cd</span>
                </span>
              </Link>
              <nav className="flex items-center gap-5 text-sm text-[var(--text-muted)]">
                <a
                  href={`${API_BASE_URL}/v1/docs`}
                  target="_blank"
                  rel="noreferrer"
                  className="transition hover:text-white"
                >
                  REST API Docs
                </a>
                <a
                  href="https://genapire.mobulum.com"
                  target="_blank"
                  rel="noreferrer"
                  className="hidden transition hover:text-white sm:inline"
                >
                  genapire
                </a>
                <a
                  href="https://musica.mobulum.com"
                  target="_blank"
                  rel="noreferrer"
                  className="hidden transition hover:text-white sm:inline"
                >
                  musica
                </a>
                <Link href="/privacy/" className="transition hover:text-white">
                  Privacy Policy
                </Link>
              </nav>
            </div>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">{children}</main>
          <footer className="mt-16 border-t border-[var(--border)] py-8 text-center text-xs text-[var(--text-muted)]">
            <p>
              Built on local MusicBrainz catalog data,{" "}
              <a href="https://genapire.mobulum.com" className="underline hover:text-white">
                genapire.mobulum.com
              </a>{" "}
              genres, and{" "}
              <a href="https://api-musica.mobulum.com" className="underline hover:text-white">
                api-musica.mobulum.com
              </a>{" "}
              mappings. Open & free. ·{" "}
              <Link href="/privacy/" className="underline hover:text-white">
                Privacy Policy
              </Link>
            </p>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
