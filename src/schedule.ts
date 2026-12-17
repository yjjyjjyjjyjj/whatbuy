const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KST = 9 * HOUR; // 한국은 서머타임이 없어 항상 UTC+9

export function kstDate(now: number): string {
  return new Date(now + KST).toISOString().slice(0, 10);
}

/** now 이후로 처음 돌아오는 한국 시간 hour시 정각 */
export function firstAlertAt(now: number, hour: number): number {
  const midnight = Math.floor((now + KST) / DAY) * DAY - KST;
  const today = midnight + hour * HOUR;
  return today > now ? today : today + DAY;
}

/** due에서 intervalDays 간격으로 나아가 now보다 뒤인 첫 시각 */
export function advance(due: number, intervalDays: number, now: number): number {
  const step = intervalDays * DAY;
  const missed = Math.max(0, Math.floor((now - due) / step));
  return due + (missed + 1) * step;
}
