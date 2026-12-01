<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Application\Contexto;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Db\Valores;

final class PessoaRepository
{
    private const COLS = 'p.id, p.nome, p.email, p.pix, p.criado_por, p.extra';

    public function __construct(private readonly Database $db)
    {
    }

    public static function documento(array $l): array
    {
        $d = ['id' => $l['id'], 'nome' => $l['nome'], 'email' => $l['email'] ?? '', 'pix' => $l['pix'] ?? ''];
        if ($l['criado_por'] !== null) $d['criadoPor'] = $l['criado_por'];
        foreach (get_object_vars(Valores::json($l['extra']) ?? new \stdClass()) as $k => $v) $d[$k] ??= $v;
        return $d;
    }

    /** @return list<array> */
    public function visiveis(Contexto $c): array
    {
        [$w, $p] = Visibilidade::pessoas($c);
        return array_map([self::class, 'documento'],
            $this->db->query('select ' . self::COLS . " from splitapp.pessoas p where $w order by p.criado_em, p.id", $p));
    }

    public function porId(string $id): ?array
    {
        $l = $this->db->one('select ' . self::COLS . ' from splitapp.pessoas p where p.id = ?', [$id]);
        return $l ? self::documento($l) : null;
    }

    public function idPorEmail(string $email): ?string
    {
        $l = $this->db->one('select id from splitapp.pessoas where email = ?', [strtolower($email)]);
        return $l['id'] ?? null;
    }

    /** @param list<string> $ids @return list<string> os que existem */
    public function existentes(array $ids): array
    {
        if (!$ids) return [];
        $ls = $this->db->query('select id from splitapp.pessoas where id in (select jsonb_array_elements_text(?::jsonb))', [array_values($ids)]);
        return array_column($ls, 'id');
    }

    public function temLancamentosAtivos(string $id): bool
    {
        return (bool)$this->db->one(
            'select 1 from splitapp.lancamento_envolvidos le join splitapp.lancamentos l on l.id = le.lancamento_id
             where le.pessoa_id = ? and l.excluido is not true limit 1', [$id]);
    }

    public function salvar(array $doc, ?string $criadoPor): void
    {
        $extra = array_diff_key($doc, array_flip(['id', 'nome', 'email', 'pix', 'criadoPor']));
        $email = strtolower(trim((string)($doc['email'] ?? '')));
        $pix = trim((string)($doc['pix'] ?? ''));
        $this->db->execute(
            'insert into splitapp.pessoas (id, nome, email, pix, criado_por, extra) values (?, ?, ?, ?, ?::uuid, ?::jsonb)
             on conflict (id) do update set nome = excluded.nome, email = excluded.email, pix = excluded.pix,
               extra = excluded.extra, alterado_em = now()',
            [$doc['id'], trim((string)$doc['nome']), $email ?: null, $pix ?: null, $criadoPor, (object)$extra]);
    }

    public function apagar(string $id): void
    {
        $this->db->execute('delete from splitapp.pessoas where id = ?', [$id]);
    }
}
