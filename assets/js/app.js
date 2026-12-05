/* SplitApp – camada de apresentação: telas, formulários e relatórios. Lê e altera o estado em memória (D)
   e pede para gravar via REM (assets/js/sessao.js), que fala com a API. */
'use strict';
/* ============================== aplicativo ============================== */
let D=null,REM=null;
const $=s=>document.querySelector(s);
const main=$('#main'),dlg=$('#dlg');

let ADMIN=true;
// permissões na tela, só para mostrar ou esconder botões (a API aplica as mesmas regras, ver backend/src/Application/Politica.php): convidados lançam, criam grupos e geram relatórios; o histórico vem filtrado pela API (convidados veem o dos grupos deles)
const pode={historico:()=>true,removerPessoa:p=>ADMIN||(!!p&&p.criadoPor===REM.uid&&p.id!==EU),
  editarPessoa:p=>ADMIN||p.id===EU||p.criadoPor===REM.uid,
  mudarEmail:p=>ADMIN||!p||(p.criadoPor===REM.uid&&p.id!==EU),
  configGrupo:g=>ADMIN||g.criadoPor===REM.uid};
function preparar(d){D=d;D.pessoas=D.pessoas||[];D.grupos=D.grupos||[];D.regs=D.regs||[];D.ativ=D.ativ||[];D.cfg=D.cfg||{moeda:'BRL'};D.lotes=D.lotes||{};
  D.meuPerfil=D.meuPerfil||{id:EU,nome:'Você',email:REM.email||'',pix:''}}
function iniciar(rem){
  REM=rem;EU=rem.eu||'eu';ADMIN=rem.admin!==false;preparar(rem.dados||{});
  window.SplitAppAtualizar=async()=>{if(dlg.open)return;try{preparar(await REM.recarregar());render()}catch(e){}};
  window.SplitAppRecarregado=d=>{if(dlg.open)fechar();preparar(d);render()};
  if(gerarRecorrentes())salvar();
  window.addEventListener('hashchange',render);render();
  $('#fab').onclick=()=>{const r=rota();formDespesa(null,r.v==='grupo'?r.id:null,r.v==='amigo'?r.id:null)};
}
function salvar(){REM.salvar('dados',D)}
// grupo: para os convidados verem a atividade do grupo (sem ele, a API usa o grupo do lançamento citado em ref)
function log(txt,ref,grupo){D.ativ.unshift({em:agoraMs(),txt,ref:ref||null,grupo:grupo||null,por:(D.meuPerfil&&D.meuPerfil.nome)||null});if(D.ativ.length>400)D.ativ.length=400}

const pessoa=id=>id===EU?D.meuPerfil:D.pessoas.find(p=>p.id===id);
const grupo=id=>D.grupos.find(g=>g.id===id);
const nome=id=>id===EU?'Você':(pessoa(id)?pessoa(id).nome:'(removido)');
const nomeObj=id=>id===EU?'você':(pessoa(id)?pessoa(id).nome:'(removido)');
function cor(id){if(id===EU)return'#0f3d3e';let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0;return CORES[h%CORES.length]}
const avatar=id=>'<span class="av" style="background:'+cor(id)+'" aria-hidden="true">'+esc(nome(id).trim().charAt(0).toUpperCase()||'?')+'</span>';
const catInfo=k=>CATS.find(c=>c[0]===k)||CATS[0];
const icCat=k=>{const c=catInfo(k);return'<span class="cat" style="background:'+c[2]+'22;color:'+c[2]+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+c[3]+'"/></svg></span>'};
const moedaPadrao=gid=>(gid&&grupo(gid)&&grupo(gid).moeda)||D.cfg.moeda||'BRL';
const membros=gid=>gid&&grupo(gid)?grupo(gid).membros:null;
// pessoa excluída (logicamente): some das listas de escolha, mas o nome continua nos lançamentos antigos
const ativo=id=>{const p=pessoa(id);return!p||!p.excluido};const ativos=()=>D.pessoas.filter(p=>!p.excluido);
function moedasUsadas(){const c={};for(const g of D.grupos)c[g.moeda]=(c[g.moeda]||0)+5;for(const r of D.regs){const m=r.tipo==='conv'?r.de:r.moeda;if(m)c[m]=(c[m]||0)+1;if(r.conv)c[r.conv.para]=(c[r.conv.para]||0)+1}return Object.keys(c).sort((a,b)=>c[b]-c[a])}

// recorrência: cria as ocorrências vencidas como despesas comuns
function proxData(d,rep){const[y,m,dd]=d.split('-').map(Number);const dt=new Date(y,m-1,dd);
  if(rep==='semanal')dt.setDate(dt.getDate()+7);else if(rep==='mensal'){dt.setMonth(dt.getMonth()+1);if(dt.getDate()!==dd)dt.setDate(0)}else if(rep==='anual')dt.setFullYear(dt.getFullYear()+1);
  return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0')}
function gerarRecorrentes(){let mudou=false;const h=hoje();
  for(const r of D.regs.slice()){if(r.excluido||!r.rep||!r.repProx)continue;let guarda=0;
    while(r.repProx<=h&&guarda++<120){const c=JSON.parse(JSON.stringify(r));c.id=uid();c.data=r.repProx;delete c.rep;delete c.repProx;c.criado=agoraMs();c.coments=[];c.origemRep=r.id;
      D.regs.push(c);log('Despesa recorrente lançada: '+r.desc,c.id);r.repProx=proxData(r.repProx,r.rep);mudou=true}}
  return mudou}

// contextos: cada grupo e o "sem grupo"
function calc(){
  const ctx={};
  for(const g of D.grupos){const st=estadoContexto(D.regs.filter(r=>r.grupo===g.id),g.simplificar!==false);const f=g.consolidacao&&consolidacaoValida(g)&&estadoFechado(g);
    ctx[g.id]=f?{...f,bruto:st,epoca:estadoContexto(D.regs.filter(r=>r.grupo===g.id&&!acertoPosterior(r,g.consolidacao.em)),g.simplificar!==false)}:st}
  ctx._=estadoContexto(D.regs.filter(r=>!r.grupo),false);
  const amigos={},total={};
  for(const[cid,st]of Object.entries(ctx))for(const x of st.rel){let p=null,s=0;
    if(x.de===EU){p=x.para;s=-x.valor}else if(x.para===EU){p=x.de;s=x.valor}if(!p)continue;
    amigos[p]=amigos[p]||{};amigos[p][x.moeda]=(amigos[p][x.moeda]||0)+s;
    amigos[p]['@'+cid]=amigos[p]['@'+cid]||{};amigos[p]['@'+cid][x.moeda]=(amigos[p]['@'+cid][x.moeda]||0)+s}
  for(const p in amigos)for(const m in amigos[p]){if(m[0]==='@')continue;const v=amigos[p][m];total[m]=total[m]||{recebe:0,deve:0};if(v>0)total[m].recebe+=v;else total[m].deve-=v}
  return{ctx,amigos,total}}
// cada moeda tem uma cor, como as cédulas; as conhecidas têm cor fixa, as demais vêm de uma paleta
const CORES_MOEDA={BRL:'#13805a',USD:'#4b6f2f',EUR:'#2c58a8',GBP:'#6d3279',HUF:'#a2462a',GEL:'#b03a3f',AZN:'#1f7d8c',MAD:'#9a6b12',JPY:'#8a3045',CHF:'#c23a2f',ARS:'#3d86b8',CLP:'#6b4fa3',TRY:'#b5482c'};
const PALETA_MOEDA=['#2f6f8f','#7a4b9c','#a0522d','#2e7d5b','#8c3b5a','#5a6a1e','#3e5ca8','#9a6b12'];
function corMoeda(m){if(CORES_MOEDA[m])return CORES_MOEDA[m];let h=0;for(const c of m)h=(h*31+c.charCodeAt(0))>>>0;return PALETA_MOEDA[h%PALETA_MOEDA.length]}
const numMoeda=c=>(c/100).toLocaleString('pt-BR',{minimumFractionDigits:c%100?2:0,maximumFractionDigits:2});
const mtag=m=>'<span class="mt" style="--c:'+corMoeda(m)+'" title="'+esc(nomeMoeda(m)||m)+'">'+m+'</span>';
// a "cédula": cartão do saldo, por moeda
function cedula(ct,titulo,sub,saldos,rodape){const ms=moedasDe(saldos);
  return'<section class="cedula" aria-label="'+esc(titulo)+'"><div class="ct">'+esc(ct)+'</div><h1>'+esc(titulo)+'</h1>'+(sub?'<p class="sub">'+sub+'</p>':'<div style="height:10px"></div>')+
    (ms.length?'<div class="linhas">'+ms.map(m=>{const v=saldos[m];return'<div class="ln">'+mtag(m)+'<span class="vv '+(v>0?'rec':'pag')+'">'+(v<0?'−':'')+numMoeda(Math.abs(v))+'</span><span class="rot">'+(v>0?'a receber':'a pagar')+'</span></div>'}).join('')+'</div>'
      :'<div class="quite">Tudo quitado.</div>')+(rodape?'<div class="rodape">'+rodape+'</div>':'')+'</section>'}
const moedasDe=o=>Object.keys(o||{}).filter(k=>k[0]!=='@'&&o[k]);
function textoSaldo(o,curto){const ms=moedasDe(o);if(!ms.length)return'<span class="mute">quites</span>';
  return ms.map(m=>{const v=o[m];return'<span class="'+(v>0?'pos':'neg')+'" style="display:block;margin:2px 0">'+(curto?'':(v>0?'te deve ':'você deve '))+'<b class="n" style="display:inline">'+fmt(Math.abs(v),m)+'</b></span>'}).join('')}

/* ------------------------------ rotas ------------------------------ */
// troca de tela; no app Android instalado não cria entrada no histórico (ver navegação em sessao.js)
function irPara(h){if(window.SplitAppNavegar)window.SplitAppNavegar(h);else location.hash=h}
function rota(){const h=location.hash.replace(/^#\/?/,'').split('/');
  if(h[0]==='g'&&h[1])return{v:'grupo',id:h[1],aba:h[2]||'despesas'};
  if(h[0]==='relatorio')return{v:'relatorio',g:h[1]==='g'?h[2]:null};if(h[0]==='a'&&h[1])return{v:'amigo',id:h[1]};
  return{v:['grupos','amigos','atividade'].includes(h[0])?h[0]:'inicio'}}
function render(){
  const r=rota(),C=calc();LANC=null;
  $('#fab').hidden=r.v==='grupo'&&travado(r.id);
  const sec=r.v==='grupo'?'grupos':r.v==='amigo'?'amigos':r.v;
  document.querySelectorAll('[data-r]').forEach(a=>{if(a.dataset.r===sec)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  if(r.v==='inicio')vInicio(C);else if(r.v==='grupos')vGrupos(C);else if(r.v==='grupo')vGrupo(C,r.id,r.aba);
  else if(r.v==='amigos')vAmigos(C);else if(r.v==='amigo')vAmigo(C,r.id);else if(r.v==='relatorio')vRelatorio(r.g);else vAtividade();
}

/* ------------------------------ telas ------------------------------ */
function vInicio(C){
  const ms=Object.keys(C.total).filter(m=>C.total[m].recebe||C.total[m].deve);
  let h='';
  if(!D.grupos.length&&!D.pessoas.length){
    h+=cedula('SplitApp','Contas de viagem, em qualquer moeda','Crie um grupo e lance as despesas: o SplitApp calcula quem deve a quem e converte pelo câmbio do Wise.',{},'')+'<div class="card"><p><b>Comece criando um grupo</b> (uma viagem, a casa, um casal) ou adicionando uma pessoa. Depois é só lançar as despesas: o SplitApp calcula quem deve a quem.</p><div class="acoes"><button class="btn" data-a="novoGrupo">Criar grupo</button><button class="btn alt" data-a="novaPessoa">Adicionar pessoa</button><button class="btn alt" data-a="importarSw">Importar do Splitwise</button></div></div>';
    main.innerHTML=h;return}
  const tot={};for(const m of ms)tot[m]=C.total[m].recebe-C.total[m].deve;
  const nomeEu=D.meuPerfil&&D.meuPerfil.nome&&D.meuPerfil.nome!=='Você'?D.meuPerfil.nome.split(' ')[0]:'';
  h+=cedula('Seu saldo'+(nomeEu?', '+nomeEu:''),moedasDe(tot).length?'Em todos os grupos':'Ninguém te deve, você não deve a ninguém',moedasDe(tot).length?'Somado por moeda, sem conversão. A conversão para reais fica no Relatório.':'',tot,
    moedasDe(tot).length?'<a href="#/relatorio">Ver em reais no relatório</a>':'');
  if(REM.push)h+='<div class="aviso notif" id="conviteNotif" hidden></div>';
  h+='<div class="acoes"><button class="btn" data-a="novaDesp">Adicionar despesa</button></div>';
  const ab=D.pessoas.filter(p=>moedasDe(C.amigos[p.id]).length);
  if(ab.length){h+='<h2>Com quem há saldo</h2><div class="lista">'+ab.map(p=>{const o=C.amigos[p.id],ms=moedasDe(o),mais=ms.length-2;
    return'<a class="item" href="#/a/'+p.id+'">'+avatar(p.id)+'<span class="t"><b>'+esc(p.nome)+'</b></span><span class="v">'+textoSaldo(Object.fromEntries(ms.slice(0,2).map(m=>[m,o[m]])))+(mais>0?'<span class="mute small">+ '+mais+' moeda'+(mais>1?'s':'')+'</span>':'')+'</span></a>'}).join('')+'</div>'}
  const gs=D.grupos.filter(g=>!g.arquivado);
  if(gs.length)h+='<h2>Grupos</h2>'+listaGrupos(C,gs);
  main.innerHTML=h;conviteNotif()}
function meuSaldoGrupo(C,gid){const l=(C.ctx[gid]&&C.ctx[gid].liq[EU])||{};return l}
function listaGrupos(C,gs){return'<div class="lista">'+gs.map(g=>{const l=meuSaldoGrupo(C,g.id);return'<a class="item" href="#/g/'+g.id+'"><span class="av" style="background:'+cor(g.id)+';border-radius:10px" aria-hidden="true">'+esc(g.nome.charAt(0).toUpperCase())+'</span><span class="t"><b>'+esc(g.nome)+'</b><small>'+g.membros.length+' pessoas · '+g.moeda+'</small></span><span class="v">'+(moedasDe(l).length?moedasDe(l).map(m=>'<span class="'+(l[m]>0?'pos':'neg')+'" style="display:block;margin:2px 0">'+(l[m]>0?'a receber ':'a pagar ')+'<b class="n" style="display:inline">'+fmt(Math.abs(l[m]),m)+'</b></span>').join(''):'<span class="mute">quites</span>')+'</span></a>'}).join('')+'</div>'}
function vGrupos(C){
  const at=D.grupos.filter(g=>!g.arquivado),ar=D.grupos.filter(g=>g.arquivado);
  let h='<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><h1 style="flex:1 0 auto">Grupos</h1><button class="btn sm alt" data-a="importarSw">Importar do Splitwise</button><button class="btn sm" data-a="novoGrupo">Novo grupo</button></div>';
  h+=at.length?listaGrupos(C,at):'<div class="lista"><div class="vazio">Nenhum grupo ainda.</div></div>';
  if(ar.length)h+='<details><summary>Arquivados ('+ar.length+')</summary>'+listaGrupos(C,ar)+'</details>';
  if(REM.admin&&REM.gruposExcluidos)h+='<details id="gxBox"><summary>Grupos excluídos</summary><div id="gxLista"><p class="small mute">Carregando…</p></div></details>';
  main.innerHTML=h;
  // exclusão é lógica: o administrador vê os grupos excluídos e pode restaurá-los (voltam com tudo o que tinham)
  const gx=$('#gxBox');if(gx)gx.ontoggle=async()=>{if(!gx.open)return;const el=$('#gxLista');
    try{const l=await REM.gruposExcluidos();
      el.innerHTML=l.length?'<div class="lista">'+l.map(g=>'<div class="item"><span class="t"><b>'+esc(g.nome)+'</b><small>excluído em '+new Date(g.excluido).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'})+(g.por?' por '+esc(g.por):'')+' · '+esc(g.moeda)+' · '+g.lancamentos+(g.lancamentos===1?' lançamento excluído':' lançamentos excluídos')+'</small></span><button class="btn sm alt" data-gx="'+g.id+'" data-n="'+esc(g.nome)+'">Restaurar</button></div>').join('')+'</div>':'<p class="small mute">Nenhum grupo excluído.</p>';
      el.querySelectorAll('[data-gx]').forEach(b=>b.onclick=async()=>{if(!confirm('Restaurar o grupo '+b.dataset.n+'?'))return;b.disabled=true;b.textContent='Restaurando…';
        try{await REM.restaurarGrupo(b.dataset.gx);log('Grupo restaurado: '+b.dataset.n);preparar(await REM.recarregar());irPara('#/g/'+b.dataset.gx)}
        catch(e){b.disabled=false;b.textContent='Restaurar';alert('Não consegui restaurar ('+(e.message||'erro')+').')}})}
    catch(e){el.innerHTML='<p class="aviso">Não consegui carregar os grupos excluídos ('+esc(e.message||'erro')+').</p>'}}}
function vAmigos(C){
  const ps=ativos().sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')),px=D.pessoas.filter(p=>p.excluido);
  const gruposDe=id=>D.grupos.filter(g=>!g.arquivado&&g.membros.includes(id)).map(g=>esc(g.nome));
  const linha=(p,eu)=>{const gs=gruposDe(p.id);return'<button class="item" data-a="editarPessoa" data-id="'+p.id+'"'+(pode.editarPessoa(p)?'':' disabled')+'>'+avatar(p.id)+'<span class="t"><b>'+esc(eu?(p.nome==='Você'?'Seu cadastro':p.nome+' (você)'):p.nome)+'</b>'+
    '<small>'+(p.email||(eu&&REM.email)?esc(p.email||REM.email):'<span class="neg">sem Gmail: não entra no SplitApp</span>')+'</small>'+
    '<small>Pix: '+(p.pix?esc(p.pix):'<span class="mute">não informado</span>')+'</small>'+
    '<small>Grupos: '+(gs.length?gs.join(', '):'<span class="mute">nenhum</span>')+'</small></span>'+(pode.editarPessoa(p)?'<span class="v small mute">Editar</span>':'')+'</button>'};
  let h='<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><h1 style="flex:1 0 auto">Pessoas</h1><button class="btn sm" data-a="novaPessoa">Nova pessoa</button></div>'+
    '<p class="small mute" style="margin:4px 0 14px">Cadastro de quem participa: nome, Gmail (para entrar com o Google), Pix e os grupos de cada um. Os saldos ficam nos grupos e no Relatório.</p>';
  h+='<div class="lista">'+linha(D.meuPerfil,true)+ps.map(p=>linha(p)).join('')+'</div>';
  if(!ps.length)h+='<div class="vazio">Ninguém cadastrado ainda.</div>';
  if(ADMIN&&px.length)h+='<details><summary>Pessoas excluídas ('+px.length+')</summary><div class="lista">'+px.map(p=>'<div class="item">'+avatar(p.id)+'<span class="t"><b>'+esc(p.nome)+'</b><small>excluída em '+new Date(p.excluido).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'})+(p.email?' · '+esc(p.email):'')+'</small></span><button class="btn sm alt" data-px="'+p.id+'">Restaurar</button></div>').join('')+'</div></details>';
  main.innerHTML=h;
  main.querySelectorAll('[data-px]').forEach(b=>b.onclick=async()=>{const p=pessoa(b.dataset.px);if(!confirm('Restaurar '+p.nome+'? Volta às listas e, com Gmail, recupera o acesso.'))return;b.disabled=true;b.textContent='Restaurando…';
    try{await REM.restaurarPessoa(p.id);log('Pessoa restaurada: '+p.nome);preparar(await REM.recarregar());render()}catch(e){b.disabled=false;b.textContent='Restaurar';alert('Não consegui restaurar ('+(e.message||'erro')+').')}})}
function pixHTML(p){return p&&p.pix?'<div class="card" style="display:flex;align-items:center;gap:10px"><span style="flex:1"><span class="small mute">Pix de '+esc(p.id===EU&&D.meuPerfil&&D.meuPerfil.nome?D.meuPerfil.nome:p.nome)+'</span><br><b class="n" style="word-break:break-all">'+esc(p.pix)+'</b></span><button class="btn sm alt" data-a="copiarPix" data-pix="'+esc(p.pix)+'">Copiar</button></div>':''}

function linhaReg(r,ctxMoeda){
  const d=(r.data||'').split('-');const dt='<span class="dt">'+['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][(+d[1]||1)-1]+'<b>'+(+d[2]||'')+'</b></span>';
  if(r.lotePrimeiro){const n=r.loteN;return'<button class="item'+(r.excluido?' excl':'')+'" data-a="verLote" data-lote="'+r.lote+'">'+dt+icCat('outros')+'<span class="t"><b>Saldos importados'+(r.origem?' do '+esc(r.origem):'')+'</b><small>'+n+' saldo'+(n>1?'s':'')+' entre pessoas'+(r.excluido?' · excluídos':'')+'</small></span></button>'}
  if(r.tipo==='saldo')return'<button class="item'+(r.excluido?' excl':'')+'" data-a="verReg" data-id="'+r.id+'">'+dt+icCat('outros')+'<span class="t"><b>'+esc(nome(r.de))+' devia a '+esc(nomeObj(r.para))+'</b><small>saldo importado</small></span><span class="v"><b class="n">'+fmt(r.valor,r.moeda)+'</b></span></button>';
  if(r.tipo==='conv')return'<button class="item'+(r.excluido?' excl':'')+'" data-a="verReg" data-id="'+r.id+'">'+dt+icCat('outros')+'<span class="t"><b>Saldos convertidos de '+r.de+' para '+r.para+'</b><small>1 '+r.de+' = '+fmtTaxa(r.taxa)+' '+r.para+(r.origem?' · '+esc(r.origem):'')+'</small></span></button>';
  if(r.tipo==='pag'){const e=efetivo(r);return'<button class="item'+(r.excluido?' excl':'')+'" data-a="verReg" data-id="'+r.id+'">'+dt+'<span class="cat" style="background:var(--brand2)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="var(--brand)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span><span class="t"><b>'+esc(nome(r.de))+' pagou '+esc(nomeObj(r.para))+'</b><small>'+(r.grupo?'':'sem grupo · ')+(r.conv?fmt(r.valor,r.moeda)+' convertido':'pagamento')+(r.excluido?' · excluído':'')+'</small></span><span class="v"><b class="n">'+fmt(e.valor,e.moeda)+'</b></span></button>'}
  const e=efetivo(r),pagou=Object.keys(r.pag);
  const quem=pagou.length>1?pagou.length+' pessoas pagaram':nome(pagou[0])+' '+(pagou[0]===EU?'pagou':'pagou');
  const meu=(e.pag[EU]||0)-(e.part[EU]||0);
  const v=meu>0?'<span class="pos">você emprestou<b class="n">'+fmt(meu,e.moeda)+'</b></span>':meu<0?'<span class="neg">você deve<b class="n">'+fmt(-meu,e.moeda)+'</b></span>':'<span class="mute">'+(e.pag[EU]||e.part[EU]?'sem saldo':'não envolvido')+'</span>';
  return'<button class="item'+(r.excluido?' excl':'')+'" data-a="verReg" data-id="'+r.id+'">'+dt+icCat(r.cat)+'<span class="t"><b>'+esc(r.desc)+(r.rep?'<span class="tag">repete</span>':'')+'</b><small class="n">'+esc(quem)+' '+fmt(r.valor,r.moeda)+(r.conv?' → '+fmt(e.total,e.moeda):'')+(r.excluido?' · excluída':'')+'</small></span><span class="v">'+v+'</span></button>'}
function listaRegs(regs){
  if(!regs.length)return'<div class="lista"><div class="vazio">Nenhum lançamento.</div></div>';
  let ord=regs.slice().sort((a,b)=>(b.data||'').localeCompare(a.data||'')||(b.criado||0)-(a.criado||0));
  const lotes={};ord=ord.filter(r=>{if(r.tipo!=='saldo'||!r.lote)return true;if(lotes[r.lote]){lotes[r.lote].loteN++;return false}lotes[r.lote]=Object.assign(Object.create(r),{lotePrimeiro:true,loteN:1,data:r.data,lote:r.lote,excluido:r.excluido,origem:r.origem});return true}).map(r=>r.tipo==='saldo'&&r.lote?lotes[r.lote]:r);
  let h='',mes='';const nm=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  for(const r of ord){const m=(r.data||'').slice(0,7);if(m!==mes){if(mes)h+='</div>';mes=m;h+='<div class="mes">'+nm[(+m.slice(5,7)||1)-1]+' de '+m.slice(0,4)+'</div><div class="lista">'}h+=linhaReg(r)}
  return h+'</div>'}

// busca na descrição dos lançamentos: sem diferenciar maiúsculas nem acentos; com várias palavras, todas precisam aparecer.
// O texto fica guardado por tela (grupo ou pessoa) e sobrevive ao redesenho depois de salvar.
const BUSCA={};let LANC=null;
const textoBusca=r=>r.tipo==='pag'?'pagamento '+(r.nota||''):r.tipo==='saldo'?'saldo importado '+(r.origem||''):(r.desc||'');
function casaBusca(r,q){if(!q)return true;const d=normNome(textoBusca(r));return normNome(q).split(' ').filter(Boolean).every(w=>d.includes(w))}
function blocoLancamentos(){const{k,regs,excluidos}=LANC,q=(BUSCA[k]||'').trim();
  const vis=regs.filter(r=>!r.excluido),ex=excluidos?regs.filter(r=>r.excluido):[];
  const fv=vis.filter(r=>casaBusca(r,q)),fe=ex.filter(r=>casaBusca(r,q));
  let h='';
  if(q)h+='<p class="small mute buscaN" role="status">'+(fv.length?fv.length+' de '+vis.length+' lançamento'+(vis.length>1?'s':'')+' com “'+esc(q)+'”':'Nenhum lançamento com “'+esc(q)+'” na descrição.')+'</p>';
  if(fv.length||!q)h+=listaRegs(fv);
  if(fe.length)h+='<details><summary>Excluídos ('+fe.length+')</summary>'+listaRegs(fe)+'</details>';
  return h}
function campoBusca(k,regs,excluidos){LANC={k,regs,excluidos};if(!regs.length)return listaRegs([]);
  return'<input type="search" id="buscaLanc" class="buscaLanc" placeholder="Buscar na descrição" aria-label="Buscar na descrição dos lançamentos" autocomplete="off" value="'+esc(BUSCA[k]||'')+'"><div id="listaLanc">'+blocoLancamentos()+'</div>'}
function ligarBusca(){const i=$('#buscaLanc');if(!i||!LANC)return;i.oninput=()=>{BUSCA[LANC.k]=i.value;$('#listaLanc').innerHTML=blocoLancamentos()}}

/* ------------------------------ relatório de pagamentos do grupo ------------------------------ */
// O que cada um pagou: despesas (pela parte que a pessoa pagou) e acertos. Filtro por pessoa e, se marcado,
// destaca as possíveis duplicidades com a mesma regra do aviso de inclusão (suspeitasDuplicidade).
const RPAG={},COTAS={};
function linhasPagamentos(gid,pessoa){
  return D.regs.filter(r=>r.grupo===gid&&!r.excluido&&(r.tipo==='desp'||r.tipo==='pag')).map(r=>{
    if(r.tipo==='pag'){if(pessoa&&r.de!==pessoa)return null;return{r,desc:'Acerto: '+nome(r.de)+' pagou a '+nomeObj(r.para),por:[r.de],pag:{[r.de]:r.valor},valor:r.valor,total:r.valor,moeda:r.moeda,div:''}}
    const pags=Object.keys(r.pag||{});if(pessoa&&!pags.includes(pessoa))return null;
    return{r,desc:r.desc,por:pags,pag:r.pag,valor:pessoa?r.pag[pessoa]:r.valor,total:r.valor,moeda:r.moeda,div:Object.keys(r.part||{}).map(nome).join(', ')}
  }).filter(Boolean).sort((a,b)=>(a.r.data||'').localeCompare(b.r.data||'')||(a.r.criado||0)-(b.r.criado||0))}
// suspeitas de cada linha; em outra moeda, só depois de conferir a cotação (as que faltam voltam em "falta")
function suspeitasDoRelatorio(gid,linhas){const regs=D.regs.filter(r=>r.grupo===gid),out={},falta=new Set();
  for(const l of linhas){const sus=suspeitasDuplicidade(l.r,regs).filter(x=>{if(!x.outraMoeda)return true;const k=l.r.moeda+'>'+x.r.moeda;if(!(k in COTAS)){falta.add(k);return false}return confereOutraMoeda(x,l.r,COTAS[k])});if(sus.length)out[l.r.id]=sus}
  return{out,falta:[...falta]}}
function telaPagamentos(gid){const g=grupo(gid),st=RPAG[gid]||(RPAG[gid]={pessoa:'',dup:false,so:false});
  return'<div class="rpFiltros"><label for="rpPessoa">Quem pagou</label><select id="rpPessoa" data-g="'+gid+'"><option value="">Todo o grupo</option>'+g.membros.map(m=>'<option value="'+m+'"'+(st.pessoa===m?' selected':'')+'>'+esc(nome(m))+'</option>').join('')+'</select>'+
    '<label class="rpCheck"><input type="checkbox" id="rpDup"'+(st.dup?' checked':'')+'> Identificar possíveis duplicidades</label>'+
    '<label class="rpCheck"'+(st.dup?'':' hidden')+' id="rpSoL"><input type="checkbox" id="rpSo"'+(st.so?' checked':'')+'> Mostrar só os suspeitos</label>'+
    '<div class="rpBotoes"><button class="btn alt sm" type="button" id="rpPdf">Gerar PDF</button><button class="btn alt sm" type="button" id="rpCsv">Gerar planilha (CSV)</button></div><span class="small neg" id="rpErro" role="alert"></span></div><div id="rpCorpo" data-g="'+gid+'">'+corpoPagamentos(gid)+'</div>'}
function corpoPagamentos(gid){const g=grupo(gid),st=RPAG[gid];let ls=linhasPagamentos(gid,st.pessoa),dup={out:{},falta:[]};
  if(st.dup){dup=suspeitasDoRelatorio(gid,ls);if(st.so)ls=ls.filter(l=>dup.out[l.r.id]);
    if(dup.falta.length)Promise.all(dup.falta.map(k=>{const[a,b]=k.split('>');return Promise.race([cotacao(a,b),new Promise((_,n)=>setTimeout(n,3000))]).then(c=>{COTAS[k]=c.taxa},()=>{COTAS[k]=null})}))
      .then(()=>{const el=$('#rpCorpo');if(el&&el.dataset.g===gid)el.innerHTML=corpoPagamentos(gid)})}
  const tot={},porP={};const soma=(o,m,v)=>{o[m]=(o[m]||0)+v};
  for(const l of ls){soma(tot,l.moeda,l.valor);for(const[p,v]of Object.entries(l.pag))if(!st.pessoa||p===st.pessoa)soma(porP[p]=porP[p]||{},l.moeda,v)}
  const moedas=o=>Object.keys(o).sort().map(m=>fmt(o[m],m)).join(' · ')||'—',nSus=ls.filter(l=>dup.out[l.r.id]).length;
  let h='<div class="card rpTot"><div><b>'+(st.pessoa?'Pago por '+esc(nome(st.pessoa)):'Pago pelo grupo')+(st.so?' (só suspeitos)':'')+'</b> <span class="mute small">'+ls.length+' lançamento'+(ls.length===1?'':'s')+'</span></div><div class="n rpSoma">'+moedas(tot)+'</div>';
  if(!st.pessoa&&ls.length)h+='<div class="rpPessoas">'+g.membros.filter(m=>porP[m]).map(m=>'<div><b>'+esc(nome(m))+'</b><span class="n">'+moedas(porP[m])+'</span></div>').join('')+'</div>';
  if(st.dup)h+='<p class="small '+(nSus?'neg':'pos')+'" style="margin:8px 0 0">'+(nSus?nSus+' lançamento'+(nSus>1?'s':'')+' com possível duplicidade, marcados abaixo.':'Nenhuma possível duplicidade.')+(dup.falta.length?' Conferindo o câmbio das moedas diferentes…':'')+'</p>';
  h+='</div>';
  if(!ls.length)return h+'<div class="lista"><div class="vazio">Nenhum pagamento.</div></div>';
  return h+'<div class="lista">'+ls.map(l=>{const r=l.r,s=dup.out[r.id],d=(r.data||'').split('-');
    const dt='<span class="dt">'+['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][(+d[1]||1)-1]+'<b>'+(+d[2]||'')+'</b></span>';
    return'<button class="item'+(s?' rpDup':'')+'" data-a="verReg" data-id="'+r.id+'">'+dt+'<span class="t"><b>'+esc(l.desc)+'</b><small>'+(r.tipo==='pag'?'':'Pago por '+esc(l.por.map(nome).join(' + '))+(l.div?' · dividido entre '+esc(l.div):''))+'</small>'+
      (s?'<small class="rpAviso">Possível duplicidade com '+s.map(x=>'“'+esc(x.r.tipo==='pag'?'acerto de '+nome(x.r.de):x.r.desc)+'” ('+dataBR(x.r.data)+', '+fmt(x.r.valor,x.r.moeda)+')').join('; ')+'</small>':'')+
      '</span><span class="v"><b class="n">'+fmt(l.valor,l.moeda)+'</b>'+(st.pessoa&&l.total!==l.valor?'<small>de '+fmt(l.total,l.moeda)+'</small>':'')+'</span></button>'}).join('')+'</div>'}
function ligarPagamentos(){const sel=$('#rpPessoa');if(!sel)return;const gid=sel.dataset.g,st=RPAG[gid],corpo=()=>{$('#rpCorpo').innerHTML=corpoPagamentos(gid)};
  sel.onchange=()=>{st.pessoa=sel.value;corpo()};
  $('#rpDup').onchange=e=>{st.dup=e.target.checked;if(!st.dup)st.so=false;$('#rpSo').checked=st.so;$('#rpSoL').hidden=!st.dup;corpo()};
  $('#rpSo').onchange=e=>{st.so=e.target.checked;if(st.so&&!st.dup){st.dup=true;$('#rpDup').checked=true}corpo()};
  $('#rpPdf').onclick=async()=>{const b=$('#rpPdf');b.disabled=true;b.textContent='Gerando…';$('#rpErro').textContent='';
    try{await pdfDetalhamento(gid)}catch(e){$('#rpErro').textContent='Não consegui gerar o PDF ('+(e&&e.message||'sem conexão')+'). Tente de novo.'}
    b.disabled=false;b.textContent='Gerar PDF'};
  $('#rpCsv').onclick=()=>{const g=grupo(gid);let ls=linhasPagamentos(gid,st.pessoa);const dup=st.dup?suspeitasDoRelatorio(gid,ls).out:{};if(st.dup&&st.so)ls=ls.filter(l=>dup[l.r.id]);
    const q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"',n=c=>(c/100).toFixed(2).replace('.',',');
    const linhas=[['Data','Tipo','Descrição','Pago por','Valor pago','Valor total','Moeda','Dividido entre',...(st.dup?['Possível duplicidade com']:[])].map(q).join(';')];
    const nm=m=>m===EU&&D.meuPerfil&&D.meuPerfil.nome?D.meuPerfil.nome:nome(m);   // na planilha, nome de verdade em vez de "Você"
    for(const l of ls)linhas.push([l.r.data,l.r.tipo==='pag'?'acerto':'despesa',l.r.tipo==='pag'?'Acerto: '+nm(l.r.de)+' pagou a '+nm(l.r.para):l.desc,l.por.map(nm).join(' + '),n(l.valor),n(l.total),l.moeda,Object.keys(l.r.part||{}).map(nm).join(', '),...(st.dup?[(dup[l.r.id]||[]).map(x=>(x.r.desc||'acerto')+' ('+dataBR(x.r.data)+')').join('; ')]:[])].map(q).join(';'));
    const b=new Blob(['﻿'+linhas.join('\r\n')],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(b);
    a.download='splitapp-pagamentos-'+(g.nome+(st.pessoa?'-'+nome(st.pessoa):'')).replace(/[^\w\-]+/g,'-').toLowerCase()+'.csv';document.body.append(a);a.click();a.remove()}}

// PDF do Detalhamento: o mesmo conteúdo filtrado da tela (totais, lista e duplicidades), gerado no aparelho com o jsPDF
let _jspdf=null;
function carregarJsPdf(){return _jspdf=_jspdf||new Promise((ok,er)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
  s.onload=()=>{const t=document.createElement('script');t.src='https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js';t.onload=()=>ok(window.jspdf.jsPDF);t.onerror=er;document.head.append(t)};
  s.onerror=er;document.head.append(s)}).catch(e=>{_jspdf=null;throw e})}
async function pdfDetalhamento(gid){const g=grupo(gid),st=RPAG[gid];
  let ls=linhasPagamentos(gid,st.pessoa);const dup=st.dup?suspeitasDoRelatorio(gid,ls).out:{};if(st.dup&&st.so)ls=ls.filter(l=>dup[l.r.id]);
  const jsPDF=window.__PDF_GERADOR||await carregarJsPdf();
  const nm=m=>m===EU&&D.meuPerfil&&D.meuPerfil.nome?D.meuPerfil.nome:nome(m),txt=s=>String(s==null?'':s).replace(/[  ]/g,' ');
  const tot={},porP={},soma=(o,m,v)=>{o[m]=(o[m]||0)+v};
  for(const l of ls){soma(tot,l.moeda,l.valor);for(const[p,v]of Object.entries(l.pag))if(!st.pessoa||p===st.pessoa)soma(porP[p]=porP[p]||{},l.moeda,v)}
  const moedas=o=>Object.keys(o).sort().map(m=>txt(fmt(o[m],m))).join('  ·  ')||'—';
  const doc=new jsPDF({unit:'pt',format:'a4'}),W=doc.internal.pageSize.getWidth(),M=40;let y=48;
  doc.setFont('helvetica','bold');doc.setFontSize(16);doc.text(txt('Detalhamento · '+g.nome),M,y);y+=18;
  doc.setFont('helvetica','normal');doc.setFontSize(10);doc.setTextColor(90);
  const filtro='Quem pagou: '+(st.pessoa?nm(st.pessoa):'todo o grupo')+(st.dup?' · possíveis duplicidades identificadas':'')+(st.so?' · só os suspeitos':'');
  const emissao='Emitido em '+new Date(agoraMs()).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'})+(D.meuPerfil&&D.meuPerfil.nome?' por '+D.meuPerfil.nome:'')+' · '+ls.length+' lançamento'+(ls.length===1?'':'s');
  for(const l of [...doc.splitTextToSize(txt(filtro),W-2*M),...doc.splitTextToSize(txt(emissao),W-2*M)]){doc.text(l,M,y);y+=13}
  doc.setTextColor(0);y+=4;
  // totais numa tabela: uma coluna por moeda; a primeira linha é o total, as outras, cada pessoa (com o grupo todo)
  const ms=Object.keys(tot).sort(),val=(o,m)=>o&&o[m]?txt(fmt(o[m],m)):'';
  const linhasTot=[[st.pessoa?'Total pago por '+nm(st.pessoa):'Total pago pelo grupo',...ms.map(m=>val(tot,m))]];
  if(!st.pessoa)for(const m of g.membros.filter(m=>porP[m]))linhasTot.push([nm(m),...ms.map(x=>val(porP[m],x))]);
  if(ms.length)doc.autoTable({startY:y,margin:{left:M,right:M},head:[['',...ms]],body:linhasTot,theme:'plain',
    styles:{font:'helvetica',fontSize:ms.length>5?8:9,cellPadding:3,halign:'right',overflow:'linebreak'},headStyles:{fontStyle:'bold',textColor:[16,72,70],lineWidth:{bottom:.6},lineColor:[16,72,70]},
    columnStyles:{0:{halign:'left',cellWidth:ms.length>5?96:120}},
    didParseCell:h=>{if(h.section==='body'&&h.row.index===0){h.cell.styles.fontStyle='bold';h.cell.styles.fillColor=[238,244,242]}}});
  y=ms.length?doc.lastAutoTable.finalY+12:y;
  const nSus=ls.filter(l=>dup[l.r.id]).length;
  if(st.dup){doc.setFontSize(10);doc.setTextColor(nSus?150:30,nSus?80:110,nSus?0:60);doc.text(nSus?nSus+' lançamento'+(nSus>1?'s':'')+' com possível duplicidade (destacados).':'Nenhuma possível duplicidade.',M,y);doc.setTextColor(0);y+=8}
  const corpo=ls.map(l=>{const r=l.r,s=dup[r.id];
    let d=r.tipo==='pag'?'Acerto: '+nm(r.de)+' pagou a '+nm(r.para):l.desc;
    if(s)d+='\nPossível duplicidade com '+s.map(x=>'"'+(x.r.tipo==='pag'?'acerto de '+nm(x.r.de):x.r.desc)+'" ('+dataBR(x.r.data)+', '+txt(fmt(x.r.valor,x.r.moeda))+')').join('; ');
    return[dataBR(r.data),txt(d),txt(l.por.map(nm).join(' + ')),txt(r.tipo==='pag'?'':Object.keys(r.part||{}).map(nm).join(', ')),txt(fmt(l.valor,l.moeda))+(st.pessoa&&l.total!==l.valor?'\nde '+txt(fmt(l.total,l.moeda)):'')]});
  doc.autoTable({startY:y+6,margin:{left:M,right:M},head:[['Data','Descrição','Pago por','Dividido entre','Valor']],body:corpo.length?corpo:[['','Nenhum pagamento.','','','']],
    styles:{font:'helvetica',fontSize:8.5,cellPadding:4,valign:'top',overflow:'linebreak'},headStyles:{fillColor:[16,72,70],textColor:255},
    columnStyles:{0:{cellWidth:52},2:{cellWidth:78},3:{cellWidth:110},4:{cellWidth:72,halign:'right'}},
    didParseCell:h=>{if(h.section==='body'&&ls[h.row.index]&&dup[ls[h.row.index].r.id]){h.cell.styles.fillColor=[251,239,214];if(h.column.index===1)h.cell.styles.textColor=[120,70,0]}},
    didDrawPage:()=>{const n=doc.internal.getNumberOfPages();doc.setFontSize(8);doc.setTextColor(120);doc.text('SplitApp · splitapp.kovags.com · página '+n,W-M,doc.internal.pageSize.getHeight()-20,{align:'right'});doc.setTextColor(0)}});
  const nomeArq='splitapp-detalhamento-'+(g.nome+(st.pessoa?'-'+nm(st.pessoa):'')+(st.so?'-suspeitos':'')).normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\w\-]+/g,'-').toLowerCase()+'.pdf';
  const blob=doc.output('blob'),arq=new File([blob],nomeArq,{type:'application/pdf'});
  // no celular, a folha de compartilhar salva ou envia o PDF; no computador, baixa o arquivo
  if(/Android|iPhone|iPad/.test(navigator.userAgent)&&navigator.canShare&&navigator.canShare({files:[arq]}))try{await navigator.share({files:[arq],title:'Detalhamento · '+g.nome});return}catch(e){if(e&&e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=nomeArq;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}

function vGrupo(C,gid,aba){
  const g=grupo(gid);if(!g){main.innerHTML='<p>Grupo não encontrado.</p><a href="#/grupos">Voltar</a>';return}
  const st=C.ctx[gid],l=st.liq[EU]||{};
  const meus=st.rel.filter(x=>x.de===EU||x.para===EU),outros=st.rel.length-meus.length;
  const comQuem=new Set(meus.map(x=>x.de===EU?x.para:x.de)).size;
  const rod=st.rel.length?(meus.length?meus.length+' saldo'+(meus.length>1?'s':'')+' seu'+(meus.length>1?'s':'')+' com '+comQuem+' pessoa'+(comQuem>1?'s':''):'Nenhum saldo seu')+(outros?' e '+outros+' entre as outras pessoas':'')+'. <a href="#/g/'+gid+'/saldos">Ver quem deve a quem</a>':'';
  let h='<a class="voltar" href="#/grupos">← Grupos</a>'+cedula((g.tipo||'Grupo')+' em '+g.moeda,g.nome,g.membros.map(nome).map(esc).join(', '),l,rod);
  const fch=travado(gid);
  h+='<div class="acoes linha">'+(fch?'':'<button class="btn sofab" data-a="novaDesp" data-g="'+gid+'">Adicionar despesa</button>')+(pode.configGrupo(g)&&(ADMIN||!consolidacaoValida(g))?'<button class="btn alt" data-a="consolidar" data-g="'+gid+'">'+(g.consolidacao&&consolidacaoValida(g)?'<span class="lg">Ver consolidação</span><span class="ct">Consolidação</span>':'<span class="lg">Consolidar lançamentos</span><span class="ct">Consolidar</span>')+'</button>':'')+'<button class="btn alt" data-a="acertar" data-g="'+gid+'"><span class="lg">Registrar acerto</span><span class="ct">Acerto</span></button>'+
    (ADMIN&&g.consolidacao?'<button class="btn del" data-a="reabrir" data-g="'+gid+'"><span class="lg">Reabrir saldo calculado</span><span class="ct">Reabrir</span></button>':'')+'</div>';
  if(g.consolidacao){const ok=consolidacaoValida(g),c=g.consolidacao,qd=new Date(c.em).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'});
    h+='<p class="small" style="margin:-4px 0 10px"><b class="'+(ok?'pos':'neg')+'">'+(ok?'Grupo fechado':'Consolidação desatualizada')+'</b> · câmbio congelado em '+qd+' ('+c.moeda+')'+(ok?'. Os saldos são os do fechamento, em '+c.moeda+'; só dá para registrar acertos'+(ADMIN?'. Para mudar lançamentos, reabra o grupo.':', e só o administrador reabre.'):'; houve mudanças antes do bloqueio. Reabra e consolide de novo.')+'</p>'}
  else h+='<p class="small mute" style="margin:-4px 0 10px">Lançamentos não consolidados: os relatórios deste grupo são provisórios.</p>';
  h+='<div class="seg" role="tablist">'+[['despesas','Lançamentos'],['saldos','Saldos'],['pagamentos','Detalhamento'],['resumo','Resumo'],...(pode.configGrupo(g)?[['config','Configurar']]:[])].map(([k,t])=>'<button aria-pressed="'+(aba===k)+'" data-a="aba" data-g="'+gid+'" data-aba="'+k+'">'+t+'</button>').join('')+'</div>';
  const regs=D.regs.filter(r=>r.grupo===gid);
  if(aba==='despesas')h+=campoBusca('g:'+gid,regs,true);
  else if(aba==='saldos'){
    h+='<h2>Saldo de cada pessoa</h2><div class="lista">'+g.membros.map(p=>{const o=st.liq[p]||{};const ms=moedasDe(o);return'<div class="item">'+avatar(p)+'<span class="t"><b>'+esc(nome(p))+'</b></span><span class="v">'+(ms.length?ms.map(m=>'<span class="'+(o[m]>0?'pos':'neg')+'">'+(o[m]>0?'recebe ':'deve ')+'<b class="n">'+fmt(Math.abs(o[m]),m)+'</b></span>').join('<br>'):'<span class="mute">quite</span>')+'</span></div>'}).join('')+'</div>';
    h+='<h2>Quem paga quem</h2>'+(st.rel.length?'<div class="lista">'+st.rel.map(x=>'<div class="item"><span class="t"><b>'+esc(nome(x.de))+' → '+esc(nome(x.para))+'</b><small>'+(g.simplificar!==false?'dívidas simplificadas':'dívidas entre pares')+'</small></span><span class="v"><b class="n">'+fmt(x.valor,x.moeda)+'</b><button class="btn sm alt" style="margin-top:4px" data-a="acertar" data-g="'+gid+'" data-de="'+x.de+'" data-para="'+x.para+'" data-v="'+x.valor+'" data-m="'+x.moeda+'">Registrar acerto</button></span></div>').join('')+'</div>':'<div class="card mute">Ninguém deve nada.</div>');
    h+=listaFechamentos(g);
  }
  else if(aba==='pagamentos')h+=telaPagamentos(gid);
  else if(aba==='resumo')h+=resumoGrupo(regs.filter(r=>!r.excluido&&r.tipo==='desp'));
  else if(pode.configGrupo(g))h+=configGrupo(g);
  main.innerHTML=h;ligarBusca();ligarPagamentos();ligarFechamentos(g)}
function resumoGrupo(desp){
  if(!desp.length)return'<div class="card mute">Sem despesas para resumir.</div>';
  const porM={};for(const r of desp){const e=efetivo(r);const o=porM[e.moeda]=porM[e.moeda]||{total:0,meu:0,pago:0,cats:{}};o.total+=e.total;o.meu+=e.part[EU]||0;o.pago+=e.pag[EU]||0;o.cats[r.cat||'geral']=(o.cats[r.cat||'geral']||0)+e.total}
  return Object.entries(porM).map(([m,o])=>{const mx=Math.max(...Object.values(o.cats));
    return'<h2>Gastos em '+m+'</h2><div class="kpis"><div class="kpi"><span>Total do grupo</span><b class="n">'+fmt(o.total,m)+'</b></div><div class="kpi"><span>Sua parte</span><b class="n">'+fmt(o.meu,m)+'</b></div><div class="kpi"><span>Você pagou</span><b class="n">'+fmt(o.pago,m)+'</b></div></div><div class="card">'+
    Object.entries(o.cats).sort((a,b)=>b[1]-a[1]).map(([k,v])=>'<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:14px"><span>'+catInfo(k)[1]+'</span><b class="n">'+fmt(v,m)+'</b></div><div class="barra"><b style="width:'+(100*v/mx).toFixed(1)+'%;background:'+catInfo(k)[2]+'"></b></div></div>').join('')+'</div>'}).join('')}
function configGrupo(g){
  return'<div class="card"><label for="cgNome">Nome</label><input id="cgNome" value="'+esc(g.nome)+'">'+
  '<div class="l2"><div><label for="cgMoeda">Moeda do grupo</label><select id="cgMoeda">'+opcoesMoeda(g.moeda,moedasUsadas())+'</select></div>'+
  '<div><label for="cgTipo">Tipo</label><select id="cgTipo">'+['Viagem','Casa','Casal','Outro'].map(t=>'<option'+(t===g.tipo?' selected':'')+'>'+t+'</option>').join('')+'</select></div></div>'+
  '<label class="opc"><input type="checkbox" id="cgSimp"'+(g.simplificar!==false?' checked':'')+'> <span><b>Simplificar dívidas</b><br><span class="mute small">Reorganiza as dívidas para o menor número de pagamentos, sem mudar o saldo de ninguém.</span></span></label>'+
  '<h3>Pessoas do grupo</h3><div class="chips" id="cgMembros">'+[EU,...D.pessoas.filter(p=>!p.excluido||g.membros.includes(p.id)).map(p=>p.id)].map(id=>'<button type="button" class="chip" data-id="'+id+'" aria-pressed="'+g.membros.includes(id)+'"'+(id===EU?' disabled':'')+'>'+esc(nome(id))+'</button>').join('')+'</div>'+
  '<div class="acoes"><button class="btn sm alt" data-a="novaPessoa" data-g="'+g.id+'">Nova pessoa</button></div>'+
  '<p class="erro" id="cgErro"></p><div class="acoes"><button class="btn" data-a="salvarGrupo" data-g="'+g.id+'">Salvar</button><button class="btn alt" data-a="importarSw" data-g="'+g.id+'">Importar do Splitwise</button><button class="btn alt" data-a="exportar" data-g="'+g.id+'">Exportar CSV</button><button class="btn alt" data-a="arquivar" data-g="'+g.id+'">'+(g.arquivado?'Desarquivar':'Arquivar')+'</button><button class="btn del" data-a="excluirGrupo" data-g="'+g.id+'">Excluir grupo</button></div></div>'}

function vAmigo(C,pid){
  const p=pessoa(pid);if(!p){main.innerHTML='<p>Pessoa não encontrada.</p><a href="#/amigos">Voltar</a>';return}
  const o=C.amigos[pid]||{};
  let h='<a class="voltar" href="#/">← Início</a><div style="display:flex;align-items:center;gap:12px">'+avatar(pid)+'<h1 style="flex:1">'+esc(p.nome)+'</h1>'+(pode.editarPessoa(p)?'<button class="btn sm alt" data-a="editarPessoa" data-id="'+pid+'">Editar</button>':'')+'</div>'+(p.email?'<p class="small mute" style="margin:4px 0 0">'+esc(p.email)+' · entra no SplitApp com esta conta Google</p>':'')+pixHTML(p);
  h+='<div class="card">'+(moedasDe(o).length?moedasDe(o).map(m=>'<div class="'+(o[m]>0?'pos':'neg')+'" style="font-weight:700;font-size:18px">'+(o[m]>0?esc(p.nome)+' te deve ':'Você deve a '+esc(p.nome)+' ')+'<span class="n">'+fmt(Math.abs(o[m]),m)+'</span></div>').join(''):'<b>Vocês estão quites.</b>');
  const porG=Object.keys(o).filter(k=>k[0]==='@');
  if(porG.length)h+='<div class="small mute" style="margin-top:6px">'+porG.map(k=>{const cid=k.slice(1),gg=grupo(cid);return moedasDe(o[k]).map(m=>'<div class="n">'+(cid==='_'?'Sem grupo':esc(gg?gg.nome:'?'))+': '+(o[k][m]>0?'te deve ':'você deve ')+fmt(Math.abs(o[k][m]),m)+'</div>').join('')}).join('')+'</div>';
  h+='</div><div class="acoes"><button class="btn" data-a="novaDesp" data-p="'+pid+'">Adicionar despesa</button></div>';
  const regs=D.regs.filter(r=>!r.excluido&&(r.tipo==='pag'||r.tipo==='saldo'?(r.de===pid||r.para===pid):r.tipo==='desp'?(pid in r.pag||pid in r.part):false));
  h+='<h2>Lançamentos com '+esc(p.nome)+'</h2>'+campoBusca('p:'+pid,regs,false);
  main.innerHTML=h;ligarBusca()}
/* ------------------------------ notificações no celular ------------------------------ */
// quadro com o estado neste aparelho (Atividade) e convite para ativar (Início); a lógica fica em notificacoes.js
const NOTIF_TXT={
  ativo:'Ativas neste aparelho. Você é avisado quando alguém incluir, alterar ou excluir lançamentos nos seus grupos (um resumo a cada 10 minutos).',
  inativo:'Receba um aviso no celular quando alguém incluir, alterar ou excluir lançamentos nos seus grupos.',
  bloqueado:'As notificações estão bloqueadas para o SplitApp neste aparelho. Libere nas configurações do celular (Apps › SplitApp › Notificações) ou do navegador e volte aqui.',
  'ios-instalar':'No iPhone, as notificações só funcionam com o SplitApp na tela de início: no Safari, toque em Compartilhar › Adicionar à Tela de Início e abra o app por lá.',
  'sem-suporte':'Este navegador não recebe notificações. No Android, use o app ou o Chrome; no iPhone, o app na tela de início.'};
function htmlNotif(st){const b=(id,t,alt)=>'<button class="btn sm'+(alt?' alt':'')+'" type="button" id="'+id+'">'+t+'</button>';
  return'<div class="notifTopo"><b>Notificações</b>'+(st==='ativo'?'<span class="pos small">ativas</span>':'')+'</div><p class="small" style="margin:4px 0 8px">'+esc(NOTIF_TXT[st]||'')+'</p>'+
    '<div class="linha" style="gap:8px;flex-wrap:wrap">'+(st==='inativo'?b('notifAtivar','Ativar notificações'):'')+(st==='ativo'?b('notifTestar','Enviar um teste',1)+b('notifDesativar','Desativar',1):'')+'</div><p class="small" id="notifMsg" role="status" style="margin:6px 0 0"></p>'}
async function quadroNotif(el){if(!el||!window.SplitAppNotif)return;let st;try{st=await SplitAppNotif.estado()}catch(e){st='sem-suporte'}
  if(!document.body.contains(el))return;el.hidden=false;el.innerHTML=htmlNotif(st);const msg=t=>{const m=el.querySelector('#notifMsg');if(m)m.textContent=t};
  const acao=(id,fn)=>{const x=el.querySelector('#'+id);if(x)x.onclick=async()=>{x.disabled=true;try{await fn()}catch(e){msg(e.message==='bloqueado'?NOTIF_TXT.bloqueado:'Não consegui: '+(e.message||'erro'))}x.disabled=false}};
  acao('notifAtivar',async()=>{await SplitAppNotif.ativar();await quadroNotif(el);msg('Pronto. Toque em “Enviar um teste” para conferir.')});
  acao('notifDesativar',async()=>{await SplitAppNotif.desativar();await quadroNotif(el);msg('Notificações desativadas neste aparelho.')});
  acao('notifTestar',async()=>{const r=await SplitAppNotif.testar();msg(r.enviados?'Teste enviado. Deve chegar em alguns segundos.':'O teste não chegou ao serviço de notificações. Desative e ative de novo.')})}
// convite na tela inicial: só para quem pode ativar e ainda não ativou; "Agora não" esconde por 30 dias
async function conviteNotif(){const el=$('#conviteNotif');if(!el||!window.SplitAppNotif)return;
  try{const t=+localStorage.getItem('sa_notif_dispensa')||0;if(Date.now()-t<30*864e5)return}catch(e){}
  let st;try{st=await SplitAppNotif.estado()}catch(e){return}if(st!=='inativo'||!document.body.contains(el))return;
  el.hidden=false;el.innerHTML='<b>Quer ser avisado no celular?</b><p class="small" style="margin:4px 0 8px">Quando alguém incluir, alterar ou excluir um lançamento nos seus grupos, chega um resumo.</p><div class="linha" style="gap:8px"><button class="btn sm" type="button" id="cnAtivar">Ativar</button><button class="btn sm alt" type="button" id="cnDepois">Agora não</button></div><p class="small" id="cnMsg" role="status" style="margin:6px 0 0"></p>';
  $('#cnDepois').onclick=()=>{try{localStorage.setItem('sa_notif_dispensa',String(Date.now()))}catch(e){}el.hidden=true};
  $('#cnAtivar').onclick=async()=>{const b=$('#cnAtivar');b.disabled=true;try{await SplitAppNotif.ativar();el.innerHTML='<b>Notificações ativas.</b> <span class="small">Dá para testar ou desativar na Atividade.</span>'}catch(e){$('#cnMsg').textContent=e.message==='bloqueado'?NOTIF_TXT.bloqueado:'Não consegui: '+(e.message||'erro');b.disabled=false}}}
function vAtividade(){
  let h='<h1>'+(pode.historico()?'Atividade':'Buscar')+'</h1>'+(REM.push?'<div class="aviso notif" id="quadroNotif" hidden></div>':'')+'<label for="busca">Buscar lançamentos</label><input type="search" id="busca" placeholder="Descrição, pessoa ou valor">';
  h+='<div id="resBusca"></div>';
  if(pode.historico())h+='<h2>Histórico</h2><div class="lista">'+(D.ativ.length?D.ativ.slice(0,150).map(a=>'<'+(a.ref?'button data-a="verReg" data-id="'+a.ref+'"':'div')+' class="item"><span class="t"><b style="font-weight:500">'+esc(a.txt)+'</b><small>'+(a.por?'<b class="por">'+esc(a.por)+'</b> · ':'')+new Date(a.em).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'})+'</small></span></'+(a.ref?'button':'div')+'>').join(''):'<div class="vazio">Sem atividade.</div>')+'</div>';
  if(window.SplitAppInstalado&&window.SplitAppInstalado()&&window.SplitAppEncerrar&&!REM.local)h+='<div class="encerrar"><button class="btn alt sm" id="encerrar" type="button">Encerrar sessão</button><p class="small mute">Para entrar com outra conta Google neste aparelho.</p></div>';
  main.innerHTML=h;quadroNotif($('#quadroNotif'));
  if($('#encerrar'))$('#encerrar').onclick=()=>{if(confirm('Encerrar a sessão neste aparelho? Para voltar, será preciso entrar de novo com a conta Google.'))window.SplitAppEncerrar()};
  if(!pode.historico())$('#busca').focus();
  $('#busca').oninput=e=>{const q=e.target.value.trim().toLowerCase();if(!q){$('#resBusca').innerHTML='';return}
    const rs=D.regs.filter(r=>{const s=[r.desc,r.nota,(r.tipo==='pag'||r.tipo==='saldo')?nome(r.de)+' '+nome(r.para):'',...Object.keys(r.pag||{}).map(nome),...Object.keys(r.part||{}).map(nome),paraCampo(r.valor),r.grupo&&grupo(r.grupo)?grupo(r.grupo).nome:''].join(' ').toLowerCase();return s.includes(q)});
    $('#resBusca').innerHTML='<h2>Resultados ('+rs.length+')</h2>'+listaRegs(rs.slice(0,100))}}

/* ------------------------------ diálogo ------------------------------ */
function abrir(tit,corpo,rodape){dlg.onpaste=null;dlg.innerHTML='<div class="dh"><button class="x" data-a="fechar" aria-label="Fechar">×</button><h2 id="dlgTit">'+tit+'</h2></div><div class="db">'+corpo+'</div>'+(rodape?'<div class="df">'+rodape+'</div>':'');
  if(!dlg.open)dlg.showModal();dlg.scrollTop=0}
function fechar(){if(dlg.open)dlg.close();dlg.innerHTML='';dlg.onpaste=null}
dlg.addEventListener('cancel',e=>{e.preventDefault();fechar()});

/* ------------------------------ pessoas e grupos ------------------------------ */
function formPessoa(p,depois,preGrupo){
  const temLanc=p&&D.regs.some(r=>!r.excluido&&(r.tipo==='desp'?(p.id in r.pag||p.id in r.part):(r.de===p.id||r.para===p.id)));
  const eu=p&&p.id===EU,podeEmail=pode.mudarEmail(p);
  const gsP=D.grupos.filter(g=>!g.arquivado&&pode.configGrupo(g)),selG=new Set(p?gsP.filter(g=>g.membros.includes(p.id)).map(g=>g.id):[]);if(preGrupo)selG.add(preGrupo);
  const lancNoGrupo=(id,gid)=>D.regs.some(r=>!r.excluido&&r.grupo===gid&&(r.tipo==='desp'?(id in r.pag||id in r.part):(r.de===id||r.para===id)));
  abrir(eu?'Seu cadastro':p?'Editar pessoa':'Nova pessoa','<label for="pNome">Nome</label><input id="pNome" autocomplete="off" value="'+esc(p?(eu&&p.nome==='Você'?'':p.nome):'')+'">'+
    '<label for="pEmail">E-mail Google (Gmail)</label><input id="pEmail" type="email" inputmode="email" autocomplete="off" value="'+esc(p&&p.email||'')+'" placeholder="nome@gmail.com"'+(podeEmail?'':' disabled')+'>'+
    '<p class="small mute" style="margin:4px 0 0">'+(eu?'É com esta conta que você entra.':'Com o e-mail, a pessoa entra no SplitApp pelo Google e vê os grupos de que participa: lança despesas e acertos, cria grupos e gera relatórios. O histórico de alterações não aparece para ela.')+'</p>'+
    '<label for="pPix">Chave Pix</label><input id="pPix" autocomplete="off" value="'+esc(p&&(p.pix||p.obs)||'')+'" placeholder="CPF, e-mail, telefone ou chave aleatória">'+
    (!eu&&gsP.length?'<label>Grupos</label><div class="chips" id="pGrupos">'+gsP.map(g=>'<button type="button" class="chip" data-g="'+g.id+'" aria-pressed="'+selG.has(g.id)+'">'+esc(g.nome)+'</button>').join('')+'</div><p class="small mute" style="margin:4px 0 0">Toque para incluir ou tirar a pessoa do grupo. Quem já tem lançamentos num grupo não pode sair dele.</p>':'')+
    (p&&!eu&&pode.removerPessoa(p)?'<p class="small mute" style="margin-top:14px">Só dá para excluir quem não tem saldo pendente. A pessoa some das listas e perde o acesso; o nome continua nas despesas antigas.'+(ADMIN?'':' O administrador pode restaurar.')+'</p>':'')+'<p class="erro" id="pErro"></p>',
    (p&&!eu&&pode.removerPessoa(p)?'<button class="btn del" id="pDel">Excluir</button><span class="sp"></span>':'')+'<button class="btn alt" data-a="fechar">Cancelar</button><button class="btn" id="pOk">Salvar</button>');
  $('#pNome').focus();
  if($('#pGrupos'))$('#pGrupos').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;const g=b.dataset.g;
    if(selG.has(g)){if(p&&lancNoGrupo(p.id,g)){$('#pErro').textContent=p.nome+' tem lançamentos em '+grupo(g).nome+' e não pode sair do grupo.';return}selG.delete(g)}else selG.add(g);
    $('#pErro').textContent='';b.setAttribute('aria-pressed',selG.has(g))};
  $('#pOk').onclick=()=>{const n=$('#pNome').value.trim(),em=$('#pEmail').value.trim().toLowerCase(),pix=$('#pPix').value.trim();
    if(!n){$('#pErro').textContent='Informe o nome.';return}
    if(D.pessoas.some(x=>x.nome.toLowerCase()===n.toLowerCase()&&(!p||x.id!==p.id))){$('#pErro').textContent='Já existe alguém com esse nome.';return}
    if(podeEmail&&em){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){$('#pErro').textContent='E-mail inválido.';return}
      if([...D.pessoas,D.meuPerfil].some(x=>x&&(x.email||'').toLowerCase()===em&&(!p||x.id!==p.id))){$('#pErro').textContent='Este e-mail já está cadastrado para outra pessoa.';return}}
    let id;
    if(p){p.nome=n;if(podeEmail)p.email=em;p.pix=pix;delete p.obs;id=p.id;log((eu?'Cadastro próprio editado: ':'Pessoa editada: ')+n)}
    else{id=uid();D.pessoas.push({id,nome:n,email:em,pix,criadoPor:REM.uid});log('Pessoa adicionada: '+n+(em?' (com acesso)':''))}
    if(!eu)for(const g of gsP){const tem=g.membros.includes(id);if(selG.has(g.id)&&!tem){g.membros.push(id);log(n+' incluído(a) no grupo '+g.nome,null,g.id)}else if(!selG.has(g.id)&&tem&&!lancNoGrupo(id,g.id)){g.membros=g.membros.filter(m=>m!==id);log(n+' saiu do grupo '+g.nome,null,g.id)}}
    salvar();fechar();if(depois)depois(id);else render()};
  const del=$('#pDel');if(del)del.onclick=async()=>{if(!confirm('Excluir '+p.nome+'? A pessoa some das listas e perde o acesso.'))return;
    del.disabled=true;del.textContent='Excluindo…';$('#pErro').textContent='';
    try{await REM.excluirPessoa(p.id);log('Pessoa excluída: '+p.nome);preparar(await REM.recarregar());fechar();irPara('#/amigos');render()}
    catch(e){del.disabled=false;del.textContent='Excluir';$('#pErro').textContent=e.message||'Não consegui excluir.'}};
  $('#pNome').onkeydown=e=>{if(e.key==='Enter')$('#pOk').click()}}
function formGrupo(){
  const sel=new Set([EU]);
  const chips=()=>[EU,...ativos().map(p=>p.id)].map(id=>'<button type="button" class="chip" data-id="'+id+'" aria-pressed="'+sel.has(id)+'"'+(id===EU?' disabled':'')+'>'+esc(nome(id))+'</button>').join('');
  abrir('Novo grupo','<label for="gNome">Nome do grupo</label><input id="gNome" placeholder="Ex.: Viagem a Buenos Aires" autocomplete="off"><div class="l2"><div><label for="gTipo">Tipo</label><select id="gTipo"><option>Viagem</option><option>Casa</option><option>Casal</option><option>Outro</option></select></div><div><label for="gMoeda">Moeda do grupo</label><select id="gMoeda">'+opcoesMoeda(D.cfg.moeda,moedasUsadas())+'</select></div></div>'+
    '<p class="small mute" style="margin-top:6px">Despesas em outra moeda podem ser convertidas para a moeda do grupo na hora do lançamento, pelo câmbio do Wise com tarifas e impostos.</p><h3>Quem participa</h3><div class="chips" id="gChips">'+chips()+'</div><div class="l3" style="margin-top:10px"><input id="gNova" placeholder="Adicionar pessoa nova" autocomplete="off"><button class="btn alt" id="gAdd" type="button">Adicionar</button></div><p class="erro" id="gErro"></p>',
    '<button class="btn alt" data-a="fechar">Cancelar</button><button class="btn" id="gOk">Criar grupo</button>');
  $('#gNome').focus();
  $('#gChips').onclick=e=>{const b=e.target.closest('.chip');if(!b||b.disabled)return;const id=b.dataset.id;sel.has(id)?sel.delete(id):sel.add(id);b.setAttribute('aria-pressed',sel.has(id))};
  const add=()=>{const n=$('#gNova').value.trim();if(!n)return;let p=D.pessoas.find(x=>x.nome.toLowerCase()===n.toLowerCase());if(!p){p={id:uid(),nome:n,criadoPor:REM.uid};D.pessoas.push(p);log('Pessoa adicionada: '+n)}sel.add(p.id);$('#gNova').value='';$('#gChips').innerHTML=chips();$('#gNova').focus()};
  $('#gAdd').onclick=add;$('#gNova').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add()}};
  $('#gOk').onclick=()=>{const n=$('#gNome').value.trim();if(!n){$('#gErro').textContent='Dê um nome ao grupo.';return}if(sel.size<2){$('#gErro').textContent='Inclua pelo menos mais uma pessoa.';return}
    const g={id:uid(),nome:n,tipo:$('#gTipo').value,moeda:$('#gMoeda').value,membros:[...sel],simplificar:true,criado:agoraMs(),criadoPor:REM.uid};D.grupos.push(g);log('Grupo criado: '+n,null,g.id);salvar();fechar();irPara('#/g/'+g.id)}}

/* ------------------------------ conversão (print, manual, referência) ------------------------------ */
// widget reutilizável; obter() devolve {de, para, valor}
function convHTML(px){return'<div class="conv" id="'+px+'Box" hidden><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="flex:1" id="'+px+'Tit">Conversão</b>'+
  '<label class="opc" style="margin:0"><input type="checkbox" id="'+px+'On" checked> converter</label></div><div id="'+px+'Corpo">'+
  '<div class="acoes" style="margin:8px 0"><button type="button" class="btn sm" id="'+px+'Wise">Cotação Wise agora</button><label class="btn sm alt" style="margin:0" for="'+px+'Arq">Ler print</label><input type="file" id="'+px+'Arq" accept="image/*" hidden><button type="button" class="btn sm alt" id="'+px+'Ref">Referência</button></div>'+
  '<p class="small mute" id="'+px+'Dica" style="margin:0">Use a cotação do Wise em tempo real ou envie o print da conversão (Wise, banco ou cartão). No computador, também dá para colar o print com Ctrl+V.</p><div id="'+px+'WiseRes"></div>'+
  '<div class="print" id="'+px+'Print"></div>'+
  '<div class="l2"><div><label for="'+px+'Taxa" id="'+px+'TaxaL">Taxa</label><input id="'+px+'Taxa" inputmode="decimal" autocomplete="off"></div><div><label for="'+px+'Tot" id="'+px+'TotL">Valor convertido</label><input id="'+px+'Tot" inputmode="decimal" autocomplete="off"></div></div>'+
  '<p class="small mute" id="'+px+'Origem" style="margin:6px 0 0"></p></div></div>'}
function convWidget(px,obter){
  const W={origem:'manual',detalhe:'',totalFixo:null};
  const box=$('#'+px+'Box'),on=$('#'+px+'On'),taxa=$('#'+px+'Taxa'),tot=$('#'+px+'Tot');
  function atual(){const o=obter();const precisa=o.de&&o.para&&o.de!==o.para;box.hidden=!precisa;
    if(precisa){$('#'+px+'Tit').textContent='Converter '+o.de+' → '+o.para;$('#'+px+'TaxaL').textContent='1 '+o.de+' = ? '+o.para;$('#'+px+'TotL').textContent='Valor em '+o.para;$('#'+px+'Corpo').hidden=!on.checked;
      if(W.totalFixo==null){const t=lerNumero(taxa.value,true);tot.value=isFinite(t)&&isFinite(o.valor)?paraCampo(Math.round(o.valor*t)):''}}
    return o}
  on.onchange=atual;
  taxa.oninput=()=>{W.totalFixo=null;W.origem='manual';W.detalhe='';$('#'+px+'Origem').textContent='';atual()};
  tot.oninput=()=>{const o=obter(),v=lerCentavos(tot.value);if(isFinite(v)&&o.valor>0){W.totalFixo=v;taxa.value=fmtTaxa(v/o.valor);W.origem=W.origem==='print'?'print':'manual'}};
  async function lerArquivo(f){if(!f)return;W.arquivo=f;const o=obter();const pr=$('#'+px+'Print');
    const url=URL.createObjectURL(f);pr.innerHTML='<img alt="Print enviado" src="'+url+'"><p class="small" role="status">Lendo o print… (na primeira vez, o leitor leva alguns segundos para carregar)</p>';
    try{const texto=await ocr(f);mostrarAnalise(texto,url)}catch(e){pr.innerHTML='<img alt="Print enviado" src="'+url+'"><p class="erro">Não consegui ler o print. Digite a taxa ou o valor convertido.</p>'}}
  function mostrarAnalise(texto,url){const o=obter();const a=analisarPrint(texto,o.de,o.para);const pr=$('#'+px+'Print');
    let h='<img alt="Print enviado" src="'+url+'">';
    if(!a.opcoes.length)h+='<p class="aviso">Não encontrei no print uma conversão entre '+o.de+' e '+o.para+'. Confira se o print mostra as duas moedas, ou digite a taxa.</p>';
    else h+='<div role="radiogroup" aria-label="Taxa encontrada">'+a.opcoes.map((op,i)=>'<label class="opc"><input type="radio" name="'+px+'Op" value="'+i+'"'+(i===0?' checked':'')+'><span>'+esc(op.rotulo)+'<br><b class="n">1 '+o.de+' = '+fmtTaxa(+op.taxa.toFixed(6))+' '+o.para+'</b></span></label>').join('')+'</div>';
    h+='<details><summary>Texto lido do print</summary><pre class="ocr">'+esc(texto)+'</pre></details>';pr.innerHTML=h;
    const usar=i=>{const op=a.opcoes[i];if(!op)return;const v=obter();
      if(op.tipo==='efetiva'&&(!isFinite(v.valor)||!v.valor)&&W.preencher){W.preencher(op.x);}
      const v2=obter();taxa.value=fmtTaxa(+op.taxa.toFixed(6));
      if(op.tipo==='efetiva'&&Math.abs(op.x-v2.valor)<=1){W.totalFixo=op.y;tot.value=paraCampo(op.y)}else{W.totalFixo=null}
      W.origem='print';W.detalhe=op.rotulo;$('#'+px+'Origem').textContent='Origem: print. '+op.rotulo;atual()};
    pr.querySelectorAll('input[type=radio]').forEach(r=>r.onchange=()=>usar(+r.value));usar(0)}
  $('#'+px+'Arq').onchange=e=>lerArquivo(e.target.files[0]);
  W.colar=e=>{if(box.hidden)return;const it=[...(e.clipboardData&&e.clipboardData.items||[])].find(i=>i.type.startsWith('image/'));if(it){e.preventDefault();lerArquivo(it.getAsFile())}};
  dlg.addEventListener('paste',W.colar);
  $('#'+px+'Ref').onclick=async()=>{const o=obter();const b=$('#'+px+'Ref');b.disabled=true;b.textContent='Buscando…';
    try{const t=await cotacao(o.de,o.para);taxa.value=fmtTaxa(+t.taxa.toFixed(6));W.totalFixo=null;W.origem='referência';W.detalhe=t.fonte;$('#'+px+'Origem').textContent='Origem: cotação de referência ('+t.fonte+'), sem tarifas.';atual()}
    catch(e){$('#'+px+'Origem').textContent='Não consegui buscar a cotação agora.'}b.disabled=false;b.textContent='Cotação de referência'};
  // Wise em tempo real: sempre a compra da moeda pelo Wise, já com a tarifa (pede o valor da despesa)
  $('#'+px+'Wise').onclick=async()=>{const o=obter(),b=$('#'+px+'Wise'),res=$('#'+px+'WiseRes');res.innerHTML='';
    if(!(o.valor>0)){res.innerHTML='<p class="aviso">Informe o valor primeiro: a cotação do Wise é a compra exata desse valor, com a tarifa.</p>';return}
    b.disabled=true;b.textContent='Consultando o Wise…';
    try{const[q]=await wiseCotar([{de:o.para,para:o.de,valor:o.valor/100,lado:'destino'}]);
      if(!q||!q.ok||!q.taxa)throw new Error(q&&q.erro||'sem cotação');
      // câmbio comercial do Wise em tempo real + a tarifa dos prints do Wise para a moeda comprada
      const com=1/q.taxa,pc=tarifaPct(o.de),vet=com/(1-pc),tot=Math.round(o.valor*vet),hora=new Date(q.criado).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'});
      taxa.value=fmtTaxa(+vet.toFixed(6));W.totalFixo=tot;$('#'+px+'Tot').value=paraCampo(tot);W.origem='Wise';
      W.detalhe='Câmbio comercial do Wise 1 '+o.de+' = '+fmtTaxa(+com.toFixed(6))+' '+o.para+' + tarifas e impostos de '+fmtPct(pc)+' (prints do Wise) = '+fmt(tot,o.para)+' · '+hora;
      $('#'+px+'Origem').textContent='Origem: Wise. '+W.detalhe;atual()}
    catch(e){res.innerHTML='<p class="aviso">Não consegui a cotação do Wise agora ('+esc(e.message||'erro')+'). Tente de novo, envie o print ou use a Referência.</p>'}
    b.disabled=false;b.textContent='Cotação Wise agora'};
  W.atual=atual;
  W.carregar=c=>{if(!c){on.checked=true;return}on.checked=true;taxa.value=fmtTaxa(c.taxa);W.origem=c.origem||'manual';W.detalhe=c.detalhe||'';W.totalFixo=c.total!=null?c.total:null;if(c.total!=null)tot.value=paraCampo(c.total);$('#'+px+'Origem').textContent=c.origem?'Origem: '+c.origem+(c.detalhe?'. '+c.detalhe:''):''};
  W.ler=()=>{const o=atual();if(box.hidden||!on.checked)return{conv:null};const t=lerNumero(taxa.value,true);
    if(!(t>0))return{erro:'Informe a taxa de conversão ou envie o print.'};
    const total=W.totalFixo!=null?W.totalFixo:Math.round(o.valor*t);
    return{conv:{para:o.para,taxa:+t.toFixed(8),total,origem:W.origem,detalhe:W.detalhe}}};
  return W}
let _tess=null;
function carregarTesseract(){return _tess=_tess||new Promise((ok,er)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';s.onload=()=>ok(window.Tesseract);s.onerror=er;document.head.append(s)})}
// modo 'cinza' (padrão, prints do Splitwise e do câmbio): tons de cinza, invertendo o modo escuro;
// 'bin': além disso, preto e branco puro (limiar de Otsu), que tira fundos de caixas e botões;
// 'cor': a imagem como está, só redimensionada (o Tesseract binariza sozinho e às vezes acerta o que os outros erram)
function limiarOtsu(d){const h=new Array(256).fill(0);for(let i=0;i<d.length;i+=4)h[d[i]|0]++;const tot=d.length/4;let s=0;for(let i=0;i<256;i++)s+=i*h[i];
  let sb=0,wb=0,melhor=0,t=128;for(let i=0;i<256;i++){wb+=h[i];if(!wb)continue;const wf=tot-wb;if(!wf)break;sb+=i*h[i];const v=wb*wf*(sb/wb-(s-sb)/wf)**2;if(v>melhor){melhor=v;t=i}}return t}
async function prepararImagem(f,modo){modo=modo||'cinza';
  // devolve uma ou mais fatias (prints muito altos, como rolagens do Splitwise, são lidos em partes com sobreposição)
  const bmp=await createImageBitmap(f);const esc2=bmp.width<1200?Math.min(3,1200/bmp.width):bmp.width>2600?2600/bmp.width:1;
  const w=Math.round(bmp.width*esc2),H=Math.round(bmp.height*esc2),FATIA=3200,SOBRA=320,out=[];
  for(let y0=0;y0<H;y0+=FATIA-SOBRA){const h=Math.min(FATIA,H-y0);
    const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.drawImage(bmp,0,y0/esc2,bmp.width,h/esc2,0,0,w,h);
    if(modo!=='cor'){const im=x.getImageData(0,0,w,h),d=im.data;let soma=0;for(let i=0;i<d.length;i+=4){const g=.299*d[i]+.587*d[i+1]+.114*d[i+2];d[i]=d[i+1]=d[i+2]=g;soma+=g}
      if(soma/(d.length/4)<110)for(let i=0;i<d.length;i+=4){d[i]=d[i+1]=d[i+2]=255-d[i]}
      if(modo==='bin'){const t=limiarOtsu(d);for(let i=0;i<d.length;i+=4){d[i]=d[i+1]=d[i+2]=d[i]>t?255:0}}
      x.putImageData(im,0,0)}
    out.push(c);if(y0+h>=H)break}
  return out}
let _wk=null;
async function ocr(f,modo){if(window.__OCR_TESTE)return window.__OCR_TESTE(f,modo);const T=await carregarTesseract();const partes=await prepararImagem(f,modo);
  _wk=_wk||T.createWorker('por+eng');const w=await _wk;let txt='';for(const c of partes){const r=await w.recognize(c);txt+=r.data.text+'\n'}return txt}
const CAMBIO_URL='https://kovags.com/api/cambio/wise.php';
// tarifas e impostos do Wise na compra com Pix, tirados dos prints de 29/11/2026 (R$ 500,00 em cada moeda); editáveis no relatório
const TARIFAS_PADRAO={USD:4.004,EUR:3.974,HUF:4.162,GEL:4.934};
function tarifasAtuais(){const t=Object.assign({},TARIFAS_PADRAO,(D.cfg&&D.cfg.tarifas)||{});const vs=Object.entries(t).filter(([k])=>k!=='*').map(([,v])=>v);
  if(t['*']==null)t['*']=+(vs.reduce((a,b)=>a+b,0)/(vs.length||1)).toFixed(3);return t}
function tarifaPct(m){if(m==='BRL')return 0;const t=tarifasAtuais();return((m in t)?t[m]:t['*'])/100}
const fmtPct=v=>(v*100).toLocaleString('pt-BR',{maximumFractionDigits:2})+'%';
// cotações do Wise pelo kovags.com (o Wise não aceita chamadas diretas do navegador); até 40 por chamada
async function wiseCotar(pedidos){if(window.__WISE_TESTE)return window.__WISE_TESTE(pedidos);const out=[];
  for(let i=0;i<pedidos.length;i+=40){const r=await fetch(CAMBIO_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pedidos:pedidos.slice(i,i+40)})});
    const j=await r.json().catch(()=>null);if(!j||!j.ok)throw new Error(j&&j.mensagem||'o serviço de cotação não respondeu');out.push(...j.cotacoes)}
  return out}
// imagens: comprimidas em JPEG (até 1080 px de largura) e guardadas no banco, fora do registro principal
async function comprimir(f){const bmp=await createImageBitmap(f);const e=Math.min(1,1080/bmp.width);const w=Math.round(bmp.width*e),h=Math.round(bmp.height*e);
  const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(bmp,0,0,w,h);
  let q=.8,d=c.toDataURL('image/jpeg',q);while(d.length>1500000&&q>.4){q-=.15;d=c.toDataURL('image/jpeg',q)}return{dados:d,largura:w,altura:h}}
async function guardarImagem(f,tipo,grupo){const im=await comprimir(f);return REM.salvarImagem({tipo,grupo:grupo||null,nome:(f.name||'print').slice(0,120),mime:'image/jpeg',...im})}
const _imgs={};async function lerImagem(id){return _imgs[id]=_imgs[id]||REM.lerImagem(id)}
function verImagem(id,voltar){abrir('Print','<p class="small mute" id="imgSt">Carregando…</p><div id="imgBox"></div>',(voltar?'<button class="btn alt" id="imgVolta">Voltar</button>':'')+'<button class="btn" data-a="fechar">Fechar</button>');
  if(voltar)$('#imgVolta').onclick=voltar;
  lerImagem(id).then(d=>{$('#imgSt').remove();$('#imgBox').innerHTML='<img alt="Print guardado" src="'+d+'" style="width:100%;border-radius:8px;border:1px solid var(--line)">'}).catch(()=>{$('#imgSt').textContent='Não consegui carregar o print.'})}
// texto do comprovante: foto pelo OCR; PDF pelo texto do próprio PDF (escaneado: OCR das páginas)
let _pdfjs=null;
async function pdfjs(){if(!_pdfjs){_pdfjs=import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs').then(m=>{m.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';return m})}return _pdfjs}
async function paginasPdf(fl,max){const pj=await pdfjs();return pj.getDocument({data:await fl.arrayBuffer()}).promise.then(doc=>({doc,n:Math.min(doc.numPages,max)}))}
async function textoComprovante(fl){
  if(fl.type==='application/pdf'||/\.pdf$/i.test(fl.name)){
    if(window.__PDF_TESTE)return window.__PDF_TESTE(fl);
    const{doc,n}=await paginasPdf(fl,3);let txt='';
    for(let i=1;i<=n;i++){const pg=await doc.getPage(i),tc=await pg.getTextContent();let y=null;
      for(const it of tc.items){const yy=Math.round(it.transform[5]);if(y!==null&&Math.abs(yy-y)>3)txt+='\n';else if(y!==null)txt+=' ';txt+=it.str;y=yy}txt+='\n'}
    if(txt.replace(/\s/g,'').length>=40)return txt;
    // PDF escaneado: desenha as páginas e passa pelo OCR
    const T=await carregarTesseract();_wk=_wk||T.createWorker('por+eng');const w=await _wk;let o='';
    for(let i=1;i<=Math.min(n,2);i++){const pg=await doc.getPage(i),vp=pg.getViewport({scale:3});const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;
      await pg.render({canvas:c,canvasContext:c.getContext('2d'),viewport:vp}).promise;o+=(await w.recognize(c)).data.text+'\n'}
    return o}
  // foto de comprovante: duas leituras (binarizada e original); a análise junta as duas
  const a=await ocr(fl,'bin'),b=await ocr(fl,'cor');return[a,b]}
// guarda o comprovante: foto comprimida; PDF como PDF (se muito grande, a 1ª página como imagem)
async function guardarArquivo(fl,grupo){
  const pdf=fl.type==='application/pdf'||/\.pdf$/i.test(fl.name);
  if(!pdf){const id=await guardarImagem(fl,'comprovante',grupo);return{id,nome:fl.name,mime:'image/jpeg'}}
  const dados=await new Promise((ok,er)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=er;r.readAsDataURL(fl)});
  if(dados.length<=1500000){const id=await REM.salvarImagem({tipo:'comprovante',grupo:grupo||null,nome:fl.name.slice(0,120),mime:'application/pdf',largura:null,altura:null,dados});return{id,nome:fl.name,mime:'application/pdf'}}
  const{doc}=await paginasPdf(fl,1);const pg=await doc.getPage(1),vp=pg.getViewport({scale:1.6});const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;
  await pg.render({canvas:c,canvasContext:c.getContext('2d'),viewport:vp}).promise;
  const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.82));const id=await guardarImagem(new File([blob],fl.name+'.jpg',{type:'image/jpeg'}),'comprovante',grupo);
  return{id,nome:fl.name+' (1ª página)',mime:'image/jpeg'}}
function verAnexo(a,voltar){if(!a)return;
  if(a.mime!=='application/pdf')return verImagem(a.id,voltar);
  abrir('Comprovante','<p class="small mute" id="pdfSt">Carregando '+esc(a.nome||'PDF')+'…</p>',(voltar?'<button class="btn alt" id="pdfVolta">Voltar</button>':'')+'<button class="btn" data-a="fechar">Fechar</button>');
  if(voltar)$('#pdfVolta').onclick=voltar;
  lerImagem(a.id).then(d=>{const bin=atob(d.split(',')[1]),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
    const url=URL.createObjectURL(new Blob([u],{type:'application/pdf'}));
    $('#pdfSt').outerHTML='<p><a class="btn" href="'+url+'" target="_blank" rel="noopener" download="'+esc(a.nome||'comprovante.pdf')+'">Abrir o PDF</a></p><iframe title="Comprovante" src="'+url+'" style="width:100%;height:60vh;border:1px solid var(--linha);border-radius:10px"></iframe>'})
    .catch(()=>{$('#pdfSt').textContent='Não consegui carregar o comprovante.'})}
async function cotacao(de,para){
  try{const r=await fetch('https://api.frankfurter.dev/v1/latest?base='+de+'&symbols='+para);const j=await r.json();if(j.rates&&j.rates[para])return{taxa:j.rates[para],fonte:'BCE, '+dataBR(j.date)}}catch(e){}
  const r=await fetch('https://open.er-api.com/v6/latest/'+de);const j=await r.json();if(j.rates&&j.rates[para])return{taxa:j.rates[para],fonte:'ExchangeRate-API'};throw new Error('sem cotação')}

/* ------------------------------ despesa ------------------------------ */
// cotação do momento para converter uma despesa: Wise (câmbio comercial em tempo real) + tarifa e impostos dos prints do Wise;
// se o Wise não responder, ExchangeRate-API + a mesma tarifa
async function cotacaoLancamento(de,para,valor){const pc=tarifaPct(de);
  try{const[q]=await wiseCotar([{de:para,para:de,valor:Math.max(valor,100)/100,lado:'destino'}]);
    if(q&&q.ok&&q.taxa){const com=1/q.taxa;return{com,pc,taxa:com/(1-pc),fonte:'Wise',hora:q.criado||new Date().toISOString()}}}catch(e){}
  const q=await cotacaoER(de,para);return{com:q.taxa,pc,taxa:q.taxa/(1-pc),fonte:'ExchangeRate-API',hora:new Date().toISOString()}}
function conversorDespesa(o){
  const box=$('#cvBox'),on=$('#cvOn'),st=$('#cvSt'),tit=$('#cvTit');
  let cot=null,chave='',pedido=0;            // cotação atual e para qual par ela vale
  const guardada=o.ed&&o.r.conv?o.r.conv:null;
  const alvo=()=>{const g=o.grupo()&&grupo(o.grupo());return g?g.moeda:null};
  const hora=h=>new Date(h).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'});
  const texto=(de,para,c,v)=>'1 '+de+' = '+fmtTaxa(+c.taxa.toFixed(6))+' '+para+' ('+c.fonte+' '+fmtTaxa(+c.com.toFixed(6))+' + '+fmtPct(c.pc)+' de tarifas e impostos), '+hora(c.hora)+(v>0?' · total '+fmt(Math.round(v*c.taxa),para):'');
  async function cotar(){const de=o.moeda(),para=alvo(),v=o.valor();const k=de+'>'+para;if(cot&&chave===k)return mostrar();
    const n=++pedido;st.textContent='Consultando o Wise…';
    try{const c=await cotacaoLancamento(de,para,isFinite(v)&&v>0?v:10000);if(n!==pedido)return;cot=c;chave=k;mostrar()}
    catch(e){if(n!==pedido)return;cot=null;chave='';st.innerHTML='<span class="neg">Não consegui a cotação agora. Tente de novo ou desmarque para lançar em '+esc(de)+'.</span>'}}
  function mostrar(){const de=o.moeda(),para=alvo(),v=o.valor();if(!cot)return;
    st.textContent=texto(de,para,cot,isFinite(v)?v:0)+(cot.guardada?' (cotação do lançamento)':'')}
  function atual(){const de=o.moeda(),para=alvo();box.hidden=!para||de===para;if(box.hidden)return;
    tit.textContent='Converter para '+para+' (moeda do grupo)';
    if(!on.checked){st.textContent='Câmbio do Wise de agora, já com tarifas e impostos. A despesa passa a contar em '+para+' e o valor em '+de+' fica registrado.';return}
    cotar()}
  if(guardada){on.checked=true;cot={com:guardada.com||guardada.taxa,pc:guardada.pct!=null?guardada.pct:0,taxa:guardada.taxa,fonte:guardada.origem||'manual',hora:guardada.em||o.r.alterado||agoraMs(),guardada:true};chave=o.r.moeda+'>'+guardada.para}
  on.onchange=atual;
  return{atual,arquivo:null,origem:'',
    async ler(){const de=o.moeda(),para=alvo(),v=o.valor();if(box.hidden||!on.checked||!para||de===para)return{conv:null};
      if(!cot||chave!==de+'>'+para){await cotar();if(!cot||chave!==de+'>'+para)return{erro:'Não consegui a cotação do Wise para converter. Tente de novo ou desmarque a conversão.'}}
      return{conv:{para,taxa:+cot.taxa.toFixed(8),total:Math.round(v*cot.taxa),com:+cot.com.toFixed(8),pct:cot.pc,origem:cot.fonte,em:cot.hora,
        detalhe:'Câmbio '+cot.fonte+' 1 '+de+' = '+fmtTaxa(+cot.com.toFixed(6))+' '+para+' + '+fmtPct(cot.pc)+' de tarifas e impostos (Wise), cotado em '+hora(cot.hora)}}}}}
function formDespesa(r,gidIni,pidIni){
  const ed=!!r;
  if(travado(ed?r.grupo:gidIni))return avisoFechado(ed?r.grupo:gidIni);
  const f={grupo:ed?r.grupo:(gidIni||null),
    part:ed?[...new Set([...Object.keys(r.pag),...Object.keys(r.part),...((r.div&&r.div.e&&r.div.e.ids)||[])])]:null,
    pagModo:ed&&Object.keys(r.pag).length>1?'varios':'um',pagUm:ed?Object.keys(r.pag)[0]:EU,pagVals:ed?{...r.pag}:{},
    modo:ed&&r.div?r.div.modo:'igual',e:ed&&r.div?JSON.parse(JSON.stringify(r.div.e)):{}};
  if(!f.part)f.part=f.grupo?membros(f.grupo).filter(ativo):(pidIni?[EU,pidIni]:[EU]);
  // num grupo, todos os membros vêm marcados (na edição também); a divisão guardada continua a mesma
  if(f.grupo&&membros(f.grupo))f.part=[...new Set([...membros(f.grupo).filter(ativo),...f.part])];
  const gsel=D.grupos.filter(g=>(!g.arquivado||g.id===f.grupo)&&!travado(g.id));
  abrir(ed?'Editar despesa':'Nova despesa',
   '<div class="conv" id="compBox" style="margin-top:10px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><span style="flex:1;min-width:180px"><b>Comprovante</b><br><span class="small mute" id="compSt">'+(ed&&r.anexo?'Anexado: '+esc(r.anexo.nome||'comprovante'):'Envie a foto ou o PDF (ou cole a imagem com Ctrl+V) e os dados são preenchidos.')+'</span></span>'+
   (ed&&r.anexo?'<button type="button" class="btn sm alt" id="compVer">Ver</button>':'')+'<label class="btn sm" for="compArq" style="margin:0">'+(ed&&r.anexo?'Trocar':'Foto ou PDF')+'</label><input type="file" id="compArq" accept="image/*,application/pdf" hidden></div><div id="compRes"></div></div>'+
   '<label for="dGrupo">Grupo</label><select id="dGrupo"><option value="">Sem grupo</option>'+gsel.map(g=>'<option value="'+g.id+'"'+(g.id===f.grupo?' selected':'')+'>'+esc(g.nome)+'</option>').join('')+'</select>'+
   '<div id="dPartWrap"><label>Com quem</label><div class="chips" id="dPart"></div><div class="l3" style="margin-top:8px"><input id="dNova" placeholder="Pessoa nova" autocomplete="off"><button class="btn alt" type="button" id="dAdd">Adicionar</button></div></div>'+
   '<label for="dDesc">Descrição</label><input id="dDesc" autocomplete="off" value="'+esc(ed?r.desc:'')+'" placeholder="Ex.: Jantar">'+
   '<div class="l3"><div><label for="dValor">Valor</label><input id="dValor" class="valor" inputmode="decimal" autocomplete="off" value="'+(ed?paraCampo(r.valor):'')+'" placeholder="0,00"></div><div><label for="dMoeda">Moeda</label><select id="dMoeda">'+opcoesMoeda(null,moedasUsadas())+'</select></div></div>'+
   '<label class="opc conv" id="cvBox" hidden style="margin-top:10px"><input type="checkbox" id="cvOn"> <span><b id="cvTit">Converter para a moeda do grupo</b><br><span class="mute small" id="cvSt">Câmbio do Wise de agora, já com tarifas e impostos.</span></span></label>'+
   '<div class="l2"><div><label for="dData">Data</label><input type="date" id="dData" value="'+(ed?r.data:hoje())+'"></div><div><label for="dCat">Categoria</label><select id="dCat">'+CATS.map(c=>'<option value="'+c[0]+'"'+(ed&&r.cat===c[0]?' selected':'')+'>'+c[1]+'</option>').join('')+'</select></div></div>'+
   '<h3>Quem pagou</h3><div class="seg" id="dPagModo"><button type="button" data-m="um">Uma pessoa</button><button type="button" data-m="varios">Várias pessoas</button></div><div id="dPag"></div>'+
   '<h3>Como dividir</h3><div class="seg" id="dModo">'+[['igual','Igualmente'],['exato','Valores'],['pct','Percentual'],['cotas','Cotas'],['ajuste','Com ajuste']].map(([k,t])=>'<button type="button" data-m="'+k+'">'+t+'</button>').join('')+'</div><div id="dDiv"></div><p class="small" id="dResumo"></p>'+
   '<div class="l2"><div><label for="dRep">Repetir</label><select id="dRep"><option value="">Não repete</option><option value="semanal">Toda semana</option><option value="mensal">Todo mês</option><option value="anual">Todo ano</option></select></div><div></div></div>'+
   '<label for="dNota">Observação</label><textarea id="dNota">'+esc(ed?r.nota||'':'')+'</textarea><div id="dDup" class="aviso dup" hidden role="alert"></div><p class="erro" id="dErro" role="alert"></p>',
   '<button class="btn alt" data-a="fechar">Cancelar</button><button class="btn" id="dOk">'+(ed?'Salvar':'Adicionar')+'</button>');
  const moeda=$('#dMoeda');moeda.value=ed?r.moeda:moedaPadrao(f.grupo);
  if(ed&&r.rep)$('#dRep').value=r.rep;
  const valor=()=>lerCentavos($('#dValor').value);
  // conversão opcional na hora do lançamento: câmbio do Wise de agora + tarifas e impostos, para a moeda do grupo.
  // A despesa guarda o valor original e a conversão congelada (taxa, total, origem e hora); sem a caixa marcada, fica na moeda em que foi paga.
  const W=conversorDespesa({ed,r,valor,moeda:()=>moeda.value,grupo:()=>f.grupo});
  W.atual();
  function chips(){const todos=(f.grupo?membros(f.grupo):[EU,...D.pessoas.map(p=>p.id)]).filter(id=>ativo(id)||f.part.includes(id));
    $('#dPart').innerHTML=todos.map(id=>'<button type="button" class="chip" data-id="'+id+'" aria-pressed="'+f.part.includes(id)+'">'+esc(nome(id))+'</button>').join('');
    $('#dNova').parentElement.hidden=!!f.grupo}
  function linhas(ids,campo,ph,dec){return ids.map(id=>'<div class="linha">'+avatar(id)+'<span class="nm">'+esc(nome(id))+'</span><input data-id="'+id+'" data-c="'+campo+'" inputmode="decimal" autocomplete="off" placeholder="'+ph+'" value="'+esc(valCampo(campo,id,dec))+'" aria-label="'+esc(nome(id))+'"></div>').join('')}
  function valCampo(c,id,dec){const e=f.e;if(c==='pag')return f.pagVals[id]!=null?paraCampo(f.pagVals[id]):'';if(c==='vals')return e.vals&&e.vals[id]!=null?paraCampo(e.vals[id]):'';if(c==='aj')return e.aj&&e.aj[id]?paraCampo(e.aj[id]):'';
    const v=e[c]&&e[c][id];return v!=null?String(v).replace('.',','):''}
  function desenhar(){
    const ids=f.part;
    document.querySelectorAll('#dPagModo button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.m===f.pagModo));
    document.querySelectorAll('#dModo button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.m===f.modo));
    if(!ids.includes(f.pagUm))f.pagUm=ids.includes(EU)?EU:ids[0];
    $('#dPag').innerHTML=f.pagModo==='um'?'<select id="dPagUm" aria-label="Quem pagou">'+ids.map(id=>'<option value="'+id+'"'+(id===f.pagUm?' selected':'')+'>'+esc(nome(id))+'</option>').join('')+'</select>':linhas(ids,'pag','0,00');
    if(f.modo==='igual'||f.modo==='ajuste'){f.e.ids=(f.e.ids||ids).filter(i=>ids.includes(i));if(!f.e._ini){f.e._ini=1;if(!ed||!(r.div&&r.div.e.ids))f.e.ids=ids.slice()}}
    let h='';
    if(f.modo==='igual')h=ids.map(id=>'<label class="linha" style="margin:0;font-weight:400">'+avatar(id)+'<span class="nm">'+esc(nome(id))+'</span><span class="n mute small" data-por="'+id+'"></span><input type="checkbox" data-id="'+id+'" data-c="ids"'+(f.e.ids.includes(id)?' checked':'')+'></label>').join('');
    else if(f.modo==='exato')h=linhas(ids,'vals','0,00');
    else if(f.modo==='pct')h=linhas(ids,'pct','%');
    else if(f.modo==='cotas')h=linhas(ids,'cotas','cotas');
    else h=ids.map(id=>'<div class="linha">'+avatar(id)+'<span class="nm">'+esc(nome(id))+'<br><span class="n mute small" data-por="'+id+'"></span></span><input type="checkbox" data-id="'+id+'" data-c="ids"'+(f.e.ids.includes(id)?' checked':'')+' aria-label="'+esc(nome(id))+' participa"><input data-id="'+id+'" data-c="aj" inputmode="decimal" placeholder="+0,00" value="'+esc(valCampo('aj',id))+'" aria-label="Ajuste de '+esc(nome(id))+'"></div>').join('')+'<p class="small mute">O ajuste é somado à parte da pessoa; o restante é dividido igualmente.</p>';
    $('#dDiv').innerHTML=h;resumo();W.atual()}
  function lerEntradas(){
    if(f.pagModo==='um'&&$('#dPagUm'))f.pagUm=$('#dPagUm').value;
    document.querySelectorAll('#dPag input[data-c=pag]').forEach(i=>{const v=lerCentavos(i.value);if(isFinite(v))f.pagVals[i.dataset.id]=v;else delete f.pagVals[i.dataset.id]});
    const e=f.e;
    if(f.modo==='igual'||f.modo==='ajuste')e.ids=[...document.querySelectorAll('#dDiv input[data-c=ids]')].filter(i=>i.checked).map(i=>i.dataset.id);
    for(const c of['vals','pct','cotas','aj']){const ins=document.querySelectorAll('#dDiv input[data-c='+c+']');if(!ins.length)continue;e[c]={};
      ins.forEach(i=>{const v=c==='vals'||c==='aj'?lerCentavos(i.value):lerNumero(i.value,true);if(isFinite(v)&&v)e[c][i.dataset.id]=v})}}
  function resumo(){lerEntradas();const t=valor();const out=$('#dResumo');if(!isFinite(t)||t<=0){out.textContent='';return}
    const p=calcularPartes(t,{modo:f.modo,e:f.e,moeda:moeda.value});
    document.querySelectorAll('[data-por]').forEach(s=>{s.textContent=p.partes&&p.partes[s.dataset.por]?fmt(p.partes[s.dataset.por],moeda.value):''});
    let pg='';if(f.pagModo==='varios'){const s=Object.values(f.pagVals).reduce((a,b)=>a+b,0);if(s!==t)pg=' Pagamentos: '+(s<t?'faltam ':'sobram ')+fmt(Math.abs(t-s),moeda.value)+'.'}
    out.innerHTML=p.erro?'<span class="neg">'+esc(p.erro)+'</span>'+esc(pg):'<span class="mute">'+Object.entries(p.partes).map(([k,v])=>esc(nome(k))+' '+fmt(v,moeda.value)).join(' · ')+'</span>'+(pg?'<span class="neg">'+esc(pg)+'</span>':'')}
  chips();desenhar();if(!ed)$('#dDesc').focus();
  // comprovante: lê, preenche e guarda junto com a despesa
  let anexoNovo=null;
  if($('#compVer'))$('#compVer').onclick=()=>verAnexo(r.anexo);
  // colar (Ctrl+V / Cmd+V, ou "Colar" no celular): uma imagem ou PDF na área de transferência vira o comprovante;
  // texto colado num campo segue normal
  dlg.onpaste=e=>{const it=[...((e.clipboardData&&e.clipboardData.items)||[])].find(i=>i.kind==='file'&&/^image\/|^application\/pdf$/.test(i.type));
    const fl=it&&it.getAsFile();if(!fl)return;e.preventDefault();
    const ext=fl.type==='application/pdf'?'pdf':(fl.type.split('/')[1]||'png').replace('jpeg','jpg');
    usarComprovante(fl.name&&fl.name!=='image.png'?fl:new File([fl],'comprovante-colado-'+hoje()+'.'+ext,{type:fl.type}))};
  $('#compArq').onchange=e=>{const fl=e.target.files[0];e.target.value='';if(fl)usarComprovante(fl)};
  async function usarComprovante(fl){
    const st=$('#compSt'),res=$('#compRes');anexoNovo=fl;anexoSalvo=null;st.textContent='Lendo '+fl.name+'… (a primeira leitura demora alguns segundos)';res.innerHTML='';
    try{const textos=[].concat(await textoComprovante(fl)),texto=textos[0];const a=juntarAnalises(textos.map(analisarComprovante));const feito=[],faltou=[];
      const marca=id=>{const el=$(id);el.style.outline='2px solid var(--latao)';setTimeout(()=>el.style.outline='',2500)};
      if(a.desc&&!$('#dDesc').value.trim()){$('#dDesc').value=a.desc;marca('#dDesc');feito.push('descrição')}else if(!a.desc)faltou.push('descrição');
      if(a.moeda&&eMoeda(a.moeda)){moeda.value=a.moeda;marca('#dMoeda');feito.push('moeda '+a.moeda)}else faltou.push('moeda');
      if(a.valor){$('#dValor').value=paraCampo(a.valor);marca('#dValor');feito.push('valor')}else faltou.push('valor');
      if(a.data){$('#dData').value=a.data;marca('#dData');feito.push('data '+a.data.split('-').reverse().join('/'))}else faltou.push('data');
      if(a.cat){$('#dCat').value=a.cat;marca('#dCat');feito.push('categoria')}
      resumo();
      st.textContent=fl.name+(fl.type==='application/pdf'?' (PDF)':'')+' · será guardado com a despesa';
      res.innerHTML='<p class="small" style="margin:8px 0 0">'+(feito.length?'Preenchido: '+feito.join(', ')+'. ':'')+(faltou.length?'<span class="neg">Não encontrei: '+faltou.join(', ')+'.</span> ':'')+'Confira antes de salvar.</p>'+
        '<details><summary>Texto lido</summary><pre class="ocr">'+esc(texto.slice(0,4000))+'</pre></details>'}
    catch(err){st.textContent=fl.name+' · será guardado com a despesa';res.innerHTML='<p class="aviso">Não consegui ler o comprovante ('+esc(err.message||'erro')+'). Preencha os campos; o arquivo fica guardado mesmo assim.</p>'}};
  $('#dGrupo').onchange=e=>{f.grupo=e.target.value||null;f.part=f.grupo?membros(f.grupo).filter(ativo):[EU];f.e={};moeda.value=moedaPadrao(f.grupo);chips();desenhar();W.atual()};
  $('#dPart').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;const id=b.dataset.id;
    if(f.part.includes(id)){if(f.part.length<=1)return;f.part=f.part.filter(x=>x!==id)}else{f.part.push(id);if(f.e.ids&&!f.e.ids.includes(id))f.e.ids.push(id)}chips();desenhar()};
  const addP=()=>{const n=$('#dNova').value.trim();if(!n)return;let p=D.pessoas.find(x=>x.nome.toLowerCase()===n.toLowerCase());if(!p){p={id:uid(),nome:n,criadoPor:REM.uid};D.pessoas.push(p);log('Pessoa adicionada: '+n)}if(!f.part.includes(p.id))f.part.push(p.id);if(f.e.ids&&!f.e.ids.includes(p.id))f.e.ids.push(p.id);$('#dNova').value='';chips();desenhar()};
  $('#dAdd').onclick=addP;$('#dNova').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();addP()}};
  $('#dPagModo').onclick=e=>{const b=e.target.closest('button');if(!b)return;lerEntradas();f.pagModo=b.dataset.m;desenhar()};
  $('#dModo').onclick=e=>{const b=e.target.closest('button');if(!b)return;lerEntradas();f.modo=b.dataset.m;desenhar()};
  $('#dPag').oninput=resumo;$('#dPag').onchange=resumo;$('#dDiv').oninput=resumo;$('#dDiv').onchange=resumo;
  $('#dValor').oninput=()=>{resumo();W.atual()};moeda.onchange=()=>{resumo();W.atual()};
  let anexoSalvo=null;
  const dupZera=()=>{if(!f.dupVisto)return;f.dupVisto=null;$('#dDup').hidden=true;$('#dOk').textContent='Adicionar'};
  ['#dDesc','#dValor','#dData'].forEach(q=>$(q).addEventListener('input',dupZera));
  [moeda,$('#dGrupo'),$('#dPag'),$('#dDiv')].forEach(el=>el.addEventListener('change',dupZera));$('#dPart').addEventListener('click',dupZera);
  $('#dOk').onclick=async()=>{
    lerEntradas();const err=$('#dErro');err.textContent='';
    const t=valor(),desc=$('#dDesc').value.trim();
    if(!desc){err.textContent='Informe a descrição.';return}if(!isFinite(t)||t<=0){err.textContent='Informe o valor.';return}
    const div={modo:f.modo,e:JSON.parse(JSON.stringify(f.e)),moeda:moeda.value};delete div.e._ini;
    const p=calcularPartes(t,div);if(p.erro){err.textContent=p.erro;return}
    let pag;if(f.pagModo==='um')pag={[f.pagUm]:t};else{pag=limpa(f.pagVals);const s=Object.values(pag).reduce((a,b)=>a+b,0);if(s!==t){err.textContent='A soma de quem pagou ('+fmt(s,moeda.value)+') não bate com o total.';return}}
    const cv=await W.ler();if(cv.erro){err.textContent=cv.erro;return}
    const rep=$('#dRep').value,data=$('#dData').value||hoje();
    // inclusão nova: avisa se parece com um lançamento que já existe; o segundo toque grava mesmo assim
    if(!ed&&!f.dupVisto){const novo={tipo:'desp',grupo:f.grupo,desc,valor:t,moeda:moeda.value,data,pag,part:p.partes};
      const sus=await filtrarOutraMoeda(suspeitasDuplicidade(novo,D.regs),novo);
      if(sus.length){f.dupVisto=sus;mostrarDuplicidade('#dDup','#dOk',sus,'Adicionar mesmo assim');return}}
    // o comprovante é gravado no banco antes de fechar; se falhar, a despesa não some e dá para tentar de novo
    if(anexoNovo&&!anexoSalvo){const bt=$('#dOk');bt.disabled=true;bt.textContent='Guardando o comprovante…';
      try{anexoSalvo=await guardarArquivo(anexoNovo,f.grupo)}
      catch(e){bt.disabled=false;bt.textContent=ed?'Salvar':'Adicionar';err.textContent='Não consegui guardar o comprovante ('+(e&&e.message||'erro de rede')+'). Toque em Salvar para tentar de novo.';return}
      bt.disabled=false;bt.textContent=ed?'Salvar':'Adicionar'}
    const reg=ed?r:{id:uid(),tipo:'desp',criado:agoraMs(),coments:[]};
    Object.assign(reg,{grupo:f.grupo,desc,valor:t,moeda:moeda.value,data,cat:$('#dCat').value,pag,part:p.partes,div:{modo:f.modo,e:div.e},nota:$('#dNota').value.trim(),alterado:agoraMs()});
    if(cv.conv){const img=reg.conv&&reg.conv.img;reg.conv=cv.conv;if(img&&!W.arquivo)reg.conv.img=img}else delete reg.conv;
    if(reg.conv&&W.arquivo&&W.origem==='print')guardarImagem(W.arquivo,'conversao',reg.grupo).then(id=>{reg.conv.img=id;salvar()}).catch(()=>{});
    if(rep){if(reg.rep!==rep||!reg.repProx)reg.repProx=proxData(data,rep);reg.rep=rep}else{delete reg.rep;delete reg.repProx}
    if(!ed)D.regs.push(reg);
    if(anexoSalvo)reg.anexo=anexoSalvo;
    log((ed?'Despesa editada: ':'Despesa adicionada: ')+desc+' ('+fmt(t,reg.moeda)+(reg.conv?' → '+fmt(reg.conv.total,reg.conv.para):'')+')'+(f.grupo?' em '+grupo(f.grupo).nome:'')+(!ed&&f.dupVisto?avisoIgnorado(f.dupVisto):''),reg.id);
    gerarRecorrentes();salvar();fechar();render()}}

/* ------------------------------ aviso de possível duplicidade ------------------------------ */
// mostra, no próprio formulário, o(s) lançamento(s) anterior(es) parecido(s); o botão passa a "... mesmo assim"
function quandoLancado(ms){const d=new Date(ms);return d.toLocaleDateString('pt-BR',{timeZone:FUSO})+' às '+d.toLocaleTimeString('pt-BR',{timeZone:FUSO,hour:'2-digit',minute:'2-digit'})}
function mostrarDuplicidade(caixa,botao,sus,rotulo){
  const nomes=o=>Object.keys(o||{}).map(nome).join(', ');
  const item=s=>{const r=s.r;
    const quem=r.tipo==='pag'?esc(nome(r.de))+' pagou a '+esc(nomeObj(r.para)):'Pago por '+esc(nomes(r.pag))+' · dividido entre '+esc(nomes(r.part));
    const origem=(r.origem==='Splitwise'?'Importado do Splitwise':'Lançado')+(r.criado?' em '+quandoLancado(r.criado):'');
    return'<li><b>'+esc(r.tipo==='pag'?'Pagamento':r.desc)+'</b> · '+fmt(r.valor,r.moeda)+' · '+dataBR(r.data)+'<br><span class="small">'+quem+'</span><br><span class="small mute">'+esc(origem)+'</span><br><span class="small">'+esc(s.motivo)+'</span></li>'};
  const forte=sus.some(s=>s.nivel==='forte');
  const el=$(caixa);el.innerHTML='<b>'+(forte?'Indício de duplicidade.':'Possível duplicidade.')+'</b> '+(sus.length>1?'Já existem lançamentos parecidos':'Já existe um lançamento parecido')+':<ul class="dupLista">'+sus.map(item).join('')+'</ul><span class="small">Se não for o mesmo, toque em <b>'+esc(rotulo)+'</b>. Se for, cancele.</span>';
  el.hidden=false;$(botao).textContent=rotulo;el.scrollIntoView({block:'nearest',behavior:'smooth'})}
const avisoIgnorado=sus=>' · gravado apesar do aviso de possível duplicidade com "'+(sus[0].r.tipo==='pag'?'pagamento de '+fmt(sus[0].r.valor,sus[0].r.moeda):sus[0].r.desc)+'" ('+dataBR(sus[0].r.data)+')';
// suspeita em outra moeda: confere pela cotação do dia (até 2,5 s); sem cotação, mantém o aviso
async function filtrarOutraMoeda(sus,novo){const out=[];
  for(const s of sus){let tx=null;
    if(s.outraMoeda)try{tx=(await Promise.race([cotacao(novo.moeda,s.r.moeda),new Promise((_,n)=>setTimeout(n,2500))])).taxa}catch(e){}
    if(confereOutraMoeda(s,novo,tx))out.push(s)}
  return out}

/* ------------------------------ acerto (pagamento) ------------------------------ */
function formAcerto(opt){
  opt=opt||{};const C=calc();
  let gid=opt.g||null;
  const pessoasCtx=()=>(gid?membros(gid):[EU,...D.pessoas.map(p=>p.id)]).filter(ativo);
  // sugestão: maior dívida envolvendo você no contexto
  let de=opt.de,para=opt.para,v=opt.v,m=opt.m;
  if(!de){const rel=(gid?C.ctx[gid].rel:Object.values(C.ctx).flatMap(s=>s.rel)).filter(x=>(x.de===EU||x.para===EU)&&(!opt.p||x.de===opt.p||x.para===opt.p)).sort((a,b)=>b.valor-a.valor)[0];
    if(rel){de=rel.de;para=rel.para;v=rel.valor;m=rel.moeda}else{de=EU;para=opt.p||pessoasCtx().find(x=>x!==EU);m=moedaPadrao(gid)}}
  if(!gid&&opt.p){const cands=Object.entries(C.ctx).filter(([cid,s])=>s.rel.some(x=>(x.de===de&&x.para===para)));if(cands.length&&cands[0][0]!=='_')gid=cands[0][0]}
  const ops=ids=>ids.map(id=>'<option value="'+id+'">'+esc(nome(id))+'</option>').join('');
  abrir('Registrar acerto','<label for="aGrupo">Grupo</label><select id="aGrupo"><option value="">Sem grupo</option>'+D.grupos.filter(g=>!g.arquivado||g.id===gid).map(g=>'<option value="'+g.id+'"'+(g.id===gid?' selected':'')+'>'+esc(g.nome)+'</option>').join('')+'</select>'+
    '<div class="l2"><div><label for="aDe">Quem pagou</label><select id="aDe"></select></div><div><label for="aPara">Para quem</label><select id="aPara"></select></div></div>'+
    '<div class="l3"><div><label for="aValor">Valor</label><input id="aValor" class="valor" inputmode="decimal" autocomplete="off" value="'+(v?paraCampo(v):'')+'"></div><div><label for="aMoeda">Moeda</label><select id="aMoeda">'+opcoesMoeda(null,moedasUsadas())+'</select></div></div>'+
    '<div id="aPix"></div>'+'<label for="aData">Data</label><input type="date" id="aData" value="'+hoje()+'"><label for="aNota">Observação</label><input id="aNota" placeholder="Ex.: Pix"><div id="aDup" class="aviso dup" hidden role="alert"></div><p class="erro" id="aErro" role="alert"></p>',
    '<button class="btn alt" data-a="fechar">Cancelar</button><button class="btn" id="aOk">Registrar acerto</button>');
  const sDe=$('#aDe'),sPara=$('#aPara'),moeda=$('#aMoeda');
  const enche=()=>{const ids=pessoasCtx();sDe.innerHTML=ops(ids);sPara.innerHTML=ops(ids);if(ids.includes(de))sDe.value=de;if(ids.includes(para))sPara.value=para;else sPara.value=ids.find(x=>x!==sDe.value)||ids[0]};
  const pixPara=()=>{$('#aPix').innerHTML=pixHTML(pessoa(sPara.value))};
  enche();pixPara();sPara.addEventListener('change',pixPara);moeda.value=m||moedaPadrao(gid);
  // grupo fechado: o acerto sai na moeda do fechamento
  const moedaFechada=()=>{const g=gid&&grupo(gid),T=travado(gid)&&g.consolidacao.moeda;if(T){moeda.value=T;moeda.disabled=true}else moeda.disabled=false};moedaFechada();
  const W={atual(){},ler:()=>({conv:null}),carregar(){},arquivo:null,origem:''};
  W.preencher=c=>{$('#aValor').value=paraCampo(c)};
  W.atual();
  $('#aGrupo').onchange=e=>{gid=e.target.value||null;de=sDe.value;para=sPara.value;enche();pixPara();moedaFechada();W.atual()};
  moeda.onchange=W.atual;$('#aValor').oninput=W.atual;
  let dupVisto=null;
  const dupZera=()=>{if(!dupVisto)return;dupVisto=null;$('#aDup').hidden=true;$('#aOk').textContent='Registrar acerto'};
  ['#aValor','#aData','#aNota'].forEach(q=>$(q).addEventListener('input',dupZera));[sDe,sPara,moeda,$('#aGrupo')].forEach(el=>el.addEventListener('change',dupZera));
  $('#aOk').onclick=()=>{const err=$('#aErro');const val=lerCentavos($('#aValor').value);
    if(sDe.value===sPara.value){err.textContent='Escolha duas pessoas diferentes.';return}if(!isFinite(val)||val<=0){err.textContent='Informe o valor.';return}
    const cv=W.ler();if(cv.erro){err.textContent=cv.erro;return}
    if(travado(gid)&&moeda.value!==grupo(gid).consolidacao.moeda){err.textContent='O grupo está fechado em '+grupo(gid).consolidacao.moeda+'.';return}
    const reg={id:uid(),tipo:'pag',grupo:gid,de:sDe.value,para:sPara.value,valor:val,moeda:moeda.value,data:$('#aData').value||hoje(),nota:$('#aNota').value.trim(),criado:agoraMs(),coments:[]};
    if(!dupVisto){const sus=suspeitasDuplicidade(reg,D.regs);if(sus.length){dupVisto=sus;mostrarDuplicidade('#aDup','#aOk',sus,'Registrar mesmo assim');return}}
    if(cv.conv)reg.conv=cv.conv;D.regs.push(reg);
    if(reg.conv&&W.arquivo&&W.origem==='print')guardarImagem(W.arquivo,'conversao',reg.grupo).then(id=>{reg.conv.img=id;salvar()}).catch(()=>{});
    log(nome(reg.de)+' pagou '+fmt(val,reg.moeda)+' a '+nomeObj(reg.para)+(gid?' em '+grupo(gid).nome:'')+(dupVisto?avisoIgnorado(dupVisto):''),reg.id);salvar();fechar();render()}}

/* ------------------------------ converter saldos do grupo ------------------------------ */
function formConverterGrupo(gid){
  if(travado(gid))return avisoFechado(gid);
  const g=grupo(gid),st=calc().ctx[gid];const ms=new Set();for(const p in st.liq)for(const x in st.liq[p])if(st.liq[p][x])ms.add(x);
  const outras=[...ms].filter(x=>x!==g.moeda);
  abrir('Converter saldos','<p>Converte todas as dívidas do grupo em uma moeda para outra, usando a taxa do print. O saldo de cada pessoa é mantido, só muda a moeda.</p>'+
    '<div class="l2"><div><label for="kDe">De</label><select id="kDe">'+[...ms].map(x=>'<option'+(x===outras[0]?' selected':'')+'>'+x+'</option>').join('')+'</select></div><div><label for="kPara">Para</label><select id="kPara">'+opcoesMoeda(g.moeda,moedasUsadas())+'</select></div></div>'+
    '<p class="small mute" id="kTot"></p>'+convHTML('ck')+'<p class="erro" id="kErro"></p>',
    '<button class="btn alt" data-a="fechar">Cancelar</button><button class="btn" id="kOk">Converter</button>');
  const tot=()=>{const m=$('#kDe').value;let s=0;for(const p in st.liq){const v=st.liq[p][m]||0;if(v>0)s+=v}return s};
  const W=convWidget('ck',()=>({de:$('#kDe').value,para:$('#kPara').value,valor:tot()}));
  W.preencher=()=>{};
  const upd=()=>{$('#kTot').textContent='Total em aberto em '+$('#kDe').value+': '+fmt(tot(),$('#kDe').value);$('#ckOn').closest('label').hidden=true;W.atual()};
  $('#kDe').onchange=upd;$('#kPara').onchange=upd;upd();
  $('#kOk').onclick=()=>{const de=$('#kDe').value,para=$('#kPara').value;if(de===para){$('#kErro').textContent='Escolha moedas diferentes.';return}
    const cv=W.ler();if(cv.erro||!cv.conv){$('#kErro').textContent=cv.erro||'Informe a taxa.';return}
    const reg={id:uid(),tipo:'conv',grupo:gid,de,para,taxa:cv.conv.total&&tot()?cv.conv.total/tot():cv.conv.taxa,origem:cv.conv.origem,detalhe:cv.conv.detalhe,data:hoje(),criado:agoraMs(),coments:[]};
    D.regs.push(reg);log('Saldos de '+g.nome+' convertidos de '+de+' para '+para+' (1 '+de+' = '+fmtTaxa(reg.taxa)+' '+para+')',reg.id);salvar();fechar();render()}}

/* ------------------------------ importar prints do Splitwise ------------------------------ */
function formImportarSw(gidIni){
  const S={listas:[],arqs:0,files:[]};
  const gs=D.grupos.filter(g=>!g.arquivado&&!travado(g.id));
  abrir('Importar do Splitwise',
    '<p>Envie os prints da tela <b>Saldos</b> do grupo no Splitwise (no app: grupo › Saldos). Pode ser print com rolagem. Para pegar todas as dívidas entre as pessoas, envie a tela de cada participante; as dívidas repetidas entre os prints são juntadas.</p>'+
    '<label for="iGrupo">Importar para</label><select id="iGrupo"><option value="">Novo grupo</option>'+gs.map(g=>'<option value="'+g.id+'"'+(g.id===gidIni?' selected':'')+'>'+esc(g.nome)+'</option>').join('')+'</select>'+
    '<div id="iNovo"><div class="l2"><div><label for="iNome">Nome do novo grupo</label><input id="iNome" autocomplete="off" placeholder="Ex.: Eurasia"></div><div><label for="iMoeda">Moeda do grupo</label><select id="iMoeda">'+opcoesMoeda(D.cfg.moeda||'BRL',moedasUsadas())+'</select></div></div></div>'+
    '<div class="acoes"><label class="btn" for="iArq" style="margin:0">Escolher prints</label><input type="file" id="iArq" accept="image/*" multiple hidden></div>'+
    '<p class="small" id="iStatus" role="status"></p><div id="iRev"></div><p class="erro" id="iErro" role="alert"></p>',
    '<button class="btn alt" data-a="fechar">Cancelar</button><button class="btn" id="iOk" disabled>Importar</button>');
  const selG=$('#iGrupo');const novo=()=>{$('#iNovo').hidden=!!selG.value};selG.onchange=()=>{novo();revisar()};novo();
  $('#iArq').onchange=async e=>{const fs=[...e.target.files];e.target.value='';if(!fs.length)return;
    for(let i=0;i<fs.length;i++){$('#iStatus').textContent='Lendo print '+(i+1)+' de '+fs.length+'… (o primeiro demora um pouco mais)';
      try{const t=await ocr(fs[i]);const l=lerSplitwise(t);S.listas.push(l);S.files.push(fs[i]);S.arqs++;if(!l.length)$('#iErro').textContent='Não achei dívidas em um dos prints. Confira se é a tela Saldos.'}
      catch(err){$('#iErro').textContent='Não consegui ler um dos prints.'}}
    $('#iStatus').textContent=S.arqs+' print'+(S.arqs>1?'s':'')+' lido'+(S.arqs>1?'s':'')+'. Pode adicionar mais.';revisar()};
  function revisar(){
    const J=juntarSplitwise(S.listas);S.J=J;const nomes=[...new Set(J.itens.flatMap(x=>[x.de,x.para]))];S.nomes=nomes;
    if(!J.itens.length){$('#iRev').innerHTML='';$('#iOk').disabled=true;return}
    const g=selG.value?grupo(selG.value):null;
    const cand=[EU,...ativos().map(p=>p.id)];
    const sugere=n=>{const k=normNome(n);if(D.cfg.meuNome&&normNome(D.cfg.meuNome)===k)return EU;
      const pool=(g?g.membros:[]).concat(cand.filter(x=>!g||!g.membros.includes(x)));
      let m=pool.find(id=>id!==EU&&normNome(nome(id))===k);if(m)return m;
      const pri=k.split(' ')[0];m=pool.find(id=>id!==EU&&normNome(nome(id)).split(' ')[0]===pri);return m||'+'};
    S.map=S.map||{};
    if(!S.eu){S.eu=nomes.find(n=>D.cfg.meuNome&&normNome(n)===normNome(D.cfg.meuNome))||''}
    let h='<h3>Quem é você nesta lista?</h3><select id="iEu"><option value="">Escolha…</option>'+nomes.map(n=>'<option'+(n===S.eu?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select>';
    h+='<h3>Pessoas</h3>'+nomes.filter(n=>n!==S.eu).map(n=>{const v=S.map[n]||sugere(n);S.map[n]=v;
      return'<div class="linha"><span class="nm">'+esc(n)+'</span><select data-nome="'+esc(n)+'" style="width:auto;max-width:55%">'+'<option value="+"'+(v==='+'?' selected':'')+'>Nova pessoa</option>'+D.pessoas.map(p=>'<option value="'+p.id+'"'+(p.id===v?' selected':'')+'>'+esc(p.nome)+'</option>').join('')+'</select></div>'}).join('');
    const ms=[...new Set(J.itens.map(x=>x.moeda))];
    h+='<h3>'+J.itens.length+' saldos encontrados</h3><p class="small mute">Moedas: '+ms.join(', ')+'. Desmarque o que não quiser importar.</p>';
    if(J.conflitos.length)h+='<p class="aviso">Alguns valores diferem entre os prints; confira os marcados.</p>';
    h+='<div class="lista">'+J.itens.map((x,i)=>'<label class="item" style="cursor:pointer"><input type="checkbox" data-i="'+i+'" checked style="width:20px;height:20px"><span class="t"><b style="font-weight:500">'+esc(x.de)+' deve a '+esc(x.para)+'</b><small>'+(x.vezes>1?'confirmado em '+x.vezes+' leituras':'visto em 1 print')+(x.alt?' · <span class="neg">outros valores lidos: '+x.alt.map(v=>fmt(v,x.moeda)).join(', ')+'</span>':'')+'</small></span><span class="v"><b class="n">'+fmt(x.valor,x.moeda)+'</b></span></label>').join('')+'</div>';
    const ant=g&&D.regs.some(r=>r.grupo===g.id&&r.tipo==='saldo'&&!r.excluido);
    if(ant)h+='<label class="opc"><input type="checkbox" id="iSubst" checked> <span>Excluir os saldos importados antes neste grupo (eles podem ser restaurados)</span></label>';
    h+='<p class="small mute">Os saldos entram como dívidas entre as pessoas, sem despesas. Depois é só lançar as novas despesas normalmente.</p>';
    $('#iRev').innerHTML=h;$('#iOk').disabled=false;
    $('#iEu').onchange=e=>{S.eu=e.target.value;revisar()};
    $('#iRev').querySelectorAll('select[data-nome]').forEach(sl=>sl.onchange=()=>{S.map[sl.dataset.nome]=sl.value})}
  $('#iOk').onclick=()=>{const err=$('#iErro');err.textContent='';const J=S.J;if(!J||!J.itens.length)return;
    if(!S.eu){err.textContent='Diga quem é você na lista.';$('#iEu').focus();return}
    let gid=selG.value||null;
    if(!gid&&!$('#iNome').value.trim()){err.textContent='Dê um nome ao novo grupo.';$('#iNome').focus();return}
    const marc=new Set([...$('#iRev').querySelectorAll('input[data-i]')].filter(c=>c.checked).map(c=>+c.dataset.i));
    if(!marc.size){err.textContent='Nenhum saldo marcado.';return}
    D.cfg.meuNome=S.eu;
    const ids={[S.eu]:EU};
    for(const n of S.nomes){if(n===S.eu)continue;let v=S.map[n];
      if(!v||v==='+'){const ex=D.pessoas.find(p=>normNome(p.nome)===normNome(n));if(ex)v=ex.id;else{v=uid();D.pessoas.push({id:v,nome:n,criadoPor:REM.uid});log('Pessoa adicionada: '+n)}}ids[n]=v}
    if(!gid){const g={id:uid(),nome:$('#iNome').value.trim(),tipo:'Viagem',moeda:$('#iMoeda').value,membros:[...new Set(Object.values(ids))],simplificar:false,criado:agoraMs(),criadoPor:REM.uid};
      if(!g.membros.includes(EU))g.membros.unshift(EU);D.grupos.push(g);gid=g.id;log('Grupo criado na importação: '+g.nome,null,g.id)}
    else{const g=grupo(gid);for(const id of Object.values(ids))if(!g.membros.includes(id))g.membros.push(id);
      if($('#iSubst')&&$('#iSubst').checked)D.regs.forEach(r=>{if(r.grupo===gid&&r.tipo==='saldo'&&!r.excluido)r.excluido=true})}
    const lote=uid(),agora=agoraMs(),data=hoje();let n=0;
    J.itens.forEach((x,i)=>{if(!marc.has(i))return;const de=ids[x.de],para=ids[x.para];if(!de||!para||de===para)return;
      D.regs.push({id:uid(),tipo:'saldo',grupo:gid,de,para,valor:x.valor,moeda:x.moeda,data,origem:'Splitwise',lote,criado:agora+n,coments:[]});n++});
    D.lotes=D.lotes||{};D.lotes[lote]={origem:'Splitwise',grupo:gid,criado:agora,imgs:[]};
    log(n+' saldos importados do Splitwise em '+grupo(gid).nome,null,gid);salvar();
    (async()=>{const st=$('#salvo');for(const f of S.files){try{st.textContent='guardando prints…';D.lotes[lote].imgs.push(await guardarImagem(f,'splitwise',gid))}catch(e){}}salvar()})();fechar();irPara('#/g/'+gid+'/saldos');render()};
}
function verLote(lote){
  const rs=D.regs.filter(r=>r.lote===lote);if(!rs.length)return;const g=rs[0].grupo?grupo(rs[0].grupo):null,exc=rs.every(r=>r.excluido);
  abrir('Saldos importados',(exc?'<p class="aviso">Esta importação foi excluída e não conta nos saldos.</p>':'')+'<p class="small mute">'+rs.length+' saldos importados'+(rs[0].origem?' do '+esc(rs[0].origem):'')+' em '+dataBR(rs[0].data)+(g?' · '+esc(g.nome):'')+'</p><div class="lista">'+
    rs.map(r=>'<div class="item"><span class="t"><b style="font-weight:500">'+esc(nome(r.de))+' devia a '+esc(nomeObj(r.para))+'</b></span><span class="v"><b class="n">'+fmt(r.valor,r.moeda)+'</b></span></div>').join('')+'</div>',
    exc?'<button class="btn" id="lRest">Restaurar</button>':'<button class="btn del" id="lDel">Excluir importação</button><span class="sp"></span><button class="btn alt" data-a="fechar">Fechar</button>');
  const L=D.lotes&&D.lotes[lote],imgs=(L&&L.imgs)||[];
  { const box=document.createElement('div');
    box.innerHTML='<h3>Prints usados'+(imgs.length?' ('+imgs.length+')':'')+'</h3>'+(imgs.length?'<div class="chips" id="lImgs">'+imgs.map((id,i)=>'<button class="chip" data-img="'+id+'">Print '+(i+1)+'</button>').join('')+'</div>':'<p class="small mute">Nenhum print guardado nesta importação.</p>')+
      '<div class="acoes"><label class="btn sm alt" for="lArq" style="margin:0">Anexar prints</label><input type="file" id="lArq" accept="image/*" multiple hidden></div><p class="small" id="lSt" role="status"></p>';
    $('.db').prepend(box);box.querySelectorAll('[data-img]').forEach(b=>b.onclick=()=>verImagem(b.dataset.img,()=>verLote(lote)));
    $('#lArq').onchange=async e=>{const fs=[...e.target.files];e.target.value='';if(!fs.length)return;
      D.lotes=D.lotes||{};const Lx=D.lotes[lote]=D.lotes[lote]||{origem:rs[0].origem||'Splitwise',grupo:rs[0].grupo||null,criado:rs[0].criado||agoraMs(),imgs:[]};Lx.imgs=Lx.imgs||[];let ok=0;
      for(let i=0;i<fs.length;i++){$('#lSt').textContent='Guardando print '+(i+1)+' de '+fs.length+'…';try{Lx.imgs.push(await guardarImagem(fs[i],'splitwise',Lx.grupo));ok++}catch(err){}}
      if(ok){log(ok+' print'+(ok>1?'s':'')+' anexado'+(ok>1?'s':'')+' à importação do Splitwise',null,Lx.grupo);salvar()}
      if(ok<fs.length)$('#lSt').textContent='Não consegui guardar '+(fs.length-ok)+' print(s).';else verLote(lote)} }
  if($('#lDel'))$('#lDel').onclick=()=>{if(!confirm('Excluir os '+rs.length+' saldos desta importação? Dá para restaurar depois.'))return;rs.forEach(r=>r.excluido=true);log('Importação do Splitwise excluída ('+rs.length+' saldos)',null,rs[0]&&rs[0].grupo);salvar();fechar();render()};
  if($('#lRest'))$('#lRest').onclick=()=>{rs.forEach(r=>delete r.excluido);log('Importação do Splitwise restaurada ('+rs.length+' saldos)',null,rs[0]&&rs[0].grupo);salvar();fechar();render()}}

/* ------------------------------ relatório consolidado ------------------------------ */
let REL={escopo:null,pessoa:'todos',moeda:null,proprias:[]};
function vRelatorio(gIni){
  // com um grupo só, ele vem pré-selecionado
  const ativos=D.grupos.filter(g=>!g.arquivado),unico=(ativos.length===1?ativos:D.grupos.length===1?D.grupos:[])[0];
  if(gIni&&grupo(gIni))REL.escopo=gIni;
  if(!REL.escopo||(REL.escopo!=='todos'&&!grupo(REL.escopo)))REL.escopo=unico?unico.id:'todos';if(!REL.moeda)REL.moeda=D.cfg.moeda||'BRL';
  const pessoasDo=e=>e==='todos'?[EU,...D.pessoas.map(p=>p.id)]:(grupo(e)?grupo(e).membros:[EU]);
  let h='<h1>Relatório</h1><p class="mute small">Câmbio de cada moeda pelo Wise (com tarifas e impostos), o que cada pessoa tem a receber e a pagar, e uma proposta de quem paga quem.</p>'+
    '<div class="card" id="relForm"><div class="l2"><div><label for="rEsc">Grupo</label><select id="rEsc"><option value="todos">Todos os grupos</option>'+D.grupos.map(g=>'<option value="'+g.id+'"'+(g.id===REL.escopo?' selected':'')+'>'+esc(g.nome)+'</option>').join('')+'</select></div>'+
    '<div><label for="rPes">Pessoa</label><select id="rPes"></select></div></div>'+
    '<label for="rMoe">Moeda do relatório</label><select id="rMoe">'+opcoesMoeda(REL.moeda,moedasUsadas())+'</select>'+
    '<div id="rPropBox"><label>Acertar na própria moeda</label><div class="chips" id="rProp"></div><p class="small mute" style="margin:4px 0 0">As moedas marcadas são acertadas entre quem deve e quem recebe nelas, sem conversão. As demais são convertidas e acertadas em uma moeda só, por Pix.</p></div>'+
    '<details id="rTarBox"><summary>Tarifas e impostos do Wise usados (dos seus prints)</summary><div id="rTar"></div></details>'+
    '<div class="acoes"><button class="btn" id="rGerar">Gerar relatório</button></div></div><div id="relRes" class="rel"></div>';
  // fechamentos ficam guardados sozinhos a cada consolidação (de todos os grupos); não há mais "guardar relatório"
  const fchs=D.grupos.flatMap(g=>fechamentosDo(g).map((c,i)=>({g,c,i}))).sort((a,b)=>b.c.em-a.c.em);
  if(fchs.length)h+='<div class="semimp"><h2>Fechamentos</h2><p class="small mute">Guardados automaticamente a cada consolidação.</p><div class="lista">'+fchs.map(({g,c,i})=>{const vig=c===g.consolidacao,ok=vig&&consolidacaoValida(g),d=dadosFechamento(g,c);
    return'<button class="item" data-fg="'+g.id+'" data-fi="'+i+'"'+(d?'':' disabled')+'><span class="t"><b>'+esc(g.nome)+' · '+new Date(c.em).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'})+'</b><small>em '+esc(c.moeda)+' · '+(ok?'vigente':vig?'desatualizado':'reaberto')+(d?'':' · sem registro detalhado')+'</small></span></button>'}).join('')+'</div></div>';
  main.innerHTML=h;
  const pes=()=>{const ids=pessoasDo($('#rEsc').value);if(REL.pessoa!=='todos'&&!ids.includes(REL.pessoa))REL.pessoa='todos';
    $('#rPes').innerHTML='<option value="todos">Todas</option>'+ids.map(id=>'<option value="'+id+'"'+(id===REL.pessoa?' selected':'')+'>'+esc(nome(id))+'</option>').join('')};
  const props=()=>{const C=calc(),e=$('#rEsc').value,ms=new Set();for(const[cid,st]of Object.entries(C.ctx)){if(e!=='todos'&&cid!==e)continue;for(const p in st.liq)for(const m in st.liq[p])if(st.liq[p][m])ms.add(m)}
    const lista=[...ms].filter(m=>m!==$('#rMoe').value).sort();REL.proprias=REL.proprias.filter(m=>lista.includes(m));
    $('#rProp').innerHTML=lista.length?lista.map(m=>'<button type="button" class="chip" data-m="'+m+'" aria-pressed="'+REL.proprias.includes(m)+'">'+m+'</button>').join(''):'';$('#rPropBox').hidden=!lista.length};
  $('#rProp').onclick=e=>{const c=e.target.closest('.chip');if(!c)return;const m=c.dataset.m;REL.proprias=REL.proprias.includes(m)?REL.proprias.filter(x=>x!==m):[...REL.proprias,m];c.setAttribute('aria-pressed',REL.proprias.includes(m))};
  const tars=()=>{const t=tarifasAtuais(),C=calc(),ms=new Set(Object.keys(t).filter(k=>k!=='*'));for(const st of Object.values(C.ctx))for(const p in st.liq)for(const m in st.liq[p])if(st.liq[p][m]&&m!=='BRL')ms.add(m);
    $('#rTar').innerHTML='<p class="small mute">Percentual sobre o valor pago em reais na compra com Pix (no print: tarifas e impostos ÷ valor enviado). Moedas em branco usam "Demais moedas".</p>'+
      [...ms].sort().map(m=>'<div class="linha"><span class="nm">'+m+' <span class="small mute">'+esc(nomeMoeda(m))+'</span></span><input data-tm="'+m+'" inputmode="decimal" placeholder="'+String(t['*']).replace('.',',')+'" value="'+(((D.cfg.tarifas||{})[m]??TARIFAS_PADRAO[m])!=null?String((D.cfg.tarifas||{})[m]??TARIFAS_PADRAO[m]).replace('.',','):'')+'" aria-label="Tarifa '+m+' em %"> %</div>').join('')+
      '<div class="linha"><span class="nm"><b>Demais moedas</b></span><input data-tm="*" inputmode="decimal" value="'+String(t['*']).replace('.',',')+'" aria-label="Tarifa das demais moedas em %"> %</div>'+
      '<div class="acoes"><button type="button" class="btn sm alt" id="rTarPad">Voltar aos valores dos prints</button></div>';
    $('#rTar').querySelectorAll('[data-tm]').forEach(i=>i.onchange=()=>{const v=lerNumero(i.value,true);D.cfg.tarifas=D.cfg.tarifas||{};
      if(isFinite(v)&&v>=0&&v<50)D.cfg.tarifas[i.dataset.tm]=+v.toFixed(3);else delete D.cfg.tarifas[i.dataset.tm];salvar();tars();$('#rTarBox').open=true});
    $('#rTarPad').onclick=()=>{delete D.cfg.tarifas;salvar();tars();$('#rTarBox').open=true}};
  // grupo consolidado: o relatório sai na moeda da consolidação (assim usa o câmbio congelado)
  const moedaDoGrupo=()=>{const g=grupo($('#rEsc').value);if(g&&g.consolidacao&&consolidacaoValida(g)){REL.moeda=g.consolidacao.moeda;$('#rMoe').value=REL.moeda}};
  moedaDoGrupo();pes();props();tars();$('#rEsc').onchange=()=>{REL.escopo=$('#rEsc').value;moedaDoGrupo();pes();props()};
  $('#rPes').onchange=()=>REL.pessoa=$('#rPes').value;$('#rMoe').onchange=()=>{REL.moeda=$('#rMoe').value;props()};
  $('#rGerar').onclick=()=>gerarRelatorio();
  main.querySelectorAll('[data-fg]').forEach(b=>b.onclick=()=>{const g=grupo(b.dataset.fg);if(g)verFechamento(g,fechamentosDo(g)[+b.dataset.fi])});
  main.querySelectorAll('[data-rel]').forEach(b=>b.onclick=async()=>{const i=+b.dataset.rel,x=(D.relatorios||[])[i];if(!x)return;
    if(x.v===4&&x.par&&!(x.status&&x.status.definitivo)){$('#relRes').scrollIntoView();const R=await gerarRelatorio({...x.par,recalculado:x.em});if(R){ligarRelatorio(R,null)}return}
    $('#relRes').innerHTML=htmlRelatorio(x,true);ligarRelatorio(x,i);$('#relRes').scrollIntoView()})}
// ExchangeRate-API (taxa de mercado, sem tarifa): usada quando o Wise não cota a moeda
async function cotacaoER(de,para){const r=await fetch('https://open.er-api.com/v6/latest/'+de);const j=await r.json();
  if(j&&j.rates&&j.rates[para])return{taxa:j.rates[para],hora:j.time_last_update_unix?new Date(j.time_last_update_unix*1000).toISOString():new Date().toISOString()};throw new Error('sem cotação')}
// quem paga quem: menor número de pagamentos, maior devedor com maior credor (valores já convertidos)
function planoPagamentos(liq){const dev=[],cre=[];for(const[p,v]of Object.entries(liq)){if(v<0)dev.push([p,-v]);else if(v>0)cre.push([p,v])}
  const out=[];while(dev.length&&cre.length){dev.sort((a,b)=>b[1]-a[1]);cre.sort((a,b)=>b[1]-a[1]);const d=dev[0],c=cre[0],v=Math.min(d[1],c[1]);
    if(v>0)out.push({de:d[0],para:c[0],valor:v});d[1]-=v;c[1]-=v;if(d[1]<=0)dev.shift();if(c[1]<=0)cre.shift()}
  return out}
// câmbio de cada moeda em T: comercial do Wise em tempo real (ou ExchangeRate-API) + tarifas e impostos dos prints do Wise
async function cotarCambio(moedas,T,volume){
  const cambio={},est=moedas.filter(m=>m!==T);if(moedas.includes(T))cambio[T]={vet:1,fonte:'mesma moeda'};
  let qs=[];if(est.length){try{qs=await wiseCotar(est.map(m=>({de:T,para:m,valor:Math.max(1,(volume[m]||100000)/100),lado:'destino'})))}catch(e){qs=[]}}
  for(const[k,m]of est.entries()){const q=qs[k],pc=tarifaPct(m);let com=null,fonte,hora;
    if(q&&q.ok&&q.taxa){com=1/q.taxa;fonte='Wise';hora=q.criado}
    else{try{const r=await cotacaoER(m,T);com=r.taxa;fonte='ExchangeRate-API';hora=r.hora}catch(e){}}
    if(com==null){cambio[m]={fonte:'sem cotação',vet:null,erroWise:q&&q.erro};continue}
    const vet=com/(1-pc),custo=Math.round((volume[m]||0)*vet);
    cambio[m]={fonte,comercial:com,tarifaPct:pc,vet,hora,base:volume[m]||0,custo,tarifa:Math.round(custo*pc),erroWise:fonte==='Wise'?null:(q&&q.erro)||'sem taxa no Wise'}}
  return cambio}
// assinatura dos lançamentos do grupo: se algo for lançado, alterado ou excluído depois da consolidação, ela muda
function assinaturaGrupo(gid){return assinaturaDe(D.regs.filter(r=>r.grupo===gid))}
const consolidacaoValida=g=>!!(g&&g.consolidacao&&g.consolidacao.assinatura===assinaturaDe(D.regs.filter(r=>r.grupo===g.id),g.consolidacao.em));
// grupo fechado: depois da consolidação só entram acertos (na moeda do fechamento) até o administrador reabrir
const travado=gid=>{const g=gid&&grupo(gid);return!!(g&&g.consolidacao)};
function avisoFechado(gid){const g=grupo(gid);alert('O grupo '+(g?g.nome:'')+' está fechado: só dá para registrar acertos. Para mudar lançamentos, o administrador reabre o grupo.')}
async function gerarRelatorio(par){
  par=par||{escopo:REL.escopo,pessoa:REL.pessoa,moeda:REL.moeda,proprias:REL.proprias.slice()};
  const b=$('#rGerar'),out=$('#relRes'),T=par.moeda,esc0=par.escopo,C=calc();
  if(esc0!=='todos'&&!grupo(esc0)){out.innerHTML='<p class="aviso">O grupo deste relatório não existe mais.</p>';return}
  b.disabled=true;b.textContent='Consultando o Wise…';out.innerHTML='';
  // no relatório, quem emite aparece pelo nome, não como "Você"
  const emissor=(D.meuPerfil&&D.meuPerfil.nome&&D.meuPerfil.nome!=='Você')?D.meuPerfil.nome:(REM.email||'Você');
  const nm=id=>id===EU?emissor:nome(id);
  try{
    const ctxs=(esc0==='todos'?Object.entries(C.ctx):[[esc0,C.ctx[esc0]]]).map(([cid,st])=>{const g=grupo(cid);   // grupo fechado na moeda do relatório: saldos do fechamento; os acertos posteriores vêm à parte
      return[cid,st.epoca&&g.consolidacao.moeda===T?st.epoca:st.bruto||st,st]}).filter(([,st])=>Object.values(st.liq).some(o=>moedasDe(o).length));
    const nomeCtx=cid=>cid==='_'?'Sem grupo':(grupo(cid)?grupo(cid).nome:'?');
    // grupos consolidados (na mesma moeda do relatório e sem lançamentos posteriores) usam o câmbio congelado
    const fixo={},desatual=[];
    for(const[cid]of ctxs){const g=grupo(cid);if(!g||!g.consolidacao)continue;
      if(!consolidacaoValida(g))desatual.push(g.nome);else if(g.consolidacao.moeda===T)fixo[cid]=g.consolidacao}
    // definitivo só se tudo estiver consolidado; se o relatório for provisório, tudo usa o câmbio corrente
    const definitivo=ctxs.length>0&&ctxs.every(([cid])=>fixo[cid]);
    const consolidadosIgnorados=definitivo?[]:Object.keys(fixo).map(cid=>nomeCtx(cid));
    if(!definitivo)for(const k of Object.keys(fixo))delete fixo[k];
    if(!definitivo)for(const e of ctxs)if(e[2].epoca)e[1]=e[2].bruto;   // provisório: tudo pelo câmbio corrente, acertos já dentro dos saldos
    const acertos=D.regs.filter(r=>fixo[r.grupo]&&!r.excluido&&acertoPosterior(r,fixo[r.grupo].em)&&r.moeda===T).sort((a,b)=>(a.data||'').localeCompare(b.data||'')||(a.criado||0)-(b.criado||0))
      .map(r=>({de:r.de,para:r.para,valor:r.valor,data:r.data,deNome:nm(r.de),paraNome:nm(r.para)}));
    const liq={};
    for(const[,st]of ctxs)for(const p in st.liq)for(const m in st.liq[p]){if(!st.liq[p][m])continue;liq[p]=liq[p]||{};liq[p][m]=(liq[p][m]||0)+st.liq[p][m]}
    const todos=Object.keys(liq).filter(p=>moedasDe(liq[p]).length);
    const moedas=[...new Set(todos.flatMap(p=>moedasDe(liq[p])))];
    // 1) câmbio do momento só para o que não está consolidado
    const volume={};for(const[cid,st]of ctxs){if(fixo[cid])continue;for(const p in st.liq)for(const m in st.liq[p]){const v=st.liq[p][m];if(m!==T&&v>0)volume[m]=(volume[m]||0)+v}}
    const momento=await cotarCambio(Object.keys(volume),T,volume);
    const pctMedia=tarifasAtuais()['*']/100;
    const bases=[];
    for(const[cid,st]of ctxs)if(fixo[cid]){const ms=new Set();for(const p in st.liq)for(const m in st.liq[p])if(st.liq[p][m]&&m!==T)ms.add(m);
      bases.push({tipo:'consolidado',titulo:'Câmbio consolidado: '+nomeCtx(cid),em:fixo[cid].em,por:fixo[cid].por,cambio:fixo[cid].cambio,moedas:[...ms].sort()})}
    if(Object.keys(volume).length)bases.push({tipo:'momento',titulo:'Câmbio corrente (provisório)',em:agoraMs(),cambio:momento,moedas:Object.keys(volume).sort()});
    // 2) saldos convertidos grupo a grupo, cada um pelo seu câmbio
    let pessoas=par.pessoa==='todos'?todos:[par.pessoa];
    const ordem=a=>a===EU?'':nm(a);pessoas.sort((a,b)=>ordem(a).localeCompare(ordem(b),'pt-BR'));
    const linhas=[];
    const exato={};
    for(const p of todos)for(const m of moedasDe(liq[p])){let conv=0,ex=0;
      for(const[cid,st]of ctxs){const v=(st.liq[p]||{})[m];if(!v)continue;const c=m===T?{vet:1}:(fixo[cid]?fixo[cid].cambio[m]:momento[m]);
        if(!c||!c.vet){conv=null;break}conv+=Math.round(v*c.vet);ex+=v*c.vet}
      if(conv!=null&&!(par.proprias||[]).includes(m))exato[p]=(exato[p]||0)+ex;
      linhas.push({p,nome:nm(p),moeda:m,saldo:liq[p][m],conv})}
    // 3) plano: as moedas marcadas se acertam nelas mesmas; as demais (e a moeda do relatório) são convertidas e acertadas juntas
    const proprias=(par.proprias||[]).filter(m=>m!==T&&moedas.includes(m));
    const infoP=id=>pessoa(id)||{};
    const planoMoeda=[];
    for(const m of proprias){const nets={};for(const p of todos)if(liq[p][m])nets[p]=liq[p][m];
      planoPagamentos(nets).forEach(x=>planoMoeda.push({...x,moeda:m,deNome:nm(x.de),paraNome:nm(x.para),email:infoP(x.para).email||'',pix:''}))}
    const liqT={};for(const l of linhas)if(l.conv!=null&&!proprias.includes(l.moeda))liqT[l.p]=(liqT[l.p]||0)+l.conv;
    const ajuste=fecharCentavos(liqT,exato);   // centavo do arredondamento, mostrado na linha de quem o recebeu
    const saldoFech={...liqT};   // saldo de cada um no fechamento; o plano usa o que falta depois dos acertos
    for(const a of acertos){liqT[a.de]=(liqT[a.de]||0)+a.valor;liqT[a.para]=(liqT[a.para]||0)-a.valor}
    let plano=[...planoMoeda,...planoPagamentos(liqT).map(x=>({...x,moeda:T,deNome:nm(x.de),paraNome:nm(x.para),pix:infoP(x.para).pix||'',email:infoP(x.para).email||''}))];
    if(par.pessoa!=='todos')plano=plano.filter(x=>x.de===par.pessoa||x.para===par.pessoa);
    const provis=ctxs.filter(([cid])=>!fixo[cid]&&!consolidadosIgnorados.includes(nomeCtx(cid))).map(([cid])=>nomeCtx(cid));
    const R={v:4,par,titulo:(par.pessoa==='todos'?'Todos':nm(par.pessoa))+' · '+(esc0==='todos'?'todos os grupos':grupo(esc0).nome)+' · em '+T,em:agoraMs(),
      escopo:esc0==='todos'?'Todos os grupos':grupo(esc0).nome,moeda:T,bases,pctMedia,moedas,proprias,
      status:{definitivo,provisorios:provis,desatualizados:desatual,consolidados:definitivo?ctxs.map(([cid])=>nomeCtx(cid)):[],ignorados:consolidadosIgnorados},
      emissor:{nome:emissor,email:REM.email||''},
      pessoas:pessoas.map(p=>({id:p,nome:nm(p)})),linhas:linhas.filter(l=>pessoas.includes(l.p)),ajuste,plano,acertos:par.pessoa==='todos'?acertos:acertos.filter(a=>a.de===par.pessoa||a.para===par.pessoa),saldoFech,restante:{...liqT},
      foraDoPlano:[...new Set(linhas.filter(l=>l.conv==null).map(l=>l.moeda))]};
    if(par.recalculado)R.recalculado=par.recalculado;
    out.innerHTML=htmlRelatorio(R,false);ligarRelatorio(R,null);return R;
  }catch(e){out.innerHTML='<p class="aviso">Não consegui gerar o relatório: '+esc(e.message||'erro')+'</p>'}
  finally{b.disabled=false;b.textContent='Gerar relatório'}}
function htmlRelatorio(R,guardado){
  if(R.v!==4)return'<p class="aviso">Relatório guardado num formato antigo. Gere de novo.</p>';
  const T=R.moeda,hora=t=>t?new Date(t).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'}):'';
  const cls=v=>v>0?'pos':v<0?'neg':'';
  const sinal=(v,m)=>v==null?'–':'<span class="'+cls(v)+'">'+(v<0?'−':'')+fmt(Math.abs(v),m)+'</span>';
  const tx=v=>v==null?'–':fmtTaxa(+v.toFixed(v<0.1?6:4));
  const pct=v=>v==null?'':(v*100).toLocaleString('pt-BR',{maximumFractionDigits:2})+'%';
  const met={PIX:'Pix',BALANCE:'saldo Wise',BANK_TRANSFER:'transferência',PISP:'Open Finance',DEBIT:'débito',CARD:'cartão'};
  let h='<div class="card"><b style="font-size:18px">'+(R.status&&R.status.definitivo?'':'<span class="neg">[PROVISÓRIO]</span> ')+esc(R.titulo)+'</b><br><span class="small">Emitido por <b>'+esc(R.emissor?R.emissor.nome:'')+'</b>'+(R.emissor&&R.emissor.email&&R.emissor.email!==R.emissor.nome?' ('+esc(R.emissor.email)+')':'')+'</span><br><span class="small mute">Gerado em '+hora(R.em)+(guardado?' (guardado)':'')+' · '+esc(R.escopo)+(R.proprias&&R.proprias.length?' · acertadas na própria moeda: '+R.proprias.join(', '):'')+'</span></div>';
  // situação do cálculo: definitivo só quando todos os grupos do recorte estão consolidados
  const S=R.status||{};
  h+=S.definitivo?'<div class="card" style="border:2px solid var(--pos);background:color-mix(in srgb,var(--pos) 10%,var(--card))"><b class="pos" style="font-size:17px">CÁLCULO DEFINITIVO</b><br><span class="small">Lançamentos consolidados: câmbio congelado na consolidação ('+esc(S.consolidados.join(', '))+').</span></div>'
    :'<div class="card" style="border:2px solid var(--neg);background:color-mix(in srgb,var(--neg) 10%,var(--card))"><b class="neg" style="font-size:17px">CÁLCULO PROVISÓRIO</b><br><span class="small">Os lançamentos'+(S.provisorios&&S.provisorios.length?' de '+esc(S.provisorios.join(', ')):'')+' ainda não foram consolidados: os valores usam o câmbio do momento e vão mudar até a consolidação.'+
      (S.desatualizados&&S.desatualizados.length?' A consolidação de '+esc(S.desatualizados.join(', '))+' ficou desatualizada porque houve lançamentos ou alterações depois dela.':'')+(S.ignorados&&S.ignorados.length?' '+esc(S.ignorados.join(', '))+(S.ignorados.length>1?' estão consolidados':' está consolidado')+', mas como o relatório inclui lançamentos não consolidados, todos os valores usam o câmbio corrente.':'')+'</span></div>';
  if(R.acertos&&R.acertos.length){const tot=R.acertos.reduce((a,x)=>a+x.valor,0);
    h+='<div class="card" style="border:2px solid var(--marca)"><b>'+(R.acertos.length===1?'1 pagamento feito':R.acertos.length+' pagamentos feitos')+' depois do fechamento</b>, somando '+fmt(tot,T)+': '+R.acertos.map(a=>esc(a.deNome)+' → '+esc(a.paraNome)+' '+fmt(a.valor,T)).join('; ')+'. Os saldos da seção 2 são os do fechamento; a seção 3 mostra o que ainda falta.</div>'}
  if(R.recalculado)h+='<p class="small mute">Relatório guardado em '+hora(R.recalculado)+' como provisório'+(S.definitivo?' e refeito agora com o câmbio congelado na consolidação.':' e recalculado agora com o câmbio corrente.')+'</p>';
  // 1. câmbio
  h+='<h2>1. Câmbio de conversão</h2><p class="small">Quanto custa, em '+T+', cada unidade da moeda comprada no Wise, já com as tarifas e os impostos (câmbio efetivo, como o VET do app do Wise). Câmbio efetivo = câmbio comercial do Wise (ou do ExchangeRate-API, se o Wise não tiver a moeda) acrescido das tarifas e impostos do Wise na compra com Pix, conforme os prints do app do Wise; moedas sem print usam a média ('+pct(R.pctMedia)+').</p>';
  const tabela=(cb,ms)=>'<div class="rolar"><table class="tab"><thead><tr><th>Moeda</th><th>Comercial</th><th>Tarifas e impostos</th><th>Câmbio efetivo</th></tr></thead><tbody>'+
    ms.map(m=>{const c=cb[m]||{};return'<tr><td><b>'+m+'</b><br><span class="small mute">'+esc(nomeMoeda(m))+'</span></td><td>'+tx(c.comercial)+'<br><span class="small mute">'+esc(c.fonte||'')+(c.hora?' · '+hora(c.hora):'')+'</span></td><td>'+
      (c.tarifaPct!=null?pct(c.tarifaPct)+(c.tarifa!=null&&c.custo?'<br><span class="small mute">'+fmt(c.tarifa,T)+' sobre '+fmt(c.custo,T)+'</span>':''):'–')+'</td><td><b>'+(c.vet?'1 '+m+' = '+tx(c.vet)+' '+T:'–')+'</b>'+(c.erroWise&&c.fonte!=='Wise'?'<br><span class="small neg">Wise: '+esc(c.erroWise)+'</span>':'')+'</td></tr>'}).join('')+'</tbody></table></div>';
  if(!R.bases.length)h+='<p class="small mute">Todos os saldos já estão em '+T+'.</p>';
  for(const bs of R.bases){if(!bs.moedas.length)continue;
    h+='<h3 style="font-size:16px;margin-top:14px">'+esc(bs.titulo)+'</h3><p class="small mute" style="margin:0 0 6px">'+(bs.tipo==='consolidado'?'Congelado em '+hora(bs.em)+(bs.por?' por '+esc(bs.por.nome||bs.por.email||''):'')+'.':'Cotado em '+hora(bs.em)+'; muda até a consolidação.')+'</p>'+tabela(bs.cambio,bs.moedas)}
  if(R.foraDoPlano.length)h+='<p class="aviso">Sem cotação para '+R.foraDoPlano.join(', ')+': esses saldos ficam fora dos totais e do plano de pagamento.</p>';
  if(!R.linhas.length)return h+'<div class="card mute">Ninguém tem saldo em aberto neste recorte.</div>'+botoesRel(guardado);
  // 2. a receber e a pagar
  h+='<h2>2. A receber e a pagar</h2><p class="small">Saldo de cada pessoa em cada moeda e o valor convertido em '+T+' pelo câmbio efetivo acima.</p>';
  const resumo=[];
  for(const p of R.pessoas){const ls=R.linhas.filter(l=>l.p===p.id);if(!ls.length)continue;
    const rec=ls.filter(l=>l.saldo>0),pag=ls.filter(l=>l.saldo<0);
    const aj=(R.ajuste||{})[p.id]||0,tr=rec.reduce((a,l)=>a+(l.conv||0),0),tp=pag.reduce((a,l)=>a+(l.conv||0),0);resumo.push({p,tr,tp,aj});
    const bloco=(tit,arr,tot)=>arr.length?'<tr><th colspan="3" style="text-align:left;padding-top:10px">'+tit+'</th></tr>'+arr.map(l=>'<tr><td>'+l.moeda+'</td><td>'+sinal(Math.abs(l.saldo)*(l.saldo<0?-1:1),l.moeda)+'</td><td>'+sinal(l.conv,T)+'</td></tr>').join('')+'<tr><td colspan="2"><b>Total '+tit.toLowerCase()+'</b></td><td><b>'+sinal(tot,T)+'</b></td></tr>':'';
    h+='<h3 style="font-size:17px;margin-top:18px">'+esc(p.nome)+'</h3><div class="rolar"><table class="tab"><thead><tr><th>Moeda</th><th>Na moeda</th><th>Em '+T+'</th></tr></thead><tbody>'+
      bloco('A receber',rec,tr)+bloco('A pagar',pag,tp)+(aj?'<tr><td colspan="2" class="small mute">Arredondamento (para os saldos de todos somarem zero)</td><td>'+sinal(aj,T)+'</td></tr>':'')+'</tbody><tfoot><tr><td colspan="2">Saldo final</td><td>'+sinal(tr+tp+aj,T)+'</td></tr></tfoot></table></div>'}
  if(resumo.length>1)h+='<h3 style="font-size:17px;margin-top:18px">Resumo</h3><div class="rolar"><table class="tab"><thead><tr><th>Pessoa</th><th>A receber</th><th>A pagar</th><th>Saldo</th></tr></thead><tbody>'+
    resumo.map(x=>'<tr><td>'+esc(x.p.nome)+'</td><td>'+sinal(x.tr,T)+'</td><td>'+sinal(x.tp,T)+'</td><td><b>'+sinal(x.tr+x.tp+x.aj,T)+'</b></td></tr>').join('')+'</tbody></table></div>';
  // 3. pagamentos registrados depois do fechamento (relatório definitivo)
  const temAc=!!(R.acertos&&R.acertos.length);
  if(temAc){const dt=d=>d?d.split('-').reverse().join('/'):'';
    h+='<div class="quebra" style="break-inside:avoid"><h2>3. Pagamentos feitos depois do fechamento</h2><p class="small">Acertos registrados depois da consolidação, na moeda dela. Eles não mudam o fechamento: só reduzem o que falta pagar.</p><div class="rolar"><table class="tab"><thead><tr><th>Data</th><th>Quem pagou</th><th>Para quem</th><th>Valor</th></tr></thead><tbody>'+
      R.acertos.map(a=>'<tr><td>'+dt(a.data)+'</td><td>'+esc(a.deNome)+'</td><td>'+esc(a.paraNome)+'</td><td>'+sinal(a.valor,T)+'</td></tr>').join('')+'</tbody></table></div>';
    const ids=R.pessoas.map(p=>p.id).filter(id=>(R.saldoFech||{})[id]!=null);
    if(ids.length)h+='<h3 style="font-size:17px;margin-top:14px">Saldo depois dos pagamentos</h3><div class="rolar"><table class="tab"><thead><tr><th>Pessoa</th><th>No fechamento</th><th>Pagamentos</th><th>Ainda falta</th></tr></thead><tbody>'+
      ids.map(id=>{const r=R.restante[id]||0,f=R.saldoFech[id]||0;return'<tr><td>'+esc(R.pessoas.find(p=>p.id===id).nome)+'</td><td>'+sinal(f,T)+'</td><td>'+(r-f?sinal(r-f,T):'–')+'</td><td><b>'+(r?sinal(r,T):'quite')+'</b></td></tr>'}).join('')+'</tbody></table></div>';
    h+='</div>'}
  // 3. plano de pagamento (última página na impressão)
  const pixDe=x=>'Pix de '+x.paraNome;
  h+='<div class="quebra"><h2>'+(temAc?'4':'3')+'. Proposta de pagamento</h2><p class="small">O menor número de pagamentos que zera as contas'+(R.pessoas.length===1?' (aqui, só os que envolvem '+esc(R.pessoas[0].nome)+')':'')+'. '+
    (R.proprias&&R.proprias.length?(R.proprias.length>1?'As moedas '+R.proprias.join(', ')+' são acertadas nelas mesmas':'A moeda '+R.proprias[0]+' é acertada nela mesma')+' (sem conversão); as demais, convertidas, são acertadas em '+T+'. ':'Todos os saldos, convertidos, são acertados em '+T+'. ')+(R.acertos&&R.acertos.length?'Já descontados os pagamentos feitos depois do fechamento. ':'')+(R.status&&R.status.definitivo?'Os valores convertidos usam o câmbio congelado na consolidação.':'Os valores convertidos dependem do câmbio do momento.')+'</p>';
  const grupos=[...new Set(R.plano.map(x=>x.moeda))].sort((a,b)=>a===T?1:b===T?-1:a.localeCompare(b));
  if(!R.plano.length)h+='<div class="card mute">Nada a pagar.</div>';
  // pagamentos já feitos depois do fechamento: aparecem aqui também, como pagos, antes do que ainda falta
  if(temAc){const dt=d=>d?d.split('-').reverse().join('/'):'';
    h+='<h3 style="font-size:16px;margin-top:16px">Já pago</h3>'+R.acertos.map(a=>'<div class="lista"><div class="item" style="background:color-mix(in srgb,var(--pos) 12%,var(--card))"><span class="t"><b>'+esc(a.deNome)+' pagou a '+esc(a.paraNome)+'</b><small>em '+dt(a.data)+' · depois do fechamento</small></span><span class="v"><b class="n pos">✓ '+fmt(a.valor,T)+'</b></span></div></div>').join('');
    if(R.plano.length)h+='<h3 style="font-size:16px;margin-top:16px">Ainda falta pagar</h3>'}
  for(const m of grupos){const ps=R.plano.filter(x=>x.moeda===m);
    h+='<h3 style="font-size:16px;margin-top:16px">'+(m===T?'Em '+T+(R.proprias&&R.proprias.length?' (moedas convertidas)':''):'Em '+m+' (sem conversão)')+'</h3>';
    // cada devedor aparece uma vez; abaixo, a quem paga
    const devs=[...new Set(ps.map(x=>x.de))];
    for(const d of devs){const dp=ps.filter(x=>x.de===d),tot=dp.reduce((a,x)=>a+x.valor,0);
      h+='<div class="lista"><div class="item" style="background:var(--brand2)"><span class="t"><b>'+esc(dp[0].deNome)+' paga</b></span>'+(dp.length>1?'<span class="v"><b class="n">'+fmt(tot,m)+'</b></span>':'')+'</div>'+
        dp.map(x=>'<div class="item" style="align-items:flex-start"><span class="t"><b style="font-weight:500">a '+esc(x.paraNome)+'</b>'+
          (m===T?(x.pix?'<small>'+esc(pixDe(x))+': <b class="n" style="color:var(--ink)">'+esc(x.pix)+'</b> <button class="btn sm alt semimp" style="min-height:30px;padding:2px 10px" data-a="copiarPix" data-pix="'+esc(x.pix)+'">Copiar</button></small>':'<small>'+esc(pixDe(x))+' não cadastrado</small>')
            :'<small>'+(x.email?'Pelo Wise, para '+esc(x.email):'Na própria moeda (Wise, conta ou espécie)')+'</small>')+
          '</span><span class="v"><b class="n">'+fmt(x.valor,m)+'</b></span></div>').join('')+'</div>'}}
  h+='</div>';
  return h+botoesRel(guardado)}
function botoesRel(guardado){return'<div class="acoes linha semimp"><button class="btn" data-ra="imprimir"><span class="lg">Imprimir ou salvar PDF</span><span class="ct">Salvar PDF</span></button><button class="btn alt" data-ra="csv"><span class="lg">Exportar CSV</span><span class="ct">Exportar CSV</span></button>'+(guardado?'<button class="btn del" data-ra="apagar">Apagar</button>':'')+'</div>'}
function ligarRelatorio(R,i){
  $('#relRes').querySelectorAll('[data-ra]').forEach(b=>b.onclick=()=>{const a=b.dataset.ra;
    if(a==='imprimir')window.print();
    else if(a==='csv'){const q=x=>'"'+String(x==null?'':x).replace(/"/g,'""')+'"',n=c=>c==null?'':(c/100).toFixed(2).replace('.',','),t=v=>v==null?'':String(+v.toFixed(8)).replace('.',',');
      const ls=[q(R.status&&R.status.definitivo?'CÁLCULO DEFINITIVO':'CÁLCULO PROVISÓRIO')+';'+q('Emitido por '+(R.emissor?R.emissor.nome:'')+' em '+new Date(R.em).toLocaleString('pt-BR',{timeZone:FUSO})),'',['Base','Moeda','Comercial ('+R.moeda+')','Tarifas e impostos (%)','Câmbio efetivo ('+R.moeda+')','Fonte','Data e hora'].map(q).join(';')];
      for(const bs of R.bases)for(const m of bs.moedas){const c=bs.cambio[m]||{};ls.push([bs.titulo,m,t(c.comercial),c.tarifaPct!=null?(c.tarifaPct*100).toFixed(3).replace('.',','):'',t(c.vet),c.fonte,new Date(bs.tipo==='consolidado'?bs.em:(c.hora||bs.em)).toLocaleString('pt-BR',{timeZone:FUSO})].map(q).join(';'))}
      ls.push('');ls.push(['Pessoa','Moeda','Saldo na moeda','Em '+R.moeda].map(q).join(';'));
      for(const l of R.linhas)ls.push([l.nome,l.moeda,n(l.saldo),n(l.conv)].map(q).join(';'));
      ls.push('');ls.push(['Paga','Recebe','Moeda','Valor','Pix de quem recebe'].map(q).join(';'));
      for(const x of R.plano)ls.push([x.deNome,x.paraNome,x.moeda||R.moeda,n(x.valor),x.pix].map(q).join(';'));
      const bl=new Blob(['﻿'+ls.join('\r\n')],{type:'text/csv;charset=utf-8'});const a2=document.createElement('a');a2.href=URL.createObjectURL(bl);a2.download='splitapp-relatorio.csv';document.body.append(a2);a2.click();a2.remove()}
    else if(a==='guardar'){D.relatorios=D.relatorios||[];D.relatorios.unshift(R);if(D.relatorios.length>30)D.relatorios.length=30;log('Relatório guardado: '+R.titulo);salvar();b.disabled=true;b.textContent='Guardado'}
    else if(a==='apagar'&&i!=null){if(!confirm('Apagar este relatório guardado?'))return;D.relatorios.splice(i,1);salvar();render()}})}

/* ------------------------------ fechamentos (guardados automaticamente na consolidação) ------------------------------ */
// cada consolidação grava no servidor o fechamento da época (nomes, Pix, saldos e plano); todos do grupo veem a lista
function fechamentosDo(g){return[...(g.consolidacao?[g.consolidacao]:[]),...(g.consolidacoesAnteriores||[])].sort((a,b)=>b.em-a.em)}
function dadosFechamento(g,c){
  if(c.fechamento)return c.fechamento;
  if(c!==g.consolidacao||!consolidacaoValida(g))return null;   // consolidação antiga sem registro: não dá para refazer
  const st=estadoContexto(D.regs.filter(r=>r.grupo===g.id&&!acertoPosterior(r,c.em)),g.simplificar!==false),T=c.moeda,vet=m=>m===T?1:+((c.cambio||{})[m]||{}).vet||0,final={},pessoas={},liq={};
  const exato={};
  for(const id of g.membros){const p=pessoa(id)||{};pessoas[id]={nome:nome(id),pix:p.pix||''};liq[id]=st.liq[id]||{};final[id]=0;exato[id]=0;
    for(const m in liq[id])if(liq[id][m]){final[id]+=Math.round(liq[id][m]*vet(m));exato[id]+=liq[id][m]*vet(m)}}
  fecharCentavos(final,exato);
  return{pessoas,liq,final,plano:planoPagamentos(final)}}
// saldo do grupo fechado: o fechamento (na moeda dele) menos os acertos registrados depois
function estadoFechado(g){const c=g.consolidacao,d=dadosFechamento(g,c);if(!d)return null;const T=c.moeda,final={...d.final};
  for(const r of D.regs)if(r.grupo===g.id&&!r.excluido&&acertoPosterior(r,c.em)&&r.moeda===T){final[r.de]=(final[r.de]||0)+r.valor;final[r.para]=(final[r.para]||0)-r.valor}
  const liq={};for(const p in final)if(final[p])liq[p]={[T]:final[p]};
  return{liq,rel:planoPagamentos(final).map(x=>({...x,moeda:T})),fechado:true}}
function listaFechamentos(g){const fs=fechamentosDo(g);if(!fs.length)return'';
  const hora=t=>new Date(t).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'});
  return'<h2>Fechamentos</h2><div class="lista">'+fs.map((c,i)=>{const vig=c===g.consolidacao,ok=vig&&consolidacaoValida(g),d=dadosFechamento(g,c);
    return'<button class="item" data-fech="'+i+'"'+(d?'':' disabled')+'><span class="t"><b>Fechamento de '+hora(c.em)+'</b><small>em '+esc(c.moeda)+(c.por&&(c.por.nome||c.por.email)?' · por '+esc(c.por.nome||c.por.email):'')+' · '+
      (ok?'vigente':vig?'desatualizado: houve mudanças depois':'reaberto'+(c.reaberta?' em '+hora(c.reaberta):''))+(d?'':' · sem registro detalhado')+'</small></span>'+
      (d&&d.final&&d.final[EU]?'<span class="v"><b class="n '+(d.final[EU]>0?'pos':'neg')+'">'+(d.final[EU]>0?'recebe ':'paga ')+fmt(Math.abs(d.final[EU]),c.moeda)+'</b></span>':'')+'</button>'}).join('')+'</div>'}
function ligarFechamentos(g){if(!g)return;main.querySelectorAll('[data-fech]').forEach(b=>b.onclick=()=>verFechamento(g,fechamentosDo(g)[+b.dataset.fech]))}
function verFechamento(g,c){const d=c&&dadosFechamento(g,c);if(!d)return;const T=c.moeda,nm=id=>(d.pessoas[id]&&d.pessoas[id].nome)||nome(id),pix=id=>(d.pessoas[id]&&d.pessoas[id].pix)||'';
  const meus=d.plano.filter(x=>x.de===EU),recebo=d.plano.filter(x=>x.para===EU),soma=l=>l.reduce((a,x)=>a+x.valor,0);
  const eu=d.pessoas[EU]?'<div class="card"><b>'+(meus.length?'Você paga '+fmt(soma(meus),T):recebo.length?'Você recebe '+fmt(soma(recebo),T):'Você está quite')+'</b>'+
    (meus.length?meus.map(x=>'<br>'+fmt(x.valor,T)+' a '+esc(nm(x.para))+(pix(x.para)?' <span class="small mute">(Pix: '+esc(pix(x.para))+')</span>':'')).join(''):recebo.map(x=>'<br>'+fmt(x.valor,T)+' de '+esc(nm(x.de))).join(''))+'</div>':'';
  const plano='<h3>Quem paga quem</h3>'+(d.plano.length?'<div class="lista">'+d.plano.map(x=>'<div class="item"><span class="t"><b>'+esc(nm(x.de))+' → '+esc(nm(x.para))+'</b>'+(pix(x.para)?'<small>Pix: '+esc(pix(x.para))+'</small>':'')+'</span><span class="v"><b class="n">'+fmt(x.valor,T)+'</b></span></div>').join('')+'</div>':'<div class="card mute">Ninguém deve nada.</div>');
  const saldos='<h3>Saldo de cada um</h3><div class="lista">'+Object.keys(d.pessoas).map(id=>{const f=d.final[id]||0,o=d.liq[id]||{},ms=Object.keys(o).filter(m=>o[m]);
    return'<div class="item"><span class="t"><b>'+esc(nm(id))+'</b>'+(ms.length?'<small>'+ms.map(m=>fmt(o[m],m)).join(' · ')+'</small>':'')+'</span><span class="v"><b class="n '+(f>0?'pos':f<0?'neg':'mute')+'">'+(f>0?'recebe ':f<0?'paga ':'quite ')+(f?fmt(Math.abs(f),T):'')+'</b></span></div>'}).join('')+'</div>';
  const ms=Object.keys(c.cambio||{}).filter(m=>m!==T&&c.cambio[m].vet).sort();
  const cambio=ms.length?'<h3>Câmbio congelado</h3><div class="rolar"><table class="tab"><thead><tr><th>Moeda</th><th>Comercial</th><th>Tarifas</th><th>Efetivo</th></tr></thead><tbody>'+ms.map(m=>{const x=c.cambio[m];return'<tr><td>'+m+'</td><td>'+(x.comercial?fmtTaxa(+(+x.comercial).toFixed(6)):'–')+'</td><td>'+(x.tarifaPct!=null?fmtPct(x.tarifaPct):'–')+'</td><td><b>'+fmtTaxa(+(+x.vet).toFixed(6))+'</b></td></tr>'}).join('')+'</tbody></table></div>':'';
  abrir('Fechamento de '+new Date(c.em).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'}),
    '<p class="small mute">'+esc(g.nome)+' · em '+esc(T)+(c.lancamentos?' · '+c.lancamentos+' lançamentos':'')+(c.por&&(c.por.nome||c.por.email)?' · consolidado por '+esc(c.por.nome||c.por.email):'')+'</p>'+eu+plano+saldos+cambio,
    (c===g.consolidacao&&consolidacaoValida(g)?'<button class="btn alt" id="fRel">Relatório completo</button>':'')+'<button class="btn" data-a="fechar">Fechar</button>');
  if($('#fRel'))$('#fRel').onclick=()=>{fechar();REL.escopo=g.id;REL.pessoa='todos';REL.moeda=c.moeda;if(rota().v==='relatorio')render();else irPara('#/relatorio');setTimeout(()=>{const b=$('#rGerar');if(b)b.click()},250)}}

/* ------------------------------ consolidar lançamentos ------------------------------ */
// Só quem criou o grupo ou o dono: obtém o câmbio de cada moeda e o congela (com data e hora) para o cálculo definitivo
function formConsolidar(gid){
  const g=grupo(gid);if(!g||!pode.configGrupo(g))return;
  const c=g.consolidacao,ok=consolidacaoValida(g),hora=t=>new Date(t).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'});
  const tab=(cb,T)=>{const ms=Object.keys(cb).filter(m=>m!==T).sort();return ms.length?'<div class="rolar"><table class="tab"><thead><tr><th>Moeda</th><th>Comercial</th><th>Tarifas</th><th>Câmbio efetivo</th></tr></thead><tbody>'+
    ms.map(m=>{const x=cb[m];return'<tr><td>'+m+'</td><td>'+(x.comercial?fmtTaxa(+x.comercial.toFixed(6)):'–')+'<br><span class="small mute">'+esc(x.fonte||'')+'</span></td><td>'+(x.tarifaPct!=null?fmtPct(x.tarifaPct):'–')+'</td><td><b>'+(x.vet?fmtTaxa(+x.vet.toFixed(6))+' '+T:'–')+'</b></td></tr>'}).join('')+'</tbody></table></div>':'<p class="small mute">Todos os saldos estão na moeda de consolidação.</p>'};
  abrir('Consolidar lançamentos',
    '<p>A consolidação obtém agora o câmbio de cada moeda do grupo (Wise em tempo real mais as tarifas e impostos dos prints) e o <b>congela</b>, com data e hora. A partir daí, os relatórios deste grupo usam esse câmbio e saem como <b>definitivos</b>.</p>'+
    '<p class="small mute">Ao consolidar, cada participante recebe por e-mail o relatório de fechamento, com quanto paga ou recebe e o Pix de quem recebe.</p><p class="small mute">Depois de consolidado, o grupo fica fechado: só entram acertos, e os relatórios continuam definitivos. Para mudar lançamentos, o administrador reabre o grupo.</p>'+
    (c?'<div class="card"><b class="'+(ok?'pos':'neg')+'">'+(ok?'Consolidado':'Consolidação desatualizada')+'</b> em '+hora(c.em)+(c.por?' por '+esc(c.por.nome||c.por.email||''):'')+' · em '+c.moeda+tab(c.cambio||{},c.moeda)+'</div>':'')+
    '<label for="kMoeda">Consolidar em</label><select id="kMoeda">'+opcoesMoeda((c&&c.moeda)||D.cfg.moeda||'BRL',moedasUsadas())+'</select><div id="kRes"></div><p class="erro" id="kErro" role="alert"></p>',
    '<div class="dfGrade">'+(c&&ok&&REM.reenviarFechamento?'<button class="btn alt" id="kMail">Reenviar e-mail</button>':'')+(c&&ok&&!ADMIN?'':'<button class="btn" id="kOk">'+(c?'Consolidar de novo':'Obter câmbio e consolidar')+'</button>')+(c&&ADMIN?'<button class="btn del" id="kDesf">Reabrir grupo</button>':'')+'<button class="btn alt" data-a="fechar">'+(c&&ok&&!ADMIN?'Fechar':'Cancelar')+'</button></div>');
  if($('#kOk'))$('#kOk').onclick=async()=>{const b=$('#kOk'),T=$('#kMoeda').value;b.disabled=true;b.textContent='Consultando o Wise…';$('#kErro').textContent='';
    try{const st=calc().ctx[gid],volume={},ms=new Set();
      for(const p in st.liq)for(const m in st.liq[p]){const v=st.liq[p][m];if(!v)continue;ms.add(m);if(m!==T&&v>0)volume[m]=(volume[m]||0)+v}
      const cambio=await cotarCambio([...ms],T,volume);
      const falta=Object.keys(cambio).filter(m=>!cambio[m].vet);
      if(falta.length)throw new Error('sem cotação para '+falta.join(', ')+'. Tente de novo em instantes');
      const quem=(D.meuPerfil&&D.meuPerfil.nome&&D.meuPerfil.nome!=='Você')?D.meuPerfil.nome:(REM.email||'');
      // o servidor confere a permissão e as moedas, calcula a assinatura e registra no histórico
      b.textContent='Gravando…';const g2=await REM.consolidar(gid,{moeda:T,cambio,nome:quem});const em=g2&&g2.fechamentoEmail;if(g2)delete g2.fechamentoEmail;fechar();render();if(em)alert(textoEnvio(em))}
    catch(e){$('#kErro').textContent='Não consegui consolidar: '+(e.message||'erro').replace(/\.$/,'')+'.';b.disabled=false;b.textContent=c?'Consolidar de novo':'Obter câmbio e consolidar'}};
  if($('#kDesf'))$('#kDesf').onclick=()=>reabrirSaldo(gid);
  if($('#kMail'))$('#kMail').onclick=async()=>{const b=$('#kMail');if(!confirm('Reenviar o relatório de fechamento por e-mail a todos os participantes de '+g.nome+'?'))return;b.disabled=true;b.textContent='Enviando…';$('#kErro').textContent='';
    try{const r=await REM.reenviarFechamento(gid);b.textContent='Enviado';alert(textoEnvio(r))}catch(e){$('#kErro').textContent='Não consegui enviar: '+(e.message||'erro').replace(/\.$/,'')+'.';b.disabled=false;b.textContent='Reenviar e-mail'}}}
// resumo do envio do relatório de fechamento por e-mail (o servidor manda a cada participante a situação dele)
function textoEnvio(r){if(r.erro&&!r.enviados)return'Consolidado. O relatório por e-mail não foi enviado: '+r.erro;
  return'Relatório de fechamento enviado por e-mail a '+r.enviados+(r.enviados===1?' pessoa':' pessoas')+'.'+(r.sem_email&&r.sem_email.length?'\nSem e-mail cadastrado: '+r.sem_email.join(', ')+'.':'')+(r.falhas&&r.falhas.length?'\nFalhou para: '+r.falhas.join(', ')+'.':'')}
// só o administrador: desfaz a consolidação; o câmbio congelado fica no histórico e os relatórios voltam a ser provisórios
function reabrirSaldo(gid){const g=grupo(gid);if(!ADMIN||!g||!g.consolidacao)return;
  if(!confirm('Reabrir o saldo calculado de '+g.nome+'? O câmbio congelado deixa de valer e os relatórios voltam a ser provisórios, com o câmbio corrente.'))return;
  // a consolidação anterior fica guardada no servidor (consolidacoesAnteriores) e o histórico é registrado lá
  REM.reabrir(gid).then(()=>{fechar();render()}).catch(e=>alert('Não consegui reabrir: '+(e.message||'erro')))}

/* ------------------------------ detalhe do lançamento ------------------------------ */
function verReg(id){
  const r=D.regs.find(x=>x.id===id);if(!r){return}
  const g=r.grupo?grupo(r.grupo):null;let h='';
  if(r.tipo==='desp'){const e=efetivo(r);
    h+='<div style="display:flex;gap:12px;align-items:center">'+icCat(r.cat)+'<div><b style="font-size:20px">'+esc(r.desc)+'</b><br><span class="n" style="font-size:24px;font-weight:800">'+fmt(r.valor,r.moeda)+'</span></div></div>';
    h+='<p class="small mute" style="margin-top:8px">'+dataBR(r.data)+' · '+catInfo(r.cat)[1]+' · '+(g?esc(g.nome):'sem grupo')+(r.rep?' · repete ('+r.rep+'), próxima em '+dataBR(r.repProx):'')+'</p>';
    if(r.conv)h+='<div class="conv"><b>Convertida para '+r.conv.para+': <span class="n">'+fmt(e.total,e.moeda)+'</span></b><br><span class="small n">1 '+r.moeda+' = '+fmtTaxa(r.conv.taxa)+' '+r.conv.para+' · origem: '+esc(r.conv.origem||'manual')+(r.conv.detalhe?'<br>'+esc(r.conv.detalhe):'')+'</span>'+(r.conv.img?'<br><button class="btn sm alt" style="margin-top:6px" data-a="verImg" data-id="'+r.conv.img+'" data-volta="'+r.id+'">Ver print da conversão</button>':'')+'</div>';
    h+='<h3>Pagou</h3>'+Object.entries(e.pag).map(([k,v])=>'<div class="linha">'+avatar(k)+'<span class="nm">'+esc(nome(k))+'</span><b class="n">'+fmt(v,e.moeda)+'</b></div>').join('');
    h+='<h3>Parte de cada um</h3>'+Object.entries(e.part).map(([k,v])=>'<div class="linha">'+avatar(k)+'<span class="nm">'+esc(nome(k))+'</span><span class="n">'+fmt(v,e.moeda)+'</span></div>').join('');
    if(r.div)h+='<p class="small mute">Divisão: '+({igual:'igualmente',exato:'por valores',pct:'por percentual',cotas:'por cotas',ajuste:'igual com ajustes'}[r.div.modo])+'</p>'}
  else if(r.tipo==='pag'){const e=efetivo(r);h+='<b style="font-size:20px">'+esc(nome(r.de))+' pagou '+esc(nomeObj(r.para))+'</b><br><span class="n" style="font-size:24px;font-weight:800">'+fmt(r.valor,r.moeda)+'</span><p class="small mute">'+dataBR(r.data)+' · '+(g?esc(g.nome):'sem grupo')+'</p>'+(r.conv?'<div class="conv"><b>Convertido: <span class="n">'+fmt(e.valor,e.moeda)+'</span></b><br><span class="small n">1 '+r.moeda+' = '+fmtTaxa(r.conv.taxa)+' '+r.conv.para+' · origem: '+esc(r.conv.origem||'manual')+'</span></div>':'')}
  else if(r.tipo==='saldo')h+='<b style="font-size:20px">'+esc(nome(r.de))+' devia a '+esc(nomeObj(r.para))+'</b><br><span class="n" style="font-size:24px;font-weight:800">'+fmt(r.valor,r.moeda)+'</span><p class="small mute">Saldo importado'+(r.origem?' do '+esc(r.origem):'')+' em '+dataBR(r.data)+(g?' · '+esc(g.nome):'')+'.'+(r.lote?' <button class="btn sm alt" data-a="verLote" data-lote="'+r.lote+'">Ver a importação inteira</button>':'')+'</p>';
  else h+='<b>Conversão de saldos</b><p>'+(g?esc(g.nome)+': ':'')+'dívidas em '+r.de+' convertidas para '+r.para+' em '+dataBR(r.data)+'.</p><p class="n">1 '+r.de+' = '+fmtTaxa(r.taxa)+' '+r.para+(r.origem?' · origem: '+esc(r.origem):'')+'</p>';
  if(r.anexo)h+='<div class="acoes"><button class="btn sm alt" data-a="verAnexo" data-id="'+r.id+'">Ver comprovante</button></div>';
  if(r.nota)h+='<h3>Observação</h3><p>'+esc(r.nota)+'</p>';
  h+='<h3>Comentários</h3>'+((r.coments||[]).map(c=>'<div class="coment">'+esc(c.txt)+'<br><span class="mute small">'+new Date(c.em).toLocaleString('pt-BR',{timeZone:FUSO,dateStyle:'short',timeStyle:'short'})+'</span></div>').join('')||'<p class="small mute">Nenhum.</p>')+
    '<div class="l3"><input id="cTxt" placeholder="Escrever comentário" autocomplete="off"><button class="btn alt" id="cOk" type="button">Enviar</button></div>';
  if(r.excluido)h='<p class="aviso">Este lançamento foi excluído e não conta nos saldos.</p>'+h;
  const fechado=travado(r.grupo)&&!acertoPosterior(r,grupo(r.grupo).consolidacao.em);
  if(fechado)h='<p class="aviso">Grupo fechado: este lançamento não pode ser alterado'+(ADMIN?' até você reabrir o grupo.':'; só o administrador reabre o grupo.')+' Comentários continuam liberados.</p>'+h;
  abrir(r.tipo==='desp'?'Despesa':r.tipo==='pag'?'Pagamento':r.tipo==='saldo'?'Saldo importado':'Conversão',h,
    fechado?'<button class="btn alt" data-a="fechar">Fechar</button>':r.excluido?'<button class="btn" id="rRest">Restaurar</button>':'<button class="btn del" id="rDel">Excluir</button><span class="sp"></span>'+(r.tipo==='desp'?'<button class="btn" id="rEd">Editar</button>':'<button class="btn alt" data-a="fechar">Fechar</button>'));
  const envia=()=>{const t=$('#cTxt').value.trim();if(!t)return;r.coments=r.coments||[];r.coments.push({txt:t,em:agoraMs()});salvar();verReg(id)};
  $('#cOk').onclick=envia;$('#cTxt').onkeydown=e=>{if(e.key==='Enter')envia()};
  const tit=r.tipo==='desp'?r.desc:r.tipo==='pag'?'pagamento de '+nome(r.de):r.tipo==='saldo'?'saldo importado ('+nome(r.de)+' → '+nome(r.para)+')':'conversão de saldos';
  if($('#rDel'))$('#rDel').onclick=()=>{if(!confirm('Excluir este lançamento? Ele pode ser restaurado depois.'))return;r.excluido=true;log('Excluído: '+tit,r.id);salvar();fechar();render()};
  if($('#rRest'))$('#rRest').onclick=()=>{delete r.excluido;log('Restaurado: '+tit,r.id);salvar();fechar();render()};
  if($('#rEd'))$('#rEd').onclick=()=>formDespesa(r)}

/* ------------------------------ exportar ------------------------------ */
function exportar(gid){
  const g=grupo(gid),regs=D.regs.filter(r=>r.grupo===gid&&!r.excluido).sort((a,b)=>(a.data||'').localeCompare(b.data||''));
  const q=s=>'"'+String(s==null?'':s).replace(/"/g,'""')+'"',n=c=>((c||0)/100).toFixed(2).replace('.',',');
  const cab=['Data','Tipo','Descrição','Categoria','Valor','Moeda','Taxa','Valor convertido','Moeda do saldo','Pagou',...g.membros.map(m=>'Parte de '+nome(m))];
  const linhas=[cab.map(q).join(';')];
  for(const r of regs){if(r.tipo==='saldo'){linhas.push([r.data,'saldo importado',nome(r.de)+' → '+nome(r.para),'',n(r.valor),r.moeda,'','',r.moeda,'',...g.membros.map(()=>'')].map(q).join(';'));continue}
    if(r.tipo==='conv'){linhas.push([r.data,'conversão','Saldos '+r.de+' → '+r.para,'','',r.de,fmtTaxa(r.taxa),'',r.para,''].map(q).join(';'));continue}
    const e=efetivo(r);
    if(r.tipo==='pag'){linhas.push([r.data,'pagamento',nome(r.de)+' → '+nome(r.para),'',n(r.valor),r.moeda,r.conv?fmtTaxa(r.conv.taxa):'',r.conv?n(e.valor):'',e.moeda,nome(r.de),...g.membros.map(()=>'')].map(q).join(';'));continue}
    linhas.push([r.data,'despesa',r.desc,catInfo(r.cat)[1],n(r.valor),r.moeda,r.conv?fmtTaxa(r.conv.taxa):'',r.conv?n(e.total):'',e.moeda,Object.keys(r.pag).map(nome).join(' + '),...g.membros.map(m=>e.part[m]?n(e.part[m]):'')].map(q).join(';'))}
  const b=new Blob(['﻿'+linhas.join('\r\n')],{type:'text/csv;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='splitapp-'+g.nome.replace(/[^\w\-]+/g,'-').toLowerCase()+'.csv';document.body.append(a);a.click();a.remove()}

/* ------------------------------ ações ------------------------------ */
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const a=b.dataset.a,ds=b.dataset;
  if(a==='fechar')fechar();
  else if(a==='novoGrupo')formGrupo();
  else if(a==='novaPessoa'){if(ds.g){const g=grupo(ds.g);formPessoa(null,id=>{if(!g.membros.includes(id))g.membros.push(id);salvar();render()},ds.g)}else formPessoa()}
  else if(a==='editarPessoa')formPessoa(pessoa(ds.id));
  else if(a==='novaDesp')formDespesa(null,ds.g||null,ds.p||null);
  else if(a==='acertar')formAcerto({g:ds.g,p:ds.p,de:ds.de,para:ds.para,v:ds.v?+ds.v:null,m:ds.m});
  else if(a==='converterGrupo')formConverterGrupo(ds.g);
  else if(a==='importarSw')formImportarSw(ds.g||null);
  else if(a==='verLote')verLote(ds.lote);
  else if(a==='verAnexo'){const r=D.regs.find(x=>x.id===ds.id);if(r&&r.anexo)verAnexo(r.anexo,()=>verReg(r.id))}
  else if(a==='consolidar')formConsolidar(ds.g);
  else if(a==='reabrir')reabrirSaldo(ds.g);
  else if(a==='copiarPix'){const t=ds.pix;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>{b.textContent='Copiado'},()=>{prompt('Copie a chave Pix:',t)})}
  else if(a==='verImg')verImagem(ds.id,ds.volta?()=>verReg(ds.volta):null);
  else if(a==='verReg')verReg(ds.id);
  else if(a==='aba')irPara('#/g/'+ds.g+'/'+ds.aba);
  else if(a==='exportar')exportar(ds.g);
  else if(a==='excluirGrupo'){const g=grupo(ds.g);if(!g)return;
    // só sai grupo sem lançamentos ativos; a exclusão é lógica (o grupo e os lançamentos excluídos ficam guardados no servidor)
    const n=D.regs.filter(r=>r.grupo===g.id&&!r.excluido).length;
    if(n){alert('O grupo '+g.nome+' tem '+n+(n===1?' lançamento':' lançamentos')+'. Exclua os lançamentos antes'+(travado(g.id)?' (o grupo está fechado: reabra primeiro)':'')+' ou use Arquivar para tirá-lo da lista.');return}
    if(!confirm('Excluir o grupo '+g.nome+'? Ele some para todos; o administrador pode restaurá-lo depois.'))return;
    D.grupos.splice(D.grupos.indexOf(g),1);for(let i=D.regs.length-1;i>=0;i--)if(D.regs[i].grupo===g.id)D.regs.splice(i,1);
    log('Grupo excluído: '+g.nome);salvar();irPara('#/grupos')}
  else if(a==='arquivar'){const g=grupo(ds.g);g.arquivado=!g.arquivado;log('Grupo '+(g.arquivado?'arquivado':'desarquivado')+': '+g.nome,null,g.id);salvar();render()}
  else if(a==='salvarGrupo'){const g=grupo(ds.g),n=$('#cgNome').value.trim();if(!n){$('#cgErro').textContent='Informe o nome.';return}
    const novos=[...document.querySelectorAll('#cgMembros .chip')].filter(c=>c.getAttribute('aria-pressed')==='true').map(c=>c.dataset.id);
    const st=calc().ctx[g.id];const usados=new Set();D.regs.filter(r=>r.grupo===g.id&&!r.excluido).forEach(r=>{if(r.tipo==='desp'){Object.keys(r.pag).forEach(x=>usados.add(x));Object.keys(r.part).forEach(x=>usados.add(x))}else if(r.tipo==='pag'||r.tipo==='saldo'){usados.add(r.de);usados.add(r.para)}});
    const tirados=g.membros.filter(m=>!novos.includes(m)&&usados.has(m));if(tirados.length){$('#cgErro').textContent=tirados.map(nome).join(', ')+' tem lançamentos no grupo e não pode sair.';return}
    Object.assign(g,{nome:n,moeda:$('#cgMoeda').value,tipo:$('#cgTipo').value,simplificar:$('#cgSimp').checked,membros:novos});log('Grupo atualizado: '+n,null,g.id);salvar();render()}
});
document.addEventListener('click',e=>{const c=e.target.closest('#cgMembros .chip');if(!c||c.disabled)return;c.setAttribute('aria-pressed',c.getAttribute('aria-pressed')!=='true')});
window.SplitAppIniciar=iniciar;
