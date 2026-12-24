import { labConfig } from '../demo/lab';
import { manifests } from '../plugins/backend/src/gitops';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = join(process.env.IACSTACK_LAB!, 'intent');
mkdirSync(dir, { recursive: true });
const scope = labConfig()[0];
for (const product of ['instance', 'environment'] as const) {
  for (const f of manifests(scope, product, {
    name: product === 'instance' ? 'ledger' : 'atlas',
    environment: 'sandbox',
    size: 'small',
  }))
    writeFileSync(join(dir, f.name + '.json'), f.content);
}
