<?php
declare(strict_types=1);

namespace SplitApp\Domain;

use SplitApp\Infra\Db\Json;

/**
 * Assinatura dos lançamentos de um grupo, idêntica à do app (canon + djb2 sobre unidades UTF-16).
 * Se algo for lançado, alterado ou excluído depois da consolidação, a assinatura muda.
 */
final class Assinatura
{
    /**
     * @param list<array> $lancamentosDoGrupo
     * @param int|null $desde fechamento (ms): acertos lançados depois dele são o pagamento do que foi apurado e não o desatualizam
     */
    public static function doGrupo(array $lancamentosDoGrupo, ?int $desde = null): string
    {
        $ativos = array_values(array_filter($lancamentosDoGrupo, fn($r) => empty($r['excluido']) && !($desde !== null && self::acertoPosterior($r, $desde))));
        usort($ativos, fn($a, $b) => strcmp((string)$a['id'], (string)$b['id']) < 0 ? -1 : 1);
        $partes = [];
        foreach ($ativos as $r) {
            unset($r['coments']);
            $partes[] = self::canon($r);
        }
        return self::hash(implode('|', $partes));
    }

    public static function acertoPosterior(array $r, int $desde): bool
    {
        return ($r['tipo'] ?? '') === 'pag' && (int)($r['criado'] ?? 0) > $desde;
    }

    public static function canon(mixed $v): string
    {
        if (is_object($v)) $v = get_object_vars($v);
        elseif (is_array($v) && array_is_list($v)) return '[' . implode(',', array_map([self::class, 'canon'], $v)) . ']';
        if (is_array($v)) {
            $chaves = array_map('strval', array_keys($v));
            usort($chaves, 'strcmp');
            $o = [];
            foreach ($chaves as $k) $o[] = Json::codificar($k) . ':' . self::canon($v[$k]);
            return '{' . implode(',', $o) . '}';
        }
        if (is_int($v) || is_float($v)) return Json::numero($v);
        return Json::codificar($v);
    }

    /** djb2 de 32 bits sobre as unidades UTF-16 do texto (como charCodeAt), em base 36. */
    public static function hash(string $txt): string
    {
        $u16 = mb_convert_encoding($txt, 'UTF-16LE', 'UTF-8');
        $n = intdiv(strlen($u16), 2);
        $h = 5381;
        $unidades = unpack('v*', $u16) ?: [];
        foreach ($unidades as $c) $h = ((($h << 5) + $h) + $c) & 0xFFFFFFFF;
        return $n . '-' . base_convert((string)$h, 10, 36);
    }
}
