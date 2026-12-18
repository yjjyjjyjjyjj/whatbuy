import { buildPushHTTPRequest } from '@pushforge/builder';
import type { Subscription } from './sheets.ts';

const MAX_NAMES = 5;

/** count가 있으면 홈 화면 아이콘에 그 숫자를 띄운다. */
export type PushContent = { title: string; body: string; count?: number };
/** gone: 기기가 알림을 해지함(등록을 지워야 함), failed: 일시적인 실패 */
export type PushResult = 'sent' | 'gone' | 'failed';
export type Sender = (device: Subscription, content: PushContent) => Promise<PushResult>;

export function reminderMessage(names: string[]): PushContent {
  const rest = names.length - MAX_NAMES;
  return {
    title: `살 거 ${names.length}개 있어요`,
    body: names.slice(0, MAX_NAMES).join(', ') + (rest > 0 ? ` 외 ${rest}개` : ''),
    count: names.length,
  };
}

/** VAPID 개인키(JWK)에 들어 있는 좌표로 브라우저에 줄 공개키를 만든다. */
export function vapidPublicKey(privateJwk: string): string {
  const { x, y } = JSON.parse(privateJwk) as { x: string; y: string };
  const raw = (part: string) => atob(part.replace(/-/g, '+').replace(/_/g, '/'));
  return btoa(`\x04${raw(x)}${raw(y)}`).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createSender(privateJWK: string, fetcher: typeof fetch): Sender {
  return async ({ endpoint, p256dh, auth, origin }, content) => {
    try {
      const request = await buildPushHTTPRequest({
        privateJWK,
        subscription: { endpoint, keys: { p256dh, auth } },
        message: {
          payload: content,
          // 푸시 서버가 요구하는 발신자 연락처. 개인 이메일 대신 앱 주소를 쓴다.
          adminContact: origin,
          options: { ttl: 86_400, urgency: 'high', topic: 'reminder' },
        },
      });
      const response = await fetcher(request.endpoint, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
      });
      if (response.ok) return 'sent';
      if (response.status === 404 || response.status === 410) return 'gone';
      console.error(`푸시 실패 (${response.status}): ${(await response.text()).slice(0, 300)}`);
    } catch (error) {
      console.error('푸시 실패:', error);
    }
    return 'failed';
  };
}
