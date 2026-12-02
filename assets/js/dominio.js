/* SplitApp – camada de domínio do navegador: moedas, números, divisão, saldos, leitura de prints e comprovantes.
   Sem acesso a tela nem a rede. As regras de divisão e saldos têm o mesmo algoritmo do servidor (backend/src/Domain). */
'use strict';
/* ============================== núcleo (cálculos) ============================== */
// moedas: as mais usadas primeiro, depois todas as moedas ISO 4217 que o navegador conhece
const MOEDAS_COMUNS=['BRL','USD','EUR','GBP','ARS','CLP','UYU','PYG','COP','PEN','MXN','CAD','AUD','JPY','CHF','CNY'];
const MOEDAS_EXTRA='AED AFN ALL AMD ANG AOA AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BSD BTN BWP BYN BZD CDF CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB FJD FKP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PGK PHP PKR PLN QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWL'.split(' ');
const MOEDAS=(()=>{let todas=MOEDAS_EXTRA;try{if(Intl.supportedValuesOf)todas=[...new Set([...Intl.supportedValuesOf('currency'),...MOEDAS_EXTRA])]}catch(e){}
  return[...MOEDAS_COMUNS,...todas.filter(m=>!MOEDAS_COMUNS.includes(m)).sort()]})();
const eMoeda=m=>MOEDAS.includes(m);
let _dn=null;function nomeMoeda(m){try{_dn=_dn||new Intl.DisplayNames(['pt-BR'],{type:'currency'});const n=_dn.of(m);return n&&n!==m?n:''}catch(e){return''}}
// <option>s: as moedas já usadas no app vêm primeiro, depois as comuns, depois todas
function opcoesMoeda(sel,usadas){const prim=[...new Set([...(usadas||[]),...MOEDAS_COMUNS])].filter(eMoeda),resto=MOEDAS.filter(m=>!prim.includes(m));
  const op=m=>'<option value="'+m+'"'+(m===sel?' selected':'')+'>'+m+(nomeMoeda(m)?' – '+nomeMoeda(m):'')+'</option>';
  return'<optgroup label="Mais usadas">'+prim.map(op).join('')+'</optgroup><optgroup label="Todas">'+resto.map(op).join('')+'</optgroup>'}
const SIMBOLOS=[['R$','BRL'],['US$','USD'],['U$','USD'],['€','EUR'],['£','GBP'],['¥','JPY'],['A$','AUD'],['C$','CAD'],['CA$','CAD'],['AU$','AUD']];
const CATS=[['geral','Geral','#7a8580','M4 7h16M4 12h16M4 17h10'],['alimentacao','Alimentação','#d9611c','M7 3v8a2 2 0 0 0 4 0V3M9 11v10M16 3c-1.7 0-3 2-3 5s1.3 4 3 4v9'],['mercado','Mercado','#5a8f29','M3 4h2l2 11h11l2-8H6M9 20a1 1 0 1 0 0 .01M17 20a1 1 0 1 0 0 .01'],['transporte','Transporte','#2b6cb0','M5 16V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v8M5 16h14M5 16v3M19 16v3M5 11h14'],['hospedagem','Hospedagem','#7b4fb0','M3 18V7M3 13h18v5M21 18v-5a3 3 0 0 0-3-3h-7v3'],['passeios','Passeios','#c2378a','M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-.01'],['casa','Casa','#0f6b5c','M3 11 12 4l9 7v9H3z'],['contas','Contas','#b98500','M13 3 5 14h6l-1 7 8-11h-6z'],['compras','Compras','#a14040','M6 7h12l-1 13H7zM9 7a3 3 0 0 1 6 0'],['saude','Saúde','#c0392b','M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'],['outros','Outros','#5c6670','M5 12h.01M12 12h.01M19 12h.01']];
const CORES=['#0f6b5c','#c4561a','#2b6cb0','#7b4fb0','#b98500','#c2378a','#5a8f29','#a14040','#2c7a7b','#6b5b95'];
let EU='eu';  // a pessoa de quem entrou (o dono é 'eu'); definida no início

// hora e data sempre pelo relógio do servidor (o do aparelho pode estar errado) e no fuso de São Paulo
const FUSO='America/Sao_Paulo';
let RELOGIO=0;                                   // diferença entre o relógio do servidor e o do aparelho, em ms
function acertarRelogio(msServidor){if(Number.isFinite(msServidor))RELOGIO=msServidor-Date.now()}
const agoraMs=()=>Date.now()+RELOGIO;
const hoje=()=>new Intl.DateTimeFormat('en-CA',{timeZone:FUSO,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(agoraMs()));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// lê número em formato brasileiro ou inglês; em "taxa", vírgula ou ponto único é sempre decimal
function lerNumero(s,taxa){
  if(s==null)return NaN;s=String(s).replace(/[\s ]/g,'').replace(/[^\d.,-]/g,'');
  if(!s||!/\d/.test(s))return NaN;
  const ip=s.lastIndexOf('.'),iv=s.lastIndexOf(',');
  if(ip>=0&&iv>=0){const dec=ip>iv?'.':',',mil=dec==='.'?',':'.';s=s.split(mil).join('').replace(dec,'.')}
  else if(iv>=0||ip>=0){const sep=iv>=0?',':'.',partes=s.split(sep);
    if(partes.length>2)s=partes.join('');
    else if(!taxa&&partes[1].length===3&&partes[0]!=='0'&&partes[0]!=='-0')s=partes.join('');
    else s=partes.join('.')}
  const n=Number(s);return isFinite(n)?n:NaN}
const lerCentavos=s=>{const n=lerNumero(s);return isFinite(n)?Math.round(n*100):NaN};
const _fmts={};
// moedas sem centavos no padrão (HUF, JPY, CLP…) ainda mostram os centavos quando o valor tem centavos
function fmt(c,m){m=m||'BRL';const k=m+((c||0)%100?'.':'');try{_fmts[k]=_fmts[k]||new Intl.NumberFormat('pt-BR',(c||0)%100?{style:'currency',currency:m,minimumFractionDigits:2,maximumFractionDigits:2}:{style:'currency',currency:m});return _fmts[k].format((c||0)/100)}catch(e){return m+' '+((c||0)/100).toFixed(2).replace('.',',')}}
const fmtTaxa=t=>Number(t).toLocaleString('pt-BR',{maximumFractionDigits:6});
const paraCampo=c=>((c||0)/100).toFixed(2).replace('.',',');
const dataBR=d=>d?d.split('-').reverse().join('/'):'';

// divide um total (centavos) por pesos, pelo método do maior resto: a soma sempre bate
function proporcional(total,pesos){
  const ids=Object.keys(pesos).filter(k=>pesos[k]>0),soma=ids.reduce((a,k)=>a+pesos[k],0),out={};
  if(!soma)return out;let usado=0;const restos=[];
  for(const k of ids){const exato=total*pesos[k]/soma,base=Math.floor(exato);out[k]=base;usado+=base;restos.push([k,exato-base])}
  restos.sort((a,b)=>b[1]-a[1]);for(let i=0;i<total-usado;i++)out[restos[i%restos.length][0]]++;
  return out}
const igual=(total,ids)=>proporcional(total,Object.fromEntries(ids.map(i=>[i,1])));

// partes de uma despesa conforme o modo de divisão
function calcularPartes(total,div){
  const e=div.e||{};
  if(div.modo==='igual'){const ids=e.ids||[];if(!ids.length)return{erro:'Escolha quem participa.'};return{partes:igual(total,ids)}}
  if(div.modo==='exato'){const v=e.vals||{},s=Object.values(v).reduce((a,b)=>a+(b||0),0);
    if(s!==total)return{erro:(s<total?'Faltam ':'Sobram ')+fmt(Math.abs(total-s),div.moeda)+' na divisão.'};return{partes:limpa(v)}}
  if(div.modo==='pct'){const p=e.pct||{},s=Object.values(p).reduce((a,b)=>a+(b||0),0);
    if(Math.abs(s-100)>0.001)return{erro:'Os percentuais somam '+String(+s.toFixed(3)).replace('.',',')+'%, e não 100%.'};
    return{partes:proporcional(total,Object.fromEntries(Object.entries(p).map(([k,x])=>[k,Math.round(x*10000)])))}}
  if(div.modo==='cotas'){const c=e.cotas||{},s=Object.values(c).reduce((a,b)=>a+(b||0),0);
    if(!(s>0))return{erro:'Informe as cotas.'};return{partes:proporcional(total,Object.fromEntries(Object.entries(c).map(([k,x])=>[k,Math.round(x*1000)])))}}
  if(div.modo==='ajuste'){const ids=e.ids||[],aj=e.aj||{};if(!ids.length)return{erro:'Escolha quem participa.'};
    const sa=ids.reduce((a,k)=>a+(aj[k]||0),0),resto=total-sa;if(resto<0)return{erro:'Os ajustes passam do total.'};
    const base=igual(resto,ids);for(const k of ids)base[k]=(base[k]||0)+(aj[k]||0);return{partes:limpa(base)}}
  return{erro:'Modo de divisão inválido.'}}
const limpa=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v));

// valores do lançamento na moeda em que ele entra nos saldos (convertida, se houver conversão)
function efetivo(r){
  if(r.tipo==='pag'){if(r.conv)return{moeda:r.conv.para,valor:r.conv.total!=null?r.conv.total:Math.round(r.valor*r.conv.taxa)};return{moeda:r.moeda,valor:r.valor}}
  if(!r.conv)return{moeda:r.moeda,total:r.valor,pag:r.pag,part:r.part};
  const t=r.conv.total!=null?r.conv.total:Math.round(r.valor*r.conv.taxa);
  return{moeda:r.conv.para,total:t,pag:proporcional(t,r.pag),part:proporcional(t,r.part)}}

// dívidas por par: chave "a|b" (a<b), valor positivo = a deve a b
function somaPar(pares,dev,cred,moeda,v){if(!v||dev===cred)return;let a=dev,b=cred,s=v;if(a>b){a=cred;b=dev;s=-v}
  const k=a+'|'+b;pares[k]=pares[k]||{};pares[k][moeda]=(pares[k][moeda]||0)+s;if(!pares[k][moeda])delete pares[k][moeda]}
function aplicarDespesa(pares,r){
  const e=efetivo(r),ids=new Set([...Object.keys(e.pag),...Object.keys(e.part)]),liq={};
  for(const i of ids)liq[i]=(e.pag[i]||0)-(e.part[i]||0);
  const cred=Object.fromEntries(Object.entries(liq).filter(([,v])=>v>0));
  for(const[d,v]of Object.entries(liq))if(v<0){const dist=proporcional(-v,cred);for(const[c,x]of Object.entries(dist))somaPar(pares,d,c,e.moeda,x)}}
function estadoContexto(regs,simplificar){
  const pares={};
  const ord=regs.filter(r=>!r.excluido).sort((a,b)=>(a.data||'').localeCompare(b.data||'')||(a.criado||0)-(b.criado||0));
  for(const r of ord){
    if(r.tipo==='desp')aplicarDespesa(pares,r);
    else if(r.tipo==='pag'){const e=efetivo(r);somaPar(pares,r.para,r.de,e.moeda,e.valor)}
    else if(r.tipo==='saldo')somaPar(pares,r.de,r.para,r.moeda,r.valor);
    else if(r.tipo==='conv'){for(const k in pares){const v=pares[k][r.de];if(v){delete pares[k][r.de];pares[k][r.para]=(pares[k][r.para]||0)+Math.round(v*r.taxa);if(!pares[k][r.para])delete pares[k][r.para]}}}
  }
  const liq={};// pessoa -> moeda -> saldo (positivo = recebe)
  for(const[k,ms]of Object.entries(pares)){const[a,b]=k.split('|');for(const[m,v]of Object.entries(ms)){
    liq[a]=liq[a]||{};liq[b]=liq[b]||{};liq[a][m]=(liq[a][m]||0)-v;liq[b][m]=(liq[b][m]||0)+v}}
  let rel=[];
  if(simplificar){const moedas=new Set();for(const p in liq)for(const m in liq[p])moedas.add(m);
    for(const m of moedas){const dev=[],cre=[];for(const p in liq){const v=liq[p][m]||0;if(v<0)dev.push([p,-v]);else if(v>0)cre.push([p,v])}
      dev.sort((x,y)=>y[1]-x[1]);cre.sort((x,y)=>y[1]-x[1]);let i=0,j=0;
      while(i<dev.length&&j<cre.length){const v=Math.min(dev[i][1],cre[j][1]);if(v>0)rel.push({de:dev[i][0],para:cre[j][0],valor:v,moeda:m});
        dev[i][1]-=v;cre[j][1]-=v;if(!dev[i][1])i++;if(!cre[j][1])j++;if(i<dev.length&&j<cre.length){dev.sort((x,y)=>y[1]-x[1]);cre.sort((x,y)=>y[1]-x[1]);i=dev.findIndex(x=>x[1]>0);j=cre.findIndex(x=>x[1]>0);if(i<0||j<0)break}}}}
  else for(const[k,ms]of Object.entries(pares)){const[a,b]=k.split('|');for(const[m,v]of Object.entries(ms)){if(v>0)rel.push({de:a,para:b,valor:v,moeda:m});else if(v<0)rel.push({de:b,para:a,valor:-v,moeda:m})}}
  return{pares,liq,rel}}

/* ============================== leitura do print ============================== */
// Extrai do texto (OCR) a taxa explícita ("1 USD = 5,34 BRL") e os valores com moeda ("534,12 BRL").
function analisarPrint(texto,de,para){
  const t=' '+String(texto||'').replace(/[ ]/g,' ')+' ';
  const NUM='(\\d{1,3}(?:[.,\\s]\\d{3})+(?:[.,]\\d+)?(?!\\d)|\\d+(?:[.,]\\d+)?)';
  const cod='([A-Za-z]{3})';
  const ok=c=>eMoeda(c);
  const taxas=[];let resto=t;
  const reTaxa=new RegExp('(?:^|[^\\d.,])1(?:[.,]0+)?\\s*'+cod+'\\s*[=≈~:–-]{1,2}\\s*'+NUM+'\\s*'+cod,'g');
  resto=t.replace(reTaxa,(m,a,n,b)=>{a=a.toUpperCase();b=b.toUpperCase();const v=lerNumero(n,true);if(ok(a)&&ok(b)&&a!==b&&v>0)taxas.push({de:a,para:b,taxa:v,txt:'1 '+a+' = '+n+' '+b});return ' '});
  const valores=[];
  const add=(n,m,txt)=>{const v=lerNumero(n);if(ok(m)&&v>0)valores.push({moeda:m,valor:Math.round(v*100),txt})};
  resto.replace(new RegExp(NUM+'\\s?'+cod+'(?![A-Za-z])','g'),(m,n,c)=>{add(n,c.toUpperCase(),m.trim());return m});
  resto.replace(new RegExp('(?<![A-Za-z])'+cod+'\\s?'+NUM,'g'),(m,c,n)=>{add(n,c.toUpperCase(),m.trim());return m});
  for(const[s,m]of SIMBOLOS){const re=new RegExp('(?<![A-Za-z])'+s.replace(/[$]/g,'\\$')+'\\s?'+NUM,'g');resto.replace(re,(x,n)=>{add(n,m,x.trim());return x})}
  // câmbio sem a forma "1 X = Y": "Câmbio 5,3412"
  const soltas=[];resto.replace(new RegExp('(c[aâ]mbio|taxa(?: de c[aâ]mbio)?|exchange rate|rate)[^\\d\\n]{0,30}'+NUM,'gi'),(m,r,n)=>{const v=lerNumero(n,true);if(v>0)soltas.push(v);return m});
  const res={opcoes:[],valores};
  if(de&&para&&de!==para){
    const maior=m=>valores.filter(x=>x.moeda===m).sort((a,b)=>b.valor-a.valor)[0];
    const vx=maior(de),vy=maior(para);
    if(vx&&vy)res.opcoes.push({tipo:'efetiva',taxa:vy.valor/vx.valor,x:vx.valor,y:vy.valor,rotulo:'Taxa efetiva do print (já com tarifas): '+fmt(vy.valor,para)+' por '+fmt(vx.valor,de)});
    for(const tx of taxas){if(tx.de===de&&tx.para===para)res.opcoes.push({tipo:'cambio',taxa:tx.taxa,rotulo:'Câmbio informado: '+tx.txt});
      else if(tx.de===para&&tx.para===de)res.opcoes.push({tipo:'cambio',taxa:1/tx.taxa,rotulo:'Câmbio informado: '+tx.txt+' (invertido)'})}
    if(!res.opcoes.some(o=>o.tipo==='cambio'))for(const v of soltas){
      const ref=res.opcoes[0]&&res.opcoes[0].taxa;let tx=v;if(ref&&Math.abs(1/v-ref)<Math.abs(v-ref))tx=1/v;
      res.opcoes.push({tipo:'cambio',taxa:tx,rotulo:'Câmbio encontrado no texto: '+fmtTaxa(v)+(tx!==v?' (invertido)':'')+'. Confira a direção.'})}
    res.vx=vx;res.vy=vy}
  return res}

/* ============================== prints do Splitwise ============================== */
// Lê as telas "Saldos" do Splitwise (pt ou en): "Fulano deve HUF 26.013,75 a Beltrano" / "Fulano owes Beltrano $10.00"
const SW_SIMB=[['US$','USD'],['USS','USD'],['U$','USD'],['R$','BRL'],['€','EUR'],['£','GBP'],['¥','JPY'],['A$','AUD'],['C$','CAD'],['CA$','CAD'],['AU$','AUD'],['$','USD']];
function semAcento(s){return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'')}
function distancia(a,b){const m=a.length,n=b.length;let ant=Array.from({length:n+1},(_,j)=>j);
  for(let i=1;i<=m;i++){const at=[i];for(let j=1;j<=n;j++)at[j]=Math.min(ant[j]+1,at[j-1]+1,ant[j-1]+(a[i-1]===b[j-1]?0:1));ant=at}return ant[n]}
function normNome(s){return semAcento(s).toLowerCase().replace(/[^a-z0-9 ]+/g,' ').replace(/\s+/g,' ').trim()}
function limparNome(s){
  let p=String(s||'').replace(/[|*]/g,' ').trim().split(/\s+/);
  while(p.length>1&&(p[0].length<2||!/^[A-ZÀ-Þ]/.test(p[0])||/^(Saldos|Balances|Lembrar|Quitar|Remind|Settle)/i.test(p[0])))p.shift();
  while(p.length>1&&(p[p.length-1].length<2||/^(Lembrar|Quitar|contas|Remind|Settle|up)\b/i.test(p[p.length-1])))p.pop();
  return p.join(' ').replace(/[.,;:]+$/,'')}
function lerMoedaSw(t){t=String(t||'').toUpperCase().replace(/\s/g,'');for(const[s,m]of SW_SIMB)if(t===s)return m;return /^[A-Z]{3}$/.test(t)&&eMoeda(t)?t:null}
function lerSplitwise(texto){
  let t=' '+String(texto||'').replace(/[ \r\n\t]+/g,' ')+' ';
  t=t.replace(/(?:recebe de volta|deve|gets back|owes)\s*\S{0,4}\s?[\d.,]+\s*\*?\s*(?:no total|in total|overall)/gi,' | ');
  t=t.replace(/Lembrar\S*|Quitar\s*contas|Remind\S*|Settle\s*up|Saldos|Balances/gi,' | ').replace(/\s+/g,' ');
  const PAL="[A-ZÀ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'.-]*";const NOME='('+PAL+'(?: '+PAL+'){0,5})';
  const MOE='(US\\$|USS|U\\$|R\\$|A\\$|C\\$|CA\\$|AU\\$|€|£|¥|\\$|[A-Z]{3})';const NUM='(\\d[\\d.,]*\\d|\\d)';
  const linhas=[];
  const rePt=new RegExp(NOME+'\\s+deve\\s+'+MOE+'\\s?'+NUM+'\\s+a\\s+'+NOME,'g');
  const reEn=new RegExp(NOME+'\\s+owes\\s+'+NOME+'\\s+'+MOE+'\\s?'+NUM,'g');
  t.replace(rePt,(m,de,mo,n,para)=>{linhas.push({de,para,mo,n,txt:m.trim()});return m});
  t.replace(reEn,(m,de,para,mo,n)=>{linhas.push({de,para,mo,n,txt:m.trim()});return m});
  const out=[];
  for(const l of linhas){const moeda=lerMoedaSw(l.mo),v=lerNumero(l.n);const de=limparNome(l.de),para=limparNome(l.para);
    if(!moeda||!(v>0)||!de||!para||normNome(de)===normNome(para))continue;out.push({de,para,moeda,valor:Math.round(v*100),txt:l.txt})}
  return out}
// junta as leituras de vários prints: a mesma dívida aparece nas telas de cada pessoa
function juntarSplitwise(listas){
  const mapa=new Map(),conflitos=[];
  // nomes: corrige sobras do OCR ("Pp Claudio Adm" vira "Claudio Adm") e escolhe a grafia mais comum, com acentos
  const cont={},grafia={};
  for(const l of listas.flat())for(const n of[l.de,l.para]){const k=normNome(n);cont[k]=(cont[k]||0)+1;grafia[k]=grafia[k]||{};grafia[k][n]=(grafia[k][n]||0)+1}
  const chaves=Object.keys(cont);
  const canon=n=>{let k=normNome(n);const m=chaves.filter(c=>c!==k&&cont[c]>cont[k]&&(k.endsWith(' '+c)||c.startsWith(k+' ')||k.startsWith(c+' ')||distancia(k,c)<=Math.max(1,Math.floor(c.length/7)))).sort((a,b)=>cont[b]-cont[a])[0];if(m)k=m;
    const g=Object.entries(grafia[k]).sort((a,b)=>(b[1]-a[1])||((/[^\x00-\x7f]/.test(b[0])?1:0)-(/[^\x00-\x7f]/.test(a[0])?1:0)))[0][0];
    const acent=Object.keys(grafia[k]).find(x=>/[^\x00-\x7f]/.test(x));return acent||g};
  listas=listas.map(l=>l.map(x=>({...x,de:canon(x.de),para:canon(x.para)})));
  for(const l of listas.flat()){const k=normNome(l.de)+'|'+normNome(l.para)+'|'+l.moeda;const v=mapa.get(k);
    if(!v)mapa.set(k,{...l,vezes:1});else if(v.valor===l.valor)v.vezes++;else{v.alt=v.alt||[];if(!v.alt.includes(l.valor))v.alt.push(l.valor);conflitos.push(k);v.vezes++}}
  return{itens:[...mapa.values()],conflitos}}

/* ============================== comprovantes (foto ou PDF) ============================== */
// Do texto de um recibo (OCR ou PDF): total, moeda, data, estabelecimento e categoria. Vários idiomas.
const COMP_MOEDA=[[/R\$/g,'BRL'],[/US\$|USD/g,'USD'],[/€|(?<![A-Za-z])EUR(?![A-Za-z])|\beuros?\b/gi,'EUR'],[/£|(?<![A-Za-z])GBP(?![A-Za-z])/g,'GBP'],[/(?<![A-Za-z])HUF(?![A-Za-z])|\bFt\b|\bforint/gi,'HUF'],
  [/₾|(?<![A-Za-z])GEL(?![A-Za-z])|\blari\b/gi,'GEL'],[/₼|(?<![A-Za-z])AZN(?![A-Za-z])|\bmanat\b/gi,'AZN'],[/(?<![A-Za-z])MAD(?![A-Za-z])|\bDHS?\b|\bdirhams?\b/gi,'MAD'],[/₺|(?<![A-Za-z])TRY(?![A-Za-z])|\bTL\b/g,'TRY'],[/(?<![A-Za-z])CHF(?![A-Za-z])/g,'CHF'],[/¥|(?<![A-Za-z])JPY(?![A-Za-z])/g,'JPY'],
  [/(?<![A-Za-z])CZK(?![A-Za-z])|\bKč\b/g,'CZK'],[/(?<![A-Za-z])PLN(?![A-Za-z])|\bzł\b/gi,'PLN'],[/(?<![A-Za-z])ARS(?![A-Za-z])/g,'ARS'],[/(?<![A-Za-z])CLP(?![A-Za-z])/g,'CLP'],[/(?<![A-Za-z])UYU(?![A-Za-z])/g,'UYU'],[/(?<![A-Z$])\$(?![A-Z])/g,'USD']];
const COMP_TOTAL=/(valor\s+total|total\s+a\s+pagar|total\s+geral|valor\s+a\s+pagar|grand\s+total|amount\s+due|total\s+due|total\s+amount|to\s+pay|net\s+[àa]\s+payer|montant\s+(?:total|ttc)|total\s+ttc|importe\s+total|zu\s+zahlen|gesamtbetrag|summe|összesen|fizetendő|végösszeg|cəmi|cemi|c[eə]mi|yekun|ödəniləcək|სულ|итого|toplam|totale|\btotal\b)/i;
const COMP_NAO_TOTAL=/(sub\s*-?\s*total|subtotal|troco|change|cambio|desconto|discount|tax(?!i)|iva|vat|áfa|ədv|tva|tip\b|gorjeta|service\s+charge|qtd|quantidade|itens?\b|items?\b)/i;
const COMP_CAT=[['alimentacao',/restaurant|restaurante|vendéglő|vendeglo|csárda|büfé|étkezde|restoran|ресторан|ristorante|bistro|brasserie|caf[eé]|coffee|bar\b|pub\b|pizz|burger|lanchonete|padaria|bakery|étterem|etterem|kávé|kafe|resto|food|mcdonald|kfc|starbucks|wolt|ifood/i],
  ['mercado',/supermerc|supermarket|market|mercado|spar\b|tesco|lidl|aldi|carrefour|auchan|penny|bravo|nikora|bazar|grocery|minimarket|pão de açúcar|marjane/i],
  ['transporte',/taxi|táxi|uber|bolt|yandex|metro|subway|train|trem|bus\b|ônibus|airline|airways|aeroporto|airport|flight|voo|ryanair|wizz|turkish|azal|gasolina|fuel|posto|parking|estacionamento|careem/i],
  ['hospedagem',/hotel|hostel|booking\.com|airbnb|pousada|inn\b|guest\s*house|apartment|riad|szálloda|check-?in|hóspede|diárias|acomodação/i],
  ['passeios',/museu|museum|múzeum|ticket|ingresso|tour\b|excurs|park\b|parque|theatre|teatro|cinema|entrada|admission/i],
  ['saude',/farm[aá]cia|pharma|drogaria|apteka|gyógyszer|hospital|clinic/i],
  ['compras',/shop|store|loja|boutique|mall|shopping|souvenir|zara|h&m|decathlon/i]];
const COMP_MESES={jan:1,janeiro:1,january:1,enero:1,janvier:1,'január':1,fev:2,fevereiro:2,feb:2,february:2,febrero:2,'février':2,'február':2,mar:3,'março':3,march:3,marzo:3,mars:3,'március':3,
  abr:4,abril:4,apr:4,april:4,avril:4,'április':4,mai:5,maio:5,may:5,mayo:5,'május':5,jun:6,junho:6,june:6,junio:6,juin:6,'június':6,jul:7,julho:7,july:7,julio:7,juillet:7,'július':7,
  ago:8,agosto:8,aug:8,august:8,'août':8,augusztus:8,set:9,setembro:9,sep:9,sept:9,september:9,septiembre:9,septembre:9,szeptember:9,out:10,outubro:10,oct:10,october:10,octubre:10,octobre:10,okt:10,'október':10,
  nov:11,novembro:11,november:11,noviembre:11,novembre:11,dez:12,dezembro:12,dec:12,december:12,diciembre:12,'décembre':12};
const COMP_MARCA='R\\$|US\\$|U\\$|€|£|₾|₼|₺|¥|\\$|(?<![A-Za-z])(?:BRL|USD|EUR|GBP|HUF|GEL|AZN|MAD|TRY|CHF|JPY|CZK|PLN|ARS|CLP|UYU|Ft|DHS?|TL|Kč|zł)(?![A-Za-z])';  // aceita a moeda colada no número: MAD50,00
function analisarComprovante(texto){
  const t=String(texto||'').replace(/\r/g,'').replace(/[“”„]/g,'"');const linhas=t.split('\n').map(x=>x.trim()).filter(Boolean);
  const NUM=/(\d{1,3}(?:[.,\s]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+[.,]\d{1,2}(?!\d)|\d+(?![\d.,]))/g;
  const semDatas=l=>l.replace(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}|\d{1,2}:\d{2}(?::\d{2})?|\+\d[\d\s-]{6,}/g,' ');
  const nums=l=>[...semDatas(l).matchAll(NUM)].map(m=>lerNumero(m[1].replace(/\s/g,''))).filter(v=>isFinite(v)&&v>0&&v<1e8);
  const qualMoeda=mk=>{for(const[re,m]of COMP_MOEDA){re.lastIndex=0;if(re.test(mk)){re.lastIndex=0;return m}}return null};
  // valores com moeda escrita junto ("R$ 929,23", "GEL 433,50", "13 552 Ft"): são os mais confiáveis
  const NDIN='(\\d{1,3}(?:[ .,]\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)|\\d+(?:[.,]\\d{1,2})?(?![\\d]))';
  const reDin=new RegExp('('+COMP_MARCA+')\\s?'+NDIN+'|'+NDIN+'\\s?('+COMP_MARCA+')','g');
  const dinheiro=[];linhas.forEach((l,i)=>{for(const m of semDatas(l).matchAll(reDin)){const n=(m[2]||m[3]||'').replace(/\s/g,'');const v=lerNumero(n),mo=qualMoeda(m[1]||m[4]);
    if(isFinite(v)&&v>0&&mo)dinheiro.push({i,v,mo})}});
  const RUIDO=/imposto|taxas?\b|tax(?!i)|inclui|includ|cancel|desconto|discount|troco|change\b|gorjeta|tip\b|estimativa|estimate|caução|deposit/i;
  let valor=null,moedaValor=null,linhaTotal=-1;
  // 1) o que de fato será pago na moeda local (Booking, Airbnb, hotéis): "Na moeda da acomodação: GEL 433,50"
  const LOCAL=/moeda\s+(da\s+acomoda|local|do\s+hotel|da\s+propriedade)|property'?s?\s+currency|local\s+currency|currency\s+of\s+the\s+property|en\s+moneda\s+local|devise\s+locale|helyi\s+pénznem/i;
  for(const d of dinheiro)if(LOCAL.test(linhas[d.i])){valor=d.v;moedaValor=d.mo;linhaTotal=d.i}
  // 2) linha de total (não subtotal, imposto, cancelamento…): número na linha ou valor com moeda logo abaixo
  if(valor==null)for(let i=0;i<linhas.length;i++){const l=linhas[i];if(!COMP_TOTAL.test(l)||COMP_NAO_TOTAL.test(l)||RUIDO.test(l))continue;
    const dl=dinheiro.filter(d=>d.i===i);let ns=nums(l);
    if(dl.length){valor=dl[dl.length-1].v;moedaValor=dl[dl.length-1].mo;linhaTotal=i;continue}
    if(ns.length){valor=ns[ns.length-1];moedaValor=null;linhaTotal=i;continue}
    if(linhas[i+1]&&!RUIDO.test(linhas[i+1])&&nums(linhas[i+1]).length&&!/[A-Za-zÀ-ÿ]{4,}/.test(linhas[i+1].replace(new RegExp(COMP_MARCA,'g'),''))){ns=nums(linhas[i+1]);valor=ns[ns.length-1];moedaValor=null;linhaTotal=i;continue}
    const prox=dinheiro.find(d=>d.i>i&&d.i<=i+40&&!RUIDO.test(linhas[d.i]));if(prox){valor=prox.v;moedaValor=prox.mo;linhaTotal=prox.i}}
  // 3) sem total: o maior valor com moeda; em último caso, o maior número com centavos
  if(valor==null){const ok=dinheiro.filter(d=>!RUIDO.test(linhas[d.i]));if(ok.length){const d=ok.reduce((a,b)=>b.v>a.v?b:a);valor=d.v;moedaValor=d.mo;linhaTotal=d.i}}
  if(valor==null){const todos=linhas.flatMap(l=>RUIDO.test(l)?[]:nums(l)).filter(v=>v%1!==0);if(todos.length)valor=Math.max(...todos)}
  // símbolo de moeda lido como algarismo ("₼10.00" vira "0110.00"): se o total termina com a soma dos itens, vale a soma
  if(valor!=null&&linhaTotal>0&&!moedaValor){const itens=linhas.slice(0,linhaTotal).filter(l=>!COMP_TOTAL.test(l)).map(l=>{const ns=nums(l);return ns.length?ns[ns.length-1]:0});
    const soma=Math.round(itens.reduce((a,b)=>a+b,0)*100)/100,cents=x=>String(Math.round(x*100));
    if(soma>0&&Math.abs(soma-valor)>0.005&&cents(valor).length>cents(soma).length&&cents(valor).endsWith(cents(soma)))valor=soma}
  // moeda: a do valor; se não houver, a mais citada, com peso para a linha do total
  let moeda=moedaValor;
  if(!moeda){const cont={};const conta=(txt,peso)=>{for(const[re,m]of COMP_MOEDA){re.lastIndex=0;const n=(txt.match(re)||[]).length;if(n)cont[m]=(cont[m]||0)+n*peso}};
    conta(t,1);if(linhaTotal>=0)conta(linhas[linhaTotal]+' '+(linhas[linhaTotal+1]||''),5);moeda=Object.keys(cont).sort((a,b)=>cont[b]-cont[a])[0]||null}
  // sem moeda legível: pela cidade ou país impressos no recibo
  if(!moeda){const LUGAR=[[/baku|bak[ıi]|azerbai|azərbaycan/i,'AZN'],[/tbilisi|tiflis|batumi|kutaisi|georgia|geórgia|sakartvelo|საქართველო/i,'GEL'],[/budapest|hungary|magyarorsz/i,'HUF'],
      [/marrakech|marrakesh|casablanca|fes|fès|rabat|tanger|morocco|maroc/i,'MAD'],[/istanbul|türkiye|turkey/i,'TRY'],[/brasil|brazil|SP|RJ|DF|cnpj/i,'BRL']];
    for(const[re,m]of LUGAR)if(re.test(t)){moeda=m;break}}
  // categoria: a mais citada no texto
  let cat=null,melhor=0;for(const[k,re]of COMP_CAT){const n=(t.match(new RegExp(re.source,'gi'))||[]).length;if(n>melhor){melhor=n;cat=k}}
  // data: numérica ou por extenso ("28 de outubro de 2026", "October 28, 2026", "2026. november 12."); hospedagem usa a entrada (check-in)
  const anoTexto=(t.match(/\b20[2-4]\d\b/)||[])[0];const ano=y=>!y?(anoTexto?+anoTexto:new Date().getFullYear()):(y<100?2000+y:y);
  const MES='('+Object.keys(COMP_MESES).sort((a,b)=>b.length-a.length).join('|')+')\\.?(?![a-zà-ÿ])';
  const hojeIso=hoje();
  const cands=[];const add=(pos,y,mo,d,fim,anoDado)=>{
    // sem ano escrito: se a data cairia no futuro, é do ano anterior (recibo de dezembro lido em janeiro)
    if(!anoDado&&y>=2000&&y+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0')>hojeIso)y--;
    if(y>=2000&&y<=2099&&mo>=1&&mo<=12&&d>=1&&d<=31&&d<=new Date(Date.UTC(y,mo,0)).getUTCDate())cands.push({pos,fim:fim||pos,y,mo,dia:d,anoDado:!!anoDado,d:y+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0')})};
  for(const m of t.matchAll(/(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})|(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/g)){
    if(m[1])add(m.index,+m[1],+m[2],+m[3],m.index+m[0].length,1);else{let d=+m[4],mo=+m[5];if(mo>12&&d<=12){const x=d;d=mo;mo=x}add(m.index,ano(+m[6]),mo,d,m.index+m[0].length,1)}}
  const tl=t.toLowerCase();
  for(const m of tl.matchAll(new RegExp('(?<![\\d.,])(\\d{1,2})(?:º|\\.)?\\s*(?:de\\s+)?'+MES+'(?:\\s*(?:de\\s+|,\\s*)?(\\d{4}))?','g')))add(m.index,ano(m[3]&&+m[3]),COMP_MESES[m[2]],+m[1],m.index+m[0].length,m[3]);
  for(const m of tl.matchAll(new RegExp(MES+'\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})','g')))add(m.index,+m[3],COMP_MESES[m[1]],+m[2],m.index+m[0].length,1);
  for(const m of tl.matchAll(new RegExp('(\\d{4})\\.?\\s*'+MES+'\\s*(\\d{1,2})','g')))add(m.index,+m[1],COMP_MESES[m[2]],+m[3],m.index+m[0].length,1);
  if(!cands.length){
    for(const m of tl.matchAll(new RegExp(MES+'\\s+(\\d{1,2})(?![\\d:.,]\\d|\\d)','g')))add(m.index,ano(),COMP_MESES[m[1]],+m[2],m.index+m[0].length,0);
    for(const m of tl.matchAll(new RegExp('(?:^|\\n)\\s*'+MES+'[^\\n]*\\n\\s*(\\d{1,2})(?![\\d:.,]\\d|\\d)','g')))add(m.index,ano(),COMP_MESES[m[1]],+m[2],m.index+m[0].length,0)}
  cands.sort((a,b)=>a.pos-b.pos);let data=cands.length?cands[0].d:null;
  // dia da semana impresso ao lado ("28 outubro, Quarta-feira") confere a data; se o OCR trocou o dia, ele é corrigido
  const SEM=[[/domingo|sunday|vasárnap/,0],[/segunda|monday|lunes|hétfő/,1],[/ter[çc]a|tuesday|martes|kedd/,2],[/quarta|wednesday|mi[ée]rcoles|szerda/,3],[/quinta|thursday|jueves|csütörtök/,4],[/sexta|friday|viernes|péntek/,5],[/s[áa]bado|saturday|szombat/,6]];
  const semana=c=>{const w=tl.slice(c.fim,c.fim+40);for(const[re,n]of SEM)if(re.test(w))return n;return null};
  const dow=c=>new Date(Date.UTC(c.y,c.mo-1,c.dia)).getUTCDay();
  const confere=c=>{const w=semana(c);if(w===null||w===dow(c))return c;
    const ult=new Date(Date.UTC(c.y,c.mo,0)).getUTCDate(),dg=String(c.dia),ok=[];
    for(let d=1;d<=ult;d++)if(new Date(Date.UTC(c.y,c.mo-1,d)).getUTCDay()===w&&(String(d).startsWith(dg)||String(d).endsWith(dg)))ok.push(d);
    return ok.length===1?{...c,dia:ok[0],d:c.y+'-'+String(c.mo).padStart(2,'0')+'-'+String(ok[0]).padStart(2,'0'),corrigida:true}:{...c,ruim:true,w}};
  const iso=dt=>dt.toISOString().slice(0,10);
  if(cat==='hospedagem'){const ci=tl.search(/check-?\s?in|entrada|chegada|arrival|érkezés|llegada|arrivée/);
    if(ci>=0){const perto=cands.filter(x=>x.pos>ci&&x.pos<ci+500).map(confere);const ent=perto[0],sai=perto[1];
      const nm=tl.match(/(?:di[áa]rias|noites|nights|éjszaka)\D{0,25}?(\d{1,2})\b|(\d{1,2})\s*(?:di[áa]rias|noites|nights|éjszaka)/);const noites=nm?+(nm[1]||nm[2]):null;
      if(ent&&!ent.ruim)data=ent.d;
      else if(sai&&!sai.ruim&&noites){const dt=new Date(Date.UTC(sai.y,sai.mo-1,sai.dia-noites));if(!ent||dt.getUTCDay()===ent.w)data=iso(dt)}
      else if(ent&&ent.ruim){const forte=cands.find(x=>x.anoDado&&x.mo===ent.mo&&new Date(Date.UTC(x.y,x.mo-1,x.dia)).getUTCDay()===ent.w);data=forte?forte.d:null}}}
  // data que não confere com o dia da semana impresso: melhor deixar em branco do que lançar errado
  if(data&&cat!=='hospedagem'){const c=cands.find(x=>x.d===data);if(c){const k=confere(c);data=k.ruim?null:k.d}}
  // estabelecimento: o nome do hotel, se for hospedagem; senão a primeira linha com palavras que não seja cabeçalho
  let desc='';
  if(cat==='hospedagem'){const h=t.match(/\b(Hotel|Hostel|Pousada|Riad|Aparthotel|Apartments?|Guest\s?house|Pension|Inn|Resort)\s+"([^"\n]{2,40})"/i)||t.match(/\b(Hotel|Hostel|Pousada|Riad|Aparthotel|Guest ?house|Pension|Resort) +((?:[A-ZÀ-Þ][\wÀ-ÿ'&-]* ?){1,4})/);
    if(h)desc=(h[1][0].toUpperCase()+h[1].slice(1).toLowerCase()+' '+h[2].trim().replace(/\s+[A-ZÀ-Þ]{4,}$/,'')).trim()}
  const CAB=/confirma|booking|reserva|c[óo]digo|\bpin\b|n[úu]mero|cnpj|cpf|nif|nipc|adószám|vöen|vat\s*(no|nr|id)|tax\s*id|nota\s*fiscal|cupom|receipt|recibo|invoice|fatura|factura|nyugta|számla|qəbz|documento|extrato|www\.|http|tel[:.]|fone|phone|rua\b|av\.|street|utca|address|endereço|^\W*$/i;
  // linha limpa: sem hora, sem mês ou dia soltos no começo, sem letras isoladas (lixo do OCR) nem marcadores
  const MES_INI=new RegExp('^'+MES,'i');
  const limpa=l=>{let x=l.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g,' ').replace(/[•·|*_~]+/g,' ').trim();
    for(let k=0;k<3;k++)x=x.replace(MES_INI,'').replace(/^\s*(?:\d{1,2}\b|[^\sA-Za-zÀ-ÿ\d]+|[A-Za-zÀ-ÿ]\b)\s*/,'').trim();
    return x.replace(/\s+[^\sA-Za-zÀ-ÿ\d]+$/,'').replace(/\s{2,}/g,' ').trim()};
  const APP=t.match(/\b(uber|bolt|yandex|careem|cabify|lyft|indrive|99pop|99\s?t[aá]xi)/i);
  if(!desc&&APP){const nomeApp=APP[1][0].toUpperCase()+APP[1].slice(1).toLowerCase();
    const RUIDO_APP=/reagendar|rebook|reschedul|recibo|receipt|ajuda|help|thanks|obrigad|viagem com|trip with|ride with|riding|dist[aâ]ncia|distance|\bkm\b|\bmin\b|total|tarifa|fare|pagamento|payment|cart[aã]o|card|motorista|driver|avalia|rate\b/i;
    const MES_EM=new RegExp('(?<![a-zà-ÿ])'+MES,'i');
    const destino=(linhas.map(l=>[l,limpa(l)]).find(([l,x])=>{const letras=(x.match(/[A-Za-zÀ-ÿ]/g)||[]).length;
      return letras>=4&&!/\d{4}/.test(l)&&!(MES_EM.test(l)&&/\d/.test(l))&&letras/x.length>.6&&!CAB.test(x)&&!RUIDO_APP.test(x)&&!new RegExp('^(?:'+APP[1]+')\\w*\\W*$','i').test(x)&&!dinheiro.some(d=>linhas[d.i].includes(x))})||[])[1];
    desc=(nomeApp+(destino?' '+destino:'')).slice(0,48)}
  if(!desc)for(const l of linhas.slice(0,8)){const x=limpa(l),letras=(x.match(/[A-Za-zÀ-ÿႠ-ჿЀ-ӿ]/g)||[]).length;if(letras>=3&&letras/x.length>.5&&!CAB.test(x)){desc=x.slice(0,48);break}}
  if(desc&&desc===desc.toUpperCase())desc=desc.toLowerCase().replace(/(^|\s)\S/g,c=>c.toUpperCase());
  return{valor:valor!=null?Math.round(valor*100):null,moeda,data,desc,cat}}

// junta as análises de leituras diferentes da mesma imagem (original e binarizada): valor, moeda, data e categoria
// por maioria (empate: a primeira leitura); a descrição fica com as palavras que se repetem, o que tira o lixo do OCR
function juntarAnalises(ls){ls=(ls||[]).filter(Boolean);if(ls.length<2)return ls[0]||{valor:null,moeda:null,data:null,desc:'',cat:null};
  const voto=k=>{const c=new Map();for(const a of ls)if(a[k]!=null&&a[k]!=='')c.set(a[k],(c.get(a[k])||0)+1);let m=null,n=0;for(const[v,q]of c)if(q>n){m=v;n=q}return m};
  const descs=ls.map(a=>a.desc||'').filter(Boolean);let desc=descs[0]||'';
  if(descs.length>1){const conta=w=>descs.filter(d=>normNome(d).split(' ').includes(normNome(w))).length;
    const base=descs.slice().sort((a,b)=>b.split(' ').length-a.split(' ').length)[0];const comuns=base.split(' ').filter(w=>normNome(w)&&conta(w)>=2);
    if(comuns.length)desc=comuns.join(' ')}
  return{valor:voto('valor'),moeda:voto('moeda'),data:voto('data'),desc,cat:voto('cat')}}

if(typeof module!=='undefined')module.exports={analisarComprovante,juntarAnalises,lerNumero,proporcional,calcularPartes,estadoContexto,analisarPrint,efetivo,lerSplitwise,juntarSplitwise,normNome};

/* ============================== assinatura dos lançamentos ============================== */
// se algo for lançado, alterado ou excluído depois da consolidação, ela muda
const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v);
// mesma conta do servidor (backend/src/Domain/Assinatura.php)
// os saldos convertidos são arredondados moeda a moeda; o centavo que sobra (a soma de todos tem de ser zero) vai para
// quem ficou mais longe do valor exato, assim o plano de pagamento bate com o saldo de cada um
function fecharCentavos(final,exato){const ks=Object.keys(final);let r=-ks.reduce((a,k)=>a+final[k],0);const aj={};
  const ord=ks.slice().sort((a,b)=>r>0?(exato[b]-final[b])-(exato[a]-final[a]):(exato[a]-final[a])-(exato[b]-final[b]));
  for(let i=0;r!==0&&ord.length;i++){const k=ord[i%ord.length],d=r>0?1:-1;final[k]+=d;aj[k]=(aj[k]||0)+d;r-=d}return aj}
// desde (fechamento, ms): acertos lançados depois dele são o pagamento do que foi apurado e não o desatualizam
const acertoPosterior=(r,desde)=>r.tipo==='pag'&&(r.criado||0)>desde;
function assinaturaDe(regs,desde){const txt=regs.filter(r=>!r.excluido&&!(desde!=null&&acertoPosterior(r,desde))).sort((a,b)=>a.id<b.id?-1:1).map(r=>{const{coments,...x}=r;return canon(x)}).join('|');
  let h=5381;for(let i=0;i<txt.length;i++)h=((h<<5)+h+txt.charCodeAt(i))>>>0;return txt.length+'-'+h.toString(36)}

/* ============================== possível duplicidade ============================== */
// Compara um lançamento novo com os que já existem (não excluídos, do mesmo grupo) e devolve os suspeitos, do mais forte
// ao mais fraco: [{r, nivel:'forte'|'possivel', motivo}]. Só olha o que o usuário já vê (D.regs), então não expõe nada novo.
const DUP_VAZIAS=new Set(['com','para','por','dos','das','the','and','and','uma','uns']);
function dupPalavras(s){return normNome(s).split(' ').filter(w=>w.length>2&&!DUP_VAZIAS.has(w))}
// fração das palavras da descrição mais curta que aparecem na outra (aceita erro de digitação: Tibilisi ~ Tbilisi)
function descParecida(a,b){const A=dupPalavras(a),B=dupPalavras(b);if(!A.length||!B.length)return 0;
  const na=normNome(a).match(/\d+/g),nb=normNome(b).match(/\d+/g);if(na&&nb&&na.join()!==nb.join())return 0; // "1/2" e "2/2" são partes diferentes
  const tol=w=>w.length>=6?2:w.length>=4?1:0,[cur,lon]=A.length<=B.length?[A,B]:[B,A];
  return cur.filter(w=>lon.some(v=>v===w||distancia(w,v)<=Math.min(tol(w),tol(v)))).length/cur.length}
const dupNDias=d=>{const n=Math.round(d);return n+(n===1?' dia':' dias')};
const dupDias=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/864e5;
const dupMesmas=(a,b)=>{const x=Object.keys(a||{}).sort(),y=Object.keys(b||{}).sort();return x.length>0&&x.join()===y.join()};
// mesmo valor: diferença de até 1 unidade da moeda ou 0,5% (ex.: 15.616 e 15.617 HUF)
const dupValorPerto=(a,b)=>Math.abs(a-b)<=Math.max(100,Math.round(Math.max(a,b)*0.005));
function suspeitasDuplicidade(novo,regs){
  const out=[];
  for(const r of regs||[]){
    if(!r||r.excluido||r.id===novo.id||(r.grupo||null)!==(novo.grupo||null)||!isFinite(r.valor))continue;
    const dias=dupDias(novo.data,r.data),mesmaMoeda=r.moeda===novo.moeda,perto=mesmaMoeda&&dupValorPerto(novo.valor,r.valor);
    let nivel=null,motivo='',outraMoeda=false;
    if(novo.tipo==='pag'){
      if(r.tipo==='pag'&&r.de===novo.de&&r.para===novo.para&&perto&&dias<=7){nivel='forte';motivo='Mesmo pagamento, entre as mesmas pessoas, com '+dupNDias(dias)+' de diferença.'}
    }else if(r.tipo==='desp'){
      const mp=dupMesmas(novo.pag,r.pag),mt=dupMesmas(novo.part,r.part),ds=descParecida(novo.desc,r.desc);
      if(perto&&mp&&mt&&dias<=60){nivel='forte';motivo='Mesmo valor, mesmo pagador e mesmas pessoas na divisão'+(dias>=1?' ('+dupNDias(dias)+' de diferença na data)':'')+'.'}
      else if(mesmaMoeda&&mp&&mt&&ds>=0.75&&Math.abs(novo.valor-r.valor)<=Math.max(novo.valor,r.valor)*0.05&&dias<=60){nivel='possivel';motivo='Descrição parecida, mesmo pagador e mesmas pessoas, com valor próximo ('+fmt(r.valor,r.moeda)+').'}
      else if(!mesmaMoeda&&mp&&mt&&ds>=0.75&&dias<=45){nivel='possivel';outraMoeda=true;motivo='Descrição parecida, mesmo pagador e mesmas pessoas, lançada em outra moeda ('+fmt(r.valor,r.moeda)+').'}
      else if(perto&&dias<=3&&(mp||ds>=0.5)){nivel='possivel';motivo='Mesmo valor '+(mp?'e mesmo pagador':'e descrição parecida')+(dias<1?' no mesmo dia':', com '+dupNDias(dias)+' de diferença')+'.'}
    }
    if(nivel)out.push({r,nivel,motivo,dias,outraMoeda});
  }
  return out.sort((a,b)=>(a.nivel===b.nivel?0:a.nivel==='forte'?-1:1)||a.dias-b.dias).slice(0,3);
}
// suspeita em outra moeda: com a cotação (1 unidade da moeda nova = taxa na moeda do outro), só fica se os valores
// convertidos ficarem a até 15% um do outro; sem cotação (null), fica, por precaução
function confereOutraMoeda(s,novo,taxa){return !s.outraMoeda||!(taxa>0)||Math.abs(novo.valor*taxa-s.r.valor)<=s.r.valor*0.15}
