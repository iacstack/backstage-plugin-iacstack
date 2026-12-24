import assert from 'node:assert/strict';
import { exercise } from './propose';
import { transport } from './scm-transport';
import { manifests } from '../plugins/backend/src/gitops';
import { labConfig } from '../demo/lab';

async function run() {
  const revision = 'fb0aeeae07c927a66f3c948d83dcf71e348a285d';
  const net = transport('iacstack/backstage-plugin-iacstack', 'lab-gitops-v1', revision);
  try {
    const scope = labConfig()[0];
    Object.assign(scope.catalog!, {
      module: 'https://github.com/iacstack/backstage-plugin-iacstack',
      revision,
    });
    for (const product of ['instance', 'environment'] as const) {
      await exercise('simulated-transport-only', product);
      const expected = manifests(scope, product, {
        name: product === 'instance' ? 'lab-solo' : 'lab-composite',
        size: 'small',
        environment: 'sandbox',
      });
      const files = net.receipts.at(-1)!.files;
      assert.equal(files.length, expected.length);
      for (const file of files)
        assert.equal(file.content, expected.find((f) => f.path === file.path)?.content);
      console.log(
        'PASS registered template, simulated GitHub, beta refused, alpha authorized',
        product,
        files.length,
      );
    }
    assert.equal(net.receipts.length, 2);
  } finally {
    net.stop();
  }
}
run().catch(() => {
  console.error('Legacy proposal check failed');
  process.exitCode = 1;
});
