<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Infra\Db\Database;

final class UsuarioRepository
{
    public function __construct(private readonly Database $db)
    {
    }

    /** Cria ou atualiza o usuário que acabou de entrar pelo Google. @return string id */
    public function registrarLogin(string $email, ?string $nome, ?string $foto, ?string $googleSub): string
    {
        $l = $this->db->one(
            'insert into splitapp.usuarios (email, nome, foto, google_sub, ultimo_acesso) values (?, ?, ?, ?, now())
             on conflict (email) do update set nome = coalesce(excluded.nome, splitapp.usuarios.nome),
               foto = coalesce(excluded.foto, splitapp.usuarios.foto),
               google_sub = coalesce(excluded.google_sub, splitapp.usuarios.google_sub), ultimo_acesso = now()
             returning id', [$email, $nome, $foto, $googleSub]);
        return (string)$l['id'];
    }
}
