import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controllerCompatibility, compatible, runtime } from '../plugins/backend/src/access';
import { inlineFixture, reader } from './argo-inline-fixture';

test('0.3 separates the legacy release pins from the native development target', async () => {
  assert.deepEqual(controllerCompatibility.legacy, {
    version: 'v0.6.0',
    revision: 'ec20cee51f28b1d1ff482939f8c433f3ed59cad6',
    image:
      'ghcr.io/iacstack/iacstack-controller@sha256:d0845b7e6b74953954b714611e6e289a2362ce2a56c3a8525283ac49687cc802',
  });
  assert.deepEqual(controllerCompatibility.native, { version: 'v0.8.0', status: 'development' });
  const { s, w } = inlineFixture();
  const native = reader(s, [w]);
  assert.equal(await runtime(native), 'v0.8.0');
  assert.equal(await compatible(native), false); // Legacy-only predicate.
});

import { readFileSync } from 'node:fs';
import { controllerCapability, matchesRuntimePins } from '../plugins/backend/src/versions';
import { stackReader } from '../plugins/backend/src/contract';
const { releaseProfiles, experimental } = controllerCompatibility;

test('adapter selection never infers Composition, impact or retained attempts', () => {
  for (const version of ['v0.6.0', 'v0.8.0', 'v0.8.5', 'v0.8.7']) {
    for (const capability of ['ordinaryStacks', 'delegatedCommands'] as const)
      assert.equal(controllerCapability(version, capability).status, 'supported');
    assert.equal(
      controllerCapability(version, 'nativeBindings').status,
      version in releaseProfiles ? 'supported' : 'unavailable',
    );
    for (const capability of ['catalog', 'composition', 'impact', 'attempts'] as const)
      assert.deepEqual(controllerCapability(version, capability), {
        status: 'unavailable',
        reason: 'adapter-unavailable',
      });
  }
  for (const version of [undefined, 'v0.9.0', 'v0.8.6', 'v0.8.7-rc1', 'constructor']) {
    for (const capability of ['ordinaryStacks', 'composition', 'delegatedCommands'] as const)
      assert.equal(controllerCapability(version, capability).status, 'incompatible');
    const { s } = inlineFixture();
    assert(!stackReader(version ?? '').safeParse(s).success);
  }
});

for (const profile of Object.values(releaseProfiles)) {
  const { version, revision, crdsSHA256, controllerSHA256, runners } = profile;
  const pins = {
    version,
    sourceRevision: revision,
    controller: controllerSHA256,
    runner: runners.opentofu,
    crds: crdsSHA256,
  };
  test(`${version} release has its own reviewed source, reader and served families`, () => {
    const fixture = JSON.parse(
      readFileSync(
        `conformance/controller/${version.slice(1)}/${revision.slice(0, 7)}/contract.json`,
        'utf8',
      ),
    );
    assert(Object.isFrozen(profile) && Object.isFrozen(profile.runners));
    assert.equal(fixture.revision, revision);
    assert.notEqual(revision, experimental.revision);
    assert.deepEqual(profile.readers, JSON.parse(readFileSync('conformance/lock.json', 'utf8')));
    assert.equal(fixture.resources.length, 7);
    for (const resource of fixture.resources) {
      assert.deepEqual(resource.served, profile.served);
      assert.deepEqual(resource.storage, [profile.storage]);
      assert(resource.namespaced);
    }
    if (version === 'v0.8.7') assert.equal(fixture.crdsSHA256, crdsSHA256);
    for (const runner of Object.values(runners))
      assert(matchesRuntimePins({ ...pins, runner }, 'destination'));
    for (const bad of [
      { sourceRevision: undefined },
      { sourceRevision: experimental.revision },
      { crds: 'a'.repeat(64) },
      { controller: 'b'.repeat(64) },
      { runner: 'c'.repeat(64) },
      { version: 'v0.8.0' },
      { version: 'v0.9.0' },
    ])
      for (const kind of ['deployment', 'destination'] as const)
        assert(!matchesRuntimePins({ ...pins, ...bad }, kind));
  });

  test(`${version} deployment checks installation, rollout and each served representation`, async () => {
    const { s, w } = inlineFixture(),
      c = reader(s, [w]),
      d = c.scope.deployment,
      call = c.call;
    const image = 'ghcr.io/iacstack/iacstack-controller@sha256:' + controllerSHA256;
    Object.assign(d, { version, image });
    Object.assign(d.native!, { revision, crdsSHA256, controllerSHA256, runnerSHA256: pins.runner });
    // The configured digest alone cannot prove that the cluster runs it.
    assert.equal(await runtime(c), undefined);
    const discovery: string[] = [];
    let readyReplicas = 1;
    let missing = '';
    c.call = async (path) => {
      if (path.includes('/deployments/'))
        return {
          metadata: { generation: 1 },
          spec: {
            replicas: 1,
            template: { spec: { containers: [{ name: 'controller', image }] } },
          },
          status: { observedGeneration: 1, replicas: 1, updatedReplicas: 1, readyReplicas },
        };
      const api = path.split('/').at(-1)!;
      discovery.push(api);
      if (missing === api) return { groupVersion: 'iacstack.io/' + api, resources: [] };
      return call(path);
    };
    assert.equal(await runtime(c, true), version);
    assert.deepEqual(discovery, profile.served);
    for (const served of profile.served) {
      missing = served;
      assert.equal(await runtime(c), undefined);
    }
    missing = '';
    readyReplicas = 0;
    assert.equal(await runtime(c), undefined);
    readyReplicas = 1;
    discovery.length = 0;
    d.native!.revision = experimental.revision;
    assert.equal(await runtime(c), undefined);
    d.native!.revision = revision;
    d.native!.runnerSHA256 = '0'.repeat(64);
    assert.equal(await runtime(c), undefined);
    d.version = 'v0.9.0';
    assert.equal(await runtime(c), undefined);
    assert.deepEqual(discovery, []);
  });
}
