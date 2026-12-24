#!/usr/bin/env bash
# Verify the runtime declared by the built backend; no separate version alias.
set -euo pipefail
version=$(node -p "require('./plugins/backend/dist/access.js').controllerVersion")
revision=$(node -p "require('./plugins/backend/dist/access.js').candidateRevision")
image=$(node -p "require('./plugins/backend/dist/access.js').candidateImage")
[[ "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && "$revision" =~ ^[a-f0-9]{40}$ ]]
[[ "$image" =~ ^ghcr\.io/iacstack/iacstack-controller@sha256:[a-f0-9]{64}$ ]]
test "$(gh api "repos/iacstack/iac-stack-controller/releases/tags/$version" --jq '(.draft == false and .prerelease == false)')" = true
test "$(gh api "repos/iacstack/iac-stack-controller/commits/$version" --jq .sha)" = "$revision"
digest=$(docker buildx imagetools inspect "ghcr.io/iacstack/iacstack-controller:$version" | awk '$1 == "Digest:" {print $2}')
test "$image" = "ghcr.io/iacstack/iacstack-controller@$digest"
