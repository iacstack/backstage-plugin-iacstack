import { z } from 'zod';

export type InputValue = string | number | boolean | InputValue[] | { [key: string]: InputValue };

function valid(v: unknown, depth: number, override: boolean): v is InputValue {
  if (depth > 8) return false;
  if (typeof v === 'number')
    return Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER && !Object.is(v, -0);
  if (typeof v === 'boolean') return true;
  if (typeof v === 'string')
    return !/\p{Cs}/u.test(v) && Array.from(v).length <= 256 && (!override || !/\p{Cc}/u.test(v));
  if (Array.isArray(v)) return v.every((item) => valid(item, depth + 1, override));
  return (
    !!v &&
    typeof v === 'object' &&
    Object.getPrototypeOf(v) === Object.prototype &&
    Object.entries(v).every(
      ([k, item]) =>
        !/\p{Cs}/u.test(k) && (!override || !/\p{Cc}/u.test(k)) && valid(item, depth + 1, override),
    )
  );
}

// Go encoding/json sorts keys by UTF-8 bytes, including numeric-looking keys.
export function canonical(v: InputValue): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (typeof v === 'object')
    return (
      '{' +
      Object.keys(v)
        .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
        .map((k) => canonical(k) + ':' + canonical(v[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(v).replace(
    /[<>&\u2028\u2029]/gu,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}

export function validMap(raw: unknown, override = false): raw is Record<string, InputValue> {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Object.getPrototypeOf(raw) !== Object.prototype ||
    Object.keys(raw).length > 32
  )
    return false;
  let legacy = true,
    bytes = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (/\p{Cs}/u.test(k) || !valid(v, 1, override) || (override && /\p{Cc}/u.test(k)))
      return false;
    legacy &&= typeof v === 'string';
    if (override)
      bytes += Buffer.byteLength(k) + Buffer.byteLength(typeof v === 'string' ? v : canonical(v));
  }
  return override
    ? bytes <= 8192
    : Buffer.byteLength(canonical(raw as Record<string, InputValue>)) <= (legacy ? 65536 : 32768);
}
export const inputMap = z.custom<Record<string, InputValue>>((v) => validMap(v));
export const inputValue = z.custom<InputValue>((v) => valid(v, 1, false));

export const protectedKey =
  /credential|password|secret|token|approval|authorization|access_key|private_key|api_key|backend|state_key|statekey|workflow|serviceaccount|service_account|namespace|policy|revision|source|destroy|command|script|shell|tf_args|constructor|prototype/i;

export function publicKey(key: string) {
  return !protectedKey.test(key) && !/passw|auth|pem|certificate|_ref$|^__proto__$/i.test(key);
}
