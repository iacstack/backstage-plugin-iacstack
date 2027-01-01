import { useEffect, useRef, useState } from 'react';
import { CatalogIcon } from './CatalogArt.js';
import { useLanguage } from './language.js';

type Node = {
  name: string;
  label: string;
  meta: Parameters<typeof CatalogIcon>[0]['meta'] & { title: string };
  inputs: { key: string; from?: string; source?: string; binding?: string }[];
  outputs: string[];
  dependsOn: string[];
};

function connections(canvas: HTMLElement) {
  const box = canvas.getBoundingClientRect();
  const ports = new Map(
    Array.from(canvas.querySelectorAll<HTMLElement>('[data-port]'), (p) => [
      p.dataset.port,
      p.getBoundingClientRect(),
    ]),
  );
  return Array.from(canvas.querySelectorAll<HTMLElement>('[data-from]')).flatMap((el) => {
    const start = ports.get(el.dataset.from);
    if (!start) return [];
    const end = el.getBoundingClientRect();
    const x = start.right - box.left,
      y = start.top + start.height / 2 - box.top;
    const a = end.left - box.left,
      b = end.top + end.height / 2 - box.top;
    const mid = (a + x) / 2;
    // Long or backwards links run above the intervening cards.
    const line =
      a > x && a - x < 160
        ? 'C' + mid + ' ' + y + ' ' + mid + ' ' + b + ' ' + a + ' ' + b
        : 'H' + (x + 13) + ' V12 H' + (a - 13) + ' V' + b + ' H' + a;
    return [
      {
        path: 'M' + x + ' ' + y + ' ' + line + ' m-7 -4 7 4 -7 4',
        dependency: el.hasAttribute('data-dependency'),
      },
    ];
  });
}

export function Flow({
  nodes,
  selected,
  choose,
}: {
  nodes: Node[];
  selected: number;
  choose: (i: number) => void;
}) {
  const { t } = useLanguage();
  const canvas = useRef<HTMLDivElement>(null);
  const [lines, draw] = useState<ReturnType<typeof connections>>([]);
  useEffect(() => {
    const root = canvas.current!;
    const resize = new ResizeObserver(() => draw(connections(root)));
    resize.observe(root);
    root.querySelectorAll('button').forEach((el) => resize.observe(el));
    return () => resize.disconnect();
  }, [nodes, selected]);
  const count = lines.length;
  return (
    <section className="of-map">
      <h4>
        <span>{t('Dependency flow')}</span>{' '}
        <small>
          {count} {count === 1 ? t('connection') : t('connections')}
        </small>
      </h4>
      <div className="of-viewport">
        <div className="of-graph" ref={canvas} aria-label={t('Stack dependencies')}>
          <svg aria-hidden="true">
            {lines.map(({ path, dependency }, i) => (
              <path key={i} d={path} strokeDasharray={dependency ? '5 4' : undefined} />
            ))}
          </svg>
          {nodes.map((n, i) => {
            const needs = n.dependsOn.filter((d) => !n.inputs.some((p) => p.source === d));
            return (
              <button
                key={n.name}
                aria-pressed={selected === i}
                className={selected === i ? 'selected' : ''}
                onClick={() => choose(i)}
              >
                <span className="of-node-title" data-port={n.name}>
                  <CatalogIcon meta={n.meta} />
                  <span>
                    <strong>{n.meta.title}</strong>
                    <small>
                      {n.label} · {n.name}
                    </small>
                  </span>
                </span>
                <span className="of-ports">
                  {(n.inputs.length > 0 || needs.length > 0) && (
                    <span>
                      <small>{t('Inputs')}</small>
                      {needs.map((d) => (
                        <span key={d} data-from={d} data-dependency="">
                          {t('After')} {d}
                        </span>
                      ))}
                      {n.inputs.map((p) => (
                        <span key={p.key} data-from={p.from} title={p.from}>
                          {p.from ? (
                            <>
                              {p.from} → {n.name}.{p.key}
                              <span className="of-kind">{t('Dynamic')}</span>
                            </>
                          ) : (
                            <>
                              {p.key}
                              <span className="of-kind">{p.binding}</span>
                            </>
                          )}
                        </span>
                      ))}
                    </span>
                  )}
                  {!!n.outputs.length && (
                    <span className="of-out">
                      <small>{t('Outputs')}</small>
                      {n.outputs.map((o) => (
                        <span key={o} data-port={n.name + '.' + o}>
                          {o}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
