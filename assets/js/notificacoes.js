/* SplitApp – notificações no celular (Web Push): ativar, conferir, testar e desativar neste aparelho */
'use strict';
(function () {
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const suporta = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const instalado = () => !!(window.SplitAppInstalado && window.SplitAppInstalado());
  const api = () => (window.REMOTO && window.REMOTO.push) || null;
  let reg = null;
  async function registro() { if (reg) return reg; reg = await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; return reg }
  const bytes = s => { const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)) };
  const iguais = (a, b) => { if (!a || !b) return false; const x = new Uint8Array(a), y = new Uint8Array(b); return x.length === y.length && x.every((v, i) => v === y[i]) };
  const aparelho = () => { const u = navigator.userAgent; return (/Android/.test(u) ? 'Android' : IOS ? 'iPhone/iPad' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : 'Outro') + (instalado() ? ' · app' : ' · navegador') };

  // 'ativo' | 'inativo' | 'bloqueado' | 'ios-instalar' (iPhone: só com o app na tela de início) | 'sem-suporte'
  async function estado() {
    if (!api()) return 'sem-suporte';
    if (!suporta()) return IOS && !instalado() ? 'ios-instalar' : 'sem-suporte';
    if (Notification.permission === 'denied') return 'bloqueado';
    if (Notification.permission !== 'granted') return 'inativo';
    const s = await (await registro()).pushManager.getSubscription();
    if (!s) return 'inativo';
    try { const j = await api().situacao(s.endpoint); if (!j.ativa) await api().inscrever(Object.assign(s.toJSON(), { aparelho: aparelho() })) } catch (e) { }
    return 'ativo';
  }
  async function ativar() {
    const p = await Notification.requestPermission();
    if (p !== 'granted') throw new Error(p === 'denied' ? 'bloqueado' : 'Você não autorizou as notificações.');
    const r = await registro(), { chave } = await api().chave(), k = bytes(chave);
    let s = await r.pushManager.getSubscription();
    if (s && s.options && s.options.applicationServerKey && !iguais(s.options.applicationServerKey, k)) { await s.unsubscribe(); s = null }   // chave do servidor mudou
    s = s || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
    await api().inscrever(Object.assign(s.toJSON(), { aparelho: aparelho() }));
  }
  async function desativar() {
    const s = await (await registro()).pushManager.getSubscription();
    if (s) { try { await api().cancelar(s.endpoint) } catch (e) { } await s.unsubscribe() }
  }
  // toque numa notificação com o app aberto: troca de tela substituindo a atual (o histórico continua com uma página só)
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
    const d = e.data || {};
    if (d.tipo !== 'abrir' || !d.url) return;
    let h = '#/'; try { h = new URL(d.url, location.href).hash || '#/' } catch (x) { }
    if (window.SplitAppNavegar) window.SplitAppNavegar(h); else location.replace(h);
  });
  window.SplitAppNotif = { estado, ativar, desativar, testar: () => api().testar() };
})();
