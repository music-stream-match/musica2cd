"use client";

import { Disc3, Library, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_BASE_URL } from "@/lib/api";
import { useMusica2CdStore } from "@/lib/storage";

const normalizePath = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, "") : p);

export const SiteHeader = () => {
  const pathname = normalizePath(usePathname() || "/");
  const { wishlist, hydrated } = useMusica2CdStore();

  const isAnalyze = pathname === "/" || pathname.startsWith("/report");
  const isSearch = pathname.startsWith("/search");
  const isLibrary = pathname.startsWith("/library");

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-white">
          <img src="/logo.png" alt="musica2cd" className="h-8 w-8 rounded-lg border border-[var(--border)] object-cover" />
          <span>
            musica<span className="text-[var(--accent)]">2cd</span>
          </span>
        </Link>

        <nav className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1 text-xs font-medium sm:text-sm">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              isAnalyze ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-white"
            }`}
          >
            <Disc3 className="h-3.5 w-3.5" />
            Analyze
          </Link>
          <Link
            href="/search/"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              isSearch ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-white"
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            Search
          </Link>
          <Link
            href="/library/"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
              isLibrary ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "text-[var(--text-muted)] hover:text-white"
            }`}
          >
            <Library className="h-3.5 w-3.5" />
            Library
            {hydrated && wishlist.length > 0 && (
              <span className="ml-0.5 rounded-full bg-[var(--accent)]/20 px-1.5 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                {wishlist.length}
              </span>
            )}
          </Link>
        </nav>

        <div className="hidden items-center gap-4 text-xs text-[var(--text-muted)] md:flex">
          <a href={`${API_BASE_URL}/v1/docs`} target="_blank" rel="noreferrer" className="transition hover:text-white">
            REST API
          </a>
          <a
            href="https://github.com/music-stream-match/musica2cd"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-white"
          >
            GitHub
          </a>
          <a href="https://discord.gg/mrGKWMSTs2" target="_blank" rel="noreferrer" className="transition hover:text-white">
            Discord
          </a>
          <Link href="/privacy/" className="transition hover:text-white">
            Privacy
          </Link>
        </div>
      </div>
    </header>
  );
};
