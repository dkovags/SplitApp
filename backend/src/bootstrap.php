<?php
declare(strict_types=1);

// Autoload PSR-4 sem Composer (a API não tem dependências de produção).
spl_autoload_register(function (string $classe): void {
    if (!str_starts_with($classe, 'SplitApp\\')) return;
    $arq = __DIR__ . '/' . str_replace('\\', '/', substr($classe, 9)) . '.php';
    if (is_file($arq)) require $arq;
});
date_default_timezone_set('America/Sao_Paulo');
ini_set('serialize_precision', '-1');
