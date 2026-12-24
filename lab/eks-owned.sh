#!/usr/bin/env bash
# Versioned dedicated cluster lifecycle. Use only inside the protected AWS sandbox.
set -euo pipefail
umask 077
op=${1:?up/test/down}
session=${2:?session}
receipt=${3:-}
confirm=${4:-}
[[ "$op" =~ ^(up|test|down)$ && "$session" =~ ^[a-z][a-z0-9-]{3,23}$ ]]
: "${AWS_REGION:?}" "${AWS_ACCOUNT_ID:?}" "${AWS_ROLE_ARN:?}"
[[ "$AWS_ACCOUNT_ID" =~ ^[0-9]{12}$ && "$AWS_REGION" =~ ^[a-z]{2}-[a-z0-9-]+-[0-9]+$ ]]
[[ $(aws sts get-caller-identity --query Account --output text) == "$AWS_ACCOUNT_ID" ]]
export EKS_CLUSTER_NAME="backstage-eks-$session"
name="$EKS_CLUSTER_NAME"
dir=$(mktemp -d)
endpoint_owned=false
stack_id=
endpoint() {
 local update status
 update=$(aws eks update-cluster-config --region "$AWS_REGION" --name "$name" --resources-vpc-config "$1" --query update.id --output text) || return 1
 for i in $(seq 1 90); do
   status=$(aws eks describe-update --region "$AWS_REGION" --name "$name" --update-id "$update" --query update.status --output text) || return 1
   case "$status" in Successful) return 0;; Failed|Cancelled) return 1;; esac
   sleep 10
 done
 return 1
}
finish() {
 local rc=$?
 trap - EXIT
 set +e
 if $endpoint_owned; then
   restored=false
   for i in 1 2 3; do
     if endpoint endpointPublicAccess=false,endpointPrivateAccess=true; then restored=true; break; fi
     sleep 15
   done
   if ! $restored; then echo "Private endpoint restore failed: approved owner must inspect and close/delete $name" >&2; rc=1; fi
 fi
 rm -rf -- "$dir"
 exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT TERM

verify_owned() {
 aws cloudformation describe-stacks --region "$AWS_REGION" --stack-name "$name" --output json > "$dir/stack.json"
 jq -e --arg session "$session" --arg name "$name" --arg account "$AWS_ACCOUNT_ID" --arg region "$AWS_REGION" --arg receipt "$receipt" '
 .Stacks[0] as $s | $s.StackName == $name and
 ($s.StackId | startswith("arn:aws:cloudformation:"+$region+":"+$account+":stack/"+$name+"/")) and
 ($s.StackId | endswith("/"+$receipt)) and
 any($s.Tags[]; .Key=="IaCStackLab" and .Value=="backstage-qualification") and
 any($s.Tags[]; .Key=="IaCStackSession" and .Value==$session) and
 any($s.Tags[]; .Key=="IaCStackOwner" and .Value=="iacstack-backstage")' "$dir/stack.json" >/dev/null
 stack_id=$(jq -r '.Stacks[0].StackId' "$dir/stack.json")
}
verify_cluster() {
 aws eks describe-cluster --region "$AWS_REGION" --name "$name" --output json > "$dir/cluster.json"
 jq -e --arg session "$session" --arg name "$name" --arg account "$AWS_ACCOUNT_ID" --arg region "$AWS_REGION" --arg stack "$stack_id" '
 .cluster.arn == ("arn:aws:eks:"+$region+":"+$account+":cluster/"+$name) and
 .cluster.tags["IaCStackLab"]=="backstage-qualification" and
 .cluster.tags["IaCStackSession"]==$session and .cluster.tags["IaCStackOwnerStack"]==$stack and
 .cluster.tags["iacstack:purpose"]=="backstage-qualification" and .cluster.tags["iacstack:owner"]=="iacstack"' "$dir/cluster.json" >/dev/null
}
case "$op" in
 up)
   [[ -z "$receipt" && "$confirm" == "$name" ]]
   : "${EKS_CLUSTER_ROLE_ARN:?}" "${EKS_NODE_ROLE_ARN:?}" "${EKS_KUBERNETES_VERSION:?}" "${EKS_CONTROLLER_IMAGE:?}" "${GITHUB_SHA:?}"
   [[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ && "$EKS_CONTROLLER_IMAGE" =~ ^ghcr\.io/iacstack/iacstack-controller@sha256:[a-f0-9]{64}$ ]]
   [[ "$EKS_KUBERNETES_VERSION" =~ ^1\.[0-9]{2}$ ]]
   for role in "$EKS_CLUSTER_ROLE_ARN" "$EKS_NODE_ROLE_ARN" "$AWS_ROLE_ARN"; do
     [[ "$role" == "arn:aws:iam::$AWS_ACCOUNT_ID:role/"* ]]
   done
   # Distinguish absence from denied permissions or failed transport.
   if aws cloudformation describe-stacks --region "$AWS_REGION" --stack-name "$name" >"$dir/existing" 2>"$dir/error"; then exit 1; fi
   grep -qE '\(ValidationError\).*does not exist' "$dir/error"
   if aws eks describe-cluster --region "$AWS_REGION" --name "$name" >"$dir/existing" 2>"$dir/error"; then exit 1; fi
   grep -q '(ResourceNotFoundException)' "$dir/error"
   expires=$(( $(date +%s) + 4 * 3600 ))
   mapfile -t azs < <(aws ec2 describe-availability-zones --region "$AWS_REGION" --filters Name=state,Values=available Name=zone-type,Values=availability-zone --query 'AvailabilityZones[].ZoneName' --output text | tr '\t' '\n' | sort)
   (( ${#azs[@]} >= 2 ))
   stack_id=$(aws cloudformation create-stack --region "$AWS_REGION" --stack-name "$name" --template-body file://lab/eks-cluster.yaml --on-failure ROLLBACK --timeout-in-minutes 55 \
     --parameters "ParameterKey=Session,ParameterValue=$session" "ParameterKey=ExpiresAt,ParameterValue=$expires" "ParameterKey=KubernetesVersion,ParameterValue=$EKS_KUBERNETES_VERSION" \
       "ParameterKey=AvailabilityZoneA,ParameterValue=${azs[0]}" "ParameterKey=AvailabilityZoneB,ParameterValue=${azs[1]}" \
       "ParameterKey=ClusterRole,ParameterValue=$EKS_CLUSTER_ROLE_ARN" "ParameterKey=NodeRole,ParameterValue=$EKS_NODE_ROLE_ARN" "ParameterKey=OperatorRole,ParameterValue=$AWS_ROLE_ARN" \
     --tags Key=IaCStackLab,Value=backstage-qualification "Key=IaCStackSession,Value=$session" Key=IaCStackOwner,Value=iacstack-backstage "Key=IaCStackCandidate,Value=$GITHUB_SHA" "Key=IaCStackControllerDigest,Value=${EKS_CONTROLLER_IMAGE#*@}" "Key=IaCStackExpiresAt,Value=$expires" --query StackId --output text)
   receipt=${stack_id##*/}
   [[ "$receipt" =~ ^[0-9a-f-]{36}$ ]]
   echo "Owned stack receipt: $receipt (save even if up fails)"
   aws cloudformation wait stack-create-complete --region "$AWS_REGION" --stack-name "$stack_id"
   verify_owned
   verify_cluster
   jq -e '.cluster.resourcesVpcConfig.endpointPublicAccess == false' "$dir/cluster.json" >/dev/null
   ;;
 test)
   [[ "$receipt" =~ ^[0-9a-f-]{36}$ && -z "$confirm" ]]
   verify_owned
   jq -e --arg candidate "${GITHUB_SHA:?}" --arg digest "${EKS_CONTROLLER_IMAGE#*@}" '.Stacks[0].StackStatus=="CREATE_COMPLETE" and any(.Stacks[0].Tags[]; .Key=="IaCStackCandidate" and .Value==$candidate) and any(.Stacks[0].Tags[]; .Key=="IaCStackControllerDigest" and .Value==$digest)' "$dir/stack.json" >/dev/null
   expires=$(jq -er '.Stacks[0].Tags[] | select(.Key=="IaCStackExpiresAt") | .Value' "$dir/stack.json")
   [[ "$expires" =~ ^[0-9]{10}$ ]]
   (( expires > $(date +%s) ))
   verify_cluster
   # Close a previously interrupted endpoint before restricted test access.
   endpoint_owned=true
   endpoint endpointPublicAccess=false,endpointPrivateAccess=true
   addr=$(curl -fsS4 --proto '=https' --max-time 15 https://checkip.amazonaws.com)
   cidr=$(python3 -c 'import ipaddress,sys; i=ipaddress.IPv4Address(sys.argv[1]); assert i.is_global; print(str(i)+"/32")' "$addr")
   endpoint "endpointPublicAccess=true,endpointPrivateAccess=true,publicAccessCidrs=$cidr"
   export KUBECONFIG="$dir/bootstrap.yaml"
   aws eks update-kubeconfig --region "$AWS_REGION" --name "$name" --kubeconfig "$KUBECONFIG" >/dev/null
   chmod 600 "$KUBECONFIG"
   # Same reviewed controller source and chart pin as the Kind installer.
   revision=$(node -p "require('./plugins/backend/dist/access.js').candidateRevision")
   [[ "$revision" =~ ^[0-9a-f]{40}$ && "$EKS_CONTROLLER_IMAGE" =~ ^ghcr\.io/iacstack/iacstack-controller@sha256:[a-f0-9]{64}$ ]]
   curl -fsSL "https://codeload.github.com/iacstack/iac-stack-controller/tar.gz/$revision" | tar -xz -C "$dir"
   src="$dir/iac-stack-controller-$revision"
   helm pull oci://ghcr.io/iacstack/charts/iacstack-controller --version 0.6.0 --destination "$dir" 2>&1 | tee "$dir/chart.log"
   grep -Fx 'Digest: sha256:1f3c112ad847ec0453cc8984b59eae73bd7eb022fc855cf3add84d8c1d7cce04' "$dir/chart.log"
   helm upgrade --install argo argo-workflows --repo https://argoproj.github.io/argo-helm --version 2.0.20 --namespace argo --create-namespace --set server.enabled=false --wait --timeout 5m
   kubectl apply -f "$src/config/crd"
   kubectl apply -f "$src/examples/day2-ondemand/setup.yaml"
   helm upgrade --install portal "$dir/iacstack-controller-0.6.0.tgz" -n platform --create-namespace -f "$src/examples/day2-ondemand/controller-values.yaml" --wait --timeout 5m --set image.digest="${EKS_CONTROLLER_IMAGE#*@}" --set image.repository="${EKS_CONTROLLER_IMAGE%@*}"
   export EKS_CONTROLLER_NAMESPACE=platform EKS_CONTROLLER_DEPLOYMENT=portal
   # Each retest gets a disposable namespace and tears it down. Cluster stays available.
   smoke_id="r${GITHUB_RUN_ID:?}${GITHUB_RUN_ATTEMPT:?}"
   ns="backstage-smoke-$smoke_id"
   [[ -z $(kubectl get namespace "$ns" --ignore-not-found -o name) ]]
   cleanup_probe() {
     local rc=$? raw uid
     trap - EXIT
     if ! raw=$(kubectl --request-timeout=20s get namespace "$ns" --ignore-not-found -o json); then
       echo "Probe cleanup could not read namespace; inspect the owned session before teardown." >&2
       rc=1
     elif [[ -z "$raw" ]]; then
       echo "Probe namespace absent."
     elif ! uid=$(jq -er --arg id "$smoke_id" 'select(.metadata.labels["iacstack.io/lab-owner"]=="backstage-smoke" and .metadata.labels["iacstack.io/lab-session"]==$id) | .metadata.uid' <<<"$raw") || [[ ! "$uid" =~ ^[0-9a-f-]{36}$ ]]; then
       echo "Probe namespace exists but ownership/UID is unverified; refusing delete." >&2
       rc=1
     elif ! bash lab/eks-smoke.sh down "$smoke_id" "$uid"; then
       echo "Probe cleanup failed; inspect the owned namespace." >&2
       rc=1
     fi
     exit "$rc"
   }
   # Use a child shell so cleanup executes on success/failure before endpoint closes.
   (
     trap cleanup_probe EXIT
     bash lab/eks-smoke.sh up "$smoke_id"
     uid=$(kubectl get namespace "$ns" -o jsonpath='{.metadata.uid}')
     bash lab/eks-smoke.sh test "$smoke_id" "$uid"
   )
   ;;
 down)
   [[ "$receipt" =~ ^[0-9a-f-]{36}$ && "$confirm" == "$name" ]]
   verify_owned
   # If cluster exists, require ownership tags too. A rolled-back stack may have no cluster.
   if aws eks describe-cluster --region "$AWS_REGION" --name "$name" >"$dir/existing" 2>"$dir/error"; then
     verify_cluster
   else
     grep -q '(ResourceNotFoundException)' "$dir/error"
   fi
   aws cloudformation delete-stack --region "$AWS_REGION" --stack-name "$stack_id"
   aws cloudformation wait stack-delete-complete --region "$AWS_REGION" --stack-name "$stack_id"
   if aws eks describe-cluster --region "$AWS_REGION" --name "$name" >"$dir/existing" 2>"$dir/error"; then exit 1; fi
   grep -q '(ResourceNotFoundException)' "$dir/error"
   echo "Owned cluster and stack deleted; inspect separately tagged residuals before closing session."
   ;;
esac
