#!/usr/bin/env bash
# Only the integration's west lab, with the pinned controller candidate.
set -euo pipefail
lab=$(realpath "${1:?lab directory}")
src=$(realpath "${2:?source archive from the qualified installer}")
export KUBECONFIG="$lab/west.yaml"
cluster=iacstack-backstage-v1-west
node=$cluster-control-plane
ns=day2-operations
[[ $(kubectl config current-context) == kind-$cluster ]]
[[ $(kubectl get nodes -o name) == node/$node ]]
image=$(cat "$lab/west.image")
[[ "$image" == "${IACSTACK_LAB_CONTROLLER:?pinned controller required}" ]]
[[ "$image" =~ ^[a-z0-9.:-]+/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ ]]
repo=${image%@*}
digest=${image#*@}
test "$(kubectl -n platform get deployment portal -o jsonpath='{.spec.template.spec.containers[0].image}')" = "$image"
test -x "$lab/iacstack"
test "$(docker image inspect --format '{{.Id}}' iacstack-backstage-v1-day2:local)" = "$(cat "$lab/day2.image")"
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
helm upgrade portal "$lab/iacstack-controller-0.6.0.tgz" -n platform -f "$lab/west-values.yaml" \
  --set defaultWorkflow=local-day2 --set image.repository="$repo" --set image.digest="$digest" --wait --timeout 120s
kubectl -n platform rollout status deployment/portal
kubectl -n "$ns" create serviceaccount retry-preview
kubectl -n "$ns" create role preview-results --verb=create,patch --resource=workflowtaskresults.argoproj.io
kubectl -n "$ns" create rolebinding preview-results --role=preview-results --serviceaccount="$ns:retry-preview"
kubectl -n "$ns" create role portal-retry --verb=get,create --resource=iacstackretryrequests.iacstack.io
kubectl -n "$ns" create rolebinding portal-retry --role=portal-retry --serviceaccount="$ns:portal-operator"
kubectl create -f lab/retry.yaml
"$lab/iacstack" kubectl run retry-ui -n "$ns" --name first-run --input instance_id=local-a
for stack in retry-ui retry-race; do
  kubectl -n "$ns" wait iacstack/"$stack" --for=jsonpath='{.status.execution.retryEligible}'=true --timeout=160s
  "$lab/iacstack" kubectl status "$stack" -n "$ns" -o json | jq '.execution | {retryEligible,retryBlockedReason,attempt,sequence,workflowUID}'
done
