<?php
/* ══════════════════════════════════════════════════════════════
   EL ÁREA DE PRUEBAS, su servidor (cuidado 63; api/AreaPruebas.php). En la planta de verdad contesta 404 y no abre la base.
     POST area.php  {accion, llave, …}   la llave es la clave del enlace (nunca va en la dirección)
       LOGIN {usuario, password}  el acceso que se mandó por correo: regresa la llave (lo único que no la pide)
       ESTADO                     lo que enseña area.html (y trae el código nuevo si la planta se publicó)
       ENTRAR {papel, empresa_id} la sesión de ese papel (la empresa: la que se eligió)
       EMPRESA {nombre, rfc}      «Crear mi empresa»
       EJEMPLO {tipo_id, persona_id, caso}   un documento de ejemplo para la ventana de subir
       QR                         el QR de cada persona, para la cámara de prueba de la caseta
       EMPEZAR                    deja todo como al principio
   ══════════════════════════════════════════════════════════════ */
ob_start();
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
$C = __DIR__ . '/config/config.php';
if (is_file($C)) require_once $C;
if (!defined('AREA_PRUEBAS') || AREA_PRUEBAS !== true) { http_response_code(404); echo json_encode(['status' => 'error', 'message' => 'Aquí no hay un área de pruebas.'], JSON_UNESCAPED_UNICODE); exit; }
require_once __DIR__ . '/api/helpers.php';
foreach (['Auth', 'ControlAccesos', 'Tablero', 'Personal', 'Asistencia', 'Diagnostico', 'Drive', 'SharePoint', 'EnlaceSupervisor', 'VistaPrevia', 'RegistroAvba', 'Pagos', 'Correo', 'CarnetsPdf', 'ReportesMedico', 'ReportesInduccion',
          'Gemini', 'Documental', 'BaseEmpresas', 'AreaPruebas'] as $x) require_once __DIR__ . "/api/$x.php";
if (!AreaPruebas::disponible()) respuesta(['status' => 'error', 'message' => 'El área de pruebas no está bien configurada.'], 404);
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
$d = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($d)) respuesta(['status' => 'error', 'message' => 'Petición no válida.'], 400);
$t = fn(string $k): string => is_string($d[$k] ?? null) ? $d[$k] : '';
$a = $t('accion'); $emp = (int)($d['empresa_id'] ?? 0); $nombre = '';
// El usuario y la contraseña que mandó Administración por correo: se cambian por una llave (api/AreaAccesos.php)
if ($a === 'LOGIN') respuesta(AreaAccesos::entrar(Database::conexion(), $t('usuario'), $t('password'), (string)($_SERVER['REMOTE_ADDR'] ?? '')));
$quien = AreaPruebas::quien($t('llave'));
if ($quien === '') [$quien, $nombre] = AreaAccesos::quien(Database::conexion(), $t('llave'));
if ($quien === '') { usleep(400000); respuesta(['status' => 'error', 'codigo' => 'LLAVE', 'message' => 'Tu acceso ya no sirve. Entra otra vez con tu usuario y tu contraseña, o abre el enlace completo que te mandó AVBA.'], 403); }
try {
    if ($a === 'ESTADO' && AreaPruebas::alDia()) respuesta(['status' => 'success', 'actualizada' => true]);
    $pdo = Database::conexion();
    $area = new AreaPruebas($pdo, new Auth($pdo));
    switch ($a) {
        case 'ESTADO':  respuesta($area->estado($quien, $emp, $nombre));
        case 'ENTRAR':  respuesta($area->entrar($t('papel'), $quien, $emp));
        case 'EMPRESA': respuesta($area->empresaNueva($t('nombre'), $t('rfc')));
        case 'EJEMPLO': respuesta($area->ejemplo((int)($d['tipo_id'] ?? 0), (int)($d['persona_id'] ?? 0), $t('caso') ?: 'bien', $emp));
        case 'QR':      respuesta($area->qr($emp));
        case 'EMPEZAR': respuesta($area->empezar());
    }
    respuesta(['status' => 'error', 'message' => 'Acción no reconocida.'], 400);
} catch (\Throwable $e) {
    error_log('[area] ' . $e->getMessage());
    respuesta(['status' => 'error', 'message' => 'Algo falló en el área de pruebas. Vuelve a intentarlo.'], 500);
}
