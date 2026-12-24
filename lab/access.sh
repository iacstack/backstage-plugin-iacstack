#!/usr/bin/env bash
set -euo pipefail
umask 077
lab=$(realpath "${1:?lab directory}")
ns=day2-operations
for c in east west; do
 export KUBECONFIG="$lab/$c.yaml"
 [[ $(kubectl config current-context) == kind-iacstack-backstage-v1-$c ]]
 kubectl config view --raw --minify -o jsonpath='{.clusters[0].cluster.certificate-authority-data}' | base64 -d > "$lab/$c.ca"
 kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}' > "$lab/$c.url"
 k(){ kubectl -n "$ns" "$@"; }
 identities="operator"
 if [[ $c == east ]];then identities+=" alpha reviewer";else identities+=" beta";fi
 for id in $identities;do
 k create sa "portal-$id" --dry-run=client -o yaml | k apply -f -
 k create token "portal-$id" --duration=2h > "$lab/$c-$id.token"
 done
 kubectl apply -f - <<EOF
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: portal-read, namespace: day2-operations}
rules:
- apiGroups: [iacstack.io]
  resources: [iacstacks, iacstackrunrequests]
  verbs: [get, list]
- apiGroups: [iacstack.io]
  resources: [iacstackreconcilerequests]
  resourceNames: [local-day2]
  verbs: [get]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: portal-inspect, namespace: day2-operations}
rules:
- apiGroups: [argoproj.io]
  resources: [workflows]
  verbs: [get, list]
- apiGroups: [""]
  resources: [pods]
  verbs: [get, list]
- apiGroups: [""]
  resources: [pods/log]
  verbs: [get]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: portal-run, namespace: day2-operations}
rules:
- apiGroups: [iacstack.io]
  resources: [iacstackrunrequests]
  verbs: [create]
- apiGroups: [iacstack.io]
  resources: [iacstackreconcilerequests]
  resourceNames: [local-day2]
  verbs: [patch]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: portal-review, namespace: day2-operations}
rules:
- apiGroups: [iacstack.io]
  resources: [iacstackapprovals]
  verbs: [create, get, list]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: portal-runtime, namespace: platform}
rules:
- apiGroups: [apps]
  resources: [deployments]
  resourceNames: [portal]
  verbs: [get]
EOF
 for id in $identities;do
 roles=read
 case $id in
 operator) roles+=" inspect run";;
 reviewer) roles+=" inspect review";;
 alpha|beta) roles+=" run";;
 esac
 for role in $roles runtime;do
 dest=$ns
 if [[ $role == runtime ]];then dest=platform;fi
 kubectl -n "$dest" create rolebinding "portal-$role-$id" --role="portal-$role" --serviceaccount="$ns:portal-$id" --dry-run=client -o yaml | kubectl apply -f -
 done
 done
 if ! k get iacstackreconcilerequest local-day2 >/dev/null 2>&1; then
 k create -f - <<EOF
apiVersion: iacstack.io/v1alpha1
kind: IaCStackReconcileRequest
metadata: {name: local-day2}
spec: {stackUID: "$(k get iacstack local-day2 -o jsonpath='{.metadata.uid}')", sequence: 0}
EOF
 fi
done
