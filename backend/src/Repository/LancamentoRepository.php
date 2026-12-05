<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Application\Contexto;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Db\Valores;

/**
 * Lançamentos: colunas + pagadores, participantes e comentários. Monta e desmonta o documento do app
 * sem perder nada (chave ausente = coluna nula; o resto vai para "extra").
 */
final class LancamentoRepository
{
    private const BASE = ['id', 'tipo', 'grupo', 'data', 'desc', 'cat', 'nota', 'valor', 'taxa', 'div', 'conv', 'rep',
        'repProx', 'origemRep', 'origem', 'lote', 'anexo', 'excluido', 'criado', 'alterado', 'pag', 'part', 'coments'];

    public function __construct(private readonly Database $db)
    {
    }

    /** @return list<array> */
    public function visiveis(Contexto $c): array
    {
        [$w, $p] = Visibilidade::lancamentos($c);
        return $this->montar($this->db->query("select l.* from splitapp.lancamentos l where $w order by l.data nulls first, l.criado_ms, l.id", $p));
    }

    /** @return list<array> */
    public function doGrupo(string $grupoId): array
    {
        return $this->montar($this->db->query('select l.* from splitapp.lancamentos l where l.grupo_id = ? order by l.data nulls first, l.criado_ms, l.id', [$grupoId]));
    }

    /** lançamentos de todos os contextos em que a pessoa tem saldo possível: grupos (ativos) de que participa ou em que aparece, e os sem grupo em que aparece */
    public function contextosDe(string $pessoaId): array
    {
        return $this->montar($this->db->query("select l.* from splitapp.lancamentos l
            where (l.grupo_id is not null and not exists (select 1 from splitapp.grupos gx where gx.id = l.grupo_id and gx.excluido_ms is not null)
                   and (l.grupo_id in (select gm.grupo_id from splitapp.grupo_membros gm where gm.pessoa_id = ?)
                        or l.grupo_id in (select le.grupo_id from splitapp.lancamento_envolvidos le where le.pessoa_id = ? and le.grupo_id is not null)))
               or (l.grupo_id is null and exists (select 1 from splitapp.lancamento_envolvidos le where le.lancamento_id = l.id and le.pessoa_id = ?))
            order by l.data nulls first, l.criado_ms, l.id", [$pessoaId, $pessoaId, $pessoaId]));
    }

    public function porId(string $id): ?array
    {
        return $this->montar($this->db->query('select l.* from splitapp.lancamentos l where l.id = ?', [$id]))[0] ?? null;
    }

    public function contarAtivosDoGrupo(string $grupoId): int
    {
        return (int)($this->db->one('select count(*) as n from splitapp.lancamentos where grupo_id = ? and excluido is not true', [$grupoId])['n'] ?? 0);
    }

    public function grupoTemLancamentosAtivosDe(string $grupoId, string $pessoaId): bool
    {
        return (bool)$this->db->one(
            'select 1 from splitapp.lancamento_envolvidos le join splitapp.lancamentos l on l.id = le.lancamento_id
             where le.grupo_id = ? and le.pessoa_id = ? and l.excluido is not true limit 1', [$grupoId, $pessoaId]);
    }

    /** @return list<array> */
    private function montar(array $linhas): array
    {
        if (!$linhas) return [];
        $ids = array_column($linhas, 'id');
        $filhos = fn(string $tabela) => $this->db->query(
            "select lancamento_id, pessoa_id, valor from splitapp.$tabela where lancamento_id in (select jsonb_array_elements_text(?::jsonb))", [$ids]);
        $pag = [];
        foreach ($filhos('lancamento_pagadores') as $f) $pag[$f['lancamento_id']][$f['pessoa_id']] = (int)$f['valor'];
        $part = [];
        foreach ($filhos('lancamento_participantes') as $f) $part[$f['lancamento_id']][$f['pessoa_id']] = (int)$f['valor'];
        $coments = [];
        foreach ($this->db->query('select lancamento_id, texto, em_ms, autor from splitapp.comentarios
                 where lancamento_id in (select jsonb_array_elements_text(?::jsonb)) order by lancamento_id, ordem', [$ids]) as $c) {
            $x = ['txt' => $c['texto']];
            if ($c['em_ms'] !== null) $x['em'] = (int)$c['em_ms'];
            if ($c['autor'] !== null) $x['autor'] = $c['autor'];
            $coments[$c['lancamento_id']][] = $x;
        }
        $out = [];
        foreach ($linhas as $l) {
            $id = $l['id'];
            $t = $l['tipo'];
            $d = ['id' => $id, 'tipo' => $t, 'grupo' => $l['grupo_id']];
            $opc = ['data' => $l['data'], 'desc' => $l['descricao'], 'cat' => $l['categoria'], 'nota' => $l['nota'],
                'rep' => $l['recorrencia'], 'repProx' => $l['recorrencia_prox'], 'origemRep' => $l['origem_recorrencia'],
                'origem' => $l['origem'], 'lote' => $l['lote_id']];
            foreach ($opc as $k => $v) if ($v !== null) $d[$k] = $v;
            if ($t === 'conv') {
                $d['de'] = $l['moeda'];
                $d['para'] = $l['moeda_destino'];
            } elseif ($l['moeda'] !== null) {
                $d['moeda'] = $l['moeda'];
            }
            if ($t === 'pag' || $t === 'saldo') {
                $d['de'] = $l['de_pessoa'];
                $d['para'] = $l['para_pessoa'];
            }
            if ($l['valor'] !== null) $d['valor'] = (int)$l['valor'];
            if ($l['taxa'] !== null) $d['taxa'] = (float)$l['taxa'];
            if ($l['divisao'] !== null) $d['div'] = Valores::json($l['divisao']);
            if ($l['conversao'] !== null) $d['conv'] = Valores::json($l['conversao']);
            if ($l['anexo_id'] !== null) {
                $a = ['id' => $l['anexo_id']];
                if ($l['anexo_nome'] !== null) $a['nome'] = $l['anexo_nome'];
                if ($l['anexo_mime'] !== null) $a['mime'] = $l['anexo_mime'];
                $d['anexo'] = $a;
            }
            if ($l['excluido'] !== null) $d['excluido'] = Valores::bool($l['excluido']);
            if ($l['criado_ms'] !== null) $d['criado'] = (int)$l['criado_ms'];
            if ($l['alterado_ms'] !== null) $d['alterado'] = (int)$l['alterado_ms'];
            if ($t === 'desp') {
                $d['pag'] = (object)($pag[$id] ?? []);
                $d['part'] = (object)($part[$id] ?? []);
            }
            $d['coments'] = $coments[$id] ?? [];
            foreach (get_object_vars(Valores::json($l['extra']) ?? new \stdClass()) as $k => $v) $d[$k] ??= $v;
            $out[] = $d;
        }
        return $out;
    }

    /** Chaves que têm coluna própria, conforme o tipo (as demais vão para "extra"). */
    private static function chavesComColuna(string $tipo): array
    {
        $k = self::BASE;
        if ($tipo === 'conv') return array_merge($k, ['de', 'para']);
        $k[] = 'moeda';
        if ($tipo === 'pag' || $tipo === 'saldo') array_push($k, 'de', 'para');
        return $k;
    }

    /**
     * Grava o lançamento (insere ou substitui) com pagadores e participantes.
     * @param list<array{txt:string,em:?int}> $comentariosNovos acrescentados ao fim, com o autor
     */
    public function salvar(array $d, array $comentariosNovos, int $ordemInicial, string $usuarioId): void
    {
        $t = $d['tipo'];
        $extra = array_diff_key($d, array_flip(self::chavesComColuna($t)));
        $anexo = isset($d['anexo']) && is_object($d['anexo']) ? $d['anexo'] : null;
        $p = [
            $d['id'], $t, $d['grupo'] ?? null, $d['data'] ?? null, $d['desc'] ?? null, $d['cat'] ?? null, $d['nota'] ?? null,
            $t === 'conv' ? $d['de'] : ($d['moeda'] ?? null),
            isset($d['valor']) ? (int)$d['valor'] : null,
            in_array($t, ['pag', 'saldo'], true) ? $d['de'] : null,
            in_array($t, ['pag', 'saldo'], true) ? $d['para'] : null,
            $t === 'conv' ? $d['para'] : null,
            $d['taxa'] ?? null,
            $d['div'] ?? null, $d['conv'] ?? null,
            $d['rep'] ?? null, $d['repProx'] ?? null, $d['origemRep'] ?? null, $d['origem'] ?? null, $d['lote'] ?? null,
            $anexo->id ?? null, $anexo->nome ?? null, $anexo->mime ?? null,
            isset($d['excluido']) ? (bool)$d['excluido'] : null,
            $d['criado'] ?? null, $d['alterado'] ?? null,
            $usuarioId, $usuarioId, (object)$extra,
        ];
        $this->db->execute(
            'insert into splitapp.lancamentos (id, tipo, grupo_id, data, descricao, categoria, nota, moeda, valor, de_pessoa, para_pessoa,
               moeda_destino, taxa, divisao, conversao, recorrencia, recorrencia_prox, origem_recorrencia, origem, lote_id,
               anexo_id, anexo_nome, anexo_mime, excluido, criado_ms, alterado_ms, criado_por, atualizado_por, extra)
             values (?, ?, ?, ?::date, ?, ?, ?, ?, ?, ?, ?, ?, ?::numeric, ?::jsonb, ?::jsonb, ?, ?::date, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::uuid, ?::uuid, ?::jsonb)
             on conflict (id) do update set grupo_id = excluded.grupo_id, data = excluded.data, descricao = excluded.descricao,
               categoria = excluded.categoria, nota = excluded.nota, moeda = excluded.moeda, valor = excluded.valor,
               de_pessoa = excluded.de_pessoa, para_pessoa = excluded.para_pessoa, moeda_destino = excluded.moeda_destino,
               taxa = excluded.taxa, divisao = excluded.divisao, conversao = excluded.conversao, recorrencia = excluded.recorrencia,
               recorrencia_prox = excluded.recorrencia_prox, origem_recorrencia = excluded.origem_recorrencia, origem = excluded.origem,
               lote_id = excluded.lote_id, anexo_id = excluded.anexo_id, anexo_nome = excluded.anexo_nome, anexo_mime = excluded.anexo_mime,
               excluido = excluded.excluido, alterado_ms = excluded.alterado_ms, atualizado_por = excluded.atualizado_por,
               atualizado_em = now(), extra = excluded.extra', $p);
        foreach (['lancamento_pagadores' => 'pag', 'lancamento_participantes' => 'part'] as $tabela => $campo) {
            $this->db->execute("delete from splitapp.$tabela where lancamento_id = ?", [$d['id']]);
            if ($t === 'desp' && isset($d[$campo]) && is_object($d[$campo]) && get_object_vars($d[$campo])) {
                $this->db->execute("insert into splitapp.$tabela (lancamento_id, pessoa_id, valor)
                    select ?, key, value::text::bigint from jsonb_each(?::jsonb)", [$d['id'], $d[$campo]]);
            }
        }
        foreach ($comentariosNovos as $i => $c) {
            $this->db->execute('insert into splitapp.comentarios (lancamento_id, ordem, texto, em_ms, autor) values (?, ?, ?, ?, ?::uuid)',
                [$d['id'], $ordemInicial + $i, $c['txt'], $c['em'], $usuarioId]);
        }
    }
}
