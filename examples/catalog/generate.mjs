// Example records only. Replace both sample Git commits after review.
import { stringify } from 'yaml';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = dirname(fileURLToPath(import.meta.url));
const meta = (id, title, description, technology) => ({
  title,
  description,
  category: 'compute',
  technology,
  domain: 'payments',
  owner: 'platform',
  tags: ['linux'],
  id,
  version: 'v1',
  apiVersion: 'portal.iacstack.io/v1alpha2',
});
const schema = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const entries = [],
  bindings = [];
const binding = (id, workflow) => ({
  repository: 'https://github.com/example/modules',
  path: 'modules/' + id,
  revision: 'a'.repeat(40),
  workflow,
  release: '1.0.0',
});
const add = (def, requires) => {
  const { schema, shared, stacks, source, apiVersion, ...m } = def;
  const text = stringify(def, { lineWidth: 0 });
  const digest = createHash('sha256').update(text).digest('hex');
  entries.push({ ...m, digest, commit: 'b'.repeat(40), deprecated: false, requires });
  if (source) bindings.push(source);
  const folder = dir + '/' + (source ? 'offerings' : 'blueprints') + '/' + m.id;
  mkdirSync(folder, { recursive: true });
  writeFileSync(folder + '/v1.yaml', text);
  return { kind: m.kind, id: m.id, version: m.version, digest };
};
const host = { type: 'string', pattern: '^[a-z][a-z0-9-]+$' };
const vm = add({
  ...meta('ec2-linux', 'Linux EC2', 'Linux compute with an approved disk size', 'opentofu'),
  kind: 'Offering',
  source: binding('ec2-linux', 'linux-plan'),
  schema: schema(
    {
      instance_type: { type: 'string', enum: ['small', 'medium'], default: 'small' },
      disk_size: { type: 'integer', default: 16, minimum: 8, maximum: 128 },
      hostname: host,
      backups: { type: 'boolean', default: false },
    },
    ['hostname'],
  ),
});
const agents = add({
  ...meta(
    'security-agents',
    'Security agents',
    'Install the selected Linux security agent',
    'ansible',
  ),
  kind: 'Offering',
  source: binding('security-agents', 'install-agent'),
  schema: schema(
    {
      agent_type: { type: 'string', enum: ['audit', 'inventory'] },
      version: { type: 'integer', default: 0, minimum: 0, maximum: 9 },
      credentials_ref: { type: 'string', enum: ['linux-agent#config'] },
    },
    ['agent_type'],
  ),
});
const web = add({
  ...meta('nginx', 'NGINX', 'Configure a named virtual host', 'ansible'),
  kind: 'Offering',
  source: binding('nginx', 'configure-web'),
  schema: schema(
    {
      port: { type: 'integer', default: 8080, minimum: 80, maximum: 65535 },
      server_name: { ...host },
    },
    ['server_name'],
  ),
});
add(
  {
    ...meta(
      'linux-web-server',
      'Linux Web Server',
      'Provision Linux, install security agents and configure NGINX',
      'composite',
    ),
    kind: 'GoldenPath',
    shared: schema({ hostname: { type: 'string', title: 'Server name', pattern: host.pattern } }, [
      'hostname',
    ]),
    stacks: [
      {
        name: 'compute',
        offering: vm,
        dependsOn: [],
        parameters: {
          instance_type: { expose: true },
          disk_size: { fixed: 32 },
          hostname: { shared: 'hostname' },
          backups: { useDefault: true },
        },
      },
      {
        name: 'agents',
        offering: agents,
        dependsOn: ['compute'],
        parameters: {
          agent_type: { fixed: 'audit' },
          version: { expose: true },
          credentials_ref: { fixed: 'linux-agent#config' },
        },
      },
      {
        name: 'nginx',
        offering: web,
        dependsOn: ['agents'],
        parameters: { port: { expose: true }, server_name: { shared: 'hostname' } },
      },
    ],
  },
  [vm, agents, web].map((p) => ({ ...p })),
);
writeFileSync(
  dir + '/registry.yaml',
  stringify(
    {
      entries,
      bindings,
      secretRefs: [
        {
          offering: 'security-agents',
          version: 'v1',
          workflow: 'install-agent',
          field: 'credentials_ref',
          references: ['linux-agent#config'],
        },
      ],
    },
    { lineWidth: 0 },
  ),
);
