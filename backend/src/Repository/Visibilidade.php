<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Application\Contexto;

/**
 * Regras de leitura (o que antes era o RLS das funções splitapp_*_de) como filtros SQL.
 * Cada método devolve [trecho WHERE, parâmetros].
 */
final class Visibilidade
{
    /** grupos de que a pessoa participa (os excluídos não aparecem para ninguém) */
    public static function grupos(Contexto $c, string $alias = 'g'): array
    {
        if ($c->admin) return ["$alias.excluido_ms is null", []];
        return ["$alias.excluido_ms is null and exists (select 1 from splitapp.grupo_membros gm where gm.grupo_id = $alias.id and gm.pessoa_id = ?)", [$c->pessoaId]];
    }

    /** fora de grupo excluído (lançamentos e lotes de um grupo excluído somem junto com ele) */
    private static function foraDeExcluido(string $alias): string
    {
        return "not exists (select 1 from splitapp.grupos gx where gx.id = $alias.grupo_id and gx.excluido_ms is not null)";
    }

    /** lançamentos de grupos visíveis, ou sem grupo em que a pessoa aparece */
    public static function lancamentos(Contexto $c, string $alias = 'l'): array
    {
        if ($c->admin) return [self::foraDeExcluido($alias), []];
        return [self::foraDeExcluido($alias) . " and (($alias.grupo_id is not null and exists (select 1 from splitapp.grupo_membros gm where gm.grupo_id = $alias.grupo_id and gm.pessoa_id = ?))
                 or ($alias.grupo_id is null and exists (select 1 from splitapp.lancamento_envolvidos le where le.lancamento_id = $alias.id and le.pessoa_id = ?)))",
            [$c->pessoaId, $c->pessoaId]];
    }

    /** a própria pessoa, quem divide grupo ou lançamento sem grupo com ela, e quem ela cadastrou */
    public static function pessoas(Contexto $c, string $alias = 'p'): array
    {
        if ($c->admin) return ['true', []];
        return ["($alias.id = ?
                 or exists (select 1 from splitapp.grupo_membros a join splitapp.grupo_membros b on a.grupo_id = b.grupo_id
                            join splitapp.grupos gv on gv.id = a.grupo_id and gv.excluido_ms is null
                            where a.pessoa_id = ? and b.pessoa_id = $alias.id)
                 or exists (select 1 from splitapp.lancamento_envolvidos a join splitapp.lancamento_envolvidos b on a.lancamento_id = b.lancamento_id
                            where a.grupo_id is null and a.pessoa_id = ? and b.pessoa_id = $alias.id)
                 or $alias.criado_por = ?::uuid)",
            [$c->pessoaId, $c->pessoaId, $c->pessoaId, $c->usuarioId]];
    }

    /** importações de grupos visíveis; as sem grupo, só o dono */
    public static function lotes(Contexto $c, string $alias = 'lt'): array
    {
        if ($c->admin) return [self::foraDeExcluido($alias), []];
        return [self::foraDeExcluido($alias) . " and ($alias.grupo_id is not null and exists (select 1 from splitapp.grupo_membros gm where gm.grupo_id = $alias.grupo_id and gm.pessoa_id = ?))",
            [$c->pessoaId]];
    }
}
