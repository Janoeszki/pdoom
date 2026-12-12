<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/pipeline.php';
require_once __DIR__ . '/snapshot.php';

$config = pdoom_load_config(dirname(__DIR__));
$db = pdoom_open_db($config['dbPath']);
$res = pdoom_run_and_persist_pipeline($db, $config, [
    'trigger' => 'daily',
    'limit' => 6,
]);
$snap = pdoom_refresh_today_snapshot($db);

echo json_encode([
    'run' => $res,
    'snapshot_date' => $snap['snapshot_date'] ?? null,
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
