<?php
declare(strict_types=1);
// Grupo fechado: php tests/grupo_fechado.php
require __DIR__ . '/../src/bootstrap.php';
use SplitApp\Application\LancamentoService as L;
use SplitApp\Domain\Assinatura;
use SplitApp\Http\HttpException;
use SplitApp\Domain\ErroValidacao;

$ok = 0; $f = 0; $c = function ($n, $v) use (&$ok, &$f) { $v ? $ok++ : $f++; echo ($v ? 'ok    ' : 'FALHOU') . " $n\n"; };
$em = 1000;
$d1 = ['id' => 'd1', 'tipo' => 'desp', 'grupo' => 'g', 'data' => '2026-11-01', 'moeda' => 'EUR', 'valor' => 1000, 'desc' => 'Jantar', 'pag' => (object)['eu' => 1000], 'part' => (object)['eu' => 500, 'a' => 500], 'criado' => 10, 'alterado' => 10, 'coments' => []];
$p1 = ['id' => 'p1', 'tipo' => 'pag', 'grupo' => 'g', 'data' => '2026-11-02', 'moeda' => 'BRL', 'valor' => 300, 'de' => 'a', 'para' => 'eu', 'criado' => 20, 'alterado' => 20, 'coments' => []];
$regs = [$d1, $p1];
$g = ['id' => 'g', 'nome' => 'Eurasia', 'consolidacao' => ['em' => $em, 'moeda' => 'BRL', 'assinatura' => Assinatura::doGrupo($regs)]];
$dg = function () use (&$regs) { return $regs; };
$tenta = function (array $doc, ?array $antigo) use ($g, $dg) { try { L::conferirFechado($g, $doc, $antigo, $dg); return ['ok', $doc]; } catch (HttpException $e) { return ['proibido', $e->getMessage()]; } catch (ErroValidacao $e) { return ['invalido', $e->getMessage()]; } };

$novo = ['id' => 'p2', 'tipo' => 'pag', 'grupo' => 'g', 'moeda' => 'BRL', 'valor' => 200, 'de' => 'a', 'para' => 'eu', 'criado' => 2000, 'alterado' => 2000];
$c('acerto novo na moeda do fechamento passa', $tenta($novo, null)[0] === 'ok');
$c('acerto em outra moeda é recusado', $tenta(['moeda' => 'EUR'] + $novo, null)[0] === 'invalido');
$c('acerto com conversão é recusado', $tenta($novo + ['conv' => (object)['taxa' => 6]], null)[0] === 'invalido');
$c('despesa nova é recusada', $tenta(['id' => 'd9', 'tipo' => 'desp', 'grupo' => 'g', 'criado' => 2000] + $d1, null)[0] === 'proibido');
$c('editar despesa antiga é recusado', $tenta(['valor' => 999] + $d1, $d1)[0] === 'proibido');
$c('excluir despesa antiga é recusado', $tenta(['excluido' => true] + $d1, $d1)[0] === 'proibido');
$c('acerto anterior ao fechamento não muda', $tenta(['valor' => 1] + $p1, $p1)[0] === 'proibido');
$com = $d1; $com['coments'] = [(object)['txt' => 'oi']]; $com['alterado'] = 5000;
$r = $tenta($com, $d1);
$c('comentário passa e não muda a data de alteração', $r[0] === 'ok' && $r[1]['alterado'] === 10);
$regs[] = $novo + ['coments' => []];
$c('o acerto posterior não desatualiza o fechamento', Assinatura::doGrupo($regs, $em) === $g['consolidacao']['assinatura'] && Assinatura::doGrupo($regs) !== $g['consolidacao']['assinatura']);
$c('editar acerto posterior passa', $tenta(['valor' => 250] + $novo, $novo)[0] === 'ok');
$c('excluir acerto posterior passa', $tenta(['excluido' => true] + $novo, $novo)[0] === 'ok');
$c('tirar acerto posterior do grupo é recusado', $tenta(['grupo' => null] + $novo, $novo)[0] === 'proibido');
$c('mover despesa de outro grupo para cá é recusado', $tenta(['grupo' => 'g'] + ['id' => 'x', 'grupo' => 'outro'] + $d1, ['id' => 'x', 'grupo' => 'outro'] + $d1)[0] === 'proibido');
$c('grupo sem fechamento: livre', (function () use ($d1) { $doc = $d1; L::conferirFechado(['id' => 'g', 'nome' => 'x'], $doc, null, fn() => []); return true; })());
echo "$ok ok, $f falharam\n"; exit($f ? 1 : 0);
