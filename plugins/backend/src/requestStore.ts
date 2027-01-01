import { flowPolicy, attribution, type FlowRecord, type FlowReceipt } from './flow';
import type { DatabaseService } from '@backstage/backend-plugin-api';
import { parse } from 'yaml';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { hash, requireThat } from './contract';
import { permit, valid, labActive, type Access } from './access';
import type { Session, LibraryAccess } from './libraries';
import { sha256, type Reference } from './offering';
import type { Evidence } from './proposals';

type DB = Awaited<ReturnType<DatabaseService['getClient']>>;
const records = 'iacstack_orders',
  children = 'iacstack_children',
  events = 'iacstack_events',
  tickets = 'iacstack_confirmations';
const pending = 'iacstack_dispatch';
const paths = 'iacstack_path_claims';
const flowMigration = '003_flow_receipts';
const dispatchMigration = '002_order_dispatch';
const now = () => new Date().toISOString();
const migration = '001_request_receipts';
export const journalSettings = z
  .object({
    tenant: z.string().regex(/^[a-z0-9-]{1,63}$/),
    retentionDays: z.number().int().min(1).max(3650).default(90),
    replayDays: z.number().int().min(1).max(3650),
    writesEnabled: z.boolean(),
    flowPolicies: z.array(flowPolicy).max(500).optional(),
    observations: z.array(attribution).max(5000).optional(),
    maintenance: z
      .object({
        enabled: z.boolean(),
        intervalHours: z.number().int().min(1).max(168).default(24),
        batchSize: z.number().int().min(1).max(100).default(100),
      })
      .strict()
      .optional(),
  })
  .strict();
export type JournalConfig = z.infer<typeof journalSettings>;
export async function openStore(
  service: DatabaseService,
  config: JournalConfig,
  observations?: () => unknown,
) {
  const db = await service.getClient();
  if (!service.migrations?.skip)
    await db.migrate.latest({
      tableName: 'iacstack_migrations',
      migrationSource: {
        getMigrations: async () => [migration, dispatchMigration, flowMigration],
        getMigrationName: (name: string) => name,
        getMigration: async (name: string) =>
          name === flowMigration
            ? {
                up: async (tx: DB) => {
                  await tx.schema.alterTable(records, (t) => {
                    t.text('flow');
                    t.text('flowReceipt');
                    t.text('recipeReceipt');
                  });
                },
                down: async () => {
                  throw Error('Preserve flow receipts');
                },
              }
            : name === dispatchMigration
              ? {
                  up: async (tx: DB) => {
                    await tx.schema.alterTable(tickets, (t) => t.string('tenant'));
                    await tx.schema.alterTable(records, (t) => t.string('base'));
                    await tx.schema.createTable(pending, (t) => {
                      t.string('request').primary();
                      t.string('tenant').notNullable();
                      t.string('task');
                      t.unique(['tenant', 'task']);
                    });
                    await tx.schema.createTable(paths, (t) => {
                      t.string('key').primary();
                      t.string('request').notNullable().index();
                    });
                    // 001 already reserves physical cluster/namespace/name globally.
                    // Keep those exact keys and child rows across the upgrade.
                  },
                  down: async () => {
                    throw Error('Preserve dispatch and replay history');
                  },
                }
              : {
                  up: async (tx: DB) => {
                    await tx.schema.createTable(tickets, (t) => {
                      t.string('id').primary();
                      t.string('binding').notNullable();
                      t.string('expires').notNullable();
                    });
                    await tx.schema.createTable(records, (t) => {
                      t.string('id').primary();
                      for (const k of [
                        'tenant',
                        'actor',
                        'owner',
                        'boundary',
                        'destination',
                        'mode',
                        'catalog',
                        'item',
                        'version',
                        'digest',
                        'created',
                        'changed',
                        'status',
                        'stamp',
                        'task',
                        'source',
                      ])
                        t.string(k).notNullable();
                      t.string('closed');
                      t.text('proof');
                      t.unique(['tenant', 'task']);
                      t.index(['tenant', 'boundary', 'created', 'id']);
                    });
                    await tx.schema.createTable(children, (t) => {
                      t.string('request').notNullable();
                      t.string('name').notNullable();
                      t.text('dependencies').notNullable();
                      t.string('reservation').unique().notNullable();
                      t.string('digest').notNullable();
                      t.string('status').notNullable();
                      t.string('uid');
                      t.integer('generation');
                      t.primary(['request', 'name']);
                    });
                    await tx.schema.createTable(events, (t) => {
                      t.increments('seq');
                      t.string('request').index();
                      t.string('name');
                      t.string('status');
                      t.string('at');
                      t.string('evidence');
                    });
                  },
                  down: async () => {
                    throw Error('Preserve request history');
                  },
                },
      },
    });
  for (const table of [tickets, records, children, events, pending, paths])
    requireThat(await db.schema.hasTable(table), 503, 'MigrationRequired');
  requireThat(
    (await db.schema.hasTable('iacstack_migrations')) &&
      (
        await db('iacstack_migrations').whereIn('name', [
          migration,
          dispatchMigration,
          flowMigration,
        ])
      ).length === 3,
    503,
    'MigrationRequired',
  );
  requireThat(
    (await db.schema.hasColumn(records, 'flow')) &&
      (await db.schema.hasColumn(records, 'flowReceipt')) &&
      (await db.schema.hasColumn(records, 'recipeReceipt')) &&
      (await db.schema.hasColumn(tickets, 'tenant')) &&
      (await db.schema.hasColumn(records, 'base')),
    503,
    'MigrationRequired',
  );
  return new RequestStore(db, config, observations);
}
type Channel = 'git' | 'kubernetesIntent';
export type Envelope = {
  actor: string;
  owner: string;
  boundary: string;
  destination: string;
  mode: Channel;
  catalog: string;
  item: string;
  version: string;
  digest: string;
  stamp: string;
  source: string;
};
export type Row = Envelope & {
  flow?: string;
  flowReceipt?: string;
  recipeReceipt?: string;
  id: string;
  status: string;
  task: string;
  created: string;
  changed: string;
  proof?: string;
  base?: string;
};
type Child = {
  dependencies: string;
  name: string;
  status: string;
  uid?: string;
  generation?: number;
  digest: string;
};
export function boundary(a: LibraryAccess, id: string) {
  const d = a.config.destinations.find((x) => x.id === id);
  permit(d && a.grant.destinations.includes(id) && a.grant.history);
  return hash([
    a.config.id,
    a.grant.id,
    a.grant.subject,
    a.grant.history.groupUid,
    d.id,
    d.cluster,
    d.namespace,
    d.delivery ?? 'git',
    d.host,
    d.owner,
    d.repository,
    d.branch,
    d.root,
  ]);
}
export function envelope(
  a: LibraryAccess,
  id: string,
  ref: Reference,
  stamp: string,
  source: string,
): Envelope {
  const d = a.config.destinations.find((x) => x.id === id);
  permit(d && a.grant.history?.own);
  return {
    actor: a.user,
    owner: a.grant.subject,
    boundary: boundary(a, id),
    destination: id,
    mode: d.delivery ?? 'git',
    catalog: a.config.id,
    item: ref.kind + '/' + ref.id,
    version: ref.version,
    digest: ref.digest,
    stamp,
    source,
  };
}
export function labGrant(a: Access) {
  const { scope: s, grant, group } = a,
    lab = s.platformLab;
  permit(lab);
  const rule = s.groupGrants?.find(
    (g) => g.subject === group && (!grant.groupGrant || grant.groupGrant === g.id),
  );
  permit(!group || rule);
  const owner = group ?? grant.user;
  return {
    id: hash([
      'IaCStackComposition',
      s.api,
      s.cluster,
      s.namespace,
      s.deployment.namespace,
      lab.capabilitiesUID,
      lab.audience,
      rule?.id,
      owner,
      rule?.uid,
      lab.direct,
      s.catalog,
    ]),
    owner,
    grant: rule?.id ?? 'individual',
    groupUid: rule?.uid,
    own: a.allowed('requests.readOwn'),
    group: !!group && a.allowed('requests.readGroup'),
  };
}
function grants(p: Session) {
  return (p.historyLibraries ?? p.libraries ?? [])
    .flatMap((a) =>
      a.grant.history
        ? a.grant.destinations.map((id) => ({
            id: boundary(a, id),
            owner: a.grant.subject,
            own: !!(a.grant.history?.own && p.verbs?.has('requests.readOwn')),
            group: !!(
              a.grant.history?.group &&
              p.verbs?.has('requests.readGroup') &&
              a.grant.subject.startsWith('group:')
            ),
          }))
        : [],
    )
    .concat(p.access.filter((a) => labActive(a) && a.allowed('observeIntent')).map(labGrant))
    .filter((g) => g.own || g.group);
}
export const hasHistory = (p: Session) => grants(p).length > 0;
const filters = z
  .object({
    group: z.string().max(128).optional(),
    destination: z.string().max(63).optional(),
    mode: z.enum(['git', 'kubernetesIntent']).optional(),
    item: z.string().max(80).optional(),
    status: z.string().max(40).optional(),
    since: z.iso.datetime().optional(),
    until: z.iso.datetime().optional(),
    cursor: z.string().max(512).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export class RequestStore {
  constructor(
    private db: DB,
    readonly config: JournalConfig,
    private readonly imported?: () => unknown,
  ) {}
  // A broken optional host feed must never prevent reading an existing receipt.
  observations() {
    try {
      return journalSettings.shape.observations.safeParse(
        this.imported ? this.imported() : this.config.observations,
      ).data;
    } catch {
      return undefined;
    }
  }
  async independent(actor: string, cluster: string, namespace: string, name: string) {
    const reservation = hash([hash([cluster, namespace]), name]);
    const prior = await this.db(children)
      .join(records, records + '.id', children + '.request')
      .where({ reservation, actor, tenant: this.config.tenant })
      .first();
    permit(!prior);
  }
  async issue(entry: Envelope) {
    permit(this.config.writesEnabled);
    const id = randomUUID();
    await this.db(tickets).insert({
      id,
      tenant: this.config.tenant,
      binding: hash([this.config.tenant, entry]),
      expires: new Date(Date.now() + 900000).toISOString(),
    });
    return id;
  }
  // The task column stays non-null for 001 readers. This sentinel can never
  // be a real task identifier. Only the dispatch table can claim a new order.
  async register(
    entry: Envelope,
    id: string,
    files: { name: string; content: string; path: string }[],
    physical: string,
    repository?: string,
    base?: string,
    flow?: FlowRecord,
  ) {
    permit(this.config.writesEnabled);
    const task = 'pending:' + id;
    const tenant = this.config.tenant,
      created = now();
    const ticket = await this.db(tickets).where({ id, tenant }).first();
    requireThat(ticket && ticket.binding === hash([tenant, entry]) && ticket.expires > created);
    const existing = () =>
      this.db(records)
        .where({ id, tenant, actor: entry.actor, boundary: entry.boundary, stamp: entry.stamp })
        .first();
    try {
      await this.db.transaction(async (tx) => {
        const validTicket = await tx(tickets)
          .where({ id, tenant, binding: hash([tenant, entry]) })
          .where('expires', '>', now())
          .first();
        requireThat(validTicket);
        await tx(pending).insert({ tenant, request: id });
        if (repository)
          await tx(paths).insert(
            files.map((f) => ({ request: id, key: hash([repository, f.path]) })),
          );
        await tx(records).insert({
          ...entry,
          base: base ?? null,
          ...(flow ? { flow: JSON.stringify(flow) } : {}),
          tenant,
          id,
          task,
          status: 'registered',
          created,
          changed: created,
        });
        await tx(children).insert(
          files.map((f) => ({
            request: id,
            name: f.name,
            digest: sha256(f.content),
            dependencies: JSON.stringify(
              (parse(f.content).spec.dependsOn ?? []).map((d: { name: string }) => d.name),
            ),
            status: 'unsent',
            reservation: hash([physical, f.name]),
          })),
        );
        await tx(events).insert({ request: id, status: 'registered', at: created });
      });
    } catch (e) {
      if (await existing()) return false;
      if (
        [
          'ERR_SQLITE_ERROR',
          '23505',
          'SQLITE_CONSTRAINT_UNIQUE',
          'SQLITE_CONSTRAINT_PRIMARYKEY',
        ].includes((e as { code: string }).code)
      )
        requireThat(false);
      throw e;
    }
    return true;
  }
  // One durable fence precedes the network call. A timeout cannot recreate it.
  async claimFlow(id: string, entry: Envelope) {
    const tenant = this.config.tenant,
      at = now();
    permit(this.config.writesEnabled);
    await this.db.transaction(async (tx) => {
      requireThat(
        (await tx(pending).where({ tenant, request: id }).whereNull('task').delete()) === 1,
      );
      requireThat(
        await tx(tickets)
          .where({ tenant, id, binding: hash([tenant, entry]) })
          .where('expires', '>', at)
          .first(),
      );
      requireThat(
        (await tx(records)
          .where({ id, tenant, status: 'registered', stamp: entry.stamp })
          .whereNotNull('flow')
          .update({ status: 'uncertain', changed: at })) === 1,
      );
      await tx(events).insert({ request: id, status: 'uncertain', at });
    });
  }
  async identifyFlow(id: string, task: string) {
    const tenant = this.config.tenant,
      at = now();
    await this.db.transaction(async (tx) => {
      requireThat(
        (await tx(records)
          .where({ tenant, id, task: 'pending:' + id, status: 'uncertain' })
          .whereNotNull('flow')
          .update({ task, status: 'queued', changed: at })) === 1,
      );
      await tx(events).insert({ request: id, status: 'queued', at });
    });
  }
  async progressFlow(row: Row, status: string, receipt?: FlowReceipt) {
    const at = now();
    if (status === row.status) return;
    await this.db.transaction(async (tx) => {
      const changed = await tx(records)
        .where({ id: row.id, tenant: this.config.tenant, task: row.task, status: row.status })
        .whereNotNull('flow')
        .whereNull('flowReceipt')
        .update({
          status,
          changed: at,
          ...(receipt ? { flowReceipt: JSON.stringify(receipt) } : {}),
        });
      if (changed) await tx(events).insert({ request: row.id, status, at });
    });
  }
  async bind(entry: Envelope, id: string, task: string, worker: boolean) {
    permit(this.config.writesEnabled && /^[a-zA-Z0-9_-]{1,128}$/.test(task));
    const tenant = this.config.tenant;
    return this.db.transaction(async (tx) => {
      const target = {
        tenant,
        id,
        actor: entry.actor,
        stamp: entry.stamp,
        boundary: entry.boundary,
        source: entry.source,
      };
      const claimed = await tx(pending)
        .where({ tenant, request: id })
        .where(function () {
          this.whereNull('task').orWhere({ task });
        })
        .update({ task });
      if (!claimed) {
        // A duplicate task delivery can only read a matching completed claim.
        const prior = await tx(records)
          .where({ ...target, task })
          .first();
        requireThat(prior);
        return false;
      }
      requireThat(
        await tx(tickets)
          .where({ tenant, id, binding: hash([tenant, entry]) })
          .where('expires', '>', now())
          .first(),
      );
      const at = now();
      const status = worker ? 'received' : 'queued';
      const changed = await tx(records)
        .where(target)
        .whereNull('flow')
        .whereIn('status', ['registered', 'queued'])
        .whereIn('task', ['pending:' + id, task])
        .update({ task, status, changed: at });
      requireThat(changed === 1);
      if (worker) await tx(pending).where({ tenant, request: id, task }).delete();
      if (worker || !(await tx(events).where({ request: id, status }).first()))
        await tx(events).insert({ request: id, status, at });
      return true;
    });
  }
  async record(
    id: string,
    status: string,
    opts: {
      name?: string;
      uid?: string;
      generation?: number;
      proof?: Evidence;
      recipe?: FlowReceipt;
      expected?: string;
      evidence?: string;
      terminal?: boolean;
    } = {},
  ) {
    const at = now();
    await this.db.transaction(async (tx) => {
      const res = await tx(records)
        .where({
          id,
          tenant: this.config.tenant,
          ...(!opts.name && opts.expected ? { status: opts.expected } : {}),
        })
        .update({
          changed: at,
          ...(!opts.name ? { status } : {}),
          ...(opts.terminal ? { closed: at } : {}),
          ...(opts.recipe ? { recipeReceipt: JSON.stringify(opts.recipe) } : {}),
          ...(opts.proof ? { proof: JSON.stringify(opts.proof) } : {}),
        });
      requireThat(res === 1);
      if (opts.name)
        requireThat(
          (await tx(children)
            .where({
              request: id,
              name: opts.name,
              ...(opts.expected ? { status: opts.expected } : {}),
            })
            .update({
              status,
              ...(opts.uid ? { uid: opts.uid, generation: opts.generation } : {}),
            })) === 1,
        );
      await tx(events).insert({
        request: id,
        status,
        at,
        name: opts.name ?? null,
        evidence: opts.evidence ?? null,
      });
    });
  }
  async list(p: Session, raw: unknown) {
    const { cursor, ...f } = filters.parse(raw),
      rights = grants(p);
    const ids = rights
      .filter((g) => (f.group ? g.group && g.owner === f.group : g.own))
      .map((g) => g.id);
    permit(ids.length || (!f.group && rights.length));
    const q = this.db(records).where({ tenant: this.config.tenant }).whereIn('boundary', ids);
    if (!f.group) q.where({ actor: p.user });
    for (const key of ['destination', 'mode', 'item', 'status'] as const)
      if (f[key]) q.where(key, f[key]!);
    if (f.since) q.where('created', '>=', f.since);
    if (f.until) q.where('created', '<=', f.until);
    const key = hash([p.user, this.config.tenant, rights, f]);
    const count = await q.clone().count({ total: 'id' }).first();
    if (cursor) {
      const id = z.uuid().parse(cursor.slice(0, 36));
      valid(hash([key, id]) === cursor.slice(36));
      const last = await q.clone().where({ id }).first();
      permit(last);
      q.andWhere(function () {
        this.where('created', '<', last.created).orWhere(function () {
          this.where('created', last.created).andWhere('id', '<', id);
        });
      });
    }
    const rows = await q
      .select(
        'id',
        'owner',
        'item',
        'version',
        'destination',
        'mode',
        'created',
        'changed',
        'status',
      )
      .orderBy('created', 'desc')
      .orderBy('id', 'desc')
      .limit(f.limit + 1);
    const items = rows.slice(0, f.limit),
      last = items.at(-1)?.id;
    const progress = await this.db(children)
      .whereIn(
        'request',
        items.map((i) => i.id),
      )
      .select('request', 'name', 'status');
    return {
      items: items.map((i) => ({
        ...i,
        children: progress
          .filter((n) => n.request === i.id)
          .map((n) => ({ name: n.name, status: i.mode === 'git' ? i.status : n.status })),
      })),
      total: Number(count?.total ?? 0),
      groups: [...new Set(rights.filter((g) => g.group).map((g) => g.owner))],
      cursor: rows.length > f.limit ? last + hash([key, last]) : undefined,
    };
  }
  async lookup(p: Session, id: string) {
    const rights = grants(p);
    const shared = rights.filter((g) => g.group).map((g) => g.id);
    const own = rights.filter((g) => g.own).map((g) => g.id);
    requireThat(shared.length || own.length, 404, 'NotFound');
    const row: Row = await this.db(records)
      .where({ tenant: this.config.tenant, id })
      .where(function () {
        this.whereIn('boundary', shared).orWhere(function () {
          this.where({ actor: p.user }).whereIn('boundary', own);
        });
      })
      .first();
    requireThat(row, 404, 'NotFound');
    const nodes: Child[] = await this.db(children)
      .where({ request: id })
      .select('name', 'status', 'uid', 'generation', 'digest', 'dependencies');
    return { row, nodes };
  }
  async timeline(p: Session, id: string, before?: number) {
    await this.lookup(p, id);
    const query = this.db(events).where({ request: id });
    // Leave the first page unbounded. A valid JS cursor may exceed PostgreSQL's
    // integer column, so widen the bound parameter while keeping seq indexable.
    if (before !== undefined) query.where('seq', '<', this.db.raw('cast(? as bigint)', [before]));
    return query.select('seq', 'at', 'name', 'status').orderBy('seq', 'desc').limit(50);
  }
  // Host recovery only. A trusted operator must first verify the queue and
  // external audit trail. Never close a worker claim on a timeout or a GET.
  async closeUndispatched(id: string, proofDigest: string) {
    permit(this.config.writesEnabled && /^[a-f0-9]{64}$/.test(proofDigest));
    const tenant = this.config.tenant,
      at = now();
    await this.db.transaction(async (tx) => {
      // Same lock order as bind. Deleting the pending fence first is atomic
      // with the closure, outstanding workers can no longer acquire it.
      requireThat((await tx(pending).where({ tenant, request: id }).delete()) === 1);
      requireThat(
        (await tx(records)
          .where({ id, tenant })
          .whereIn('status', ['registered', 'queued'])
          .whereNull('closed')
          .update({ status: 'refused', changed: at, closed: at })) === 1,
      );
      requireThat(
        !(await tx(children).where({ request: id }).whereNot('status', 'unsent').first()),
      );
      await tx(events).insert({ request: id, status: 'refused', at, evidence: proofDigest });
      // Retain replay protection, attribution and timeline. Release only the
      // unused physical claims so a new preview can target the same resources.
      const names = await tx(children).where({ request: id }).select('name');
      for (const { name } of names)
        await tx(children)
          .where({ request: id, name })
          .update({
            status: 'refused',
            reservation: hash(['unused', id, name]),
          });
      await tx(paths).where({ request: id }).delete();
    });
  }
  // Call only from host maintenance, never a public mutation.
  async purge() {
    const cutoff = new Date(
      Date.now() - 86400000 * Math.max(this.config.retentionDays, this.config.replayDays),
    ).toISOString();
    return this.db.transaction(async (tx) => {
      const ids = (
        await tx(records)
          .where({ tenant: this.config.tenant })
          .where('closed', '<', cutoff)
          .where('status', 'refused')
          .limit(this.config.maintenance?.batchSize ?? 100)
          .select('id')
      ).map((r) => r.id);
      for (const t of [events, children, paths, pending])
        await tx(t).whereIn('request', ids).delete();
      const tenant = this.config.tenant;
      await tx(records).where({ tenant, status: 'refused' }).whereIn('id', ids).delete();
      const expired = await tx(tickets)
        .where({ tenant })
        .where('expires', '<', cutoff)
        .whereNotIn('id', tx(records).select('id'))
        .select('id')
        .limit(this.config.maintenance?.batchSize ?? 100);
      await tx(tickets)
        .where({ tenant })
        .whereIn(
          'id',
          expired.map((x) => x.id),
        )
        .delete();
      return { closed: ids.length, tickets: expired.length };
    });
  }
}
