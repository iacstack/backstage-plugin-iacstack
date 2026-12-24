#!/usr/bin/env bash
set -euo pipefail
lab=$(realpath "${1:?lab directory}")
docker run --rm --entrypoint cat "${IACSTACK_LAB_RUNNER:?pinned runner required}" /usr/local/bin/iacstack > "$lab/iacstack"
chmod 700 "$lab/iacstack"
for c in east west; do
 export KUBECONFIG="$lab/$c.yaml"
 [[ $(kubectl config current-context) == kind-iacstack-backstage-v1-$c ]]
 "$lab/iacstack" kubectl list -n day2-operations -o json > "$lab/$c.cli.json"
done
