import { expect, test } from 'vitest';
import { reminderMessage } from '../src/push.ts';

test('살 물건의 개수와 이름을 담는다', () => {
  expect(reminderMessage(['휴지', '우유', '계란'])).toEqual({
    title: '살 거 3개 있어요',
    body: '휴지, 우유, 계란',
    count: 3,
  });
});

test('5개까지는 모두 보여준다', () => {
  expect(reminderMessage(['a', 'b', 'c', 'd', 'e']).body).toBe('a, b, c, d, e');
});

test('5개가 넘으면 나머지는 개수로 줄인다', () => {
  expect(reminderMessage(['a', 'b', 'c', 'd', 'e', 'f', 'g']).body).toBe('a, b, c, d, e 외 2개');
});

test('홈 화면 아이콘 숫자로 쓸 개수를 함께 보낸다', () => {
  expect(reminderMessage(['a', 'b', 'c', 'd', 'e', 'f', 'g']).count).toBe(7);
});
