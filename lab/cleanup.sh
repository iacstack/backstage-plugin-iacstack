#!/usr/bin/env bash
set -euo pipefail
lab=$(realpath "${1:?lab directory}")
for c in east west;do
 export KUBECONFIG="$lab/$c.yaml"
 if ! test -s "$KUBECONFIG";then continue;fi
 [[ $(kubectl config current-context) == kind-iacstack-backstage-v1-$c ]]
 [[ $(kubectl get nodes -o name) == node/iacstack-backstage-v1-$c-control-plane ]]
 kind delete cluster --name iacstack-backstage-v1-$c --kubeconfig "$KUBECONFIG"
done
# Remove only the disposable image built by install.sh.
if test -f "$lab/day2.image" && [[ "$(docker image inspect --format '{{.Id}}' iacstack-backstage-v1-day2:local)" == "$(cat "$lab/day2.image")" ]];then
 docker image rm iacstack-backstage-v1-day2:local
fi
