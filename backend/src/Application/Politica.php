<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\RegrasLancamento;

/**
 * Quem pode o quê. Mesmas regras que a tela já mostrava (objeto "pode" do app) e que o RLS aplicava:
 * o dono (administrador) pode tudo; convidados lançam, criam grupos e geram relatórios; configuram só os
 * grupos que criaram; o histórico completo é do dono (convidados veem o dos grupos deles, ver AtividadeRepository).
 */
final class Politica
{
    public function __construct(private readonly Contexto $c)
    {
    }

    public function verGrupo(?array $g): bool
    {
        return $g !== null && ($this->c->admin || in_array($this->c->pessoaId, $g['membros'], true));
    }

    public function configurarGrupo(array $g): bool
    {
        return $this->c->admin || ($g['criadoPor'] ?? null) === $this->c->usuarioId;
    }

    /** Consolidar: quem criou o grupo ou o dono; depois de consolidado (e em dia), só o dono refaz. */
    public function consolidar(array $g, bool $consolidacaoValida): bool
    {
        if (!$this->configurarGrupo($g)) return false;
        return $this->c->admin || !isset($g['consolidacao']) || !$consolidacaoValida;
    }

    public function reabrirConsolidacao(): bool
    {
        return $this->c->admin;
    }

    /** @param array|null $grupo grupo do lançamento (null = sem grupo) */
    public function verLancamento(array $r, ?array $grupo): bool
    {
        if ($this->c->admin) return true;
        if (($r['grupo'] ?? null) !== null) return $this->verGrupo($grupo);
        return in_array($this->c->pessoaId, RegrasLancamento::envolvidos($r), true);
    }

    public function editarPessoa(array $p): bool
    {
        return $this->c->admin || $p['id'] === $this->c->pessoaId || ($p['criadoPor'] ?? null) === $this->c->usuarioId;
    }

    /** Mudar o e-mail muda quem entra: só o dono, ou quem cadastrou a pessoa (e não no próprio cadastro). */
    public function mudarEmail(?array $p): bool
    {
        if ($this->c->admin || $p === null) return true;
        return ($p['criadoPor'] ?? null) === $this->c->usuarioId && $p['id'] !== $this->c->pessoaId;
    }

    public function removerPessoa(?array $p = null): bool
    {
        return $this->c->admin || ($p !== null && ($p['criadoPor'] ?? null) === $this->c->usuarioId && $p['id'] !== $this->c->pessoaId);
    }

    /** Histórico completo (de todos os grupos). Convidados veem só o deles: AtividadeRepository::visiveis. */
    public function verHistoricoCompleto(): bool
    {
        return $this->c->admin;
    }

    public function verLote(array $lote, ?array $grupo): bool
    {
        if ($this->c->admin) return true;
        return ($lote['grupo'] ?? null) !== null && $this->verGrupo($grupo);
    }
}
