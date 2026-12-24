#!/usr/bin/env bash
# Read-only human review exercise. No decision is submitted.
set -euo pipefail
umask 077
lab=$(realpath "${1:?lab directory}")
export KUBECONFIG="$lab/east.yaml"
[[ $(kubectl config current-context) == kind-iacstack-backstage-v1-east ]]
[[ $(kubectl get nodes -o name) == node/iacstack-backstage-v1-east-control-plane ]]
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$lab/argo.key" -out "$lab/argo.crt" -days 1 -subj /CN=localhost -addext 'subjectAltName=IP:127.0.0.1,DNS:localhost' 2>/dev/null
kubectl -n argo create secret tls argo-server-tls --cert="$lab/argo.crt" --key="$lab/argo.key"
helm upgrade argo argo-workflows --repo https://argoproj.github.io/argo-helm --version 2.0.20 --namespace argo --set server.enabled=true --set server.secure=true --set 'server.authModes[0]=client' --set 'server.extraArgs[0]=--tls-certificate-secret-name=argo-server-tls' --wait
cp "$lab/values.yaml" "$lab/review-values.yaml"
cat >> "$lab/review-values.yaml" <<'EOF'
- name: preview-review
  namespace: day2-operations
  templateRef: {name: preview-review}
  serviceAccountName: day2-runner
  contract: {authorization: true}
  parameters:
    input: {intent: intent}
    output:
      executionBinding: execution-binding
      executionProgress: execution-progress
      authorizationRequest: authorization-request
      approvalRequest: approval-request
      executionResult: execution-result
EOF
helm upgrade portal "$lab/iac-stack-controller-0.6.0/charts/iacstack-controller" -n platform -f "$lab/review-values.yaml" --set defaultWorkflow=local-day2 --wait --set image.digest="$(cut -d@ -f2 "$lab/east.image")" --set image.repository="$(cut -d@ -f1 "$lab/east.image")"
kubectl -n platform rollout status deployment/portal
kubectl apply -f lab/review.yaml
kubectl -n argo get deploy
