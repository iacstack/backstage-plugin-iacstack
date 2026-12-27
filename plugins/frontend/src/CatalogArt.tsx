import { Boxes, Database, Network, Server, SquareTerminal } from 'lucide-react';

// Visual hints use catalog metadata only. Any unrecognized technology gets the generic stack.
type Hints = { technology?: string; category?: string; tags?: string[] };
function artwork(meta: Hints) {
  const tags = [meta.category, meta.technology, ...(meta.tags ?? [])].join(' ');
  if (/storage|database|data-store|sql/i.test(tags)) return 'data';
  if (/cluster|kubernetes|network/i.test(tags)) return 'network';
  if (/configuration|ansible|script/i.test(tags)) return 'terminal';
  if (/compute|server/i.test(tags)) return 'compute';
  return 'stack';
}
export function CatalogIcon({ meta }: { meta: Hints }) {
  const kind = artwork(meta);
  const Icon = {
    data: Database,
    network: Network,
    compute: Server,
    terminal: SquareTerminal,
    stack: Boxes,
  }[kind];
  return (
    <span className={'of-icon of-' + kind}>
      <Icon aria-hidden="true" />
    </span>
  );
}
function Cube({
  x,
  y,
  width: w = 12,
  height: h = 11,
  server = false,
}: {
  x: number;
  y: number;
  width?: number;
  height?: number;
  server?: boolean;
}) {
  const z = w * 0.43;
  return (
    <g
      transform={'translate(' + x + ' ' + y + ')'}
      stroke="var(--edge)"
      strokeWidth=".85"
      strokeLinejoin="round"
    >
      <path d={`M${-w} 0 0 ${z} ${w} 0v${h}L0 ${z + h} ${-w} ${h}Z`} fill="var(--edge)" />
      <path d={`M${-w} 0 0 ${z}v${h}L${-w} ${h}Z`} fill={server ? 'var(--pale)' : 'var(--face)'} />
      <path d={`M${-w} 0 0 ${-z} ${w} 0 0 ${z}Z`} fill="var(--pale)" />
      <path d={`M${-w + 3} 0 0 ${z - 1} ${w - 3} 0`} stroke="white" fill="none" />
      {server && (
        <g transform="translate(-33 7) skewY(23)" stroke="none" fill="var(--edge)">
          <rect y="-1.5" width="15" height="3" rx="1.5" />
          <circle cx="23" r="1.6" />
          <circle cx="28" r="1.6" fill="#00b8a3" />
        </g>
      )}
    </g>
  );
}
export function CatalogArt({ meta }: { meta: Hints }) {
  const kind = artwork(meta);
  return (
    <div className={'of-art of-' + kind} aria-hidden="true">
      <svg viewBox="0 0 388 110">
        {[1, -1].map((side) => (
          <g
            key={side}
            transform={'translate(194 55) scale(' + side + ' 1)'}
            stroke="var(--face)"
            fill="none"
          >
            <path
              opacity=".55"
              d="M39 -1l45 -19h38l32 -14h39M27 8l57 24h35l23 10h55M39 -3l40 17h41l44 -19h38"
            />
            <path opacity=".55" strokeDasharray="3 4" d="M61 0h41l40 -17h55M60 -38h33l26 11h43" />
            {[
              [84, -20],
              [119, 32],
              [120, 14],
              [154, -34],
            ].map(([x, y]) => (
              <circle key={x} cx={x} cy={y} r={3} fill="var(--face)" stroke="white" />
            ))}
          </g>
        ))}
        <path
          d="M126 67 194 38 262 67 194 96Z"
          fill="var(--pale)"
          stroke="var(--face)"
          opacity=".66"
        />
        {kind === 'network' ? (
          <>
            <path
              d="M146 35L194 15 242 35V74L194 94 146 74Z M146 35L242 74 M146 74L242 35 M194 15V94"
              fill="none"
              stroke="var(--edge)"
              strokeWidth="1.5"
            />
            {[
              [194, 13],
              [146, 30],
              [242, 30],
              [146, 68],
              [242, 68],
              [194, 87],
            ].map(([x, y]) => (
              <Cube key={x + '-' + y} x={x} y={y} />
            ))}
            <Cube x={194} y={41} width={24} height={23} />
          </>
        ) : kind === 'data' ? (
          <>
            {[65, 46, 27].map((y) => (
              <g key={y} transform={'translate(184 ' + y + ')'} stroke="var(--edge)">
                <path d="M-26 0v15a26 10 0 0 0 52 0V0" fill="var(--face)" />
                <ellipse rx="26" ry="10" fill="var(--pale)" />
                <path d="M-22 12 Q-11 18 0 17" fill="none" stroke="#fff" strokeWidth="1.6" />
                <circle cx="15" cy="13" r="1.8" fill="#fff" stroke="none" />
              </g>
            ))}
            <Cube x={230} y={59} width={18} height={19} />
          </>
        ) : (
          <>
            {[71, 51, 31].map((y) => (
              <Cube key={y} x={194} y={y} width={39} server />
            ))}
            <path d="M178 31l16 -7 16 7 -16 7Z" fill="var(--face)" stroke="var(--edge)" />
            <path d="M186 31l8 -3.5 8 3.5 -8 3.5Z" fill="white" />
            <Cube x={129} y={59} />
            <Cube x={257} y={41} />
          </>
        )}
      </svg>
    </div>
  );
}
