import { expect, test } from 'vitest';
import { createTabs } from '../scripts/sheet-tabs.ts';
import { createStore } from '../src/sheets.ts';
import { FakeGoogle } from './fake-google.ts';

const options = (google: FakeGoogle) => ({
  spreadsheetId: 's',
  token: async () => 'fake-token',
  fetch: google.fetch,
});

test('빈 시트에 탭을 만들면 앱이 바로 쓸 수 있다', async () => {
  const google = new FakeGoogle({ 0: { title: '시트1', rows: [] } });
  expect(await createTabs(options(google))).toEqual(['items', 'settings', 'subscriptions']);
  expect(google.rows('items')[0]).toEqual(['기록날짜', '물건이름', '구매여부', 'id']);
  const store = createStore(options(google));
  await store.addItem('휴지', '2026-12-18');
  expect((await store.listItems()).map((i) => i.name)).toEqual(['휴지']);
});

test('다시 실행해도 있는 탭과 데이터는 건드리지 않는다', async () => {
  const google = new FakeGoogle();
  await createTabs(options(google));
  await createStore(options(google)).addItem('휴지', '2026-12-18');
  expect(await createTabs(options(google))).toEqual([]);
  expect(google.rows('items')).toHaveLength(2);
});

test('같은 이름의 다른 탭이 이미 있으면 덮어쓰지 않고 멈춘다', async () => {
  const google = new FakeGoogle({ 7: { title: 'items', rows: [['내 자료']] } });
  await expect(createTabs(options(google))).rejects.toThrow('items');
  expect(google.rows('items')).toEqual([['내 자료']]);
});
