import { expect, test } from 'vitest';
import type { PushResult } from '../src/push.ts';
import { runReminder } from '../src/reminder.ts';
import { createStore } from '../src/sheets.ts';
import { emptySheet } from './fake-google.ts';

const DUE = Date.parse('2026-12-18T19:00:00+09:00');
const NEXT = '2026-12-21T19:00:00+09:00';
const THIS = '2026-12-18T19:00:00+09:00';

function setup({ items = [['2026-12-18', '휴지', false, 'a']] as any[], devices = ['d1', 'd2'], nextAt = THIS } = {}) {
  const google = emptySheet(items);
  if (nextAt) google.rows('settings')[1] = [3, 19, nextAt];
  for (const d of devices) google.rows('subscriptions').push([d, 'p', 'a', 'iPhone', '', 'https://x']);
  const store = createStore({ spreadsheetId: 's', token: async () => 'fake-token', fetch: google.fetch });
  const sent: { to: string; body: string }[] = [];
  const run = (results: Record<string, PushResult> = {}, now = DUE) =>
    runReminder({
      store,
      now,
      send: async (device, content) => {
        sent.push({ to: device.endpoint, body: content.body });
        return results[device.endpoint] ?? 'sent';
      },
    });
  return { google, sent, run, nextAt: () => google.rows('settings')[1]?.[2], devices: () => store.listSubscriptions() };
}

test('시각이 되면 안 산 물건만 모든 기기에 알리고 다음 주기로 넘어간다', async () => {
  const s = setup({ items: [['', '휴지', false, 'a'], ['', '우유', true, 'b'], ['', '계란', false, 'c']] });
  await s.run();
  expect(s.sent).toEqual([
    { to: 'd1', body: '휴지, 계란' },
    { to: 'd2', body: '휴지, 계란' },
  ]);
  expect(s.nextAt()).toBe(NEXT);
});

test('아직 시각이 안 됐으면 아무것도 하지 않는다', async () => {
  const s = setup();
  await s.run({}, DUE - 3_600_000);
  expect(s.sent).toEqual([]);
  expect(s.nextAt()).toBe(THIS);
});

test('살 것이 없으면 보내지 않고 다음 주기로 넘어간다', async () => {
  const s = setup({ items: [['', '우유', true, 'b']] });
  await s.run();
  expect(s.sent).toEqual([]);
  expect(s.nextAt()).toBe(NEXT);
});

test('등록된 기기가 없어도 다음 주기로 넘어간다', async () => {
  const s = setup({ devices: [] });
  await s.run();
  expect(s.nextAt()).toBe(NEXT);
});

test('알림이 해지된 기기는 등록을 지운다', async () => {
  const s = setup();
  await s.run({ d1: 'gone' });
  expect((await s.devices()).map((d) => d.endpoint)).toEqual(['d2']);
  expect(s.nextAt()).toBe(NEXT);
});

test('모두 일시적으로 실패하면 다음 정각에 다시 시도하도록 남겨 둔다', async () => {
  const s = setup();
  await s.run({ d1: 'failed', d2: 'failed' });
  expect(s.nextAt()).toBe(THIS);
});

test('한 대라도 받았으면 중복 알림을 막기 위해 다음 주기로 넘어간다', async () => {
  const s = setup();
  await s.run({ d1: 'failed' });
  expect(s.nextAt()).toBe(NEXT);
});

test('설정이 없으면 기본값(3일마다 19시)을 저장한다', async () => {
  const s = setup({ nextAt: '' });
  await s.run({}, DUE - 3_600_000);
  expect(s.google.rows('settings')[1]).toEqual([3, 19, THIS]);
});
