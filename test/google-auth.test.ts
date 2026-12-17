import { expect, test } from 'vitest';
import { createTokenSource } from '../src/google-auth.ts';
import { emptySheet } from './fake-google.ts';
import { makeServiceAccount } from './keys.ts';

const decode = (part: string) => Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

test('서비스 계정 키로 서명한 요청으로 토큰을 받는다', async () => {
  const { json, publicKey } = await makeServiceAccount();
  const google = emptySheet();
  const now = Date.parse('2026-12-18T00:00:00Z');
  expect(await createTokenSource(json, google.fetch, () => now)()).toBe('fake-token');

  const form = new URLSearchParams(google.tokenRequests[0]);
  expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [head, claims, signature] = form.get('assertion')!.split('.') as [string, string, string];
  expect(JSON.parse(new TextDecoder().decode(decode(claims)))).toEqual({
    iss: 'app@test.iam.gserviceaccount.com',
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now / 1000,
    exp: now / 1000 + 3600,
  });
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    publicKey,
    decode(signature),
    new TextEncoder().encode(`${head}.${claims}`),
  );
  expect(valid).toBe(true);
});

test('토큰은 만료되기 전까지 재사용하고, 만료되면 다시 받는다', async () => {
  const { json } = await makeServiceAccount();
  const google = emptySheet();
  let now = 0;
  const token = createTokenSource(json, google.fetch, () => now);
  await token();
  now = 3_000_000;
  await token();
  expect(google.tokenRequests).toHaveLength(1);
  now = 3_600_000;
  await token();
  expect(google.tokenRequests).toHaveLength(2);
});

test('토큰 발급이 거부되면 이유를 담아 예외를 던지고, 다음에 다시 시도한다', async () => {
  const { json } = await makeServiceAccount();
  let calls = 0;
  const token = createTokenSource(json, async () => {
    calls++;
    return new Response('invalid_grant', { status: 400 });
  });
  await expect(token()).rejects.toThrow('400');
  await expect(token()).rejects.toThrow('400');
  expect(calls).toBe(2);
});
