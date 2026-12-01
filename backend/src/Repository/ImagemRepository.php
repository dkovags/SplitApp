<?php
declare(strict_types=1);

namespace SplitApp\Repository;

use SplitApp\Infra\Db\Database;

/** Prints e comprovantes (bytes no banco, servidos pela API). */
final class ImagemRepository
{
    public function __construct(private readonly Database $db)
    {
    }

    public function criar(string $id, string $usuarioId, ?string $grupoId, string $tipo, ?string $nome, string $mime,
                          ?int $largura, ?int $altura, string $bytes): void
    {
        $this->db->execute(
            "insert into splitapp.imagens (id, usuario_id, grupo_id, tipo, nome, mime, largura, altura, conteudo)
             values (?, ?::uuid, ?, ?, ?, ?, ?, ?, decode(?, 'base64'))",
            [$id, $usuarioId, $grupoId, $tipo, $nome, $mime, $largura, $altura, base64_encode($bytes)]);
    }

    /** Metadados, sem o conteúdo. */
    public function info(string $id): ?array
    {
        return $this->db->one('select id, usuario_id, grupo_id, mime, nome from splitapp.imagens where id = ?', [$id]);
    }

    public function conteudo(string $id): ?string
    {
        $l = $this->db->one("select encode(conteudo, 'base64') as b64 from splitapp.imagens where id = ?", [$id]);
        return $l ? base64_decode(str_replace(["\n", "\r"], '', (string)$l['b64'])) : null;
    }
}
