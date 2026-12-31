#!/usr/bin/env bash
# Hosted Linux only. Reuse the pinned I6 setup functions without running its test matrix.
set -euo pipefail
umask 077
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${GITHUB_EVENT_NAME:-} == workflow_dispatch ]]
[[ $GITHUB_REPOSITORY == iacstack/backstage-plugin-iacstack && $GITHUB_SHA == "$REVIEWED_SHA" ]]
[[ $GITHUB_REF == refs/heads/dev/backstage-v0.5.0 && $IACSTACK_LAB == "$RUNNER_TEMP/i6" ]]
[[ $DRIVER == argo || $DRIVER == tekton ]]
[[ $SCENARIO == preview || $SCENARIO == execute || $SCENARIO == local-git || $SCENARIO == profiles ]]
[[ $PARITY_BINARY == terraform || $PARITY_BINARY == tofu ]]
jq -e '.repository.visibility == "public"' "$GITHUB_EVENT_PATH" >/dev/null
[[ -z ${DOCKER_HOST:-} && -z ${DOCKER_CONTEXT:-} && $(docker context show) == default ]]
[[ $(docker context inspect default --format '{{.Endpoints.docker.Host}}') == unix:///var/run/docker.sock ]]
[[ $(docker info --format '{{.OSType}}') == linux ]]
export CANDIDATE=${1:?controller sha} IACSTACK_INSTALLATION_NAMESPACE=production
test "$CANDIDATE" = "$(jq -er .revision conformance/controller/0.9.0/revision.json)"
if [[ $SCENARIO == profiles ]]; then exec bash lab/profiles050.sh; fi
export LAB="iacstack-rfc005-007-p$GITHUB_RUN_ID-0-$GITHUB_RUN_ATTEMPT"
export D="$RUNNER_TEMP/$LAB"
export PATH="$D:$PATH" KUBECONFIG="$D/kubeconfig"
unset QUALIFY_UPGRADE PARITY_COMPOSE
mkdir "$D"
root=$PWD
cd "$IACSTACK_LAB/controller"
cleanup() {
  if [[ -f "$D/created" ]]; then
    bash "$IACSTACK_LAB/controller/tests/e2e/parity/kind.sh" down || exit 1
    test ! -e "$KUBECONFIG" || exit 1
    echo "Removed owned cluster and lab images for $LAB"
  fi
}
trap cleanup EXIT
cp -a . "$D/tree"
cd "$D/tree"
python3 -B tests/e2e/platform/prepare.py
# The private extraction umask makes the fixture's root-owned COPY inputs
# inaccessible to the non-root runner. Set modes only in its disposable image.
if [[ $SCENARIO != preview ]]; then
  fixture=tests/e2e/parity/runner.Dockerfile
  sed -i -e 's|^COPY examples/composable-pipeline/|COPY --chmod=0555 examples/composable-pipeline/|' \
         -e 's|^COPY examples/tekton/execute.py |COPY --chmod=0444 examples/tekton/execute.py |' "$fixture"
  cat >> "$fixture" <<'DOCKERFILE'

RUN test "$(id -u)" = 10001 && test -r /runner/execute.py && \
    test -r /runner/scripts/helpers/execution-context.sh && \
    test -r /runner/scripts/validate.sh && test -r /runner/scripts/plan.sh && test -r /runner/scripts/apply.sh
DOCKERFILE
fi
bash tests/e2e/parity/kind.sh "$DRIVER"
test "$(kubectl config current-context)" = "kind-$LAB"
test "$(cat "$D/created")" = "$LAB"
test "$(kubectl get nodes -o name)" = "node/$LAB-control-plane"
# Install the source chart, enable Outputs V2 and prepare an operator-owned local catalog.
# The setup identity is never passed to the plugin.
python3 -B - <<'PY'
import hashlib, json, os, sys
from pathlib import Path
sys.path.insert(0, str(Path("tests/e2e/platform").resolve()))
import live
from live import b, composition, D, get, command, cli, NS
if not __debug__ or Path(os.environ["KUBECONFIG"]) != D / "kubeconfig":
    raise SystemExit("Invalid isolated context")
if live.ARGO:
    b.setup()
cfg = json.loads(command("helm", "get", "values", "candidate", "-n", NS, "-o", "json").stdout)
assert cfg["image"] == dict(repository="parity-controller", tag=os.environ["LAB"], pullPolicy="Never")
live.features(cfg)
if os.environ["SCENARIO"] in ("execute", "local-git"):
    live.l.ENGINE = "review-" + live.l.ENGINE
commit = composition.catalog(cfg)
source = D / "catalog-source"
command("git", "-C", str(source), "diff", "--exit-code", commit, "--", "catalog")
(D / "template.json").write_bytes((source / "catalog/single/1.0.0/template.yaml").read_bytes())
# Mount the verified package before starting the controller that will consume it.
# Keep the original preview-only setup and private workspace modes unchanged.
if os.environ["SCENARIO"] == "preview":
    command("docker", "cp", str(source / "catalog"), composition.NODE + ":" + composition.ROOT)
else:
    stage = composition.ROOT + "-ready"
    mounted = stage + "/catalog"
    user = command("docker", "image", "inspect", "parity-controller:" + os.environ["LAB"],
                   "--format", "{{.Config.User}}").stdout.strip()
    assert user == "10001:10001"
    def node(*args):
        command("docker", "exec", composition.NODE, *args)
    node("mkdir", "-m", "0755", stage)
    command("docker", "cp", str(source / "catalog"), composition.NODE + ":" + stage)
    node("chown", "-R", user, mounted)
    node("chmod", "-R", "u=rX,go=", mounted)
    digest = command("docker", "exec", "--user", user, composition.NODE, "sha256sum",
                     mounted + "/single/1.0.0/template.yaml").stdout.split()[0]
    assert digest == hashlib.sha256((D / "template.json").read_bytes()).hexdigest()
    catalog = cfg["composition"]
    assert catalog["sources"][0]["entries"][0]["digest"] == "sha256:" + digest
    catalog["volumes"][0]["hostPath"]["path"] = stage
    live.install(cfg)
    deployment = get("deployment", "candidate")["spec"]["template"]["spec"]
    volume, = [v for v in deployment["volumes"] if v["name"] == "catalog"]
    mount, = [v for v in deployment["containers"][0]["volumeMounts"] if v["name"] == "catalog"]
    assert volume["hostPath"]["path"] == stage and mount["readOnly"] and mount["mountPath"] == "/catalog/lab"
    print("CATALOG verified mounted template", digest)
composition.generate("service", "single")
(D / "commit").write_text(commit)
(D / "preview.json").write_text(cli("composition", "preview", "-f", str(D / "request.json"),
                                    "--catalog", composition.AUDIENCE, "-o", "json"))
for key, name in [("catalog.json", composition.AUDIENCE), ("capabilities.json", "iacstack-capabilities")]:
    (D / key).write_text(get("cm", name)["data"][key])
PY
cd "$root"
if [[ $SCENARIO == preview ]]; then
  env -u KUBECONFIG node --import tsx lab/platform050.ts "$D" kind-preview
  echo "Prepared $DRIVER and checked a read-only CLI preview. No delivery or execution verdict."
  exit 0
fi
env -u KUBECONFIG node --import tsx lab/platform050.ts "$D" kind-intent
(cd "$D/tree" && python3 -Bu "$root/lab/execute050.py")
env -u KUBECONFIG node --import tsx lab/platform050.ts "$D" kind-readback
echo "Verified $DRIVER $PARITY_BINARY Kind API delivery ($SCENARIO) with a separate automated review identity."
