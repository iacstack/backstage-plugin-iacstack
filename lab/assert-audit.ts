import assert from 'node:assert/strict';
export function checkAudit(
  events: Record<string, unknown>[],
  response: { correlation: string | null; data: { uid?: string } },
  actor: string,
  action: string,
  stack: string,
) {
  assert.match(response.correlation ?? '', /^[0-9a-f-]{36}$/);
  const matching = events.filter((e) => e.correlationId === response.correlation);
  assert.equal(matching.length, 1);
  const [e] = matching;
  assert.equal(e.actor, 'user:default/' + actor);
  assert.equal(e.identity, 'system:serviceaccount:day2-operations:portal-' + actor);
  assert.equal(e.action, action);
  assert.equal(e.stack, stack);
  assert.ok(e.stackUID);
  assert.equal(e.resourceUID, response.data.uid);
  assert.equal(e.outcome, 'submitted');
  assert.doesNotMatch(
    JSON.stringify(events),
    /TEST-OFFLINE|local-a|instance_id|Bearer |planID|receipt|overrides|tokenFile/,
  );
  console.log('PASS audit linkage', action, actor, e.correlationId, e.resourceUID);
}
