#!/usr/bin/env bash
# Run from the plugin root. Requires a trusted checkout and the lab/composition.mjs captures.
set -euo pipefail
: "${CONTROLLER:?Set the path to the Controller 0.8.5 checkout}"
: "${CAPTURE:?Set the directory containing the three rendered manifests}"
export PORTAL_MANIFESTS
PORTAL_MANIFESTS=$(cd "$CAPTURE" && pwd -P)
controller=$(cd "$CONTROLLER" && pwd -P)
for name in web-vpc web-ec2 web-nginx; do
  test -s "$PORTAL_MANIFESTS/$name.yaml"
done
overlay="$PORTAL_MANIFESTS/controller-overlay.json"
python3 - "$controller" "$overlay" <<'PY'
import json
from pathlib import Path
import sys
test = Path("lab/portal_golden_path_085_test.go").resolve(strict=True)
target = Path(sys.argv[1]) / "internal/controller" / test.name
if target.exists():
    raise SystemExit("Controller already has a test at the overlay path")
Path(sys.argv[2]).write_text(json.dumps({"Replace": {str(target): str(test)}}))
PY
cd "$controller"
GOPROXY=off go test -mod=readonly -overlay="$overlay" -p 3 ./internal/controller ./internal/execution \
  -run 'Test(PortalGoldenPath085|.*(InputRef|Output|ExecutionData|Destroy|Approval|Dependenc|PublicInput))' -count=1 -v
