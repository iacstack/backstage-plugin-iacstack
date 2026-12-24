#!/usr/bin/env bash
# Only the integration's west lab, after the v0.5.0 comparison.
set -euo pipefail
lab=$(realpath "${1:?lab directory}")
src=$(realpath "${2:?source archive of controller commit af0d649836f501a9d2e931a20eec309da84dc689}")
export KUBECONFIG="$lab/west.yaml"
cluster=iacstack-backstage-v1-west
node=$cluster-control-plane
ns=day2-operations
[[ $(kubectl config current-context) == kind-$cluster ]]
[[ $(kubectl get nodes -o name) == node/$node ]]
repo=localhost/iacstack-backstage-v1-retry
digest=$(docker image inspect --format '{{.Id}}' "$repo:af0d649")
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]]
# Docker Desktop with the containerd image store. Check on-node descriptor
# before introducing a digest reference for an image loaded without a registry.
ctr_local(){ docker exec "$node" ctr -n k8s.io images "$@"; }
[[ $(ctr_local list | awk -v name="$repo:af0d649" '$1==name {print $3}') == "$digest" ]]
if ! ctr_local list -q | grep -Fx "$repo@$digest"; then
  ctr_local tag "$repo:af0d649" "$repo@$digest"
fi
printf '%s' "$repo@$digest" > "$lab/west.image"
kubectl apply -f "$src/config/crd"
kubectl wait --for=condition=Established crd/iacstackretryrequests.iacstack.io --timeout=60s
cp "$src/examples/day2-ondemand/controller-values.yaml" "$lab/west-values.yaml"
cat >> "$lab/west-values.yaml" <<'EOF'
- name: retry-preview
  namespace: day2-operations
  templateRef: {name: retry-preview}
  serviceAccountName: retry-preview
  contract: {authorization: true}
  parameters:
    input: {intent: intent}
    output:
      executionBinding: execution-binding
      authorizationRequest: authorization-request
      executionResult: execution-result
EOF
helm upgrade portal "$src/charts/iacstack-controller" -n platform -f "$lab/west-values.yaml" \
  --set defaultWorkflow=local-day2 --set image.repository="$repo" --set image.digest="$digest" --set image.pullPolicy=Never --wait --timeout 120s
kubectl -n platform rollout status deployment/portal
kubectl -n "$ns" create serviceaccount retry-preview
kubectl -n "$ns" create role preview-results --verb=create,patch --resource=workflowtaskresults.argoproj.io
kubectl -n "$ns" create rolebinding preview-results --role=preview-results --serviceaccount="$ns:retry-preview"
kubectl -n "$ns" create role portal-retry --verb=get,create --resource=iacstackretryrequests.iacstack.io
kubectl -n "$ns" create rolebinding portal-retry --role=portal-retry --serviceaccount="$ns:portal-operator"
kubectl create -f lab/retry.yaml
"$lab/cli-dev" kubectl run retry-ui -n "$ns" --name first-run --input instance_id=local-a
for stack in retry-ui retry-race; do
  kubectl -n "$ns" wait iacstack/"$stack" --for=jsonpath='{.status.execution.retryEligible}'=true --timeout=160s
  "$lab/cli-dev" kubectl status "$stack" -n "$ns" -o json | jq '.execution | {retryEligible,retryBlockedReason,attempt,sequence,workflowUID}'
done
