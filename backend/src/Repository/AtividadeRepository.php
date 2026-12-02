<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Application\Contexto;
use SplitApp\Infra\Db\Database;

final class AtividadeRepository
{
    private const POR = "coalesce((select p.nome from splitapp.pessoas p where p.email = u.email order by p.id limit 1), u.nome, split_part(u.email, '@', 1)) as por";

    public function __construct(private readonly Database $db)
    {
    }

    /**
     * Histórico que o usuário pode ver, mais recente primeiro. O dono vê tudo; convidados veem o que eles mesmos
     * fizeram, o que é de um grupo de que participam e o que cita um lançamento que podem ver.
     * "por" é quem fez a operação: o nome da pessoa cadastrada com o e-mail do usuário, ou o nome da conta Google.
     * @return list<array{em:int,txt:string,ref:?string,grupo:?string,por:?string}>
     */
    public function visiveis(Contexto $c, int $limite = 400): array
    {
        if ($c->admin) {
            $ls = $this->db->query('select (extract(epoch from a.em) * 1000)::bigint as em, a.texto, a.ref, a.grupo_id, ' . self::POR . '
                from splitapp.atividades a left join splitapp.usuarios u on u.id = a.usuario_id order by a.em desc, a.id desc limit ?', [$limite]);
        } else {
            [$wl, $pl] = Visibilidade::lancamentos($c, 'l');
            $ls = $this->db->query("select (extract(epoch from a.em) * 1000)::bigint as em, a.texto, a.ref, a.grupo_id, " . self::POR . "
                from splitapp.atividades a left join splitapp.usuarios u on u.id = a.usuario_id
                where a.usuario_id = ?::uuid
                   or (a.grupo_id is not null and exists (select 1 from splitapp.grupo_membros gm where gm.grupo_id = a.grupo_id and gm.pessoa_id = ?))
                   or (a.ref is not null and exists (select 1 from splitapp.lancamentos l where l.id = a.ref and $wl))
                order by a.em desc, a.id desc limit ?", array_merge([$c->usuarioId, $c->pessoaId], $pl, [$limite]));
        }
        return array_map(fn($l) => ['em' => (int)$l['em'], 'txt' => $l['texto'], 'ref' => $l['ref'], 'grupo' => $l['grupo_id'], 'por' => $l['por']], $ls);
    }

    /** $grupoId: grupo da atividade; sem ele, vale o grupo do lançamento citado em $ref (se houver). */
    public function registrar(string $usuarioId, string $texto, ?string $ref, int $emMs, ?string $grupoId = null): void
    {
        $this->db->execute('insert into splitapp.atividades (em, usuario_id, texto, ref, grupo_id)
            values (to_timestamp(? / 1000.0), ?::uuid, ?, ?, coalesce(?, (select l.grupo_id from splitapp.lancamentos l where l.id = ?)))',
            [$emMs, $usuarioId, $texto, $ref, $grupoId, $ref]);
    }
}
