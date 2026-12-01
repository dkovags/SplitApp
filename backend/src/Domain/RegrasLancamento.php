<?php
declare(strict_types=1);

namespace SplitApp\Domain;

/**
 * Regras de um lançamento, independentes de banco e de HTTP.
 * O documento segue o formato do app: desp (despesa), pag (acerto), saldo (saldo importado), conv (legado).
 */
final class RegrasLancamento
{
    public const TIPOS = ['desp', 'pag', 'saldo', 'conv'];
    public const RECORRENCIAS = ['semanal', 'mensal', 'anual'];

    public static function moedaValida(mixed $m): bool
    {
        return is_string($m) && preg_match('/^[A-Z]{3}$/', $m) === 1;
    }

    public static function dataValida(mixed $d): bool
    {
        if (!is_string($d) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $m)) return false;
        return checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
    }

    /** Pessoas citadas pelo lançamento (pagadores, participantes, de/para). @return list<string> */
    public static function envolvidos(array $r): array
    {
        $t = $r['tipo'] ?? '';
        if ($t === 'desp') {
            return array_values(array_unique(array_merge(
                array_keys(CalculadoraSaldos::mapa($r['pag'] ?? null)),
                array_keys(CalculadoraSaldos::mapa($r['part'] ?? null)))));
        }
        if ($t === 'pag' || $t === 'saldo') return [(string)$r['de'], (string)$r['para']];
        return [];
    }

    /**
     * Valida o documento novo (e a transição a partir do antigo, se houver).
     * @param list<string>|null $membros membros do grupo do lançamento (null = sem grupo)
     * @param list<string> $pessoasExistentes ids de pessoas cadastradas
     * @param string|null $moedaGrupo moeda do grupo, para a conversão
     * @throws ErroValidacao
     */
    public static function validar(array $r, ?array $antigo, ?array $membros, array $pessoasExistentes, ?string $moedaGrupo): void
    {
        $tipo = $r['tipo'] ?? null;
        if (!in_array($tipo, self::TIPOS, true)) throw new ErroValidacao('Tipo de lançamento inválido.');
        if ($antigo && $antigo['tipo'] !== $tipo) throw new ErroValidacao('O tipo do lançamento não pode mudar.');
        if (!$antigo && $tipo === 'conv') throw new ErroValidacao('A conversão de saldos foi descontinuada; use a consolidação do grupo.');
        if (isset($r['data']) && !self::dataValida($r['data'])) throw new ErroValidacao('Data inválida.');
        if (isset($r['rep']) && !in_array($r['rep'], self::RECORRENCIAS, true)) throw new ErroValidacao('Recorrência inválida.');
        if (isset($r['repProx']) && !self::dataValida($r['repProx'])) throw new ErroValidacao('Próxima data da recorrência inválida.');

        if ($tipo === 'conv') {
            if (!self::moedaValida($r['de'] ?? null) || !self::moedaValida($r['para'] ?? null)) throw new ErroValidacao('Moedas da conversão inválidas.');
            if (!is_numeric($r['taxa'] ?? null) || $r['taxa'] <= 0) throw new ErroValidacao('Taxa da conversão inválida.');
            return;
        }

        if (!self::moedaValida($r['moeda'] ?? null)) throw new ErroValidacao('Moeda inválida.');
        if (!is_int($r['valor'] ?? null) || $r['valor'] <= 0) throw new ErroValidacao('Informe o valor (em centavos, maior que zero).');
        $valor = $r['valor'];

        if ($tipo === 'desp') {
            if (trim((string)($r['desc'] ?? '')) === '') throw new ErroValidacao('Informe a descrição.');
            foreach (['pag' => 'pagamentos', 'part' => 'partes'] as $campo => $nome) {
                $m = $r[$campo] ?? null;
                if (!is_object($m)) throw new ErroValidacao("Despesa sem $nome.");
                foreach (get_object_vars($m) as $v) if (!is_int($v)) throw new ErroValidacao("Valores de $nome devem ser centavos inteiros.");
                if (array_sum(get_object_vars($m)) !== $valor) throw new ErroValidacao(ucfirst($nome) . ' não somam o valor da despesa.');
            }
            foreach (get_object_vars($r['pag']) as $v) if ($v < 0) throw new ErroValidacao('Pagamento negativo.');
            if (isset($r['div']) && is_object($r['div'])) {
                $partes = Divisao::calcularPartes($valor, $r['div']);
                $part = CalculadoraSaldos::mapa($r['part']);
                ksort($partes);
                ksort($part);
                if ($partes !== $part) throw new ErroValidacao('As partes não conferem com o modo de divisão.');
            }
            if (isset($r['conv'])) {
                $c = $r['conv'];
                if (!is_object($c) || !self::moedaValida($c->para ?? null) || !is_numeric($c->taxa ?? null) || $c->taxa <= 0)
                    throw new ErroValidacao('Conversão inválida.');
                if (isset($c->total) && (!is_int($c->total) || $c->total <= 0)) throw new ErroValidacao('Total convertido inválido.');
                $novaConv = !$antigo || !isset($antigo['conv']) || Assinatura::canon($antigo['conv']) !== Assinatura::canon($c);
                if ($novaConv && $moedaGrupo !== null && $c->para !== $moedaGrupo)
                    throw new ErroValidacao('A conversão deve ser para a moeda do grupo (' . $moedaGrupo . ').');
            }
        } else {
            if (!is_string($r['de'] ?? null) || !is_string($r['para'] ?? null) || $r['de'] === '' || $r['para'] === '')
                throw new ErroValidacao('Informe quem paga e quem recebe.');
            if ($r['de'] === $r['para']) throw new ErroValidacao('Escolha duas pessoas diferentes.');
        }

        // pessoas: só se exige cadastro e participação no grupo quando o lançamento é novo ou muda de gente
        $env = self::envolvidos($r);
        $mudouGente = !$antigo || self::envolvidos($antigo) != $env || ($antigo['grupo'] ?? null) !== ($r['grupo'] ?? null);
        if ($mudouGente) {
            foreach ($env as $p) {
                if (!in_array($p, $pessoasExistentes, true)) throw new ErroValidacao('Pessoa não cadastrada no lançamento.');
                if ($membros !== null && !in_array($p, $membros, true)) throw new ErroValidacao('Todos os envolvidos precisam ser membros do grupo.');
            }
        }
    }
}
