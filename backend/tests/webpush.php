<?php
declare(strict_types=1);
// Confere a criptografia do Web Push com o exemplo da RFC 8291 (apêndice A) e a assinatura VAPID: php tests/webpush.php
require __DIR__ . '/../src/bootstrap.php';
use SplitApp\Infra\Push\WebPush as W;

$ok = 0; $falhou = 0;
$confere = function (string $nome, bool $c) use (&$ok, &$falhou) { $c ? $ok++ : $falhou++; echo ($c ? 'ok    ' : 'FALHOU') . " $nome\n"; };
$asPub = W::b64d('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
$asPriv = openssl_pkey_get_private(W::pemPrivada(W::b64d('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), $asPub));
$uaPub = W::b64d('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4');
$corpo = W::cifrar('When I grow up, I want to be a watermelon', $uaPub, W::b64d('BTBZMqHH6r4Tts7J_aSIgg'), $asPriv, W::b64d('DGv6ra1nlYgDCS1FRnbzlw'));
$esperado = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
$confere('cifra igual à da RFC 8291', W::b64e($corpo) === $esperado);

// decifra com a chave do navegador do exemplo (o caminho inverso), para conferir uma mensagem sorteada
$uaPriv = openssl_pkey_get_private(W::pemPrivada(W::b64d('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'), $uaPub));
$auth = W::b64d('BTBZMqHH6r4Tts7J_aSIgg');
$msg = json_encode(['titulo' => 'SplitApp · Eurasia', 'corpo' => 'Ney Obilheiro: Despesa adicionada: Táxi (MAD 228,72)']);
$c = W::cifrar($msg, $uaPub, $auth);
$sal = substr($c, 0, 16); $as = substr($c, 21, 65); $resto = substr($c, 86);
$ecdh = openssl_pkey_derive(openssl_pkey_get_public(W::pemPublica($as)), $uaPriv, 32);
$ikm = hash_hmac('sha256', "WebPush: info\x00" . $uaPub . $as . "\x01", hash_hmac('sha256', $ecdh, $auth, true), true);
$prk = hash_hmac('sha256', $ikm, $sal, true);
$cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\x00\x01", $prk, true), 0, 16);
$nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\x00\x01", $prk, true), 0, 12);
$claro = openssl_decrypt(substr($resto, 0, -16), 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, substr($resto, -16));
$confere('mensagem sorteada decifra igual', $claro === $msg . "\x02");

// VAPID: chaves criadas na primeira vez, JWT ES256 verificável com a chave pública
$arq = sys_get_temp_dir() . '/vapid-teste-' . getmypid() . '.json';
$w = new W($arq, 'https://splitapp.kovags.com/');
$pub = $w->chavePublica();
$confere('chave pública de 65 bytes', strlen(W::b64d($pub)) === 65);
$confere('arquivo de chaves só do dono', (fileperms($arq) & 0777) === 0600);
$confere('mesma chave na segunda vez', (new W($arq, 'x'))->chavePublica() === $pub);
$m = new ReflectionMethod(W::class, 'jwt'); $m->setAccessible(true);
[$h, $d, $s] = explode('.', $m->invoke($w, 'https://fcm.googleapis.com'));
$sig = W::b64d($s); $r = ltrim(substr($sig, 0, 32), "\x00"); $ss = ltrim(substr($sig, 32), "\x00");
$int = fn($v) => (ord($v[0]) & 0x80 ? "\x00" . $v : $v);
$r = $int($r); $ss = $int($ss);
$der = "\x30" . chr(4 + strlen($r) + strlen($ss)) . "\x02" . chr(strlen($r)) . $r . "\x02" . chr(strlen($ss)) . $ss;
$confere('JWT ES256 confere com a chave pública', openssl_verify("$h.$d", $der, W::pemPublica(W::b64d($pub)), OPENSSL_ALGO_SHA256) === 1);
$confere('aud e sub no JWT', ($j = json_decode(W::b64d($d), true)) && $j['aud'] === 'https://fcm.googleapis.com' && $j['sub'] === 'https://splitapp.kovags.com/');
unlink($arq);

$confere('aceita FCM', W::endpointValido('https://fcm.googleapis.com/fcm/send/abc'));
$confere('aceita Apple', W::endpointValido('https://web.push.apple.com/QK1abc'));
$confere('aceita Mozilla', W::endpointValido('https://updates.push.services.mozilla.com/wpush/v2/abc'));
$confere('recusa outro site', !W::endpointValido('https://evil.example.com/fcm.googleapis.com'));
$confere('recusa http', !W::endpointValido('http://fcm.googleapis.com/fcm/send/abc'));
echo "$ok ok, $falhou falharam\n";
exit($falhou ? 1 : 0);
