<?php
declare(strict_types=1);

namespace SplitApp\Application;

/** Quem está fazendo a requisição: usuário da sessão, a pessoa ligada ao e-mail dele e se é o dono. */
final class Contexto
{
    public function __construct(
        public readonly string $usuarioId,
        public readonly string $email,
        public readonly ?string $nome,
        public readonly bool $admin,
        public readonly ?string $pessoaId,
    ) {
    }

    public function paraApi(): array
    {
        return ['uid' => $this->usuarioId, 'email' => $this->email, 'nome' => $this->nome,
            'admin' => $this->admin, 'pessoa' => $this->pessoaId];
    }
}
