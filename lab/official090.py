"""Disposable direct 0.9.0 laboratory. No manual gate, Argo decision or external provider."""
import base64
import datetime as dt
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

ROOT = Path(sys.argv[1]).resolve()
OUT = ROOT / "receipt"
NS, ARGO, TARGET = "platform-system", "argo-workflows", "iacstack-quickstart"
SOURCE = "a9a4388f424331988d95db924b5165f1f4cdeb76"
RUNNER = "ghcr.io/iacstack/iacstack-runner-opentofu@sha256:a5b516231211665eb87b5e6046c4e82ddc584a0f76e206f13ea504130f988574"
QUICK = ROOT / "src/website/static/examples/quickstart"
AUTHOR = "system:serviceaccount:" + NS + ":requester"
NAME, AUDIENCE = "portal-order", "portal-public"
MESSAGE = "portal-" + os.urandom(12).hex()


def run(*args, data=None, env=None, timeout=70):
    p = subprocess.run(args, input=data, capture_output=True, text=True, timeout=timeout, env=env)
    if p.returncode:
        # Print only a small classification. Never send API bodies to runner logs.
        markers = ("forbidden", "not found", "error", "denied", "invalid", "no matches",
                   "unauthorized", "refused", "timeout", "alreadyexists")
        print("failed", args[0], p.returncode, [m for m in markers if m in p.stderr.lower()])
        raise RuntimeError()
    return p.stdout.strip()


def k(*args, **kwargs):
    return run("kubectl", *args, **kwargs)


def get(kind, name=None, ns=NS):
    return json.loads(k("-n", ns, "get", kind, *([name] if name else []), "-o", "json"))


def create(doc):
    return json.loads(k("create", "-f", "-", "-o", "json", data=json.dumps(doc)))


def save(file, record):
    with file.open("x") as stream:
        json.dump(record, stream, indent=2)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def catalog():
    spec = dict(sourceRef=dict(repository="https://github.com/iacstack/iac-stack-controller.git",
                               version=SOURCE, path="website/static/examples/quickstart/module"),
                workflowRef=dict(name="direct"), lifecycle=dict(deletionPolicy="Retain"))
    params = dict(message=dict(type="string", required=True))
    item = dict(id="app", spec=spec, bindings=[dict(parameter="message", input="message")])
    data = json.dumps(dict(apiVersion="catalog.iacstack.io/v1", name="single", version="1.0.0",
                           parameters=params, stacks=[item]), sort_keys=True).encode()
    path = ROOT / "mounted"
    file = "catalog/single/1.0.0/template.yaml"
    (path / file).parent.mkdir(parents=True)
    (path / file).write_bytes(data)
    run("git", "init", "-q", str(path))
    run("git", "-C", str(path), "add", "catalog")
    run("git", "-C", str(path), "-c", "user.name=lab", "-c", "user.email=lab@example.invalid",
        "commit", "-qm", "One pinned public module")
    commit = run("git", "-C", str(path), "rev-parse", "HEAD")
    ref = dict(name="single", version="1.0.0", digest="sha256:" + sha(data))
    entry = dict(ref, path=file, namespace=NS, visibility=[AUDIENCE], consumeGrant="team",
                 workflows=["direct"])
    values = yaml.safe_load((QUICK / "controller-config.yaml").read_text())
    values["controller"].update(leaderElection=False, watchAllNamespaces=False)
    revision = "portal-" + commit[:12]
    values.update(configRevision=revision, replicaCount=1, outputContracts=dict(enabled=True),
                  composition=dict(enabled=True, sources=[dict(id="lab", mode="Mounted",
                                   root=str(path), commit=commit, entries=[entry])],
                                   grants=dict(team=dict(create=dict(users=[AUTHOR])))))
    rendered = run("helm", "template", "portal", str(ROOT / "iacstack-controller"),
                   "-n", NS, "--kube-version", "1.35.0", "-f", "-", data=json.dumps(values))
    docs = [r for r in yaml.safe_load_all(rendered) if r]
    [deployment] = [r for r in docs if r["kind"] == "Deployment"]
    sa = deployment["spec"]["template"]["spec"]["serviceAccountName"]
    [config] = [r["data"]["controller-config.yaml"] for r in docs if "controller-config.yaml" in r.get("data", {})]
    (ROOT / "manager.yaml").write_text(config)
    public = dict(schema="iacstack.io/catalog/v1", configRevision=revision,
                  entries=[dict(ref, parameters=params, childIDs=["app"], dependencies={})])
    return docs, sa, public, dict(ref, commit=commit)


def workflow():
    docs = list(yaml.safe_load_all((QUICK / "workflow.yaml").read_text()))
    [template] = [r for r in docs if r["kind"] == "WorkflowTemplate"]
    [step] = template["spec"]["templates"]
    container = step["container"]
    assert container["image"] == "iacstack-runner-opentofu:local" and step["name"] == "direct"
    container["image"] = RUNNER
    # The release runner installs its own verified tool. Resolve the exact release
    # commit even on the first execution, when there is no prior pinnedReference.
    script = (QUICK / "scripts/validate-plan-apply.sh").read_text()
    assert script.count('ref="refs/heads/$version"') == 1
    script = script.replace('ref="refs/heads/$version"\n  git check-ref-format "$ref"', 'ref="$version"')
    script = script.replace("git init -q", '[[ "$ref" == ' + SOURCE + ' ]]\ngit init -q')
    script = script.replace("iacstack resolve", '[[ "$revision" == ' + SOURCE + ' ]]\niacstack resolve')
    script = """set -eu
python3 -I /usr/share/iacstack/runtime.py prepare tofu /tmp/runtime
python3 -I /usr/share/iacstack/runtime.py verify tofu /tmp/runtime
export PATH="/tmp/runtime/payload/bin:$PATH"
""" + script
    assert "refs/heads/" not in script and script.count(SOURCE) == 2
    docs.insert(0, dict(apiVersion="v1", kind="ConfigMap", immutable=True,
                        metadata=dict(namespace=ARGO, name="iacstack-lab-direct-script"),
                        data={"validate-plan-apply.sh": script}))
    return docs


def setup():
    docs, sa, public, pin = catalog()
    for doc in workflow():
        create(doc)
    assert not [c for c in get("cm", ns=TARGET)["items"] if c["metadata"]["name"] != "kube-root-ca.crt"]
    for doc in docs:
        if doc["kind"] not in ("Deployment", "Service"):
            create(doc)
    create(dict(apiVersion="v1", kind="ConfigMap", metadata=dict(namespace=NS, name=AUDIENCE),
                data={"catalog.json": json.dumps(public)}))
    k("-n", NS, "create", "serviceaccount", "requester")
    for name, resource, verbs, names in [
            ("parents", "iacstackcompositions.iacstack.io", "create,get", []),
            ("children", "iacstacks.iacstack.io", "get", []),
            ("discovery", "configmaps", "get", [AUDIENCE, "iacstack-capabilities"])]:
        k("-n", NS, "create", "role", name, "--resource=" + resource, "--verb=" + verbs,
          *["--resource-name=" + n for n in names])
        k("-n", NS, "create", "rolebinding", name, "--role=" + name, "--serviceaccount=" + NS + ":requester")
    cluster = json.loads(k("config", "view", "--raw", "--minify", "-o", "json"))["clusters"][0]["cluster"]
    assert re.fullmatch(r"https://127\.0\.0\.1:\d+", cluster["server"])
    (ROOT / "ca.crt").write_bytes(base64.b64decode(cluster["certificate-authority-data"]))
    (ROOT / "requester.token").write_text(k("-n", NS, "create", "token", "requester", "--duration=25m"))
    # Only the controller service account is available to the published manager.
    conf = {"apiVersion":"v1", "kind":"Config", "current-context":"lab",
            "clusters":[dict(name="lab", cluster=cluster)],
            "contexts":[dict(name="lab", context=dict(cluster="lab", user=sa, namespace=NS))],
            "users":[dict(name=sa, user=dict(token=k("-n", NS, "create", "token", sa, "--duration=25m")))]}
    save(ROOT / "controller.conf", conf)
    return cluster["server"], pin, public["configRevision"]


def prepare(manager, api, pin, revision):
    for _ in range(100):
        assert manager.poll() is None
        cm = get("cm", "iacstack-capabilities")
        caps = json.loads(cm.get("data", {}).get("capabilities.json", "{}"))
        if caps.get("composition") == "v1alpha1" and caps.get("configRevision") == revision:
            break
        time.sleep(1)
    else:
        raise TimeoutError()
    assert caps["controllerVersion"] == "v0.9.0"
    now = dt.datetime.now(dt.timezone.utc)
    profile = dict(profile="lab-090-direct", hostVerified=True, revision=SOURCE,
                   expires=(now+dt.timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                   managerPID=manager.pid, managerSHA256=sha(Path(f"/proc/{manager.pid}/exe").read_bytes()),
                   capabilitiesUID=cm["metadata"]["uid"], audience=AUDIENCE, configRevision=revision,
                   pins=[pin], direct=dict(kind="IaCStackComposition", exclusive=True, admissionVerified=True))
    assert profile["managerSHA256"] == "9561e34b36d2f0b17d33acc7071eac66f9cff34f63e89536fdfd7454bda3e4d9"
    assert not get("iacstackcompositions")["items"] and not get("iacstacks")["items"]
    save(ROOT / "scope.json", dict(cluster="isolated", namespace=NS, team="lab", environment="lab", entities=[],
         api=api, caFile=str(ROOT/"ca.crt"), platformLab=profile,
         deployment=dict(name="portal", namespace=NS, version="v0.9.0"),
         grants=[dict(user="user:default/author", identity=AUTHOR, tokenFile=str(ROOT/"requester.token"),
                      actions=["consume","observeIntent","submitIntent","requests.readOwn"])]))
    save(ROOT / "parameters.json", dict(message=MESSAGE))
    # The CLI resolves capabilities separately from the request namespace.
    os.environ["IACSTACK_INSTALLATION_NAMESPACE"] = NS
    common = ["--catalog", AUDIENCE, "-o", "json", "-n", NS]
    generated = k("iacstack","composition","generate", NAME, "--template","single","--version","1.0.0",
                  "--parameters-file", str(ROOT/"parameters.json"), *common)
    (ROOT / "intent.json").write_text(generated)
    cli = json.loads(k("iacstack","composition","preview","-f",str(ROOT/"intent.json"),*common))
    assert cli["templateRef"]["digest"] == pin["digest"] and cli["items"] == ["app"]
    save(ROOT / "order.json", dict(name=NAME,message=MESSAGE,specDigest=cli["specDigest"]))
    save(OUT / "preflight.json", dict(source=SOURCE, plugin=os.environ["REVIEWED_SHA"],
         manager=profile["managerSHA256"], template=pin, revision=revision, runner=RUNNER,
         specDigest=cli["specDigest"], clusterUID=get("namespace","kube-system")["metadata"]["uid"]))


def verify():
    receipt = json.loads((OUT / "result.json").read_text())
    [parent] = get("iacstackcompositions")["items"]
    [child] = get("iacstacks")["items"]
    [wf] = get("workflows.argoproj.io", ns=ARGO)["items"]
    m, s = parent["metadata"], parent["status"]
    c, x = child["metadata"], child["status"]["execution"]
    assert m["name"] == NAME and receipt["uid"] == m["uid"] and m["generation"] == s["observedGeneration"] == 1
    assert s["phase"] == "Ready" and s["counts"]["Ready"] == 1
    assert s["template"]["commit"] == receipt["commit"]
    assert c["annotations"]["iacstack.io/composition-uid"] == m["uid"]
    assert c["uid"] == s["children"][0]["uid"] and c["name"] == receipt["child"]
    assert child["spec"]["sourceRef"]["version"] == x["resolvedSource"]["reference"] == SOURCE
    assert child["spec"]["workflowRef"]["name"] == "direct" and child["spec"]["inputs"]["message"] == MESSAGE
    assert x["sequence"] == 1 and x["closure"] == "Confirmed" and x["reason"] == "Verified"
    assert x["workflowUID"] == wf["metadata"]["uid"] and wf["status"]["phase"] == "Succeeded"
    assert not x.get("approval") and not x.get("approvalState")
    for kind in ("iacstackapprovals", "iacstackclaims"):
        assert not get(kind)["items"]
    [effect] = [o for o in get("cm", ns=TARGET)["items"] if o["metadata"]["name"] != "kube-root-ca.crt"]
    assert effect["metadata"]["name"] == c["name"] and effect["data"] == {"message":MESSAGE}
    pods = get("pods", ns=ARGO)["items"]
    [pod] = [p for p in pods if p["metadata"]["labels"].get("workflows.argoproj.io/workflow") == x["workflow"]]
    [main] = [r for r in pod["status"]["containerStatuses"] if r["name"] == "main"]
    assert main["state"]["terminated"]["exitCode"] == 0
    assert any(v["image"] == RUNNER for v in pod["spec"]["containers"] if v["name"] == "main")
    save(OUT / "effect.json", dict(request=receipt["id"],parentUID=m["uid"],childUID=c["uid"],
         workflowUID=x["workflowUID"],sequence=1,phase=x["phase"],reason=x["reason"],closure=x["closure"],
         effectUID=effect["metadata"]["uid"],effect=TARGET+"/"+c["name"],created=effect["metadata"]["creationTimestamp"],
         messageDigest=sha(MESSAGE.encode()),runnerID=main["imageID"],decision=None,claims=0))
    print("PASS one direct portal receipt, one verified child and one matching ConfigMap")


def main():
    assert __debug__ and ROOT == Path(os.environ["RUNNER_TEMP"])/"i6"
    assert Path(os.environ["KUBECONFIG"]) == ROOT/"kubeconfig"
    assert os.environ["SUITE"] == "portal-090" and os.environ["RUNNER_ENVIRONMENT"] == "github-hosted"
    expected = "kind-portal-090-" + os.environ["GITHUB_RUN_ID"] + "-" + os.environ["GITHUB_RUN_ATTEMPT"]
    assert k("config", "current-context") == expected
    print("Installing pinned direct template and scoped accounts")
    api, pin, revision = setup()
    env = dict(PATH=os.environ["PATH"], HOME=str(ROOT/"home"), CHROME=run("which", "google-chrome"))
    (ROOT/"home").mkdir()
    with (ROOT/"manager.log").open("w") as log:
        manager = subprocess.Popen([str(ROOT/"manager"),"--config",str(ROOT/"manager.yaml")],
                                   env=dict(env,KUBECONFIG=str(ROOT/"controller.conf")), stdout=log, stderr=log)
        try:
            prepare(manager, api, pin, revision)
            print("Ready for one portal submission")
            run("node", "--import","tsx","lab/official090.mjs",str(ROOT),env=env,timeout=750)
            verify()
        finally:
            if manager.poll() is None:
                manager.terminate()
                manager.wait(timeout=20)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        frames = traceback.extract_tb(error.__traceback__)
        print("STOP", type(error).__name__, [f.lineno for f in frames if f.filename == __file__])
        if (ROOT/"manager.log").exists():
            text = (ROOT/"manager.log").read_text().lower()
            print("Controller diagnostics", [s for s in ("forbidden","unknown","denied","invalid","failed","refused") if s in text])
        # Only the already validated disposable context can be inspected.
        if (OUT / "preflight.json").exists():
            try:
                for kind, namespace in [("iacstackcompositions", NS), ("iacstacks", NS),
                                        ("workflows.argoproj.io", ARGO), ("pods", ARGO)]:
                    for obj in get(kind, ns=namespace)["items"]:
                        st = obj.get("status", {})
                        x = st.get("execution", {})
                        values = [st.get("phase"), st.get("reason"), x.get("phase"), x.get("reason")]
                        print(kind, [v for v in values if v and re.fullmatch("[A-Za-z]{1,40}",v)])
            except Exception:
                pass
        raise SystemExit(1) from None
