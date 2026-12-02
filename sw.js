// SplitApp – service worker só para notificações (não guarda páginas em cache: o app continua sempre atualizado)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {} } catch (x) { d = { corpo: e.data ? e.data.text() : '' } }
  e.waitUntil(self.registration.showNotification(d.titulo || 'SplitApp', {
    body: d.corpo || '', icon: '/assets/img/icone-192.png', badge: '/assets/img/badge-96.png', lang: 'pt-BR',
    tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || '/' }
  }));
});

// tocar na notificação abre (ou traz para a frente) o app na tela do grupo
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => new URL(x.url).origin === self.location.origin);
    // app já aberto: pede que ele mesmo troque de tela, sem criar página nova no histórico (senão o "Fechar" do app deixa de fechar)
    if (c) { c.postMessage({ tipo: 'abrir', url }); return c.focus().catch(() => null) }
    return self.clients.openWindow(url);
  }));
});
