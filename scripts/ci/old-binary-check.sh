#!/usr/bin/env bash
# The rolling release's other half: build the program the deployment replaces, migrate a database with its migrations
# and write a site and a user with its command line, migrate that database forward with this tree's migrations, start
# the old program against the schema, wait for its readiness probe and sign the user in. Then a node of this tree starts
# beside it on the same database, each signs in the user the other release made, and the old one keeps serving after
# this tree's node stops, as a rollback leaves it. The Go test only freezes the previous release's startup audit of the
# checksum table; this starts the old binary itself.
#
# The old program is the release this deployment replaces, production's record first (old-release.sh). Older releases
# are not required to start: a release may make a one-way change while no production node exists, and billing's
# removal of the former fallback markup field is one (docs/domains/billing.md「决策与理由」). Such a change makes this
# check fail; whether to accept that is a release decision.
#
# usage: old-binary-check.sh --current-image IMAGE [--old-ref REF]
#   --current-image   the image built from this tree, used to run the migrations; it must already be pulled
#   --old-ref         the release to start; default old_release_commit in old-release.sh
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
usage="usage: $0 --current-image IMAGE [--old-ref REF]"

current_image=
old_ref=
while [ $# -gt 0 ]; do
  case "$1" in
  --current-image) current_image="${2:?$usage}"; shift 2 ;;
  --old-ref) old_ref="${2:?$usage}"; shift 2 ;;
  *) echo "$usage" >&2; exit 2 ;;
  esac
done
if [ -z "$current_image" ]; then
  echo "$usage" >&2
  exit 2
fi
# shellcheck source=scripts/ci/old-release.sh
. "$repo/scripts/ci/old-release.sh"
old_commit="$(old_release_commit "$old_ref")"
if old_release_predates_baseline "$old_commit"; then
  echo "old binary skipped for the frozen pre-production baseline; static checks schema and seed equivalence"
  exit 0
fi

work="$(mktemp -d)"
pg_name="axiom-old-binary-$$-$RANDOM"
new_name="axiom-old-binary-new-$$-$RANDOM"
valkey_name="axiom-old-binary-valkey-$$-$RANDOM"
old_pid=
cleanup() {
  local status=$?
  if [ -n "$old_pid" ]; then
    kill "$old_pid" 2>/dev/null || true
    for _ in $(seq 1 10); do
      kill -0 "$old_pid" 2>/dev/null || break
      sleep 1
    done
    kill -9 "$old_pid" 2>/dev/null || true
    wait "$old_pid" 2>/dev/null || true
  fi
  docker rm --force "$new_name" "$valkey_name" "$pg_name" > /dev/null 2>&1 || true
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

build_old_release "$old_commit" "$work/old"
cp "$work/old/src/deploy/bin/axiom" "$work/old-axiom"
rm -rf "$work/old"

# A database of its own, created and migrated the way a deployment does it, on a host port run_published picks; the
# container is only named and labelled for teardown and for clean_stale.
postgres_image="${DEPLOY_POSTGRES_IMAGE:-postgres:18.6-alpine}"
postgres_password="$(openssl rand -hex 16)"
app_password="$(openssl rand -hex 16)"
migrator_password="$(openssl rand -hex 16)"
cgroup=()
[ -z "${AXIOM_TEST_CGROUP_PARENT:-}" ] || cgroup=(--cgroup-parent "$AXIOM_TEST_CGROUP_PARENT")
# shellcheck source=scripts/ci/publish.sh
. "$repo/scripts/ci/publish.sh"
database_port="$(run_published "$pg_name" 5432 \
  --label axiom.ci.old-binary-check=true \
  --restart no "${cgroup[@]}" \
  -e POSTGRES_PASSWORD="$postgres_password" -e POSTGRES_DB=axiom \
  -e AXIOM_APP_PASSWORD="$app_password" -e AXIOM_MIGRATOR_PASSWORD="$migrator_password" \
  -v "$repo/deploy/postgres/roles.sh:/docker-entrypoint-initdb.d/roles.sh:ro" \
  "$postgres_image")" || {
  echo "::error::cannot start the old-binary check's database" >&2
  exit 1
}
# The entrypoint's temporary server answers while the roles are created, then shuts down and the final server starts;
# one success can land in that gap. Two probes two seconds apart are on the final server.
database_ready=false
for _ in $(seq 1 60); do
  if docker exec "$pg_name" psql -U postgres -d axiom -Atc 'select 1' > /dev/null 2>&1; then
    sleep 2
    if docker exec "$pg_name" psql -U postgres -d axiom -Atc 'select 1' > /dev/null 2>&1; then
      database_ready=true
      break
    fi
  fi
  sleep 1
done
if [ "$database_ready" != true ]; then
  echo "::error::the old-binary check's database did not become ready" >&2
  docker logs --tail 100 "$pg_name" >&2 || true
  exit 1
fi
migrator_url="postgres://axiom_migrator:$migrator_password@127.0.0.1:$database_port/axiom?sslmode=disable"
app_url="postgres://axiom_app:$app_password@127.0.0.1:$database_port/axiom?sslmode=disable"

# The database as the replaced release leaves it: its own migrations, then a site and a user its own command line
# made, as a deployment's users would have. This tree's migrations then carry it forward, as a release does.
old() { env -i PATH="$PATH" AXIOM_DATABASE_URL="$app_url" "$work/old-axiom" "$@"; }
echo "migrating a database to the old release and writing its data"
env -i PATH="$PATH" AXIOM_MIGRATE_DATABASE_URL="$migrator_url" AXIOM_MIGRATE_CONNECT_TIMEOUT=10s AXIOM_MIGRATE_TIMEOUT=5m \
  "$work/old-axiom" migrate
old site init --name "Old release" --currency USD --console localhost --api api.old.example > /dev/null
user_password="$(openssl rand -hex 16)"
printf '%s\n' "$user_password" | old user create --email old@example.com > /dev/null
echo "migrating it forward to this tree"
docker run --rm --network host \
  -e "AXIOM_MIGRATE_DATABASE_URL=$migrator_url" \
  -e AXIOM_MIGRATE_CONNECT_TIMEOUT=10s -e AXIOM_MIGRATE_TIMEOUT=5m \
  "$current_image" migrate

# The old program starts with only the variables it knows: an AXIOM_* variable its release does not read fails startup.
mkdir -p "$work/keys" "$work/run"
umask 077
for key in master hash identity; do
  printf '1:%s\n' "$(head -c 32 /dev/urandom | base64 | tr -d '\n')" > "$work/keys/$key"
done
# Two core nodes share login state and count each other through Valkey (internal/platform/kv/README.md「配置与启动」), so
# both releases run as a two-node deployment from the start, each under its own node name.
openssl rand -hex 16 > "$work/keys/valkey-password"
valkey_port="$(run_published "$valkey_name" 6379 --label axiom.ci.old-binary-check=true --restart no "${cgroup[@]}" \
  valkey/valkey:9.1.2-alpine valkey-server --save "" --appendonly no --maxmemory 64mb --maxmemory-policy noeviction \
  --requirepass "$(cat "$work/keys/valkey-password")")" || {
  echo "::error::cannot start the old-binary check's Valkey" >&2
  exit 1
}
free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()'; }
probe_port="$(free_port)"
public_port="$(free_port)"
echo "starting the old release $old_commit"
(
  cd "$work/run"
  exec env -i PATH="$PATH" \
    AXIOM_DATABASE_URL="$app_url" \
    AXIOM_MASTER_KEY_FILE="$work/keys/master" \
    AXIOM_KEY_HASH_FILE="$work/keys/hash" \
    AXIOM_IDENTITY_KEY_FILE="$work/keys/identity" \
    AXIOM_PUBLIC_ADDR="127.0.0.1:$public_port" AXIOM_ADMIN_ADDR=127.0.0.1:0 \
    AXIOM_PROBES_ADDR="127.0.0.1:$probe_port" \
    AXIOM_VALKEY_URL="valkey://default@127.0.0.1:$valkey_port" AXIOM_VALKEY_PASSWORD_FILE="$work/keys/valkey-password" \
    AXIOM_CORE_NODES=2 AXIOM_NODE_ID=old-binary-check-old \
    AXIOM_STARTUP_TIMEOUT=60s AXIOM_SHUTDOWN_TIMEOUT=5s \
    "$work/old-axiom" serve
) > "$work/old.log" 2>&1 &
old_pid=$!

# ready PORT PID LOG WHAT: waits for the /readyz on PORT while PID runs, printing LOG's tail when it never comes.
ready() {
  local status
  for _ in $(seq 1 60); do
    kill -0 "$2" 2>/dev/null || break
    status="$(curl --silent --max-time 2 --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$1/readyz" || true)"
    [ "$status" != 200 ] || return 0
    sleep 1
  done
  echo "::error::$4 does not serve /readyz against the new schema" >&2
  echo "--- $4 log ---" >&2
  tail -100 "$3" >&2 || true
  return 1
}
# sign_in PORT EMAIL PASSWORD LOG WHAT: the console's sign-in on the public listener at PORT must succeed.
sign_in() {
  local status
  status="$(jq -cn --arg email "$2" --arg password "$3" '{email:$email, password:$password}' |
    curl --silent --max-time 10 --output /dev/null --write-out '%{http_code}' -H 'Host: localhost' -H 'Origin: http://localhost' \
      -H 'Content-Type: application/json' --data-binary @- "http://127.0.0.1:$1/api/console/v1/auth/sign-in" || true)"
  [ "$status" = 200 ] && return 0
  echo "::error::$5 does not sign in $2: $status" >&2
  tail -100 "$4" >&2 || true
  return 1
}

ready "$probe_port" "$old_pid" "$work/old.log" "the old release $old_commit"
echo "the old release $old_commit serves /readyz against the schema migrated from this tree"
# A rollback keeps the new schema (docs/ops/release.md), so the old release must still serve the users it had.
sign_in "$public_port" old@example.com "$user_password" "$work/old.log" "the old release $old_commit, after the migration forward,"
echo "the old release $old_commit signs in the user it made before the migration forward"

# Side by side, as while a rolling release replaces one node at a time: a node of this tree starts on the same database,
# key ring and Valkey while the old one serves, and a user is made with this tree's command line. Each node signs in
# the user the other release made. Then this tree's node stops, as in a rollback, and the old one still signs in the
# user this tree made: a rollback keeps what the new release wrote.
new_password="$(openssl rand -hex 16)"
printf '%s\n' "$new_password" | docker run --rm -i --network host -e "AXIOM_DATABASE_URL=$app_url" "$current_image" \
  user create --email new@example.com > /dev/null
new_probe_port="$(free_port)"
new_public_port="$(free_port)"
echo "starting this tree's release beside it"
mkdir -p "$work/run-new" # its working directory holds its call-log spill, as $work/run holds the old one's
docker run --detach --name "$new_name" --label axiom.ci.old-binary-check=true --network host --user "$(id -u):$(id -g)" \
  -v "$work/keys:/keys:ro" -v "$work/run-new:/run" -w /run \
  -e "AXIOM_DATABASE_URL=$app_url" \
  -e AXIOM_MASTER_KEY_FILE=/keys/master -e AXIOM_KEY_HASH_FILE=/keys/hash -e AXIOM_IDENTITY_KEY_FILE=/keys/identity \
  -e "AXIOM_PUBLIC_ADDR=127.0.0.1:$new_public_port" -e AXIOM_ADMIN_ADDR=127.0.0.1:0 \
  -e "AXIOM_PROBES_ADDR=127.0.0.1:$new_probe_port" \
  -e "AXIOM_VALKEY_URL=valkey://default@127.0.0.1:$valkey_port" -e AXIOM_VALKEY_PASSWORD_FILE=/keys/valkey-password \
  -e AXIOM_CORE_NODES=2 -e AXIOM_NODE_ID=old-binary-check-new \
  -e AXIOM_STARTUP_TIMEOUT=60s -e AXIOM_SHUTDOWN_TIMEOUT=5s \
  "$current_image" serve > /dev/null
new_ready=false
for _ in $(seq 1 60); do
  [ "$(docker inspect --format '{{.State.Running}}' "$new_name")" = true ] || break
  status="$(curl --silent --max-time 2 --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$new_probe_port/readyz" || true)"
  if [ "$status" = 200 ]; then
    new_ready=true
    break
  fi
  sleep 1
done
docker logs "$new_name" > "$work/new.log" 2>&1 || true
if [ "$new_ready" != true ]; then
  echo "::error::this tree's release does not serve /readyz beside the old one" >&2
  tail -100 "$work/new.log" >&2
  exit 1
fi
sign_in "$new_public_port" old@example.com "$user_password" "$work/new.log" "this tree's release, beside the old one,"
sign_in "$public_port" new@example.com "$new_password" "$work/old.log" "the old release $old_commit, beside this tree's,"
echo "the old release $old_commit and this tree's release serve side by side, each signing in the other's user"
docker stop --time 10 "$new_name" > /dev/null
sign_in "$public_port" new@example.com "$new_password" "$work/old.log" "the old release $old_commit, rolled back to,"
echo "rolled back: the old release $old_commit still signs in the user this tree's release made"
