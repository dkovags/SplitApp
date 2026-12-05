// SplitApp – camada de sessão e dados do navegador.
// Login (Google, feito pela API PHP), carga do estado e gravação por item: só o que mudou vai para a API.
// A API aplica as regras (permissões, validação, saldos, consolidação); a tela continua respondendo na hora
// porque trabalha sobre o estado em memória e grava em segundo plano.
// Teste local sem servidor: http://localhost:8000/?local=1 (&email=fulano@gmail.com entra como convidado).
// API local: http://localhost:8000/?api=http://localhost:8080
const DONO = 'kovags@gmail.com';
const API_PADRAO = 'https://kovags.com/api/splitapp';
const $ = id => document.getElementById(id);
const gmsg = $('gateMsg'), gbtn = $('entrar');
const st = t => { $('salvo').textContent = t };
const qs = new URLSearchParams(location.search);
const emLocalhost = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = (emLocalhost && qs.get('api')) || API_PADRAO;

// app instalado: ícone da Tela de Início ou APK (Trusted Web Activity, que abre com referrer android-app://)
function appInstalado() {
  try { if (document.referrer.startsWith('android-app://')) sessionStorage.setItem('sa_app', '1') } catch (e) { }
  let twa = false; try { twa = sessionStorage.getItem('sa_app') === '1' } catch (e) { }
  return twa || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true;
}
function avisar(txt) {
  let t = document.getElementById('aviso-app'); if (t) t.remove();
  t = document.createElement('div'); t.id = 'aviso-app'; t.setAttribute('role', 'status'); t.textContent = txt;
  document.body.appendChild(t); setTimeout(() => t.remove(), 5000);
}
window.SplitAppInstalado = appInstalado;

// App Android instalado (APK ou Tela de Início): o Chrome só deixa a página fechar o app quando o histórico tem
// uma única entrada. Por isso, trocar de tela substitui o endereço em vez de empilhar, e o botão voltar do Android
// é tratado por um CloseWatcher, que volta para a tela anterior guardada aqui (sem ele, o voltar fecharia o app).
const ANDROID = /Android/.test(navigator.userAgent);
const navegacaoApp = appInstalado() && ANDROID && 'CloseWatcher' in window;
if (navegacaoApp) {
  const pilha = []; let vigia = null;
  const armar = () => {
    if (vigia || !pilha.length) return;
    try { vigia = new CloseWatcher(); vigia.onclose = () => { vigia = null; location.replace(pilha.pop() || '#/'); armar(); }; }
    catch (e) { vigia = null; }
  };
  window.SplitAppNavegar = h => {
    const atual = location.hash || '#/';
    if (!h || h === atual) return;
    pilha.push(atual); if (pilha.length > 50) pilha.shift();
    location.replace(h); armar();
  };
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    const h = a.getAttribute('href');
    if (h === '#' || h.startsWith('#/')) { e.preventDefault(); window.SplitAppNavegar(h === '#' ? '#/' : h); }
  }, true);
}

class ErroApi extends Error {
  constructor(status, msg, codigo) { super(msg); this.status = status; this.codigo = codigo }
  get definitivo() { return this.status >= 400 && this.status < 500 && this.status !== 401 && this.status !== 408 && this.status !== 429 }
}

// ------------------------------------------------------------------ cliente HTTP da API
async function api(metodo, caminho, corpo) {
  let r;
  try {
    r = await fetch(API + caminho, {
      method: metodo, credentials: 'include',
      headers: Object.assign({ 'X-SplitApp': '1' }, corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined
    });
  } catch (e) { throw new ErroApi(0, 'sem conexão') }
  if (r.status === 204) return null;
  const tipo = r.headers.get('Content-Type') || '';
  if (!r.ok) {
    let j = null; try { j = await r.json() } catch (e) { }
    throw new ErroApi(r.status, (j && j.erro) || ('erro ' + r.status), j && j.codigo);
  }
  return tipo.includes('application/json') ? r.json() : r.blob();
}
const blobParaDataUrl = b => new Promise((ok, er) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = er; f.readAsDataURL(b) });
const enc = encodeURIComponent;

// adaptador remoto: o mesmo contrato do adaptador local, mais abaixo
const remoto = {
  carregar: () => api('GET', '/estado'),
  gravar: (recurso, id, doc) => api('PUT', '/' + recurso + '/' + enc(id), doc),
  apagar: (recurso, id) => api('DELETE', '/' + recurso + '/' + enc(id)),
  atividades: itens => api('POST', '/atividades', itens),
  prefs: o => api('PUT', '/preferencias', o),
  salvarImagem: async im => (await api('POST', '/arquivos', im)).id,
  lerImagem: async id => blobParaDataUrl(await api('GET', '/arquivos/' + enc(id))),
  consolidar: (gid, corpo) => api('POST', '/grupos/' + enc(gid) + '/consolidacao', corpo),
  reabrir: gid => api('DELETE', '/grupos/' + enc(gid) + '/consolidacao'),
  reenviarFechamento: gid => api('POST', '/grupos/' + enc(gid) + '/consolidacao/email'),
  gruposExcluidos: () => api('GET', '/grupos-excluidos'),
  restaurarGrupo: gid => api('POST', '/grupos/' + enc(gid) + '/restaurar'),
  restaurarPessoa: id => api('POST', '/pessoas/' + enc(id) + '/restaurar'),
  saldos: () => api('GET', '/saldos'),
  // notificações no celular (Web Push)
  push: {
    chave: () => api('GET', '/notificacoes/chave'),
    inscrever: s => api('POST', '/notificacoes/inscricao', s),
    cancelar: endpoint => api('DELETE', '/notificacoes/inscricao', { endpoint }),
    situacao: endpoint => api('POST', '/notificacoes/situacao', { endpoint }),
    testar: () => api('POST', '/notificacoes/teste')
  }
};

// ------------------------------------------------------------------ estado em memória ⇄ recursos da API
const RECURSOS = { pessoas: 'pessoas', grupos: 'grupos', regs: 'lancamentos', lotes: 'lotes' };
const SO_SERVIDOR = ['consolidacao', 'consolidacoesAnteriores', 'fechamentoEmail'];   // a consolidação tem endpoint próprio
function itens(D) {
  const semServidor = g => { const o = Object.assign({}, g); SO_SERVIDOR.forEach(k => delete o[k]); return o };
  return {
    pessoas: [...D.pessoas, ...(D.meuPerfil ? [D.meuPerfil] : [])].map(p => [p.id, p]),
    grupos: D.grupos.map(g => [g.id, semServidor(g)]),
    regs: D.regs.map(r => [r.id, r]),
    lotes: Object.entries(D.lotes || {})
  };
}

function motor(db, ini) {
  const base = {}, enviados = new WeakSet(); let D = null, tm = null, salvando = Promise.resolve(), pend = false, avisos = [];
  const marcarBase = () => { const L = itens(D); for (const t in L) { base[t] = {}; for (const [id, x] of L[t]) base[t][id] = JSON.stringify(x) }
    base.prefs = JSON.stringify({ cfg: D.cfg, relatorios: D.relatorios || [] }); D.ativ.forEach(a => enviados.add(a)) };
  function montar(c) {
    if (typeof acertarRelogio === 'function') acertarRelogio(c.agora);   // hora do servidor, não a do aparelho
    const eu = c.eu || {}, ps = c.pessoas || [];
    const meu = ps.find(p => p.id === eu.pessoa) || (ini.admin ? { id: 'eu', nome: 'Diego Kovags', email: DONO, pix: '' } : null);
    const prefs = c.preferencias || {};
    D = { v: 3, meuPerfil: meu ? Object.assign({}, meu) : null, pessoas: ps.filter(p => !meu || p.id !== meu.id).map(p => Object.assign({}, p)),
      grupos: c.grupos || [], regs: c.lancamentos || [], lotes: c.lotes || {},
      ativ: (c.atividades || []).map(a => ({ em: a.em, txt: a.txt, ref: a.ref, grupo: a.grupo || null, por: a.por || null })).sort((a, b) => b.em - a.em),
      cfg: Object.assign({ moeda: 'BRL' }, prefs.cfg || {}), relatorios: prefs.relatorios || [] };
    marcarBase(); return D }
  async function tentar(fn, onde) {
    try { await fn(); return true }
    catch (e) {
      if (e.status === 401) { pedirLogin('Sua sessão terminou. Entre de novo.'); return false }
      if (e.definitivo) { avisos.push(onde + ': ' + e.message); return 'recusado' }
      console.warn(onde, e); return false
    }
  }
  async function enviar() {
    if (!D) return; pend = false; let falhou = false, recusou = false; st('salvando…'); avisos = [];
    const L = itens(D);
    for (const t of ['pessoas', 'grupos', 'regs', 'lotes']) {
      const atual = new Set();
      for (const [id, x] of L[t]) {
        atual.add(id); let js = JSON.stringify(x); if (base[t][id] === js) continue;
        // lançamento: o servidor carimba criação, alteração e comentários com a hora dele; o app adota o que voltou
        const r = await tentar(async () => { const doc = await db.gravar(RECURSOS[t], id, x);
          if (t === 'regs' && doc && typeof doc === 'object') for (const k of ['criado', 'alterado', 'coments']) if (doc[k] !== undefined) x[k] = doc[k];
          js = JSON.stringify(x) }, 'Não salvei ' + (x.nome || x.desc || 'um item'));
        if (r === true) base[t][id] = js; else if (r === 'recusado') { base[t][id] = js; recusou = true } else falhou = true
      }
      if ((t === 'pessoas' && ini.admin) || t === 'grupos') for (const id of Object.keys(base[t])) if (!atual.has(id)) {
        const r = await tentar(() => db.apagar(RECURSOS[t], id), t === 'grupos' ? 'Não excluí o grupo' : 'Não removi a pessoa');
        if (r === true || r === 'recusado') { delete base[t][id]; if (r === 'recusado') recusou = true } else falhou = true
      }
    }
    const novos = D.ativ.filter(a => !enviados.has(a));
    if (novos.length) { const r = await tentar(() => db.atividades(novos.slice().reverse().map(a => ({ txt: a.txt, ref: a.ref || null, grupo: a.grupo || null, em: a.em }))), 'Histórico');
      if (r) novos.forEach(a => enviados.add(a)); else falhou = true }
    const pf = JSON.stringify({ cfg: D.cfg, relatorios: D.relatorios || [] });
    if (pf !== base.prefs) { const r = await tentar(() => db.prefs(JSON.parse(pf)), 'Preferências'); if (r) base.prefs = pf; else falhou = true }
    if (recusou) {   // a API recusou: avisa e volta ao que está gravado
      st('alteração recusada'); alert('O servidor recusou uma alteração:\n\n' + avisos.join('\n') + '\n\nA tela vai voltar ao que está gravado.');
      try { montar(await db.carregar()); if (window.SplitAppRecarregado) window.SplitAppRecarregado(D) } catch (e) { }
    }
    else if (falhou) { st('falha ao salvar, tentando de novo'); clearTimeout(tm); tm = setTimeout(flush, 5000) }
    else st(ini.local ? 'salvo (local)' : 'salvo')
  }
  function flush() { clearTimeout(tm); return salvando = salvando.then(enviar, enviar) }
  // a consolidação vai direto para a API, que devolve o grupo atualizado
  async function trocarGrupo(p) { await flush(); const g = await p; const i = D.grupos.findIndex(x => x.id === g.id); if (i >= 0) D.grupos[i] = g; else D.grupos.push(g);
    base.grupos[g.id] = JSON.stringify(itens({ pessoas: [], grupos: [g], regs: [], lotes: {} }).grupos[0][1]); return g }
  return { montar, flush, pendente: () => pend,
    salvar() { pend = true; st('alterado'); clearTimeout(tm); tm = setTimeout(flush, 1200) },
    async recarregar() { await flush(); return montar(await db.carregar()) },
    consolidar: (gid, corpo) => trocarGrupo(db.consolidar(gid, corpo)),
    reabrir: gid => trocarGrupo(db.reabrir(gid)) }
}

function abrirApp(db, ini, c) {
  const m = motor(db, ini); const dados = m.montar(c);
  window.REMOTO = { dados, email: ini.email, admin: ini.admin, uid: ini.uid, eu: dados.meuPerfil ? dados.meuPerfil.id : 'eu', local: !!ini.local,
    flush: m.flush, salvar: () => m.salvar(), pendente: m.pendente, recarregar: m.recarregar,
    consolidar: m.consolidar, reabrir: m.reabrir, saldosServidor: () => db.saldos(),
    reenviarFechamento: db.reenviarFechamento ? gid => db.reenviarFechamento(gid) : null,
    gruposExcluidos: () => db.gruposExcluidos(), restaurarGrupo: gid => db.restaurarGrupo(gid),
    // pessoa: exclusão lógica direto na API (o servidor confere o saldo pendente); depois o app recarrega
    excluirPessoa: async id => { await m.flush(); await db.apagar('pessoas', id) }, restaurarPessoa: id => db.restaurarPessoa(id),
    salvarImagem: im => db.salvarImagem(im), lerImagem: id => db.lerImagem(id), push: ini.local ? null : (db.push || null) };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') m.flush(); else if (window.SplitAppAtualizar && !m.pendente()) window.SplitAppAtualizar() });
  window.addEventListener('beforeunload', e => { if (m.pendente()) { m.flush(); e.preventDefault() } });
  $('gate').hidden = true; $('app').hidden = false; window.SplitAppIniciar(window.REMOTO)
}
async function registrarEntrada(email) {
  let token = null;
  try { token = (await api('GET', '/auth/registro')).token || null } catch (e) { }
  try { if (window.registrar) window.registrar('entrou no SplitApp', token ? { usuario: email, token_google: token } : { usuario: email }) } catch (e) { }
}
function pedirLogin(txt) { $('app').hidden = true; $('gate').hidden = false; gmsg.textContent = txt; gbtn.hidden = false; gbtn.disabled = false }

// ------------------------------------------------------------------ modo local (só localhost): tabelas no navegador
function adaptadorLocal(email) {
  const uid = 'u_' + email, admin = email === DONO;
  const T = t => { try { return JSON.parse(localStorage.getItem('sa3_' + t) || '{}') } catch (e) { return {} } }, G = (t, v) => localStorage.setItem('sa3_' + t, JSON.stringify(v));
  const envolvidos = r => r.tipo === 'desp' ? [...new Set([...Object.keys(r.pag || {}), ...Object.keys(r.part || {})])] : (r.tipo === 'pag' || r.tipo === 'saldo') ? [r.de, r.para] : [];
  return {
    async carregar() {
      const Gx = Object.values(T('grupos')), fora = new Set(Gx.filter(g => g.excluidoEm).map(g => g.id));
      const P = Object.values(T('pessoas')), Gs = Gx.filter(g => !g.excluidoEm), R = Object.values(T('lancamentos')).filter(r => !fora.has(r.grupo)), Lt = T('lotes');
      const eu = (P.find(p => (p.email || '') === email) || {}).id || null;
      const veG = g => admin || g.membros.includes(eu), gv = new Set(Gs.filter(veG).map(g => g.id));
      const veR = r => r.grupo ? gv.has(r.grupo) : (admin || envolvidos(r).includes(eu));
      const veP = p => admin || p.id === eu || Gs.some(g => g.membros.includes(eu) && g.membros.includes(p.id)) || R.some(r => !r.grupo && envolvidos(r).includes(eu) && envolvidos(r).includes(p.id)) || p.criadoPor === uid;
      return { eu: { uid, email, admin, pessoa: eu }, pessoas: P.filter(veP), grupos: Gs.filter(veG), lancamentos: R.filter(veR),
        lotes: Object.fromEntries(Object.entries(Lt).filter(([, l]) => l.grupo ? gv.has(l.grupo) : admin)),
        atividades: admin ? (JSON.parse(localStorage.getItem('sa3_ativ') || '[]')) : [], preferencias: JSON.parse(localStorage.getItem('sa3_prefs_' + email) || 'null') }
    },
    async gravar(rec, id, doc) { const a = T(rec); const novo = !a[id]; a[id] = Object.assign({}, a[id] || {}, doc); if (novo && rec !== 'lotes' && !a[id].criadoPor) a[id].criadoPor = uid; G(rec, a); return a[id] },
    async apagar(rec, id) { const a = T(rec); if (rec === 'grupos' && a[id]) { a[id].excluidoEm = Date.now(); a[id].excluidoPor = email } else if (rec === 'pessoas' && a[id]) a[id].excluido = Date.now(); else delete a[id]; G(rec, a); return null },
    async restaurarPessoa(id) { const a = T('pessoas'); delete a[id].excluido; G('pessoas', a); return a[id] },
    async gruposExcluidos() { return Object.values(T('grupos')).filter(g => g.excluidoEm).sort((x, y) => y.excluidoEm - x.excluidoEm)
      .map(g => ({ id: g.id, nome: g.nome, moeda: g.moeda, excluido: g.excluidoEm, por: g.excluidoPor || '', lancamentos: Object.values(T('lancamentos')).filter(r => r.grupo === g.id).length })) },
    async restaurarGrupo(gid) { const a = T('grupos'); delete a[gid].excluidoEm; delete a[gid].excluidoPor; G('grupos', a); return a[gid] },
    async atividades(itens) { const a = JSON.parse(localStorage.getItem('sa3_ativ') || '[]'); localStorage.setItem('sa3_ativ', JSON.stringify(itens.slice().reverse().concat(a).slice(0, 400))) },
    async prefs(o) { localStorage.setItem('sa3_prefs_' + email, JSON.stringify(o)) },
    async salvarImagem(im) { const id = 'img' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); localStorage.setItem('sa3_img_' + id, im.dados); return id },
    async lerImagem(id) { const d = localStorage.getItem('sa3_img_' + id); if (!d) throw new Error('não achei'); return d },
    async consolidar(gid, c) { const a = T('grupos'), g = a[gid]; const regs = Object.values(T('lancamentos')).filter(r => r.grupo === gid);
      if (g.consolidacao) g.consolidacoesAnteriores = (g.consolidacoesAnteriores || []).concat([Object.assign({}, g.consolidacao, { reaberta: Date.now() })]).slice(-10);
      g.consolidacao = { em: Date.now(), por: { nome: c.nome || email, email }, moeda: c.moeda, cambio: c.cambio, assinatura: window.assinaturaDe(regs), lancamentos: regs.filter(r => !r.excluido).length };
      G('grupos', a); return g },
    async reabrir(gid) { const a = T('grupos'), g = a[gid]; if (g.consolidacao) { g.consolidacoesAnteriores = (g.consolidacoesAnteriores || []).concat([Object.assign({}, g.consolidacao, { reaberta: Date.now() })]).slice(-10); delete g.consolidacao }
      G('grupos', a); return g },
    async saldos() { return {} }
  };
}

// ------------------------------------------------------------------ início
if (emLocalhost && qs.has('local')) {
  const email = (qs.get('email') || DONO).toLowerCase(), db = adaptadorLocal(email);
  const c = await db.carregar();
  if (!c.eu.admin && !c.eu.pessoa) gmsg.textContent = 'A conta ' + email + ' não tem acesso.';
  else { $('sair').hidden = true; abrirApp(db, { email, uid: c.eu.uid, admin: c.eu.admin, local: true }, c) }
} else {
  const erro = qs.get('login_erro');
  if (erro) { qs.delete('login_erro'); history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash) }
  gbtn.addEventListener('click', () => {
    gbtn.disabled = true; gmsg.textContent = 'Abrindo o Google…';
    // app Android: o login vai numa janela à parte, para as páginas do Google não entrarem no histórico do app
    // (com elas, o botão Fechar deixa de fechar). Ao voltar para o app, ele confere a sessão e recarrega no lugar.
    if (navegacaoApp) {
      const j = window.open(API + '/auth/google?volta=' + enc(location.origin + location.pathname + '?login=janela'), '_blank');
      if (j) {
        gmsg.textContent = 'Conclua o login na janela do Google e volte para cá.'; gbtn.disabled = false;
        let fim = Date.now() + 10 * 60000, ocupado = false;
        const conferir = async () => {
          if (document.hidden || ocupado || Date.now() > fim) return; ocupado = true;
          try { if (await remoto.carregar()) { location.replace(location.pathname + location.hash); return } } catch (e) { }
          ocupado = false;
        };
        document.addEventListener('visibilitychange', conferir); window.addEventListener('focus', conferir); setInterval(conferir, 3000);
        return;
      }
    }
    const u = API + '/auth/google?volta=' + enc(location.href); if (navegacaoApp) location.replace(u); else location.href = u;
  });
  // encerrar a sessão (no navegador é o botão Sair; no app instalado fica no fim da tela Atividade)
  window.SplitAppEncerrar = async () => { try { await window.REMOTO.flush() } catch (e) { } try { await api('POST', '/auth/sair') } catch (e) { } location.replace(location.pathname) };
  if (appInstalado()) {
    // no app instalado, o botão fecha o app e mantém o login
    const b = $('sair'); b.textContent = 'Fechar'; b.title = 'Fechar o app (você continua conectado)';
    b.addEventListener('click', async () => {
      try { await window.REMOTO.flush() } catch (e) { }
      // o iPhone não deixa uma página fechar o app da Tela de Início: só explica o gesto
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (ios) { avisar('Tudo salvo. Para fechar, deslize para cima a partir da borda de baixo da tela. Você continua conectado.'); return }
      window.close();
      // não fechou (ex.: logo depois do login, que deixa entradas no histórico): explica como fechar
      setTimeout(() => { if (!document.hidden) avisar('Tudo salvo. Para fechar, use o botão voltar do Android. Você continua conectado.') }, 600);
    });
  } else $('sair').addEventListener('click', () => window.SplitAppEncerrar());
  if (qs.get('login') === 'janela') {
    // esta é a janela do login (aberta pelo app Android): só avisa e tenta se fechar; o app recarrega sozinho
    $('entrar').hidden = true;
    gmsg.textContent = erro ? 'Não foi possível entrar (' + erro.replace(/-/g, ' ') + '). Feche esta janela e tente de novo no app.' : 'Pronto, você entrou. Pode fechar esta janela e voltar para o SplitApp.';
    if (!erro) setTimeout(() => window.close(), 800);
  }
  else if (erro && erro.startsWith('nao-cadastrado')) pedirLogin('A conta ' + (erro.split(':')[1] || '') + ' não está cadastrada no SplitApp. Peça para quem te convidou cadastrar este e-mail.');
  else if (erro) pedirLogin('Não foi possível entrar (' + erro.replace(/-/g, ' ') + '). Tente de novo.');
  else {
    gmsg.textContent = 'Carregando…';
    let c = null, falha = null;
    try { c = await remoto.carregar() } catch (e) { falha = e }
    if (!c) pedirLogin(falha && falha.status === 401 ? 'Acesso restrito. Entre com a sua conta Google.' : 'Não consegui carregar os dados. Tente de novo.');
    else {
      // registro de acessos do portal: no primeiro carregamento depois do login vai junto o ID token do Google,
      // para o servidor do portal conferir o e-mail; nos seguintes, só o e-mail informado (não verificado)
      registrarEntrada(c.eu.email);
      abrirApp(remoto, { email: c.eu.email, uid: c.eu.uid, admin: c.eu.admin }, c)
    }
  }
}
