<?php
declare(strict_types=1);

namespace SplitApp\Domain;

/** Regra de negócio violada: vira HTTP 422 com a mensagem para o usuário. */
final class ErroValidacao extends \DomainException
{
}
