const MAX_NAMES = 5;

export type PushContent = { title: string; body: string };

export function reminderMessage(names: string[]): PushContent {
  const rest = names.length - MAX_NAMES;
  return {
    title: `살 거 ${names.length}개 있어요`,
    body: names.slice(0, MAX_NAMES).join(', ') + (rest > 0 ? ` 외 ${rest}개` : ''),
  };
}
