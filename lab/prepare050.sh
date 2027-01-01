#!/usr/bin/env bash
# Development preparation only. No release receipt, cluster context or SCM credentials.
set -euo pipefail
umask 077
work=${IACSTACK_LAB:?private empty directory}
suite=${1:?i6-prepare or i6-kind}
[[ $suite == i6-prepare || $suite == i6-kind ]]
[[ $(uname -sm) == 'Linux x86_64' && $(stat -c '%u:%a' "$work") == "$UID:700" ]]
[[ -d $work && -z $(ls -A "$work") && -z ${KUBECONFIG:-} && -z ${CANDIDATE_RUN:-} && -z ${CANDIDATE_ARTIFACT:-} ]]
[[ ${REVIEWED_SHA:-} =~ ^[a-f0-9]{40}$ && $(git rev-parse HEAD) == "$REVIEWED_SHA" ]]
status=$(git status --porcelain)
test -z "$status"
if [[ $suite == i6-kind ]]; then
  [[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
  [[ $GITHUB_REPOSITORY == iacstack/backstage-plugin-iacstack && $GITHUB_SHA == "$REVIEWED_SHA" ]]
  [[ $GITHUB_REF == refs/heads/dev/backstage-v0.5.0 && $GITHUB_EVENT_NAME == workflow_dispatch ]]
  [[ $work == "$RUNNER_TEMP/i6" && ( $DRIVER == argo || $DRIVER == tekton ) ]]
  jq -e '.repository.visibility == "public"' "$GITHUB_EVENT_PATH" >/dev/null
fi
export KUBECONFIG="$work/unused" GIT_TERMINAL_PROMPT=0
lock=conformance/controller/0.9.0/revision.json
revision=$(jq -er .revision "$lock")
[[ $revision =~ ^[a-f0-9]{40}$ ]]
test "$(jq -er .path "$lock")" = tests/contract/conformance/platform-v1
vectors="conformance/controller/0.9.0/${revision:0:7}"
src="$work/controller"
mkdir "$src"
if [[ -n ${CONTROLLER_SOURCE:-} ]]; then
  checkout=$(realpath "$CONTROLLER_SOURCE")
  test "$(git -C "$checkout" rev-parse HEAD)" = "$revision"
else
  checkout="$work/checkout"
  git init -q "$checkout"
  git -C "$checkout" -c credential.helper= fetch -q --no-tags --depth=1 \
    https://github.com/iacstack/iac-stack-controller.git "$revision"
  test "$(git -C "$checkout" rev-parse FETCH_HEAD)" = "$revision"
fi
tree=$(git -C "$checkout" rev-parse "$revision^{tree}")
test "$tree" = "$(jq -er .tree "$lock")"
git -C "$checkout" archive "$revision" | tar -x -C "$src"
diff -r "$vectors" "$src/tests/contract/conformance/platform-v1"
(cd "$vectors" && sha256sum -c SHA256SUMS)
chart="$src/charts/iacstack-controller"
verify() {
  test "$(sha256sum "$2" | cut -d' ' -f1)" = "$(jq -er ".$1" "$lock")"
}
verify readmeSHA256 "$vectors/README.md"
verify checksumsSHA256 "$vectors/SHA256SUMS"
verify rfcSHA256 "$src/docs/design/rfc-013-platform-intent.md"
verify chartSHA256 "$chart/Chart.yaml"
printf 'Backstage %s\nController %s tree %s\n' "$REVIEWED_SHA" "$revision" "$tree"
# Source chart metadata predates I6. Never resolve the chart's default image tag.
flags=(--kube-version 1.35.0 -f "$vectors/install.yaml" --set image.repository=parity-controller
  --set-string "image.tag=i6-${revision:0:12}" --set image.pullPolicy=Never)
helm lint "$chart" "${flags[@]}"
helm template candidate "$chart" -n production "${flags[@]}" >"$work/rendered.yaml"
grep -Fq "image: \"parity-controller:i6-${revision:0:12}\"" "$work/rendered.yaml"
grep -Fq 'kind: ValidatingAdmissionPolicy' "$work/rendered.yaml"
npm run build
node --import tsx lab/platform050.ts "$work" preflight
node --import tsx --test-name-pattern='I6 preparation' tests/scm.test.ts
node --import tsx --test-name-pattern='one identical Composition' tests/platform.test.ts
sha256sum "$lock" package-lock.json lab/{platform050.ts,prepare050.sh,kind050.sh,execute050.py} \
  plugins/backend/dist/{access,platform,platformEvidence,platformLab,platformRead}.js >"$work/backstage.sha256"
(cd "$work" && sha256sum rendered.yaml controller/charts/iacstack-controller/{Chart.yaml,optional/iacstackcomposition.yaml} \
  controller/config/crd/*.yaml >controller.sha256)
cat "$work"/{backstage,controller}.sha256
echo 'Prepared public contract and simulated GitHub, GitLab and Kubernetes API transports. No qualification verdict.'
if [[ $suite == i6-kind && $SCENARIO != profiles ]]; then
  bash lab/kind050.sh "$revision"
fi
