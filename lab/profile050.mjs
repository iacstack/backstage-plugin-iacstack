// Read the installed Deployment and each served API through a read-only identity.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { runtime } from '../plugins/backend/dist/access.js';
import { controllerCapability, releaseProfiles } from '../plugins/backend/dist/versions.js';

const version = process.argv[2];
assert(['v0.8.5', 'v0.8.7'].includes(version));
const profile = releaseProfiles[version];
const deployment = {
  namespace: 'production',
  name: 'portal',
  version,
  image: 'ghcr.io/iacstack/iacstack-controller@sha256:' + profile.controllerSHA256,
  native: {
    revision: profile.revision,
    crdsSHA256: profile.crdsSHA256,
    controllerSHA256: profile.controllerSHA256,
    runnerSHA256: profile.runners.terraform,
    bundle: profile.readers.manifest,
    readersVerified: true,
  },
};
const call = async (path) => {
  assert(
    /^\/apis\/(apps\/v1\/namespaces\/production\/deployments\/portal|iacstack\.io\/v1(alpha|beta)1)$/.test(
      path,
    ),
  );
  return JSON.parse(
    execFileSync(
      'kubectl',
      [
        '--as=system:serviceaccount:production:reader',
        '--as-group=system:authenticated',
        'get',
        '--raw',
        path,
      ],
      { encoding: 'utf8' },
    ),
  );
};
const installed = await runtime({ scope: { deployment }, call }, true);
assert.equal(installed, version);
assert.equal(controllerCapability(installed, 'nativeBindings').status, 'supported');
assert.equal(controllerCapability(installed, 'composition').status, 'unavailable');
const wrong = { ...deployment, version: version === 'v0.8.5' ? 'v0.8.7' : 'v0.8.5' };
assert.equal(await runtime({ scope: { deployment: wrong }, call }), undefined);
console.log(
  'INSTALLED',
  version,
  profile.revision,
  profile.served.join(','),
  'typed dry-run, live discovery and mismatched pin refusal',
);
