import { EntityContentBlueprint } from '@backstage/plugin-catalog-react/alpha';
import { useEntity } from '@backstage/plugin-catalog-react';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { Infrastructure } from './Infrastructure.js';

export function EntityInfrastructure() {
  const { entity } = useEntity();
  return <Infrastructure entity={stringifyEntityRef(entity)} />;
}
export const content = EntityContentBlueprint.make({
  params: {
    path: '/infrastructure',
    title: 'Infrastructure',
    filter: (e) => ['system', 'component', 'domain', 'group'].includes(e.kind.toLowerCase()),
    loader: async () => <EntityInfrastructure />,
  },
});
