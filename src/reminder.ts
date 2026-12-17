import { reminderMessage, type Sender } from './push.ts';
import { advance, firstAlertAt } from './schedule.ts';
import type { Settings, Store } from './sheets.ts';

export const defaultSettings = (now: number): Settings => ({
  intervalDays: 3,
  hour: 19,
  nextAt: firstAlertAt(now, 19),
});

/** 매시 정각에 실행된다. 알림 시각이 지났으면 안 산 물건을 모든 기기에 알린다. */
export async function runReminder({ store, send, now }: { store: Store; send: Sender; now: number }) {
  const settings = await store.getSettings();
  if (!settings) return store.saveSettings(defaultSettings(now));
  if (now < settings.nextAt) return;

  const names = (await store.listItems()).filter((item) => !item.bought).map((item) => item.name);
  if (names.length) {
    const devices = await store.listSubscriptions();
    const results = await Promise.all(devices.map((device) => send(device, reminderMessage(names))));
    for (const [i, device] of devices.entries()) {
      if (results[i] === 'gone') await store.removeSubscription(device.endpoint);
    }
    // 아무도 못 받았으면 nextAt을 그대로 두어 다음 정각에 다시 시도한다.
    if (results.includes('failed') && !results.includes('sent')) return;
  }
  await store.saveSettings({
    ...settings,
    nextAt: advance(settings.nextAt, settings.intervalDays, now),
  });
}
