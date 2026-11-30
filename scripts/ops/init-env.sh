#!/usr/bin/env bash
# Write a production deploy/.env's first version: the four database passwords and the retention job's connection string
# that deploy/compose.yaml needs and deploy/.env.example leaves empty (production never runs `just up`, which writes them
# for a local stack), and the three edge host names the owner still fills in. Refuses an existing file: a new password
# would not open the database the old one created.
#   bash scripts/ops/init-env.sh [FILE]      (default deploy/.env)
set -euo pipefail

file=${1:-deploy/.env}
umask 077
secret() { openssl rand -hex 24; }
retention=$(secret)
# noclobber makes the redirect itself fail on an existing file, with no window between a test and the write.
set -o noclobber
{
  printf 'AXIOM_POSTGRES_PASSWORD=%s\n' "$(secret)"
  printf 'AXIOM_APP_PASSWORD=%s\n' "$(secret)"
  printf 'AXIOM_MIGRATOR_PASSWORD=%s\n' "$(secret)"
  printf 'AXIOM_RETENTION_PASSWORD=%s\n' "$retention"
  printf 'AXIOM_RETENTION_DATABASE_URL=postgres://axiom_retention:%s@postgres/axiom?sslmode=disable&pool_max_conns=2\n' "$retention"
  printf 'AXIOM_EDGE_CONSOLE_HOST=\nAXIOM_EDGE_API_HOST=\nAXIOM_EDGE_ADMIN_HOST=\n'
} > "$file" || { echo "init-env: $file exists or cannot be written; nothing changed" >&2; exit 1; }
echo "wrote $file (mode 600): set the three AXIOM_EDGE_*_HOST names and DEPLOY_IMAGE in it, and keep a copy off this machine"
