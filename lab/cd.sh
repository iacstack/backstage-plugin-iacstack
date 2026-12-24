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
case "$revision" in
  fb0aeeae07c927a66f3c948d83dcf71e348a285d) app=offline-stack; path=lab/sync; last=orbit-ec2;;
  8619e41738861164527b0d5088e64ada03653e54) app=solo; path=infra/east/day2-operations; last=lab-solo-ec2;;
  7c777f2f48a09fd9738db461a6afd7ae9bb99383) app=composite; path=infra/east/day2-operations; last=lab-composite-ansible;;
  *) echo 'Only reviewed offline fixtures can be synced by this lab.' >&2; exit 1;;
esac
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
metadata: {name: $app}
spec:
  project: sandbox
  source:
    repoURL: https://github.com/iacstack/backstage-plugin-iacstack.git
    targetRevision: $revision
    path: $path
  destination:
    server: https://kubernetes.default.svc
    namespace: day2-operations
  syncPolicy:
    automated: {prune: false, selfHeal: false}
EOF
kubectl -n backstage-cd wait application/"$app" --for=jsonpath='{.status.sync.status}'=Synced --timeout=150s
kubectl -n day2-operations wait iacstack/"$last" --for=condition=Ready --timeout=120s
