// Read-only comparison. No plan audit, checkpoint marker or qualification result.
import assert from 'node:assert/strict';
import { isDeepStrictEqual as equal } from 'node:util';
import { z } from 'zod';
import type { Client } from '../plugins/backend/src/access';
import { attribution } from '../plugins/backend/src/flow';
import { observeOrdinary } from '../plugins/backend/src/ordinary090';

const response = z.object({
  id: z.uuid(),
  mode: z.literal('git'),
  customerFlow: z.literal(true),
  composition: z.never().optional(),
  created: z.iso.datetime(),
  destination: z.string().min(1),
  status: z.literal('prCreated'),
  proposal: z.object({ kind: z.literal('PR'), source: z.literal('flow'), at: z.iso.datetime() }),
  items: z.tuple([
    z.object({
      name: z.string().min(1),
      handle: z.string().min(1),
      state: z.string(),
      reason: z.string().optional(),
      correlated: z.boolean().optional(),
      observedAt: z.iso.datetime().optional(),
      approval: z.string().optional(),
      attempt: z.number().int().optional(),
    }),
  ]),
});
const events = z.array(
  z.object({ seq: z.number().int().positive(), status: z.string(), at: z.iso.datetime() }),
);
export type Capture = { detail: unknown; progress: unknown; timeline: unknown };
type Target = { request: string; name: string };
export type Phase = 'receipt' | 'pending' | 'plan' | 'observed' | 'revoked';

export function checkCapture(data: Capture, target: Target, phase: Phase) {
  const {
    id,
    created,
    destination,
    proposal,
    items: [item],
  } = response.parse(data.detail);
  const part = response.parse(data.progress);
  assert(id === target.request && item.name === target.name);
  assert(
    part.id === id &&
      part.destination === destination &&
      part.created === created &&
      equal(part.proposal, proposal),
  );
  const receipts = events.parse(data.timeline).filter((e) => e.status === 'prCreated');
  assert(
    receipts.length === 1 &&
      Date.parse(created) <= Date.parse(proposal.at) &&
      Date.parse(proposal.at) <= Date.parse(receipts[0].at),
  );
  const { observedAt: first, ...a } = item;
  const { observedAt: second, ...b } = part.items[0];
  assert(equal(a, b));
  if (phase === 'receipt' || phase === 'revoked') {
    assert(
      !first &&
        !second &&
        !item.correlated &&
        item.attempt === undefined &&
        !item.approval &&
        item.state === 'unknown' &&
        item.reason === (phase === 'receipt' ? 'unavailable' : 'clusterDenied'),
    );
  } else {
    const now = Date.now();
    for (const at of [first, second]) {
      assert(
        at &&
          Date.parse(at) >= Date.parse(receipts[0].at) &&
          Math.abs(now - Date.parse(at)) < 30000,
      );
    }
    assert(item.correlated && !item.reason && item.attempt === 1);
    assert(
      phase === 'pending'
        ? item.state === 'pending' && !item.approval
        : phase === 'plan'
          ? item.state === 'approval' && item.approval === 'Pending'
          : item.state === 'Verified' && item.approval === 'Approved',
    );
  }
  return {
    identity: {
      id,
      created,
      destination,
      proposal,
      event: receipts[0],
      name: item.name,
      handle: item.handle,
    },
    item,
  };
}

type Order = Target & {
  installation: string;
  stamp: string;
  task: string;
  destination: string;
  digest: string;
  path: string;
  source: string;
  commit: string;
};

// The authenticated portal and the independently mapped reader must agree.
// A late snapshot can check a receipt retained in the journal, never recreate its first screen.
export async function compareReturn(
  c: Client,
  order: Order,
  imported: unknown,
  end: Capture,
  start?: Capture,
) {
  const fact = attribution.parse(imported);
  assert(
    order.request === fact.request &&
      order.stamp === fact.stamp &&
      order.task === fact.task &&
      order.destination === fact.destination &&
      fact.admissions.length === 1,
  );
  const claim = fact.admissions[0],
    link = claim.ordinary;
  assert(
    link?.attempt &&
      claim.name === order.name &&
      claim.digest === order.digest &&
      link.installation === order.installation &&
      link.source === order.source &&
      link.path === order.path &&
      link.revision === order.commit,
  );
  const view = await observeOrdinary(c, claim, order.installation);
  const { identity, item } = checkCapture(end, order, 'observed');
  assert(
    identity.destination === order.destination &&
      view.state === item.state &&
      view.approval === item.approval &&
      view.attempt === item.attempt,
  );
  if (start !== undefined) assert(equal(checkCapture(start, order, 'receipt').identity, identity));
  return start === undefined ? 'snapshot' : 'receipt-to-observed';
}
