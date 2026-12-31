"""One INT-087 individual native intent in a fresh, exclusively owned Kind."""
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import traceback

import yaml

from execute050 import gate_key, stack_uid, verified_native

D = Path(os.environ["IACSTACK_LAB"])
ENGINE = os.environ["DRIVER"]
NS, SYSTEM, TARGET = "direct", "system-lab", "iacstack-quickstart"
NAME, ALIAS = "web-stack", "terraform-manual"
AUTHOR = "system:serviceaccount:direct:author"
DEMO = D / "src" / "website/static/examples/terraform-nginx"
NATIVE = "workflows.argoproj.io" if ENGINE == "argo" else "pipelineruns.tekton.dev"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def spec_hash(spec):
    wire = json.dumps(spec, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return digest(wire.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026").encode())


def run(*args, data=None, env=None, check=True):
    p = subprocess.run(args, capture_output=True, text=True, input=data, env=env, timeout=320)
    if check and p.returncode:
        # Never dump plans, resource bodies, subprocess arguments or credentials.
        flags = ["forbidden", "not found", "invalid", "denied", "timeout", "unauthorized",
                 "not ready", "not allowed", "connection refused", "no matches", "immutable",
                 "unable", "failed", "assertion", "conflict", "not supported", "not authorized"]
        print("ERROR", args[0], p.returncode, [f for f in flags if f in p.stderr.lower()],
              re.findall(r"(?:direct050\.mjs|dist/\w+\.js):\d+", p.stderr)[:5])
        raise RuntimeError()
    return p


def k(*args, **kwargs):
    return run("kubectl", *args, **kwargs).stdout


def get(kind, name=None, ns=NS):
    return json.loads(k("-n", ns, "get", kind, *([name] if name else []), "-o", "json"))


def create(doc, *extra):
    return json.loads(k("create", *extra, "-f", "-", "-o", "json", data=json.dumps(doc)))


def wait(probe, seconds=300):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        value = probe()
        if value:
            return value
        time.sleep(2)
    raise TimeoutError()


def node(stage):
    print("STAGE", stage)
    env = {key: os.environ[key] for key in ("PATH", "REVIEWED_SHA")}
    env["HOME"] = str(D / "empty")
    print(run("node", "--import", "tsx", "lab/direct050.mjs", str(D), stage, env=env).stdout.strip())


def pin_runner(doc, profile):
    image = "ghcr.io/iacstack/iacstack-runner-terraform"
    phases = []

    def visit(obj):
        if isinstance(obj, list):
            for child in obj:
                visit(child)
        if not isinstance(obj, dict):
            return
        if obj.get("image", "").startswith(image):
            assert obj["image"] == image + ":v0.8.5"
            obj["image"] = image + "@sha256:" + profile["runners"]["terraform"]
            entry = obj["args"][0]
            if entry.endswith(("/plan.sh", "/apply.sh")):
                assert obj["command"] == ["bash"] and len(obj["args"]) == 1
                action = "prepare" if entry.endswith("/plan.sh") else "verify"
                phases.append(action)
                if profile["version"] == "v0.8.7":
                    # The 0.8.7 runner ships a verified tool installer, not a baked binary.
                    obj["args"] = ["-ec", 'tool="$WORK_DIR/runtime"; python3 -I '
                                   f'/usr/share/iacstack/runtime.py {action} terraform "$tool"; '
                                   'export PATH="$tool/payload/bin:$PATH"; exec bash ' + entry]
        for child in obj.values():
            visit(child)

    visit(doc)
    assert phases == ["prepare", "verify"]


def install(profile):
    root = DEMO if ENGINE == "argo" else DEMO / "tekton"
    for item in yaml.safe_load_all((root / "resources.yaml").read_text()):
        if item["kind"].startswith("ClusterRole"):
            # Scope the example runner's stack read and technical claim to this destination.
            item["kind"] = item["kind"].removeprefix("Cluster")
            item["metadata"]["namespace"] = NS
            if "roleRef" in item:
                item["roleRef"]["kind"] = "Role"
        create(item)
    workflow = yaml.safe_load((root / "workflow.yaml").read_text())
    values = yaml.safe_load((root / "values.yaml").read_text())
    pin_runner(workflow, profile)
    admitted = create(workflow, "--dry-run=server")
    template = spec_hash(admitted["spec"])
    assert spec_hash(create(workflow)["spec"]) == template
    snap = dict(namespace=ENGINE, serviceAccountName="iacstack-runner", controllerClaim=True, reviewDigest=True)
    if ENGINE == "argo":
        snap.update(templateRef=ALIAS, intent="intent", state="execution-progress",
                    authorization="authorization-request", result="execution-result",
                    resolvedSource="execution-binding", approvalRequest="approval-request")
    else:
        values["workflows"][0]["pipelineRef"]["sha256"] = template
        snap.update(engine=ENGINE, apiVersion="tekton.dev/v1", kind="PipelineRun",
                    pipelineRef=ALIAS, sha256=template)
    # Controller capabilities hash the adapter snapshot and empty CheckProfile.
    integration = spec_hash([snap, dict(image="", serviceAccountName="", serviceAccountUID="")])
    print("ADAPTER", template, integration, profile["runners"]["terraform"])
    run("helm", "install", "portal", str(D / "iacstack-controller"), "--namespace", SYSTEM,
        "--create-namespace", "--wait", "--timeout", "4m", "--set-string",
        "image.digest=sha256:" + profile["controllerSHA256"], "-f", "-", data=json.dumps(values))
    k("-n", SYSTEM, "rollout", "status", "deployment/portal", "--timeout=120s")
    pod = get("deployment", "portal", SYSTEM)["spec"]["template"]["spec"]
    assert pod["containers"][0]["image"] == "ghcr.io/iacstack/iacstack-controller@sha256:" + profile["controllerSHA256"]
    return integration


def grant(ns, actor, rules):
    api = "rbac.authorization.k8s.io"
    meta = dict(name=actor, namespace=ns)
    create(dict(apiVersion=api + "/v1", kind="Role", metadata=meta, rules=rules))
    create(dict(apiVersion=api + "/v1", kind="RoleBinding", metadata=meta,
                roleRef=dict(apiGroup=api, kind="Role", name=actor),
                subjects=[dict(kind="ServiceAccount", name=actor, namespace=NS)]))
    return get("role", actor, ns)["rules"]


def admission(source):
    api = "admissionregistration.k8s.io/v1"
    name = "native-only"
    rules = dict(operations=["CREATE"], apiGroups=["iacstack.io"], apiVersions=["*"],
                 resources=["iacstacks"])
    match = dict(namespaceSelector=dict(matchLabels={"kubernetes.io/metadata.name": NS}),
                 resourceRules=[rules])
    checks = [
        f"request.userInfo.username == '{AUTHOR}'",
        "request.requestKind.version == 'v1alpha1'",
        f"object.metadata.name == '{NAME}'",
        f"object.spec.workflowRef.name == '{ALIAS}'",
        "object.spec.sourceRef.repository == 'https://github.com/iacstack/iac-stack-controller'",
        "object.spec.sourceRef.path == 'examples/terraform-nginx'",
        f"object.spec.sourceRef.version == '{source}'",
        "object.spec.lifecycle.deletionPolicy == 'Retain'",
        "object.spec.reconciliation.mode == 'Continuous'",
        "!object.spec.suspend", "size(object.spec.inputs) == 0",
        *[f"!has(object.spec.{key})" for key in ("pipelineRef", "inputRefs", "executionData",
                                                 "outputs", "allowedOverrides", "dependsOn")],
    ]
    spec = dict(failurePolicy="Fail", matchConstraints=match,
                validations=[dict(expression=" && ".join(checks), message="denied-native-intent")])
    create(dict(apiVersion=api, kind="ValidatingAdmissionPolicy", metadata=dict(name=name), spec=spec))
    binding = dict(policyName=name, validationActions=["Deny"])
    create(dict(apiVersion=api, kind="ValidatingAdmissionPolicyBinding", metadata=dict(name=name), spec=binding))
    return [spec, binding]


def setup(profile, integration, cluster):
    for actor in ["author", "reviewer"]:
        k("-n", NS, "create", "serviceaccount", actor)
    policy = [get("namespace", NS)["metadata"]["uid"],
              grant(NS, "author", [dict(apiGroups=["iacstack.io"], resources=["iacstacks"], verbs=["create", "get"])]),
              grant(SYSTEM, "author", [dict(apiGroups=["apps"], resources=["deployments"],
                                            resourceNames=["portal"], verbs=["get"])])]
    revision = run("git", "-C", str(D / "src"), "rev-parse", "HEAD").stdout.strip()
    policy.extend(admission(revision))
    for actor, verb, resource in [("author", "create", "iacstackapprovals"), ("author", "patch", "iacstacks"),
                                  ("author", "list", "iacstacks"), ("reviewer", "create", "iacstacks")]:
        assert k("-n", NS, "auth", "can-i", verb, resource, "--as=system:serviceaccount:direct:" + actor,
                 check=False).strip() == "no"
    scope = dict(version=profile["version"], engine=ENGINE, api=cluster["server"],
                 integration=integration, policy=spec_hash(policy),
                 expires=(datetime.now(timezone.utc) + timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ"))
    (D / "scope.json").write_text(json.dumps(scope))
    node("preview")
    doc = json.loads((D / "intent.json").read_text())

    def denied(body, *actor):
        result = run("kubectl", "create", "--dry-run=server", "-f", "-", *actor,
                     data=json.dumps(body), check=False)
        return result.returncode != 0 and "denied-native-intent" in result.stderr

    other = dict(doc, metadata=dict(doc["metadata"], name="another"))
    wait(lambda: denied(other, "--as=" + AUTHOR), 35)
    assert denied(doc) and not get("iacstacks")["items"]
    create(doc, "--dry-run=server", "--as=" + AUTHOR)
    print("ISOLATION", scope["policy"], "empty, admission positive and negative, RBAC")
    (D / "author.token").write_text(k("-n", NS, "create", "token", "author", "--duration=20m").strip())
    node("submit")


def stack():
    obj, = get("iacstacks")["items"]
    assert obj["metadata"]["uid"] == (D / "uid").read_text() and obj["metadata"]["generation"] == 1
    return obj.get("status", {})


def execution():
    return stack().get("execution", {})


def pending():
    x = execution()
    assert x.get("closure") not in ("Unknown", "Confirmed")
    if x.get("approvalState") == "Pending" and x.get("approval", {}).get("preview"):
        return x


def recover(integration):
    x = wait(pending)
    key = gate_key(x)
    caps = stack()["capabilities"]
    assert caps["integrationHash"] == integration and caps["claimProtocol"] == "ControllerClaimV1"
    assert caps["managedApproval"] and caps["reviewDigest"] and key[1] == 1
    assert not stack().get("claim") and not get("deployments", ns=TARGET)["items"]

    def leader():
        return get("lease", "iacstack-controller.iacstack.io", SYSTEM)["spec"].get("holderIdentity", "").split("_")[0]

    before = leader()
    assert before.startswith("portal-")
    k("-n", SYSTEM, "delete", "pod", before, "--wait=false")
    wait(lambda: leader() not in ("", before), 100)
    k("-n", SYSTEM, "rollout", "status", "deployment/portal", "--timeout=120s")
    assert gate_key(wait(pending, 30)) == key and not stack().get("claim")
    print("RECOVERED", key[0], key[1], key[4], "same gate, no claim")
    return x, key


def approve(cluster, x, key):
    actor = "reviewer"
    grant(NS, actor, [dict(apiGroups=["iacstack.io"], resources=["iacstacks"], verbs=["get"], resourceNames=[NAME]),
                      dict(apiGroups=["iacstack.io"], resources=["iacstackapprovals"], verbs=["get", "create"])])
    if ENGINE == "argo":
        grant(ENGINE, actor, [dict(apiGroups=["argoproj.io"], resources=["workflows"], verbs=["get"],
                                   resourceNames=[x["workflow"]])])
    else:
        grant(ENGINE, actor, [dict(apiGroups=["tekton.dev"], resources=["pipelineruns", "taskruns", "customruns"],
                                   verbs=["get"]),
                              dict(apiGroups=[""], resources=["secrets"], resourceNames=["review-" + x["workflow"]],
                                   verbs=["get"])])
    path = D / "reviewer.yaml"
    token = k("-n", NS, "create", "token", actor, "--duration=10m").strip()
    path.write_text(json.dumps({"kind": "Config", "apiVersion": "v1", "current-context": actor,
                               "clusters": [dict(name="lab", cluster=cluster)],
                               "contexts": [dict(name=actor, context=dict(cluster="lab", user=actor))],
                               "users": [dict(name=actor, user=dict(token=token))]}))
    env = dict(PATH=os.environ["PATH"], KUBECONFIG=str(path), HOME=str(D / "empty"))
    try:
        who = json.loads(k("auth", "whoami", "-o", "json", env=env))["status"]["userInfo"]["username"]
        assert who == "system:serviceaccount:direct:reviewer"
        assert k("auth", "can-i", "create", "iacstacks", "-n", NS, env=env, check=False).strip() == "no"
        plan = k("iacstack", "plan", NAME, "-n", NS, env=env)
        assert plan and digest(plan.encode()) == key[4] and gate_key(pending()) == key
        k("iacstack", "approve", NAME, "--plan-id", key[3], "-n", NS, env=env)
    finally:
        path.unlink()
    obj, = get("iacstackapprovals")["items"]
    record = obj["spec"]
    assert record["stackUID"] == (D / "uid").read_text() and record["stack"] == NAME
    assert record["decision"] == "Approve"
    assert (record["workflowUID"], record["nodeID"], record["planID"], record["reviewDigest"]) == (key[0], *key[2:])
    print("APPROVED", obj["metadata"]["uid"], key[4], "independent service account")


def verify(key):
    wait(lambda: execution().get("closure") in ("Unknown", "Confirmed"))
    final = execution()
    uid = (D / "uid").read_text()
    assert (final["workflowUID"], final["sequence"]) == key[:2] and final["result"] == "Ready"
    assert stack()["claim"]["workflowUID"] == key[0]
    native, = [n for n in get(NATIVE, ns=ENGINE)["items"] if stack_uid(n["metadata"], ENGINE) == uid]
    verified_native(ENGINE, native, final, uid)
    k("-n", TARGET, "rollout", "status", "deployment/iacstack-demo", "--timeout=180s")
    assert get("deployment", "iacstack-demo", TARGET)["status"]["readyReplicas"] == 2
    assert get("service", "iacstack-demo", TARGET)["spec"]["ports"][0]["port"] == 80
    page = get("configmap", "iacstack-page", TARGET)["data"]["index.html"].encode()
    assert page == (D / "src/examples/terraform-nginx/index.html").read_bytes()
    print("VERIFIED", key[0], final["reason"], final["closure"], "one apply, claim, nginx 2/2", digest(page))
    node("observe")


def main():
    if not __debug__ or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError()
    assert D == Path(os.environ["RUNNER_TEMP"]) / "i6" and os.environ["KUBECONFIG"] == str(D / "kubeconfig")
    assert ENGINE in ("argo", "tekton") and k("config", "current-context").strip() == "kind-" + sys.argv[1]
    profile = json.loads((D / "profile").read_text())
    assert profile["version"] == os.environ["NATIVE_PROFILE"] and profile["version"] in ("v0.8.5", "v0.8.7")
    cluster = {key: k("config", "view", "--minify", "--raw", "-o", "jsonpath={.clusters[0].cluster." + key + "}")
               for key in ("server", "certificate-authority-data")}
    assert re.fullmatch(r"https://127\.0\.0\.1:\d+", cluster["server"])
    (D / "ca.crt").write_bytes(base64.b64decode(cluster["certificate-authority-data"], validate=True))
    for case in json.loads(Path("conformance/v1/manifest.json").read_text())["cases"]:
        for field in ("input", "expected"):
            assert digest((Path("conformance/v1") / case[field]).read_bytes()) == case[field + "SHA256"]
    integration = install(profile)
    setup(profile, integration, cluster)
    x, key = recover(integration)
    approve(cluster, x, key)
    verify(key)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("STOP", type(exc).__name__,
              [(Path(f.filename).name, f.lineno) for f in traceback.extract_tb(exc.__traceback__)])
        if __debug__ and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted":
            try:
                x = get("iacstack", NAME).get("status", {}).get("execution", {})
                print("EXECUTION", *(x.get(f) for f in ("phase", "reason", "approvalState", "result", "closure")))
                for pod in get("pods", ns=ENGINE)["items"]:
                    print("POD", pod["status"]["phase"],
                          [(c["name"], sub.get("reason"), sub.get("exitCode"))
                           for c in pod["status"].get("containerStatuses", []) for sub in c["state"].values()])
            except Exception:
                pass
        sys.exit(1)
