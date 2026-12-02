<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\Assinatura;
use SplitApp\Domain\CalculadoraSaldos;
use SplitApp\Http\HttpException;
use SplitApp\Repository\AtividadeRepository;
use SplitApp\Repository\GrupoRepository;
use SplitApp\Repository\LancamentoRepository;
use SplitApp\Repository\LoteRepository;
use SplitApp\Repository\PessoaRepository;
use SplitApp\Repository\PreferenciaRepository;

/** Leituras: o estado que o app carrega ao abrir e os saldos calculados no servidor. */
final class ConsultaService
{
    public function __construct(
        private readonly PessoaRepository $pessoas,
        private readonly GrupoRepository $grupos,
        private readonly LancamentoRepository $lancamentos,
        private readonly LoteRepository $lotes,
        private readonly AtividadeRepository $atividades,
        private readonly PreferenciaRepository $preferencias,
    ) {
    }

    public function estado(Contexto $c): array
    {
        return [
            'eu' => $c->paraApi(),
            'agora' => (int)(microtime(true) * 1000),   // o app acerta o próprio relógio por este
            'pessoas' => $this->pessoas->visiveis($c),
            'grupos' => $this->grupos->visiveis($c),
            'lancamentos' => $this->lancamentos->visiveis($c),
            'lotes' => (object)$this->lotes->visiveis($c),
            'atividades' => $this->atividades->visiveis($c),
            'preferencias' => $this->preferencias->doUsuario($c->usuarioId),
        ];
    }

    /**
     * Saldos de cada contexto visível (grupos e "_" = sem grupo), com o estado da consolidação de cada grupo.
     * Esta é a conta oficial; o app calcula igual no navegador só para responder na hora.
     */
    public function saldos(Contexto $c, ?string $grupoId = null): array
    {
        $grupos = $grupoId === null ? $this->grupos->visiveis($c) : array_filter([$this->grupos->porId($grupoId)]);
        if ($grupoId !== null && (!$grupos || !(new Politica($c))->verGrupo(reset($grupos)))) throw HttpException::naoEncontrado('Grupo não encontrado.');
        $todos = $this->lancamentos->visiveis($c);
        $porGrupo = [];
        foreach ($todos as $r) $porGrupo[$r['grupo'] ?? '_'][] = $r;
        $out = [];
        foreach ($grupos as $g) {
            $regs = $porGrupo[$g['id']] ?? [];
            $s = CalculadoraSaldos::calcular($regs, ($g['simplificar'] ?? true) !== false);
            $assin = Assinatura::doGrupo($regs);
            $s['assinatura'] = $assin;
            $s['consolidacao'] = isset($g['consolidacao'])
                ? ['moeda' => $g['consolidacao']['moeda'], 'em' => $g['consolidacao']['em'], 'valida' => $g['consolidacao']['assinatura'] === Assinatura::doGrupo($regs, (int)$g['consolidacao']['em'])]
                : null;
            $out[$g['id']] = $s;
        }
        if ($grupoId === null) $out['_'] = CalculadoraSaldos::calcular($porGrupo['_'] ?? [], false);
        return $out;
    }
}
