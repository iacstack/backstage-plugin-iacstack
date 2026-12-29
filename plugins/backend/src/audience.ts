import { z } from 'zod';
import { digest, requireThat } from './contract';
import { keyOf, ref, slug, type Pin, type Reference } from './offering';
import type { LibraryAccess } from './libraries';

const member = z.object({ grant: slug, destination: slug }).strict();
const permission = z
  .object({
    pin: ref,
    authors: z.array(slug).max(2000).default([]),
    direct: z.array(member).max(2000).default([]),
    pathAudience: z.array(member).max(2000).default([]),
    composition: z
      .array(z.object({ node: slug, child: ref, destination: slug }).strict())
      .max(1200)
      .default([]),
  })
  .strict()
  .refine((p) =>
    p.pin.kind === 'Offering' ? !p.pathAudience.length && !p.composition.length : !p.direct.length,
  );
export const audience = z
  .object({
    version: z.literal('audience/v1'),
    catalog: slug,
    entries: z.array(permission).max(5000),
    runtimeApproval: z
      .array(z.object({ destination: slug, digest, profile: digest }).strict())
      .max(5000)
      .default([]),
  })
  .strict()
  .refine((a) => new Set(a.entries.map((p) => keyOf(p.pin))).size === a.entries.length);
export type Policy = z.infer<typeof audience>;
const same = (p: Reference, r: Reference) => keyOf(p) === keyOf(r) && p.digest === r.digest;

// A proof for a graph is scoped to one destination and the exact root bytes.
// Never add its child pins to the caller's set of standalone entitlements.
export function authorizedEntries(a: LibraryAccess, entries: Pin[], destination?: string) {
  const policy = a.config.audience;
  if (!policy) return entries;
  requireThat(policy.catalog === a.config.id);
  const rules = new Map(policy.entries.map((r) => [keyOf(r.pin), r]));
  const index = new Map(entries.map((e) => [keyOf(e), e]));
  const grant = a.grant.id;
  requireThat(grant, 403, 'Forbidden');
  const canAuthor = (pin: Reference) => {
    const rule = rules.get(keyOf(pin)),
      registered = index.get(keyOf(pin));
    return (
      rule &&
      registered &&
      same(pin, registered) &&
      same(rule.pin, pin) &&
      rule.authors.includes(grant)
    );
  };
  return entries.filter((pin) => {
    const rule = rules.get(keyOf(pin));
    if (!rule || !same(rule.pin, pin)) return false;
    if (a.grant.mode === 'design')
      return canAuthor(pin) && (!pin.requires || pin.requires.every(canAuthor));
    const members = pin.kind === 'Offering' ? rule.direct : rule.pathAudience;
    return members.some((m) => {
      if (
        m.grant !== grant ||
        !a.grant.destinations.includes(m.destination) ||
        (destination && destination !== m.destination)
      )
        return false;
      const target = a.config.destinations.find((d) => d.id === m.destination);
      if (!target) return false;
      const eligible = (r: Reference) => {
        const current = index.get(keyOf(r));
        return (
          current &&
          same(current, r) &&
          (!target.nativeRuntime || target.nativeRuntime.offerings.includes(r.digest))
        );
      };
      if (pin.kind === 'Offering') return eligible(pin);
      const bindings = rule.composition.filter((c) => c.destination === m.destination);
      const nodes = a.nodes?.get(pin.digest);
      return (
        !!nodes?.length &&
        nodes.length === bindings.length &&
        nodes.every(
          (n) =>
            eligible(n.offering) &&
            bindings.some((b) => b.node === n.name && same(b.child, n.offering)),
        )
      );
    });
  });
}
