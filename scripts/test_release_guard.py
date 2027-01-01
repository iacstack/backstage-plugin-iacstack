"""Offline negative and positive tests: no GitHub, Kind, EKS or publication."""
from copy import deepcopy
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from release_guard import (archives, candidate, draft_assets, file_digest, package_filename,
                           package_name, qualification, restore, official_run)

SHA = "a" * 40
DIGEST = "f" * 64
REPO = {"id": 31, "full_name": "iacstack/backstage-plugin-iacstack"}
V = "0.2.1"


def run():
    return {"id": 51, "repository": REPO, "head_repository": {"id": 31},
            "head_branch": "main", "head_sha": SHA, "path": ".github/workflows/validate.yml",
            "status": "completed", "conclusion": "success", "event": "push", "run_attempt": 2}


def artifact():
    return {"id": 61, "name": f"backstage-{SHA}-2", "expired": False, "digest": "sha256:" + DIGEST,
            "workflow_run": {"id": 51, "repository_id": 31, "head_repository_id": 31,
                             "head_branch": "main", "head_sha": SHA}}


def pack(root, kind, extra=None):
    p = root / package_filename(kind, V)
    files = {"package/package.json": json.dumps({"name": package_name(kind), "version": V, "license": "Apache-2.0"}),
             "package/LICENSE": "test", "package/NOTICE": "test", "package/dist/index.js": "test",
             "package/dist/index.d.ts": "test"}
    files.update({"package/dist/style.css": "test", "package/dist/mark.svg": "test"} if kind == "frontend"
                 else {"package/dist/scaffolder.js": "test", "package/dist/scaffolder.d.ts": "test"})
    if extra:
        files.update(extra)
    with tarfile.open(p, "w:gz") as archive:
        for name, body in files.items():
            data = body.encode()
            member = tarfile.TarInfo(name)
            member.size = len(data)
            archive.addfile(member, io.BytesIO(data))


def manifest(root):
    (root / "SHA256SUMS").write_text("".join(f"{file_digest(p)}  {p.name}\n" for p in sorted(root.glob("*.tgz"))))


class GuardTests(unittest.TestCase):
    def test_candidate(self):
        candidate(run(), artifact(), SHA, "51", "61", DIGEST)
        for key, value in {"conclusion": "failure", "status": "in_progress", "event": "pull_request",
                           "head_sha": "b"*40, "head_branch": "other", "path": "other.yml",
                           "head_repository": {"id": 32}, "run_attempt": 3}.items():
            bad = run()
            bad[key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                candidate(bad, artifact(), SHA, "51", "61", DIGEST)

    def test_artifact(self):
        for key, value in {"expired": True, "name": "other", "id": 62, "digest": "sha256:"+"b"*64,
                           "workflow_run": {"id": 51}}.items():
            bad = artifact()
            bad[key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                candidate(run(), bad, SHA, "51", "61", DIGEST)

    def test_qualification(self):
        q = run()
        q.update(path=".github/workflows/kind.yml", event="workflow_dispatch",
                 display_title=f"Backstage Kind extended 61 {SHA}")
        qualification(q, SHA, "51", "61")
        for title in (f"Backstage Kind i6-prepare 61 {SHA}", f"Backstage Kind i6-kind 61 {SHA}",
                      f"Backstage Kind baseline 61 {SHA}", f"Backstage Kind extended 62 {SHA}",
                      f"Backstage Kind extended development {SHA}"):
            bad = dict(q, display_title=title)
            with self.assertRaises(ValueError):
                qualification(bad, SHA, "51", "61")

    def test_bundle_and_restore(self):
        with tempfile.TemporaryDirectory() as temp:
            d = Path(temp) / "bundle"
            d.mkdir()
            for k in ("frontend", "backend"):
                pack(d, k)
            manifest(d)
            archives(d, V, file_digest(d / "SHA256SUMS"))
            root = Path(temp) / "source"
            for k in ("frontend", "backend"):
                (root / "plugins" / k).mkdir(parents=True)
            restore(d, root, V)
            self.assertEqual((root / "plugins/backend/dist/index.js").read_text(), "test")
            with self.assertRaises(ValueError):
                archives(d, V, "0"*64)
            (d / package_filename("frontend", V)).write_bytes(b"changed")
            with self.assertRaises(ValueError):
                archives(d, V)

    def test_unsafe_bundle(self):
        with tempfile.TemporaryDirectory() as temp:
            d = Path(temp)
            pack(d, "frontend", {"package/dist/../escape.js": "test"})
            pack(d, "backend")
            manifest(d)
            with self.assertRaises(ValueError):
                archives(d, V)
            pack(d, "frontend")
            manifest(d)
            (d / "extra").write_text("no")
            with self.assertRaises(ValueError):
                archives(d, V)
            (d / "extra").unlink()
            line = (d / "SHA256SUMS").read_text().splitlines()[0]
            with (d / "SHA256SUMS").open("a") as f:
                f.write(line + "\n")
            with self.assertRaises(ValueError):
                archives(d, V)

    def test_draft(self):
        notes = "qualified"
        d = {"id": 91, "draft": True, "prerelease": False, "target_commitish": SHA,
             "tag_name": "v"+V, "name": "IaC Stack for Backstage v"+V, "body": notes,
             "assets": [{"id": 92, "name": "SHA256SUMS", "state": "uploaded"}]}
        self.assertEqual(draft_assets([d], SHA, V, notes), ["SHA256SUMS"])
        for k, val in {"draft": False, "prerelease": True, "target_commitish": "b"*40,
                       "body": "wrong", "assets": [{"id": 92, "name": "unexpected", "state": "uploaded"}]}.items():
            with self.subTest(key=k), self.assertRaises(ValueError):
                draft_assets([dict(d, **{k: val})], SHA, V, notes)
        with self.assertRaises(ValueError):
            draft_assets([d, d], SHA, V, notes)


if __name__ == "__main__":
    unittest.main()
