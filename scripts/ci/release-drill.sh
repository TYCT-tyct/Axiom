#!/usr/bin/env bash
# The release drill (docs/ops/release.md「发布演练」): the previous release and this one, both signed, deployed the way the
# owner deploys them — each from its own source tree, through that tree's scripts/ops/deploy.sh with its release.json and
# the edge's compose file — into a stack of their own. The previous release starts first and its users write the data a
# deployment has (a site, a user with a session, an API key, credit an administrator granted); this release upgrades it
# in place, and the previous one is deployed again as the rollback. After every step, through the edge: the node runs the
# release just deployed, the session from before the step still works, the API key still authenticates, the balance and
# the keys are what was written; the rollback must also serve what this release wrote.
#
# release-check.sh runs it after it built and signed both releases into its loopback registry; nothing here builds.
#
#   release-drill.sh OLD_IMAGE OLD_RECORD OLD_COMMIT NEW_IMAGE NEW_RECORD
#
# The two trees are unpacked one after another into the same directory, as an operator checks out the release in the
# deployment's checkout: Compose's project and its hash of the database service depend on that path, so a different
# directory would look like a database change.
set -euo pipefail

usage="usage: $0 OLD_IMAGE OLD_RECORD OLD_COMMIT NEW_IMAGE NEW_RECORD"
[ $# -eq 5 ] || { echo "$usage" >&2; exit 2; }
old_image=$1 old_record=$2 old_commit=$3 new_image=$4 new_record=$5
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
new_commit="$(git -C "$repo" rev-parse HEAD)"

# The stack is this job's own, named like deploy-check's but with its own prefix, so neither tears down the other.
job="$(python3 "$repo/scripts/deploy_name.py" "${RUNNER_NAME:-local-$(hostname)}" "${GITHUB_WORKSPACE:-$repo}")"
export COMPOSE_PROJECT_NAME="axiom-drill-$job"
unset DEPLOY_IMAGE # the env file below names the release; an exported value would win over it
work="$(mktemp -d)"
tree="$work/tree"
env_file="$work/drill.env"

teardown() {
  docker compose --project-name "$COMPOSE_PROJECT_NAME" down --volumes --timeout 5 > /dev/null 2>&1 || true
  docker image rm --force "axiom-drill-postgres:$job" > /dev/null 2>&1 || true
}
finish() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    for id in $(docker ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME"); do
      echo "::group::$(docker inspect --format '{{.Name}} {{.State.Status}} {{.State.ExitCode}}' "$id")"
      docker logs --tail 200 "$id" 2>&1 || true
      echo "::endgroup::"
    done
  fi
  teardown
  rm -rf "$work"
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
teardown # whatever a killed run on this runner left

# The edge's network has a fixed subnet and proxy address in production; runners on one host each need their own, so
# the job's name picks one of 12,800 /24s in 10.200.0.0-10.249.255.0. Two jobs that drew the same one fail at the
# network's creation, before anything is deployed.
hash="$(printf '%s' "$job" | sha256sum | cut -c1-8)"
subnet="10.$((200 + 0x${hash:0:4} % 50)).$((0x${hash:4:4} % 256))"
console_host=console.drill.example api_host=api.drill.example admin_host=admin.drill.example
umask 077
cat > "$env_file" << EOF
AXIOM_POSTGRES_PASSWORD=$(openssl rand -hex 24)
AXIOM_APP_PASSWORD=$(openssl rand -hex 24)
AXIOM_MIGRATOR_PASSWORD=$(openssl rand -hex 24)
AXIOM_EDGE_CONSOLE_HOST=$console_host
AXIOM_EDGE_API_HOST=$api_host
AXIOM_EDGE_ADMIN_HOST=$admin_host
AXIOM_EDGE_TLS_ISSUER=internal
AXIOM_EDGE_HTTP_PORT=
AXIOM_EDGE_HTTPS_PORT=
AXIOM_EDGE_SUBNET=$subnet.0/24
AXIOM_EDGE_PROXY_ADDRESS=$subnet.10
AXIOM_ADMIN_SOURCES=0.0.0.0/0,::/0
DEPLOY_POSTGRES_IMAGE=axiom-drill-postgres:$job
DEPLOY_RESTART_POLICY=no
DEPLOY_PORT=
DEPLOY_ADMIN_PORT=
DEPLOY_IMAGE=
EOF
umask 022

files=(-f deploy/compose.yaml -f deploy/compose.edge.yaml)
compose() { (cd "$tree" && docker compose "${files[@]}" --env-file "$env_file" "$@"); }

# deploy COMMIT IMAGE RECORD: release.md「选择和核对」 step 4 in COMMIT's checkout. A database whose Compose service or
# build inputs differ from the running one is a database upgrade, which the operator runs with --database: scripts/ops/
# up.sh refuses the plain deployment then, so the drill decides as the operator would, by the same comparison.
deployed=
deploy() {
  local commit=$1 image=$2 record=$3 database=() db want have
  echo "deploying $image from $commit"
  rm -rf "$tree"
  mkdir -p "$tree"
  git -C "$repo" archive --format=tar "$commit" | tar -x -C "$tree"
  sed -i "s|^DEPLOY_IMAGE=.*|DEPLOY_IMAGE=$image|" "$env_file"
  db="$(compose ps --quiet postgres)"
  if [ -n "$db" ]; then
    want="$(compose config --hash postgres | cut -d' ' -f2)"
    have="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$db")"
    if [ "$want" != "$have" ] || ! git -C "$repo" diff --quiet "$deployed" "$commit" -- deploy/postgres; then
      database=(--database)
      echo "the database changed between $deployed and $commit: deploying with --database"
    fi
  fi
  (cd "$tree" && bash scripts/ops/deploy.sh "${files[@]}" --env-file "$env_file" "${database[@]}" "$record")
  deployed=$commit
  https="$(compose port caddy 443)"
  https="${https##*:}"
  edge_ready
}

# edge HOST CURL-ARGS... PATH: a request through the edge as a client of the deployment sends it, on the standard port
# under the surface's own name; a status of 400 or more fails it.
edge() {
  local host=$1 path=${!#}
  curl -fsS --insecure --max-time 30 --connect-to "$host:443:127.0.0.1:$https" -H "Origin: https://$host" \
    -H 'Content-Type: application/json' "${@:2:$#-2}" "https://$host$path"
}
# edge_ready: a fresh edge has no certificate for a name until it has made one, and a replaced node takes a moment to
# be routed to; wait until the console answers through it, so no request that writes is ever retried.
edge_ready() {
  for _ in $(seq 1 30); do
    edge "$console_host" /api/console/v1/version > /dev/null 2>&1 && return 0
    sleep 2
  done
  echo "::error::no answer through the edge for $console_host"
  return 1
}
cookie() { sed -n -E 's/^[Ss]et-[Cc]ookie: ([^;]*axiom_session=[^;]+);.*/\1/p'; }
user_password="$(openssl rand -hex 24)"
# sign_in: the user's session cookie and CSRF token, from a sign-in on the console through the edge.
sign_in() {
  local response
  response="$(jq -cn --arg password "$user_password" '{email:"drill@example.com", password:$password}' |
    edge "$console_host" -D - --data-binary @- /api/console/v1/auth/sign-in | tr -d '\r')" ||
    { echo "::error::$1 does not sign in the drill's user"; return 1; }
  user_cookie="$(cookie <<< "$response")"
  user_csrf="$(sed -n '/^{/p' <<< "$response" | jq -r .csrf_token)"
}
# make_key NAME: a call key, whose text is kept to authenticate with after every later step.
make_key() {
  key_text="$(jq -cn --arg name "$1" '{name:$name}' |
    edge "$console_host" -H "Cookie: $user_cookie" -H "X-CSRF-Token: $user_csrf" --data-binary @- /api/console/v1/keys |
    jq -r .secret)"
}

# check WHAT IMAGE KEYS...: the node answering runs IMAGE; the session the user had before this step still reads the
# balance (credit granted) and exactly the keys named; the key made before the upgrade authenticates on the API host.
check() {
  local what=$1 image=$2 version keys
  shift 2
  version="$(docker run --rm "$image" version)"
  [ "$(edge "$console_host" /api/console/v1/version | jq -r .version)" = "$version" ] ||
    { echo "::error::after $what the node does not run $image ($version)"; return 1; }
  [ "$(edge "$console_host" -H "Cookie: $user_cookie" /api/console/v1/balance | jq -r .balance.amount)" = "$credit" ] ||
    { echo "::error::after $what the session from before it does not read the $credit granted"; return 1; }
  keys="$(edge "$console_host" -H "Cookie: $user_cookie" /api/console/v1/keys | jq -c '[.data[].name] | sort')"
  [ "$keys" = "$(printf '%s\n' "$@" | jq -Rsc 'split("\n")[:-1] | sort')" ] ||
    { echo "::error::after $what the user's keys are $keys, not $*"; return 1; }
  edge "$api_host" -H "Authorization: Bearer $first_key" /api/v1/key > /dev/null ||
    { echo "::error::after $what the API key made before the upgrade does not authenticate"; return 1; }
  echo "after $what the node runs $version and serves the session, the API key, the balance and the keys $keys"
}

# 1. The first deployment, of the previous release, on an empty stack; the key ring is made once and then kept
# (release.md step 4).
deploy "$old_commit" "$old_image" "$old_record"
echo AXIOM_KEYRING_GENERATE=false >> "$env_file"

# The data a deployment's users have written, through the previous release: a site under the edge's three names, a
# user who signs in and makes a key, and credit the first administrator grants after turning on two-step verification.
compose exec -T axiom /axiom site init --name Drill --currency USD --console "$console_host" --api "$api_host" --admin "$admin_host"
printf '%s\n' "$user_password" | compose exec -T axiom /axiom user create --email drill@example.com
admin_password="$(openssl rand -hex 24)"
printf '%s\n' "$admin_password" | compose exec -T axiom /axiom user create --email admin@example.com
compose exec -T axiom /axiom user grant-platform --email admin@example.com --role admin
compose restart axiom # the node loads the site it serves at startup; restart returns before it is ready again
for _ in $(seq 1 120); do
  [ "$(docker inspect --format '{{.State.Health.Status}}' "$(compose ps --quiet axiom)")" != healthy ] || break
  sleep 1
done
edge_ready
sign_in "the first deployment"
make_key "before the upgrade"
first_key=$key_text
account="$(edge "$console_host" -H "Cookie: $user_cookie" /api/console/v1/session | jq -r .account)"
admin() { edge "$admin_host" "$@"; }
signed_in="$(jq -cn --arg password "$admin_password" '{email:"admin@example.com", password:$password}' |
  admin -D - --data-binary @- /api/admin/v1/auth/sign-in | tr -d '\r')"
admin_cookie="$(cookie <<< "$signed_in")"
csrf="$(sed -n '/^{/p' <<< "$signed_in" | jq -r .csrf_token)"
secret="$(admin -X POST -H "Cookie: $admin_cookie" -H "X-CSRF-Token: $csrf" /api/admin/v1/auth/totp/setup | jq -r .secret)"
enabled="$(jq -cn --arg secret "$secret" --arg password "$admin_password" --arg code "$(python3 "$repo/scripts/ci/totp.py" "$secret")" \
  '{secret:$secret, password:$password, code:$code}' |
  admin -D - -H "Cookie: $admin_cookie" -H "X-CSRF-Token: $csrf" --data-binary @- /api/admin/v1/auth/totp/confirm | tr -d '\r')"
admin_cookie="$(cookie <<< "$enabled")"
csrf="$(sed -n '/^{/p' <<< "$enabled" | jq -r .csrf_token)"
credit=5000000000 # five units of the site's currency, in billionths
jq -cn --arg amount "$credit" '{amount:{amount:$amount, currency:"USD"}, reason:"release drill"}' |
  admin -o /dev/null -H "Cookie: $admin_cookie" -H "X-CSRF-Token: $csrf" -H "Idempotency-Key: $(cat /proc/sys/kernel/random/uuid)" \
    --data-binary @- "/api/admin/v1/accounts/$account/credit-grants"
unset admin_password admin_cookie csrf secret signed_in enabled
check "the first deployment" "$old_image" "before the upgrade"

# 2. The upgrade: this release over the running previous one. The session from step 1 is checked, then the new node
# writes a key of its own.
deploy "$new_commit" "$new_image" "$new_record"
check "the upgrade" "$new_image" "before the upgrade"
make_key "after the upgrade"

# 3. The rollback: the previous release again, on the schema this release migrated, serving what this release wrote,
# with the session that signed in before the upgrade.
deploy "$old_commit" "$old_image" "$old_record"
check "the rollback" "$old_image" "before the upgrade" "after the upgrade"
echo "release drill passed: $old_commit deployed, upgraded to $new_commit and rolled back"
