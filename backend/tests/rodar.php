<?php
declare(strict_types=1);

// Testes da API sem dependências: php tests/rodar.php
// Cobrem o domínio (paridade com o navegador), as regras de lançamento, o roteador e a montagem do JSON.
require __DIR__ . '/../src/bootstrap.php';

use SplitApp\Domain\Assinatura;
use SplitApp\Domain\CalculadoraSaldos;
use SplitApp\Domain\Divisao;
use SplitApp\Domain\ErroValidacao;
use SplitApp\Domain\RegrasLancamento;
use SplitApp\Http\HttpException;
use SplitApp\Http\Request;
use SplitApp\Http\Router;
use SplitApp\Infra\Db\Json;
use SplitApp\Infra\Db\Valores;

$falhas = 0;
$total = 0;
function confere(bool $ok, string $nome, string $detalhe = ''): void
{
    global $falhas, $total;
    $total++;
    if (!$ok) {
        $falhas++;
        echo "FALHOU: $nome" . ($detalhe ? "\n  $detalhe" : '') . "\n";
    }
}
function igual(mixed $a, mixed $b, string $nome): void
{
    confere($a === $b, $nome, 'esperado ' . json_encode($b, JSON_UNESCAPED_UNICODE) . "\n  obtido   " . json_encode($a, JSON_UNESCAPED_UNICODE));
}
function lanca(callable $fn, string $classe, string $nome): void
{
    try {
        $fn();
        confere(false, $nome, "esperava $classe");
    } catch (\Throwable $e) {
        confere($e instanceof $classe, $nome, get_class($e) . ': ' . $e->getMessage());
    }
}

// ------------------------------------------------------------------ números como o JS escreve
foreach ([[3.0, '3'], [0.1, '0.1'], [1e-7, '1e-7'], [0.000001, '0.000001'], [1.5e21, '1.5e+21'], [1e21, '1e+21'],
             [123456789012345680000.0, '123456789012345680000'], [-2.5, '-2.5'], [5.4321, '5.4321'],
             [3.3828830954516755, '3.3828830954516755'], [0.039740000000000004, '0.039740000000000004'], [42, '42']] as [$n, $s]) {
    igual(Json::numero($n), $s, "Json::numero($s)");
}

// ------------------------------------------------------------------ divisão
igual(Divisao::igual(100, ['a', 'b', 'c']), ['a' => 34, 'b' => 33, 'c' => 33], 'igual 100/3');
igual(Divisao::proporcional(10, ['a' => 1, 'b' => 0, 'c' => 2]), ['a' => 3, 'c' => 7], 'proporcional ignora peso zero');
igual(Divisao::arredondar(-2.5), -2, 'arredonda como Math.round');
lanca(fn() => Divisao::calcularPartes(100, Json::decodificar('{"modo":"pct","e":{"pct":{"a":50,"b":40}}}')), ErroValidacao::class, 'pct que não soma 100');

// ------------------------------------------------------------------ paridade com o navegador (fixtures geradas pelo JS)
$fx = Json::decodificar(file_get_contents(__DIR__ . '/fixtures/paridade.json'));
$paraArray = fn($regs) => array_map(fn($r) => get_object_vars($r), $regs);
foreach ($fx->divisoes as $i => $c) {
    try {
        $p = Divisao::calcularPartes($c->total, $c->div);
        confere(!$c->erro, "divisão $i deveria falhar");
        if (!$c->erro) {
            $esperado = CalculadoraSaldos::mapa($c->partes);
            ksort($esperado);
            ksort($p);
            igual($p, $esperado, "divisão $i ({$c->div->modo})");
        }
    } catch (ErroValidacao) {
        confere($c->erro, "divisão $i não deveria falhar");
    }
}
foreach ($fx->contextos as $i => $c) {
    $regs = $paraArray($c->regs);
    $s = CalculadoraSaldos::calcular($regs, $c->simplificar);
    $liqEsperado = json_decode(json_encode($c->liq), true);
    igual($s['liq'], $liqEsperado, "saldos $i: líquido por pessoa");
    igual($s['rel'], json_decode(json_encode($c->rel), true), "saldos $i: quem deve a quem" . ($c->simplificar ? ' (simplificado)' : ''));
    igual(Assinatura::doGrupo($regs), $c->assinatura, "assinatura $i");
}

// ------------------------------------------------------------------ regras de lançamento
$desp = fn(array $mudar = []) => array_merge([
    'id' => 'x1', 'tipo' => 'desp', 'grupo' => 'g', 'data' => '2026-11-30', 'desc' => 'Jantar', 'moeda' => 'BRL', 'valor' => 1000,
    'pag' => (object)['a' => 1000], 'part' => (object)['a' => 334, 'b' => 333, 'c' => 333],
    'div' => Json::decodificar('{"modo":"igual","e":{"ids":["a","b","c"]}}'), 'coments' => [],
], $mudar);
$ok = function (array $r, ?array $antigo = null) {
    RegrasLancamento::validar($r, $antigo, ['a', 'b', 'c'], ['a', 'b', 'c'], 'BRL');
    return true;
};
confere($ok($desp()), 'despesa válida');
lanca(fn() => $ok($desp(['valor' => 999])), ErroValidacao::class, 'pagamentos que não somam o valor');
lanca(fn() => $ok($desp(['part' => (object)['a' => 500, 'b' => 500]])), ErroValidacao::class, 'partes que não conferem com a divisão');
lanca(fn() => $ok($desp(['moeda' => 'real'])), ErroValidacao::class, 'moeda inválida');
lanca(fn() => $ok($desp(['data' => '2026-02-30'])), ErroValidacao::class, 'data inexistente');
lanca(fn() => $ok($desp(['pag' => (object)['z' => 1000]])), ErroValidacao::class, 'pagador fora do grupo');
lanca(fn() => $ok($desp(['tipo' => 'pag', 'de' => 'a', 'para' => 'a'])), ErroValidacao::class, 'acerto para si mesmo');
lanca(fn() => $ok(['id' => 'c', 'tipo' => 'conv', 'de' => 'USD', 'para' => 'BRL', 'taxa' => 5]), ErroValidacao::class, 'conversão nova (descontinuada)');
lanca(fn() => $ok($desp(['tipo' => 'pag', 'de' => 'a', 'para' => 'b']), $desp()), ErroValidacao::class, 'tipo não muda');
lanca(fn() => $ok($desp(['conv' => (object)['para' => 'USD', 'taxa' => 0.2, 'total' => 200]])), ErroValidacao::class, 'conversão para moeda que não é a do grupo');
confere($ok($desp(['conv' => (object)['para' => 'BRL', 'taxa' => 1.1, 'total' => 1100]])), 'conversão para a moeda do grupo');
igual(RegrasLancamento::envolvidos($desp()), ['a', 'b', 'c'], 'envolvidos da despesa');

// ------------------------------------------------------------------ roteador e utilitários
$rt = new Router();
$rt->add('PUT', '/lancamentos/{id}', fn() => 'ok');
$req = fn($m, $c) => new Request($m, $c, [], [], [], '');
[, , $p] = $rt->resolver($req('PUT', '/lancamentos/mx3abc'));
igual($p, ['id' => 'mx3abc'], 'rota com parâmetro');
lanca(fn() => $rt->resolver($req('GET', '/lancamentos/mx3abc')), HttpException::class, 'método errado → 405');
lanca(fn() => $rt->resolver($req('PUT', '/lancamentos/a/b')), HttpException::class, 'rota inexistente → 404');
igual(Valores::numerarMarcadores("select ? , '?' , ?"), "select $1 , '?' , $2", 'marcadores para o driver HTTP');
igual(Valores::param(false), 'f', 'booleano como texto');
igual(Assinatura::canon(['b' => 1, 'a' => [(object)[], []], 'c' => 'ç"']), '{"a":[{},[]],"b":1,"c":"ç\""}', 'canon distingue {} e [] e ordena chaves');

echo ($falhas ? "\n$falhas de $total verificações falharam.\n" : "$total verificações, todas OK.\n");
exit($falhas ? 1 : 0);
