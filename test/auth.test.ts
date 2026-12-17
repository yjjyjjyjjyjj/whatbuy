import { describe, expect, test } from 'vitest';
import { issueSession, passwordMatches, SESSION_SECONDS, verifySession } from '../src/auth.ts';

const keys = { APP_PASSWORD: 'correct horse', SESSION_SECRET: 'test-secret' };
const now = Date.parse('2026-12-18T00:00:00Z');

test('비밀번호가 같을 때만 통과한다', async () => {
  expect(await passwordMatches('correct horse', keys)).toBe(true);
  expect(await passwordMatches('correct hors', keys)).toBe(false);
  expect(await passwordMatches('', keys)).toBe(false);
});

test('서버에 비밀번호가 설정되지 않았으면 빈 비밀번호로도 통과할 수 없다', async () => {
  expect(await passwordMatches('', { ...keys, APP_PASSWORD: '' })).toBe(false);
});

describe('세션', () => {
  test('30일 직전까지 유효하고 30일이 되면 만료된다', async () => {
    const token = await issueSession(keys, now);
    expect(SESSION_SECONDS).toBe(30 * 24 * 60 * 60);
    expect(await verifySession(token, keys, now + SESSION_SECONDS * 1000 - 1000)).toBe(true);
    expect(await verifySession(token, keys, now + SESSION_SECONDS * 1000)).toBe(false);
  });
  test('만료 시각을 고친 쿠키는 거부한다', async () => {
    const [exp, sig] = (await issueSession(keys, now)).split('.');
    expect(await verifySession(`${Number(exp) + 9999}.${sig}`, keys, now)).toBe(false);
  });
  test('비밀번호를 바꾸면 기존 세션은 무효가 된다', async () => {
    const token = await issueSession(keys, now);
    expect(await verifySession(token, { ...keys, APP_PASSWORD: 'changed' }, now)).toBe(false);
  });
  test.each([undefined, '', 'abc', '.', '99999999999.', '99999999999.!!'])(
    '형식이 잘못된 쿠키 %s 는 거부한다',
    async (token) => {
      expect(await verifySession(token, keys, now)).toBe(false);
    },
  );
});
