// 처음 한 번 실행한다: npm run setup
// 물어보는 값으로 .dev.vars를 만들고, 구글 시트에 필요한 탭을 만든다.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseEnv } from 'node:util';
import { createTokenSource } from '../src/google-auth.ts';
import { createTabs } from './sheet-tabs.ts';

const FILE = '.dev.vars';

async function askSecrets(): Promise<void> {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (question: string, parse: (answer: string) => string): Promise<string> => {
    for (;;) {
      try {
        return parse((await prompt.question(question)).trim());
      } catch (error) {
        console.log(`  ${(error as Error).message}`);
      }
    }
  };

  const account = await ask('서비스 계정 JSON 키 파일 경로: ', (path) => {
    const json = JSON.parse(readFileSync(path.replace(/^["']|["']$/g, ''), 'utf8'));
    if (!json.client_email || !json.private_key) throw new Error('서비스 계정 키 파일이 아니에요.');
    return JSON.stringify({ client_email: json.client_email, private_key: json.private_key });
  });
  console.log(`\n  시트의 [공유]에서 이 주소를 편집자로 추가해 주세요:\n  ${JSON.parse(account).client_email}\n`);
  const sheetId = await ask('구글 시트 주소(추가한 뒤 붙여넣기): ', (url) => {
    const id = /\/d\/([\w-]+)/.exec(url)?.[1];
    if (!id) throw new Error('https://docs.google.com/spreadsheets/d/... 형태의 주소가 필요해요.');
    return id;
  });
  const password = await ask('둘이 쓸 비밀번호(12자 이상): ', (value) => {
    if (value.length < 12) throw new Error('12자 이상으로 정해주세요.');
    if (value.includes("'")) throw new Error("작은따옴표(')는 쓸 수 없어요.");
    return value;
  });
  prompt.close();

  const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const secrets = {
    APP_PASSWORD: password,
    SESSION_SECRET: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'),
    SHEET_ID: sheetId,
    GOOGLE_SERVICE_ACCOUNT: account,
    VAPID_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)),
  };
  writeFileSync(FILE, Object.entries(secrets).map(([name, value]) => `${name}='${value}'\n`).join(''));
  console.log(`\n${FILE} 파일을 만들었어요. 비밀 값이 들어 있으니 공유하지 마세요.`);
}

if (existsSync(FILE)) console.log(`${FILE} 파일이 이미 있어 그대로 써요. 처음부터 다시 하려면 지우고 실행하세요.`);
else await askSecrets();

const env = parseEnv(readFileSync(FILE, 'utf8'));
try {
  const created = await createTabs({
    spreadsheetId: env.SHEET_ID!,
    token: createTokenSource(env.GOOGLE_SERVICE_ACCOUNT!),
    fetch,
  });
  console.log(created.length ? `시트에 탭을 만들었어요: ${created.join(', ')}` : '시트는 이미 준비되어 있어요.');
} catch (error) {
  console.error(`\n${(error as Error).message}`);
  console.error('시트 공유와 Google Sheets API 사용 설정을 확인한 뒤 npm run setup을 다시 실행하세요.');
  process.exitCode = 1;
}
