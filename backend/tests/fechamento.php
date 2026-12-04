<?php
declare(strict_types=1);
// Relatório de fechamento por e-mail: php tests/fechamento.php  (grava /tmp/fechamento-*.html para conferir)
require __DIR__ . '/../src/bootstrap.php';
use SplitApp\Application\FechamentoService;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Email\Correio;
use SplitApp\Repository\PessoaRepository;

$P = ['eu' => ['Diego', '', 'diego-pix'], 'a' => ['Ana', 'ana@x.com', 'ana-pix'], 'b' => ['Bruno', 'bruno@x.com', ''], 'c' => ['Carla', '', '']];
$db = new class($P) implements Database {
    public function __construct(private array $P) {}
    public function query(string $sql, array $params = []): array { return []; }
    public function one(string $sql, array $params = []): ?array { $x = $this->P[$params[0]] ?? null;
        return $x ? ['id' => $params[0], 'nome' => $x[0], 'email' => $x[1], 'pix' => $x[2], 'criado_por' => null, 'extra' => '{}', 'usuario_id' => null] : null; }
    public function execute(string $sql, array $params = []): void {}
    public function transaction(callable $fn): mixed { return $fn(); }
};
$enviados = [];
$correio = new class($enviados) implements Correio {
    public function __construct(public array &$caixa) {}
    public function enviar(string $para, string $assunto, string $html, string $texto, ?string $responderPara = null, array $anexos = []): bool { $this->caixa[] = compact("para", "assunto", "html", "texto", "responderPara", "anexos"); return $para !== 'bruno@x.com' || true; }
};
$s = new FechamentoService($correio, new PessoaRepository($db), 'dono@x.com', 'https://splitapp.kovags.com/');
$ok = 0; $f = 0; $c = function ($n, $v) use (&$ok, &$f) { $v ? $ok++ : $f++; echo ($v ? 'ok    ' : 'FALHOU') . " $n\n"; };

// Diego pagou 400 BRL por todos; Ana pagou 100 EUR por todos (câmbio 6,00 → 600 BRL); 4 pessoas → 250 BRL cada
$regs = [
    ['id' => 'r1', 'tipo' => 'desp', 'data' => '2026-11-01', 'moeda' => 'BRL', 'valor' => 40000, 'pag' => ['eu' => 40000], 'part' => ['eu' => 10000, 'a' => 10000, 'b' => 10000, 'c' => 10000]],
    ['id' => 'r2', 'tipo' => 'desp', 'data' => '2026-11-02', 'moeda' => 'EUR', 'valor' => 10000, 'pag' => ['a' => 10000], 'part' => ['eu' => 2500, 'a' => 2500, 'b' => 2500, 'c' => 2500]],
];
$g = ['id' => 'g1', 'nome' => 'Viagem', 'membros' => ['eu', 'a', 'b', 'c'], 'simplificar' => false];
$cons = ['em' => 1796000000000, 'por' => ['nome' => 'Diego', 'email' => 'dono@x.com'], 'moeda' => 'BRL', 'lancamentos' => 2,
    'cambio' => (object)['EUR' => (object)['vet' => 6.0, 'comercial' => 5.76, 'tarifaPct' => 0.04, 'fonte' => 'Wise']]];
$r = $s->montar($g, $regs, $cons);
echo json_encode(['final' => $r['final'], 'plano' => $r['plano']]), "\n";
$c('saldos convertidos', $r['final'] === ['eu' => 15000, 'a' => 35000, 'b' => -25000, 'c' => -25000]);
$c('soma zero', array_sum($r['final']) === 0);
$c('plano: maior devedor ao maior credor', $r['plano'][0] === ['de' => 'b', 'para' => 'a', 'valor' => 25000]);
$c('plano fecha tudo', count($r['plano']) === 3 && array_sum(array_column($r['plano'], 'valor')) === 50000);

$out = $s->enviar($g, $regs, $cons, 'dono@x.com');
$cx = $correio->caixa;
$c('envia a quem tem e-mail (o dono usa o e-mail do administrador)', $out['enviados'] === 3 && count($cx) === 3 && $out['sem_email'] === ['Carla']);
$porPara = array_column($cx, null, 'para');
$c('assunto de quem paga', $porPara['bruno@x.com']['assunto'] === 'Fechamento de Viagem: você paga R$ 250,00');
$c('assunto de quem recebe', $porPara['ana@x.com']['assunto'] === 'Fechamento de Viagem: você recebe R$ 350,00');
$c('quem paga vê o Pix de quem recebe', str_contains($porPara['bruno@x.com']['texto'], 'R$ 250,00 a Ana (Pix: ana-pix)'));
$c('câmbio congelado no HTML', str_contains($porPara['ana@x.com']['html'], 'Câmbio congelado') && str_contains($porPara['ana@x.com']['html'], '6,0000'));
$c('link do grupo', str_contains($porPara['dono@x.com']['html'], 'https://splitapp.kovags.com/#/g/g1/saldos'));
$c('responder para quem consolidou', $porPara['ana@x.com']['responderPara'] === 'dono@x.com');
$c('hora de São Paulo', str_contains($porPara['ana@x.com']['texto'], '2026'));
$c('escapa HTML', !str_contains($s->mensagem(array_merge($r, ['grupo' => '<b>x</b>']), 'a')[1], '<b>x</b>'));
// registro gravado na consolidação: depois de mudar os lançamentos, o fechamento continua com os valores da época
$reg = json_decode(json_encode($s->registro($g, $regs, $cons)));
$c('registro sem e-mails', !str_contains(json_encode($reg), '@'));
$regs2 = [$regs[0]];
$r2 = $s->montar($g, $regs2, $cons + ['fechamento' => $reg]);
$c('fechamento congelado ignora lançamentos novos', $r2['final'] === $r['final'] && $r2['plano'] === $r['plano']);
$c('e-mail atual lido na hora do envio', $r2['pessoas']['a']['email'] === 'ana@x.com');
$sem = new FechamentoService(null, new PessoaRepository($db), 'dono@x.com', 'https://splitapp.kovags.com/');
$c('sem correio, não envia', $sem->enviar($g, $regs, $cons, null) === null);
// pagamentos depois do fechamento: o e-mail desconta e mostra o que ainda falta
$regsP = [...$regs, ['id' => 'p9', 'tipo' => 'pag', 'grupo' => 'g1', 'data' => '2026-12-02', 'moeda' => 'BRL', 'valor' => 25000, 'de' => 'b', 'para' => 'a', 'criado' => $cons['em'] + 5]];
$rp = $s->montar($g, $regsP, $cons);
$c('fechamento da época não muda', $rp['final'] === $r['final']);
$c('Bruno quitou', ($rp['restante']['b'] ?? 0) === 0 && !array_filter($rp['planoRestante'], fn($x) => $x['de'] === 'b'));
[$asB, , $txB] = $s->mensagem($rp, 'b');
$c('assunto de quem já pagou', $asB === 'Fechamento de Viagem: você está quite');
$c('lista o pagamento feito', str_contains($txB, 'Pagamentos feitos depois do fechamento') && str_contains($txB, '02/12/2026 Bruno → Ana: R$ 250,00'));
[$asA] = $s->mensagem($rp, 'a');
$c('quem recebe vê só o que falta', $asA === 'Fechamento de Viagem: você recebe R$ 100,00');
$c('PDF anexado ao e-mail', ($cx[0]['anexos'][0]['tipo'] ?? '') === 'application/pdf' && str_starts_with($cx[0]['anexos'][0]['dados'], '%PDF-1.4') && str_ends_with($cx[0]['anexos'][0]['dados'], "%%EOF\n") && $cx[0]['anexos'][0]['nome'] === 'fechamento-viagem.pdf');
$c('PDF com pagamentos posteriores', str_starts_with($s->pdf($rp), '%PDF'));
// lembrete semanal: só para quem tem valor em aberto, com aviso e o PDF
$correio->caixa = [];
$rl = $s->enviar($g, $regsP, $cons, null, $rp, array_map('strval', array_keys(array_filter($rp['restante']))), true);
$paras = array_column($correio->caixa, 'para');
$c('lembrete só a quem tem valor em aberto', $rl['enviados'] === 2 && in_array('ana@x.com', $paras, true) && in_array('dono@x.com', $paras, true) && !in_array('bruno@x.com', $paras, true));
$c('assunto e aviso do lembrete', str_starts_with($correio->caixa[0]['assunto'], 'Lembrete: fechamento de Viagem:') && str_contains($correio->caixa[0]['texto'], 'Lembrete semanal'));
$c('lembrete leva o PDF', !empty($correio->caixa[0]['anexos']));
foreach ($cx as $i => $m) file_put_contents("/tmp/fechamento-$i.html", $m['html']);
echo $porPara['bruno@x.com']['texto'];
echo "$ok ok, $f falharam\n"; exit($f ? 1 : 0);
