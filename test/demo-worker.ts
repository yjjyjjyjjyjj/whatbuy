// 구글 키 없이 앱을 써 보는 데모: npm run demo (비밀번호는 demo)
// 데이터는 메모리에만 있어 서버를 끄면 사라진다.
import { createWorker, type Env } from '../src/app.ts';
import { emptySheet } from './fake-google.ts';
import { makeServiceAccount } from './keys.ts';

const google = emptySheet([
  ['2026-12-10', '샴푸', true, 'demo-1'],
  ['2026-12-15', '계란', false, 'demo-2'],
  ['2026-12-17', '우유', false, 'demo-3'],
]);

const worker = createWorker({
  now: Date.now,
  fetch: (input, init) =>
    new URL(new Request(input as string, init).url).hostname.endsWith('googleapis.com') &&
    !String(input).includes('fcm.')
      ? google.fetch(input as string, init)
      : fetch(input, init),
});

let secrets: Promise<Partial<Env>> | undefined;
async function demoSecrets(): Promise<Partial<Env>> {
  const vapid = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  return {
    APP_PASSWORD: 'demo',
    SESSION_SECRET: 'demo',
    SHEET_ID: 'demo',
    GOOGLE_SERVICE_ACCOUNT: (await makeServiceAccount()).json,
    VAPID_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)),
  };
}
const withSecrets = async (env: Env): Promise<Env> => ({ ...env, ...(await (secrets ??= demoSecrets())) });

export default {
  async fetch(request: Request, env: Env) {
    if (new URL(request.url).pathname === '/__sheet') {
      return Response.json(Object.fromEntries([...google.tabs.values()].map((t) => [t.title, t.rows])));
    }
    return worker.fetch(request, await withSecrets(env));
  },
  async scheduled(event: { scheduledTime: number }, env: Env) {
    await worker.scheduled(event, await withSecrets(env));
  },
};
