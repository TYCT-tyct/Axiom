# Sourced by the CI checks that run the release a deployment replaces (old-binary-check.sh, release-drill.sh): which
# commit that is, and its program built without its frontend. Callers set repo to the repository's root.

# old_release_commit [REF]: the commit of the release this deployment replaces, one ancestor of HEAD and not HEAD.
#
# Production's record wins: AXIOM_PRODUCTION_RELEASE when set, else the newest annotated production/<UTC time> tag
# (docs/ops/release.md「发布记录」) that is not HEAD itself. A tag is pushed on every deploy and every rollback, so the
# newest one is what production runs; when that is HEAD (a rerun of the release's own run), the one before it is what
# HEAD replaced. Before the first production deploy there is no tag, and the release replaced is the one before this
# change: BASE for a train (the commit it was assembled on), the base named by a main landing's Train trailer, or HEAD^.
old_release_commit() {
  local ref=${1:-} head tag commit
  head="$(git -C "$repo" rev-parse HEAD)"
  if [ -z "$ref" ] && [ -n "${AXIOM_PRODUCTION_RELEASE:-}" ]; then
    ref="$AXIOM_PRODUCTION_RELEASE"
  fi
  if [ -z "$ref" ]; then
    # Only the record's own form counts: an annotated tag named production/YYYYMMDDTHHMMSSZ. In that fixed form name
    # order is time order; creator dates would follow whoever's clock tagged, and a lightweight or otherwise named tag
    # (production/latest) is not a deploy record.
    for tag in $(git -C "$repo" for-each-ref --sort=-refname --format='%(objecttype) %(refname)' refs/tags/production/ |
      sed -n 's|^tag \(refs/tags/production/[0-9]\{8\}T[0-9]\{6\}Z\)$|\1|p'); do
      commit="$(git -C "$repo" rev-parse --verify "$tag^{commit}")"
      if [ "$commit" != "$head" ]; then
        ref="$commit"
        break
      fi
    done
  fi
  if [ -z "$ref" ] && [ -n "${BASE:-}" ]; then
    ref="$BASE"
  fi
  if [ -z "$ref" ]; then
    # A push to main lands a whole train at once. The tip's trailer names the base the train was assembled on, so the
    # old release is that base, not the car before the tip: intermediate cars never existed on main as releases.
    ref="$(git -C "$repo" log -1 --format=%B HEAD | sed -n 's/^Train: #[0-9][0-9]* [0-9a-f]\{40\} on \([0-9a-f]\{40\}\)$/\1/p' | tail -1)"
    ref="${ref:-HEAD^}"
  fi
  # The old release must be an ancestor: a divergent commit's schema is not the one this deployment replaces.
  commit="$(git -C "$repo" rev-parse --verify "$ref^{commit}")" || {
    echo "::error::cannot resolve the old release $ref" >&2
    return 1
  }
  git -C "$repo" merge-base --is-ancestor "$commit" HEAD || {
    echo "::error::the old release $commit is not an ancestor of HEAD" >&2
    return 1
  }
  [ "$commit" != "$head" ] || {
    echo "::error::the old release is HEAD; there is no older release to start" >&2
    return 1
  }
  echo "$commit"
}

# old_release_predates_baseline COMMIT: succeeds when COMMIT's migrations are the history the approved pre-production
# baseline replaced. No release predates the baseline, and that history cannot satisfy an old binary; static proves
# the baseline's equivalence instead.
old_release_predates_baseline() {
  python3 - "$repo" "$1" <<'PYCODE'
import os
import sys
os.chdir(sys.argv[1])
sys.path.insert(0, sys.argv[1] + "/scripts")
from migration_order import baseline_transition
sys.exit(0 if baseline_transition(sys.argv[2]) else 1)
PYCODE
}

# build_old_release COMMIT DIR: COMMIT's tree in DIR/src and its program in DIR/src/deploy/bin/axiom, where its own
# deploy/Dockerfile expects it. The tree is tracked with NOT_BUILT.txt in place of a frontend, and its pages cannot
# affect whether it reads the new schema: a minimal embedded frontend lets it start without the old Node toolchain and
# minutes of frontend build. Every app needs an entry page and the build a content security policy.
build_old_release() {
  local commit=$1 dir=$2 frontend app
  echo "building the old release $commit"
  mkdir -p "$dir/src"
  git -C "$repo" archive --format=tar "$commit" | tar -x -C "$dir/src"
  frontend="$dir/src/internal/platform/webui/build"
  [ -d "$frontend" ] || {
    echo "::error::the old release has no internal/platform/webui/build" >&2
    return 1
  }
  mkdir -p "$frontend/site" "$frontend/console" "$frontend/admin"
  printf "default-src 'self'\n" > "$frontend/content-security-policy.txt"
  for app in site console admin; do
    printf '<!doctype html><title>%s</title>\n' "$app" > "$frontend/$app/index.html"
  done
  rm -f "$frontend/NOT_BUILT.txt"
  mkdir -p "$dir/src/deploy/bin"
  (
    cd "$dir/src"
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 timeout 300s go build -trimpath -buildvcs=false -o deploy/bin/axiom ./cmd/axiom
  ) || {
    echo "::error::cannot build the old release $commit" >&2
    return 1
  }
}
