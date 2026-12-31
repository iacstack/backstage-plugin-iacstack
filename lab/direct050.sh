#!/usr/bin/env bash
# One INT-087 release case. No I6, publishing credentials or shared clusters.
set -euo pipefail
umask 077
d=${IACSTACK_LAB:?}
[[ $GITHUB_ACTIONS == true && $RUNNER_ENVIRONMENT == github-hosted && $GITHUB_EVENT_NAME == workflow_dispatch ]]
[[ $GITHUB_REPOSITORY == iacstack/backstage-plugin-iacstack && $GITHUB_REF == refs/heads/dev/backstage-v0.5.0 ]]
[[ $GITHUB_SHA == "$REVIEWED_SHA" && $(git rev-parse HEAD) == "$GITHUB_SHA" && -z $(git status --porcelain) ]]
[[ $SUITE == native-direct && $SCENARIO == execute && $PARITY_BINARY == terraform ]]
[[ $DRIVER == argo || $DRIVER == tekton ]]
[[ $NATIVE_PROFILE == v0.8.5 || $NATIVE_PROFILE == v0.8.7 ]]
[[ $d == "$RUNNER_TEMP/i6" && $(stat -c '%u:%a' "$d") == "$UID:700" && -z $(ls -A "$d") ]]
[[ -z ${KUBECONFIG:-}${GH_TOKEN:-}${GITHUB_TOKEN:-}${DOCKER_HOST:-}${DOCKER_CONTEXT:-}${CANDIDATE_RUN:-}${CANDIDATE_ARTIFACT:-} ]]
[[ $(docker context show) == default && $(docker context inspect default --format '{{.Endpoints.docker.Host}}') == unix:///var/run/docker.sock ]]
jq -e '.repository.visibility == "public"' "$GITHUB_EVENT_PATH" >/dev/null
npm run build
node -p 'JSON.stringify(require("./plugins/backend/dist/versions.js").releaseProfiles[process.env.NATIVE_PROFILE])' >"$d/profile"
pin() { jq -er ".$1" "$d/profile"; }
v=$NATIVE_PROFILE
echo "NATIVE $REVIEWED_SHA $v $(pin revision) $DRIVER terraform"
# Both engines use the published Backstage Kind manual adapter for 0.8.5.
# Pin its source separately from the installed Controller, CLI and runner.
adapter=$(node -p 'require("./plugins/backend/dist/versions.js").releaseProfiles["v0.8.7"].revision')
git init -q "$d/src"
git -C "$d/src" -c credential.helper= fetch --no-tags --depth=1 -q https://github.com/iacstack/iac-stack-controller.git "$adapter"
git -C "$d/src" checkout -q --detach "$adapter"
test "$(git -C "$d/src" rev-parse HEAD)" = "$adapter"
helm pull oci://ghcr.io/iacstack/charts/iacstack-controller --version "${v#v}" --untar --destination "$d" 2>&1 | tee "$d/receipt"
grep -Fxq "Digest: sha256:$(pin chartSHA256)" "$d/receipt"
test "$(cat "$d"/iacstack-controller/crds/*.yaml | sha256sum | cut -d' ' -f1)" = "$(pin crdsSHA256)"
curl --retry 3 -fsSL "https://github.com/iacstack/iac-stack-controller/releases/download/$v/kubectl-iacstack-$v-linux-amd64.zip" -o "$d/cli.zip"
echo "$(pin cliLinuxAmd64SHA256)  $d/cli.zip" | sha256sum -c -
unzip -p "$d/cli.zip" kubectl-iacstack > "$d/kubectl-iacstack"
chmod 700 "$d/kubectl-iacstack"
export PATH="$d:$PATH" KUBECONFIG="$d/kubeconfig"
test "$(kubectl iacstack version)" = "kubectl-iacstack $v"
echo "$(pin readers.manifest)  conformance/v1/manifest.json" | sha256sum -c -
echo "$(pin readers.schema)  conformance/v1/manifest.schema.json" | sha256sum -c -
name="direct-${v//./}-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
clusters=$(kind get clusters)
if grep -Fxq "$name" <<<"$clusters"; then exit 1; fi
cleanup() {
  if [[ -s $KUBECONFIG ]]; then
    test "$(kubectl config current-context)" = "kind-$name" || exit 1
  fi
  kind delete cluster --name "$name" --kubeconfig "$KUBECONFIG" || exit 1
  remaining=$(kind get clusters) || exit 1
  if grep -Fxq "$name" <<<"$remaining"; then exit 1; fi
  rm -f -- "$KUBECONFIG" "$d/author.token" "$d/reviewer.yaml"
  echo "REMOVED $name"
}
trap cleanup EXIT
kind create cluster --name "$name" --image kindest/node:v1.35.0 --wait 180s --kubeconfig "$KUBECONFIG"
test "$(kubectl config current-context)" = "kind-$name"
test "$(kubectl get nodes -o name)" = "node/$name-control-plane"
if [[ $DRIVER == argo ]]; then
  PYTHONPATH="$d/src/tests/e2e" python3 -B -c 'from run import *; download_argo_chart(Path(sys.argv[1]))' "$d/argo.tgz"
  helm install argo-workflows "$d/argo.tgz" -n argo --create-namespace --wait \
    -f "$d/src/tests/e2e/fixtures/argo-values.yaml" --set server.enabled=false >/dev/null
else
  curl --retry 3 -fsSL https://github.com/tektoncd/pipeline/releases/download/v1.20.0/release.yaml -o "$d/tekton.yaml"
  echo "3874744ba621599aecd6680006cd1bd3aaf7a761db8f6e37d62c8ae41deee958  $d/tekton.yaml" | sha256sum -c -
  kubectl apply --server-side -f "$d/tekton.yaml" >/dev/null
  for component in controller webhook; do
    kubectl -n tekton-pipelines rollout status "deployment/tekton-pipelines-$component" --timeout=240s
  done
  kubectl create namespace tekton
fi
kubectl create namespace direct
python3 -Bu lab/direct050.py "$name"
