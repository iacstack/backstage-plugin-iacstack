#!/usr/bin/env bash
# Offline partial integration. No existing kubeconfig, RBAC changes, deployments or Argo executor.
set -euo pipefail
umask 077
: "${I6_SOURCE:?}" "${I6_MANAGER:?}" "${I6_CONTROL:?}" "${KUBEBUILDER_ASSETS:?}" "${HELM:?}" "${WORKFLOW_CRD:?}" "${CHROME:?}"
export LC_ALL=C
test "$(sha256sum "$I6_MANAGER"|cut -d' ' -f1)" = e49015302d5cecc2f3c4b34b00664aa85628c5b83963b566b87e8e8687f7b1f3
test "$(git -C "$I6_SOURCE" rev-parse HEAD)" = 81e31b07149e99becf37a5012faa8b7c2860ff6c
test "$(git -C "$I6_SOURCE" rev-parse HEAD^{tree})" = 546cbe4a88e8099bb2b0092a7600da9b7323060c
test -z "$(git -C "$I6_SOURCE" status --porcelain)"
test "$(cat "$I6_SOURCE"/config/crd/*.yaml | sha256sum | cut -d' ' -f1)" = ac79fbccb6998557f2853d9bc0609ccd72b874d35e629709faae4f673e49bc83
test "$(sha256sum "$WORKFLOW_CRD"|cut -d' ' -f1)" = ccbc7d66bcde1a5be0985630e13561f982800c47a8486d9ccb3dde6e7ddac068
out=$(realpath "${1:?use an empty output directory}")
test -d "$out" && test -z "$(ls -A "$out")" || exit 1
sha256sum "$I6_MANAGER" "$I6_CONTROL" "$WORKFLOW_CRD"
root=$(pwd)
exec bwrap --unshare-net --unshare-pid --unshare-ipc --die-with-parent --new-session \
  --ro-bind /usr /usr --ro-bind /opt /opt --ro-bind /lib /lib --ro-bind /lib64 /lib64 \
  --ro-bind /bin /bin --ro-bind /etc /etc --proc /proc --dev /dev --tmpfs /dev/shm --tmpfs /tmp \
  --ro-bind "$root" /plugin --ro-bind "$I6_SOURCE" /controller --ro-bind "$I6_MANAGER" /bin-i6/manager \
  --ro-bind "$I6_CONTROL" /bin-i6/control --ro-bind "$KUBEBUILDER_ASSETS" /assets \
  --ro-bind "$HELM" /bin-i6/helm --ro-bind "$WORKFLOW_CRD" /workflows.yaml --bind "$out" /evidence \
  --chdir /controller --clearenv --setenv KUBEBUILDER_ASSETS /assets --setenv HOME /tmp/home \
  --setenv USER agent --setenv LANG C.UTF-8 --setenv CHROME "$CHROME" \
  --setenv PATH "/bin-i6:/assets:$(dirname "$(command -v node)"):/usr/bin:/bin:/usr/sbin" /bin/bash -s <<'ISOLATED'
set -euo pipefail
umask 077
mkdir "$HOME"
test "$(ip -o link show |wc -l)" = 1
ip -brief address show lo
export KUBECONFIG=/tmp/ordinary.conf
control >/tmp/api.log 2>&1 & api=$!
cleanup(){
  for pid in "${portal:-}" "${mgr:-}" "$api"; do
    if [[ -n $pid ]]; then kill -TERM "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  done
}
trap cleanup EXIT
python3 - <<'PY'
import yaml
v=yaml.safe_load(open('examples/backstage-kind/argo/values.yaml'))
w=v['workflows'][0]
w['name']='governed'
v.update(defaultWorkflow='governed',workflows=[w],configRevision='d5-local-i6',outputContracts=dict(enabled=True))
v['controller']['leaderElection']=False
yaml.safe_dump(v,open('/tmp/values.yaml','w'))
PY
helm template d5 charts/iacstack-controller -n platform --kube-version 1.35.0 -f /tmp/values.yaml --show-only templates/configmap.yaml --show-only templates/platform.yaml >/tmp/config.yaml
python3 - <<'PY'
import yaml
docs=[d for d in yaml.safe_load_all(open('/tmp/config.yaml')) if d]
cap=next(d for d in docs if d['kind']=='ConfigMap' and d['metadata']['name']=='iacstack-capabilities')
assert not cap.get('data')
yaml.safe_dump(cap,open('/tmp/cap.yaml','w'))
open('/tmp/manager.yaml','w').write(next(d['data']['controller-config.yaml'] for d in docs if 'data' in d))
PY
for i in {1..100}; do test ! -s "$KUBECONFIG" || break; kill -0 "$api" || { grep -E "failed to start control plane|^panic:|^E[0-9]|^F[0-9]" /tmp/api.log | tail -5 | cut -c1-190; exit 1; }; sleep .4; done
[[ "$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')" == https://127.0.0.1:* ]]
for ns in argo payments platform; do kubectl create namespace "$ns"; done
kubectl create -f /workflows.yaml
for i in {1..60}; do if kubectl get --raw /apis/argoproj.io/v1alpha1 2>/dev/null | grep -q Workflow; then break; fi; sleep .5; done
kubectl wait --for=condition=Established --timeout=30s crd/workflows.argoproj.io
kubectl get --raw /apis/argoproj.io/v1alpha1 >/dev/null
kubectl create -f /tmp/cap.yaml
manager -config /tmp/manager.yaml >/tmp/manager.log 2>&1 & mgr=$!
for i in {1..90}; do
  test -z "$(kubectl -n platform get cm iacstack-capabilities -o jsonpath='{.data}')" || break
  kill -0 "$mgr"; sleep .4
done
kubectl -n platform get cm iacstack-capabilities -o json >/tmp/caps.json
kubectl get --raw /apis/iacstack.io/v1alpha1 >/tmp/alpha.json
kubectl get --raw /apis/iacstack.io/v1beta1 >/tmp/beta.json
deployments=$(kubectl get deploy -n platform -o name)
test -z "$deployments"
git init -q /tmp/repo
cd /tmp/repo
git config user.name Local
git config user.email local@example.invalid
mkdir -p modules/mail
echo '# Local, never executed.' >modules/mail/main.tf
git add modules/mail/main.tf
git commit -qm 'Local module'
python3 - <<'PY'
import json,subprocess
cm=json.load(open('/tmp/caps.json'))
caps=json.loads(cm['data']['capabilities.json'])
assert caps['controllerVersion']=='v0.9.0' and caps['configRevision']=='d5-local-i6'
json.dump(dict(capabilitiesUID=cm['metadata']['uid'],configRevision=caps['configRevision'],moduleRevision=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()),open('/tmp/pin.json','w'))
PY
(cd /plugin && exec env -u KUBECONFIG OFFLINE_I6=1 node --import tsx lab/ordinary-envtest.ts) & portal=$!
for i in {1..150}; do test ! -f /tmp/ready || break; kill -0 "$portal"; sleep .4; done
test -s /tmp/ready
# A separate, fixed-purpose synchronizer consumes the exact local Git blob once.
file=infra/lab/payments/mail.yaml
mkdir -p infra/lab/payments
cp /tmp/request.yaml "$file"
git add -- "$file"
git commit -qm 'Isolated manifest'
git rev-parse HEAD >/tmp/revision
git show "HEAD:$file" >/tmp/git.yaml
test "$(sha256sum /tmp/git.yaml|cut -d' ' -f1)" = "$(cat /tmp/ready)"
python3 - <<'PY'
import yaml
d=yaml.safe_load(open('/tmp/git.yaml'))
assert d['kind']=='IaCStack' and d['apiVersion']=='iacstack.io/v1alpha1'
assert d['metadata']['name']=='mail' and d['metadata']['namespace']=='payments'
assert d['spec']['workflowRef']=={'name':'governed'}
d['metadata']['annotations']['iacstack.io/revision']=open('/tmp/revision').read().strip()
yaml.safe_dump(d,open('/tmp/delivery.yaml','w'))
PY
kubectl create -n payments -f /tmp/delivery.yaml -o json >/tmp/admitted.json
for i in {1..60}; do
  kubectl get --raw /apis/iacstack.io/v1alpha1/namespaces/payments/iacstacks/mail >/tmp/stack.json
  if python3 -c "import json,sys;sys.exit(not json.load(open('/tmp/stack.json')).get('status',{}).get('execution',{}).get('workflowUID'))"; then break; fi
  kill -0 "$mgr"; sleep .4
done
kubectl get --raw /apis/iacstack.io/v1beta1/namespaces/payments/iacstacks/mail >/tmp/beta-stack.json
kubectl -n argo get workflows.argoproj.io -o json >/tmp/workflows.json
python3 - <<'PY'
import json
items=json.load(open('/tmp/workflows.json'))['items']
a=json.load(open("/tmp/stack.json"))
b=json.load(open("/tmp/beta-stack.json"))
assert a["apiVersion"]=="iacstack.io/v1alpha1" and b["apiVersion"]=="iacstack.io/v1beta1" and a["metadata"]["uid"]==b["metadata"]["uid"] and a["spec"]==b["spec"]
s=json.load(open('/tmp/stack.json'))['status']
print('workflows',len(items),'phase',s.get('execution',{}).get('phase'),'conditions',[(c['type'],c['reason']) for c in s.get('conditions',[])])
assert len(items)==1 and not items[0].get('status',{}).get('nodes')
json.dump(items[0],open('/tmp/workflow.json','w'))
PY
for resource in iacstackclaims.iacstack.io iacstackapprovals.iacstack.io pods; do
  objects=$(kubectl get "$resource" -A -o name)
  test -z "$objects"
done
touch /tmp/observed
wait "$portal"
portal=''
test -s /evidence/trial.json
echo 'PASS partial envtest only. No Deployment, runner, approval, claim or apply.'
ISOLATED
