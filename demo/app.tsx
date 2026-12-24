import { createRoot } from 'react-dom/client';
import { createApp } from '@backstage/frontend-defaults';
import { ConfigReader } from '@backstage/config';
import '@backstage/ui/css/styles.css';
import plugin from '../plugins/frontend/src';
const app = createApp({
  features: [plugin],
  advanced: {
    configLoader: async () => ({
      config: new ConfigReader({
        app: { title: 'IaC Stack Lab', baseUrl: location.origin },
        backend: { baseUrl: location.origin },
      }),
    }),
  },
});
createRoot(document.getElementById('root')!).render(app.createRoot());
