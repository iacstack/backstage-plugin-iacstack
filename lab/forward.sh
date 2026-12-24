#!/usr/bin/env bash
set -eu
lab=$(realpath "${1:?lab directory}")
export KUBECONFIG="$lab/east.yaml"
[[ $(kubectl config current-context) == kind-iacstack-backstage-v1-east ]]
exec timeout 600s kubectl -n argo port-forward --address 127.0.0.1 deployment/argo-argo-workflows-server :2746
