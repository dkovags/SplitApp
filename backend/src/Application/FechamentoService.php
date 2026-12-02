<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\CalculadoraSaldos;
use SplitApp\Infra\Email\Correio;
use SplitApp\Repository\PessoaRepository;

/**
 * Relatório de fechamento por e-mail: na consolidação (e quando alguém pede para reenviar), cada participante do grupo
 * recebe os saldos convertidos pelo câmbio congelado, o plano de pagamentos (com o Pix de quem recebe) e o câmbio usado,
 * com a situação dele em destaque no topo.
 */
final class FechamentoService
{
    public function __construct(
        private readonly ?Correio $correio,
        private readonly PessoaRepository $pessoas,
        private readonly string $donoEmail,
        private readonly string $urlApp,
    ) {
    }

    /** Envia a todos os participantes com e-mail. @return array{enviados:int,sem_email:list<string>,falhas:list<string>} */
    public function enviar(array $g, array $regs, array $cons, ?string $responderPara): ?array
    {
        if (!$this->correio) return null;
        $rel = $this->montar($g, $regs, $cons);
        $out = ['enviados' => 0, 'sem_email' => [], 'falhas' => []];
        foreach ($rel['pessoas'] as $id => $p) {
            $email = trim((string)($p['email'] ?? '')) ?: ($id === 'eu' ? $this->donoEmail : '');
            if ($email === '') { $out['sem_email'][] = $p['nome']; continue; }
            [$assunto, $html, $texto] = $this->mensagem($rel, $id);
            $this->correio->enviar($email, $assunto, $html, $texto, $responderPara) ? $out['enviados']++ : $out['falhas'][] = $p['nome'];
        }
        return $out;
    }

    /** saldos de cada pessoa, convertidos pelo câmbio congelado, e o plano de pagamentos (centavos da moeda de consolidação) */
    public function montar(array $g, array $regs, array $cons): array
    {
        $T = (string)$cons['moeda'];
        $cambio = is_object($cons['cambio']) ? get_object_vars($cons['cambio']) : (array)$cons['cambio'];
        $base = ['grupo' => $g['nome'], 'gid' => $g['id'], 'moeda' => $T, 'em' => (int)$cons['em'], 'por' => $cons['por']['nome'] ?? ($cons['por']['email'] ?? ''),
            'lancamentos' => (int)($cons['lancamentos'] ?? 0), 'cambio' => $cambio];
        // fechamento já registrado na consolidação: usa os valores congelados, mesmo que o grupo tenha mudado depois
        if (!empty($cons['fechamento'])) {
            $f = json_decode(json_encode($cons['fechamento']), true);
            foreach ($f['pessoas'] as $id => &$p) $p['email'] = ($this->pessoas->porId((string)$id)['email'] ?? '');
            unset($p);
            return self::comRestante($base + self::acertos($regs, (int)$cons['em'], $T) + ['pessoas' => $f['pessoas'], 'liq' => $f['liq'] ?? [], 'final' => $f['final'], 'plano' => $f['plano']]);
        }
        $vet = fn(string $m) => $m === $T ? 1.0 : (float)((is_object($cambio[$m] ?? null) ? $cambio[$m]->vet : ($cambio[$m]['vet'] ?? 0)) ?: 0);
        $em = (int)$cons['em'];   // o fechamento é o da época: acertos feitos depois ficam de fora
        $base += self::acertos($regs, $em, $T);
        $regs = array_values(array_filter($regs, fn($r) => !\SplitApp\Domain\Assinatura::acertoPosterior($r, $em)));
        $liq = CalculadoraSaldos::calcular($regs, ($g['simplificar'] ?? true) !== false)['liq'];
        $pessoas = [];
        foreach ($g['membros'] ?? [] as $id) {
            $doc = $this->pessoas->porId($id);
            $pessoas[$id] = ['nome' => $doc['nome'] ?? $id, 'email' => $doc['email'] ?? '', 'pix' => $doc['pix'] ?? ''];
        }
        $final = array_fill_keys(array_keys($pessoas), 0); $exato = $final;
        foreach ($pessoas as $id => $_) foreach ($liq[$id] ?? [] as $m => $v) if ($v) { $final[$id] += (int)round($v * $vet((string)$m)); $exato[$id] += $v * $vet((string)$m); }
        self::fecharCentavos($final, $exato);
        $liq = array_map(fn($ms) => array_filter($ms), array_intersect_key($liq, $pessoas));
        return self::comRestante($base + ['pessoas' => $pessoas, 'liq' => $liq, 'final' => $final, 'plano' => self::plano($final)]);
    }

    /** acertos registrados depois do fechamento, na moeda dele */
    private static function acertos(array $regs, int $em, string $T): array
    {
        $out = [];
        foreach ($regs as $r) if (empty($r['excluido']) && \SplitApp\Domain\Assinatura::acertoPosterior($r, $em) && ($r['moeda'] ?? '') === $T)
            $out[] = ['de' => $r['de'], 'para' => $r['para'], 'valor' => (int)$r['valor'], 'data' => $r['data'] ?? null];
        usort($out, fn($a, $b) => strcmp((string)$a['data'], (string)$b['data']));
        return ['acertos' => $out];
    }

    /** o que ainda falta depois dos acertos e o plano para isso */
    private static function comRestante(array $r): array
    {
        $rest = $r['final'];
        foreach ($r['acertos'] as $a) { $rest[$a['de']] = ($rest[$a['de']] ?? 0) + $a['valor']; $rest[$a['para']] = ($rest[$a['para']] ?? 0) - $a['valor']; }
        return $r + ['restante' => $rest, 'planoRestante' => self::plano($rest)];
    }

    /** o que fica gravado na consolidação: nomes e Pix da época, saldos por moeda, saldo convertido e plano (sem e-mails) */
    public function registro(array $g, array $regs, array $cons): array
    {
        $r = $this->montar($g, $regs, $cons);
        $ps = [];
        foreach ($r['pessoas'] as $id => $p) $ps[$id] = ['nome' => $p['nome'], 'pix' => $p['pix']];
        return ['pessoas' => (object)$ps, 'liq' => (object)array_map(fn($ms) => (object)$ms, $r['liq']), 'final' => (object)$r['final'], 'plano' => $r['plano']];
    }

    /** o centavo que sobra do arredondamento (a soma tem de ser zero) vai para quem ficou mais longe do exato, igual ao app */
    public static function fecharCentavos(array &$final, array $exato): void
    {
        $r = -array_sum($final);
        if ($r === 0 || !$final) return;
        $ks = array_map('strval', array_keys($final));
        usort($ks, fn($a, $b) => $r > 0 ? (($exato[$b] - $final[$b]) <=> ($exato[$a] - $final[$a])) : (($exato[$a] - $final[$a]) <=> ($exato[$b] - $final[$b])));
        for ($i = 0; $r !== 0; $i++) { $d = $r > 0 ? 1 : -1; $final[$ks[$i % count($ks)]] += $d; $r -= $d; }
    }

    /** menor número de pagamentos: maior devedor paga ao maior credor (o mesmo do app) */
    public static function plano(array $final): array
    {
        $dev = []; $cre = [];
        foreach ($final as $p => $v) { if ($v < 0) $dev[] = [$p, -$v]; elseif ($v > 0) $cre[] = [$p, $v]; }
        $out = [];
        while ($dev && $cre) {
            usort($dev, fn($a, $b) => $b[1] <=> $a[1]); usort($cre, fn($a, $b) => $b[1] <=> $a[1]);
            $v = min($dev[0][1], $cre[0][1]);
            if ($v > 0) $out[] = ['de' => $dev[0][0], 'para' => $cre[0][0], 'valor' => $v];
            $dev[0][1] -= $v; $cre[0][1] -= $v;
            if ($dev[0][1] <= 0) array_shift($dev);
            if ($cre[0][1] <= 0) array_shift($cre);
        }
        return $out;
    }

    public static function dinheiro(int|float $centavos, string $m): string
    {
        $dec = in_array($m, ['HUF', 'JPY', 'CLP', 'KRW'], true) ? 0 : 2;
        $sim = ['BRL' => 'R$', 'USD' => 'US$', 'EUR' => '€', 'GBP' => '£'][$m] ?? $m;
        $n = number_format(abs($centavos) / 100, $dec, ',', '.');
        return ($centavos < 0 ? '−' : '') . $sim . ' ' . $n;
    }

    /** assunto, HTML e texto para uma pessoa */
    public function mensagem(array $r, string $eu): array
    {
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $T = $r['moeda']; $nome = fn($id) => $r['pessoas'][$id]['nome'] ?? $id;
        $quando = (new \DateTimeImmutable('@' . intdiv($r['em'], 1000)))->setTimezone(new \DateTimeZone('America/Sao_Paulo'))->format('d/m/Y \à\s H:i');
        $pl = $r['planoRestante'] ?? $r['plano'];
        $pagos = $r['acertos'] ?? [];
        $meus = array_values(array_filter($pl, fn($x) => $x['de'] === $eu));
        $recebo = array_values(array_filter($pl, fn($x) => $x['para'] === $eu));
        if ($meus) {
            $tot = array_sum(array_column($meus, 'valor'));
            $resumo = 'Você paga ' . self::dinheiro($tot, $T);
            $detalhe = array_map(fn($x) => self::dinheiro($x['valor'], $T) . ' a ' . $nome($x['para']) . ($r['pessoas'][$x['para']]['pix'] ? ' (Pix: ' . $r['pessoas'][$x['para']]['pix'] . ')' : ''), $meus);
        } elseif ($recebo) {
            $tot = array_sum(array_column($recebo, 'valor'));
            $resumo = 'Você recebe ' . self::dinheiro($tot, $T);
            $detalhe = array_map(fn($x) => self::dinheiro($x['valor'], $T) . ' de ' . $nome($x['de']), $recebo);
        } else {
            $resumo = 'Você está quite'; $detalhe = [($r['final'][$eu] ?? 0) && $pagos ? 'Os pagamentos já registrados acertaram a sua parte.' : 'Nada a pagar nem a receber.'];
        }
        if ($pagos && ($meus || $recebo)) $detalhe[] = 'Já descontados os pagamentos feitos depois do fechamento.';
        $assunto = 'Fechamento de ' . $r['grupo'] . ': ' . mb_strtolower(mb_substr($resumo, 0, 1)) . mb_substr($resumo, 1);
        $link = $this->urlApp . '#/g/' . rawurlencode($r['gid']) . '/saldos';

        $cor = '#0f3d3e';
        $td = 'padding:8px 10px;border-bottom:1px solid #e3e8e6;font-size:14px;vertical-align:top';
        $th = 'padding:8px 10px;border-bottom:2px solid ' . $cor . ';font-size:12px;text-align:left;color:' . $cor . ';text-transform:uppercase;letter-spacing:.03em';
        $planoHtml = $pl ? implode('', array_map(fn($x) => '<tr><td style="' . $td . '">' . $h($nome($x['de'])) . '</td><td style="' . $td . '">' . $h($nome($x['para']))
            . ($r['pessoas'][$x['para']]['pix'] ? '<br><span style="color:#5d6762;font-size:12px">Pix: ' . $h($r['pessoas'][$x['para']]['pix']) . '</span>' : '') . '</td><td style="' . $td . ';text-align:right;white-space:nowrap"><b>'
            . $h(self::dinheiro($x['valor'], $T)) . '</b></td></tr>', $pl)) : '<tr><td style="' . $td . '" colspan="3">Ninguém deve mais nada.</td></tr>';
        $dt = fn($d) => $d ? implode('/', array_reverse(explode('-', (string)$d))) : '';
        $pagosHtml = implode('', array_map(fn($a) => '<tr><td style="' . $td . '">' . $h($dt($a['data'])) . '</td><td style="' . $td . '">' . $h($nome($a['de'])) . ' → ' . $h($nome($a['para'])) . '</td><td style="' . $td . ';text-align:right;white-space:nowrap">' . $h(self::dinheiro($a['valor'], $T)) . '</td></tr>', $pagos));
        $saldosHtml = '';
        foreach ($r['pessoas'] as $id => $p) {
            $partes = [];
            foreach ($r['liq'][$id] ?? [] as $m => $v) if ($v) $partes[] = self::dinheiro($v, (string)$m);
            $f = $r['final'][$id];
            $saldosHtml .= '<tr><td style="' . $td . '"><b>' . $h($p['nome']) . '</b>' . ($partes ? '<br><span style="color:#5d6762;font-size:12px">' . $h(implode(' · ', $partes)) . '</span>' : '') . '</td><td style="' . $td . ';text-align:right;white-space:nowrap;color:'
                . ($f < 0 ? '#b3261e' : ($f > 0 ? '#1e7a4c' : '#5d6762')) . '"><b>' . ($f > 0 ? 'recebe ' : ($f < 0 ? 'paga ' : '')) . $h(self::dinheiro(abs($f), $T)) . '</b></td></tr>';
        }
        $cambioHtml = '';
        foreach ($r['cambio'] as $m => $x) {
            if ($m === $T) continue;
            $x = (array)$x;
            if (empty($x['vet'])) continue;
            $cambioHtml .= '<tr><td style="' . $td . '">' . $h($m) . '</td><td style="' . $td . ';text-align:right">' . (isset($x['comercial']) ? number_format((float)$x['comercial'], 4, ',', '.') : '–') . '</td><td style="' . $td . ';text-align:right">'
                . (isset($x['tarifaPct']) ? number_format((float)$x['tarifaPct'] * 100, 2, ',', '.') . '%' : '–') . '</td><td style="' . $td . ';text-align:right"><b>' . number_format((float)$x['vet'], 4, ',', '.') . '</b></td></tr>';
        }
        $tabela = fn(string $cab, string $corpo) => '<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:6px 0 18px"><thead><tr>' . $cab . '</tr></thead><tbody>' . $corpo . '</tbody></table>';
        $html = '<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f2f5f4;font-family:Arial,Helvetica,sans-serif;color:#1b2421">'
            . '<div style="max-width:620px;margin:0 auto;padding:20px 14px">'
            . '<div style="background:' . $cor . ';color:#fff;border-radius:14px 14px 0 0;padding:18px 20px"><div style="font-size:13px;opacity:.8">SplitApp · fechamento</div><div style="font-size:22px;font-weight:bold;margin-top:4px">' . $h($r['grupo']) . '</div>'
            . '<div style="font-size:13px;opacity:.85;margin-top:6px">Consolidado em ' . $h($quando) . ($r['por'] ? ' por ' . $h($r['por']) : '') . ' · em ' . $h($T) . ' · ' . $r['lancamentos'] . ' lançamentos</div></div>'
            . '<div style="background:#fff;border-radius:0 0 14px 14px;padding:18px 20px">'
            . '<div style="background:#eef4f2;border-radius:10px;padding:14px 16px;margin-bottom:18px"><div style="font-size:12px;color:#5d6762">' . $h($nome($eu)) . '</div><div style="font-size:20px;font-weight:bold;margin:2px 0 6px">' . $h($resumo) . '</div>'
            . implode('', array_map(fn($l) => '<div style="font-size:14px">' . $h($l) . '</div>', $detalhe)) . '</div>'
            . ($pagos ? '<div style="font-size:15px;font-weight:bold;margin-top:4px">Pagamentos feitos depois do fechamento</div>' . $tabela('<th style="' . $th . '">Data</th><th style="' . $th . '">Quem pagou a quem</th><th style="' . $th . ';text-align:right">Valor</th>', $pagosHtml) : '')
            . '<div style="font-size:15px;font-weight:bold;margin-top:4px">' . ($pagos ? 'Quem ainda paga quem' : 'Quem paga quem') . '</div>'
            . $tabela('<th style="' . $th . '">Paga</th><th style="' . $th . '">Recebe</th><th style="' . $th . ';text-align:right">Valor</th>', $planoHtml)
            . '<div style="font-size:15px;font-weight:bold">Saldo de cada um no fechamento</div>'
            . $tabela('<th style="' . $th . '">Pessoa (saldo por moeda)</th><th style="' . $th . ';text-align:right">Em ' . $h($T) . '</th>', $saldosHtml)
            . ($cambioHtml ? '<div style="font-size:15px;font-weight:bold">Câmbio congelado</div>' . $tabela('<th style="' . $th . '">Moeda</th><th style="' . $th . ';text-align:right">Comercial</th><th style="' . $th . ';text-align:right">Tarifas</th><th style="' . $th . ';text-align:right">Efetivo</th>', $cambioHtml) : '')
            . '<div style="text-align:center;margin:8px 0 4px"><a href="' . $h($link) . '" style="display:inline-block;background:' . $cor . ';color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Ver no SplitApp</a></div>'
            . '</div><div style="font-size:12px;color:#5d6762;text-align:center;margin-top:12px">Você recebeu este e-mail por participar do grupo ' . $h($r['grupo']) . ' no SplitApp. Os valores usam o câmbio congelado na consolidação.</div></div></body></html>';

        $texto = "SplitApp · fechamento de {$r['grupo']}\nConsolidado em $quando" . ($r['por'] ? " por {$r['por']}" : '') . " · em $T\n\n$resumo\n" . implode("\n", array_map(fn($l) => "  $l", $detalhe))
            . ($pagos ? "\n\nPagamentos feitos depois do fechamento:\n" . implode("\n", array_map(fn($a) => '  ' . $dt($a['data']) . ' ' . $nome($a['de']) . ' → ' . $nome($a['para']) . ': ' . self::dinheiro($a['valor'], $T), $pagos)) : '')
            . "\n\n" . ($pagos ? 'Quem ainda paga quem' : 'Quem paga quem') . ":\n" . ($pl ? implode("\n", array_map(fn($x) => '  ' . $nome($x['de']) . ' → ' . $nome($x['para']) . ': ' . self::dinheiro($x['valor'], $T) . ($r['pessoas'][$x['para']]['pix'] ? ' (Pix: ' . $r['pessoas'][$x['para']]['pix'] . ')' : ''), $pl)) : '  Ninguém deve mais nada.')
            . "\n\nSaldo de cada um no fechamento, em $T:\n" . implode("\n", array_map(fn($id) => '  ' . $nome($id) . ': ' . ($r['final'][$id] > 0 ? 'recebe ' : ($r['final'][$id] < 0 ? 'paga ' : '')) . self::dinheiro(abs($r['final'][$id]), $T), array_keys($r['pessoas'])))
            . "\n\nVer no SplitApp: $link\n";
        return [$assunto, $html, $texto];
    }
}
