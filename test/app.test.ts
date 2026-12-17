import { beforeAll, describe, expect, test } from 'vitest';
import { createApp, createWorker, type Env } from '../src/app.ts';
import { emptySheet, type FakeGoogle } from './fake-google.ts';
import { makeServiceAccount } from './keys.ts';

const NOW = Date.parse('2026-12-18T10:00:00+09:00');
let env: Env;

beforeAll(async () => {
  const vapid = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  env = {
    APP_PASSWORD: 'secret pass',
    SESSION_SECRET: 'session',
    GOOGLE_SERVICE_ACCOUNT: (await makeServiceAccount()).json,
    SHEET_ID: 'sheet',
    VAPID_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)),
    LOGIN_LIMITER: { limit: async () => ({ success: true }) },
  };
});

function client(google: FakeGoogle = emptySheet(), overrides: Partial<Env> = {}) {
  const app = createApp({ fetch: google.fetch, now: () => NOW });
  let cookie = '';
  const request = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(
      `https://app.example${path}`,
      {
        method,
        headers: { cookie, 'content-type': 'application/json', 'user-agent': 'iPhone' },
        ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      },
      { ...env, ...overrides },
    );
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response;
  };
  return { request, google, login: () => request('POST', '/api/login', { password: 'secret pass' }) };
}

async function signedIn(google?: FakeGoogle) {
  const c = client(google);
  expect((await c.login()).status).toBe(204);
  return c;
}

describe('로그인', () => {
  test.each([
    ['GET', '/api/items'],
    ['POST', '/api/items'],
    ['PATCH', '/api/items/a'],
    ['DELETE', '/api/items/a'],
    ['GET', '/api/settings'],
    ['PUT', '/api/settings'],
    ['POST', '/api/subscriptions'],
    ['DELETE', '/api/subscriptions'],
    ['POST', '/api/push/test'],
  ])('로그인하지 않으면 %s %s 는 401이고 시트를 건드리지 않는다', async (method, path) => {
    const c = client();
    expect((await c.request(method, path)).status).toBe(401);
    expect(c.google.tokenRequests).toEqual([]);
  });

  test('맞는 비밀번호로 30일짜리 쿠키를 받는다', async () => {
    const cookie = (await client().login()).headers.get('set-cookie')!;
    expect(cookie).toContain('Max-Age=2592000');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  test('틀린 비밀번호는 401이고 쿠키를 주지 않는다', async () => {
    const response = await client().request('POST', '/api/login', { password: 'nope' });
    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  test('시도가 너무 많으면 맞는 비밀번호여도 429다', async () => {
    const c = client(undefined, { LOGIN_LIMITER: { limit: async () => ({ success: false }) } });
    expect((await c.login()).status).toBe(429);
  });

  test('비밀 값이 빠졌으면 로그인을 열어 주지 않고 무엇이 빠졌는지 알린다', async () => {
    const response = await client(undefined, { SESSION_SECRET: '' }).login();
    expect(response.status).toBe(500);
    expect(await response.text()).toContain('SESSION_SECRET');
  });
});

describe('물건', () => {
  test('추가하고, 사고, 지우는 흐름', async () => {
    const c = await signedIn();
    const added = await c.request('POST', '/api/items', { name: ' 휴지 ' });
    expect(added.status).toBe(201);
    const { item } = (await added.json()) as any;
    expect(item).toMatchObject({ name: '휴지', date: '2026-12-18', bought: false });

    expect((await c.request('POST', '/api/items', { name: '휴지' })).status).toBe(200);
    expect((await c.request('PATCH', `/api/items/${item.id}`, { bought: true })).status).toBe(204);
    expect(await (await c.request('GET', '/api/items')).json()).toEqual([{ ...item, bought: true }]);
    expect((await c.request('DELETE', `/api/items/${item.id}`)).status).toBe(204);
    expect(await (await c.request('GET', '/api/items')).json()).toEqual([]);
  });

  test.each([[{ name: '   ' }], [{ name: 'a'.repeat(101) }], [{ name: 3 }], [{}], ['{깨진 JSON'], ['null']])(
    '잘못된 이름 %j 은 400이다',
    async (body) => {
      const c = await signedIn();
      expect((await c.request('POST', '/api/items', body)).status).toBe(400);
    },
  );

  test('이미 지워진 물건은 404다', async () => {
    const c = await signedIn();
    expect((await c.request('PATCH', '/api/items/x', { bought: true })).status).toBe(404);
    expect((await c.request('DELETE', '/api/items/x')).status).toBe(404);
  });

  test('구글 시트가 멈추면 502이고 내부 오류 내용은 숨긴다', async () => {
    const c = await signedIn();
    c.google.down = true;
    const response = await c.request('GET', '/api/items');
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('503');
  });
});

describe('설정', () => {
  test('처음에는 3일마다 19시이고 푸시 공개키를 함께 준다', async () => {
    const c = await signedIn();
    const body = (await (await c.request('GET', '/api/settings')).json()) as any;
    expect(body).toMatchObject({ intervalDays: 3, hour: 19, nextAt: Date.parse('2026-12-18T19:00:00+09:00') });
    expect(body.pushKey.length).toBeGreaterThan(80);
  });

  test('바꾸면 가장 가까운 해당 시각부터 다시 시작한다', async () => {
    const c = await signedIn();
    const saved = await (await c.request('PUT', '/api/settings', { intervalDays: 7, hour: 9 })).json();
    expect(saved).toMatchObject({ intervalDays: 7, hour: 9, nextAt: Date.parse('2026-12-19T09:00:00+09:00') });
    expect(c.google.rows('settings')[1]).toEqual([7, 9, '2026-12-19T09:00:00+09:00']);
  });

  test('같은 값으로 다시 저장하면 예정된 다음 알림을 유지한다', async () => {
    const google = emptySheet();
    google.rows('settings')[1] = [3, 19, '2026-12-20T19:00:00+09:00'];
    const c = await signedIn(google);
    const saved = (await (await c.request('PUT', '/api/settings', { intervalDays: 3, hour: 19 })).json()) as any;
    expect(saved.nextAt).toBe(Date.parse('2026-12-20T19:00:00+09:00'));
  });

  test.each([[0, 19], [61, 19], [1.5, 19], [3, 24], [3, -1], ['3', 19]])(
    '잘못된 값 %j일마다 %j시는 400이다',
    async (intervalDays, hour) => {
      const c = await signedIn();
      expect((await c.request('PUT', '/api/settings', { intervalDays, hour })).status).toBe(400);
    },
  );
});

describe('기기 등록', () => {
  const subscription = { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } };

  test('등록하고 해제한다', async () => {
    const c = await signedIn();
    expect((await c.request('POST', '/api/subscriptions', subscription)).status).toBe(204);
    expect(c.google.rows('subscriptions')[1]).toEqual([
      'https://push.example/1', 'p', 'a', 'iPhone', '2026-12-18', 'https://app.example',
    ]);
    expect((await c.request('DELETE', '/api/subscriptions', { endpoint: subscription.endpoint })).status).toBe(204);
    expect(c.google.rows('subscriptions')[1]).toEqual([]);
  });

  test('https가 아닌 주소나 키가 없는 요청은 400이다', async () => {
    const c = await signedIn();
    expect((await c.request('POST', '/api/subscriptions', { ...subscription, endpoint: 'http://a' })).status).toBe(400);
    expect((await c.request('POST', '/api/subscriptions', { endpoint: 'https://a' })).status).toBe(400);
  });

  test('등록되지 않은 기기로는 테스트 알림을 보내지 않는다', async () => {
    const c = await signedIn();
    expect((await c.request('POST', '/api/push/test', { endpoint: 'https://push.example/1' })).status).toBe(404);
  });
});

test('예약 실행은 Cron이 알려준 예정 시각을 기준으로 판단한다', async () => {
  const google = emptySheet();
  google.rows('settings')[1] = [3, 19, '2026-12-18T19:00:00+09:00'];
  const worker = createWorker({ fetch: google.fetch, now: () => NOW });
  await worker.scheduled({ scheduledTime: Date.parse('2026-12-18T19:00:00+09:00') }, env);
  expect(google.rows('settings')[1]?.[2]).toBe('2026-12-21T19:00:00+09:00');
});
