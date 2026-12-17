import { describe, expect, test } from 'vitest';
import { advance, firstAlertAt, kstDate } from '../src/schedule.ts';

const kst = (s: string) => Date.parse(`${s}+09:00`);

describe('firstAlertAt: 설정을 저장한 직후의 첫 알림', () => {
  test('정한 시각이 아직 안 지났으면 오늘이다', () => {
    expect(firstAlertAt(kst('2026-12-18T10:00:00'), 19)).toBe(kst('2026-12-18T19:00:00'));
  });
  test('정한 시각이 지났으면 내일이다', () => {
    expect(firstAlertAt(kst('2026-12-18T19:30:00'), 19)).toBe(kst('2026-12-19T19:00:00'));
  });
  test('정확히 그 시각이면 내일이다', () => {
    expect(firstAlertAt(kst('2026-12-18T19:00:00'), 19)).toBe(kst('2026-12-19T19:00:00'));
  });
  test('UTC로는 전날인 한국 새벽에도 한국 날짜를 기준으로 한다', () => {
    expect(firstAlertAt(kst('2026-12-18T01:00:00'), 7)).toBe(kst('2026-12-18T07:00:00'));
  });
  test('연말에는 다음 해로 넘어간다', () => {
    expect(firstAlertAt(kst('2026-12-31T23:30:00'), 0)).toBe(kst('2027-01-01T00:00:00'));
  });
});

describe('advance: 알림을 보낸 뒤의 다음 알림', () => {
  test('월말을 넘어 N일 뒤 같은 시각이다', () => {
    const due = kst('2027-02-27T19:00:00');
    expect(advance(due, 3, due)).toBe(kst('2027-03-02T19:00:00'));
  });
  test('여러 주기를 놓쳤으면 원래 간격을 지키며 미래로 건너뛴다', () => {
    expect(advance(kst('2026-12-01T19:00:00'), 3, kst('2026-12-08T10:00:00'))).toBe(
      kst('2026-12-10T19:00:00'),
    );
  });
  test('늦게 보냈어도 정한 시각은 밀리지 않는다', () => {
    expect(advance(kst('2026-12-18T19:00:00'), 1, kst('2026-12-18T21:00:00'))).toBe(
      kst('2026-12-19T19:00:00'),
    );
  });
});

test('kstDate는 한국 날짜를 돌려준다', () => {
  expect(kstDate(Date.parse('2026-12-17T16:00:00Z'))).toBe('2026-12-18');
});
