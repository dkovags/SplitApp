<?php
declare(strict_types=1);

namespace SplitApp\Application;

/** Configuração (config/config.php ou variáveis de ambiente SPLITAPP_*). */
final class Config
{
    public function __construct(private readonly array $dados)
    {
    }

    public static function carregar(string $arquivo): self
    {
        $base = is_file($arquivo) ? require $arquivo : [];
        $env = fn(string $k) => ($v = getenv($k)) === false ? null : $v;
        $sobrepor = [
            'db.driver' => $env('SPLITAPP_DB_DRIVER'),
            'db.url' => $env('SPLITAPP_DB_URL'),
            'app.ambiente' => $env('SPLITAPP_AMBIENTE'),
            'google.client_id' => $env('SPLITAPP_GOOGLE_CLIENT_ID'),
            'google.client_secret' => $env('SPLITAPP_GOOGLE_CLIENT_SECRET'),
        ];
        foreach ($sobrepor as $k => $v) {
            if ($v === null) continue;
            [$a, $b] = explode('.', $k);
            $base[$a][$b] = $v;
        }
        return new self($base);
    }

    public function get(string $caminho, mixed $padrao = null): mixed
    {
        $v = $this->dados;
        foreach (explode('.', $caminho) as $p) {
            if (!is_array($v) || !array_key_exists($p, $v)) return $padrao;
            $v = $v[$p];
        }
        return $v;
    }

    public function exigir(string $caminho): mixed
    {
        $v = $this->get($caminho);
        if ($v === null || $v === '') throw new \RuntimeException("Configuração ausente: $caminho");
        return $v;
    }

    public function dev(): bool
    {
        return $this->get('app.ambiente') === 'dev';
    }
}
