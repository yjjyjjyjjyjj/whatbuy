import { expect, test } from 'vitest';
import { createSender, vapidPublicKey } from '../src/push.ts';

const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function fixture() {
  const vapid = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const phone = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const jwk = JSON.stringify({ alg: 'ES256', ...(await crypto.subtle.exportKey('jwk', vapid.privateKey)) });
  const publicKey = b64((await crypto.subtle.exportKey('raw', vapid.publicKey)) as ArrayBuffer);
  const device = {
    endpoint: 'https://push.example/abc',
    p256dh: b64((await crypto.subtle.exportKey('raw', phone.publicKey)) as ArrayBuffer),
    auth: b64(crypto.getRandomValues(new Uint8Array(16))),
    device: 'iPhone',
    createdAt: '',
    origin: 'https://app.example',
  };
  return { jwk, publicKey, device };
}

test('브라우저에 줄 공개키는 개인키에서 만들어 낸다', async () => {
  const { jwk, publicKey } = await fixture();
  expect(vapidPublicKey(jwk)).toBe(publicKey);
});

test('내용을 암호화해서 기기의 주소로 보낸다', async () => {
  const { jwk, device } = await fixture();
  let request!: Request;
  const send = createSender(jwk, async (input, init) => {
    request = new Request(input as string, init);
    return new Response(null, { status: 201 });
  });
  expect(await send(device, { title: '살 거 1개 있어요', body: '휴지' })).toBe('sent');
  expect(request.url).toBe(device.endpoint);
  expect(request.method).toBe('POST');
  expect(request.headers.get('authorization')).toBeTruthy();
  expect(new TextDecoder().decode(await request.arrayBuffer())).not.toContain('휴지');
});

test.each([
  [404, 'gone'],
  [410, 'gone'],
  [429, 'failed'],
  [500, 'failed'],
])('푸시 서버 응답 %i은 %s로 본다', async (status, expected) => {
  const { jwk, device } = await fixture();
  const send = createSender(jwk, async () => new Response('', { status }));
  expect(await send(device, { title: '', body: '' })).toBe(expected);
});

test('네트워크 오류나 망가진 기기 정보가 있어도 예외 대신 failed를 돌려준다', async () => {
  const { jwk, device } = await fixture();
  const offline = createSender(jwk, async () => Promise.reject(new Error('offline')));
  expect(await offline(device, { title: '', body: '' })).toBe('failed');
  const ok = createSender(jwk, async () => new Response(null, { status: 201 }));
  expect(await ok({ ...device, p256dh: '망가짐' }, { title: '', body: '' })).toBe('failed');
});
