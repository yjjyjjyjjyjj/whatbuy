// 알림을 받기 위한 서비스 워커. 화면 캐시는 하지 않는다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let content = { title: '뭐사지', body: '살 것을 확인해 보세요.' };
  try {
    content = event.data.json();
  } catch {
    // 내용을 못 읽어도 알림은 반드시 띄운다. 안 띄우면 iOS가 알림 권한을 거둬 간다.
  }
  event.waitUntil(
    self.registration.showNotification(content.title, {
      body: content.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: 'reminder',
      renotify: true,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      return open ? open.focus() : self.clients.openWindow('/');
    })(),
  );
});
