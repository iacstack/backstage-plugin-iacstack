import {
  createFrontendPlugin,
  PageBlueprint,
  createRouteRef,
  discoveryApiRef,
  appLanguageApiRef,
  configApiRef,
  storageApiRef,
  appThemeApiRef,
  fetchApiRef,
  useApi,
  useAppLocation,
  useAppNavigate,
} from '@backstage/frontend-plugin-api';
import { EntityContentBlueprint } from '@backstage/plugin-catalog-react/alpha';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { Layers3 } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { Portal } from './Portal.js';
import './style.css';

export function Infrastructure({ entity }: { entity?: string }) {
  const { search, hash } = useAppLocation();
  const navigate = useAppNavigate();
  const params = new URLSearchParams(search);
  const discovery = useApi(discoveryApiRef),
    api = useApi(fetchApiRef);
  const hostLanguage = useApi(appLanguageApiRef).getLanguage().language;
  const config = useApi(configApiRef);
  const hostTheme = useApi(appThemeApiRef);
  const storage = useApi(storageApiRef);
  const store = useMemo(() => storage.forBucket('iacstack'), [storage]);
  const active = hostTheme.getInstalledThemes().find((v) => v.id === hostTheme.getActiveThemeId());
  const inherit = config.getOptionalBoolean('iacstack.presentation.inheritTheme');
  const call = useCallback(
    async (path: string, body?: unknown, signal?: AbortSignal) => {
      const task = path === 'golden/task';
      const url = await discovery.getBaseUrl(task ? 'scaffolder' : 'iacstack');
      const res = await api.fetch(
        task ? url + '/v2/tasks' : url + '/v1/' + path,
        body
          ? {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(!task ? { 'X-Iacstack-Action': 'confirm' } : {}),
              },
              body: JSON.stringify(body),
            }
          : { signal },
      );
      if (!res.ok) {
        const errors: Record<number, string> = {
          400: 'Check the submitted fields.',
          401: 'Sign in again.',
          403: 'Permission denied.',
          404: 'Record or evidence unavailable.',
          409: 'The snapshot changed. Refresh and review again.',
          413: 'Evidence exceeds the 256 KiB limit. No partial artifact is shown.',
          422: 'Capability unavailable for this definition.',
          429: 'Rate limit reached. Wait before refreshing.',
        };
        const header = res.headers.get('Retry-After');
        const delay = header
          ? /^\d+$/.test(header)
            ? Number(header) * 1000
            : Date.parse(header) - Date.now()
          : 0;
        throw Object.assign(
          new Error(
            errors[res.status] ??
              'Service unavailable. Check existing records before submitting again.',
          ),
          {
            status: res.status,
            retryAfter: Number.isFinite(delay) ? Math.max(0, Math.min(delay, 2147483647)) : 0,
          },
        );
      }
      return res.json();
    },
    [discovery, api],
  );
  const values = params.getAll('area');
  const area = entity || !values.length ? 'operations' : values.length === 1 ? values[0] : '';
  return (
    <Portal
      key={area + ':' + (entity ?? '')}
      settings={{
        store,
        hostLanguage,
        terms: config.getOptional('iacstack.presentation.capability'),
        defaultTheme:
          inherit && active?.variant === 'dark'
            ? 'Dark'
            : inherit && active?.variant === 'light'
              ? 'Light'
              : 'Blue',
      }}
      call={call}
      entity={entity}
      area={area}
      explicit={!!entity || values.length > 0}
      navigate={(next) => {
        const query = new URLSearchParams(params);
        query.set('area', next);
        query.delete('request');
        navigate('?' + query.toString() + hash);
      }}
    />
  );
}
export function EntityInfrastructure() {
  const { entity } = useEntity();
  return <Infrastructure entity={stringifyEntityRef(entity)} />;
}
const root = createRouteRef();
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
const content = EntityContentBlueprint.make({
  params: {
    path: '/infrastructure',
    title: 'Infrastructure',
    filter: (e) => ['system', 'component', 'domain', 'group'].includes(e.kind.toLowerCase()),
    loader: async () => <EntityInfrastructure />,
  },
});
export default createFrontendPlugin({
  pluginId: 'iacstack',
  routes: { root },
  extensions: [page, content],
});
