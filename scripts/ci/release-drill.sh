#!/usr/bin/env bash
# The release drill (docs/ops/release.md「发布演练」): the previous release and this one, both signed, deployed the way the
# owner deploys them — each from its own source tree, through that tree's scripts/ops/deploy.sh with its release.json —
# into a stack of their own. The previous release starts first and its users write the data a deployment has (a site, a
# user with a session, an API key, credit an administrator granted); this release upgrades it in place, and the
# previous one is deployed again as the rollback. After every step the node answering must run the release just
# deployed and still serve that data, and the rollback must also serve what this release wrote.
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

umask 077
cat > "$env_file" << EOF
AXIOM_POSTGRES_PASSWORD=$(openssl rand -hex 24)
AXIOM_APP_PASSWORD=$(openssl rand -hex 24)
AXIOM_MIGRATOR_PASSWORD=$(openssl rand -hex 24)
DEPLOY_POSTGRES_IMAGE=axiom-drill-postgres:$job
DEPLOY_RESTART_POLICY=no
DEPLOY_PORT=
DEPLOY_ADMIN_PORT=
DEPLOY_IMAGE=
EOF
umask 022

compose() { (cd "$tree" && docker compose -f deploy/compose.yaml --env-file "$env_file" "$@"); }

# deploy COMMIT IMAGE RECORD [--database]: release.md「选择和核对」 step 4 in COMMIT's checkout.
deploy() {
  local commit=$1 image=$2 record=$3
  shift 3
  echo "deploying $image from $commit $*"
  rm -rf "$tree"
  mkdir -p "$tree"
  git -C "$repo" archive --format=tar "$commit" | tar -x -C "$tree"
  sed -i "s|^DEPLOY_IMAGE=.*|DEPLOY_IMAGE=$image|" "$env_file"
  (cd "$tree" && bash scripts/ops/deploy.sh --env-file "$env_file" "$@" "$record")
  public="$(compose port axiom 8080)"
  public="${public##*:}"
  admin="$(compose port axiom 8082)"
  admin="${admin##*:}"
}

console() { curl -sS -H 'Host: localhost' -H 'Origin: http://localhost' -H 'Content-Type: application/json' "$@"; }
cookie() { sed -n -E 's/^[Ss]et-[Cc]ookie: ([^;]*axiom_session=[^;]+);.*/\1/p'; }
user_password="$(openssl rand -hex 24)"
# sign_in: the user's session cookie and CSRF token, from a sign-in on the node now deployed.
sign_in() {
  local response
  response="$(jq -cn --arg password "$user_password" '{email:"drill@example.com", password:$password}' |
    console -f -D - --data-binary @- "http://127.0.0.1:$public/api/console/v1/auth/sign-in" | tr -d '\r')" ||
    { echo "::error::$1 does not sign in the drill's user"; return 1; }
  user_cookie="$(cookie <<< "$response")"
  user_csrf="$(sed -n '/^{/p' <<< "$response" | jq -r .csrf_token)"
}
make_key() {
  jq -cn --arg name "$1" '{name:$name}' |
    console -f -o /dev/null -H "Cookie: $user_cookie" -H "X-CSRF-Token: $user_csrf" --data-binary @- \
      "http://127.0.0.1:$public/api/console/v1/keys"
}

# check WHAT IMAGE KEYS...: the node answering runs IMAGE, signs the user in, and shows the user's balance and exactly
# the keys named.
check() {
  local what=$1 image=$2 version keys
  shift 2
  version="$(docker run --rm "$image" version)"
  [ "$(console -f "http://127.0.0.1:$public/api/console/v1/version" | jq -r .version)" = "$version" ] ||
    { echo "::error::after $what the node does not run $image ($version)"; return 1; }
  sign_in "$what"
  [ "$(console -f -H "Cookie: $user_cookie" "http://127.0.0.1:$public/api/console/v1/balance" | jq -r .balance.amount)" = "$credit" ] ||
    { echo "::error::after $what the user's balance is not the $credit granted"; return 1; }
  keys="$(console -f -H "Cookie: $user_cookie" "http://127.0.0.1:$public/api/console/v1/keys" | jq -c '[.data[].name] | sort')"
  [ "$keys" = "$(printf '%s\n' "$@" | jq -Rsc 'split("\n")[:-1] | sort')" ] ||
    { echo "::error::after $what the user's keys are $keys, not $*"; return 1; }
  echo "after $what the node runs $version and serves the user, the balance and the keys $keys"
}

# 1. The first deployment, of the previous release, on an empty stack; the key ring is made once and then kept
# (release.md step 4).
deploy "$old_commit" "$old_image" "$old_record"
echo AXIOM_KEYRING_GENERATE=false >> "$env_file"

# The data a deployment's users have written, through the previous release: a site with an admin domain, a user who
# signs in and makes a key, and credit the first administrator grants after turning on two-step verification.
compose exec -T axiom /axiom site init --name Drill --currency USD --console localhost --api api.drill.example --admin localhost:8082
printf '%s\n' "$user_password" | compose exec -T axiom /axiom user create --email drill@example.com
admin_password="$(openssl rand -hex 24)"
printf '%s\n' "$admin_password" | compose exec -T axiom /axiom user create --email admin@example.com
compose exec -T axiom /axiom user grant-platform --email admin@example.com --role admin
compose restart axiom # the node loads the site it serves at startup; restart returns before it is ready again
for _ in $(seq 1 120); do
  [ "$(docker inspect --format '{{.State.Health.Status}}' "$(compose ps --quiet axiom)")" != healthy ] || break
  sleep 1
done
public="$(compose port axiom 8080)"
public="${public##*:}"
admin="$(compose port axiom 8082)"
admin="${admin##*:}"
sign_in "the first deployment"
make_key "before the upgrade"
account="$(console -f -H "Cookie: $user_cookie" "http://127.0.0.1:$public/api/console/v1/session" | jq -r .account)"
admin_api="http://127.0.0.1:$admin/api/admin/v1"
admin_curl() { curl -sS -H 'Host: localhost:8082' -H 'Origin: http://localhost:8082' -H 'Content-Type: application/json' "$@"; }
signed_in="$(jq -cn --arg password "$admin_password" '{email:"admin@example.com", password:$password}' |
  admin_curl -f -D - --data-binary @- "$admin_api/auth/sign-in" | tr -d '\r')"
admin_cookie="$(cookie <<< "$signed_in")"
csrf="$(sed -n '/^{/p' <<< "$signed_in" | jq -r .csrf_token)"
secret="$(admin_curl -f -X POST -H "Cookie: $admin_cookie" -H "X-CSRF-Token: $csrf" "$admin_api/auth/totp/setup" | jq -r .secret)"
enabled="$(jq -cn --arg secret "$secret" --arg password "$admin_password" --arg code "$(python3 "$repo/scripts/ci/totp.py" "$secret")" \
  '{secret:$secret, password:$password, code:$code}' |
  admin_curl -f -D - -H "Cookie: $admin_cookie" -H "X-CSRF-Token: $csrf" --data-binary @- "$admin_api/auth/totp/confirm" | tr -d '\r')"
admin_cookie="$(cookie <<< "$enabled")"
csrf="$(sed -n '/^{/p' <<< "$enabled" | jq -r .csrf_token)"
credit=5000000000 # five units of the site's currency, in billionths
jq -cn --arg amount "$credit" '{amount:{amount:$amount, currency:"USD"}, reason:"release drill"}' |
  admin_curl -f -o /dev/null -H "Cookie: $admin_cookie" -H "X-CSRF-Token: $csrf" -H "Idempotency-Key: $(cat /proc/sys/kernel/random/uuid)" \
    --data-binary @- "$admin_api/accounts/$account/credit-grants"
unset admin_password admin_cookie csrf secret signed_in enabled
check "the first deployment" "$old_image" "before the upgrade"

# A change to the database's build inputs is a database upgrade, which the operator runs with --database (release.md
# step 4); the same holds in both directions.
database=()
git -C "$repo" diff --quiet "$old_commit" HEAD -- deploy/postgres || database=(--database)

# 2. The upgrade: this release over the running previous one. The new node writes a key of its own.
deploy HEAD "$new_image" "$new_record" "${database[@]}"
check "the upgrade" "$new_image" "before the upgrade"
make_key "after the upgrade"

# 3. The rollback: the previous release again, on the schema this release migrated, serving what this release wrote.
deploy "$old_commit" "$old_image" "$old_record" "${database[@]}"
check "the rollback" "$old_image" "before the upgrade" "after the upgrade"
echo "release drill passed: $old_commit deployed, upgraded to $(git -C "$repo" rev-parse HEAD) and rolled back"
