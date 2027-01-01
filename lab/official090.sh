#!/usr/bin/env bash
# One direct Composition inside a disposable GitHub-hosted runner.
set -euo pipefail
umask 077
[[ $GITHUB_ACTIONS == true && $GITHUB_EVENT_NAME == workflow_dispatch && $RUNNER_ENVIRONMENT == github-hosted ]]
[[ $GITHUB_REPOSITORY == iacstack/backstage-plugin-iacstack && $GITHUB_REF == refs/heads/dev/backstage-v0.5.0 ]]
[[ $SUITE == portal-090 && $DRIVER == argo && $SCENARIO == execute && $PARITY_BINARY == tofu ]]
[[ $GITHUB_SHA == "$REVIEWED_SHA" && $(git rev-parse HEAD) == "$REVIEWED_SHA" && -z $(git status --porcelain) ]]
[[ -z ${KUBECONFIG:-}${GH_TOKEN:-}${GITHUB_TOKEN:-}${DOCKER_HOST:-}${DOCKER_CONTEXT:-} ]]
[[ $(docker context show) == default && $(docker context inspect default --format '{{.Endpoints.docker.Host}}') == unix:///var/run/docker.sock ]]
jq -e '.repository.visibility == "public"' "$GITHUB_EVENT_PATH" >/dev/null
d="$RUNNER_TEMP/i6"
[[ -d $d && ! -L $d && $(stat -c '%u:%a' "$d") == "$UID:700" && -z $(ls -A "$d") ]]
mkdir "$d/receipt"
printf '%s' "$RECEIPT_CERTIFICATE" | base64 -d | openssl x509 -inform DER -out "$d/public.pem"
unset RECEIPT_CERTIFICATE
seal() {
  tar -cz -C "$d" receipt | openssl cms -encrypt -binary -aes-256-gcm -outform DER -out "$d/receipt.cms" "$d/public.pem"
  mv "$d/receipt.cms" "$RUNNER_TEMP/portal-090.cms"
}
seal
name="portal-090-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
export KUBECONFIG="$d/kubeconfig"
clusters=$(kind get clusters)
if grep -Fxq "$name" <<<"$clusters"; then exit 1; fi
owned=no
cleanup() {
  status=$?
  trap - EXIT
  set +e
  if [[ -n ${cid:-} ]]; then docker rm "$cid" >/dev/null || status=1; fi
  if [[ $owned == yes ]]; then
    kind delete cluster --name "$name" --kubeconfig "$KUBECONFIG" || status=1
    remaining=$(kind get clusters) || status=1
    if grep -Fxq "$name" <<<"$remaining"; then status=1; else echo "Kind removed"; fi
  fi
  rm -f -- "$KUBECONFIG" "$d/requester.token" "$d/controller.conf"
  set -e
  seal
  exit "$status"
}
trap cleanup EXIT
npm run build
source_sha=a9a4388f424331988d95db924b5165f1f4cdeb76
git init -q "$d/src"
git -C "$d/src" -c credential.helper= fetch -q --depth=1 --no-tags https://github.com/iacstack/iac-stack-controller.git refs/tags/v0.9.0
git -C "$d/src" checkout -q --detach FETCH_HEAD
[[ $(git -C "$d/src" rev-parse HEAD) == "$source_sha" ]]
[[ $(git -C "$d/src" rev-parse HEAD^{tree}) == 6b5db6787ea46bfdb74fdc69aa22e685f5ff19f3 ]]
(cd "$d/src/tests/contract/conformance/platform-v1"; sha256sum -c SHA256SUMS >/dev/null
 echo '0b2f1cc2dc20146f25961499741d5a0c07278b7947a6103a4edf2f68d47e6494  SHA256SUMS' | sha256sum -c -)
helm pull oci://ghcr.io/iacstack/charts/iacstack-controller --version 0.9.0 --untar --destination "$d" 2>&1 | tee "$d/chart.log"
grep -Fxq 'Digest: sha256:2f0c4c080a910d4e2bef16ffcc105521153f7b11dae5a1ac9542c16f0b285a1a' "$d/chart.log"
test "$(cat "$d"/iacstack-controller/crds/*.yaml | sha256sum | cut -d' ' -f1)" = ac79fbccb6998557f2853d9bc0609ccd72b874d35e629709faae4f673e49bc83
image=ghcr.io/iacstack/iacstack-controller@sha256:26a1644483ccf59a7edda54342cfe54bb9720fcf601a9b5e0bececda6b767a8d
docker pull "$image"
cid=$(docker create "$image")
docker cp "$cid:/manager" "$d/manager"
docker rm "$cid" >/dev/null
cid=''
echo "9561e34b36d2f0b17d33acc7071eac66f9cff34f63e89536fdfd7454bda3e4d9  $d/manager" | sha256sum -c -
chmod 700 "$d/manager"
curl -fsSL --retry 3 https://github.com/iacstack/iac-stack-controller/releases/download/v0.9.0/kubectl-iacstack-v0.9.0-linux-amd64.zip -o "$d/cli.zip"
echo "a6904bc0ccf10ce2a9956a1808a2615d0abd4b6577a97e513fd29d62824084a3  $d/cli.zip" | sha256sum -c -
unzip -p "$d/cli.zip" kubectl-iacstack >"$d/kubectl-iacstack"
chmod 700 "$d/kubectl-iacstack"
export PATH="$d:$PATH"
test "$(kubectl iacstack version)" = 'kubectl-iacstack v0.9.0'
curl -fsSL --retry 3 "https://github.com/argoproj/argo-helm/releases/download/argo-workflows-2.0.20/argo-workflows-2.0.20.tgz?run=$GITHUB_RUN_ID" -o "$d/argo.tgz"
echo "df3d4983a9718ab439da50073069fc952ab355a753e74888b6c5137b2e22ebf5  $d/argo.tgz" | sha256sum -c -
owned=yes
kind create cluster --name "$name" --image kindest/node:v1.35.0 --wait 180s --kubeconfig "$KUBECONFIG"
test "$(kubectl config current-context)" = "kind-$name"
test "$(kubectl get nodes -o name)" = "node/$name-control-plane"
helm install argo-workflows "$d/argo.tgz" -n argo-workflows --create-namespace --wait --timeout=5m \
  -f "$d/src/tests/e2e/fixtures/argo-values.yaml" --set server.enabled=false >/dev/null
kubectl create namespace platform-system
kubectl create -f "$d/iacstack-controller/crds" -f "$d/iacstack-controller/optional/iacstackcomposition.yaml" >/dev/null
kubectl wait --for=condition=Established --timeout=60s crd/iacstackcompositions.iacstack.io
python3 -Bu lab/official090.py "$d"
