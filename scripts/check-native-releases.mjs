// Read the exact backend distribution checked into the candidate receipt.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { releaseProfiles } from '../plugins/backend/dist/versions.js';

const repository = 'iacstack/iac-stack-controller';
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const github = (path) =>
  JSON.parse(execFileSync('gh', ['api', `repos/${repository}/${path}`], { encoding: 'utf8' }));
const registry = (image, digest) => {
  const result = execFileSync(
    'docker',
    ['buildx', 'imagetools', 'inspect', 'ghcr.io/iacstack/' + image],
    {
      encoding: 'utf8',
    },
  );
  assert.deepEqual(
    Array.from(result.matchAll(/^Digest:\s+(sha256:[0-9a-f]{64})$/gm), (m) => m[1]),
    ['sha256:' + digest],
    image,
  );
};

function source(revision, path, sha256) {
  const wire = execFileSync('curl', [
    '--fail',
    '--silent',
    '--show-error',
    '--location',
    '--retry',
    '2',
    '--max-time',
    '30',
    `https://raw.githubusercontent.com/${repository}/${revision}/${path}`,
  ]);
  assert.equal(createHash('sha256').update(wire).digest('hex'), sha256, path);
  return wire;
}

function checkStack(schema, version) {
  const spec = schema.openAPIV3Schema.properties.spec;
  const { workflowRef, pipelineRef, sourceRef, suspend, lifecycle } = spec.properties;
  assert.equal(suspend.default, false);
  assert.equal(lifecycle.properties.destroy.default, false);
  assert.deepEqual(workflowRef.required, ['name']);
  const aliases = version === 'v0.8.7';
  assert.equal(sourceRef.required.includes('path'), !aliases);
  assert.equal(new RegExp(sourceRef.properties.path.pattern).test('.'), aliases);
  if (!aliases) return assert.equal(pipelineRef, undefined);
  assert.deepEqual(pipelineRef.required, workflowRef.required);
  assert.deepEqual(pipelineRef.properties, workflowRef.properties);
  assert(
    spec['x-kubernetes-validations'].some(
      ({ rule }) => rule === '!(has(self.workflowRef) && has(self.pipelineRef))',
    ),
  );
}

function checkCrds(profile) {
  const { version, revision, served, storage } = profile;
  const contract = json(
    `conformance/controller/${version.slice(1)}/${revision.slice(0, 7)}/contract.json`,
  );
  assert.equal(contract.revision, revision);
  assert.equal(contract.resources.length, 7);
  const paths = github(`contents/config/crd?ref=${revision}`)
    .map(({ path }) => path)
    .filter((path) => /\.ya?ml$/.test(path))
    .sort();
  assert.deepEqual(paths, contract.resources.map(({ path }) => path).sort());
  const aggregate = createHash('sha256');
  for (const path of paths) {
    const resource = contract.resources.find((r) => r.path === path);
    const wire = source(revision, path, resource.sha256);
    aggregate.update(wire);
    const { spec } = parse(wire.toString());
    assert.equal(spec.group, 'iacstack.io');
    assert.equal(spec.scope, 'Namespaced');
    assert.equal(spec.names.kind, resource.kind);
    assert.equal(spec.names.plural, resource.name);
    assert.deepEqual(
      spec.versions.filter((v) => v.served).map((v) => v.name),
      served,
    );
    assert.deepEqual(
      spec.versions.filter((v) => v.storage).map((v) => v.name),
      [storage],
    );
    if (resource.kind === 'IaCStack')
      for (const v of spec.versions) if (v.served) checkStack(v.schema, version);
  }
  assert.equal(aggregate.digest('hex'), profile.crdsSHA256);
}

assert.deepEqual(Object.keys(releaseProfiles).sort(), ['v0.8.5', 'v0.8.7']);
for (const [version, profile] of Object.entries(releaseProfiles)) {
  assert.equal(profile.version, version);
  assert.deepEqual(profile.readers, json('conformance/lock.json'));
  const release = github('releases/tags/' + version);
  assert.equal(release.tag_name, version);
  assert.equal(release.draft, false);
  assert.equal(release.prerelease, false);
  assert.equal(github('commits/' + version).sha, profile.revision);
  const cli = `kubectl-iacstack-${version}-linux-amd64.zip`;
  assert.deepEqual(
    release.assets.filter((a) => a.name === cli).map((a) => a.digest),
    ['sha256:' + profile.cliLinuxAmd64SHA256],
    cli,
  );
  checkCrds(profile);
  for (const [path, digest] of Object.entries(profile.examples))
    source(profile.revision, path, digest);
  registry('charts/iacstack-controller:' + version.slice(1), profile.chartSHA256);
  registry('iacstack-controller:' + version, profile.controllerSHA256);
  for (const [name, digest] of Object.entries(profile.runners))
    registry(`iacstack-runner-${name}:${version}`, digest);
  console.log(
    'PASS native Controller release metadata, CRDs and workflow examples',
    version,
    profile.revision,
  );
}
