#!/usr/bin/env bash
# One opt-in, isolated Kind cluster. No GitHub writes or automatic merge.
set -euo pipefail
umask 077
lab=$(realpath "${1:?empty dedicated directory}")
export KUBECONFIG="$lab/golden.yaml"
cluster=iacstack-backstage-v1-golden
ns=day2-operations
check_cluster() {
 [[ $(kubectl config current-context) == "kind-$cluster" ]]
 [[ $(kubectl get nodes -o name) == "node/$cluster-control-plane" ]]
}
case ${2:?install, sync or cleanup} in
 install)
  test ! -e "$KUBECONFIG"
  if kind get clusters 2>/dev/null | grep -Fx "$cluster"; then exit 1; fi
  src=$(realpath "${3:?v0.6.0 source}")
  kind create cluster --name "$cluster" --image kindest/node:v1.35.0 --kubeconfig "$KUBECONFIG"
  check_cluster
  helm install argo argo-workflows --repo https://argoproj.github.io/argo-helm --version 2.0.20 --namespace argo --create-namespace --set server.enabled=false
  kubectl create namespace "$ns"
  kubectl -n "$ns" create sa day2-runner
  kubectl -n "$ns" create role preview-results --verb=create,patch --resource=workflowtaskresults.argoproj.io
  kubectl -n "$ns" create rolebinding preview-results --role=preview-results --serviceaccount="$ns:day2-runner"
  runner="${IACSTACK_LAB_RUNNER:?pinned runner required}"
  kind load docker-image "$runner" --name "$cluster"
  sed "s|iacstack-backstage-v1-day2:local|$runner|" lab/preview.yaml | kubectl create -f -
  printf 'workflows:\n' > "$lab/aliases.yaml"
  for alias in network ec2 database ansible; do
   sed -n '/^- name:/,$p' "$src/examples/day2-ondemand/controller-values.yaml" | sed -e "s/^- name: local-day2/- name: preview-$alias/" -e 's/templateRef: {name: local-day2}/templateRef: {name: offline-preview}/' >> "$lab/aliases.yaml"
  done
  image="${IACSTACK_LAB_CONTROLLER:?pinned controller required}"
  [[ "$image" =~ ^[a-z0-9.:-]+/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ ]]
  printf '%s' "$image" > "$lab/golden.image"
  kubectl apply -f "$src/config/crd"
  helm install portal "$src/charts/iacstack-controller" -n platform --create-namespace -f "$lab/aliases.yaml" --set defaultWorkflow=preview-network --wait --set image.digest="${image#*@}" --set image.repository="${image%@*}"
  kubectl config view --raw --minify -o jsonpath='{.clusters[0].cluster.certificate-authority-data}' | base64 -d > "$lab/golden.ca"
  kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}' > "$lab/golden.url"
  kubectl -n "$ns" create role portal-read --verb=get,list --resource=iacstacks.iacstack.io
  kubectl -n platform create role portal-version --verb=get --resource=deployments.apps --resource-name=portal
  for id in designer squad; do
   kubectl -n "$ns" create sa "portal-$id"
   kubectl -n "$ns" create token "portal-$id" --duration=2h > "$lab/$id.token"
   kubectl -n "$ns" create rolebinding "portal-read-$id" --role=portal-read --serviceaccount="$ns:portal-$id"
   kubectl -n platform create rolebinding "portal-version-$id" --role=portal-version --serviceaccount="$ns:portal-$id"
  done
  helm install iacstack-backstage-v1-cd argo-cd --repo https://argoproj.github.io/argo-helm --version 10.20.13 -n backstage-cd --create-namespace \
   --set dex.enabled=false --set server.enabled=false --set notifications.enabled=false --set applicationSet.enabled=false --set 'configs.cm.admin\.enabled=false' --wait --timeout 4m
 ;;
 sync)
  check_cluster
  revision=${3:?reviewed fixture commit}
  [[ $revision =~ ^[a-f0-9]{40}$ ]]
  kubectl -n backstage-cd create -f - <<EOF
apiVersion: argoproj.io/v1alpha1
kind: AppProject
metadata: {name: golden-preview}
spec:
  sourceRepos: [https://github.com/iacstack/backstage-plugin-iacstack.git]
  destinations: [{namespace: day2-operations, server: 'https://kubernetes.default.svc'}]
  namespaceResourceWhitelist: [{group: iacstack.io, kind: IaCStack}]
---
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata: {name: commerce}
spec:
  project: golden-preview
  source:
    repoURL: https://github.com/iacstack/backstage-plugin-iacstack.git
    targetRevision: $revision
    path: examples/golden/infra/golden/day2-operations
  destination:
    server: https://kubernetes.default.svc
    namespace: day2-operations
  syncPolicy:
    automated: {prune: false, selfHeal: false}
EOF
  kubectl -n backstage-cd wait application/commerce --for=jsonpath='{.status.sync.status}'=Synced --timeout=150s
  kubectl -n "$ns" get iacstacks
  kubectl -n "$ns" wait iacstack/orders-ansible --for=condition=Ready --timeout=220s
  kubectl -n backstage-cd get application/commerce -o custom-columns=REV:.status.sync.revision,SYNC:.status.sync.status,HEALTH:.status.health.status
  kubectl -n "$ns" get iacstacks -o custom-columns=STACK:.metadata.name,REASON:.status.execution.reason,UID:.status.execution.workflowUID
 ;;
 cleanup)
  check_cluster
  kind delete cluster --name "$cluster" --kubeconfig "$KUBECONFIG"
 ;;
 *) exit 2 ;;
esac
