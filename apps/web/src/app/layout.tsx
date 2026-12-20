import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { SiteHeader } from "@/components/site-header";
import { API_BASE_URL } from "@/lib/api";
import "./globals.css";

export const metadata: Metadata = {
  title: "musica2cd — Turn Streaming Playlists into Physical CD Lists",
  description:
    "Free, open-source web portal & REST API that maps public Spotify, Tidal, Deezer, and Apple Music playlists to official physical CD editions using MusicBrainz.",
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>
          <SiteHeader />
          <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
          <footer className="mt-16 border-t border-[var(--border)] py-8 text-center text-xs text-[var(--text-muted)]">
            <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-4">
              <div className="flex flex-wrap items-center justify-center gap-4">
                <a
                  href="https://github.com/music-stream-match/musica2cd"
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-white"
                >
                  GitHub
                </a>
                <a href="https://discord.gg/mrGKWMSTs2" target="_blank" rel="noreferrer" className="underline hover:text-white">
                  Discord
                </a>
                <a href={`${API_BASE_URL}/v1/docs`} target="_blank" rel="noreferrer" className="underline hover:text-white">
                  REST API Docs
                </a>
                <Link href="/privacy/" className="underline hover:text-white">
                  Privacy Policy
                </Link>
              </div>
              <p>
                Built on local MusicBrainz catalog data,{" "}
                <a href="https://genapire.mobulum.com" target="_blank" rel="noreferrer" className="underline hover:text-white">
                  genapire.mobulum.com
                </a>{" "}
                genres, and{" "}
                <a href="https://api-musica.mobulum.com" target="_blank" rel="noreferrer" className="underline hover:text-white">
                  api-musica.mobulum.com
                </a>{" "}
                mappings. Free &amp; open-source.
              </p>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
