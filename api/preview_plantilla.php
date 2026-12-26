<?php
/**
 * api/preview_plantilla.php
 * Sirve el HTML de una plantilla con datos de muestra para previsualización en iframe.
 * No genera PDF — solo renderiza el HTML en el navegador.
 *
 * Pide sesión de personal de AVBA. Las plantillas traen incrustadas la firma
 * del director general y el sello de la unidad: sin sesión, cualquiera podía
 * abrir esta página, copiar la firma y armar un certificado con ella.
 *
 * La sesión llega como:
 *   ?ticket=<ticket de descarga>    — lo usa seleccionar_plantilla.php: un
 *                                     iframe no puede mandar cabeceras.
 *   X-Token / Authorization: Bearer — para quien la pida con fetch.
 * El token de sesión NO se acepta en la URL (quedaría en el historial y en
 * los registros del servidor); el ticket sólo sirve para ver y descargar, y
 * muere con la sesión.
 */

require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/helpers.php';
if (is_file(__DIR__ . '/Divisiones.php')) require_once __DIR__ . '/Divisiones.php';

// El mismo reloj que index.php: sin esto la sesión se ve vencida antes de tiempo.
avbaFijarZonaHoraria();

// La URL lleva un ticket: que no viaje en el Referer de lo que cargue la
// plantilla (tipografías, logos), que no lo guarde ninguna caché y que no lo
// indexe un buscador.
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');
header('X-Frame-Options: SAMEORIGIN');
header('Cache-Control: private, no-store');

/** Respuesta de error en texto plano. */
function previewFallo(int $code, string $msg): void {
    http_response_code($code);
    header('Content-Type: text/plain; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    exit($msg);
}

// Quién puede ver las plantillas: el mismo personal de AVBA que R_STAFF en
// index.php. Clientes, participantes, caseta y cuentas de sólo consulta, no.
const PREVIEW_ROLES = ['ADMIN', 'ADMINISTRATIVO', 'CALIDAD', 'CERTIFICACIONES', 'INSPECTOR'];

// ── Sesión ───────────────────────────────────────────────────────────────
$ticket = is_string($_GET['ticket'] ?? null) ? trim($_GET['ticket']) : '';
$token  = '';
$auth   = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
if (preg_match('/Bearer\s+(.+)/i', $auth, $m)) $token = trim($m[1]);
if ($token === '' && !empty($_SERVER['HTTP_X_TOKEN'])) $token = trim((string)$_SERVER['HTTP_X_TOKEN']);

if ($ticket === '' && $token === '') previewFallo(401, 'Inicia sesión para ver la vista previa.');

// Cada división lleva sus cuentas en su propia base (igual que index.php y
// descargar.php): la sesión se busca en todas.
$conexiones = class_exists('Divisiones')
    ? Divisiones::conexiones()
    : ['principal' => Database::getConnection()];

$usr = null;
if ($ticket !== '') {
    foreach ($conexiones as $division => $cx) {
        $tokSesion = tokenSesionDeTicket($cx, $ticket);
        if ($tokSesion === null) continue;
        // El ticket vale lo que valga su sesión: cerrada, vencida o con la
        // cuenta desactivada, ya no sirve aunque el ticket siga vigente.
        try {
            $usr = validarToken($cx, $tokSesion) ?: null;
        } catch (\Throwable $e) {
            error_log("[preview_plantilla] división '$division': " . $e->getMessage());
            $usr = null;
        }
        break;
    }
}
if (!$usr && $token !== '') {
    $sesion = resolverSesion($conexiones, $token);
    if ($sesion) $usr = $sesion['usuario'];
}
if (!$usr) previewFallo(401, 'La sesión no es válida o ya venció. Vuelve a iniciar sesión.');
if (!in_array((string)($usr['rol'] ?? ''), PREVIEW_ROLES, true)) previewFallo(403, 'No autorizado.');

// ── Plantilla ────────────────────────────────────────────────────────────
$tipo = preg_replace('/[^a-z0-9_]/', '', strtolower(is_string($_GET['tipo'] ?? null) ? $_GET['tipo'] : 'equipos'));

$plantillas = require __DIR__ . '/../config/plantillas.php';

if (!isset($plantillas[$tipo])) {
    previewFallo(404, 'Plantilla no encontrada');
}

$info = $plantillas[$tipo];
$templatePath = __DIR__ . '/../' . $info['archivo'];

if (!file_exists($templatePath)) {
    // El nombre del archivo va al log, no a la página.
    error_log('[preview_plantilla] no existe la plantilla ' . $info['archivo']);
    previewFallo(500, 'Archivo de plantilla no encontrado.');
}

$qr_blank = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
$hoy      = date('d/m/Y');
$vigencia = date('d/m/Y', strtotime('+1 year'));

// Completar datos de muestra que dependen de la fecha actual
$muestra = $info['muestra'];
foreach ($muestra as $k => &$v) {
    if ($v === '') {
        if (str_contains($k, 'qr'))      $v = $qr_blank;
        elseif (str_contains($k, 'vigencia')) $v = $vigencia;
        else                              $v = $hoy;
    }
}
unset($v);

$html = file_get_contents($templatePath);
$html = str_replace(array_keys($muestra), array_values($muestra), $html);

// La plantilla vive en la raíz del proyecto y usa rutas relativas —las
// tipografías locales, el sello—, pero este archivo se sirve desde /api/, así
// que sin <base> el navegador las buscaba en /api/assets/ y no las encontraba.
// Va justo al abrir <head>: si se pusiera al final, el <style> con el @import de
// las tipografías ya se habría resuelto contra la ruta equivocada.
$html = preg_replace('/<head(\s[^>]*)?>/i', '$0' . "\n" . '<base href="../">', $html, 1);

// Reset de .page para que no haya sombra ni margen de previsualización.
$reset = '<style>
  body { margin:0; padding:0; background:#fff; }
  .page { box-shadow:none !important; margin:0 !important; }
</style>';
$html = str_replace('</head>', $reset . '</head>', $html);

header('Content-Type: text/html; charset=utf-8');
echo $html;
