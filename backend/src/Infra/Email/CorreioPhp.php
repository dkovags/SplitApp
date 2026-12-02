<?php
declare(strict_types=1);

namespace SplitApp\Infra\Email;

/** E-mail pelo mail() do PHP da hospedagem (o servidor do kovags.com entrega), em texto e HTML. */
final class CorreioPhp implements Correio
{
    public function __construct(private readonly string $remetente, private readonly string $nomeRemetente = 'SplitApp')
    {
    }

    public function enviar(string $para, string $assunto, string $html, string $texto, ?string $responderPara = null): bool
    {
        if (!filter_var($para, FILTER_VALIDATE_EMAIL)) return false;
        $limite = 'sa' . bin2hex(random_bytes(8));
        $cab = [
            'MIME-Version: 1.0',
            'From: ' . self::cabecalho($this->nomeRemetente) . ' <' . $this->remetente . '>',
            'Content-Type: multipart/alternative; boundary="' . $limite . '"',
            'X-Mailer: SplitApp',
        ];
        if ($responderPara && filter_var($responderPara, FILTER_VALIDATE_EMAIL)) $cab[] = 'Reply-To: ' . $responderPara;
        $corpo = "--$limite\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($texto)) . "--$limite\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($html)) . "--$limite--\r\n";
        return @mail($para, self::cabecalho($assunto), $corpo, implode("\r\n", $cab), '-f' . $this->remetente);
    }

    private static function cabecalho(string $s): string
    {
        return '=?UTF-8?B?' . base64_encode($s) . '?=';
    }
}
