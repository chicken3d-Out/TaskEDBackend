import { randomBytes } from 'crypto';

// One-time sign-in codes. After Google sign-in the browser / phone gets a short
// code in the redirect URL instead of the real token, and trades it for the token
// with one POST. A code works once and expires after 60 seconds, so a URL left in
// browser history, a log or a Referer header is useless to anyone else.
const TTL_MS = 60_000;
const MAX_CODES = 5000;
const codes = new Map<string, { token: string; exp: number }>();

function sweep() {
  const now = Date.now();
  for (const [k, v] of codes) if (v.exp <= now) codes.delete(k);
}

export function createLoginCode(token: string): string {
  if (codes.size >= MAX_CODES) sweep();
  if (codes.size >= MAX_CODES) codes.delete(codes.keys().next().value as string);
  const code = randomBytes(32).toString('base64url');
  codes.set(code, { token, exp: Date.now() + TTL_MS });
  return code;
}

export function consumeLoginCode(code: unknown): string | null {
  if (typeof code !== 'string' || code.length < 20 || code.length > 100) return null;
  const hit = codes.get(code);
  codes.delete(code); // single use, even when it has expired
  if (!hit || hit.exp <= Date.now()) return null;
  return hit.token;
}
