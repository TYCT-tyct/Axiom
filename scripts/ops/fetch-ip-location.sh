#!/usr/bin/env bash
# Fetches the IP location database a node reads (AXIOM_IP_LOCATION_DB; internal/platform/iplocation/README.md) into DIR as
# city.mmdb, replacing it atomically: a node that has the old file mapped keeps reading the old one until it restarts.
#
#   scripts/ops/fetch-ip-location.sh DIR [geolite2|dbip]
#
# geolite2 (the default) is MaxMind's GeoLite2-City, which names cities in Chinese. It needs a free MaxMind account and a
# licence key, read from MAXMIND_ACCOUNT_ID and MAXMIND_LICENSE_KEY. dbip is DB-IP's City Lite: no account, but its cities
# and provinces have English names only. Both licences ask for a credit, which the console shows by itself.
set -euo pipefail

die() {
  printf 'fetch-ip-location: %s\n' "$*" >&2
  exit 1
}

[ $# -ge 1 ] && [ $# -le 2 ] || die "usage: fetch-ip-location.sh DIR [geolite2|dbip]"
dir=$1
source=${2:-geolite2}
[ -d "$dir" ] || die "$dir is not a directory"

tmp="$(mktemp "$dir/.city.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

case $source in
geolite2)
  [ -n "${MAXMIND_ACCOUNT_ID:-}" ] && [ -n "${MAXMIND_LICENSE_KEY:-}" ] ||
    die "geolite2 needs MAXMIND_ACCOUNT_ID and MAXMIND_LICENSE_KEY (a free account at https://www.maxmind.com)"
  # The credentials go to curl on its standard input, not its command line, which other users can read.
  printf 'user = "%s:%s"\n' "$MAXMIND_ACCOUNT_ID" "$MAXMIND_LICENSE_KEY" |
    curl --fail --silent --show-error --location --config - \
      "https://download.maxmind.com/geoip/databases/GeoLite2-City/download?suffix=tar.gz" |
    tar -xzO --wildcards '*/GeoLite2-City.mmdb' > "$tmp"
  ;;
dbip)
  # DB-IP publishes a month's file early in that month, so the first days fall back to the month before.
  fetched=false
  for month in "$(date -u +%Y-%m)" "$(date -u -d '1 month ago' +%Y-%m)"; do
    if curl --fail --silent --location "https://download.db-ip.com/free/dbip-city-lite-$month.mmdb.gz" | gunzip > "$tmp"; then
      fetched=true
      break
    fi
  done
  $fetched || die "no DB-IP City Lite file for this month or the last"
  ;;
*)
  die "unknown source $source: want geolite2 or dbip"
  ;;
esac

# A truncated download has no metadata, which sits at the end, and the node would refuse to start on it: check here.
[ "$(stat -c %s "$tmp")" -gt 1000000 ] && tail -c 131072 "$tmp" | grep -aq 'MaxMind.com' ||
  die "the download is not a MaxMind-format database"
chmod 644 "$tmp"
mv "$tmp" "$dir/city.mmdb"
printf 'fetch-ip-location: wrote %s/city.mmdb; restart the nodes to read it\n' "$dir"
