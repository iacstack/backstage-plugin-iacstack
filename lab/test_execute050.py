"""Offline checks of the evidence matcher only. No simulated engine verdict."""
import unittest
from execute050 import gate_key, local_git, verified_native


class Evidence(unittest.TestCase):
    def test_local_git_preserves_exact_bytes(self):
        raw = '{"kind":"IaCStackComposition","metadata":{"namespace":"production","name":"service"}}\n'
        self.assertEqual(local_git(raw), raw)

    def test_recovery_requires_the_same_gate_and_plan(self):
        x = dict(workflowUID="run", sequence=1, approval=dict(workflowUID="run", pending=True,
                 nodeID="gate", planID="plan", preview=dict(workflowUID="run", sha256="review")))
        key = gate_key(x)
        self.assertNotEqual(key, gate_key(dict(x, sequence=2)))
        x["approval"]["preview"]["sha256"] = "changed"
        self.assertNotEqual(key, gate_key(x))
        x["approval"]["workflowUID"] = "replacement"
        with self.assertRaises(AssertionError):
            gate_key(x)

    def test_reject_duplicate_apply_replaced_workflow_or_missing_closure(self):
        run = dict(workflowUID="run", workflow="job", reason="Verified", closure="Confirmed", finishedAt="now")
        for driver in ("argo", "tekton"):
            meta = dict(uid="run", name="job")
            if driver == "argo":
                meta["labels"] = {"iacstack.io/stack-uid":"child"}
                node = dict(type="Pod", templateName="apply", phase="Succeeded")
                obj = dict(kind="Workflow", metadata=meta, status=dict(phase="Succeeded", nodes={"a":node}))
            else:
                meta["annotations"] = {"iacstack.io/uid":"child"}
                node = dict(kind="TaskRun", pipelineTaskName="apply")
                obj = dict(kind="PipelineRun", metadata=meta,
                           status=dict(conditions=[dict(type="Succeeded", status="True")], childReferences=[node]))
            verified_native(driver, obj, run, "child")
            for altered in [dict(run, workflowUID="new"), dict(run, closure="Unknown")]:
                with self.assertRaises(AssertionError):
                    verified_native(driver, obj, altered, "child")
            with self.assertRaises(AssertionError):
                verified_native(driver, obj, run, "other")
            if driver == "argo":
                obj["status"]["nodes"]["b"] = node
            else:
                obj["status"]["childReferences"].append(node)
            with self.assertRaises(AssertionError):
                verified_native(driver, obj, run, "child")


if __name__ == "__main__":
    unittest.main()
