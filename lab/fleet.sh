#!/usr/bin/env bash
set -euo pipefail
lab=$(realpath "${1:?lab directory}")
export KUBECONFIG="$lab/east.yaml"
[[ $(kubectl config current-context) == kind-iacstack-backstage-v1-east ]]
src="$lab/iac-stack-controller-0.6.0"
values="$lab/values.yaml"
cp "$src/examples/day2-ondemand/controller-values.yaml" "$values"
for alias in network ec2 database ansible;do
 cat >> "$values" <<EOF
- name: preview-$alias
  namespace: day2-operations
  templateRef: {name: offline-preview}
  serviceAccountName: day2-runner
  contract: {authorization: true}
  parameters:
    input: {intent: intent}
    output:
      executionBinding: execution-binding
      authorizationRequest: authorization-request
      executionResult: execution-result
EOF
done
kubectl apply -f lab/preview.yaml
helm upgrade portal "$lab/iacstack-controller-0.6.0.tgz" -n platform -f "$values" --set defaultWorkflow=local-day2 --wait --set image.digest="$(cut -d@ -f2 "$lab/east.image")" --set image.repository="$(cut -d@ -f1 "$lab/east.image")"
kubectl -n platform rollout status deployment/portal
# Lab only. Supply pre-rendered fixtures independently of the plugin.
kubectl create -f "$lab/intent"
for i in $(seq -w 1 93); do
 suspend=false
 if (( 10#$i % 5 == 0 )); then suspend=true;fi
 cat <<EOF
---
apiVersion: iacstack.io/v1alpha1
kind: IaCStack
metadata: {namespace: day2-operations, name: agent-$i}
spec:
  suspend: $suspend
  workflowRef: {name: local-day2}
  sourceRef: {repository: local-day2, path: enrolled-configmaps, version: local-day2-v1}
  reconciliation: {mode: OnDemand}
  lifecycle: {deletionPolicy: Retain}
  inputs: {instance_id: local-a, operation: verify}
EOF
done | kubectl create -f -
