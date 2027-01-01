#!/usr/bin/env bash
# From the repository root with trusted, locally built release:pack archives.
set -euo pipefail
dir=${1:?Pass the archive directory}
version=$(python3 -B scripts/release_guard.py version)
mode=${2:---host}
[[ "$mode" == --host || "$mode" == --contracts-only ]]
(cd "$dir" && sha256sum -c SHA256SUMS)
host=$(mktemp -d "$PWD/.int087.XXXXXXXX")
trap 'rm -rf "$host"' EXIT
for suffix in '' -backend; do
  name=backstage-plugin-iacstack$suffix
  pkg="$host/node_modules/@iacstack/$name"
  mkdir -p "$pkg"
  tar xzf "$dir/iacstack-$name-$version.tgz" -C "$pkg" --strip-components=1
done
# The full loopback host needs a built better-sqlite3 driver. The archive
# contract matrix also runs in validate with npm lifecycle scripts disabled.
if [[ "$mode" == --host ]]; then
  cp lab/int087.cjs "$host/"
  node "$host/int087.cjs"
fi
# Use the same assertions, replacing only the module paths in a temporary copy.
for file in requests.test compatibility.test controller-interfaces.test controller-vectors.test platform.test platform-lab.test argo-inline-fixture evidence-fixture localSqlite; do
  sed -E "s|\.\./plugins/backend/src/([a-zA-Z]+)'|./node_modules/@iacstack/backstage-plugin-iacstack-backend/dist/\1.js'|g" "tests/$file.ts" >"$host/$file.ts"
done
if grep -q 'plugins/backend/src/' "$host"/*.ts; then exit 1; fi
node_modules/.bin/tsx --test "$host"/*.test.ts
