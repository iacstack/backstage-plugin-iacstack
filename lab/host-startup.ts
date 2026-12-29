// Run after npm run build. Both lab hosts load the compiled package exports.
import { startLab } from '../demo/lab';
import { settings } from '../plugins/backend/src/access';
import { trustedActions } from './trusted-actions';

async function main() {
  const scopes = settings.parse([
    {
      cluster: 'local',
      namespace: 'sandbox',
      team: 'alpha',
      environment: 'test',
      entities: [],
      api: 'https://cluster.invalid',
      deployment: { namespace: 'platform', name: 'controller', version: 'v0.8.5' },
      grants: [],
    },
  ]);
  const portal = await startLab(scopes);
  try {
    const actions = await trustedActions(scopes, {});
    await actions.stop();
  } finally {
    await portal.stop();
  }
  console.log('PASS portal and Scaffolder lab startup');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
