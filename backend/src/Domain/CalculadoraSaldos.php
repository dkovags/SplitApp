<?php
declare(strict_types=1);

namespace SplitApp\Domain;

/**
 * Saldos de um contexto (um grupo, ou os lançamentos sem grupo). Porte fiel do estadoContexto do app:
 * dívidas acumuladas por par e por moeda, saldo líquido por pessoa e a lista de quem deve a quem
 * (com ou sem simplificação).
 *
 * Os lançamentos chegam no formato de documento do app (array com pag/part/conv como objetos).
 */
final class CalculadoraSaldos
{
    /** @var array<string, array<string,int>> chave "a|b" (a<b): valor positivo = a deve a b */
    private array $pares = [];

    /**
     * @param list<array> $lancamentos
     * @return array{liq: array<string, array<string,int>>, rel: list<array{de:string,para:string,valor:int,moeda:string}>}
     */
    public static function calcular(array $lancamentos, bool $simplificar): array
    {
        $c = new self();
        $ord = array_values(array_filter($lancamentos, fn($r) => empty($r['excluido'])));
        usort($ord, fn($a, $b) => strcmp((string)($a['data'] ?? ''), (string)($b['data'] ?? ''))
            ?: (($a['criado'] ?? 0) <=> ($b['criado'] ?? 0)));
        foreach ($ord as $r) {
            switch ($r['tipo'] ?? '') {
                case 'desp':
                    $c->aplicarDespesa($r);
                    break;
                case 'pag':
                    $e = self::efetivo($r);
                    $c->somaPar((string)$r['para'], (string)$r['de'], $e['moeda'], $e['valor']);
                    break;
                case 'saldo':
                    $c->somaPar((string)$r['de'], (string)$r['para'], (string)$r['moeda'], (int)$r['valor']);
                    break;
                case 'conv':
                    $c->converter((string)$r['de'], (string)$r['para'], (float)$r['taxa']);
                    break;
            }
        }
        return $c->resultado($simplificar);
    }

    /** @return array<string,int> */
    public static function mapa(mixed $v): array
    {
        if (is_object($v)) $v = get_object_vars($v);
        if (!is_array($v)) return [];
        $o = [];
        foreach ($v as $k => $x) $o[(string)$k] = (int)$x;
        return $o;
    }

    /** Valores do lançamento na moeda em que entra nos saldos (convertida, se houve conversão). */
    public static function efetivo(array $r): array
    {
        $conv = isset($r['conv']) && is_object($r['conv']) ? $r['conv'] : null;
        $total = function () use ($r, $conv) {
            return isset($conv->total) ? (int)$conv->total : Divisao::arredondar($r['valor'] * $conv->taxa);
        };
        if (($r['tipo'] ?? '') === 'pag') {
            if ($conv) return ['moeda' => (string)$conv->para, 'valor' => $total()];
            return ['moeda' => (string)$r['moeda'], 'valor' => (int)$r['valor']];
        }
        $pag = self::mapa($r['pag'] ?? null);
        $part = self::mapa($r['part'] ?? null);
        if (!$conv) return ['moeda' => (string)$r['moeda'], 'total' => (int)$r['valor'], 'pag' => $pag, 'part' => $part];
        $t = $total();
        return ['moeda' => (string)$conv->para, 'total' => $t,
            'pag' => Divisao::proporcional($t, $pag), 'part' => Divisao::proporcional($t, $part)];
    }

    private function somaPar(string $dev, string $cred, string $moeda, int $v): void
    {
        if (!$v || $dev === $cred) return;
        [$a, $b, $s] = strcmp($dev, $cred) > 0 ? [$cred, $dev, -$v] : [$dev, $cred, $v];
        $k = $a . '|' . $b;
        $this->pares[$k] ??= [];
        $this->pares[$k][$moeda] = ($this->pares[$k][$moeda] ?? 0) + $s;
        if (!$this->pares[$k][$moeda]) unset($this->pares[$k][$moeda]);
    }

    private function aplicarDespesa(array $r): void
    {
        $e = self::efetivo($r);
        $ids = array_unique(array_merge(array_keys($e['pag']), array_keys($e['part'])));
        $liq = [];
        foreach ($ids as $i) $liq[(string)$i] = ($e['pag'][$i] ?? 0) - ($e['part'][$i] ?? 0);
        $cred = array_filter($liq, fn($v) => $v > 0);
        foreach ($liq as $d => $v) {
            if ($v < 0) {
                foreach (Divisao::proporcional(-$v, $cred) as $c => $x) $this->somaPar((string)$d, (string)$c, $e['moeda'], $x);
            }
        }
    }

    private function converter(string $de, string $para, float $taxa): void
    {
        foreach ($this->pares as $k => $ms) {
            $v = $ms[$de] ?? 0;
            if (!$v) continue;
            unset($this->pares[$k][$de]);
            $this->pares[$k][$para] = ($this->pares[$k][$para] ?? 0) + Divisao::arredondar($v * $taxa);
            if (!$this->pares[$k][$para]) unset($this->pares[$k][$para]);
        }
    }

    private function resultado(bool $simplificar): array
    {
        $liq = [];   // pessoa → moeda → saldo (positivo = recebe)
        foreach ($this->pares as $k => $ms) {
            [$a, $b] = explode('|', (string)$k, 2);
            foreach ($ms as $m => $v) {
                $liq[$a] ??= [];
                $liq[$b] ??= [];
                $liq[$a][$m] = ($liq[$a][$m] ?? 0) - $v;
                $liq[$b][$m] = ($liq[$b][$m] ?? 0) + $v;
            }
        }
        $rel = [];
        if ($simplificar) {
            $moedas = [];
            foreach ($liq as $ms) foreach ($ms as $m => $_) $moedas[(string)$m] = true;
            $ordena = fn(&$l) => usort($l, fn($x, $y) => $y[1] <=> $x[1]);
            $acha = function (array $l): int {
                foreach ($l as $i => $x) if ($x[1] > 0) return $i;
                return -1;
            };
            foreach (array_keys($moedas) as $m) {
                $dev = [];
                $cre = [];
                foreach ($liq as $p => $ms) {
                    $v = $ms[$m] ?? 0;
                    if ($v < 0) $dev[] = [(string)$p, -$v];
                    elseif ($v > 0) $cre[] = [(string)$p, $v];
                }
                $ordena($dev);
                $ordena($cre);
                $i = 0;
                $j = 0;
                while ($i < count($dev) && $j < count($cre)) {
                    $v = min($dev[$i][1], $cre[$j][1]);
                    if ($v > 0) $rel[] = ['de' => $dev[$i][0], 'para' => $cre[$j][0], 'valor' => $v, 'moeda' => $m];
                    $dev[$i][1] -= $v;
                    $cre[$j][1] -= $v;
                    if (!$dev[$i][1]) $i++;
                    if (!$cre[$j][1]) $j++;
                    if ($i < count($dev) && $j < count($cre)) {
                        $ordena($dev);
                        $ordena($cre);
                        $i = $acha($dev);
                        $j = $acha($cre);
                        if ($i < 0 || $j < 0) break;
                    }
                }
            }
        } else {
            foreach ($this->pares as $k => $ms) {
                [$a, $b] = explode('|', (string)$k, 2);
                foreach ($ms as $m => $v) {
                    if ($v > 0) $rel[] = ['de' => $a, 'para' => $b, 'valor' => $v, 'moeda' => (string)$m];
                    elseif ($v < 0) $rel[] = ['de' => $b, 'para' => $a, 'valor' => -$v, 'moeda' => (string)$m];
                }
            }
        }
        return ['liq' => $liq, 'rel' => $rel];
    }
}
