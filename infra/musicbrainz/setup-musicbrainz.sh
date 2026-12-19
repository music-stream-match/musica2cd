#!/usr/bin/env bash
set -euo pipefail

# musica2cd MusicBrainz mirror bootstrap script.
# Uses the official metabrainz/musicbrainz-docker repository so custom PostgreSQL
# extensions (musicbrainz_collate, musicbrainz_unaccent) are built properly.
# All heavy data (pgdata + dbdump) stays on Docker named volumes under /var/lib/docker
# (187G XFS on VM 200), keeping the 30G root filesystem (/) clean.

STACK_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$STACK_DIR"

if [[ ! -f .env ]]; then
  echo "ERROR: .env not found. Copy .env.example to .env and set MB_READONLY_PASSWORD first."
  exit 1
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

if [[ -z "${MB_READONLY_PASSWORD:-}" ]]; then
  echo "ERROR: MB_READONLY_PASSWORD is empty in .env"
  exit 1
fi

if [[ ! -d musicbrainz-docker ]]; then
  echo "[1/5] Cloning official metabrainz/musicbrainz-docker repository..."
  git clone --depth 1 https://github.com/metabrainz/musicbrainz-docker.git musicbrainz-docker
else
  echo "[1/5] musicbrainz-docker already cloned, skipping clone."
fi

cd musicbrainz-docker

echo "[2/5] Installing musica2cd network override..."
mkdir -p local/compose
cp "$STACK_DIR/docker-compose.musica2cd.yml" local/compose/musica2cd-network.yml

if [[ ! -f .env ]]; then
  admin/configure add local/compose/musica2cd-network.yml
fi
if ! grep -q "musica2cd-network.yml" .env 2>/dev/null; then
  echo "COMPOSE_FILE=${COMPOSE_FILE:-docker-compose.yml}:local/compose/musica2cd-network.yml" >> .env
fi

if [[ -n "${REPLICATION_TOKEN:-}" ]]; then
  echo "Configuring MetaBrainz replication token..."
  admin/configure add replication-token
  mkdir -p local/secrets
  printf '%s' "$REPLICATION_TOKEN" > local/secrets/metabrainz_access_token
fi

echo "[3/5] Building official MusicBrainz db and server images..."
docker compose build db musicbrainz

echo "[4/5] Fetching & importing latest MusicBrainz dump into named volumes (~25-45 min)..."
docker compose run --rm musicbrainz createdb.sh -fetch

echo "[5/5] Starting db and creating read-only user mb_readonly..."
docker compose up -d db
until docker compose exec -T db pg_isready -U musicbrainz -d musicbrainz_db >/dev/null 2>&1; do
  sleep 2
done

docker compose exec -T db psql -U musicbrainz -d musicbrainz_db \
  -v ON_ERROR_STOP=1 \
  -v mb_readonly_password="${MB_READONLY_PASSWORD}" \
  -f - < "$STACK_DIR/init-readonly.sql"

echo ""
echo "Done! MusicBrainz mirror is ready on Docker network 'musica2cd-mb-net'."
echo "  Host alias: musicbrainz-db | DB: musicbrainz_db | User: mb_readonly"
echo "Note: To enable hourly replication updates (requires REPLICATION_TOKEN), run:"
echo "  cd $STACK_DIR/musicbrainz-docker && docker compose up -d"
