"""One disposable I6 parent, an independent decision identity and native readback."""
import hashlib
import json
import os
from pathlib import Path
import sys
import subprocess
import tempfile
from unittest.mock import patch


def local_git(raw):
    """Round-trip the exact preview through ephemeral file-only Git repositories."""
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)
        env = dict(PATH=os.environ["PATH"], HOME=tmp, GIT_CONFIG_NOSYSTEM="1",
                   GIT_ALLOW_PROTOCOL="file", GIT_TERMINAL_PROMPT="0")

        def git(folder, *args):
            return subprocess.check_output(["git", *args], cwd=folder, env=env,
                                           stderr=subprocess.DEVNULL, timeout=20)

        author, mirror, reader = (path / item for item in ("author", "mirror", "reader"))
        git(path, "init", "-q", "-b", "review", str(author))
        file = "infra/isolated/production/service.yaml"
        (author / file).parent.mkdir(parents=True)
        (author / file).write_text(raw)
        git(author, "add", "--", file)
        git(author, "-c", "user.name=lab", "-c", "user.email=author@example.invalid",
            "commit", "-qm", "One disposable parent")
        rev = git(author, "rev-parse", "HEAD").decode().strip()
        git(path, "clone", "-q", "--bare", "--no-local", str(author), str(mirror))
        git(path, "clone", "-q", "--no-checkout", "--no-local", str(mirror), str(reader))
        assert git(reader, "rev-parse", "HEAD").decode().strip() == rev
        assert git(reader, "ls-tree", "-r", "--name-only", rev).decode().splitlines() == [file]
        body = git(reader, "show", rev + ":" + file)
        assert body == raw.encode()
        print("LOCAL_GIT", rev, hashlib.sha256(body).hexdigest(), flush=True)
        return body.decode()


def stack_uid(meta, driver):
    return (meta.get("labels", {}).get("iacstack.io/stack-uid") if driver == "argo"
            else meta.get("annotations", {}).get("iacstack.io/uid"))


def verified_native(driver, obj, run, child_uid):
    meta, state = obj["metadata"], obj["status"]
    assert meta["uid"] == run["workflowUID"] and meta["name"] == run["workflow"]
    assert stack_uid(meta, driver) == child_uid
    assert run["reason"] == "Verified" and run["closure"] == "Confirmed" and run["finishedAt"]
    if driver == "argo":
        assert obj["kind"] == "Workflow" and state["phase"] == "Succeeded"
        steps = [n for n in state["nodes"].values()
                 if n["type"] == "Pod" and n.get("templateName") == "apply"]
        assert len(steps) == 1 and steps[0]["phase"] == "Succeeded"
    else:
        assert driver == "tekton" and obj["kind"] == "PipelineRun"
        assert [c["status"] for c in state["conditions"] if c["type"] == "Succeeded"] == ["True"]
        steps = [t for t in state["childReferences"] if t["pipelineTaskName"] == "apply"]
        assert len(steps) == 1 and steps[0]["kind"] == "TaskRun"


def gate_key(x):
    gate = x["approval"]
    assert gate["pending"] and gate["workflowUID"] == x["workflowUID"] == gate["preview"]["workflowUID"]
    return (x["workflowUID"], x["sequence"], gate["nodeID"], gate["planID"], gate["preview"]["sha256"])


def main():
    d = Path(os.environ["D"])
    lab = os.environ["LAB"]
    if (not __debug__ or os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted"
            or not lab.startswith("iacstack-rfc005-007-p") or d != Path(os.environ["RUNNER_TEMP"]) / lab
            or Path.cwd() != d / "tree" or os.environ["KUBECONFIG"] != str(d / "kubeconfig")
            or (d / "created").read_text().strip() != lab):
        raise SystemExit("Expected the owned hosted Kind lab")
    sys.path.insert(0, str(Path("tests/e2e/platform").resolve()))
    import live
    # Reuse upstream diagnostics limited to status names, categories and line numbers.
    if not live.test_case(exercise, live, d):
        raise SystemExit(1)


def exercise(live, d):
    lab = os.environ["LAB"]
    from live import b, l, composition as c, cli, get, k, wait, NS, EXEC, apply
    assert k("config", "current-context").stdout.strip() == "kind-" + lab
    assert b.DRIVER in ("argo", "tekton") and l.ENGINE in ("terraform", "tofu")
    l.ENGINE = "review-" + l.ENGINE
    commit = (d / "commit").read_text().strip()
    raw = (d / "intent.json").read_text()
    if os.environ["SCENARIO"] == "local-git":
        raw = local_git(raw)
    doc = json.loads(raw)
    assert doc == json.loads((d / "request.json").read_text())
    assert doc["metadata"] == dict(namespace=NS, name="service")
    name = doc["metadata"]["name"]
    assert not get(c.PARENT)["items"] and not get("iacstack")["items"]
    # Narrow the upstream lab's author role before creating the one parent.
    apply(l.obj("Role", "authors", NS, l.RBAC, rules=[
        dict(apiGroups=["iacstack.io"], resources=["iacstackcompositions"], verbs=["get", "create"])]))
    assert k("--as", c.WRITER, "auth", "can-i", "create", "iacstackapprovals", "-n", NS,
             fail=False).stdout.strip() == "no"
    assert c.as_user(c.WRITER, "create", "--dry-run=server", "--validate=strict", "-f", "-", "-o", "name", data=raw)
    admitted = json.loads(c.as_user(c.WRITER, "create", "--validate=strict", "-f", "-", "-o", "json", data=raw))
    m = admitted["metadata"]
    assert m["generation"] == 1 and admitted["spec"] == doc["spec"]
    uid = m["uid"]
    (d / "receipt.json").write_text(json.dumps(dict(uid=uid, generation=1)))
    print("SUBMITTED", uid, flush=True)

    seen = set()
    def child_created():
        state = c.state(name)
        if state.get("phase") == "Blocked" and state.get("reason") not in seen:
            reason = state.get("reason")
            if reason in ("AdmissionUnavailable", "PinUnavailable", "CatalogMismatch", "UnsupportedProfile",
                          "InvalidChild", "InvalidTemplate", "InvalidParameters", "OwnershipConflict"):
                print("BLOCKED", reason, flush=True)
            seen.add(reason)  # Allow normal Controller reconciliation within the original timeout.
        return c.members(uid)

    children = wait(child_created)
    assert len(children) == 1
    child, child_uid = next(iter(children.items()))
    x = l.pending(child)
    key = gate_key(x)
    assert not l.data(child) and not l.status(child).get("claim")
    print("PENDING", child_uid, key[0], key[1], flush=True)
    # Recover a live pending decision after loss of the elected controller.
    live.replace_leader()
    assert gate_key(l.pending(child)) == key and c.members(uid) == children
    assert not l.data(child) and not l.status(child).get("claim")
    print("RECOVERED same parent, child, attempt, gate and plan", flush=True)

    reviewer = "portal-reviewer"
    apply(l.obj("ServiceAccount", reviewer, NS, "v1"))
    l.grant(NS, reviewer, reviewer, [
        dict(apiGroups=["iacstack.io"], resources=["iacstacks"], resourceNames=[child], verbs=["get"]),
        dict(apiGroups=["iacstack.io"], resources=["iacstackapprovals"], verbs=["create"])], source=NS)
    wf = x["workflow"]
    rules = [dict(apiGroups=["argoproj.io"], resources=["workflows"], resourceNames=[wf], verbs=["get"])]
    if not live.ARGO:
        rules = [dict(apiGroups=["tekton.dev"], resources=["pipelineruns","taskruns","customruns"], verbs=["get"]),
                 dict(apiGroups=[""], resources=["secrets"], resourceNames=["review-" + wf], verbs=["get"])]
    l.grant(EXEC, reviewer, reviewer, rules, source=NS)
    # Only the cluster CA and loopback endpoint are carried into the reviewer's context.
    def endpoint(field):
        return k("config", "view", "--minify", "--raw", "-o", "jsonpath={.clusters[0].cluster." + field + "}").stdout
    cluster = {key: endpoint(key) for key in ["server", "certificate-authority-data"]}
    assert cluster["server"].startswith("https://127.0.0.1:") and cluster["certificate-authority-data"]
    config = d / "reviewer.yaml"
    try:
        with open(config, "x", opener=lambda path, flags: os.open(path, flags, 0o600)) as f:
            token = k("-n", NS, "create", "token", reviewer, "--duration=10m").stdout.strip()
            json.dump({"kind":"Config", "apiVersion":"v1", "current-context":reviewer,
                       "clusters":[dict(name=lab, cluster=cluster)],
                       "contexts":[dict(name=reviewer, context=dict(cluster=lab, user=reviewer))],
                       "users":[dict(name=reviewer, user=dict(token=token))]}, f)
        with b.review_access(), patch.dict(os.environ, KUBECONFIG=str(config)):
            who = json.loads(k("auth", "whoami", "-o", "json").stdout)["status"]["userInfo"]["username"]
            assert who == "system:serviceaccount:" + NS + ":" + reviewer and who != c.WRITER
            assert k("auth", "can-i", "create", "iacstackcompositions", "-n", NS, fail=False).stdout.strip() == "no"
            plan = cli("plan", child).encode()
            assert plan and hashlib.sha256(plan).hexdigest() == key[4]
            assert gate_key(l.pending(child)) == key
            cli("approve", child, "--plan-id", key[3])
    finally:
        config.unlink(missing_ok=True)
    decision, = [a["spec"] for a in get("iacstackapprovals")["items"] if a["spec"]["stackUID"] == child_uid]
    assert decision["decision"] == "Approve" and decision["stack"] == child
    assert (decision["workflowUID"], decision["nodeID"], decision["planID"], decision["reviewDigest"]) == (key[0], *key[2:])
    print("APPROVED verified live plan", key[4], flush=True)
    final = l.done(child)
    assert (final["workflowUID"], final["sequence"]) == key[:2]
    assert l.status(child)["claim"]["workflowUID"] == key[0]
    assert c.ready(name, uid, commit, 1) == {"app":child}
    assert c.members(uid) == children and len(get(c.PARENT)["items"]) == 1
    native, = [n for n in get(b.native(), namespace=EXEC)["items"]
               if stack_uid(n["metadata"], b.DRIVER) == child_uid]
    verified_native(b.DRIVER, native, final, child_uid)
    parent = get(c.PARENT, name)
    assert parent["metadata"]["uid"] == uid and parent["metadata"]["generation"] == 1
    (d / "parent.json").write_text(json.dumps(parent))
    (d / "capabilities.json").write_text(get("cm", "iacstack-capabilities")["data"]["capabilities.json"])
    print("VERIFIED", native["kind"], key[0], "one apply, claim, effect and Ready parent", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Commands can include private review bytes. Report only stage locations.
        import traceback
        locations = [(Path(f.filename).name, f.lineno) for f in traceback.extract_tb(error.__traceback__)]
        print("FAILED", type(error).__name__, locations)
        raise SystemExit(1) from None
