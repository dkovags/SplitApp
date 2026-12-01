<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Application\Contexto;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Db\Valores;

/** Importações (Splitwise). O documento não leva o id: o app guarda os lotes num mapa id → lote. */
final class LoteRepository
{
    public function __construct(private readonly Database $db)
    {
    }

    private static function documento(array $l): array
    {
        $d = ['grupo' => $l['grupo_id']];
        if ($l['origem'] !== null) $d['origem'] = $l['origem'];
        if ($l['criado_ms'] !== null) $d['criado'] = (int)$l['criado_ms'];
        if ($l['excluido'] !== null) $d['excluido'] = Valores::bool($l['excluido']);
        foreach (get_object_vars(Valores::json($l['extra']) ?? new \stdClass()) as $k => $v) $d[$k] ??= $v;
        return $d;
    }

    /** @return array<string, array> */
    public function visiveis(Contexto $c): array
    {
        [$w, $p] = Visibilidade::lotes($c);
        $out = [];
        foreach ($this->db->query("select lt.* from splitapp.lotes lt where $w order by lt.criado_ms, lt.id", $p) as $l) {
            $out[$l['id']] = self::documento($l);
        }
        return $out;
    }

    public function porId(string $id): ?array
    {
        $l = $this->db->one('select * from splitapp.lotes where id = ?', [$id]);
        return $l ? self::documento($l) : null;
    }

    public function salvar(string $id, array $d): void
    {
        $extra = array_diff_key($d, array_flip(['id', 'grupo', 'origem', 'criado', 'excluido']));
        $this->db->execute(
            'insert into splitapp.lotes (id, grupo_id, origem, criado_ms, excluido, extra) values (?, ?, ?, ?, ?, ?::jsonb)
             on conflict (id) do update set grupo_id = excluded.grupo_id, origem = excluded.origem, excluido = excluded.excluido,
               extra = excluded.extra, alterado_em = now()',
            [$id, $d['grupo'] ?? null, $d['origem'] ?? null, isset($d['criado']) ? (int)$d['criado'] : null,
                isset($d['excluido']) ? (bool)$d['excluido'] : null, (object)$extra]);
    }
}
