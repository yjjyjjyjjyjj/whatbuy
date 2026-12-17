export type AuthKeys = { APP_PASSWORD: string; SESSION_SECRET: string };

export const SESSION_SECONDS = 30 * 24 * 60 * 60;

const encoder = new TextEncoder();

// 비밀번호를 서명 키에 섞어, 비밀번호를 바꾸면 기존 세션이 모두 풀리게 한다.
function signingKey(keys: AuthKeys): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(JSON.stringify([keys.SESSION_SECRET, keys.APP_PASSWORD])),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

const toHex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
}

export async function passwordMatches(input: string, keys: AuthKeys): Promise<boolean> {
  if (!keys.APP_PASSWORD) return false;
  // HMAC 검증은 상수 시간이라 비교 시간으로 비밀번호를 추측할 수 없다.
  const key = await signingKey(keys);
  const expected = await crypto.subtle.sign('HMAC', key, encoder.encode(keys.APP_PASSWORD));
  return crypto.subtle.verify('HMAC', key, expected, encoder.encode(input));
}

export async function issueSession(keys: AuthKeys, now: number): Promise<string> {
  const expires = String(Math.floor(now / 1000) + SESSION_SECONDS);
  const signature = await crypto.subtle.sign('HMAC', await signingKey(keys), encoder.encode(expires));
  return `${expires}.${toHex(signature)}`;
}

export async function verifySession(
  token: string | undefined,
  keys: AuthKeys,
  now: number,
): Promise<boolean> {
  const [expires = '', hex = ''] = (token ?? '').split('.');
  const signature = fromHex(hex);
  if (!signature || !/^\d+$/.test(expires) || Number(expires) * 1000 <= now) return false;
  return crypto.subtle.verify('HMAC', await signingKey(keys), signature, encoder.encode(expires));
}
