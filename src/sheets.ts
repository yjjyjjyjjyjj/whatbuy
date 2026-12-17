export type Item = { id: string; date: string; name: string; bought: boolean };
export type Settings = { intervalDays: number; hour: number; nextAt: number };
export type Subscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
  device: string;
  createdAt: string;
  origin: string;
};
export type Store = ReturnType<typeof createStore>;

type Cell = string | number | boolean;
type Options = { spreadsheetId: string; token: () => Promise<string>; fetch?: typeof fetch };

// scripts/setup-sheet.ts가 이 번호로 탭을 만든다.
export const TABS = {
  items: { sheetId: 1001, headers: ['기록날짜', '물건이름', '구매여부', 'id'] },
  settings: { sheetId: 1002, headers: ['intervalDays', 'hour', 'nextAt'] },
  subscriptions: {
    sheetId: 1003,
    headers: ['endpoint', 'p256dh', 'auth', 'device', 'createdAt', 'origin'],
  },
} as const;
type Tab = keyof typeof TABS;

const COLUMN = { bought: 2, id: 3 };
const KST = 9 * 3_600_000;

// stringValue로 보내야 "=..."로 시작하는 글자가 수식으로 실행되지 않는다.
export function cell(value: Cell) {
  if (typeof value === 'boolean') {
    return {
      userEnteredValue: { boolValue: value },
      dataValidation: { condition: { type: 'BOOLEAN' } },
    };
  }
  if (typeof value === 'number') return { userEnteredValue: { numberValue: value } };
  return { userEnteredValue: { stringValue: value } };
}

const FIELDS = 'userEnteredValue,dataValidation';

const append = (tab: Tab, values: Cell[]) => ({
  appendCells: {
    sheetId: TABS[tab].sheetId,
    rows: [{ values: values.map(cell) }],
    fields: FIELDS,
  },
});

const write = (tab: Tab, rowIndex: number, columnIndex: number, values: Cell[]) => ({
  updateCells: {
    start: { sheetId: TABS[tab].sheetId, rowIndex, columnIndex },
    rows: [{ values: values.map(cell) }],
    fields: FIELDS,
  },
});

// 줄을 없애지 않고 비우기만 한다. 다른 줄의 위치가 밀리면 동시에 쓰는 사람이 엉뚱한 줄을 고치게 된다.
const clear = (tab: Tab, rowIndex: number) => ({
  updateCells: {
    range: { sheetId: TABS[tab].sheetId, startRowIndex: rowIndex, endRowIndex: rowIndex + 1 },
    fields: FIELDS,
  },
});

const normalize = (name: string) => name.trim().replace(/\s+/g, ' ');

export function createStore({ spreadsheetId, token, fetch: fetcher = (...a) => fetch(...a) }: Options) {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;

  async function call(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await fetcher(base + path, {
      ...init,
      headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`구글 시트 오류 (${response.status}): ${(await response.text()).slice(0, 300)}`);
    }
    return response.json();
  }

  const update = (...requests: object[]) =>
    call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });

  /** 머리글 아래의 줄들. index는 시트에서의 실제 위치(0부터) */
  async function read(tab: Tab): Promise<{ index: number; cells: Cell[] }[]> {
    const query = new URLSearchParams({
      ranges: `${tab}!A2:${String.fromCharCode(64 + TABS[tab].headers.length)}`,
      valueRenderOption: 'UNFORMATTED_VALUE',
      dateTimeRenderOption: 'FORMATTED_STRING',
    });
    const body = (await call(`/values:batchGet?${query}`)) as {
      valueRanges: { values?: Cell[][] }[];
    };
    return (body.valueRanges[0]?.values ?? []).map((cells, i) => ({ index: i + 1, cells }));
  }

  async function readItems(): Promise<(Item & { index: number })[]> {
    const rows = (await read('items')).filter(({ cells }) => normalize(String(cells[1] ?? '')));
    const missing: object[] = [];
    const items = rows.map(({ index, cells }) => {
      let id = String(cells[COLUMN.id] ?? '');
      if (!id) {
        id = crypto.randomUUID();
        missing.push(write('items', index, COLUMN.id, [id]));
      }
      const [date = '', name = ''] = cells;
      return { index, id, date: String(date), name: String(name), bought: cells[2] === true };
    });
    if (missing.length) await update(...missing);
    return items;
  }

  const findItem = async (id: string) => (await readItems()).find((item) => item.id === id);

  async function readSubscriptions(): Promise<(Subscription & { index: number })[]> {
    return (await read('subscriptions'))
      .filter(({ cells }) => cells[0])
      .map(({ index, cells }) => {
        const [endpoint = '', p256dh = '', auth = '', device = '', createdAt = '', origin = ''] =
          cells.map(String);
        return { index, endpoint, p256dh, auth, device, createdAt, origin };
      });
  }

  return {
    async listItems(): Promise<Item[]> {
      return (await readItems()).map(({ index, ...item }) => item);
    },

    async addItem(rawName: string, date: string): Promise<{ item: Item; duplicate: boolean }> {
      const name = normalize(rawName);
      const same = (other: string) => normalize(other).toLowerCase() === name.toLowerCase();
      const existing = (await readItems()).find((item) => !item.bought && same(item.name));
      if (existing) {
        const { index, ...item } = existing;
        return { item, duplicate: true };
      }
      const item = { id: crypto.randomUUID(), date, name, bought: false };
      await update(append('items', [item.date, item.name, item.bought, item.id]));
      return { item, duplicate: false };
    },

    async setBought(id: string, bought: boolean): Promise<boolean> {
      const item = await findItem(id);
      if (!item) return false;
      await update(write('items', item.index, COLUMN.bought, [bought]));
      return true;
    },

    async removeItem(id: string): Promise<boolean> {
      const item = await findItem(id);
      if (!item) return false;
      await update(clear('items', item.index));
      return true;
    },

    async getSettings(): Promise<Settings | null> {
      const [row] = await read('settings');
      const intervalDays = Number(row?.cells[0]);
      const hour = Number(row?.cells[1]);
      const nextAt = Date.parse(String(row?.cells[2]));
      const valid = intervalDays >= 1 && hour >= 0 && hour <= 23 && !Number.isNaN(nextAt);
      return valid ? { intervalDays, hour, nextAt } : null;
    },

    async saveSettings({ intervalDays, hour, nextAt }: Settings): Promise<void> {
      const readable = `${new Date(nextAt + KST).toISOString().slice(0, 19)}+09:00`;
      await update(write('settings', 1, 0, [intervalDays, hour, readable]));
    },

    async listSubscriptions(): Promise<Subscription[]> {
      return (await readSubscriptions()).map(({ index, ...subscription }) => subscription);
    },

    async saveSubscription(s: Subscription): Promise<void> {
      const values = [s.endpoint, s.p256dh, s.auth, s.device, s.createdAt, s.origin];
      const existing = (await readSubscriptions()).find((x) => x.endpoint === s.endpoint);
      await update(
        existing
          ? write('subscriptions', existing.index, 0, values)
          : append('subscriptions', values),
      );
    },

    async removeSubscription(endpoint: string): Promise<void> {
      const existing = (await readSubscriptions()).find((x) => x.endpoint === endpoint);
      if (existing) await update(clear('subscriptions', existing.index));
    },
  };
}
