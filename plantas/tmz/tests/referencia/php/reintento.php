<?php
/* Database::abrir (api/helpers.php): el hosting rechaza por un instante las conexiones que pasan de 20 nuevas por segundo («[2002] Operation not
   permitted»). Aquí se imita con un usuario de MySQL que sólo puede tener UNA conexión abierta (el mismo tipo de rechazo: 1226) y otra que la ocupa:
   si se desocupa pronto, la persona no lo nota; si no, lo dice como siempre; un error de verdad (contraseña equivocada) no se reintenta. */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
require __DIR__ . '/../../../api/helpers.php';
$f = 0; function ok($c, $m) { global $f; if (!$c) $f++; echo ($c ? "OK    " : "FALLA ") . "$m\n"; }
const DSN = 'mysql:host=127.0.0.1;charset=utf8mb4';
const OPC = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION];

// ── Dentro de otro proceso: abre con Database::abrir y dice cómo le fue y cuánto tardó ──
if (($argv[1] ?? '') === '--abrir') {
    $t = microtime(true);
    try { Database::abrir(DSN, $argv[2], $argv[3], OPC)->query('SELECT 1'); $r = 'abrio'; } catch (PDOException $e) { $r = $e->getMessage(); }
    echo json_encode(['r' => $r, 'ms' => (int)round((microtime(true) - $t) * 1000)]);
    exit;
}

// ── Qué se reintenta y qué no ──
$de = fn(string $m) => Database::deUnMomento(new PDOException($m));
ok($de('SQLSTATE[HY000] [2002] Operation not permitted') && $de('SQLSTATE[HY000] [1040] Too many connections')
   && $de("SQLSTATE[42000] [1203] User x already has more than 'max_user_connections' active connections") && $de("SQLSTATE[42000] [1226] User 'x' has exceeded the 'max_user_connections' resource (current value: 1)"),
   'son de un momento: el límite del hosting y los de MySQL');
ok(!$de('SQLSTATE[HY000] [2002] Connection refused') && !$de('SQLSTATE[HY000] [2002] No such file or directory') && !$de("SQLSTATE[HY000] [1045] Access denied for user 'x'") && !$de("SQLSTATE[HY000] [1049] Unknown database 'x'"),
   'no lo son: la base apagada, una contraseña equivocada o una base que no existe');

// ── Con un usuario que sólo puede tener una conexión ──
$u = 'uno_' . bin2hex(random_bytes(4)); $c = bin2hex(random_bytes(8));
$root = fn(string $q) => shell_exec('mysql -uroot -e ' . escapeshellarg($q) . ' 2>&1');
$root("CREATE USER '$u'@'127.0.0.1' IDENTIFIED BY '$c' WITH MAX_USER_CONNECTIONS 1; FLUSH PRIVILEGES;");
$otro = function (string $clave, ?PDO &$ocupa, int $libreMs) use ($u): array {        // abre en otro proceso; la conexión que ocupa el lugar se cierra a los $libreMs
    $p = proc_open([PHP_BINARY, __FILE__, '--abrir', $u, $clave], [1 => ['pipe', 'w']], $t);
    if ($libreMs) { usleep($libreMs * 1000); $ocupa = null; }
    $s = stream_get_contents($t[1]); proc_close($p);
    return json_decode((string)$s, true) ?: ['r' => (string)$s, 'ms' => 0];
};
$ocupa = new PDO(DSN, $u, $c, OPC);
$r = $otro($c, $ocupa, 250);
ok($r['r'] === 'abrio' && $r['ms'] >= 290 && $r['ms'] < 1900, "la rechazaron y a los {$r['ms']} ms ya estaba conectada: la persona no lo nota");
$ocupa = new PDO(DSN, $u, $c, OPC);
$r = $otro($c, $ocupa, 0);
ok(preg_match('/\[(1203|1226)\]/', $r['r']) === 1 && $r['ms'] >= 1100 && $r['ms'] < 3000, "si no se desocupa, deja de insistir a los {$r['ms']} ms y dice el error: " . substr($r['r'], 0, 70));
$ocupa = null;
$r = $otro('equivocada', $ocupa, 0);
ok(str_contains($r['r'], '[1045]') && $r['ms'] < 290, "con la contraseña equivocada no se espera ({$r['ms']} ms)");
$root("DROP USER '$u'@'127.0.0.1';");
echo $f ? "\n$f FALLA(S)\n" : "\nTodo bien\n";
exit($f ? 1 : 0);
