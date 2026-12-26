<?php
/**
 * AVBA Certificaciones — Descarga de archivos con sesión
 *
 * Sirve lo que no debe quedar como archivo estático: los informes de
 * inspecciones en Excel, el expediente combinado del portal del cliente, las
 * fotos y el PDF del control de accesos, y los documentos de identidad y de RH
 * de las carpetas protegidas (helpers.php, AVBA_CARPETAS_PROTEGIDAS). También
 * porque la descarga por navegación funciona de forma fiable en navegadores
 * móviles.
 *
 * Uso: descargar.php?tipo=<tipo>&…&ticket=<ticket de descarga>
 *   tipo=informe&id=<id>                      informe de inspecciones (xlsx)
 *   tipo=expediente&f=<EXPEDIENTE_….pdf>      expediente combinado del cliente
 *   tipo=acceso_foto&id=<id>[&m=1]            foto del control de accesos
 *   tipo=accesos_pdf&f=<archivo.pdf>          PDF del control de accesos
 *   tipo=archivo&f=<ruta dentro de uploads/>  documento de una carpeta protegida
 *                                             (también la URL guardada completa)
 *
 * El ticket se pide con la acción TICKET_DESCARGA (js/movil.js:
 * avbaUrlDescarga / avbaAbrirDescarga), o ya viene en el enlace si lo armó el
 * servidor (urlArchivoProtegido). Sirve sólo para descargar y deja de valer al
 * vencer o al cerrarse la sesión que lo pidió. Se sigue aceptando
 * &token=<token de sesión> para los enlaces que aún lo usan.
 */

require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/config/database.php';
require_once __DIR__ . '/api/helpers.php';
if (is_file(__DIR__ . '/api/Divisiones.php')) require_once __DIR__ . '/api/Divisiones.php';

// El mismo reloj que index.php. Sin esto PHP quedaba en UTC, seis horas
// adelante de las horas guardadas en la base, y una sesión de 8 horas se veía
// vencida a las 2: «No autorizado» al descargar con la sesión todavía viva.
avbaFijarZonaHoraria();

$tipo   = (string)($_GET['tipo'] ?? '');
$id     = (int)($_GET['id'] ?? 0);
$ticket = is_string($_GET['ticket'] ?? null) ? trim($_GET['ticket']) : '';
$token  = is_string($_GET['token'] ?? null) ? trim($_GET['token']) : '';

// El enlace lleva un ticket (o el token viejo): que no viaje en el Referer si
// el documento abierto tiene enlaces, ni lo indexe un buscador.
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');

function fallo(int $code, string $msg): void {
    http_response_code($code);
    header('Content-Type: text/plain; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    exit($msg);
}

// ── Sesión ───────────────────────────────────────────────────────────────
// Cada división lleva sus cuentas en su propia base (igual que index.php): la
// sesión se busca en todas y desde ahí se trabaja contra la base donde vale.
// Antes sólo se miraba la principal y en una división todo salía «No autorizado».
$conexiones = class_exists('Divisiones')
    ? Divisiones::conexiones()
    : ['principal' => Database::getConnection()];

$usr = null;
$pdo = null;
if ($ticket !== '') {
    foreach ($conexiones as $division => $cx) {
        $tokSesion = tokenSesionDeTicket($cx, $ticket);
        if ($tokSesion === null) continue;
        // El ticket vale lo que valga su sesión: cerrada, vencida o con la
        // cuenta desactivada, ya no descarga aunque el ticket siga vigente.
        try {
            $u = validarToken($cx, $tokSesion);
        } catch (\Throwable $e) {
            error_log("[descargar] división '$division': " . $e->getMessage());
            $u = null;
        }
        if ($u) { $usr = $u; $pdo = $cx; }
        break;
    }
}
if (!$usr && $token !== '') {
    $sesion = resolverSesion($conexiones, $token);
    if ($sesion) { $usr = $sesion['usuario']; $pdo = $sesion['pdo']; }
}
if (!$usr || !$pdo) fallo(401, 'No autorizado.');

// La cuenta de caseta (rol ACCESOS) sólo puede ver las fotos que ella tomó.
if (($usr['rol'] ?? '') === 'ACCESOS' && $tipo !== 'acceso_foto') fallo(403, 'No autorizado.');

// ── Control de accesos: fotos de identificaciones y su PDF ───────────────
// Son datos personales: la carpeta uploads/accesos/ está cerrada al acceso
// directo y sólo se entregan aquí, con sesión de personal de AVBA.
if ($tipo === 'acceso_foto' || $tipo === 'accesos_pdf') {
    require_once __DIR__ . '/api/ControlAccesos.php';
    if (!ControlAccesos::permitido($usr)) fallo(403, 'No autorizado.');
    if ($tipo === 'acceso_foto') {
        $abs = (new ControlAccesos($pdo))->rutaFoto($id, !empty($_GET['m']), $usr);
        if (!$abs) fallo(404, 'La foto ya no está disponible.');
        $mime = @mime_content_type($abs) ?: 'image/jpeg';
        header('Content-Type: ' . (in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true) ? $mime : 'image/jpeg'));
        header('Cache-Control: private, max-age=86400');
    } else {
        $archivo = basename((string)($_GET['f'] ?? ''));
        $abs = ControlAccesos::rutaPdf($archivo);
        if (!$abs) fallo(404, 'El PDF ya no está disponible. Vuelve a generarlo.');
        header('Content-Type: application/pdf');
        header('Content-Disposition: inline; filename="' . $archivo . '"');
        header('Cache-Control: no-store');
    }
    header('X-Content-Type-Options: nosniff');
    header('Content-Length: ' . filesize($abs));
    readfile($abs);
    exit;
}

// ── Documentos de identidad y de RH (carpetas protegidas) ────────────────
// INE, NSS, contratos, exámenes médicos… de participantes, del personal de
// AVBA y de los empleados de cada cliente. Quién ve cada carpeta lo decide
// puedeVerArchivoProtegido() (helpers.php); la ruta se valida estricta: nada
// fuera de su carpeta, ni '..', ni enlaces simbólicos que se salgan.
if ($tipo === 'archivo') {
    // f suele ser la ruta dentro de uploads/ (la arma urlArchivoProtegido),
    // pero también se acepta la URL guardada completa —con dominio, 'uploads/…',
    // codificada o ya envuelta—: rutasProtegidasCandidatas da cada lectura
    // posible, todas dentro de su carpeta, y sólo se sirve una que esta sesión
    // pueda ver.
    $candidatas = rutasProtegidasCandidatas(is_string($_GET['f'] ?? null) ? $_GET['f'] : '');
    if (!$candidatas) fallo(400, 'Ruta no permitida.');
    $permitidas = array_values(array_filter($candidatas, fn($r) => puedeVerArchivoProtegido($pdo, $usr, $r)));
    if (!$permitidas) fallo(403, 'No autorizado.');
    $abs = null;
    foreach ($permitidas as $rel) {
        $abs = rutaDiscoArchivoProtegido($rel);
        if ($abs !== null) break;
    }
    if ($abs === null) fallo(404, 'El archivo ya no está disponible.');

    // El tipo se toma del contenido, no de la extensión: un archivo que diga
    // .jpg pero traiga otra cosa se descarga, nunca se muestra en el navegador.
    $mime = '';
    if (function_exists('finfo_open')) {
        $fi = @finfo_open(FILEINFO_MIME_TYPE);
        if ($fi) { $mime = (string)@finfo_file($fi, $abs); finfo_close($fi); }
    }
    if ($mime === '' && function_exists('mime_content_type')) $mime = (string)@mime_content_type($abs);
    $office = [
        'doc'  => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'xls'  => 'application/vnd.ms-excel',
        'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ];
    $ext = strtolower(pathinfo($abs, PATHINFO_EXTENSION));
    if (in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'], true)) {
        $ctype = $mime;
        $disp  = 'inline';
    } else {
        $ctype = $office[$ext] ?? 'application/octet-stream';
        $disp  = 'attachment';
    }
    $nombre = substr((string)preg_replace('/[^A-Za-z0-9._-]/', '_', basename($abs)), -150);

    header('Content-Type: ' . $ctype);
    header('Content-Disposition: ' . $disp . '; filename="' . $nombre . '"');
    header('X-Content-Type-Options: nosniff');
    // Datos personales: que no queden guardados en el navegador ni en un proxy.
    header('Cache-Control: private, no-store, max-age=0');
    header('Pragma: no-cache');
    header('Content-Length: ' . filesize($abs));
    readfile($abs);
    exit;
}

// ── Expediente combinado del portal del cliente ──────────────────────────
// Se sirve por PHP y no como archivo estático porque Apache no entrega los
// archivos recién creados bajo uploads/ en este hosting (mismo caso que el
// informe de inspecciones). El id_cliente va en el nombre del archivo, así
// que un cliente sólo puede descargar los expedientes de su propia empresa.
if ($tipo === 'expediente') {
    // EXPEDIENTE_{idCliente}_{TIPO}_{id}_{fecha}_{hora}.pdf. Quién lo puede
    // abrir lo decide motivoExpedienteNegado (helpers.php), la misma regla que
    // uploads/impresiones/ tiene como carpeta protegida (tipo=archivo): CLIENTE
    // sólo de sus empresas —una cuenta puede llevar varias— y, si es
    // sub-usuario, sólo del equipo o empleado asignado; ADMIN, cualquiera.
    $archivo = basename(is_string($_GET['f'] ?? null) ? $_GET['f'] : '');
    $negado = motivoExpedienteNegado($pdo, $usr, $archivo);
    if ($negado !== null) fallo($negado[0], $negado[1]);

    // Del disco, donde lo escribe ClienteImpresion (UPLOAD_DIR/impresiones/).
    $abs = rutaDiscoArchivoProtegido('impresiones/' . $archivo);
    if ($abs === null && is_file(__DIR__ . '/uploads/impresiones/' . $archivo)) {
        $abs = __DIR__ . '/uploads/impresiones/' . $archivo;
    }
    if ($abs === null) fallo(404, 'El expediente ya no está disponible.');

    header('Content-Type: application/pdf');
    header('Content-Disposition: inline; filename="' . $archivo . '"');
    header('Content-Length: ' . filesize($abs));
    header('Cache-Control: no-store');
    readfile($abs);
    exit;
}

// ── Informe de inspecciones (auditorías) ─────────────────────────────────
if (!in_array($usr['rol'], ['ADMIN', 'CALIDAD'], true)) fallo(401, 'No autorizado.');
if ($tipo !== 'informe' || $id <= 0) fallo(400, 'Solicitud inválida.');

$stmt = $pdo->prepare("SELECT archivo, anio, trimestre FROM informes_inspecciones WHERE id = ?");
$stmt->execute([$id]);
$fila = $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
$rel  = (string)($fila['archivo'] ?? '');
if ($rel === '') fallo(404, 'Informe no encontrado.');

// Seguridad: sólo permitir rutas dentro de uploads/ y con extensión esperada
$rel = ltrim($rel, '/');
if (strpos($rel, '..') !== false || strncmp($rel, 'uploads/', 8) !== 0) {
    fallo(400, 'Ruta no permitida.');
}
$abs = __DIR__ . '/' . $rel;
if (!is_file($abs)) fallo(404, 'El archivo ya no está disponible en el servidor.');

/* El archivo se guarda con un nombre único —periodo y marca de tiempo—, pero
   se entrega con la nomenclatura de la ema: UI_INFORME_003.xlsx para el T3.
   Un rango libre no tiene esa nomenclatura y conserva su nombre descriptivo. */
require_once __DIR__ . '/api/Auditorias.php';
$nombre = Auditorias::nombreEma(
    isset($fila['anio'])      && $fila['anio']      !== null ? (int)$fila['anio']      : null,
    isset($fila['trimestre']) && $fila['trimestre'] !== null ? (int)$fila['trimestre'] : null
) ?: basename($abs);
header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
header('Content-Disposition: attachment; filename="' . $nombre . '"');
header('Content-Length: ' . filesize($abs));
header('Cache-Control: no-store');
readfile($abs);
