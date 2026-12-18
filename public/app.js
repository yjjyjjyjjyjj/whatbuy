import { installGuide, pushState, refreshPush, sendTestPush, turnPushOff, turnPushOn } from './device.js';
import { api, SignedOut } from './api.js';

const $ = (id) => document.getElementById(id);
const SHOWN_DONE = 50; // 산 것은 계속 쌓이므로 최근 것만 그린다

let items = [];
let changes = 0; // 목록을 불러오는 사이에 바뀐 게 있으면 옛 응답을 버리기 위한 번호

/* ---------- 공통 ---------- */

let toastTimer;
let toastAction = null; // 되돌리기가 달린 토스트: { undo, commit }

/** 띄워 둔 토스트를 닫는다. 되돌리지 않았으면 미뤄 둔 일을 마저 한다. */
function closeToast() {
  clearTimeout(toastTimer);
  const action = toastAction;
  toastAction = null;
  if ($('toast').matches(':popover-open')) $('toast').hidePopover();
  action?.commit?.();
}

/** undo를 주면 '되돌리기' 버튼을 함께 보여준다. commit은 되돌리지 않고 닫힐 때 실행된다. */
function toast(message, action = null) {
  closeToast();
  $('toast-text').textContent = message;
  $('toast-undo').hidden = !action;
  toastAction = action;
  // 열려 있는 설정창보다 위에 보이도록 매번 다시 띄운다.
  $('toast').showPopover();
  toastTimer = setTimeout(closeToast, action ? 5000 : 3500);
}

$('toast-undo').addEventListener('click', () => {
  const action = toastAction;
  toastAction = null;
  closeToast();
  action?.undo();
});

/** 실패를 화면에 알리면서 실행한다. 성공하면 true */
async function attempt(action) {
  try {
    await action();
    return true;
  } catch (error) {
    if (error instanceof SignedOut) showLogin();
    else toast(error.message);
    return false;
  }
}

/** 버튼을 잠그고 실행한다. */
async function withButton(button, action) {
  button.disabled = true;
  await attempt(action);
  button.disabled = false;
}

/* ---------- 로그인 ---------- */

function showLogin() {
  localStorage.removeItem('signedIn');
  if ($('settings').open) $('settings').close();
  $('app').hidden = true;
  $('login').hidden = false;
}

async function showApp() {
  localStorage.setItem('signedIn', 'yes');
  $('login').hidden = true;
  $('app').hidden = false;
  if (await load()) {
    loadNextAlert();
    await refreshPush().catch(console.error); // 알림 갱신 실패로 목록 사용을 방해하지 않는다
    await renderNudge();
  }
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter ?? event.target.querySelector('button');
  $('login-error').textContent = '';
  button.disabled = true;
  try {
    await api('POST', '/login', { password: $('password').value });
    $('password').value = '';
    showApp();
  } catch (error) {
    $('login-error').textContent =
      error instanceof SignedOut ? '비밀번호가 맞지 않아요.' : error.message;
  }
  button.disabled = false;
});

/* ---------- 목록 ---------- */

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });

function dateLabel(date) {
  if (date === today()) return '오늘';
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date) ?? [];
  if (!year) return date; // 시트에 직접 적은 날짜는 적힌 그대로
  const short = `${Number(month)}월 ${Number(day)}일`;
  return year === today().slice(0, 4) ? short : `${year}년 ${short}`;
}

function row(item) {
  const li = $('item').content.cloneNode(true).querySelector('li');
  const checkbox = li.querySelector('input');
  li.dataset.id = item.id;
  li.querySelector('.name').textContent = item.name;
  li.querySelector('time').textContent = dateLabel(item.date);
  checkbox.checked = item.bought;
  checkbox.disabled = Boolean(item.saving);
  checkbox.addEventListener('change', () => setBought(item, checkbox.checked));
  const remove = li.querySelector('.remove');
  remove.setAttribute('aria-label', `${item.name} 지우기`);
  remove.disabled = Boolean(item.saving);
  remove.addEventListener('click', () => removeItem(item));
  return li;
}

function render() {
  const newestFirst = items.toReversed();
  const todo = newestFirst.filter((item) => !item.bought);
  const done = newestFirst.filter((item) => item.bought);
  $('todo').replaceChildren(...todo.map(row));
  $('done').replaceChildren(...done.slice(0, SHOWN_DONE).map(row));
  $('todo-count').textContent = todo.length || '';
  $('done-count').textContent = done.length;
  $('todo-empty').hidden = todo.length > 0;
  $('done-box').hidden = done.length === 0;
  $('loading').hidden = true;
  // 홈 화면 아이콘에 남은 개수를 띄운다. 알림을 허용한 기기에서만 된다.
  navigator.setAppBadge?.(todo.length).catch(() => {});
}

function load() {
  const before = changes;
  return attempt(async () => {
    const latest = await api('GET', '/items');
    if (before !== changes) return;
    // 지우기를 되돌릴 수 있는 동안에는 서버에 남아 있어도 숨긴다.
    items = latest.filter((item) => item.id !== removing?.id);
    render();
  });
}

/** 화면을 먼저 바꾸고 서버에 저장한다. 실패하면 서버의 목록으로 되돌린다. */
async function change(save) {
  changes++;
  const ok = await attempt(save);
  changes++;
  if (!ok && !$('app').hidden) await load();
}

$('add-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('name');
  const name = input.value.trim();
  if (!name) return;
  input.value = '';
  input.focus();

  const draft = { id: crypto.randomUUID(), date: today(), name, bought: false, saving: true };
  items.push(draft);
  render();
  await change(async () => {
    try {
      const { item, duplicate } = await api('POST', '/items', { name });
      items = items.filter((other) => other !== draft && other.id !== item.id);
      items.push(item);
      if (duplicate) toast(`${item.name}, 이미 적혀 있어요.`);
      render();
    } catch (error) {
      items = items.filter((other) => other !== draft);
      render();
      if (!input.value) input.value = name; // 다시 치지 않아도 되게 돌려준다
      throw error;
    }
  });
});

async function setBought(item, bought) {
  item.bought = bought;
  // 줄이 그어지는 걸 보여준 뒤에 옮긴다.
  setTimeout(render, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450);
  if (bought) {
    // 그사이 목록을 새로 불러왔을 수 있으니 지금 목록에서 같은 물건을 찾는다.
    const undo = () => setBought(items.find((other) => other.id === item.id) ?? item, false);
    toast(`${item.name}, 샀어요.`, { undo });
  }
  await change(() => api('PATCH', `/items/${item.id}`, { bought }));
}

let removing = null; // 되돌리기를 기다리며 아직 서버에서 지우지 않은 물건

/** 화면에서 바로 지우고, 되돌리기 토스트가 닫힐 때 서버에서 지운다. */
function removeItem(item) {
  const index = items.indexOf(item);
  items = items.filter((other) => other !== item);
  render();
  toast(`${item.name}, 지웠어요.`, {
    undo() {
      removing = null;
      items.splice(index, 0, item);
      render();
    },
    commit() {
      removing = null;
      change(() => api('DELETE', `/items/${item.id}`));
    },
  });
  removing = item;
}

/* ---------- 알림 설정 ---------- */

const hourLabel = (hour) =>
  hour === 0 ? '밤 12시' : hour === 12 ? '낮 12시' : `${hour < 12 ? '오전' : '오후'} ${hour % 12}시`;

$('hour').append(...Array.from({ length: 24 }, (_, hour) => new Option(hourLabel(hour), hour)));

function showSettings(settings) {
  $('interval').value = settings.intervalDays;
  $('hour').value = settings.hour;
  showNextAlert(settings);
}

function showNextAlert({ hour, nextAt }) {
  const day = new Date(nextAt).toLocaleDateString('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  });
  $('next-alert').textContent = `다음 알림은 ${day} ${hourLabel(hour)}예요.`;
  $('next-main').textContent = `다음 알림 ${day} ${hourLabel(hour)}`;
  $('next-main').hidden = false;
}

/** 메인 화면에 다음 알림 시각을 띄운다. 실패해도 목록 사용에는 지장이 없으니 조용히 넘어간다. */
function loadNextAlert() {
  api('GET', '/settings').then(showNextAlert, () => {});
}

async function renderPush() {
  const state = await pushState();
  const message = {
    on: '알림을 받고 있어요.',
    off: '아직 알림을 받지 않아요.',
    denied: '알림이 차단되어 있어요. 휴대폰 설정에서 뭐사지의 알림을 허용한 뒤 다시 열어주세요.',
    install: '홈 화면에 추가한 뒤 그 아이콘으로 열어야 알림을 켤 수 있어요.',
    unsupported: '이 브라우저에서는 알림을 받을 수 없어요.',
  };
  $('push-status').textContent = message[state];
  $('push-on').hidden = state !== 'off';
  $('push-test').hidden = $('push-off').hidden = state !== 'on';
}

async function renderNudge() {
  const text = {
    off: '이 기기는 아직 알림을 받지 않아요. 눌러서 켜기',
    install: '홈 화면에 추가하면 알림을 받을 수 있어요. 방법 보기',
  }[await pushState()];
  $('nudge').hidden = !text;
  $('nudge').textContent = text ?? '';
}

async function openSettings() {
  $('settings').showModal();
  await renderPush();
  await attempt(async () => showSettings(await api('GET', '/settings')));
}

$('open-settings').addEventListener('click', openSettings);
$('nudge').addEventListener('click', openSettings);
$('close-settings').addEventListener('click', () => $('settings').close());
$('settings').addEventListener('click', (event) => {
  if (event.target !== $('settings')) return;
  const box = $('settings').getBoundingClientRect();
  if (event.clientY < box.top || event.clientX < box.left || event.clientX > box.right) $('settings').close();
});

$('cycle-form').addEventListener('submit', (event) => {
  event.preventDefault();
  withButton(event.submitter, async () => {
    showSettings(
      await api('PUT', '/settings', {
        intervalDays: $('interval').valueAsNumber,
        hour: Number($('hour').value),
      }),
    );
    toast('주기를 저장했어요.');
  });
});

const pushButton = (id, action, done) =>
  $(id).addEventListener('click', (event) =>
    withButton(event.currentTarget, async () => {
      try {
        await action();
        toast(done);
      } finally {
        await renderPush();
        await renderNudge();
      }
    }),
  );

pushButton('push-on', turnPushOn, '이제 이 기기로 알림이 와요.');
pushButton('push-off', turnPushOff, '이 기기의 알림을 껐어요.');
pushButton('push-test', sendTestPush, '보냈어요. 곧 알림이 와요.');

/* ---------- 시작 ---------- */

installGuide(document.querySelectorAll('[data-install]'));

// 다른 사람이 적은 것이 보이도록 앱으로 돌아올 때마다 새로 불러온다.
document.addEventListener('visibilitychange', () => {
  // 앱을 내리면 되돌리기를 기다리던 지우기를 바로 마친다.
  if (document.visibilityState === 'hidden') closeToast();
  else if (!$('app').hidden) load().then((ok) => ok && loadNextAlert());
});

if (localStorage.getItem('signedIn')) showApp();
else showLogin();
