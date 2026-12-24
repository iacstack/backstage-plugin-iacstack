#!/usr/bin/env bash
# Cloud smoke uses an existing approved sandbox; never provisions or deletes EKS.
set -euo pipefail
umask 077
op=${1:?up, test, or down}
session=${2:?session}
expected_uid=${3:-}
[[ "$op" == up || "$op" == test || "$op" == down ]]
[[ "$session" =~ ^[a-z0-9]([a-z0-9-]{0,22}[a-z0-9])?$ ]]
: "${AWS_ACCOUNT_ID:?}" "${AWS_REGION:?}" "${EKS_CLUSTER_NAME:?}"
[[ "$AWS_ACCOUNT_ID" =~ ^[0-9]{12}$ ]]
[[ "$EKS_CLUSTER_NAME" =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$ ]]
[[ "$AWS_REGION" =~ ^[a-z]{2}-[a-z0-9-]+-[0-9]+$ ]]
[[ "$op" == up && -z "$expected_uid" || "$op" != up && "$expected_uid" =~ ^[0-9a-f-]{36}$ ]]
[[ $(aws sts get-caller-identity --query Account --output text) == "$AWS_ACCOUNT_ID" ]]
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
ns="backstage-smoke-$session"
aws eks describe-cluster --region "$AWS_REGION" --name "$EKS_CLUSTER_NAME" --output json > "$dir/cluster.json"
jq -e --arg account "$AWS_ACCOUNT_ID" --arg region "$AWS_REGION" --arg name "$EKS_CLUSTER_NAME" '
 .cluster.status == "ACTIVE" and
 .cluster.arn == ("arn:aws:eks:"+$region+":"+$account+":cluster/"+$name) and
 .cluster.tags["iacstack:purpose"] == "backstage-qualification" and
 .cluster.tags["iacstack:owner"] == "iacstack" and
 (.cluster.endpoint | startswith("https://")) and
 (.cluster.certificateAuthority.data | length > 0)' "$dir/cluster.json" >/dev/null
export KUBECONFIG="$dir/admin.yaml"
aws eks update-kubeconfig --region "$AWS_REGION" --name "$EKS_CLUSTER_NAME" --kubeconfig "$KUBECONFIG" >/dev/null
chmod 600 "$KUBECONFIG"
k() { kubectl --request-timeout=20s "$@"; }
owned() {
 k get namespace "$ns" -o json | jq -e --arg session "$session" --arg uid "$expected_uid" '
 .metadata.labels["iacstack.io/lab-owner"] == "backstage-smoke" and
 .metadata.labels["iacstack.io/lab-session"] == $session and
 .metadata.uid == $uid and .metadata.deletionTimestamp == null' >/dev/null
}
if [[ "$op" != down ]]; then
 : "${EKS_CONTROLLER_NAMESPACE:?}" "${EKS_CONTROLLER_DEPLOYMENT:?}" "${EKS_CONTROLLER_IMAGE:?}"
 [[ "$EKS_CONTROLLER_NAMESPACE" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]]
 [[ "$EKS_CONTROLLER_DEPLOYMENT" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]]
 [[ "$EKS_CONTROLLER_IMAGE" =~ ^ghcr\.io/iacstack/iacstack-controller@sha256:[a-f0-9]{64}$ ]]
 k -n "$EKS_CONTROLLER_NAMESPACE" get deployment "$EKS_CONTROLLER_DEPLOYMENT" -o json |
   jq -e --arg image "$EKS_CONTROLLER_IMAGE" '
   .spec.replicas > 0 and .status.observedGeneration == .metadata.generation and
   .status.readyReplicas == .spec.replicas and .status.updatedReplicas == .spec.replicas and
   .status.replicas == .spec.replicas and
   ([.spec.template.spec.containers[] | select(.name=="controller" and .image==$image)] | length)==1' >/dev/null
fi
case "$op" in
 up)
   # CREATE, not apply: never adopt an existing namespace.
   jq -n --arg ns "$ns" --arg session "$session" '{apiVersion:"v1",kind:"Namespace",metadata:{name:$ns,labels:{"iacstack.io/lab-owner":"backstage-smoke","iacstack.io/lab-session":$session}}}' | k create -f - >/dev/null
   expected_uid=$(k get namespace "$ns" -o jsonpath='{.metadata.uid}')
   echo "Session namespace UID: $expected_uid"
   owned
   k -n "$ns" create serviceaccount portal-reader
   k -n "$ns" create role portal-read --verb=get,list --resource=iacstacks.iacstack.io
   k -n "$ns" create rolebinding portal-read --role=portal-read --serviceaccount="$ns:portal-reader"
   ;;
 test)
   owned
   # New scoped token for each run; no impersonation or elevated fallback.
   k -n "$ns" create token portal-reader --duration=10m > "$dir/token"
   jq -r '.cluster.certificateAuthority.data' "$dir/cluster.json" | base64 -d > "$dir/ca.crt"
   jq -r '.cluster.endpoint' "$dir/cluster.json" > "$dir/api"
   EKS_SMOKE_DIR="$dir" EKS_SMOKE_NAMESPACE="$ns" node --import tsx lab/eks-probe.ts
   ;;
 down)
   owned
   # Server-side UID precondition prevents deleting a replacement namespace.
   jq -n --arg uid "$expected_uid" '{apiVersion:"v1",kind:"DeleteOptions",preconditions:{uid:$uid}}' > "$dir/delete.json"
   k delete --raw "/api/v1/namespaces/$ns" -f "$dir/delete.json" >/dev/null
   kubectl --request-timeout=20s wait --for=delete "namespace/$ns" --timeout=180s
   ;;
esac
