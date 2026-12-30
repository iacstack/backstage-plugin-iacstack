import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stringify } from 'yaml';
import { Client, settings } from '../plugins/backend/src/access';
import { trace } from '../plugins/backend/src/trace';
import { reportView } from '../plugins/backend/src/evidence';
import { stack, workflow } from './evidence-fixture';
import type { Review } from '../plugins/backend/src/scm';
const revision = 'b'.repeat(40),
  uid = '13a34df0-f17b-4686-83d2-3a9fdbd3dbcc';
for (const provider of ['github', 'gitlab'] as const)
  test(
    provider +
      ' links use matching receipts, immutable Git and independent live cluster reads only',
    async () => {
      const host = provider + '.example.org',
        root = 'https://' + host + '/lab/infra';
      const s = structuredClone(stack);
      s.metadata.uid = uid;
      s.metadata.annotations = { 'portal.iacstack.io/pr': 'https://outside.invalid/pull/12' };
      const wf = structuredClone(workflow);
      wf.metadata.labels['iacstack.io/stack-uid'] = uid;
      const env = JSON.parse(wf.spec.arguments.parameters[0].value);
      env.intent.uid = uid;
      wf.spec.arguments.parameters[0].value = JSON.stringify(env);
      const sync = { namespace: 'cd', application: 'pay' };
      const receipt = {
        name: 'agent',
        uid,
        generation: 1,
        revision,
        review: { number: 12, head: 'c'.repeat(40), task: 'task-9' },
        sync,
      };
      const scope = settings.parse([
        {
          cluster: 'kind',
          namespace: 'ops',
          team: 'ops',
          environment: 'lab',
          entities: [],
          api: 'https://example.org',
          grants: [],
          deployment: { namespace: 'ops', name: 'test', version: 'v0.6.0' },
          sourceHosts: [host],
          workflowNamespaces: ['ops'],
          catalog: {
            host,
            provider,
            owner: 'lab',
            repository: 'infra',
            branch: 'main',
            module: root,
          },
          links: {
            receipts: [receipt],
            workflow: 'https://wf.example.org',
            gitops: 'https://cd.example.org',
          },
        },
      ])[0];
      const app = {
        metadata: { name: 'pay', namespace: 'cd' },
        spec: {
          destination: { namespace: 'ops', server: 'https://kubernetes.default.svc' },
          source: { repoURL: root, path: 'infra/kind/ops' },
        },
        status: {
          sync: { revision, status: 'Synced' },
          resources: [
            {
              group: 'iacstack.io',
              kind: 'IaCStack',
              namespace: 'ops',
              name: 'agent',
              status: 'Synced',
            },
          ],
        },
      };
      const c = {
        scope,
        grant: { provenance: true },
        allowed: () => true,
        call: async (path: string) => (path.includes('/applications/') ? app : wf),
      } as unknown as Client;
      const r: Review = {
        manifest: async (name, sha) => {
          assert.equal(name, 'agent');
          assert.equal(sha, revision);
          return stringify({
            kind: s.kind,
            apiVersion: s.apiVersion,
            metadata: { name, namespace: 'ops' },
            spec: s.spec,
          });
        },
        verify: async () => true,
        read: async () => {
          throw Error();
        },
        publish: async () => {
          throw Error();
        },
      };
      const view = () => trace(c, s, s.spec, async () => r);
      const v = await view();
      assert.equal(v.commit, root + (provider === 'github' ? '/commit/' : '/-/commit/') + revision);
      assert.equal(v.application, 'https://cd.example.org/applications/cd/pay');
      assert.equal(v.workflow, 'https://wf.example.org/workflows/ops/wf');
      assert.equal(v.task, '/create/tasks/task-9');
      assert.equal(
        v.proposal,
        root + (provider === 'github' ? '/pull/12' : '/-/merge_requests/12'),
      );
      assert.doesNotMatch(JSON.stringify(v), /outside/);
      const requester = { ...c, allowed: (verb: string) => verb === 'observeIntent' };
      await assert.rejects(trace(requester, s, s.spec, async () => r));
      const narrow = await trace(requester, s, s.spec, async () => r, 'infra', true);
      assert.equal(narrow.application, v.application);
      assert.equal(narrow.proposal, v.proposal);
      assert.equal(narrow.workflow, undefined);
      assert.equal(narrow.lifecycle, undefined);
      await assert.rejects(
        trace({ ...requester, allowed: () => false }, s, s.spec, async () => r, 'infra', true),
      );

      assert.equal(
        (await trace(c, s, { ...s.spec, suspend: true }, async () => r)).commit,
        undefined,
      );
      r.verify = async () => false;
      assert.equal((await view()).proposal, undefined);
      r.verify = async () => {
        throw Error('403');
      };
      app.spec.source.repoURL = 'https://outside.invalid/';
      assert.equal((await view()).application, undefined);
      assert.equal((await view()).task, undefined);
      assert.equal((await view()).commit, v.commit);
      scope.links!.receipts.push(receipt);
      assert.deepEqual(await view(), { workflow: v.workflow });
      c.call = async () => {
        throw Error('403');
      };
      assert.deepEqual(await view(), {});
      c.grant.provenance = false;
      await assert.rejects(view(), /Forbidden/);
    },
  );
test('structured evidence requires explicit publication, workflow and stack binding and policy agreement', () => {
  const s = structuredClone(stack);
  s.status.result = { details: { policyWorkflowUID: 'w', policyDecision: 'Deny' } };
  const c = {
    allowed: () => true,
    scope: { artifacts: ['changes', 'check'], reports: { plan: 'changes', policy: 'check' } },
  } as unknown as Client;
  const bound = { version: 'v1', stackUID: 's', workflowUID: 'w' };
  const plan = { ...bound, kind: 'plan', add: 0, change: 1, replace: 2, destroy: 0 };
  const policy = {
    ...bound,
    kind: 'policy',
    decision: 'Deny',
    rules: [{ id: 'storage-01', severity: 'high' }],
  };
  const read = (d: object, n = 'changes') => reportView(c, s, 'w', n, JSON.stringify(d));
  assert.deepEqual(read(plan), plan);
  assert.deepEqual(read(policy, 'check'), policy);
  for (const change of [
    { add: -1 },
    { change: 1.2 },
    { workflowUID: 'other' },
    { stackUID: 'other' },
    { extra: 'unsafe' },
  ])
    assert.equal(read({ ...plan, ...change }), undefined);
  assert.equal(read(plan, 'unknown'), undefined);
  assert.equal(reportView(c, s, 'w', 'changes', 'Plan: 2 added'), undefined);
  assert.equal(read({ ...policy, decision: 'AutoApply' }, 'check'), undefined);
  s.status.result.details!.policyWorkflowUID = 'other';
  assert.equal(read(policy, 'check'), undefined);
});
