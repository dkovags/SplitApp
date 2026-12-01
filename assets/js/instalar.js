/* SplitApp – convite para instalar o app (ícone na tela inicial, abre em tela cheia pelo manifest.webmanifest).
   Android e computador (Chrome, Edge): botão "Instalar", com o diálogo do próprio navegador.
   iPhone e iPad: o Safari não tem diálogo de instalação, então o aviso explica o caminho pelo menu Compartilhar.
   Só aparece depois do login, fora do app instalado, e some por 30 dias ao tocar em "Agora não". */
(function () {
  var instalado = function () {
    return window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true;
  };
  if (instalado()) { document.documentElement.classList.add('instalado'); return; }

  var CHAVE = 'sa_instalar_ate';
  try { if (+localStorage.getItem(CHAVE) > Date.now()) return; } catch (e) { }

  var ua = navigator.userAgent;
  var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var caixa = null, evento = null;

  function esconder() { if (caixa) { caixa.remove(); caixa = null; } }
  function dispensar() {
    try { localStorage.setItem(CHAVE, String(Date.now() + 30 * 86400000)); } catch (e) { }
    esconder();
  }
  // espera a tela do app aparecer (depois do login) antes de mostrar o aviso
  function quandoNoApp(fn) {
    var app = document.getElementById('app');
    if (!app) return;
    if (!app.hidden) return fn();
    var obs = new MutationObserver(function () { if (!app.hidden) { obs.disconnect(); fn(); } });
    obs.observe(app, { attributes: true, attributeFilter: ['hidden'] });
  }
  function mostrar(texto, instalar) {
    if (caixa) return;
    caixa = document.createElement('div');
    caixa.id = 'instalar';
    caixa.setAttribute('role', 'region');
    caixa.setAttribute('aria-label', 'Instalar o SplitApp');
    var img = document.createElement('img');
    img.src = 'assets/img/favicon.svg?v=1'; img.alt = ''; img.width = 40; img.height = 40;
    var p = document.createElement('p');
    p.innerHTML = texto;
    var botoes = document.createElement('div');
    botoes.className = 'instalar-botoes';
    if (instalar) {
      var b = document.createElement('button');
      b.className = 'btn sm'; b.type = 'button'; b.textContent = 'Instalar';
      b.onclick = instalar;
      botoes.appendChild(b);
    }
    var n = document.createElement('button');
    n.className = 'btn alt sm'; n.type = 'button'; n.textContent = 'Agora não';
    n.onclick = dispensar;
    botoes.appendChild(n);
    caixa.appendChild(img); caixa.appendChild(p); caixa.appendChild(botoes);
    document.body.appendChild(caixa);
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    evento = e;
    quandoNoApp(function () {
      mostrar('<b>Instale o SplitApp</b> para abrir direto do ícone, em tela cheia.', function () {
        var ev = evento; evento = null; esconder();
        if (!ev) return;
        ev.prompt();
        ev.userChoice.then(function (r) { if (r && r.outcome === 'dismissed') dispensar(); }).catch(function () { });
      });
    });
  });
  window.addEventListener('appinstalled', esconder);

  if (ios) quandoNoApp(function () {
    mostrar('<b>Instale o SplitApp</b> para abrir em tela cheia: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.');
  });
})();
