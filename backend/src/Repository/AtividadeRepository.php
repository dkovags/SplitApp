<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Infra\Db\Database;

final class AtividadeRepository
{
    public function __construct(private readonly Database $db)
    {
    }

    /** @return list<array{em:int,txt:string,ref:?string}> mais recentes primeiro */
    public function recentes(int $limite = 400): array
    {
        $ls = $this->db->query('select (extract(epoch from em) * 1000)::bigint as em, texto, ref
            from splitapp.atividades order by em desc, id desc limit ?', [$limite]);
        return array_map(fn($l) => ['em' => (int)$l['em'], 'txt' => $l['texto'], 'ref' => $l['ref']], $ls);
    }

    public function registrar(string $usuarioId, string $texto, ?string $ref, int $emMs): void
    {
        $this->db->execute('insert into splitapp.atividades (em, usuario_id, texto, ref) values (to_timestamp(? / 1000.0), ?::uuid, ?, ?)',
            [$emMs, $usuarioId, $texto, $ref]);
    }
}
