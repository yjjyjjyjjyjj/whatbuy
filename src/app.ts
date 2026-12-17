import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { issueSession, passwordMatches, SESSION_SECONDS, verifySession } from './auth.ts';
import { createTokenSource } from './google-auth.ts';
import { createSender, vapidPublicKey } from './push.ts';
import { defaultSettings, runReminder } from './reminder.ts';
import { firstAlertAt, kstDate } from './schedule.ts';
import { createStore } from './sheets.ts';

const SECRETS = [
  'APP_PASSWORD',
  'SESSION_SECRET',
  'GOOGLE_SERVICE_ACCOUNT',
  'SHEET_ID',
  'VAPID_PRIVATE_KEY',
] as const;

export type Env = Record<(typeof SECRETS)[number], string> & {
  LOGIN_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
};
type Deps = { fetch: typeof fetch; now: () => number };
type AppContext = Context<{ Bindings: Env }>;

const COOKIE = 'session';
const MAX_NAME = 100;

const isIntIn = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

async function readBody(c: AppContext): Promise<Record<string, any>> {
  const body: unknown = await c.req.json().catch(() => null);
  return body !== null && typeof body === 'object' ? body : {};
}

function deviceName(userAgent = ''): string {
  return /iPhone|iPad|Android|Windows|Macintosh/.exec(userAgent)?.[0] ?? '기타';
}

export function createServices({ fetch, now }: Deps) {
  // 토큰은 Worker가 살아 있는 동안 재사용한다.
  let token: ReturnType<typeof createTokenSource> | undefined;
  return {
    store: (env: Env) =>
      createStore({
        spreadsheetId: env.SHEET_ID,
        token: (token ??= createTokenSource(env.GOOGLE_SERVICE_ACCOUNT, fetch, now)),
        fetch,
      }),
    sender: (env: Env) => createSender(env.VAPID_PRIVATE_KEY, fetch),
  };
}

export function createApp(deps: Deps, services = createServices(deps)) {
  const { now } = deps;
  const { store, sender } = services;
  const app = new Hono<{ Bindings: Env }>();

  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: '구글 시트에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.' }, 502);
  });

  app.use('/api/*', async (c, next) => {
    const missing = SECRETS.filter((name) => !c.env[name]);
    if (missing.length) return c.json({ error: `서버 설정이 빠졌어요: ${missing.join(', ')}` }, 500);
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.post('/api/login', async (c) => {
    const key = c.req.header('cf-connecting-ip') ?? 'unknown';
    if (!(await c.env.LOGIN_LIMITER.limit({ key })).success) {
      return c.json({ error: '시도가 너무 많아요. 1분 뒤에 다시 해주세요.' }, 429);
    }
    const { password } = await readBody(c);
    if (!isText(password) || !(await passwordMatches(password, c.env))) {
      return c.json({ error: '비밀번호가 맞지 않아요.' }, 401);
    }
    setCookie(c, COOKIE, await issueSession(c.env, now()), {
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      maxAge: SESSION_SECONDS,
    });
    return c.body(null, 204);
  });

  // 여기부터 아래의 모든 API는 로그인이 필요하다.
  app.use('/api/*', async (c, next) => {
    if (await verifySession(getCookie(c, COOKIE), c.env, now())) return next();
    return c.json({ error: '로그인이 필요해요.' }, 401);
  });

  app.get('/api/items', async (c) => c.json(await store(c.env).listItems()));

  app.post('/api/items', async (c) => {
    const { name } = await readBody(c);
    if (!isText(name) || !name.trim() || name.length > MAX_NAME) {
      return c.json({ error: `물건 이름을 1~${MAX_NAME}자로 적어주세요.` }, 400);
    }
    const result = await store(c.env).addItem(name, kstDate(now()));
    return c.json(result, result.duplicate ? 200 : 201);
  });

  const gone = (c: AppContext) => c.json({ error: '이미 지워진 물건이에요.' }, 404);

  app.patch('/api/items/:id', async (c) => {
    const { bought } = await readBody(c);
    if (typeof bought !== 'boolean') return c.json({ error: '잘못된 요청이에요.' }, 400);
    return (await store(c.env).setBought(c.req.param('id'), bought)) ? c.body(null, 204) : gone(c);
  });

  app.delete('/api/items/:id', async (c) =>
    (await store(c.env).removeItem(c.req.param('id'))) ? c.body(null, 204) : gone(c),
  );

  app.get('/api/settings', async (c) => {
    const settings = (await store(c.env).getSettings()) ?? defaultSettings(now());
    return c.json({ ...settings, pushKey: vapidPublicKey(c.env.VAPID_PRIVATE_KEY) });
  });

  app.put('/api/settings', async (c) => {
    const { intervalDays, hour } = await readBody(c);
    if (!isIntIn(intervalDays, 1, 60) || !isIntIn(hour, 0, 23)) {
      return c.json({ error: '주기는 1~60일, 시각은 0~23시로 정해주세요.' }, 400);
    }
    const current = await store(c.env).getSettings();
    if (current?.intervalDays === intervalDays && current.hour === hour) return c.json(current);
    const settings = { intervalDays, hour, nextAt: firstAlertAt(now(), hour) };
    await store(c.env).saveSettings(settings);
    return c.json(settings);
  });

  app.post('/api/subscriptions', async (c) => {
    const { endpoint, keys } = await readBody(c);
    if (!isText(endpoint) || !endpoint.startsWith('https://') || !isText(keys?.p256dh) || !isText(keys?.auth)) {
      return c.json({ error: '알림 등록 정보가 올바르지 않아요.' }, 400);
    }
    await store(c.env).saveSubscription({
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      device: deviceName(c.req.header('user-agent')),
      createdAt: kstDate(now()),
      origin: new URL(c.req.url).origin,
    });
    return c.body(null, 204);
  });

  app.delete('/api/subscriptions', async (c) => {
    const { endpoint } = await readBody(c);
    if (!isText(endpoint)) return c.json({ error: '잘못된 요청이에요.' }, 400);
    await store(c.env).removeSubscription(endpoint);
    return c.body(null, 204);
  });

  app.post('/api/push/test', async (c) => {
    const { endpoint } = await readBody(c);
    const device = (await store(c.env).listSubscriptions()).find((d) => d.endpoint === endpoint);
    if (!device) return c.json({ error: '이 기기의 알림을 먼저 켜주세요.' }, 404);
    const result = await sender(c.env)(device, { title: '뭐사지', body: '알림이 잘 도착했어요!' });
    if (result === 'sent') return c.body(null, 204);
    return c.json({ error: '알림을 보내지 못했어요. 알림을 껐다가 다시 켜보세요.' }, 502);
  });

  app.all('/api/*', (c) => c.json({ error: '없는 주소예요.' }, 404));

  return app;
}

export function createWorker(deps: Deps) {
  const services = createServices(deps);
  const app = createApp(deps, services);
  return {
    fetch: app.fetch,
    scheduled: (event: { scheduledTime: number }, env: Env) =>
      runReminder({ store: services.store(env), send: services.sender(env), now: event.scheduledTime }),
  };
}
