<?php
declare(strict_types=1);

namespace SplitApp\Infra\Pdf;

/**
 * Gerador de PDF mínimo, sem dependências: páginas A4, Helvetica (normal e negrito) em WinAnsi (acentos do português),
 * texto, linhas e retângulos. Suficiente para relatórios em tabela; coordenadas em pontos, com y a partir do topo.
 */
final class PdfSimples
{
    public const LARGURA = 595.28;
    public const ALTURA = 841.89;

    private const W_NORMAL = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
    private const W_NEGRITO = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

    /** @var list<string> */
    private array $paginas = [];
    private string $atual = '';

    public function novaPagina(): void
    {
        if ($this->atual !== '' || $this->paginas) $this->paginas[] = $this->atual;
        $this->atual = '';
    }

    /** texto em cp1252, com as trocas dos caracteres que a Helvetica padrão não tem */
    public static function cp1252(string $s): string
    {
        $s = strtr($s, ['→' => '->', '−' => '-', '–' => '-', '—' => '-', '✓' => 'v', "\u{00a0}" => ' ', '…' => '...']);
        $r = @iconv('UTF-8', 'Windows-1252//TRANSLIT', $s);
        return $r === false ? (string)mb_convert_encoding($s, 'Windows-1252', 'UTF-8') : $r;
    }

    public static function largura(string $s, float $tam, bool $negrito = false): float
    {
        $w = $negrito ? self::W_NEGRITO : self::W_NORMAL;
        $t = 0;
        foreach (str_split(self::cp1252($s)) as $c) {
            $o = ord($c);
            $t += ($o >= 32 && $o <= 126) ? $w[$o - 32] : ($o >= 0xC0 ? ($o >= 0xE0 ? 556 : 700) : 556);
        }
        return $t * $tam / 1000;
    }

    /** @param string $alinha 'e' (esquerda), 'd' (direita) ou 'c' (centro); $x é a borda correspondente */
    public function texto(float $x, float $y, string $s, float $tam = 10, bool $negrito = false, array $cor = [0.1, 0.13, 0.12], string $alinha = 'e'): void
    {
        if ($s === '') return;
        if ($alinha === 'd') $x -= self::largura($s, $tam, $negrito);
        elseif ($alinha === 'c') $x -= self::largura($s, $tam, $negrito) / 2;
        $txt = strtr(self::cp1252($s), ['\\' => '\\\\', '(' => '\\(', ')' => '\\)', "\r" => '', "\n" => ' ']);
        $this->atual .= sprintf("BT %.3F %.3F %.3F rg /%s %.2F Tf %.2F %.2F Td (%s) Tj ET\n",
            $cor[0], $cor[1], $cor[2], $negrito ? 'F2' : 'F1', $tam, $x, self::ALTURA - $y, $txt);
    }

    /** quebra o texto em linhas que caibam na largura; devolve as linhas */
    public static function quebrar(string $s, float $larg, float $tam, bool $negrito = false): array
    {
        $out = []; $linha = '';
        foreach (preg_split('/\s+/u', trim($s)) ?: [] as $p) {
            $teste = $linha === '' ? $p : "$linha $p";
            if ($linha !== '' && self::largura($teste, $tam, $negrito) > $larg) { $out[] = $linha; $linha = $p; }
            else $linha = $teste;
        }
        if ($linha !== '') $out[] = $linha;
        return $out;
    }

    public function linha(float $x1, float $y1, float $x2, float $y2, array $cor = [0.85, 0.88, 0.87], float $esp = 0.6): void
    {
        $this->atual .= sprintf("%.3F %.3F %.3F RG %.2F w %.2F %.2F m %.2F %.2F l S\n", $cor[0], $cor[1], $cor[2], $esp, $x1, self::ALTURA - $y1, $x2, self::ALTURA - $y2);
    }

    public function retangulo(float $x, float $y, float $l, float $a, array $cor): void
    {
        $this->atual .= sprintf("%.3F %.3F %.3F rg %.2F %.2F %.2F %.2F re f\n", $cor[0], $cor[1], $cor[2], $x, self::ALTURA - $y - $a, $l, $a);
    }

    public function gerar(string $titulo = ''): string
    {
        $pags = $this->paginas; $pags[] = $this->atual;
        $objs = [];
        $objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        $objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
        $objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
        $kids = []; $n = 5;
        foreach ($pags as $c) {
            $dados = function_exists('gzcompress') ? gzcompress($c) : $c;
            $filtro = function_exists('gzcompress') ? ' /Filter /FlateDecode' : '';
            $objs[$n + 1] = '<< /Length ' . strlen($dados) . $filtro . " >>\nstream\n" . $dados . "\nendstream";
            $objs[$n] = sprintf('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2F %.2F] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents %d 0 R >>', self::LARGURA, self::ALTURA, $n + 1);
            $kids[] = "$n 0 R"; $n += 2;
        }
        $objs[2] = '<< /Type /Pages /Kids [' . implode(' ', $kids) . '] /Count ' . count($kids) . ' >>';
        $info = $n;
        $objs[$info] = '<< /Title (' . strtr(self::cp1252($titulo), ['\\' => '\\\\', '(' => '\\(', ')' => '\\)']) . ') /Producer (SplitApp) >>';
        ksort($objs);
        $pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"; $pos = [];
        foreach ($objs as $i => $o) { $pos[$i] = strlen($pdf); $pdf .= "$i 0 obj\n$o\nendobj\n"; }
        $xref = strlen($pdf);
        $pdf .= "xref\n0 " . ($info + 1) . "\n0000000000 65535 f \n";
        for ($i = 1; $i <= $info; $i++) $pdf .= sprintf("%010d 00000 n \n", $pos[$i]);
        return $pdf . "trailer\n<< /Size " . ($info + 1) . " /Root 1 0 R /Info $info 0 R >>\nstartxref\n$xref\n%%EOF\n";
    }
}
