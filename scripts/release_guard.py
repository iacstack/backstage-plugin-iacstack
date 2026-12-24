"""Verify Backstage release receipts and archives; no network or mutation in the guard."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tarfile

REPO = "iacstack/backstage-plugin-iacstack"
VALIDATE = ".github/workflows/validate.yml"
KINDFILE = ".github/workflows/kind.yml"
VERSION = r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)"
SHA = r"[a-f0-9]{40}"
DIGEST = r"[a-f0-9]{64}"
KINDS = ("frontend", "backend")
NAME = "@iacstack/backstage-plugin-iacstack"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def positive_id(value):
    require(isinstance(value, str) and re.fullmatch(r"[1-9][0-9]*", value), "invalid numeric ID")
    return int(value)


def package_name(kind):
    return NAME + ("-backend" if kind == "backend" else "")


def package_filename(kind, version):
    require(re.fullmatch(VERSION, version), "invalid stable version")
    return package_name(kind)[1:].replace("/", "-") + "-" + version + ".tgz"


def version(root):
    lock = json.loads((root / "package-lock.json").read_text())["packages"]
    values = []
    for kind in KINDS:
        path = "plugins/" + kind
        manifest = json.loads((root / path / "package.json").read_text())
        v = manifest.get("version", "")
        require(re.fullmatch(VERSION, v) and manifest.get("name") == package_name(kind)
                and manifest.get("license") == "Apache-2.0"
                and lock[path].get("version") == v, "workspace/lock identity mismatch")
        values.append(v)
    require(len(set(values)) == 1, "frontend/backend versions differ")
    return values[0]


def official_run(run, sha, path, run_id, events):
    repo = run.get("repository") or {}
    require(re.fullmatch(SHA, sha) and repo.get("full_name") == REPO
            and type(repo.get("id")) is int
            and (run.get("head_repository") or {}).get("id") == repo["id"]
            and run.get("id") == positive_id(run_id)
            and run.get("head_branch") == "main" and run.get("head_sha") == sha
            and run.get("path") == path and run.get("event") in events
            and run.get("status") == "completed" and run.get("conclusion") == "success"
            and type(run.get("run_attempt")) is int and run["run_attempt"] > 0,
            "wrong source, SHA, lane or unsuccessful Actions run")
    return repo["id"]


def candidate(run, artifact, sha, run_id, artifact_id, approved_digest=None):
    repo_id = official_run(run, sha, VALIDATE, run_id, ("push", "workflow_dispatch"))
    source = artifact.get("workflow_run") or {}
    digest = artifact.get("digest", "")
    require(artifact.get("id") == positive_id(artifact_id)
            and artifact.get("name") == f"backstage-{sha}-{run['run_attempt']}"
            and artifact.get("expired") is False
            and re.fullmatch("sha256:" + DIGEST, digest)
            and source.get("id") == positive_id(run_id)
            and source.get("repository_id") == repo_id
            and source.get("head_repository_id") == repo_id
            and source.get("head_branch") == "main" and source.get("head_sha") == sha,
            "wrong, expired or unbound candidate artifact")
    if approved_digest is not None:
        require(digest == "sha256:" + approved_digest, "G2 artifact digest mismatch")


def qualification(run, sha, run_id, artifact_id):
    official_run(run, sha, KINDFILE, run_id, ("workflow_dispatch",))
    positive_id(artifact_id)
    require(run.get("display_title") == f"Backstage Kind extended {artifact_id} {sha}",
            "qualification must be extended Kind on the exact staged candidate")


def file_digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def archive_files(path, kind, version):
    # Inspect members before any restore. Never extract arbitrary paths/symlinks.
    with tarfile.open(path, "r:gz") as archive:
        entries = archive.getmembers()
        names = [m.name for m in entries]
        required = {"package/package.json", "package/LICENSE", "package/NOTICE",
                    "package/dist/index.js", "package/dist/index.d.ts"}
        required |= ({"package/dist/style.css", "package/dist/mark.svg"} if kind == "frontend"
                     else {"package/dist/scaffolder.js", "package/dist/scaffolder.d.ts"})
        require(required <= set(names) and len(names) == len(set(names)), "missing or duplicate package members")
        require(all(m.isfile() and re.fullmatch(r"package/(?:package\.json|LICENSE|NOTICE|dist/[a-zA-Z0-9-]+\.(?:js|d\.ts|css|svg))", m.name)
                    for m in entries), "unsafe archive member")
        manifest = json.load(archive.extractfile("package/package.json"))
        require(manifest.get("name") == package_name(kind) and manifest.get("version") == version
                and manifest.get("license") == "Apache-2.0", "wrong package identity")


def archives(directory, v, approved_manifest=None):
    expected = {package_filename(k, v) for k in KINDS}
    entries = list(directory.iterdir())
    require({p.name for p in entries} == expected | {"SHA256SUMS"}
            and all(p.is_file() and not p.is_symlink() for p in entries), "unexpected or unsafe bundle file")
    manifest = directory / "SHA256SUMS"
    if approved_manifest is not None:
        require(re.fullmatch(DIGEST, approved_manifest) and file_digest(manifest) == approved_manifest,
                "G2 SHA256SUMS digest mismatch")
    recorded = {}
    for line in manifest.read_text().splitlines():
        match = re.fullmatch(r"([a-f0-9]{64})  ([a-z0-9_.-]+)", line)
        require(match, "invalid checksum line")
        digest, name = match.groups()
        require(name not in recorded, "duplicate checksum")
        recorded[name] = digest
    require(set(recorded) == expected, "checksum names mismatch")
    for kind in KINDS:
        name = package_filename(kind, v)
        require(file_digest(directory / name) == recorded[name], "archive digest mismatch")
        archive_files(directory / name, kind, v)


def restore(directory, root, v):
    archives(directory, v)
    for kind in KINDS:
        target = root / "plugins" / kind / "dist"
        target.mkdir(exist_ok=False)
        with tarfile.open(directory / package_filename(kind, v), "r:gz") as archive:
            for member in archive.getmembers():
                if member.name.startswith("package/dist/"):
                    with (target / member.name.split("/")[-1]).open("xb") as file:
                        file.write(archive.extractfile(member).read())


def draft_assets(drafts, sha, v, notes):
    expected = {package_filename(k, v) for k in KINDS} | {"SHA256SUMS"}
    require(isinstance(drafts, list) and len(drafts) == 1, "missing or ambiguous release draft")
    draft = drafts[0]
    require(draft.get("draft") is True and draft.get("prerelease") is False
            and draft.get("target_commitish") == sha and draft.get("tag_name") == "v" + v
            and draft.get("name") == "IaC Stack for Backstage v" + v
            and (draft.get("body") or "").rstrip() == notes.rstrip()
            and type(draft.get("id")) is int, "draft identity or approved notes mismatch")
    names = []
    for asset in draft.get("assets", []):
        name = asset.get("name")
        require(name in expected and name not in names and asset.get("state") == "uploaded"
                and type(asset.get("id")) is int, "unexpected or incomplete draft asset")
        names.append(name)
    return names


def main():
    mode, *args = sys.argv[1:]
    if mode == "version":
        print(version(Path(".")))
    elif mode == "candidate":
        sha, run_id, art_id, run_file, art_file, *approved = args
        candidate(json.loads(Path(run_file).read_text()), json.loads(Path(art_file).read_text()),
                  sha, run_id, art_id, *approved)
    elif mode == "qualification":
        qualification(json.load(sys.stdin), *args)
    elif mode == "archives":
        archives(Path(args[0]), *args[1:])
    elif mode == "restore":
        restore(Path(args[0]), Path("."), args[1])
    elif mode == "draft":
        sha, v, notes_file = args
        for name in draft_assets(json.load(sys.stdin), sha, v, Path(notes_file).read_text()):
            print(name)
    else:
        raise ValueError("invalid guard mode")


if __name__ == "__main__":
    main()
