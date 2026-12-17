import { cell, TABS } from '../src/sheets.ts';

type Options = { spreadsheetId: string; token: () => Promise<string>; fetch: typeof fetch };

/** 앱이 쓰는 탭 중 없는 것만 만들고, 만든 탭의 이름을 돌려준다. */
export async function createTabs({ spreadsheetId, token, fetch }: Options): Promise<string[]> {
  const call = async (path: string, init?: RequestInit): Promise<any> => {
    const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' },
    });
    if (!response.ok) throw new Error(`구글 시트 오류 (${response.status}): ${await response.text()}`);
    return response.json();
  };

  const { sheets } = await call('?fields=sheets.properties(sheetId,title)');
  const existing: { sheetId: number; title: string }[] = sheets.map((s: any) => s.properties);

  const created: string[] = [];
  const requests: object[] = [];
  for (const [title, { sheetId, headers }] of Object.entries(TABS)) {
    if (existing.some((tab) => tab.sheetId === sheetId)) continue;
    if (existing.some((tab) => tab.title === title)) {
      throw new Error(`'${title}'라는 다른 탭이 이미 있어요. 이름을 바꾸거나 빈 시트를 써주세요.`);
    }
    created.push(title);
    requests.push(
      { addSheet: { properties: { sheetId, title, gridProperties: { frozenRowCount: 1 } } } },
      {
        updateCells: {
          start: { sheetId, rowIndex: 0, columnIndex: 0 },
          rows: [{ values: headers.map(cell) }],
          fields: 'userEnteredValue',
        },
      },
    );
    if (title === 'items') {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: 'COLUMNS', startIndex: 3, endIndex: 4 },
          properties: { hiddenByUser: true },
          fields: 'hiddenByUser',
        },
      });
    }
  }
  if (requests.length) await call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
  return created;
}
