import { installGuide, pushState, refreshPush, sendTestPush, turnPushOff, turnPushOn } from './device.js';
import { api, SignedOut } from './api.js';

const $ = (id) => document.getElementById(id);
const SHOWN_DONE = 50; // 산 것은 계속 쌓이므로 최근 것만 그린다

let items = [];
let changes = 0; // 목록을 불러오는 사이에 바뀐 게 있으면 옛 응답을 버리기 위한 번호

/* ---------- 공통 ---------- */

let toastTimer;
function toast(message) {
  const box = $('toast');
  box.textContent = message;
  // 열려 있는 설정창보다 위에 보이도록 매번 다시 띄운다.
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.hidePopover(), 3500);
}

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
}

function load() {
  const before = changes;
  return attempt(async () => {
    const latest = await api('GET', '/items');
    if (before !== changes) return;
    items = latest;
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
  await change(() => api('PATCH', `/items/${item.id}`, { bought }));
}

async function removeItem(item) {
  if (!confirm(`'${item.name}' 지울까요?`)) return;
  items = items.filter((other) => other !== item);
  render();
  await change(() => api('DELETE', `/items/${item.id}`));
}

/* ---------- 알림 설정 ---------- */

const hourLabel = (hour) =>
  hour === 0 ? '밤 12시' : hour === 12 ? '낮 12시' : `${hour < 12 ? '오전' : '오후'} ${hour % 12}시`;

$('hour').append(...Array.from({ length: 24 }, (_, hour) => new Option(hourLabel(hour), hour)));

function showSettings({ intervalDays, hour, nextAt }) {
  $('interval').value = intervalDays;
  $('hour').value = hour;
  const day = new Date(nextAt).toLocaleDateString('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  });
  $('next-alert').textContent = `다음 알림은 ${day} ${hourLabel(hour)}예요.`;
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
  if (document.visibilityState === 'visible' && !$('app').hidden) load();
});

if (localStorage.getItem('signedIn')) showApp();
else showLogin();
