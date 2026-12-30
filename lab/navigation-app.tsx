import { createRoot } from 'react-dom/client';
import { createApp } from '@backstage/frontend-defaults';
import {
  createFrontendPlugin,
  createRouteRef,
  PageBlueprint,
} from '@backstage/frontend-plugin-api';
import { ConfigReader } from '@backstage/config';
import plugin from '@iacstack/backstage-plugin-iacstack';
import catalog from '@backstage/plugin-catalog/alpha';
const ongoingTask = createRouteRef({ params: ['taskId'] });
const selectedTemplate = createRouteRef({ params: ['namespace', 'templateName'] });
const routes = createFrontendPlugin({
  pluginId: 'scaffolder',
  routes: { ongoingTask, selectedTemplate },
  extensions: [
    PageBlueprint.make({
      name: 'run',
      params: {
        path: '/work/runs/:taskId',
        routeRef: ongoingTask,
        loader: async () => <h1>Run destination</h1>,
      },
    }),
    PageBlueprint.make({
      name: 'start',
      params: {
        path: '/work/start/:namespace/:templateName',
        routeRef: selectedTemplate,
        loader: async () => <h1>Template destination</h1>,
      },
    }),
  ],
});
const app = createApp({
  features: [catalog, plugin, ...(location.search.includes('unbound') ? [] : [routes])],
  advanced: {
    configLoader: async () => ({
      config: new ConfigReader({
        app: {
          title: 'Navigation lab',
          baseUrl: location.origin + '/developer',
          extensions: [{ 'page:iacstack': { config: { path: '/platform' } } }],
        },
        backend: { baseUrl: location.origin },
      }),
    }),
  },
});
createRoot(document.getElementById('root')).render(app.createRoot());
