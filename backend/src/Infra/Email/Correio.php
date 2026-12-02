<?php
declare(strict_types=1);

namespace SplitApp\Infra\Email;

/** Envio de e-mail (texto e HTML). */
interface Correio
{
    public function enviar(string $para, string $assunto, string $html, string $texto, ?string $responderPara = null): bool;
}
