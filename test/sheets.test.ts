import { describe, expect, test } from 'vitest';
import { createStore } from '../src/sheets.ts';
import { emptySheet, type FakeGoogle } from './fake-google.ts';

const store = (google: FakeGoogle) =>
  createStore({ spreadsheetId: 'sheet', token: async () => 'fake-token', fetch: google.fetch });

const TODAY = '2026-12-18';

describe('물건', () => {
  test('추가한 물건은 날짜, 이름, 미구매 상태로 시트에 들어간다', async () => {
    const google = emptySheet();
    const { item, duplicate } = await store(google).addItem('휴지', TODAY);
    expect(duplicate).toBe(false);
    expect(google.rows('items')[1]).toEqual([TODAY, '휴지', false, item.id]);
    expect(await store(google).listItems()).toEqual([
      { id: item.id, date: TODAY, name: '휴지', bought: false },
    ]);
  });

  test('아직 안 산 같은 물건이 있으면 또 추가하지 않는다', async () => {
    const google = emptySheet([['2026-12-01', 'Milk 1L', false, 'a']]);
    const result = await store(google).addItem('  milk  1l ', TODAY);
    expect(result).toMatchObject({ duplicate: true, item: { id: 'a' } });
    expect(google.rows('items')).toHaveLength(2);
  });

  test('이미 산 물건은 같은 이름으로 다시 추가할 수 있다', async () => {
    const google = emptySheet([['2026-12-01', '우유', true, 'a']]);
    expect((await store(google).addItem('우유', TODAY)).duplicate).toBe(false);
    expect(google.rows('items')).toHaveLength(3);
  });

  test('수식처럼 생긴 이름은 글자 그대로 저장하도록 문자열로 보낸다', async () => {
    const google = emptySheet();
    const bodies: string[] = [];
    const spy: typeof fetch = async (input, init) => {
      if (init?.body) bodies.push(String(init.body));
      return google.fetch(input as string, init);
    };
    await createStore({ spreadsheetId: 's', token: async () => 'fake-token', fetch: spy }).addItem(
      '=1+1',
      TODAY,
    );
    expect(bodies.join()).toContain('{"stringValue":"=1+1"}');
    expect(bodies.join()).not.toContain('formulaValue');
  });

  test('구매 여부를 바꾸면 그 물건의 줄만 바뀐다', async () => {
    const google = emptySheet([
      [TODAY, '휴지', false, 'a'],
      [],
      [TODAY, '우유', false, 'b'],
    ]);
    expect(await store(google).setBought('b', true)).toBe(true);
    expect(google.rows('items').map((r) => r[2])).toEqual(['구매여부', false, undefined, true]);
  });

  test('지워도 다른 줄의 위치는 그대로다', async () => {
    const google = emptySheet([
      [TODAY, '휴지', false, 'a'],
      [TODAY, '우유', false, 'b'],
    ]);
    expect(await store(google).removeItem('a')).toBe(true);
    expect(google.rows('items')[2]).toEqual([TODAY, '우유', false, 'b']);
    expect((await store(google).listItems()).map((i) => i.id)).toEqual(['b']);
  });

  test('없는 물건을 바꾸거나 지우려 하면 false를 돌려준다', async () => {
    expect(await store(emptySheet()).setBought('없음', true)).toBe(false);
    expect(await store(emptySheet()).removeItem('없음')).toBe(false);
  });

  test('시트에 직접 적은 줄에는 id를 채워 준다', async () => {
    const google = emptySheet([[TODAY, 7, false], [TODAY, '계란']]);
    const items = await store(google).listItems();
    expect(items.map((i) => [i.name, i.bought])).toEqual([['7', false], ['계란', false]]);
    expect(google.rows('items').slice(1).map((r) => r[3])).toEqual(items.map((i) => i.id));
    expect(new Set(items.map((i) => i.id)).size).toBe(2);
  });
});

describe('설정', () => {
  test('저장한 값을 그대로 읽고, 시트에는 한국 시간으로 적는다', async () => {
    const google = emptySheet();
    const nextAt = Date.parse('2026-12-21T19:00:00+09:00');
    await store(google).saveSettings({ intervalDays: 3, hour: 19, nextAt });
    expect(google.rows('settings')[1]).toEqual([3, 19, '2026-12-21T19:00:00+09:00']);
    expect(await store(google).getSettings()).toEqual({ intervalDays: 3, hour: 19, nextAt });
  });

  test('비어 있거나 망가졌으면 null이다', async () => {
    const google = emptySheet();
    expect(await store(google).getSettings()).toBeNull();
    google.rows('settings')[1] = [0, 19, '내일'];
    expect(await store(google).getSettings()).toBeNull();
  });
});

describe('알림 받을 기기', () => {
  const phone = {
    endpoint: 'https://push.example/1',
    p256dh: 'p',
    auth: 'a',
    device: 'iPhone',
    createdAt: TODAY,
    origin: 'https://app.example',
  };

  test('같은 기기를 다시 등록하면 줄을 늘리지 않고 갱신한다', async () => {
    const google = emptySheet();
    await store(google).saveSubscription(phone);
    await store(google).saveSubscription({ ...phone, auth: '새 값' });
    expect(await store(google).listSubscriptions()).toEqual([{ ...phone, auth: '새 값' }]);
  });

  test('등록을 지운다', async () => {
    const google = emptySheet();
    await store(google).saveSubscription(phone);
    await store(google).removeSubscription(phone.endpoint);
    expect(await store(google).listSubscriptions()).toEqual([]);
  });
});

test('구글이 오류를 돌려주면 빈 목록으로 착각하지 않고 예외를 던진다', async () => {
  const google = emptySheet();
  google.down = true;
  await expect(store(google).listItems()).rejects.toThrow('503');
});
