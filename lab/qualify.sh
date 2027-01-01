#!/usr/bin/env bash
# Dedicated Kind lab. The caller owns cleanup; never use the default context.
set -euo pipefail
umask 077
export IACSTACK_LAB
IACSTACK_LAB=$(realpath "${1:?private lab directory}")
suite=${2:-i6-prepare}
case "$suite" in
  native-direct) exec bash lab/direct050.sh ;;
  i6-prepare|i6-kind) exec bash lab/prepare050.sh "$suite" ;;
esac
# Historical baseline and exact staged release lane only.
[[ "$suite" == baseline || "$suite" == extended ]]
bash lab/install.sh "$IACSTACK_LAB"
bash lab/access.sh "$IACSTACK_LAB"
node --import tsx lab/verify.ts
node --import tsx lab/render.ts
bash lab/fleet.sh "$IACSTACK_LAB"
kubectl --kubeconfig "$IACSTACK_LAB/east.yaml" -n day2-operations wait iacstack/atlas-ansible --for=condition=Ready --timeout=180s
bash lab/parity.sh "$IACSTACK_LAB"
node --import tsx lab/measure.ts
[[ "$suite" == extended ]] || exit 0
# Create local-only TLS fixtures; OpenSSL ca supports explicit dates on older runners.
(
  cd "$IACSTACK_LAB"
  for file in testca.key fixture.key valid.crt expired.crt testca.crt index.txt serial; do test ! -e "$file"; done
  openssl req -x509 -newkey rsa:2048 -nodes -keyout testca.key -out testca.crt -days 1 -subj /CN=BackstageLocalTestCA -addext 'basicConstraints=critical,CA:TRUE'
  openssl req -newkey rsa:2048 -nodes -keyout fixture.key -out fixture.csr -subj /CN=localhost
  printf '%s\n' 'subjectAltName=IP:127.0.0.1,DNS:localhost' 'basicConstraints=CA:FALSE' > cert.ext
  openssl x509 -req -in fixture.csr -CA testca.crt -CAkey testca.key -CAcreateserial -extfile cert.ext -days 1 -out valid.crt
  mkdir certdb
  : > index.txt
  echo 1000 > serial
  cat > ca.cnf <<'CONF'
[ca]
default_ca=fixture
[fixture]
database=index.txt
serial=serial
new_certs_dir=certdb
certificate=testca.crt
private_key=testca.key
default_md=sha256
policy=policy
[policy]
commonName=supplied
CONF
  openssl ca -batch -config ca.cnf -in fixture.csr -startdate 20200101000000Z -enddate 20200102000000Z -extfile cert.ext -out expired.crt -notext
)
# Separate identities and revocation; retain no token in logs.
(
  export KUBECONFIG="$IACSTACK_LAB/east.yaml"
  test "$(kubectl config current-context)" = kind-iacstack-backstage-v1-east
  test "$(kubectl get nodes -o name)" = node/iacstack-backstage-v1-east-control-plane
  kubectl -n day2-operations create secret generic ux-token-lifetime
  kubectl -n day2-operations create token portal-operator --duration=20m --bound-object-kind Secret --bound-object-name ux-token-lifetime > "$IACSTACK_LAB/bound.token"
  node --import tsx lab/resilience.ts &
  probe=$!
  trap 'kill "$probe" 2>/dev/null || true' EXIT
  for i in $(seq 1 90); do test -f "$IACSTACK_LAB/bound.ready" && break; sleep 1; done
  test -f "$IACSTACK_LAB/bound.ready"
  kubectl -n day2-operations delete secret ux-token-lifetime
  wait "$probe"
  trap - EXIT
)
bash lab/retry.sh "$IACSTACK_LAB" "$IACSTACK_LAB/iac-stack-controller-0.6.0"
export RETRY_LAB=1
# Continuous retry uses NoChanges; OnDemand browser check uses RunSucceeded.
node --import tsx lab/retry.ts
: "${CHROME:?set Chrome path for the OnDemand retry browser}"
RETRY_ONLY=1 CAPTURE="$IACSTACK_LAB/screens" npm run demo
RETRY_READBACK=1 CAPTURE="$IACSTACK_LAB/mobile" npm run demo
printf '%s\n' 'Automated extended lab completed; real host, independent human review, SCM and upgrade gates remain separate.'
