import { requireThat } from './contract';
import type { Literal } from './offering';

// Wire adapter for the current IaCStack API. Do not serialize arbitrary JSON.
export function encodeV1Alpha1(inputs: Readonly<Record<string, Literal>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(inputs).map(([key, value]) => {
      requireThat(
        typeof value === 'string' ||
          typeof value === 'boolean' ||
          (typeof value === 'number' && Number.isSafeInteger(value)),
        400,
        'InvalidInput',
      );
      return [key, String(value)];
    }),
  );
}
