#!/usr/bin/env bash
# Opt-in qualification of a reviewed Git snapshot. No write access to Git.
set -euo pipefail
lab=$(realpath "${1:?lab directory}")
export KUBECONFIG="$lab/east.yaml"
[[ $(kubectl config current-context) == kind-iacstack-backstage-v1-east ]]
[[ $(kubectl get nodes -o name) == node/iacstack-backstage-v1-east-control-plane ]]
if [[ ${2:-} == install ]];then
 helm upgrade --install iacstack-backstage-v1-cd argo-cd --repo https://argoproj.github.io/argo-helm --version 10.20.13 -n backstage-cd --create-namespace \
  --set dex.enabled=false --set server.enabled=false --set notifications.enabled=false --set applicationSet.enabled=false --set 'configs.cm.admin\.enabled=false' --wait --timeout 4m
 exit
fi
revision=${2:?reviewed integration repository commit}
[[ $revision =~ ^[a-f0-9]{40}$ ]]
git diff --exit-code "$revision" -- lab/sync
kubectl -n backstage-cd apply -f - <<EOF
apiVersion: argoproj.io/v1alpha1
kind: AppProject
metadata: {name: sandbox}
spec:
  sourceRepos: [https://github.com/iacstack/backstage-plugin-iacstack.git]
  destinations: [{namespace: day2-operations, server: 'https://kubernetes.default.svc'}]
  namespaceResourceWhitelist: [{group: iacstack.io, kind: IaCStack}]
---
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata: {name: offline-stack}
spec:
  project: sandbox
  source:
    repoURL: https://github.com/iacstack/backstage-plugin-iacstack.git
    targetRevision: $revision
    path: lab/sync
  destination:
    server: https://kubernetes.default.svc
    namespace: day2-operations
  syncPolicy:
    automated: {prune: false, selfHeal: false}
EOF
kubectl -n backstage-cd wait application/offline-stack --for=jsonpath='{.status.sync.status}'=Synced --timeout=150s
kubectl -n day2-operations wait iacstack/orbit-ec2 --for=condition=Ready --timeout=120s
