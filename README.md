# musica2cd — Streaming Playlist to Physical CD Editions (Web + REST API)

Free, open-source portal and public REST API that converts public streaming playlists (**Spotify, Tidal, Deezer, Apple Music**) into structured lists of **official physical CD editions** (EAN/barcode, catalog number, label, country, year, disc count, tracklist, plus audiophile editions like **SACD / SHM-CD / HDCD**) using a local **MusicBrainz** PostgreSQL mirror, enriched with genres from [`genapire.mobulum.com`](https://genapire.mobulum.com) and cross-platform track ID mappings from [`api-musica.mobulum.com`](https://api-musica.mobulum.com).

## Architecture

```mermaid
flowchart TD
    User["Browser / REST API Client"]
    GHP["GitHub Pages (Next.js static export)"]
    CFW["Cloudflare Worker (Rate Limit / Edge Cache / CORS)"]
    Tunnel["cloudflared (Outbound Tunnel)"]
    API["Fastify 5 REST API + OpenAPI 3.1 (/v1/docs)"]
    Worker["BullMQ Worker"]
    Redis[("Redis")]
    AppDB[("PostgreSQL (app_db)")]
    MBDB[("MusicBrainz Mirror (PostgreSQL RO)")]

    User --> GHP
    User --> CFW
    GHP -.-> CFW
    CFW --> Tunnel
    Tunnel --> API
    API --> Redis
    API --> AppDB
    API --> MBDB
    Worker --> Redis
    Worker --> AppDB
    Worker --> MBDB
```

## Key Design Decisions

- **Strict 1:1 album mapping (MVP):** Groups playlist tracks strictly by their playlist album. Digital-only singles/albums without an official CD edition are explicitly marked `NOT_FOUND_ON_CD` alongside `availableOtherFormats` (e.g. `Digital Media`, `12" Vinyl`).
- **Official CD filtering:** Only `status = Official` releases. Excludes `Bootleg`, `Promotion`, `Pseudo-Release`, and `CD-R`. Picks 1 canonical CD (preferring EU/PL/Worldwide, valid barcode, standard CD, label + catalog number) while exposing all official editions (including audiophile tiers: `SACD`, `Hybrid SACD`, `SHM-CD`, `HDCD`, `Blu-spec CD`).
- **Zero shared DB coupling:** Communicates with `genapire.mobulum.com` and `api-musica.mobulum.com` solely via cached HTTP calls.
- **No user login required:** Public playlist URLs only, free open REST API with per-IP rate limiting at Cloudflare Worker edge.
- **Phase 2 ready:** Model includes optional `digitalFlacOffers` extension point to surface Bandcamp/Qobuz/7digital links (starting from `l_release_url` / `l_release_group_url` already inside the local MusicBrainz mirror).

## Monorepo Layout

```text
musica2cd/
├── apps/
│   ├── api/                 # Fastify 5 + OpenAPI 3.1 + Drizzle ORM + MusicBrainz RO lookup
│   ├── worker/              # BullMQ background playlist analyzer
│   ├── web/                 # Next.js (App Router, output: "export") -> GitHub Pages
│   └── edge-worker/         # Cloudflare Worker (rate limit, edge cache, CORS, tunnel proxy)
├── packages/
│   ├── shared/              # Zod schemas, URL parsers, normalization, 1:1 grouping, CD ranking
│   ├── streaming-clients/   # Deezer, Tidal, Spotify (API + Pathfinder fallback), Apple Music, api-musica, genapire
│   └── musicbrainz-client/  # Read-only SQL queries against local MusicBrainz + optional Discogs fallback
├── infra/
│   ├── musicbrainz/         # Docker Compose stack for local MusicBrainz mirror (named volumes only)
│   └── origin/              # Docker Compose stack for api, worker, app-db, redis, cloudflared
└── .github/workflows/       # CI, GitHub Pages deploy, Cloudflare Worker deploy
```

## Quick Start (Local Development)

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## MusicBrainz Mirror Setup (Proxmox Docker Host)

On VM 200 (`docker`), `/var/lib/docker` has been expanded online to **187 GB XFS** (all heavy data lives on Docker named volumes; `/` is only 30 GB).

```bash
ssh docker
cd /opt/stacks/musica2cd-musicbrainz
cp .env.example .env
# Edit .env to set strong POSTGRES_PASSWORD, MB_READONLY_PASSWORD, and optional REPLICATION_TOKEN
nano .env
./setup-musicbrainz.sh
```

After verifying the mirror imports cleanly, you can delete the downloaded `.tar.bz2` archive from the named volume to reclaim ~10–15 GB:

```bash
docker run --rm -v musica2cd-mb-dump:/media/dbdump alpine rm -f /media/dbdump/*.tar.bz2
```

## Starting the Origin Stack

```bash
cd infra/origin
cp .env.example .env
# Configure API secrets, ORIGIN_SECRET, CF_TUNNEL_TOKEN, and MusicBrainz readonly password
docker compose up -d --build
```

## REST API Examples

```bash
# Submit playlist for analysis
curl -X POST https://api.musica2cd.mobulum.com/v1/analyze \
  -H "Content-Type: application/json" \
  -d '{"url": "https://www.deezer.com/playlist/908622995"}'

# Poll job progress
curl https://api.musica2cd.mobulum.com/v1/jobs/<jobId>

# Fetch completed report
curl https://api.musica2cd.mobulum.com/v1/reports/<reportId>

# Single album CD lookup
curl "https://api.musica2cd.mobulum.com/v1/albums/lookup?artist=Pink+Floyd&album=The+Dark+Side+of+the+Moon"

# Interactive OpenAPI 3.1 docs
open https://api.musica2cd.mobulum.com/v1/docs
```

## License

MIT
