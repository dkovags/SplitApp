<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\Assinatura;
use SplitApp\Domain\CalculadoraSaldos;
use SplitApp\Domain\ErroValidacao;
use SplitApp\Domain\RegrasLancamento;
use SplitApp\Http\HttpException;
use SplitApp\Infra\Db\Database;
use SplitApp\Repository\AtividadeRepository;
use SplitApp\Repository\GrupoRepository;
use SplitApp\Repository\LancamentoRepository;

/**
 * Consolidação: congela o câmbio de cada moeda do grupo. O câmbio vem do app (Wise + tarifas, a mesma
 * cotação que o usuário vê e confirma); a assinatura dos lançamentos, a permissão e a conferência das
 * moedas são do servidor.
 */
final class ConsolidacaoService
{
    public function __construct(
        private readonly Database $db,
        private readonly GrupoRepository $grupos,
        private readonly LancamentoRepository $lancamentos,
        private readonly AtividadeRepository $atividades,
        private readonly ?FechamentoService $fechamento = null,
    ) {
    }

    public function consolidar(Contexto $c, string $gid, mixed $moeda, mixed $cambio, ?string $nome): array
    {
        $pol = new Politica($c);
        $g = $this->grupos->porId($gid);
        if (!$pol->verGrupo($g)) throw HttpException::naoEncontrado('Grupo não encontrado.');
        $regs = $this->lancamentos->doGrupo($gid);
        $assin = Assinatura::doGrupo($regs);
        $valida = isset($g['consolidacao']) && $g['consolidacao']['assinatura'] === Assinatura::doGrupo($regs, (int)$g['consolidacao']['em']);
        if (!$pol->consolidar($g, $valida)) throw HttpException::proibido('Só quem criou o grupo consolida; depois de consolidado, só o administrador refaz.');
        if (!RegrasLancamento::moedaValida($moeda)) throw new ErroValidacao('Moeda de consolidação inválida.');
        if (!is_object($cambio)) throw new ErroValidacao('Câmbio ausente.');

        // toda moeda com saldo no grupo precisa de câmbio efetivo (vet > 0)
        $saldos = CalculadoraSaldos::calcular($regs, ($g['simplificar'] ?? true) !== false);
        $falta = [];
        foreach ($saldos['liq'] as $ms) foreach ($ms as $m => $v) {
            if (!$v || $m === $moeda) continue;
            $x = $cambio->{$m} ?? null;
            if (!is_object($x) || !is_numeric($x->vet ?? null) || $x->vet <= 0) $falta[(string)$m] = true;
        }
        if ($falta) throw new ErroValidacao('Sem câmbio para ' . implode(', ', array_keys($falta)) . '.');

        $agora = (int)(microtime(true) * 1000);
        $ativos = count(array_filter($regs, fn($r) => empty($r['excluido'])));
        $cons = ['em' => $agora, 'por' => ['nome' => $nome ?: $c->email, 'email' => $c->email], 'moeda' => $moeda,
            'cambio' => $cambio, 'assinatura' => $assin, 'lancamentos' => $ativos];
        $taxas = [];
        if ($this->fechamento) {
            try { $cons['fechamento'] = $this->fechamento->registro($g, $regs, $cons); }
            catch (\Throwable $e) { error_log('SplitApp registro do fechamento: ' . $e->getMessage()); }
        }
        foreach (get_object_vars($cambio) as $m => $x) if ($m !== $moeda && is_object($x) && isset($x->vet)) $taxas[] = $m . ' ' . round((float)$x->vet, 6);
        $this->db->transaction(function () use ($gid, $cons, $c, $g, $moeda, $taxas, $agora) {
            $this->grupos->criarConsolidacao($gid, $cons, $c->usuarioId);
            $this->atividades->registrar($c->usuarioId, 'Lançamentos de ' . $g['nome'] . ' consolidados em ' . $moeda
                . ($taxas ? ' (câmbio congelado: ' . implode(', ', $taxas) . ')' : ''), null, $agora, $gid);
        });
        $g = $this->grupos->porId($gid);
        $g['fechamentoEmail'] = $this->enviarFechamento($c, $g, $regs);
        return $g;
    }

    /** Reenvia por e-mail o relatório da consolidação vigente (quem criou o grupo ou o administrador). */
    public function reenviar(Contexto $c, string $gid): array
    {
        $pol = new Politica($c);
        $g = $this->grupos->porId($gid);
        if (!$pol->verGrupo($g)) throw HttpException::naoEncontrado('Grupo não encontrado.');
        if (!$pol->configurarGrupo($g)) throw HttpException::proibido('Só quem criou o grupo ou o administrador reenvia o fechamento.');
        $regs = $this->lancamentos->doGrupo($gid);
        if (!isset($g['consolidacao']) || $g['consolidacao']['assinatura'] !== Assinatura::doGrupo($regs, (int)$g['consolidacao']['em']))
            throw new ErroValidacao('O grupo não tem consolidação válida; consolide de novo antes de enviar.');
        return $this->enviarFechamento($c, $g, $regs) ?? ['enviados' => 0, 'sem_email' => [], 'falhas' => [], 'erro' => 'E-mail não configurado.'];
    }

    /** o e-mail nunca derruba a consolidação: falhas viram aviso e ficam no histórico */
    private function enviarFechamento(Contexto $c, array $g, array $regs): ?array
    {
        if (!$this->fechamento) return null;
        try {
            $r = $this->fechamento->enviar($g, $regs, $g['consolidacao'], $c->email);
            if ($r === null) return null;
        } catch (\Throwable $e) {
            error_log('SplitApp fechamento por e-mail: ' . $e->getMessage());
            $r = ['enviados' => 0, 'sem_email' => [], 'falhas' => [], 'erro' => 'Não consegui montar o e-mail.'];
        }
        $txt = 'Relatório de fechamento de ' . $g['nome'] . ' enviado por e-mail a ' . $r['enviados'] . ($r['enviados'] === 1 ? ' pessoa' : ' pessoas')
            . ($r['sem_email'] ? ' (sem e-mail: ' . implode(', ', $r['sem_email']) . ')' : '')
            . ($r['falhas'] ? ' (falhou: ' . implode(', ', $r['falhas']) . ')' : '');
        try { $this->atividades->registrar($c->usuarioId, $txt, null, (int)(microtime(true) * 1000), $g['id']); } catch (\Throwable $e) { }
        return $r;
    }

    public function reabrir(Contexto $c, string $gid): array
    {
        $pol = new Politica($c);
        $g = $this->grupos->porId($gid);
        if (!$pol->verGrupo($g)) throw HttpException::naoEncontrado('Grupo não encontrado.');
        if (!$pol->reabrirConsolidacao()) throw HttpException::proibido('Só o administrador reabre o saldo calculado.');
        if (!isset($g['consolidacao'])) return $g;
        $agora = (int)(microtime(true) * 1000);
        $cons = $g['consolidacao'];
        $this->db->transaction(function () use ($gid, $agora, $c, $g, $cons) {
            $this->grupos->reabrirConsolidacao($gid, $agora);
            $this->atividades->registrar($c->usuarioId, 'Saldo calculado reaberto: ' . $g['nome'] . ' (consolidação de '
                . date('d/m/Y H:i', intdiv($cons['em'], 1000)) . ' em ' . $cons['moeda'] . ')', null, $agora, $gid);
        });
        return $this->grupos->porId($gid);
    }
}
