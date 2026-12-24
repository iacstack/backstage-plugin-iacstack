#!/usr/bin/env bash
set -euo pipefail
lab=$(realpath "${1:?lab directory}")
status=0
# Try every owned cluster even if a previous API or kubeconfig failed.
clusters=$(kind get clusters) || exit 1
for c in east west; do
 name="iacstack-backstage-v1-$c"
 grep -Fxq "$name" <<<"$clusters" || continue
 export KUBECONFIG="$lab/$c.yaml"
 owned=false
 if test -s "$KUBECONFIG" && [[ $(kubectl config current-context 2>/dev/null) == "kind-$name" ]] && [[ $(kubectl --request-timeout=10s get nodes -o name 2>/dev/null) == "node/$name-control-plane" ]]; then
   owned=true
 elif [[ ${GITHUB_ACTIONS:-} == true && -n ${GITHUB_RUN_ID:-} && -n ${GITHUB_RUN_ATTEMPT:-} && -f "$lab/$c.kind-intent" && $(cat "$lab/$c.kind-intent") == "$GITHUB_RUN_ID:$GITHUB_RUN_ATTEMPT" ]]; then
   # Only on the disposable hosted runner, after installer verified no such cluster.
   owned=true
 fi
 if [[ "$owned" == true ]]; then
   kind delete cluster --name "$name" --kubeconfig "$KUBECONFIG" || status=1
 else
   echo "Refusing cleanup of $name without ownership evidence; inspect the isolated lab." >&2
   status=1
 fi
done
if test -f "$lab/day2.image" && [[ "$(docker image inspect --format '{{.Id}}' iacstack-backstage-v1-day2:local 2>/dev/null || true)" == "$(cat "$lab/day2.image")" ]]; then
 docker image rm iacstack-backstage-v1-day2:local || status=1
fi
exit "$status"
