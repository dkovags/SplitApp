<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Infra\Db\Database;

/** Inscrições de push de cada aparelho e o ponto até onde cada usuário já foi avisado. */
final class PushRepository
{
    public function __construct(private readonly Database $db)
    {
    }

    public function salvar(string $usuarioId, string $endpoint, string $p256dh, string $auth, ?string $aparelho): void
    {
        $this->db->execute('insert into splitapp.push_inscricoes (endpoint, usuario_id, p256dh, auth, aparelho) values (?, ?::uuid, ?, ?, ?)
            on conflict (endpoint) do update set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth,
            aparelho = excluded.aparelho, falhas = 0', [$endpoint, $usuarioId, $p256dh, $auth, $aparelho]);
        // quem acabou de ativar é avisado só do que vier daqui para a frente
        $this->db->execute('insert into splitapp.push_cursor (usuario_id) values (?::uuid) on conflict (usuario_id) do nothing', [$usuarioId]);
    }

    public function apagar(string $usuarioId, string $endpoint): void
    {
        $this->db->execute('delete from splitapp.push_inscricoes where endpoint = ? and usuario_id = ?::uuid', [$endpoint, $usuarioId]);
    }

    public function apagarEndpoint(string $endpoint): void
    {
        $this->db->execute('delete from splitapp.push_inscricoes where endpoint = ?', [$endpoint]);
    }

    public function falhou(string $endpoint): void
    {
        $this->db->execute('update splitapp.push_inscricoes set falhas = falhas + 1 where endpoint = ?', [$endpoint]);
        $this->db->execute('delete from splitapp.push_inscricoes where endpoint = ? and falhas >= 5', [$endpoint]);
    }

    public function enviou(string $endpoint): void
    {
        $this->db->execute('update splitapp.push_inscricoes set falhas = 0 where endpoint = ? and falhas > 0', [$endpoint]);
    }

    /** @return list<array{endpoint:string,p256dh:string,auth:string}> */
    public function doUsuario(string $usuarioId): array
    {
        return $this->db->query('select endpoint, p256dh, auth from splitapp.push_inscricoes where usuario_id = ?::uuid', [$usuarioId]);
    }

    public function temInscricao(string $usuarioId, string $endpoint): bool
    {
        return (bool)$this->db->one('select 1 as ok from splitapp.push_inscricoes where usuario_id = ?::uuid and endpoint = ?', [$usuarioId, $endpoint]);
    }

    /** usuários com algum aparelho inscrito, com o cursor (até onde já foram avisados) */
    public function usuariosInscritos(): array
    {
        return $this->db->query('select u.id, u.email, coalesce(c.ate, now()) as ate from splitapp.usuarios u
            left join splitapp.push_cursor c on c.usuario_id = u.id
            where exists (select 1 from splitapp.push_inscricoes i where i.usuario_id = u.id)');
    }

    public function agora(): string
    {
        return (string)$this->db->one('select now()::text as t')['t'];
    }

    public function avancar(string $usuarioId, string $ate): void
    {
        $this->db->execute('insert into splitapp.push_cursor (usuario_id, ate) values (?::uuid, ?::timestamptz)
            on conflict (usuario_id) do update set ate = greatest(splitapp.push_cursor.ate, excluded.ate)', [$usuarioId, $ate]);
    }

    /**
     * O que outras pessoas fizeram, entre $de e $ate, nos grupos de que a pessoa participa.
     * @return list<array{em:string,texto:string,grupo_id:string,grupo:string,por:?string}>
     */
    public function novidades(string $pessoaId, string $usuarioId, string $de, string $ate): array
    {
        return $this->db->query("select a.em::text as em, a.texto, a.grupo_id, g.nome as grupo,
                coalesce((select p.nome from splitapp.pessoas p where p.email = u.email order by p.id limit 1), u.nome, split_part(u.email, '@', 1)) as por
            from splitapp.atividades a
            join splitapp.grupos g on g.id = a.grupo_id and g.excluido_ms is null
            left join splitapp.usuarios u on u.id = a.usuario_id
            where a.grupo_id in (select gm.grupo_id from splitapp.grupo_membros gm where gm.pessoa_id = ?)
              and a.usuario_id is distinct from ?::uuid
              and a.em > ?::timestamptz and a.em <= ?::timestamptz
            order by a.em, a.id limit 300", [$pessoaId, $usuarioId, $de, $ate]);
    }
}
