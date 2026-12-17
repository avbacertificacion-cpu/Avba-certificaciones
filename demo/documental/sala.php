<?php
/* ══════════════════════════════════════════════════════════════
   AVBA · DEMO de revisión documental: «sala» compartida entre equipos

   Guarda las operaciones de una demostración (alta de proveedores y de
   personas, documentos subidos con su validación automática, revisiones,
   accesos en caseta…) para que la laptop del revisor, el teléfono del
   proveedor y la tableta de la caseta vean lo mismo, casi al momento.
   Sólo datos ficticios de la demostración: no usa la base de datos de la
   plataforma ni pide sesión.

     POST { accion: "crear", planta }          → { ok, sala, creada, planta }
     GET  ?sala=ABCD[&desde=N&epoca=E]          → { ok, creada, planta, epoca, total, desde, ops }
     POST { accion: "op", sala, op }            → { ok, total }   (el mismo «u» dos veces no se repite)
     POST { accion: "reiniciar", sala, planta } → { ok, epoca, creada }
     POST { accion: "img", sala, id, data }     → { ok }          (una foto que se decidió compartir)
     GET  ?sala=ABCD&img=ID                     → la imagen

   Cada sala vive en uploads/demo-documental/<SALA>.json (carpeta cerrada al
   acceso directo) y sus fotos en uploads/demo-documental/<SALA>/. Se borran
   solas a los 10 días.
   ══════════════════════════════════════════════════════════════ */
declare(strict_types=1);

const MAX_OPS = 4000;
const MAX_SALAS = 300;
const MAX_OP = 60000;           // bytes de una operación (un documento con su lectura)
const MAX_CUERPO = 1300000;     // bytes de una petición (una foto compartida)
const MAX_IMG = 900000;         // bytes de una foto
const MAX_IMGS = 150;           // fotos por sala
const DIAS = 10;                // las salas se borran solas
const OPS = ['planta', 'emp_alta', 'portal', 'per_alta', 'per_edit', 'per_baja', 'doc_sub', 'doc_rev', 'induccion', 'qr_nuevo', 'acceso', 'veto', 'leido', 'matriz', 'aviso_manual',
             'med_toma', 'incidencia', 'inc_cerrar'];   // servicio médico e incidencias (en el ingreso y en área operativa)
$DIR = dirname(__DIR__, 2) . '/uploads/demo-documental/';

function salir(array $d, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex, nofollow');
    $txt = json_encode($d, JSON_UNESCAPED_UNICODE);
    if (strlen($txt) > 2048 && str_contains((string)($_SERVER['HTTP_ACCEPT_ENCODING'] ?? ''), 'gzip') && function_exists('gzencode')) {
        header('Content-Encoding: gzip');
        header('Vary: Accept-Encoding');
        $txt = gzencode($txt, 5);
    }
    echo $txt;
    exit;
}
function salaValida($v): string {
    $v = strtoupper(is_scalar($v) ? (string)$v : '');
    return preg_match('/^[A-Z0-9]{4,10}$/', $v) ? $v : '';
}
function texto($v, int $max): string {
    $v = is_scalar($v) ? (string)$v : '';
    $v = (string)preg_replace('/[\x00-\x1F\x7F]/u', ' ', $v);
    return mb_substr(trim($v), 0, $max);
}
function asegurarCarpeta(string $dir): bool {
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return false;
    if (!is_file($dir . '.htaccess')) {
        @file_put_contents($dir . '.htaccess', "Options -Indexes\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
    }
    return true;
}
function borrarDir(string $d): void {
    if (!is_dir($d)) return;
    foreach ((array)glob($d . '/*') as $f) if (is_file($f)) @unlink($f);
    @rmdir($d);
}
/* Las salas de más de DIAS días se borran; si aun así hay demasiadas, las más viejas. */
function limpiar(string $DIR): void {
    $salas = glob($DIR . '*.json') ?: [];
    $limite = time() - DIAS * 86400;
    $vivas = [];
    foreach ($salas as $f) {
        $t = (int)@filemtime($f);
        if ($t < $limite) { @unlink($f); borrarDir(substr($f, 0, -5)); }
        else $vivas[$f] = $t;
    }
    if (count($vivas) >= MAX_SALAS) {
        asort($vivas);
        foreach (array_slice(array_keys($vivas), 0, count($vivas) - MAX_SALAS + 1) as $f) { @unlink($f); borrarDir(substr($f, 0, -5)); }
    }
}
/* Lee y, si se pide, modifica la sala con candado de archivo (varios equipos a la vez). */
function conSala(string $archivo, ?callable $cambio): ?array {
    if (!is_file($archivo) && !$cambio) return null;
    $fp = @fopen($archivo, $cambio ? 'c+' : 'r');
    if (!$fp) return null;
    flock($fp, $cambio ? LOCK_EX : LOCK_SH);
    $datos = json_decode((string)stream_get_contents($fp), true);
    if (!is_array($datos) || !isset($datos['ops']) || !is_array($datos['ops'])) $datos = null;
    if ($cambio && $datos !== null) {
        $datos = $cambio($datos);
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($datos, JSON_UNESCAPED_UNICODE));
        fflush($fp);
    }
    flock($fp, LOCK_UN);
    fclose($fp);
    return $datos;
}

if (!asegurarCarpeta($DIR)) salir(['ok' => false, 'error' => 'No se pudo preparar la carpeta de la demostración'], 500);

/* ── GET: la sala (desde cierta operación) o una foto ── */
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    $sala = salaValida($_GET['sala'] ?? '');
    if ($sala === '') salir(['ok' => false, 'error' => 'Falta el código de la demostración'], 400);
    if (isset($_GET['img'])) {
        $id = (string)$_GET['img'];
        if (!preg_match('/^[A-Za-z0-9]{6,40}$/', $id)) salir(['ok' => false, 'error' => 'Foto no válida'], 400);
        foreach (['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'] as $ext => $mime) {
            $f = $DIR . $sala . '/' . $id . '.' . $ext;
            if (is_file($f)) {
                header('Content-Type: ' . $mime);
                header('Cache-Control: private, max-age=86400');
                header('X-Content-Type-Options: nosniff');
                header('Content-Length: ' . filesize($f));
                readfile($f);
                exit;
            }
        }
        salir(['ok' => false, 'error' => 'La foto ya no está'], 404);
    }
    $d = conSala($DIR . $sala . '.json', null);
    if ($d === null) salir(['ok' => false, 'error' => 'No existe esa demostración (o ya se borró: duran ' . DIAS . ' días)'], 404);
    $desde = max(0, (int)($_GET['desde'] ?? 0));
    $epoca = (int)($_GET['epoca'] ?? 0);
    $total = count($d['ops']);
    if ($epoca !== (int)$d['epoca'] || $desde > $total) $desde = 0;
    salir(['ok' => true, 'sala' => $sala, 'creada' => $d['creada'], 'planta' => $d['planta'], 'epoca' => (int)$d['epoca'], 'total' => $total, 'desde' => $desde, 'ops' => array_slice($d['ops'], $desde), 'ahora' => (int)(microtime(true) * 1000)]);
}

/* ── POST ── */
$crudo = (string)file_get_contents('php://input', false, null, 0, MAX_CUERPO + 1);
if (strlen($crudo) > MAX_CUERPO) salir(['ok' => false, 'error' => 'Demasiado grande'], 413);
$in = json_decode($crudo, true);
if (!is_array($in)) salir(['ok' => false, 'error' => 'Petición no válida'], 400);
$accion = (string)($in['accion'] ?? '');

if ($accion === 'crear') {
    limpiar($DIR);
    $planta = texto($in['planta'] ?? '', 80) ?: 'Planta Monterrey (demo)';
    $abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for ($i = 0; $i < 40; $i++) {
        $codigo = '';
        for ($j = 0; $j < 4; $j++) $codigo .= $abc[random_int(0, strlen($abc) - 1)];
        $f = $DIR . $codigo . '.json';
        if (is_file($f)) continue;
        $creada = (int)(microtime(true) * 1000);
        file_put_contents($f, json_encode(['creada' => $creada, 'planta' => $planta, 'epoca' => 1, 'ops' => []], JSON_UNESCAPED_UNICODE), LOCK_EX);
        salir(['ok' => true, 'sala' => $codigo, 'creada' => $creada, 'planta' => $planta, 'epoca' => 1]);
    }
    salir(['ok' => false, 'error' => 'No se pudo crear la demostración'], 500);
}

$sala = salaValida($in['sala'] ?? '');
if ($sala === '') salir(['ok' => false, 'error' => 'Falta el código de la demostración'], 400);
$archivo = $DIR . $sala . '.json';
if (!is_file($archivo)) salir(['ok' => false, 'error' => 'No existe esa demostración'], 404);

if ($accion === 'op') {
    $op = $in['op'] ?? null;
    if (!is_array($op) || !in_array($op['k'] ?? '', OPS, true)) salir(['ok' => false, 'error' => 'Operación no válida'], 400);
    if (!is_string($op['u'] ?? null) || !preg_match('/^[A-Za-z0-9]{6,40}$/', $op['u'])) salir(['ok' => false, 'error' => 'Operación sin identificador'], 400);
    $t = $op['t'] ?? null;
    $ahora = (int)(microtime(true) * 1000);
    if ((!is_int($t) && !is_float($t)) || abs((int)$t - $ahora) > 2 * 86400000) $op['t'] = $ahora;   // el reloj del equipo estaba mal: la hora del servidor
    if (strlen((string)json_encode($op, JSON_UNESCAPED_UNICODE)) > MAX_OP) salir(['ok' => false, 'error' => 'La operación es demasiado grande'], 413);
    $total = 0;
    $lleno = false;
    conSala($archivo, function (array $d) use ($op, &$total, &$lleno) {
        foreach ($d['ops'] as $o) if (($o['u'] ?? '') === $op['u']) { $total = count($d['ops']); return $d; }
        if (count($d['ops']) >= MAX_OPS) { $lleno = true; $total = count($d['ops']); return $d; }
        $d['ops'][] = $op;
        $total = count($d['ops']);
        return $d;
    });
    if ($lleno) salir(['ok' => false, 'error' => 'La demostración ya tiene demasiadas operaciones: reiníciala'], 409);
    salir(['ok' => true, 'total' => $total]);
}

if ($accion === 'reiniciar') {
    $planta = texto($in['planta'] ?? '', 80);
    $res = conSala($archivo, function (array $d) use ($planta) {
        $d['epoca'] = (int)$d['epoca'] + 1;
        $d['ops'] = [];
        $d['creada'] = (int)(microtime(true) * 1000);
        if ($planta !== '') $d['planta'] = $planta;
        return $d;
    });
    borrarDir($DIR . $sala);
    salir(['ok' => true, 'epoca' => (int)($res['epoca'] ?? 1), 'creada' => $res['creada'] ?? 0, 'planta' => $res['planta'] ?? '']);
}

if ($accion === 'img') {
    $id = (string)($in['id'] ?? '');
    $data = (string)($in['data'] ?? '');
    if (!preg_match('/^[A-Za-z0-9]{6,40}$/', $id)) salir(['ok' => false, 'error' => 'Foto no válida'], 400);
    if (!preg_match('#^data:image/(jpeg|png|webp);base64,#', $data, $m)) salir(['ok' => false, 'error' => 'Sólo fotos JPG, PNG o WEBP'], 400);
    $bin = base64_decode(substr($data, strlen($m[0])), true);
    if ($bin === false || strlen($bin) > MAX_IMG) salir(['ok' => false, 'error' => 'La foto es demasiado grande'], 413);
    $info = @getimagesizefromstring($bin);
    if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) salir(['ok' => false, 'error' => 'No es una imagen'], 400);
    $dir = $DIR . $sala . '/';
    if (!asegurarCarpeta($dir)) salir(['ok' => false, 'error' => 'No se pudo guardar'], 500);
    if (count(glob($dir . '*.*') ?: []) >= MAX_IMGS) salir(['ok' => false, 'error' => 'La demostración ya tiene demasiadas fotos'], 409);
    $ext = $info[2] === IMAGETYPE_PNG ? 'png' : ($info[2] === IMAGETYPE_WEBP ? 'webp' : 'jpg');
    file_put_contents($dir . $id . '.' . $ext, $bin, LOCK_EX);
    salir(['ok' => true]);
}

salir(['ok' => false, 'error' => 'Acción no válida'], 400);
