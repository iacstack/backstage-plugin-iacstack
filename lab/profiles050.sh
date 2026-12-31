#!/usr/bin/env bash
# Invoked only after the hosted-runner guards in kind050 and native release verification.
set -euo pipefail
umask 077
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted && ${GITHUB_EVENT_NAME:-} == workflow_dispatch ]]
[[ $IACSTACK_LAB == "$RUNNER_TEMP/i6" && $SCENARIO == profiles && $GITHUB_SHA == "$REVIEWED_SHA" ]]
[[ $GITHUB_REPOSITORY == iacstack/backstage-plugin-iacstack && $GITHUB_REF == refs/heads/dev/backstage-v0.5.0 ]]
[[ -z ${GH_TOKEN:-} && -z ${GITHUB_TOKEN:-} && -z ${DOCKER_HOST:-} && -z ${DOCKER_CONTEXT:-} ]]
jq -e '.repository.visibility == "public"' "$GITHUB_EVENT_PATH" >/dev/null
src="$IACSTACK_LAB/controller"
typed="$src/examples/typed-inputs"
node --import tsx tests/conformance.test.ts
PYTHONPATH="$src/tests/e2e" python3 -B -c 'from run import *; download_argo_chart(Path(sys.argv[1]))' "$IACSTACK_LAB/argo.tgz"
curl --retry 3 -fsSL https://github.com/tektoncd/pipeline/releases/download/v1.18.0/release.yaml -o "$IACSTACK_LAB/tekton.yaml"
echo "029c8400e42d0fcd4fc669140d382af1f1d8ae86202b710d6197ae22bd48be5f  $IACSTACK_LAB/tekton.yaml" | sha256sum -c -
for version in v0.8.5 v0.8.7; do (
  set -euo pipefail
  dir="$IACSTACK_LAB/$version"
  mkdir "$dir"
  export KUBECONFIG="$dir/kubeconfig" PATH="$dir:$PATH"
  name="portal-${version//./}-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
  node -p "JSON.stringify(require('./plugins/backend/dist/versions.js').releaseProfiles['$version'])" > "$dir/profile"
  pin() { jq -er ".$1" "$dir/profile"; }
  jq -r '.examples | to_entries[] | "\(.value)  \(.key)"' "$dir/profile" | (cd "$src" && sha256sum -c -)
  helm pull oci://ghcr.io/iacstack/charts/iacstack-controller --version "${version#v}" --untar --destination "$dir" 2>&1 | tee "$dir/receipt"
  grep -Fxq "Digest: sha256:$(pin chartSHA256)" "$dir/receipt"
  chart="$dir/iacstack-controller"
  test "$(cat "$chart"/crds/*.yaml | sha256sum | cut -d' ' -f1)" = "$(pin crdsSHA256)"
  curl --retry 3 -fsSL "https://github.com/iacstack/iac-stack-controller/releases/download/$version/kubectl-iacstack-$version-linux-amd64.zip" -o "$dir/cli.zip"
  echo "$(pin cliLinuxAmd64SHA256)  $dir/cli.zip" | sha256sum -c -
  unzip -p "$dir/cli.zip" kubectl-iacstack > "$dir/kubectl-iacstack"
  chmod 700 "$dir/kubectl-iacstack"
  test "$(kubectl iacstack version)" = "kubectl-iacstack $version"
  clusters=$(kind get clusters)
  if grep -Fxq "$name" <<<"$clusters"; then exit 1; fi
  cleanup_profile() {
    if [[ -s $KUBECONFIG ]]; then
      test "$(kubectl config current-context)" = "kind-$name" || exit 1
    fi
    kind delete cluster --name "$name" --kubeconfig "$KUBECONFIG" || exit 1
    remaining=$(kind get clusters) || exit 1
    if grep -Fxq "$name" <<<"$remaining"; then exit 1; fi
    rm -f -- "$KUBECONFIG"
    echo "Removed owned profile cluster $name"
  }
  trap cleanup_profile EXIT
  kind create cluster --name "$name" --image kindest/node:v1.35.0 --wait 180s --kubeconfig "$KUBECONFIG"
  test "$(kubectl config current-context)" = "kind-$name"
  test "$(kubectl get nodes -o name)" = "node/$name-control-plane"
  helm install argo "$IACSTACK_LAB/argo.tgz" -n argo-workflows --create-namespace --wait \
    -f "$src/tests/e2e/fixtures/argo-values.yaml" --set server.enabled=false >/dev/null
  kubectl apply --server-side -f "$IACSTACK_LAB/tekton.yaml" >/dev/null
  for component in controller webhook; do
    kubectl -n tekton-pipelines rollout status "deployment/tekton-pipelines-$component" --timeout=240s
  done
  kubectl apply -f "$typed/bootstrap.yaml"
  kubectl apply -f "$typed/argo.yaml" -f "$typed/tekton.yaml"
  helm install portal "$chart" -n production --create-namespace --wait --timeout 4m \
    --set-string "image.digest=sha256:$(pin controllerSHA256)" -f "$typed/values.yaml" >/dev/null
  kubectl -n production rollout status deployment/portal --timeout=90s
  kubectl -n production create serviceaccount reader
  kubectl -n production create role inspect --verb=get --resource=deployments.apps --resource-name=portal
  kubectl -n production create rolebinding inspect --role=inspect --serviceaccount=production:reader
  kubectl create --dry-run=server --validate=strict -f "$typed/stack.yaml" -o json |
    jq -e '.spec.inputs | .label == "007" and .replicas == 0 and .enabled == false' >/dev/null
  node lab/profile050.mjs "$version"
); done
