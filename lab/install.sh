#!/usr/bin/env bash
# Run in Linux from the integration repo. Never uses a default kubeconfig.
set -euo pipefail
lab=$(realpath "${1:?pass a dedicated lab directory}")
export KUBECONFIG="$lab/east.yaml"
src="$lab/iac-stack-controller-0.6.0"
runner="${IACSTACK_LAB_RUNNER:?pinned runner required}"
image="${IACSTACK_LAB_CONTROLLER:?pinned controller required}"
[[ "$image" =~ ^ghcr\.io/iacstack/iacstack-controller@sha256:[a-f0-9]{64}$ ]]
[[ "$runner" =~ ^ghcr\.io/iacstack/iacstack-runner-opentofu@sha256:[a-f0-9]{64}$ ]]
node -e "require('node:assert/strict').equal(require('./plugins/backend/dist/access.js').candidateImage, process.env.IACSTACK_LAB_CONTROLLER)"
for c in east west; do
 test ! -e "$lab/$c.yaml"
 if kind get clusters 2>/dev/null | grep -Fx "iacstack-backstage-v1-$c"; then exit 1; fi
done
if docker image inspect iacstack-backstage-v1-day2:local >/dev/null 2>&1; then exit 1; fi
revision=$(node -p "require('./plugins/backend/dist/access.js').candidateRevision")
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
test ! -e "$src"
curl -fsSL "https://codeload.github.com/iacstack/iac-stack-controller/tar.gz/$revision" | tar -xz -C "$lab"
mv "$lab/iac-stack-controller-$revision" "$src"
for c in east west; do
 export KUBECONFIG="$lab/$c.yaml"
 if ! test -f "$KUBECONFIG"; then
   # The hosted CI runner is dedicated; record intent after proving the name was absent.
   if [[ ${GITHUB_ACTIONS:-} == true ]]; then printf '%s\n' "${GITHUB_RUN_ID:?}:${GITHUB_RUN_ATTEMPT:?}" > "$lab/$c.kind-intent"; fi
   kind create cluster --name iacstack-backstage-v1-$c --image kindest/node:v1.35.0 --kubeconfig "$KUBECONFIG"
 fi
 [[ $(kubectl config current-context) == kind-iacstack-backstage-v1-$c ]]
 kubectl get nodes -o name | grep -Fx "node/iacstack-backstage-v1-$c-control-plane"
 helm upgrade --install argo argo-workflows --repo https://argoproj.github.io/argo-helm --version 2.0.20 --namespace argo --create-namespace --set server.enabled=false
 kubectl apply -f "$src/examples/day2-ondemand/setup.yaml"
 printf '%s' "$image" > "$lab/$c.image"
 kubectl apply -f "$src/config/crd"
 helm upgrade --install portal "$src/charts/iacstack-controller" -n platform --create-namespace -f "$src/examples/day2-ondemand/controller-values.yaml" --wait --set image.digest="${image#*@}" --set image.repository="${image%@*}"
 kubectl apply -f "$src/examples/day2-ondemand/stack.yaml"
 kubectl -n platform get deploy
done
export KUBECONFIG="$lab/east.yaml"
mkdir -p "$lab/build"
cp "$(command -v kubectl)" "$lab/build/kubectl"
printf 'FROM %s\nCOPY --chmod=755 kubectl /usr/local/bin/kubectl\n' "$runner" > "$lab/build/Dockerfile"
docker build -t iacstack-backstage-v1-day2:local "$lab/build"
docker image inspect --format '{{.Id}}' iacstack-backstage-v1-day2:local > "$lab/day2.image"
for c in east west; do
 export KUBECONFIG="$lab/$c.yaml"
 kind load docker-image iacstack-backstage-v1-day2:local --name iacstack-backstage-v1-$c
 sed 's|REPLACE_WITH_RUNNER_IMAGE|iacstack-backstage-v1-day2:local|g' "$src/examples/day2-ondemand/workflow.yaml" | kubectl apply -f -
 kubectl -n argo get pods
done
