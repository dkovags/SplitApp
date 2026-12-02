<?php
declare(strict_types=1);

// Envia as notificações agrupadas (o que mudou nos grupos desde o último envio). Cron a cada 10 minutos:
//   */10 * * * * /usr/local/bin/php /caminho/da/api/bin/notificar.php >/dev/null 2>&1
require __DIR__ . '/../src/bootstrap.php';

use SplitApp\App;
use SplitApp\Application\Config;

$trava = fopen(sys_get_temp_dir() . '/splitapp-notificar.lock', 'c');
if (!$trava || !flock($trava, LOCK_EX | LOCK_NB)) exit(0);   // o envio anterior ainda está rodando
$config = Config::carregar(__DIR__ . '/../config/config.php');
$r = App::notificacoes($config, App::conectar($config))->enviarPendentes();
echo date('c') . " usuarios={$r['usuarios']} avisos={$r['avisos']} falhas={$r['falhas']}\n";
