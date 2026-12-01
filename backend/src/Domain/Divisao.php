<?php
declare(strict_types=1);

namespace SplitApp\Domain;

/**
 * Divisão de valores em centavos. Mesmo algoritmo do app (maior resto), para que servidor e navegador
 * cheguem às mesmas partes, centavo por centavo.
 */
final class Divisao
{
    /** Math.round do JS (meio arredonda para cima, também nos negativos). */
    public static function arredondar(float|int $x): int
    {
        return (int)floor($x + 0.5);
    }

    /**
     * Divide $total pelos pesos; a soma das partes é sempre $total.
     * @param array<string, int|float> $pesos
     * @return array<string, int>
     */
    public static function proporcional(int $total, array $pesos): array
    {
        $ids = [];
        $soma = 0;
        foreach ($pesos as $k => $p) {
            if ($p > 0) {
                $ids[] = (string)$k;
                $soma += $p;
            }
        }
        $out = [];
        if (!$soma) return $out;
        $usado = 0;
        $restos = [];
        foreach ($ids as $k) {
            $exato = $total * $pesos[$k] / $soma;
            $base = (int)floor($exato);
            $out[$k] = $base;
            $usado += $base;
            $restos[] = [$k, $exato - $base];
        }
        usort($restos, fn($a, $b) => $b[1] <=> $a[1]);   // estável, como o sort do JS
        $n = count($restos);
        for ($i = 0; $i < $total - $usado; $i++) $out[$restos[$i % $n][0]]++;
        return $out;
    }

    /** @param list<string> $ids @return array<string,int> */
    public static function igual(int $total, array $ids): array
    {
        return self::proporcional($total, array_fill_keys(array_map('strval', $ids), 1));
    }

    /**
     * Partes de uma despesa conforme o modo de divisão ({modo, e}).
     * @return array<string,int>
     * @throws ErroValidacao
     */
    public static function calcularPartes(int $total, object $div): array
    {
        $e = isset($div->e) && is_object($div->e) ? $div->e : new \stdClass();
        $mapa = fn($v) => is_object($v) ? get_object_vars($v) : (is_array($v) ? $v : []);
        $num = fn($v) => is_int($v) || is_float($v) ? $v : 0;
        switch ($div->modo ?? null) {
            case 'igual':
                $ids = $e->ids ?? [];
                if (!$ids) throw new ErroValidacao('Escolha quem participa.');
                return self::igual($total, $ids);
            case 'exato':
                $v = array_map($num, $mapa($e->vals ?? null));
                $s = array_sum($v);
                if ($s !== $total) throw new ErroValidacao(($s < $total ? 'Faltam ' : 'Sobram ') . abs($total - $s) . ' centavos na divisão.');
                return self::limpa(array_map('intval', $v));
            case 'pct':
                $p = array_map($num, $mapa($e->pct ?? null));
                $s = array_sum($p);
                if (abs($s - 100) > 0.001) throw new ErroValidacao('Os percentuais não somam 100%.');
                return self::proporcional($total, array_map(fn($x) => self::arredondar($x * 10000), $p));
            case 'cotas':
                $c = array_map($num, $mapa($e->cotas ?? null));
                if (!(array_sum($c) > 0)) throw new ErroValidacao('Informe as cotas.');
                return self::proporcional($total, array_map(fn($x) => self::arredondar($x * 1000), $c));
            case 'ajuste':
                $ids = array_map('strval', $e->ids ?? []);
                $aj = array_map($num, $mapa($e->aj ?? null));
                if (!$ids) throw new ErroValidacao('Escolha quem participa.');
                $sa = 0;
                foreach ($ids as $k) $sa += $aj[$k] ?? 0;
                $resto = $total - $sa;
                if ($resto < 0) throw new ErroValidacao('Os ajustes passam do total.');
                $base = self::igual((int)$resto, $ids);
                foreach ($ids as $k) $base[$k] = ($base[$k] ?? 0) + ($aj[$k] ?? 0);
                return self::limpa($base);
        }
        throw new ErroValidacao('Modo de divisão inválido.');
    }

    /** @param array<string,int> $o @return array<string,int> */
    public static function limpa(array $o): array
    {
        return array_filter($o, fn($v) => (bool)$v);
    }
}
