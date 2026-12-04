<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\Assinatura;
use SplitApp\Repository\AtividadeRepository;
use SplitApp\Repository\GrupoRepository;
use SplitApp\Repository\LancamentoRepository;

/**
 * Lembrete semanal do fechamento: a cada 7 dias contados da consolidação, quem ainda tem valor em aberto (paga ou
 * recebe, já descontados os acertos feitos depois) recebe o e-mail do fechamento com o PDF. Para quando todos
 * acertam ou quando o grupo é reaberto. Rodado pelo cron das notificações (bin/notificar.php).
 */
final class LembreteService
{
    public const INTERVALO_MS = 7 * 86400000;

    public function __construct(
        private readonly GrupoRepository $grupos,
        private readonly LancamentoRepository $lancamentos,
        private readonly AtividadeRepository $atividades,
        private readonly FechamentoService $fechamento,
    ) {
    }

    /** @return list<string> o que foi feito, para o log do cron */
    public function enviarDevidos(int $agora): array
    {
        $log = [];
        foreach ($this->grupos->consolidacoesVigentes() as $v) {
            try {
                $g = $this->grupos->porId((string)$v['grupo_id']);
                $c = $g['consolidacao'] ?? null;
                if (!$c || (int)$c['em'] !== (int)$v['em_ms'] || !empty($c['quitado'])) continue;
                if ($agora < (int)($c['lembrete_ms'] ?? $c['em']) + self::INTERVALO_MS) continue;
                $regs = $this->lancamentos->doGrupo($g['id']);
                if ($c['assinatura'] !== Assinatura::doGrupo($regs, (int)$c['em'])) continue;   // desatualizado: não lembra de valores errados
                $rel = $this->fechamento->montar($g, $regs, $c);
                $pend = array_map('strval', array_keys(array_filter($rel['restante'], fn($x) => $x !== 0)));
                $n = (int)($c['lembretes'] ?? 0);
                if (!$pend) { $this->grupos->marcarLembrete($g['id'], (int)$c['em'], $agora, $n, true); $log[] = $g['nome'] . ': quitado, sem lembretes'; continue; }
                $r = $this->fechamento->enviar($g, $regs, $c, null, $rel, $pend, true);
                if ($r === null) continue;   // e-mail desligado
                $this->grupos->marcarLembrete($g['id'], (int)$c['em'], $agora, $n + 1, false);
                $txt = 'Lembrete semanal do fechamento de ' . $g['nome'] . ' enviado a ' . $r['enviados'] . ($r['enviados'] === 1 ? ' pessoa' : ' pessoas')
                    . ($r['sem_email'] ? ' (sem e-mail: ' . implode(', ', $r['sem_email']) . ')' : '') . ($r['falhas'] ? ' (falhou: ' . implode(', ', $r['falhas']) . ')' : '');
                if (!empty($v['por_usuario'])) $this->atividades->registrar((string)$v['por_usuario'], $txt, null, $agora, $g['id']);
                $log[] = $txt;
            } catch (\Throwable $e) {
                $log[] = 'lembrete de ' . $v['grupo_id'] . ' falhou: ' . $e->getMessage();
            }
        }
        return $log;
    }
}
