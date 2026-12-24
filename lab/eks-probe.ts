// Test the plugin's TLS/identity transport using a real, restricted EKS token.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { connection } from '../plugins/backend/src/access';

async function run() {
  const dir = process.env.EKS_SMOKE_DIR;
  const ns = process.env.EKS_SMOKE_NAMESPACE;
  assert.ok(dir && ns && /^backstage-smoke-[a-z0-9-]{1,24}$/.test(ns));
  const call = connection(
    readFileSync(join(dir, 'api'), 'utf8').trim(),
    readFileSync(join(dir, 'token'), 'utf8').trim(),
    readFileSync(join(dir, 'ca.crt')),
  );
  const identity = await call('/apis/authentication.k8s.io/v1/selfsubjectreviews', 'POST', {
    apiVersion: 'authentication.k8s.io/v1', kind: 'SelfSubjectReview',
  });
  // Explicit service-account principal; do not infer identity from the AWS setup role.
  assert.equal((identity as { status?: { userInfo?: { username?: string } } }).status?.userInfo?.username,
    'system:serviceaccount:' + ns + ':portal-reader');
  const base = '/apis/iacstack.io/v1alpha1/namespaces/' + ns + '/iacstacks';
  const inventory = await call(base);
  assert.ok(Array.isArray((inventory as { items?: unknown[] }).items));
  async function allowed(verb: string, resource: string, namespace: string, group: string) {
    const response = await call('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews', 'POST', {
      apiVersion: 'authorization.k8s.io/v1', kind: 'SelfSubjectAccessReview',
      spec: { resourceAttributes: { verb, resource, namespace, group } },
    });
    return (response as { status?: { allowed?: boolean } }).status?.allowed === true;
  }
  assert.equal(await allowed('list', 'iacstacks', ns, 'iacstack.io'), true);
  assert.equal(await allowed('patch', 'iacstacks', ns, 'iacstack.io'), false);
  assert.equal(await allowed('get', 'secrets', ns, ''), false);
  assert.equal(await allowed('list', 'iacstacks', 'default', 'iacstack.io'), false);
  console.log('PASS EKS TLS, scoped service-account identity, IaCStack read and RBAC denials');
}
run().catch(() => { console.error('EKS transport probe failed (sensitive details withheld)'); process.exit(1); });
