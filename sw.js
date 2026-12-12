// Service Worker: تشغيل البرنامج كتطبيق على الموبايل (الصفحات بس - البيانات لا تُخزن أبداً)
const CACHE = 'lawoffice-cloud-v1';
const SHELL = ['./', './index.html', './app.js', './backend.js', './config.js', './vendor/supabase.js', './style.css', './manifest.webmanifest', './icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return; // Supabase والمستندات: من غير تخزين
  e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html'))));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const link = './' + (e.notification.data?.link || '#/');
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => { for (const c of cs) { c.navigate(link); return c.focus(); } return self.clients.openWindow(link); }));
});
