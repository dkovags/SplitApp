// Gera tests/fixtures/paridade.json: casos sintéticos calculados pelo código do navegador (assets/js/dominio.js).
// O teste PHP (tests/rodar.php) confere que o servidor chega ao mesmo resultado, centavo por centavo.
// uso: node backend/tests/gerar_paridade.mjs   (rode de novo se mudar a regra nos dois lados)
import fs from 'fs'; import vm from 'vm'; import path from 'path'; import { fileURLToPath } from 'url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
const ctx = vm.createContext({ Intl, console });
vm.runInContext(fs.readFileSync(path.join(aqui, '../../assets/js/dominio.js'), 'utf8') +
  ';globalThis.__d={calcularPartes,estadoContexto,assinaturaDe,proporcional};', ctx);
const { calcularPartes, estadoContexto, assinaturaDe, proporcional } = ctx.__d;

let semente = 20261201; const rnd = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1)); const um = a => a[int(0, a.length - 1)];
const PESSOAS = ['eu', 'mx2a', 'mx2b', 'mx2c', 'mx2d', 'mx2e'], MOEDAS = ['BRL', 'USD', 'EUR', 'GEL', 'HUF'];
const sub = () => { const p = PESSOAS.filter(() => rnd() < .6); return p.length ? p : [um(PESSOAS)] };

function divisao(total, ids) {
  const modo = um(['igual', 'igual', 'exato', 'pct', 'cotas', 'ajuste']);
  if (modo === 'igual') return { modo, e: { ids } };
  if (modo === 'exato') { const vals = {}; let r = total; ids.forEach((k, i) => { const v = i === ids.length - 1 ? r : int(0, r); vals[k] = v; r -= v }); return { modo, e: { vals } } }
  if (modo === 'pct') { const pct = {}; let r = 100; ids.forEach((k, i) => { const v = i === ids.length - 1 ? +r.toFixed(3) : +(rnd() * r).toFixed(2); pct[k] = v; r -= v }); return { modo, e: { pct } } }
  if (modo === 'cotas') return { modo, e: { cotas: Object.fromEntries(ids.map(k => [k, um([1, 1, 2, 0.5, 3])])) } };
  const aj = Object.fromEntries(ids.filter(() => rnd() < .4).map(k => [k, int(0, Math.floor(total / (ids.length * 2)))])); return { modo, e: { ids, aj } };
}
function lancamento(i, dia) {
  const t = um(['desp', 'desp', 'desp', 'pag', 'saldo', 'conv']), id = 'mx' + (1000 + i).toString(36) + um(['a', 'b', 'c']);
  const base = { id, tipo: t, grupo: 'g1', data: '2026-' + String(int(1, 12)).padStart(2, '0') + '-' + String(dia).padStart(2, '0'), criado: 1796000000000 + i * 1000, coments: rnd() < .3 ? [{ txt: 'ok', em: 1 }] : [] };
  if (rnd() < .1) base.excluido = true;
  if (t === 'desp') {
    const valor = int(1, 500000), moeda = um(MOEDAS), ids = sub(), div = divisao(valor, ids);
    const p = calcularPartes(valor, div); if (p.erro) return null;
    const pg = sub(), pag = proporcional(valor, Object.fromEntries(pg.map(k => [k, int(1, 5)])));
    const r = Object.assign(base, { desc: um(['Hotel', 'Jantar', 'Táxi “aeroporto”', 'Mercado – feira', 'Ingresso\tshow']), cat: 'geral', nota: '', moeda, valor, pag, part: p.partes, div });
    if (rnd() < .25) { const taxa = +(rnd() * 6).toFixed(8) + 0.01; r.conv = { para: 'BRL', taxa, total: Math.round(valor * taxa), com: taxa * .96, pct: 0.0397, origem: 'Wise', em: 1796000000000 } }
    return r;
  }
  if (t === 'pag' || t === 'saldo') {
    const [de, para] = [um(PESSOAS), um(PESSOAS)]; if (de === para) return null;
    const r = Object.assign(base, { de, para, valor: int(1, 300000), moeda: um(MOEDAS), nota: '' });
    if (t === 'pag' && rnd() < .2) r.conv = { para: 'BRL', taxa: 5.4321 };
    if (t === 'saldo') { r.origem = 'Splitwise'; r.lote = 'lote1' }
    return r;
  }
  return Object.assign(base, { de: um(MOEDAS), para: 'BRL', taxa: +(rnd() * 6).toFixed(6) + 0.001, origem: 'Wise', detalhe: 'teste' });
}
const contextos = [];
for (let c = 0; c < 40; c++) {
  const regs = []; const n = int(1, 35);
  for (let i = 0; i < n; i++) { const r = lancamento(c * 100 + i, int(1, 28)); if (r) regs.push(r) }
  for (const simplificar of [true, false]) {
    const s = estadoContexto(regs, simplificar);
    contextos.push({ regs, simplificar, liq: s.liq, rel: s.rel, assinatura: assinaturaDe(regs) });
  }
}
const divisoes = [];
for (let i = 0; i < 300; i++) {
  const total = int(1, 1000000), ids = sub(), div = divisao(total, ids);
  if (rnd() < .1 && div.e.pct) { const k = Object.keys(div.e.pct)[0]; div.e.pct[k] += 1 }
  const r = calcularPartes(total, div); divisoes.push({ total, div, partes: r.partes || null, erro: !!r.erro });
}
fs.writeFileSync(path.join(aqui, 'fixtures/paridade.json'), JSON.stringify({ contextos, divisoes }));
console.log(contextos.length + ' contextos, ' + divisoes.length + ' divisões');
