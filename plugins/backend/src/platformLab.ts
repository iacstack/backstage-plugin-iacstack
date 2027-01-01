// Development only. No release profile, remote host, deployment tag or version
// label can select this path. Verify the local executable and live API each time.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { z } from 'zod';
import {
  authorized,
  can,
  client,
  labActive,
  permit,
  resources,
  supported,
  type Access,
  type Client,
} from './access';
import { Failure, hash, label, requireThat } from './contract';
import type { Session } from './libraries';
import {
  platformCapabilities,
  compositionOrder,
  deliverComposition,
  platformDiscovery,
  previewComposition,
} from './platform';
import { labGrant, type Envelope, type RequestStore } from './requestStore';
import type { Repository } from './scm';

const resource = 'iacstackcompositions';
const order = compositionOrder.extend({
  cluster: label,
  namespace: label,
  mode: z.literal('consume'),
});
export const isComposition = (raw: unknown) =>
  z.object({ model: z.literal('composition') }).safeParse(raw).success;
export function labAccess(p: Session, cluster: string, namespace: string) {
  const a = p.access.find((v) => v.scope.cluster === cluster && v.scope.namespace === namespace);
  permit(
    a?.scope.platformLab &&
      labActive(a) &&
      a.grant.user === p.user &&
      a.allowed('consume') &&
      a.allowed('observeIntent') &&
      a.allowed('requests.readOwn'),
  );
  if (a.scope.platformLab.direct) permit(a.allowed('submitIntent'));
  return a;
}
export async function discoverLab(a: Access, connect = client) {
  const s = a.scope,
    lab = s.platformLab;
  permit(lab && a.allowed('observeIntent'));
  supported(labActive(a));
  const digest = createHash('sha256');
  for await (const chunk of createReadStream('/proc/' + lab.managerPID + '/exe'))
    digest.update(chunk);
  supported(digest.digest('hex') === lab.managerSHA256);
  const c = await connect(a);
  const discovery = await platformDiscovery(
    { ...lab, namespace: s.deployment.namespace, read091: lab.profile === 'lab-091-read' },
    {
      allowed: async (namespace, name) => {
        const response = await c.call(
          '/apis/authorization.k8s.io/v1/selfsubjectaccessreviews',
          'POST',
          {
            apiVersion: 'authorization.k8s.io/v1',
            kind: 'SelfSubjectAccessReview',
            spec: {
              resourceAttributes: {
                namespace,
                group: '',
                resource: 'configmaps',
                name,
                verb: 'get',
              },
            },
          },
        );
        return z
          .object({
            status: z.object({
              allowed: z.literal(true),
              denied: z.literal(false).optional(),
              evaluationError: z.never().optional(),
            }),
          })
          .safeParse(response).success;
      },
      get: (path) => c.call(path),
    },
  );
  supported(discovery.enabled.composition && discovery.entries.length);
  return { c, lab, ...discovery };
}
export async function labCatalog(p: Session, cluster: string, namespace: string) {
  const { entries, lab, enabled } = await discoverLab(labAccess(p, cluster, namespace));
  return {
    entries,
    configRevision: lab.configRevision,
    delivery: lab.direct ? 'kubernetesIntent' : 'git',
    enabled,
  };
}
export function labDestination(p: Session, boundary: string) {
  const matches = p.access.filter(
    (a) => a.scope.platformLab && a.allowed('observeIntent') && labGrant(a).id === boundary,
  );
  permit(matches.length === 1);
  return { ...matches[0].scope, root: 'infra' };
}
export async function prepareLab(
  p: Session,
  raw: unknown,
  repo: Repository,
  tenant: string,
  connect = client,
) {
  const input = order.parse(raw);
  const { cluster, namespace, model, name, parameters, templateRef } = input;
  const a = labAccess(p, cluster, namespace),
    s = a.scope,
    g = labGrant(a);
  const { c, lab, entries, caps } = await discoverLab(a, connect);
  const pin = lab.pins.find(
    (x) =>
      x.name === templateRef.name &&
      x.version === templateRef.version &&
      x.digest === templateRef.digest,
  );
  permit(pin);
  const revision = lab.direct ? undefined : await (await repo(s)).revision?.();
  const delivery = lab.direct
    ? {
        mode: 'kubernetesIntent' as const,
        exclusive: true as const,
        admissionVerified: true as const,
        expires: lab.expires,
      }
    : {
        mode: 'git' as const,
        base: z.string().parse(revision),
        repository: hash(s.catalog),
        root: 'infra',
      };
  const source = hash([
    lab.configRevision,
    pin,
    entries.find((e) => e.digest === pin.digest && e.name === pin.name),
  ]);
  const proof = previewComposition(
    {
      tenant,
      cluster,
      namespace,
      user: p.user,
      grant: g.grant,
      groupUid: g.groupUid,
      policy: hash([lab, g.id, a.grant.identity, a.grant.actions, s.deployment]),
      configRevision: lab.configRevision,
      pin,
      delivery,
    },
    caps,
    { schema: 'iacstack.io/catalog/v1', configRevision: lab.configRevision, entries },
    { model, name, parameters, templateRef },
  );
  const entry: Envelope = {
    actor: p.user,
    owner: g.owner,
    boundary: g.id,
    destination: namespace,
    mode: delivery.mode,
    catalog: 'controller:' + cluster,
    item: 'Composition/' + pin.name,
    version: pin.version,
    digest: pin.digest,
    stamp: proof.stamp,
    source,
  };
  const files = [
    { name, path: ['infra', cluster, namespace, name + '.yaml'].join('/'), content: proof.content },
  ];
  return {
    entry,
    proof,
    c,
    caps,
    target: { scope: s },
    preview: {
      files,
      stamp: proof.stamp,
      revision,
      destination: cluster + '/' + namespace,
      specDigest: proof.specDigest,
      templateCommit: pin.commit,
      validationScope: proof.validationScope,
    },
  };
}
export async function proposeLab(
  p: Session,
  raw: unknown,
  stamp: string,
  task: string,
  repo: Repository,
  tenant: string,
) {
  const { proof, c, caps } = await prepareLab(p, raw, repo, tenant);
  permit(proof.scope.delivery.mode === 'git' && c.scope.catalog);
  const scm = await repo(c.scope);
  permit(scm.observe);
  const result = await deliverComposition(
    stamp,
    async () => {
      await absent(c, proof.intent.metadata.name);
      permit(labActive(c) && platformCapabilities(caps, proof.scope.configRevision).composition);
      return proof;
    },
    { mode: 'git', task, scm },
  );
  permit(result.state === 'proposed');
  return {
    url: result.url,
    expected: [c.scope.cluster, c.scope.namespace, proof.intent.metadata.name].join('/'),
  };
}
async function absent(c: Client, name: string) {
  permit(await authorized(c, 'get', resource, name));
  try {
    await c.call(c.base + resource + '/' + name);
  } catch (e) {
    if (e instanceof Failure && e.status === 404) return;
    throw e;
  }
  throw new Failure(409, 'Conflict');
}
async function creator(c: Client, name: string) {
  permit(await authorized(c, 'create', resource));
  const conflicts = await Promise.all([
    ...[resource, resources.stack].flatMap((r) =>
      ['patch', 'update', 'delete', 'deletecollection'].map((v) => can(c, v, r)),
    ),
    ...['patch', 'update', 'delete'].map((v) => can(c, v, resource, name)),
    ...[
      resources.stack,
      resources.approval,
      resources.run,
      resources.slot,
      'iacstackcheckrequests',
      'iacstackretryrequests',
    ].map((r) => can(c, 'create', r)),
  ]);
  permit(conflicts.every((r) => !r.allowed && !r.evaluationError));
  await absent(c, name);
}
export async function receiveLab(
  store: RequestStore,
  current: () => Promise<Session>,
  raw: unknown,
  repo: Repository,
  b: { confirmation: string; stamp: string; task: string; op: string },
  connect = client,
) {
  const id = b.confirmation,
    tenant = store.config.tenant;
  const refresh = async () => prepareLab(await current(), raw, repo, tenant, connect);
  const { entry, proof } = await refresh();
  requireThat(
    entry.stamp === b.stamp && (b.op === 'create') === (entry.mode === 'kubernetesIntent'),
  );
  if (!(await store.bind(entry, id, b.task, true))) return { id, replay: true };
  await store.record(id, 'uncertain', { expected: 'received' });
  if (entry.mode === 'git') return { id, replay: false };
  const name = proof.intent.metadata.name;
  let sent = false;
  try {
    const next = await refresh();
    requireThat(next.entry.stamp === entry.stamp && store.config.writesEnabled);
    await creator(next.c, name);
    const final = labAccess(await current(), next.c.scope.cluster, next.c.scope.namespace);
    permit(labGrant(final).id === entry.boundary && final.grant.identity === next.c.grant.identity);
    const receipt = await deliverComposition(entry.stamp, async () => next.proof, {
      mode: 'kubernetesIntent',
      create: async (path, doc) => {
        await store.record(id, 'uncertain', { name, expected: 'unsent' });
        permit(
          labActive(final) &&
            platformCapabilities(next.caps, next.proof.scope.configRevision).composition,
        );
        sent = true;
        return next.c.call(path, 'POST', doc);
      },
    });
    permit(receipt.state === 'awaitingReadback');
    await store.record(id, 'awaitingReadback', {
      name,
      expected: 'uncertain',
      uid: receipt.uid,
      generation: receipt.generation,
    });
    await store.record(id, 'awaitingReadback', { expected: 'uncertain' });
    return { id };
  } catch (e) {
    // A conflict, malformed response or lost acknowledgement cannot be adopted by name.
    if (!sent || (e instanceof Failure && [403, 422].includes(e.status))) {
      if (sent) await store.record(id, 'refused', { name, expected: 'uncertain' });
      await store.record(id, 'refused', { expected: 'uncertain', terminal: true });
    }
    return { id, stopped: true };
  }
}
