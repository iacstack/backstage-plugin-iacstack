#!/usr/bin/env bash
# Run in Linux from the integration repo. Never uses a default kubeconfig.
set -euo pipefail
lab=$(realpath "${1:?pass a dedicated lab directory}")
export KUBECONFIG="$lab/east.yaml"
src="$lab/iac-stack-controller-0.5.0"
runner=ghcr.io/iacstack/iacstack-runner-opentofu:v0.5.0
if ! test -d "$src"; then
 curl -fsSL https://codeload.github.com/iacstack/iac-stack-controller/tar.gz/441065d5efef9e6b9236f6c97954dec6258b4d0a | tar -xz -C "$lab"
 mv "$lab/iac-stack-controller-441065d5efef9e6b9236f6c97954dec6258b4d0a" "$src"
fi
for c in east west; do
 export KUBECONFIG="$lab/$c.yaml"
 if ! test -f "$KUBECONFIG"; then
   kind create cluster --name iacstack-backstage-v1-$c --image kindest/node:v1.35.0 --kubeconfig "$KUBECONFIG"
 fi
 [[ $(kubectl config current-context) == kind-iacstack-backstage-v1-$c ]]
 kubectl get nodes -o name | grep -Fx "node/iacstack-backstage-v1-$c-control-plane"
 helm upgrade --install argo argo-workflows --repo https://argoproj.github.io/argo-helm --version 2.0.20 --namespace argo --create-namespace --set server.enabled=false
 kubectl apply -f "$src/examples/day2-ondemand/setup.yaml"
 helm upgrade --install portal "$src/charts/iacstack-controller" -n platform --create-namespace -f "$src/examples/day2-ondemand/controller-values.yaml" --wait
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
