// Location driver for isolated browser fixtures that render views without the Backstage app.
import { useSyncExternalStore, type ReactNode } from 'react';
import { NavigationProvider } from '../plugins/frontend/dist/navigation.js';

const subscribe = (listener: () => void) => {
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
};
export function LabNavigation({ children }: { children: ReactNode }) {
  const { search, hash } = new URL(useSyncExternalStore(subscribe, () => location.href));
  return (
    <NavigationProvider
      value={{
        search,
        hash,
        Link: (props) => <a {...props} />,
        navigate(to, options) {
          if (options?.replace) history.replaceState(null, '', to);
          else history.pushState(null, '', to);
          dispatchEvent(new PopStateEvent('popstate'));
        },
        task: ({ taskId }) => '/create/tasks/' + encodeURIComponent(taskId),
        template: ({ namespace, templateName }) =>
          '/create/templates/' + namespace + '/' + templateName,
      }}
    >
      {children}
    </NavigationProvider>
  );
}
