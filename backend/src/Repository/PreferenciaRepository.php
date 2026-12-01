<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Db\Valores;

/** Preferências de cada usuário (moeda, nome, relatórios guardados). */
final class PreferenciaRepository
{
    public function __construct(private readonly Database $db)
    {
    }

    public function doUsuario(string $usuarioId): ?object
    {
        $l = $this->db->one('select dados from splitapp.preferencias where usuario_id = ?::uuid', [$usuarioId]);
        $v = $l ? Valores::json($l['dados']) : null;
        return is_object($v) ? $v : null;
    }

    public function salvar(string $usuarioId, object $dados): void
    {
        $this->db->execute('insert into splitapp.preferencias (usuario_id, dados) values (?::uuid, ?::jsonb)
            on conflict (usuario_id) do update set dados = excluded.dados, atualizado_em = now()', [$usuarioId, $dados]);
    }
}
