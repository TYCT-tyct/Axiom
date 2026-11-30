#!/usr/bin/env bash
# Write a production deploy/.env's first version: the four database passwords and the retention job's connection string
# that deploy/compose.yaml needs and deploy/.env.example leaves empty (production never runs `just up`, which writes them
# for a local stack), and the three edge host names the owner still fills in. Refuses an existing file: a new password
# would not open the database the old one created.
#   bash scripts/ops/init-env.sh [FILE]      (default deploy/.env)
set -euo pipefail

file=${1:-deploy/.env}
exists() { echo "init-env: $file exists; nothing changed" >&2; exit 1; }
[ ! -e "$file" ] || exists

# Each secret goes into a variable first: a failed command substitution inside printf would write an empty password.
secret() {
  local value
  value=$(openssl rand -hex 24) && [[ $value =~ ^[0-9a-f]{48}$ ]] || { echo "init-env: openssl cannot make a secret" >&2; exit 1; }
  printf '%s' "$value"
}
postgres=$(secret)
app=$(secret)
migrator=$(secret)
retention=$(secret)

# Not the umask: a default ACL on the directory can widen it. The temporary file is made 0600 explicitly, and nothing is
# written into it until neither group nor others can read it, nor an ACL entry (a + after the mode in the listing).
temp=$(mktemp "$file.XXXXXX")
trap 'rm -f "$temp"' EXIT
chmod 600 "$temp"
# A default ACL leaves named entries on the new file; chmod only zeroes their mask. Strip them.
if [ "$(ls -l "$temp" | cut -c11)" = + ]; then
  command -v setfacl > /dev/null || { echo "init-env: $temp has ACL entries and setfacl is missing: install acl, or run this where the directory has no default ACL; nothing written" >&2; exit 1; }
  setfacl -b "$temp"
fi
if [ "$(stat -c %a "$temp")" != 600 ] || [ "$(ls -l "$temp" | cut -c11)" = + ]; then
  echo "init-env: cannot make $file private (mode or ACL); nothing written" >&2
  exit 1
fi
{
  printf 'AXIOM_POSTGRES_PASSWORD=%s\n' "$postgres"
  printf 'AXIOM_APP_PASSWORD=%s\n' "$app"
  printf 'AXIOM_MIGRATOR_PASSWORD=%s\n' "$migrator"
  printf 'AXIOM_RETENTION_PASSWORD=%s\n' "$retention"
  printf 'AXIOM_RETENTION_DATABASE_URL=postgres://axiom_retention:%s@postgres/axiom?sslmode=disable&pool_max_conns=2\n' "$retention"
  printf 'AXIOM_EDGE_CONSOLE_HOST=\nAXIOM_EDGE_API_HOST=\nAXIOM_EDGE_ADMIN_HOST=\n'
} > "$temp"
# A hard link fails when $file appeared meanwhile, where a rename would silently replace it.
ln "$temp" "$file" 2> /dev/null || exists
echo "wrote $file (mode 600): set the three AXIOM_EDGE_*_HOST names and DEPLOY_IMAGE in it, and keep a copy off this machine"
