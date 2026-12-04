<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Application\Contexto;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Db\Valores;

/** Grupos, com membros (em ordem) e consolidações (ativa + até 10 anteriores). */
final class GrupoRepository
{
    private const CHAVES = ['id', 'nome', 'tipo', 'moeda', 'simplificar', 'criado', 'criadoPor', 'membros',
        'consolidacao', 'consolidacoesAnteriores'];

    public function __construct(private readonly Database $db)
    {
    }

    /** @return list<array> */
    public function visiveis(Contexto $c): array
    {
        [$w, $p] = Visibilidade::grupos($c);
        return $this->montar($this->db->query("select g.* from splitapp.grupos g where $w order by g.criado_ms nulls last, g.id", $p));
    }

    public function porId(string $id): ?array
    {
        return $this->montar($this->db->query('select g.* from splitapp.grupos g where g.id = ?', [$id]))[0] ?? null;
    }

    /** @return list<array> */
    private function montar(array $linhas): array
    {
        if (!$linhas) return [];
        $ids = array_column($linhas, 'id');
        $membros = [];
        foreach ($this->db->query('select grupo_id, pessoa_id from splitapp.grupo_membros
                 where grupo_id in (select jsonb_array_elements_text(?::jsonb)) order by grupo_id, ordem', [$ids]) as $m) {
            $membros[$m['grupo_id']][] = $m['pessoa_id'];
        }
        $cons = [];
        foreach ($this->db->query('select * from splitapp.consolidacoes
                 where grupo_id in (select jsonb_array_elements_text(?::jsonb)) order by grupo_id, em_ms, id', [$ids]) as $c) {
            $cons[$c['grupo_id']][] = $c;
        }
        $out = [];
        foreach ($linhas as $l) {
            $d = ['id' => $l['id'], 'nome' => $l['nome'], 'moeda' => $l['moeda'], 'membros' => $membros[$l['id']] ?? []];
            if ($l['tipo'] !== null) $d['tipo'] = $l['tipo'];
            if ($l['simplificar'] !== null) $d['simplificar'] = Valores::bool($l['simplificar']);
            if ($l['criado_ms'] !== null) $d['criado'] = (int)$l['criado_ms'];
            if ($l['criado_por'] !== null) $d['criadoPor'] = $l['criado_por'];
            $anteriores = [];
            foreach ($cons[$l['id']] ?? [] as $c) {
                if ($c['reaberta_ms'] === null) $d['consolidacao'] = self::consolidacao($c);
                else $anteriores[] = self::consolidacao($c);
            }
            if ($anteriores) $d['consolidacoesAnteriores'] = array_slice($anteriores, -10);
            foreach (get_object_vars(Valores::json($l['extra']) ?? new \stdClass()) as $k => $v) $d[$k] ??= $v;
            $out[] = $d;
        }
        return $out;
    }

    private static function consolidacao(array $c): array
    {
        $d = ['em' => (int)$c['em_ms'], 'por' => ['nome' => $c['por_nome'] ?? '', 'email' => $c['por_email'] ?? ''],
            'moeda' => $c['moeda'], 'cambio' => Valores::json($c['cambio']), 'assinatura' => $c['assinatura'],
            'lancamentos' => (int)$c['lancamentos']];
        if ($c['reaberta_ms'] !== null) $d['reaberta'] = (int)$c['reaberta_ms'];
        foreach (get_object_vars(Valores::json($c['extra']) ?? new \stdClass()) as $k => $v) $d[$k] ??= $v;
        return $d;
    }

    /** Grava os dados do grupo e os membros. Consolidações não passam por aqui (ver ConsolidacaoService). */
    public function salvar(array $doc, ?string $criadoPor): void
    {
        $extra = array_diff_key($doc, array_flip(self::CHAVES));
        $this->db->execute(
            'insert into splitapp.grupos (id, nome, tipo, moeda, simplificar, criado_ms, criado_por, extra)
             values (?, ?, ?, ?, ?, ?, ?::uuid, ?::jsonb)
             on conflict (id) do update set nome = excluded.nome, tipo = excluded.tipo, moeda = excluded.moeda,
               simplificar = excluded.simplificar, extra = excluded.extra, alterado_em = now()',
            [$doc['id'], trim((string)$doc['nome']), $doc['tipo'] ?? null, $doc['moeda'],
                isset($doc['simplificar']) ? (bool)$doc['simplificar'] : null,
                isset($doc['criado']) ? (int)$doc['criado'] : null, $criadoPor, (object)$extra]);
        $this->db->execute('delete from splitapp.grupo_membros where grupo_id = ?', [$doc['id']]);
        $this->db->execute(
            'insert into splitapp.grupo_membros (grupo_id, pessoa_id, ordem)
             select ?, m.v, m.o - 1 from jsonb_array_elements_text(?::jsonb) with ordinality as m(v, o)',
            [$doc['id'], array_values(array_unique(array_map('strval', $doc['membros'])))]);
    }

    public function criarConsolidacao(string $grupoId, array $c, string $usuarioId): void
    {
        $this->db->execute('update splitapp.consolidacoes set reaberta_ms = ? where grupo_id = ? and reaberta_ms is null',
            [$c['em'], $grupoId]);
        $this->db->execute(
            'insert into splitapp.consolidacoes (grupo_id, em_ms, por_usuario, por_nome, por_email, moeda, cambio, assinatura, lancamentos, extra)
             values (?, ?, ?::uuid, ?, ?, ?, ?::jsonb, ?, ?, ?::jsonb)',
            [$grupoId, $c['em'], $usuarioId, $c['por']['nome'], $c['por']['email'], $c['moeda'], $c['cambio'], $c['assinatura'], $c['lancamentos'],
                (object)(isset($c['fechamento']) ? ['fechamento' => $c['fechamento']] : [])]);
    }

    /** consolidações vigentes de todos os grupos: [grupo_id, em_ms, por_usuario] (para os lembretes) */
    public function consolidacoesVigentes(): array
    {
        return $this->db->query('select grupo_id, em_ms, por_usuario::text as por_usuario from splitapp.consolidacoes where reaberta_ms is null');
    }

    /** registra na consolidação vigente o último lembrete semanal (e se as contas já estão quitadas) */
    public function marcarLembrete(string $grupoId, int $emMs, int $agoraMs, int $quantos, bool $quitado): void
    {
        $this->db->execute("update splitapp.consolidacoes set extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('lembrete_ms', ?::bigint, 'lembretes', ?::int, 'quitado', ?::boolean)
            where grupo_id = ? and em_ms = ? and reaberta_ms is null", [$agoraMs, $quantos, $quitado ? 'true' : 'false', $grupoId, $emMs]);
    }

    /** apaga o grupo com os lançamentos excluídos e os lotes dele (membros e consolidações saem em cascata) */
    public function apagar(string $id): void
    {
        $this->db->execute('delete from splitapp.lancamento_envolvidos where lancamento_id in (select id from splitapp.lancamentos where grupo_id = ?)', [$id]);
        $this->db->execute('delete from splitapp.lancamentos where grupo_id = ?', [$id]);
        $this->db->execute('delete from splitapp.lotes where grupo_id = ?', [$id]);
        $this->db->execute('delete from splitapp.grupos where id = ?', [$id]);
    }

    public function reabrirConsolidacao(string $grupoId, int $emMs): void
    {
        $this->db->execute('update splitapp.consolidacoes set reaberta_ms = ? where grupo_id = ? and reaberta_ms is null', [$emMs, $grupoId]);
    }
}
