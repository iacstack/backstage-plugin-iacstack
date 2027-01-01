import { createFrontendPlugin, PageBlueprint } from '@backstage/frontend-plugin-api';
import { Layers3 } from 'lucide-react';
import { Infrastructure, root, externalRoutes } from './Infrastructure.js';
import { content } from './CatalogIntegration.js';

export { Infrastructure };
export { EntityInfrastructure } from './CatalogIntegration.js';

const page = PageBlueprint.make({
  params: {
    path: '/iacstack',
    title: 'IaC Stack',
    icon: <Layers3 />,
    routeRef: root,
    noHeader: true,
    loader: async () => <Infrastructure />,
  },
});
export default createFrontendPlugin({
  pluginId: 'iacstack',
  routes: { root },
  externalRoutes,
  extensions: [page, content],
});
