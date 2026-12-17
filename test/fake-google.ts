// 앱이 쓰는 만큼만 흉내 낸 메모리 구글 API. 줄 추가·수정·비우기 규칙은 실제 API를 따른다.
type Cell = string | number | boolean | null;
type CellData = { userEnteredValue?: Record<string, Cell> };
type GridRange = { sheetId: number; startRowIndex: number; endRowIndex: number };

const isEmpty = (cell: Cell | undefined) => cell === null || cell === undefined || cell === '';

export class FakeGoogle {
  tabs = new Map<number, { title: string; rows: Cell[][] }>();
  tokenRequests: string[] = [];
  down = false;

  constructor(tabs: Record<number, { title: string; rows: Cell[][] }> = {}) {
    for (const [id, tab] of Object.entries(tabs)) this.tabs.set(Number(id), tab);
  }

  rows(title: string): Cell[][] {
    return [...this.tabs.values()].find((t) => t.title === title)!.rows;
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input as string, init);
    const url = new URL(request.url);
    if (url.hostname === 'oauth2.googleapis.com') {
      this.tokenRequests.push(await request.text());
      return Response.json({ access_token: 'fake-token', expires_in: 3599 });
    }
    if (url.hostname !== 'sheets.googleapis.com') throw new Error(`예상 못한 요청: ${url}`);
    if (this.down) return new Response('unavailable', { status: 503 });
    if (request.headers.get('authorization') !== 'Bearer fake-token') {
      return new Response('unauthorized', { status: 401 });
    }
    if (url.pathname.endsWith('/values:batchGet')) return this.batchGet(url);
    if (url.pathname.endsWith(':batchUpdate')) {
      for (const r of ((await request.json()) as { requests: any[] }).requests) this.apply(r);
      return Response.json({});
    }
    return Response.json({
      sheets: [...this.tabs].map(([sheetId, t]) => ({ properties: { sheetId, title: t.title } })),
    });
  };

  private batchGet(url: URL): Response {
    const valueRanges = url.searchParams.getAll('ranges').map((range) => {
      const [title] = range.split('!');
      const tab = [...this.tabs.values()].find((t) => t.title === title);
      if (!tab) return null;
      // 실제 API처럼 줄 끝의 빈 칸과 마지막 빈 줄들을 잘라서 돌려준다.
      const rows = tab.rows.slice(1).map((row) => {
        const cells = row.map((c) => (isEmpty(c) ? '' : c));
        while (cells.length && cells.at(-1) === '') cells.pop();
        return cells;
      });
      while (rows.length && rows.at(-1)!.length === 0) rows.pop();
      return rows.length ? { range, values: rows } : { range };
    });
    if (valueRanges.includes(null)) return new Response('Unable to parse range', { status: 400 });
    return Response.json({ valueRanges });
  }

  private apply(request: any): void {
    const value = (cell: CellData): Cell => Object.values(cell.userEnteredValue ?? {})[0] ?? null;
    if (request.appendCells) {
      const { sheetId, rows } = request.appendCells;
      const grid = this.tabs.get(sheetId)!.rows;
      while (grid.length && grid.at(-1)!.every(isEmpty)) grid.pop();
      for (const row of rows) grid.push(row.values.map(value));
    } else if (request.updateCells?.range) {
      const range: GridRange = request.updateCells.range;
      const grid = this.tabs.get(range.sheetId)!.rows;
      for (let i = range.startRowIndex; i < range.endRowIndex; i++) grid[i] = [];
    } else if (request.updateCells) {
      const { start, rows } = request.updateCells;
      const grid = this.tabs.get(start.sheetId)!.rows;
      rows.forEach((row: { values: CellData[] }, r: number) => {
        const target = (grid[start.rowIndex + r] ??= []);
        row.values.forEach((cell, c) => (target[start.columnIndex + c] = value(cell)));
      });
    } else if (request.addSheet) {
      const { sheetId, title } = request.addSheet.properties;
      this.tabs.set(sheetId, { title, rows: [] });
    } else if (!request.updateDimensionProperties) {
      throw new Error(`가짜 시트가 모르는 요청: ${JSON.stringify(request)}`);
    }
  }
}

export const emptySheet = (items: Cell[][] = []) =>
  new FakeGoogle({
    1001: { title: 'items', rows: [['기록날짜', '물건이름', '구매여부', 'id'], ...items] },
    1002: { title: 'settings', rows: [['intervalDays', 'hour', 'nextAt']] },
    1003: {
      title: 'subscriptions',
      rows: [['endpoint', 'p256dh', 'auth', 'device', 'createdAt', 'origin']],
    },
  });
