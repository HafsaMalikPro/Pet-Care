#!/bin/sh
# Logical backup of the PetCare database (custom format, compressed). Schedule daily and ship the file
# to separate, encrypted, versioned storage. For point-in-time recovery use WAL archiving / managed PITR.
# Usage: DATABASE_URL=postgresql://... ./pg-backup.sh [output-dir]
set -eu
out="${1:-./backups}"
mkdir -p "$out"
file="$out/petcare-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --format=custom --compress=9 --no-owner --no-privileges --file="$file" "$DATABASE_URL"
sha256sum "$file" 2>/dev/null > "$file.sha256" || shasum -a 256 "$file" > "$file.sha256"
echo "$file"
