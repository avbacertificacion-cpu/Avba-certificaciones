<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — fotos de credenciales y PDF, sólo con sesión

   uploads/accesos/ está cerrada al acceso directo (son datos personales):
   lo que guarda se entrega aquí, a una cuenta con sesión vigente.
   <llave>: la de las descargas, que sale de la sesión y sólo sirve aquí (js/llave-descarga.js, sesionDeLlave).

     descargar.php?tipo=acceso_foto&id=<registro>[&m=1]&token=<llave>
     descargar.php?tipo=incidencia_foto&id=<incidencia>[&m=1]&token=<llave>
     descargar.php?tipo=accesos_pdf&f=<archivo>&token=<llave>
     descargar.php?tipo=reporte&f=<archivo>&token=<llave>      (Excel y PDF del tablero)
     descargar.php?tipo=permiso_foto&id=<permiso>[&m=1][&que=equipo]&token=<llave>   (pase o resguardo; o el equipo)
     descargar.php?tipo=persona_foto&id=<foto>[&m=1]&token=<llave> (la fotografía de una persona: api/Personas.php)
     descargar.php?tipo=personal&f=<archivo>&token=<llave>     (Excel de la base del personal)
     descargar.php?tipo=asistencia&f=<archivo>&token=<llave>   (Excel de la semana de asistencia)
     descargar.php?tipo=drive&id=<copia>&token=<llave>         (copia de la base que llegó de Drive: api/Drive.php)
     descargar.php?tipo=registro_id&id=<registro>&lado=f|r&token=<llave> (la identificación de un registro por enlace: api/RegistroAvba.php)
     descargar.php?tipo=pago_comprobante&id=<pago>&token=<llave>  (el comprobante de un pago de nómina: api/Pagos.php)
     descargar.php?tipo=carnets&f=<archivo>&token=<llave>      (CDU: el PDF de los carnets de ingreso, CARNETS_PDF: api/CarnetsPdf.php)
     descargar.php?tipo=med_reporte&id=<hoja>[&m=1]&token=<llave>  (una hoja del reporte del turno del servicio médico: api/ReportesMedico.php)
     descargar.php?tipo=ind_reporte&id=<hoja>[&m=1]&token=<llave>  (una lista del reporte de las inducciones: api/ReportesInduccion.php)
     descargar.php?tipo=doc_hoja&id=<hoja>[&m=1]&k=<llave>          (una hoja de un documento del control documental: la llave sólo abre esa hoja, Documental::llaveHoja)
     descargar.php?tipo=doc_registro&f=<archivo>&token=<llave>     (LAL: el Excel del registro de documentos: Documental::registro, cuidado 68)

   El guardia de caseta sólo ve las fotos que registró él y no baja PDF.
   El cliente sólo baja los reportes del tablero (ni fotos ni los otros PDF).
   El personal de AVBA sólo baja los reportes de su gente (TABLERO_AVBA_…).
   Cada perfil tiene su lista de lo que puede pedir ($tiposDe): el que no está no baja nada (el auxiliar de CDU, sólo el PDF de los
   carnets; el de permisos de dispositivos electrónicos, sólo las fotos de los permisos; el de las inducciones, sólo sus listas).
   ══════════════════════════════════════════════════════════════ */

// Cualquier texto que se cuele antes (un espacio o salto de línea fuera de las etiquetas
// de PHP en config.php) dañaría la foto: se guarda aparte y se tira antes de mandar el archivo.
ob_start();

function fallo(int $codigo, string $msg): void {
    while (ob_get_level() > 0) ob_end_clean();
    http_response_code($codigo);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    exit($msg);
}

if (!is_file(__DIR__ . '/config/config.php')) fallo(500, 'Falta la configuración del servidor.');
require_once __DIR__ . '/config/config.php';
require_once __DIR__ . '/api/helpers.php';
require_once __DIR__ . '/api/ControlAccesos.php';
require_once __DIR__ . '/api/Tablero.php';
require_once __DIR__ . '/api/Personal.php';
require_once __DIR__ . '/api/Asistencia.php';
require_once __DIR__ . '/api/Drive.php';
require_once __DIR__ . '/api/RegistroAvba.php';
require_once __DIR__ . '/api/Pagos.php';
require_once __DIR__ . '/api/Correo.php';
require_once __DIR__ . '/api/CarnetsPdf.php';
require_once __DIR__ . '/api/ReportesMedico.php';
require_once __DIR__ . '/api/ReportesInduccion.php';
require_once __DIR__ . '/api/Gemini.php';
require_once __DIR__ . '/api/Documental.php';

Planta::exigirCompleta();                              // sin sus reglas no contesta (503): nunca trabaja con las de otra planta
$tipo = (string)($_GET['tipo'] ?? '');
$pdo = Database::conexion();
// La hoja de un documento se abre con su llave, no con la sesión en la dirección (quien reciba el enlace no entra como esa cuenta)
$usr = validarToken($pdo, $tipo === 'doc_hoja' && isset($_GET['k']) ? Documental::sesionDeHoja($pdo, (int)($_GET['id'] ?? 0), (string)$_GET['k']) : sesionDeLlave($pdo, tokenDePeticion()));
// La copia de una cuenta de otra planta (cuidado 33): sólo mientras su planta la deje ver ésta
require_once __DIR__ . '/api/CuentasPlantas.php';
if ($usr && in_array((string)$usr['rol'], CuentasPlantas::ROLES, true) && !CuentasPlantas::sigueValiendo($pdo, $usr)) $usr = null;
if (!$usr || !ControlAccesos::permitido($usr)) fallo(401, 'Tu sesión venció. Vuelve a iniciar sesión.');

if (ControlAccesos::esCliente($usr) && $tipo !== 'reporte') fallo(403, 'Esta cuenta sólo descarga los reportes del tablero.');
// El personal de AVBA sólo baja los reportes de su gente (TABLERO_AVBA_…), nunca los de toda la planta
if (ControlAccesos::esPersonalAvba($usr) && ($tipo !== 'reporte' || !str_starts_with(basename((string)($_GET['f'] ?? '')), Tablero::PREFIJO_PERSONAL)))
    fallo(403, 'Esta cuenta sólo descarga los reportes del personal de AVBA.');
// El servicio médico sólo ve las hojas de sus reportes del turno (api/ReportesMedico.php)
if (Medico::esMedico($usr) && $tipo !== 'med_reporte') fallo(403, 'Esta cuenta sólo registra tomas del servicio médico.');
if (ControlAccesos::esSupervisor($usr)) fallo(403, 'Esta cuenta sólo consulta los cursos de cada persona.');
// Control de asistencia: quien pasa lista no descarga nada; quien administra, sólo el Excel de la semana, (CDU) la identificación de
// un registro por enlace y los comprobantes de los pagos de nómina
if (Asistencia::esLista($usr) || (Asistencia::esNomina($usr) && !in_array($tipo, ['asistencia', 'registro_id', 'pago_comprobante'], true))) fallo(403, 'Esta cuenta sólo maneja el control de asistencia.');
// Lista blanca por perfil: lo que cada uno puede pedir aquí (después, cada tipo revisa lo suyo). Un perfil que no está en la lista
// no baja NADA: así un perfil nuevo empieza sin permiso. El auxiliar (CDU: sólo sube el Excel de la base del personal) no baja nada.
$tiposDe = ['ADMIN' => '*', 'PLANTA' => '*', 'ACCESOS' => '*', 'CLIENTE' => ['reporte'], 'AVBA' => ['reporte'], 'NOMINA' => ['asistencia', 'registro_id', 'pago_comprobante'],
            'AUXILIAR' => ['carnets'],    // el auxiliar (CDU): sólo el PDF de los carnets de ingreso que él armó (cuidado 43)
            'MEDICO' => ['med_reporte'],  // el servicio médico: las hojas de sus reportes del turno (cuidado 44)
            'DISPOSITIVOS' => ['permiso_foto'],    // permisos de dispositivos electrónicos: las fotos de los permisos (el pase y el equipo; cuidado 47)
            'INDUCCION' => ['ind_reporte'],        // el encargado de las inducciones: las listas de sus reportes (cuidado 49)
            'REVISOR' => ['doc_hoja', 'doc_registro'], // (TMZ) la revisión documental: las hojas de los documentos (cuidado 51)
            'MEDICOQUANTUM' => ['doc_hoja'],       // (LAL, cuidado 67) el servicio médico de Quantum: sólo las hojas de los documentos médicos (Documental::rutaHoja)
            'PROVEEDOR' => ['doc_hoja']];          // (TMZ) la cuenta de una empresa: las hojas de sus documentos (cuidado 51)
$puedeTipos = $tiposDe[(string)($usr['rol'] ?? '')] ?? [];
if ($puedeTipos !== '*' && !in_array($tipo, $puedeTipos, true))
    fallo(403, ControlAccesos::esAuxiliar($usr) ? 'Esta cuenta sólo carga el Excel de la base del personal.'
               : (ControlAccesos::esDispositivos($usr) ? 'Esta cuenta sólo ve las fotos de los permisos.'
               : (ReportesInduccion::esInduccion($usr) ? 'Esta cuenta sólo ve las listas de sus reportes de inducciones.'
               : (Documental::esProveedor($usr) || Documental::esRevisor($usr) || DocMedicos::es($usr) ? 'Esta cuenta sólo ve las hojas de los documentos.' : 'Tu cuenta no descarga archivos.'))));

if ($tipo === 'acceso_foto' || $tipo === 'incidencia_foto') {
    $ca = new ControlAccesos($pdo);
    $abs = $tipo === 'acceso_foto' ? $ca->rutaFoto((int)($_GET['id'] ?? 0), !empty($_GET['m']), $usr)
                                   : $ca->rutaFotoIncidencia((int)($_GET['id'] ?? 0), !empty($_GET['m']), $usr);
    if (!$abs) fallo(404, 'La foto ya no está disponible.');
    $mime = function_exists('mime_content_type') ? (@mime_content_type($abs) ?: '') : '';
    if ($mime === '') $mime = (@getimagesize($abs)['mime'] ?? '') ?: 'image/jpeg';
    header('Content-Type: ' . (in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true) ? $mime : 'image/jpeg'));
    header('Cache-Control: private, max-age=86400');
} elseif ($tipo === 'accesos_pdf') {
    if (ControlAccesos::esCaseta($usr)) fallo(403, 'Esta cuenta sólo registra entradas y salidas.');
    $archivo = basename((string)($_GET['f'] ?? ''));
    $abs = ControlAccesos::rutaPdf($archivo);
    if (!$abs) fallo(404, 'El PDF ya no está disponible. Vuelve a generarlo.');
    header('Content-Type: application/pdf');
    header('Content-Disposition: inline; filename="' . $archivo . '"');
    header('Cache-Control: no-store');
} elseif ($tipo === 'permiso_foto') {
    $abs = (new Personal($pdo))->rutaFotoPermiso((int)($_GET['id'] ?? 0), !empty($_GET['m']), $usr, ($_GET['que'] ?? '') === 'equipo');
    if (!$abs) fallo(404, 'La foto ya no está disponible.');
    $mime = (@getimagesize($abs)['mime'] ?? '') ?: 'image/jpeg';
    header('Content-Type: ' . (in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true) ? $mime : 'image/jpeg'));
    header('Cache-Control: private, max-age=86400');
} elseif ($tipo === 'persona_foto') {
    // La fotografía de una persona (api/Personas.php): la caseta la ve en cada lectura para validar que sea ella
    $abs = (new Personas($pdo))->rutaFoto((int)($_GET['id'] ?? 0), !empty($_GET['m']), $usr);
    if (!$abs) fallo(404, 'La fotografía ya no está disponible.');
    header('Content-Type: image/jpeg');
    header('Cache-Control: private, max-age=604800');      // una foto no cambia: cada una tiene su id
} elseif ($tipo === 'personal') {
    if (!Personal::puedeAdministrar($usr)) fallo(403, 'Sólo Administración y el administrador de la planta.');
    $archivo = basename((string)($_GET['f'] ?? ''));
    $abs = Personal::rutaExcel($archivo);
    if (!$abs) fallo(404, 'El archivo ya no está disponible. Vuelve a generarlo.');
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . $archivo . '"');
    header('Cache-Control: no-store');
} elseif ($tipo === 'drive') {
    // Las copias de la base del personal que manda el script de Google cada vez que el cliente cambia su archivo
    if (!Personal::puedeAdministrar($usr)) fallo(403, 'Sólo Administración y el administrador de la planta.');
    $c = CopiaDrive::copia($pdo, (int)($_GET['id'] ?? 0));
    if (!$c) fallo(404, 'Esa copia ya no está en el servidor (se guardan ' . CopiaDrive::DIAS_COPIAS . ' días).');
    $abs = $c['ruta'];
    $csv = str_ends_with($c['archivo'], '.csv');
    header('Content-Type: ' . ($csv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
    header('Content-Disposition: attachment; filename="' . $c['archivo'] . '"');
    header('Cache-Control: no-store');
} elseif ($tipo === 'asistencia') {
    if (!Asistencia::puedeAdministrar($usr)) fallo(403, 'Sólo quien administra el control de asistencia.');
    $archivo = basename((string)($_GET['f'] ?? ''));
    $abs = Asistencia::rutaExcel($archivo);
    if (!$abs) fallo(404, 'El archivo ya no está disponible. Vuelve a generarlo.');
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . $archivo . '"');
    header('Cache-Control: no-store');
} elseif ($tipo === 'registro_id') {
    // (CDU) La foto de la identificación oficial de un registro del personal de AVBA por enlace: sólo Nómina y Administración AVBA
    $abs = RegistroAvba::rutaIdentificacion($pdo, (int)($_GET['id'] ?? 0), (string)($_GET['lado'] ?? 'f'), $usr);
    if (!$abs) fallo(404, 'La foto ya no está disponible.');
    $mime = (@getimagesize($abs)['mime'] ?? '') ?: 'image/jpeg';
    header('Content-Type: ' . (in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true) ? $mime : 'image/jpeg'));
    header('Cache-Control: private, no-store');
} elseif ($tipo === 'pago_comprobante') {
    // El comprobante de un pago de nómina (api/Pagos.php): sólo Nómina y Administración AVBA
    $c = PagosNomina::rutaComprobante($pdo, (int)($_GET['id'] ?? 0), $usr);
    if (!$c) fallo(404, 'El comprobante ya no está disponible.');
    [$abs, $ext, $nombre] = $c;
    $mimes = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'];
    header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
    header('Content-Disposition: inline; filename="' . $nombre . '"');
    header('Cache-Control: private, no-store');
} elseif ($tipo === 'carnets') {
    // (CDU) El PDF de los carnets de ingreso (CARNETS_PDF: api/CarnetsPdf.php, cuidado 43): Administración, la planta y el auxiliar
    if (!Correo::mandaCarnets($usr)) fallo(403, 'Tu cuenta no imprime los carnets de ingreso.');
    $archivo = basename((string)($_GET['f'] ?? ''));
    $abs = CarnetsPdf::ruta($archivo);
    if (!$abs) fallo(404, 'El PDF ya no está disponible. Vuelve a prepararlo.');
    header('Content-Type: application/pdf');
    header('Content-Disposition: inline; filename="Carnets_de_ingreso_' . strtoupper(Planta::clave()) . '_' . substr($archivo, 8, 10) . '.pdf"');
    header('Cache-Control: no-store');
} elseif ($tipo === 'med_reporte') {
    // Una hoja del reporte del turno del servicio médico (cuidado 44): el administrador de la planta y Administración AVBA, cualquiera;
    // el servicio médico, las de sus reportes. Se abre en el navegador (foto o PDF)
    $c = ReportesMedico::rutaArchivo($pdo, (int)($_GET['id'] ?? 0), !empty($_GET['m']), $usr);
    if (!$c) fallo(404, 'Esa hoja ya no está disponible.');
    [$abs, $ext, $nombre] = $c;
    $mimes = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'];
    header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
    header('Content-Disposition: inline; filename="' . $nombre . '"');
    header('Cache-Control: private, max-age=86400');      // una hoja no cambia: cada una tiene su id
} elseif ($tipo === 'ind_reporte') {
    // Una lista del reporte de las inducciones (cuidado 49): el administrador de la planta y Administración AVBA, cualquiera; el
    // encargado de las inducciones, las de sus reportes. Se abre en el navegador (foto o PDF)
    $c = ReportesInduccion::rutaArchivo($pdo, (int)($_GET['id'] ?? 0), !empty($_GET['m']), $usr);
    if (!$c) fallo(404, 'Esa hoja ya no está disponible.');
    [$abs, $ext, $nombre] = $c;
    $mimes = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'];
    header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
    header('Content-Disposition: inline; filename="' . $nombre . '"');
    header('Cache-Control: private, max-age=86400');      // una hoja no cambia: cada una tiene su id
} elseif ($tipo === 'doc_hoja') {
    // Una hoja de un documento del control documental (TMZ, cuidado 51): Administración AVBA y la revisión documental, cualquiera; la
    // cuenta de una empresa, las de sus documentos. Se abre en el navegador (foto o PDF)
    $c = Documental::rutaHoja($pdo, (int)($_GET['id'] ?? 0), !empty($_GET['m']), $usr);
    if (!$c) fallo(404, 'Esa hoja ya no está disponible.');
    [$abs, $ext, $nombre] = $c;
    $mimes = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'];
    header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
    header('Content-Disposition: inline; filename="' . $nombre . '"');
    header('Cache-Control: private, no-store');           // identificaciones y documentos médicos: al salir no quedan en esa computadora
} elseif ($tipo === 'doc_registro') {
    // (LAL, cuidado 68) El registro de los documentos en Excel (DOC_REGISTRO): Administración, el administrador de la planta y la revisión documental
    $archivo = basename((string)($_GET['f'] ?? ''));
    $abs = Documental::rutaRegistro($archivo, $usr);
    if (!$abs) fallo(404, 'El archivo ya no está disponible. Vuelve a generarlo.');
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="' . $archivo . '"');
    header('Cache-Control: no-store');
} elseif ($tipo === 'reporte') {
    if (!Tablero::puede($usr)) fallo(403, 'Tu cuenta no tiene acceso al tablero.');
    $archivo = basename((string)($_GET['f'] ?? ''));
    $abs = Tablero::rutaReporte($archivo);
    if (!$abs) fallo(404, 'El reporte ya no está disponible. Vuelve a generarlo.');
    $excel = str_ends_with($archivo, '.xlsx');
    header('Content-Type: ' . ($excel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf'));
    header('Content-Disposition: ' . ($excel ? 'attachment' : 'inline') . '; filename="' . $archivo . '"');
    header('Cache-Control: no-store');
} else {
    fallo(400, 'Solicitud no válida.');
}
while (ob_get_level() > 0) ob_end_clean();
header('X-Content-Type-Options: nosniff');
header('Content-Length: ' . filesize($abs));
readfile($abs);
