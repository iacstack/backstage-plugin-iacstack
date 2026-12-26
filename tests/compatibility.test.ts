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
