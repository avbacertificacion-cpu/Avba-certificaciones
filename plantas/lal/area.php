<?php
/* ══════════════════════════════════════════════════════════════
   EL ÁREA DE PRUEBAS, su servidor (cuidado 63; api/AreaPruebas.php). En la planta de verdad contesta 404 y no abre la base.
     POST area.php  {accion, llave, …}   la llave es la clave del enlace (nunca va en la dirección)
       ESTADO                     lo que enseña area.html (y trae el código nuevo si la planta se publicó)
       ENTRAR {papel}             la sesión de ese papel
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
$quien = AreaPruebas::quien(is_string($d['llave'] ?? null) ? $d['llave'] : '');
if ($quien === '') { usleep(400000); respuesta(['status' => 'error', 'codigo' => 'LLAVE', 'message' => 'Esa clave no es la del área de pruebas. Abre el enlace completo que te mandó AVBA.'], 403); }
try {
    $a = (string)($d['accion'] ?? '');
    if ($a === 'ESTADO' && AreaPruebas::alDia()) respuesta(['status' => 'success', 'actualizada' => true]);
    $pdo = Database::conexion();
    $area = new AreaPruebas($pdo, new Auth($pdo));
    switch ($a) {
        case 'ESTADO':  respuesta($area->estado($quien));
        case 'ENTRAR':  respuesta($area->entrar((string)($d['papel'] ?? ''), $quien));
        case 'EJEMPLO': respuesta($area->ejemplo((int)($d['tipo_id'] ?? 0), (int)($d['persona_id'] ?? 0), (string)($d['caso'] ?? 'bien')));
        case 'QR':      respuesta($area->qr());
        case 'EMPEZAR': respuesta($area->empezar());
    }
    respuesta(['status' => 'error', 'message' => 'Acción no reconocida.'], 400);
} catch (\Throwable $e) {
    error_log('[area] ' . $e->getMessage());
    respuesta(['status' => 'error', 'message' => 'Algo falló en el área de pruebas. Vuelve a intentarlo.'], 500);
}
