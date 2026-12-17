// 기기마다 다른 것들: 홈 화면 설치와 푸시 알림
import { api } from './api.js';

const isIos =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // 데스크톱으로 위장하는 iPad
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// ready는 등록에 실패하면 영원히 기다리므로 등록 결과를 직접 기다린다.
const registered = canPush
  ? navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready)
  : undefined;
registered?.catch(() => {});

async function currentSubscription() {
  return (await registered)?.pushManager.getSubscription() ?? null;
}

/** 'on' | 'off' | 'denied' | 'install' | 'unsupported' */
export async function pushState() {
  if (isIos && !isInstalled()) return 'install';
  if (!canPush) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const subscription = await currentSubscription().catch(() => null);
  return subscription && localStorage.getItem('push') === 'on' ? 'on' : 'off';
}

async function subscribe() {
  const { pushManager } = await registered;
  const { pushKey } = await api('GET', '/settings');
  const options = { userVisibleOnly: true, applicationServerKey: pushKey };
  try {
    return await pushManager.subscribe(options);
  } catch (error) {
    if (error.name !== 'InvalidStateError') throw error;
    // 서버의 푸시 키가 바뀐 경우: 옛 등록을 버리고 새로 만든다.
    await (await pushManager.getSubscription())?.unsubscribe();
    return pushManager.subscribe(options);
  }
}

export async function turnPushOn() {
  // iOS는 누른 직후에만 권한을 물을 수 있으므로 다른 기다림보다 먼저 묻는다.
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('알림을 허용해야 받을 수 있어요.');
  }
  let subscription;
  try {
    subscription = await subscribe();
  } catch (error) {
    console.error(error);
    throw new Error('알림을 켜지 못했어요. 잠시 뒤 다시 해주세요.');
  }
  await api('POST', '/subscriptions', subscription.toJSON());
  localStorage.setItem('push', 'on');
}

export async function turnPushOff() {
  const subscription = await currentSubscription();
  localStorage.removeItem('push');
  if (!subscription) return;
  await api('DELETE', '/subscriptions', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

export async function sendTestPush() {
  const subscription = await currentSubscription();
  await api('POST', '/push/test', { endpoint: subscription?.endpoint });
}

/** 기기의 등록 정보는 바뀌거나 사라질 수 있어, 앱을 열 때마다 서버에 다시 알린다. */
export async function refreshPush() {
  if (!canPush || localStorage.getItem('push') !== 'on' || Notification.permission !== 'granted') return;
  const subscription = (await currentSubscription()) ?? (await subscribe());
  await api('POST', '/subscriptions', subscription.toJSON());
}

/** 아직 설치하지 않은 기기에 맞는 설치 방법을 보여준다. */
export function installGuide(boxes) {
  if (isInstalled()) return;
  const heading = () => Object.assign(document.createElement('h3'), { textContent: '홈 화면에 추가' });

  if (isIos) {
    for (const box of boxes) {
      const steps = document.createElement('ol');
      steps.className = 'steps';
      for (const text of [
        'Safari에서 공유 버튼을 눌러요.',
        "'홈 화면에 추가'를 눌러요.",
        '홈 화면의 뭐사지 아이콘으로 열고 로그인해요.',
      ]) {
        steps.append(Object.assign(document.createElement('li'), { textContent: text }));
      }
      const note = Object.assign(document.createElement('p'), {
        className: 'hint',
        textContent: '아이폰은 이렇게 추가해야 알림이 와요. (iOS 16.4 이상)',
      });
      box.replaceChildren(heading(), steps, note);
      box.hidden = false;
    }
    return;
  }

  // 안드로이드와 PC의 Chrome은 설치할 수 있을 때 이 이벤트로 알려준다.
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    for (const box of boxes) {
      const button = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'outline',
        textContent: '뭐사지 설치하기',
      });
      button.addEventListener('click', () => event.prompt());
      box.replaceChildren(heading(), button);
      box.hidden = false;
    }
  });
  addEventListener('appinstalled', () => boxes.forEach((box) => (box.hidden = true)));
}
