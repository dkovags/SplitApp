<?php
declare(strict_types=1);

// Envia as notificações agrupadas (o que mudou nos grupos desde o último envio). Cron a cada 10 minutos:
//   */10 * * * * /usr/local/bin/php /caminho/da/api/bin/notificar.php >/dev/null 2>&1
require __DIR__ . '/../src/bootstrap.php';

use SplitApp\App;
use SplitApp\Application\Config;

$trava = fopen(sys_get_temp_dir() . '/splitapp-notificar.lock', 'c');
if (!$trava || !flock($trava, LOCK_EX | LOCK_NB)) exit(0);   // o envio anterior ainda está rodando
// publicação automática: a mesma tarefa procura o clone do cPanel (~/repositories/*) deste repositório e roda
// o atualizar.sh dele, que publica a versão nova da main quando houver. Falha aqui não impede as notificações.
$home = getenv('HOME') ?: '/home/kovagsco';
foreach (glob($home . '/repositories/*/backend/bin/atualizar.sh') ?: [] as $script) {
    if (!str_contains((string)@file_get_contents(dirname($script, 3) . '/.git/config'), 'dkovags/SplitApp')) continue;
    $saida = [];
    exec('/bin/bash ' . escapeshellarg($script) . ' 2>&1', $saida);
    if ($saida) echo implode("\n", $saida), "\n";
    break;
}

$config = Config::carregar(__DIR__ . '/../config/config.php');
$db = App::conectar($config);
$r = App::notificacoes($config, $db)->enviarPendentes();
echo date('c') . " usuarios={$r['usuarios']} avisos={$r['avisos']} falhas={$r['falhas']}\n";
// lembrete semanal do fechamento a quem ainda tem valor em aberto
foreach (App::lembretes($config, $db)->enviarDevidos((int)(microtime(true) * 1000)) as $l) echo date('c') . " $l\n";
