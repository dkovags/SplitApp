<?php
declare(strict_types=1);

namespace SplitApp\Infra\Push;

/**
 * Web Push sem dependências: criptografia aes128gcm (RFC 8291/8188) e assinatura VAPID (RFC 8292), só com o OpenSSL.
 * As chaves VAPID são criadas no servidor na primeira vez e guardadas num arquivo fora do Git (config/vapid.json).
 */
final class WebPush
{
    /** serviços de push aceitos (evita que a API faça pedidos a endereços arbitrários) */
    private const HOSTS = '/^(fcm\.googleapis\.com|android\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]+\.push\.samsungbrowser\.com)$/i';
    private const SPKI_P256 = '3059301306072a8648ce3d020106082a8648ce3d030107034200';

    private ?array $chaves = null;

    public function __construct(private readonly string $arquivoChaves, private readonly string $assunto)
    {
    }

    public static function endpointValido(string $endpoint): bool
    {
        $p = parse_url($endpoint);
        return ($p['scheme'] ?? '') === 'https' && isset($p['host']) && preg_match(self::HOSTS, $p['host']) === 1 && strlen($endpoint) <= 1000;
    }

    /** Chave pública VAPID (base64url, ponto não comprimido de 65 bytes), que o navegador usa ao se inscrever. */
    public function chavePublica(): string
    {
        return $this->chaves()['publica'];
    }

    /**
     * Envia uma mensagem a uma inscrição. Devolve o status HTTP do serviço de push (201 = aceito; 404/410 = inscrição
     * que não existe mais) ou 0 se não conseguiu falar com ele.
     */
    public function enviar(string $endpoint, string $p256dh, string $auth, string $mensagem, int $ttl = 86400): int
    {
        if (!self::endpointValido($endpoint)) return 0;
        $corpo = self::cifrar($mensagem, self::b64d($p256dh), self::b64d($auth));
        $p = parse_url($endpoint);
        $jwt = $this->jwt($p['scheme'] . '://' . $p['host']);
        $ch = curl_init($endpoint);
        curl_setopt_array($ch, [
            CURLOPT_POST => true, CURLOPT_POSTFIELDS => $corpo, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15,
            CURLOPT_HTTPHEADER => ['Content-Type: application/octet-stream', 'Content-Encoding: aes128gcm', 'TTL: ' . $ttl, 'Urgency: normal',
                'Authorization: vapid t=' . $jwt . ', k=' . $this->chavePublica()],
        ]);
        curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return $status;
    }

    /**
     * Corpo cifrado aes128gcm. $chaveEfemera e $sal só para testes (vetores da RFC 8291); em uso, são sorteados.
     * @param \OpenSSLAsymmetricKey|null $chaveEfemera
     */
    public static function cifrar(string $mensagem, string $uaPublica, string $segredoAuth, $chaveEfemera = null, ?string $sal = null): string
    {
        if (strlen($uaPublica) !== 65 || $uaPublica[0] !== "\x04" || strlen($segredoAuth) !== 16) throw new \InvalidArgumentException('Inscrição inválida.');
        $eph = $chaveEfemera ?? openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
        $asPublica = self::pontoPublico($eph);
        $uaChave = openssl_pkey_get_public(self::pemPublica($uaPublica));
        $ecdh = openssl_pkey_derive($uaChave, $eph, 32);
        if ($ecdh === false) throw new \RuntimeException('Falha no ECDH.');
        $prkChave = hash_hmac('sha256', $ecdh, $segredoAuth, true);
        $ikm = hash_hmac('sha256', "WebPush: info\x00" . $uaPublica . $asPublica . "\x01", $prkChave, true);
        $sal ??= random_bytes(16);
        $prk = hash_hmac('sha256', $ikm, $sal, true);
        $cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\x00\x01", $prk, true), 0, 16);
        $nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\x00\x01", $prk, true), 0, 12);
        $tag = '';
        $cifrado = openssl_encrypt($mensagem . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        return $sal . pack('N', 4096) . chr(65) . $asPublica . $cifrado . $tag;
    }

    private function jwt(string $publico): string
    {
        $c = $this->chaves();
        $cab = self::b64e(json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
        $dados = self::b64e(json_encode(['aud' => $publico, 'exp' => time() + 12 * 3600, 'sub' => $this->assunto], JSON_UNESCAPED_SLASHES));
        openssl_sign($cab . '.' . $dados, $der, openssl_pkey_get_private($c['privada']), OPENSSL_ALGO_SHA256);
        return $cab . '.' . $dados . '.' . self::b64e(self::derParaBruta($der));
    }

    private function chaves(): array
    {
        if ($this->chaves) return $this->chaves;
        if (is_file($this->arquivoChaves)) {
            $j = json_decode((string)file_get_contents($this->arquivoChaves), true);
            if (is_array($j) && isset($j['publica'], $j['privada'])) return $this->chaves = $j;
        }
        $k = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']);
        openssl_pkey_export($k, $pem);
        $this->chaves = ['publica' => self::b64e(self::pontoPublico($k)), 'privada' => $pem, 'criada' => date('c')];
        $tmp = $this->arquivoChaves . '.tmp';
        file_put_contents($tmp, json_encode($this->chaves), LOCK_EX);
        @chmod($tmp, 0600);
        rename($tmp, $this->arquivoChaves);
        return $this->chaves;
    }

    /** @param \OpenSSLAsymmetricKey $k */
    private static function pontoPublico($k): string
    {
        $d = openssl_pkey_get_details($k)['ec'];
        return "\x04" . str_pad($d['x'], 32, "\x00", STR_PAD_LEFT) . str_pad($d['y'], 32, "\x00", STR_PAD_LEFT);
    }

    public static function pemPublica(string $ponto): string
    {
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode(hex2bin(self::SPKI_P256) . $ponto), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    /** chave privada P-256 a partir do escalar d e do ponto público (só para testes) */
    public static function pemPrivada(string $d, string $ponto): string
    {
        $der = hex2bin('30770201010420') . $d . hex2bin('a00a06082a8648ce3d030107a144034200') . $ponto;
        return "-----BEGIN EC PRIVATE KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END EC PRIVATE KEY-----\n";
    }

    /** assinatura ECDSA em DER → r||s (64 bytes), como o JWT pede */
    private static function derParaBruta(string $der): string
    {
        $pos = 2;
        if (ord($der[1]) & 0x80) $pos += ord($der[1]) & 0x7f;
        $partes = [];
        for ($i = 0; $i < 2; $i++) {
            $tam = ord($der[$pos + 1]);
            $v = ltrim(substr($der, $pos + 2, $tam), "\x00");
            $partes[] = str_pad($v, 32, "\x00", STR_PAD_LEFT);
            $pos += 2 + $tam;
        }
        return $partes[0] . $partes[1];
    }

    public static function b64e(string $b): string
    {
        return rtrim(strtr(base64_encode($b), '+/', '-_'), '=');
    }

    public static function b64d(string $s): string
    {
        return (string)base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4));
    }
}
