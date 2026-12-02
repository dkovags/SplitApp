<?php
declare(strict_types=1);
// Texto das notificações agrupadas: php tests/notificacoes.php
require __DIR__ . '/../src/bootstrap.php';
use SplitApp\Application\NotificacaoService;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Push\WebPush;
use SplitApp\Repository\PessoaRepository;
use SplitApp\Repository\PushRepository;

$db = new class implements Database {
    public function query(string $sql, array $params = []): array { return []; }
    public function one(string $sql, array $params = []): ?array { return null; }
    public function execute(string $sql, array $params = []): void {}
    public function transaction(callable $fn): mixed { return $fn(); }
};
$s = new NotificacaoService(new PushRepository($db), new PessoaRepository($db), new WebPush(sys_get_temp_dir() . '/v.json', 'x'), 'dono@x', 'https://splitapp.kovags.com/');
$ok = 0; $f = 0; $c = function ($n, $v) use (&$ok, &$f) { $v ? $ok++ : $f++; echo ($v ? 'ok    ' : 'FALHOU') . " $n\n"; };
$um = $s->mensagem('g1', [['grupo' => 'Eurasia', 'texto' => 'Despesa adicionada: Taxi Marrakech (MAD 228,72) em Eurasia', 'por' => 'Ney Obilheiro']]);
echo json_encode($um, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
$c('um: título é o grupo', $um['titulo'] === 'Eurasia');
$c('um: quem e o quê, sem "em Eurasia"', $um['corpo'] === 'Ney Obilheiro: Despesa adicionada: Taxi Marrakech (MAD 228,72)');
$c('url do grupo', $um['url'] === 'https://splitapp.kovags.com/#/g/g1/despesas' && $um['tag'] === 'grupo-g1');
$itens = [];
foreach (['3.510', '3.910', '4.900', '8.315', '2.000', '1.000'] as $v) $itens[] = ['grupo' => 'Eurasia', 'texto' => "Despesa adicionada: Uber Budapest (HUF $v) em Eurasia", 'por' => 'Ney Obilheiro'];
$itens[] = ['grupo' => 'Eurasia', 'texto' => 'Excluído: Goulash', 'por' => 'Cristiano Gonçalves'];
$v = $s->mensagem('g1', $itens);
echo json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
$c('vários: título com a contagem e quem', $v['titulo'] === 'Eurasia: 7 alterações de Ney, Cristiano');
$c('vários: 4 linhas e "e mais 3"', substr_count($v['corpo'], "\n") === 4 && str_ends_with($v['corpo'], '…e mais 3'));
echo "$ok ok, $f falharam\n"; exit($f ? 1 : 0);
