<?php

/**
 * Instala la llave de servicio de Firebase (FCM) y activa el envío de push, sin mostrarla.
 * Uso (lo corre el workflow "Configurar push (Firebase)"): printf '%s' "$JSON" | php ops/set-fcm.php
 *       php ops/set-fcm.php --off   → vuelve al modo "log" (no envía)
 * La llave queda en storage/app/private (fuera de la carpeta pública) con permisos 600; .env se respalda antes.
 */
if (PHP_SAPI !== 'cli') {
    exit(1);
}
$envPath = __DIR__.'/../.env';
$env = file_get_contents($envPath);
$backupDir = getenv('HOME').'/ppdback';
@mkdir($backupDir, 0700, true);
$backup = $backupDir.'/env-ppd-api-'.date('Ymd-His').'-antes-push';
file_put_contents($backup, $env);
chmod($backup, 0600);

$set = function (string $key, string $value) use (&$env) {
    $line = $key.'='.$value;
    $env = preg_match('/^'.$key.'=.*$/m', $env) ? preg_replace_callback('/^'.$key.'=.*$/m', fn () => $line, $env) : rtrim($env, "\n")."\n".$line."\n";
};

if (($argv[1] ?? '') === '--off') {
    $set('PPD_PUSH_DRIVER', 'log');
    file_put_contents($envPath, $env);
    chmod($envPath, 0600);
    echo "OK: push desactivado (modo log).\n";
    exit(0);
}

$json = stream_get_contents(STDIN);
$c = json_decode((string) $json, true);
if (! is_array($c) || ($c['type'] ?? '') !== 'service_account' || empty($c['project_id']) || empty($c['client_email']) || ! str_contains((string) ($c['private_key'] ?? ''), 'PRIVATE KEY')) {
    fwrite(STDERR, "La llave no es un JSON de cuenta de servicio de Firebase válido (type, project_id, client_email, private_key).\n");
    exit(3);
}
$dir = __DIR__.'/../storage/app/private';
@mkdir($dir, 0700, true);
$file = $dir.'/firebase-service-account.json';
file_put_contents($file, json_encode($c, JSON_UNESCAPED_SLASHES));
chmod($file, 0600);

$set('PPD_PUSH_DRIVER', 'fcm');
$set('PPD_FCM_CREDENTIALS_FILE', 'firebase-service-account.json');
file_put_contents($envPath, $env);
chmod($envPath, 0600);
echo "OK: push activado para el proyecto {$c['project_id']} (respaldo de .env en ~/ppdback).\n";
