import { createContext, useContext, type ComponentType, type ReactNode } from 'react';
import { useLanguage } from './language.js';
import type { Area } from './model.js';

type Destination = { area: Area } | { home: true } | { request: string } | { proposal: string };
type LinkTarget = Destination | { task: string } | { template: string };

export type Navigation = {
  search: string;
  hash: string;
  // Only an entity view needs to leave its current path to reach the plugin page.
  entity?: boolean;
  root?: () => string;
  task?: (params: { taskId: string }) => string;
  template?: (params: { namespace: string; templateName: string }) => string;
  navigate: (to: string, options?: { replace: boolean }) => void;
  Link: ComponentType<{ href: string; children: ReactNode }>;
};

const context = createContext<Navigation | undefined>(undefined);
export const NavigationProvider = context.Provider;
export function useNavigation() {
  const navigation = useContext(context);
  if (!navigation) throw new Error('IaC Stack requires host navigation');
  return navigation;
}

export function pageTarget(location: Pick<Navigation, 'search' | 'hash'>, target: Destination) {
  const query = new URLSearchParams(location.search);
  if ('home' in target) {
    query.delete('area');
    query.delete('request');
  } else if ('area' in target) {
    query.set('area', target.area);
    query.delete('request');
  } else if ('request' in target) {
    query.set('area', 'myRequests');
    query.delete('proposal');
    if (target.request) query.set('request', target.request);
    else query.delete('request');
  } else {
    query.set('proposal', target.proposal);
  }
  return '?' + query.toString() + location.hash;
}

const taskId = /^[a-zA-Z0-9_-]{1,128}$/;
export function proposalId(search: string) {
  const ids = new URLSearchParams(search).getAll('proposal');
  return ids.length === 1 && taskId.test(ids[0]) ? ids[0] : undefined;
}

// Trace responses contain a verified legacy path. Only consume its opaque ID.
export function traceTask(path: string) {
  return /^\/create\/tasks\/([a-zA-Z0-9_-]{1,128})$/.exec(path)?.[1];
}

export function linkTarget(nav: Navigation, target: LinkTarget) {
  if ('task' in target)
    return taskId.test(target.task) ? nav.task?.({ taskId: target.task }) : undefined;
  if ('template' in target)
    return /^[a-z0-9_-]+$/.test(target.template)
      ? nav.template?.({ namespace: 'default', templateName: 'iacstack-' + target.template })
      : undefined;
  const path = nav.entity ? nav.root?.() : '';
  if (path === undefined) return undefined;
  return path + pageTarget(nav, target);
}

export function HostLink({ to, children }: { to: LinkTarget; children: ReactNode }) {
  const nav = useNavigation();
  const { t } = useLanguage();
  const href = linkTarget(nav, to);
  if (!href)
    return (
      <span role="status">
        {children} · {t('Link unavailable. Ask the platform team to check the host route.')}
      </span>
    );
  return <nav.Link href={href}>{children}</nav.Link>;
}
