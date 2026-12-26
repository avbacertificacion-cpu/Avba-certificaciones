<?php
/**
 * AVBA Certificaciones — API Principal
 * Punto de entrada único para todas las peticiones del frontend.
 *
 * GET  /api/?action=XXX         → acciones de lectura
 * POST /api/                     → acciones de escritura (JSON body)
 */

// ── Bootstrap ─────────────────────────────────────────────
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../config/database.php';

/*
 * Un solo reloj para todo el sistema: la hora del centro de México (UTC−6, sin
 * horario de verano desde 2022). La conexión a la base ya trabaja así (SET
 * time_zone en config/database.php); PHP, en cambio, tomaba la zona que tuviera
 * puesta el servidor. Si ésa es UTC —lo habitual en un hospedaje—, de las 6 de
 * la tarde a la medianoche date('Y-m-d') ya da el día siguiente, y toda
 * comparación entre una hora de la base y una de PHP se desfasa seis horas: el
 * bloqueo por intentos fallidos de acceso, por ejemplo, nunca llegaba a
 * aplicarse.
 *
 * 'Etc/GMT+6' es UTC−6 fijo (en esa familia de nombres el signo va invertido):
 * coincide siempre con el '-06:00' de la base, sin depender de qué tan al día
 * tenga el servidor sus tablas de husos horarios.
 *
 * Va aquí y no en config/: esa carpeta no viaja en el despliegue (el servidor
 * conserva la suya, con sus credenciales), así que lo que se ponga allá nunca
 * llega a producción.
 *
 * Si la instalación de PHP no conociera ese nombre (devuelve false y no cambia
 * nada), se usa el de la ciudad. Administración → Diagnóstico → «Reloj del
 * servidor» dice si PHP y la base marcan la misma hora.
 */
if (!@date_default_timezone_set('Etc/GMT+6')) {
    @date_default_timezone_set('America/Mexico_City');
}

require_once __DIR__ . '/helpers.php';
// Con guarda a propósito: el envío al servidor es por SCP y falla a ratos a
// medio camino. Si este archivo no llegó, el sistema debe seguir en pie con
// una sola división, no caerse entero por un require.
if (is_file(__DIR__ . '/Divisiones.php')) require_once __DIR__ . '/Divisiones.php';
require_once __DIR__ . '/Huella.php';
require_once __DIR__ . '/Auth.php';
require_once __DIR__ . '/Dispositivos.php';
require_once __DIR__ . '/ControlAccesos.php';
require_once __DIR__ . '/Inspecciones.php';
require_once __DIR__ . '/Calidad.php';
require_once __DIR__ . '/Certificaciones.php';
require_once __DIR__ . '/ValidarQR.php';
require_once __DIR__ . '/Admin.php';
require_once __DIR__ . '/Auditorias.php';
require_once __DIR__ . '/AvbaAdmin.php';
require_once __DIR__ . '/Personal.php';
require_once __DIR__ . '/Accesorios.php';
require_once __DIR__ . '/Pnd.php';
require_once __DIR__ . '/ClienteEquipos.php';
require_once __DIR__ . '/ClientePersonal.php';
require_once __DIR__ . '/SolicitudesCert.php';
require_once __DIR__ . '/ClienteProveedores.php';
require_once __DIR__ . '/ClienteMateriales.php';
require_once __DIR__ . '/ClienteConfig.php';
require_once __DIR__ . '/ClienteMantenimiento.php';
require_once __DIR__ . '/ClienteSubusuarios.php';
require_once __DIR__ . '/ClienteRH.php';
require_once __DIR__ . '/PagosServicios.php';
require_once __DIR__ . '/Anuncios.php';
require_once __DIR__ . '/Examenes.php';
require_once __DIR__ . '/VerificacionIA.php';
require_once __DIR__ . '/Recomendaciones.php';
require_once __DIR__ . '/Envios.php';
require_once __DIR__ . '/Diagnostico.php';
require_once __DIR__ . '/LectorIA.php';
require_once __DIR__ . '/NoConformidades.php';
require_once __DIR__ . '/DictamenAnexos.php';
require_once __DIR__ . '/ReporteChecklist.php';
require_once __DIR__ . '/VistaPortal.php';
require_once __DIR__ . '/Arneses.php';
require_once __DIR__ . '/ClienteImpresion.php';
require_once __DIR__ . '/ClienteEnvios.php';
require_once __DIR__ . '/Contabilidad.php';
require_once __DIR__ . '/MaterialControl.php';
require_once __DIR__ . '/ClaudeIA.php';
// El contrato va primero: Facturama lo extiende.
require_once __DIR__ . '/Timbrado.php';
require_once __DIR__ . '/Facturama.php';
require_once __DIR__ . '/Presupuestos.php';

// ── Headers de seguridad ──────────────────────────────────
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: strict-origin-when-cross-origin');

// ── Anti-caché ────────────────────────────────────────────
// Las respuestas de la API son datos vivos: nunca deben cachearse. Sin esto,
// el navegador (sobre todo Safari/iOS) puede devolver una respuesta GET vieja
// al recargar — p. ej. un registro recién aprobado en Calidad no aparecía en
// Certificaciones porque la lista se servía desde caché.
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

// Eliminar header que expone versión de PHP
header_remove('X-Powered-By');

// CORS: solo orígenes explícitamente permitidos
$requestOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = array_map('trim', explode(',', defined('CORS_ORIGINS') ? CORS_ORIGINS : ''));
// La app móvil lleva sus pantallas dentro y llama a la API desde su propio
// origen: capacitor://localhost en iOS, https://localhost en Android.
$allowedOrigins = array_values(array_unique(array_filter(array_merge(
    $allowedOrigins, ['capacitor://localhost', 'https://localhost', 'ionic://localhost']
))));
if ($requestOrigin && in_array($requestOrigin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $requestOrigin);
    header('Vary: Origin');
} elseif (!$requestOrigin) {
    // Misma origen (sin header Origin)
    header('Access-Control-Allow-Origin: ' . ($allowedOrigins[0] ?? '*'));
}
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Token');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// ── Extraer token ─────────────────────────────────────────
$token = null;
// Authorization: Bearer <token>  (directo o via REDIRECT_ en algunos configs de Apache)
$authHeader = $_SERVER['HTTP_AUTHORIZATION']
    ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
    ?? '';
if (preg_match('/Bearer\s+(.+)/i', $authHeader, $m)) {
    $token = trim($m[1]);
}
// X-Token: <token>  (header personalizado, sin prefijo Bearer)
if (!$token && !empty($_SERVER['HTTP_X_TOKEN'])) {
    $token = trim($_SERVER['HTTP_X_TOKEN']);
}

// ── Leer body (POST) ──────────────────────────────────────
$body   = [];
$raw    = file_get_contents('php://input');
if ($raw) {
    $body = json_decode($raw, true) ?? [];
}
// Soporte multipart/form-data (subida de archivos)
if (empty($body) && !empty($_POST)) {
    $body = $_POST;
}
if (!$token && isset($body['token'])) {
    $token = $body['token'];
}

// ── Determinar método y acción ────────────────────────────
$method = $_SERVER['REQUEST_METHOD'];
$action = '';

if ($method === 'GET') {
    $action = $_GET['action'] ?? '';
    if (!$token && isset($_GET['token'])) {
        $token = $_GET['token'];
    }
} else {
    $action  = $body['action']  ?? '';
    $payload = $body['payload'] ?? $body;
}
// El token sólo puede ser texto. Del cuerpo o de la URL puede llegar otra cosa
// ({"token": 5}, token[]=x) y los validadores esperan string: con un arreglo
// PHP lanzaba TypeError y la respuesta era «Error interno» (500) en vez de
// «sin sesión». Lo que no sea texto, o venga vacío, cuenta como sin token.
$token = is_string($token) && trim($token) !== '' ? trim($token) : null;
// Token de esta petición, a la mano de quien firme enlaces de descarga (helpers.php).
avbaFijarTokenSesion($token);


// ══════════════════════════════════════════════════════════
//  DIVISIÓN: qué base atiende esta petición
//
//  Cada división lleva su propio expediente en su propia base, con el mismo
//  esquema y sus propias cuentas. Una persona existe en una y sólo en una, así
//  que basta con encontrar dónde vale su token: a partir de ahí todo el sistema
//  trabaja contra esa base sin enterarse de que existe la otra.
//
//  Se resuelve aquí, antes de construir nada, porque cada clase recibe su
//  conexión en el constructor.
// ══════════════════════════════════════════════════════════
$conexiones = class_exists('Divisiones')
    ? Divisiones::conexiones()
    : ['principal' => Database::getConnection()];

$sesion   = resolverSesion($conexiones, $token);
$division = $sesion['division'] ?? 'principal';
$pdo      = $sesion['pdo'] ?? Database::getConnection();

// Vista del portal desde Administración: sólo consulta. Lo que no sea lectura
// se rechaza aquí, antes de llegar a cualquier módulo.
if (!empty($sesion['usuario']['vista_admin']) && !VistaPortal::permitida((string)$action)) {
    respuesta(['status' => 'error', 'vista' => true,
               'message' => 'Vista de administrador: sólo consulta. Este cambio no se aplicó.'], 403);
}

// Cuenta de caseta (rol ACCESOS): sólo toma las fotos de entradas y salidas.
// Todo lo demás se rechaza aquí, venga de la pantalla o de quien sea: así no
// depende de que cada acción del sistema revise el rol por su cuenta.
// Cerrar sesión y pedir un ticket de descarga (las fotos de evidencia del
// panel) también le tocan: sin ellos la caseta no podía salir ni ver fotos.
if (($sesion['usuario']['rol_base'] ?? '') === 'ACCESOS' && !in_array((string)$action, [
        'ACCESO_REGISTRAR', 'LISTAR_ACCESOS', 'LISTAR_ACCESOS_LUGARES', 'ACCESO_ELIMINAR', 'ACCESOS_EXISTEN', 'ACCESOS_MI_PUNTO',
        'ACCESOS_TARJETA_REGLAS',
        'PASSKEY_OPCIONES_REGISTRO', 'PASSKEY_REGISTRAR', 'APP_REGISTRAR_DISPOSITIVO', 'APP_VERSION',
        'LOGOUT', 'TICKET_DESCARGA',
    ], true)) {
    respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo puede registrar entradas y salidas.'], 403);
}

// ══════════════════════════════════════════════════════════
//  PERMISOS POR ACCIÓN
//
//  Quién puede llamar cada acción, en un solo lugar y antes de llegar a
//  cualquier módulo. Antes cada caso revisaba el rol por su cuenta y muchos
//  sólo pedían "una sesión": así una cuenta de cliente aprobaba en Calidad,
//  leía CURP de participantes o metía piezas en inspecciones ajenas.
//
//  Reglas:
//   · Lo que no está en el mapa se niega (400, como una acción desconocida).
//     Al agregar una acción nueva hay que darla de alta aquí.
//   · P_PUBLICO: sin sesión (validación pública, entrar, catálogos de captura).
//   · P_PARTICIPANTE: token de la sesión de un curso; lo valida la acción.
//   · P_SESION: cualquier sesión; la acción sólo toca lo de esa cuenta.
//   · Lista de roles: el rol ACTIVO debe estar en ella (el "sombrero puesto").
//   · ['cuenta' => [...]]: basta con que la cuenta TENGA uno de esos roles.
//     Es para lo que reenvía la bandeja sin señal y lo que precarga la app:
//     llegan con el token de la cuenta, sea cual sea el rol activo en ese
//     momento, y negarlo con 403 daría por fallida una captura legítima.
//   · Sin sesión → 401 (la pantalla manda a entrar de nuevo). Con sesión pero
//     sin el rol → 403: con 401 los interceptores de las pantallas borran la
//     sesión y sacan al usuario por un simple botón que no le toca.
//
//  Los roles de cada lista salen de las pantallas que llaman la acción:
//  admin.html = ADMIN; calidad.html = CALIDAD, ADMIN y CERTIFICACIONES;
//  certificaciones.html = CERTIFICACIONES, ADMIN y CALIDAD; inspector.html y
//  pnd.html = INSPECTOR, ADMIN y CALIDAD; personal.html = ADMIN y CALIDAD;
//  administrativo.html y presupuestos.html = ADMINISTRATIVO y ADMIN;
//  accesos.html = los de ControlAccesos::ROLES; portal-cliente.html = CLIENTE
//  (también sub-usuarios y la vista de administrador) y ADMIN.
//  Que una pantalla se abra con varios roles no reparte sus botones: aprobar,
//  rechazar y corregir el expediente es de Calidad (R_CAL) y emitir, enviar,
//  publicar o retornar es de Certificaciones (R_CERT), como ya hacían
//  APROBAR_SESION_ACC, PUBLICAR_PORTAL_CLIENTE o EMITIR_CERT_ACC. Quien hace
//  las dos cosas tiene los dos roles y cambia el activo (Auth::cambiarRol).
//  Los casos conservan su propia revisión: el mapa es la primera puerta, no
//  la única. El alcance fino (empresa, sub-usuario, sesión propia) sigue en
//  cada caso.
// ══════════════════════════════════════════════════════════
const P_PUBLICO      = 'PUBLICO';
const P_PARTICIPANTE = 'PARTICIPANTE';
const P_SESION       = 'SESION';

const R_ADMIN   = ['ADMIN'];
const R_ADMV    = ['ADMIN', 'ADMINISTRATIVO'];                              // administrativo, presupuestos
const R_CAL     = ['ADMIN', 'CALIDAD'];                                     // revisión de Calidad y catálogos
const R_CERT    = ['ADMIN', 'CERTIFICACIONES'];                             // emitir y enviar
const R_CALCERT = ['ADMIN', 'CALIDAD', 'CERTIFICACIONES'];                  // consultar el expediente
const R_CAMPO   = ['ADMIN', 'CALIDAD', 'INSPECTOR'];                        // captura en campo
const R_INTERNO = ['ADMIN', 'CALIDAD', 'CERTIFICACIONES', 'INSPECTOR'];     // personal técnico
const R_STAFF   = ['ADMIN', 'ADMINISTRATIVO', 'CALIDAD', 'CERTIFICACIONES', 'INSPECTOR'];
const R_PORTAL  = ['CLIENTE', 'ADMIN'];                                     // portal del cliente
const R_CLIENTE = ['CLIENTE'];                  // la cuenta del cliente; cada caso exige la principal si toca
const R_ACCESOS = ControlAccesos::ROLES;        // control de accesos (ControlAccesos::permitido)

const PERMISOS_ACCIONES = [
    // ── Públicas y de sesión ──────────────────────────────
    'VALIDAR_QR'                => P_PUBLICO,     // validación pública (el límite de consultas va en ValidarQR)
    'LISTAR_ANUNCIOS_PUBLICO'   => P_PUBLICO,
    'LOGIN'                     => P_PUBLICO,
    'LOGOUT'                    => P_PUBLICO,     // siempre responde éxito; cierra el token que traiga, también el de un curso
    'APP_VERSION'               => P_PUBLICO,
    'PASSKEY_OPCIONES_ACCESO'   => P_PUBLICO,
    'PASSKEY_ACCEDER'           => P_PUBLICO,
    'APP_ACCEDER'               => P_PUBLICO,
    'APP_OLVIDAR_DISPOSITIVO'   => P_PUBLICO,     // exige el secreto del propio dispositivo
    'EXAMEN_ENVIAR'             => P_PUBLICO,     // lo identifica el token del intento, no la sesión
    'getMaquinaria'             => P_PUBLICO,     // catálogos de la captura (sin datos de nadie)
    'GET_MAQUINARIA'            => P_PUBLICO,
    'getChecklist'              => P_PUBLICO,
    'GET_CHECKLIST'             => P_PUBLICO,
    'TICKET_DESCARGA'           => P_SESION,
    'CAMBIAR_ROL'               => P_SESION,      // Auth rechaza un rol que la cuenta no tenga
    'MIS_ROLES'                 => P_SESION,
    'PASSKEY_OPCIONES_REGISTRO' => P_SESION,
    'PASSKEY_REGISTRAR'         => P_SESION,
    'APP_REGISTRAR_DISPOSITIVO' => P_SESION,

    // ── Participantes de un curso (token de la sesión de acceso) ──
    'SESION_INFO'               => P_PARTICIPANTE,
    'EXAMENES_DISPONIBLES'      => P_PARTICIPANTE,
    'PARTICIPANTE_MIS_DATOS'    => P_PARTICIPANTE,
    'PARTICIPANTE_REGISTRAR'    => P_PARTICIPANTE,
    'PARTICIPANTE_GUARDAR'      => P_PARTICIPANTE,
    'EXAMEN_INICIAR'            => P_PARTICIPANTE,

    // ── Administración ────────────────────────────────────
    'LISTAR_USUARIOS'           => R_ADMIN,
    'LISTAR_CLIENTES_ADMIN'     => R_ADMIN,
    'BITACORA_ROLES'            => R_ADMIN,
    'CREAR_USUARIO'             => R_ADMIN,
    'EDITAR_USUARIO'            => R_ADMIN,
    'DESACTIVAR_USUARIO'        => R_ADMIN,
    'ELIMINAR_USUARIO'          => R_ADMIN,
    'SUBIR_FIRMA'               => R_ADMIN,
    'ELIMINAR_FIRMA'            => R_ADMIN,
    'LISTAR_ANUNCIOS'           => R_ADMIN,
    'SUBIR_ANUNCIO'             => R_ADMIN,
    'ACTUALIZAR_ANUNCIO'        => R_ADMIN,
    'ELIMINAR_ANUNCIO'          => R_ADMIN,
    'ADMIN_VISTA_PORTAL'        => R_ADMIN,
    'LISTAR_DISPOSITIVOS_USUARIO' => R_ADMIN,
    'QUITAR_DISPOSITIVO'        => R_ADMIN,
    'GET_SMTP_CONFIG'           => R_ADMIN,
    'SAVE_SMTP_CONFIG'          => R_ADMIN,
    'TEST_SMTP_CONFIG'          => R_ADMIN,
    'PROBAR_SERVICIOS'          => R_ADMIN,
    'PLANTILLAS_LECTURA'        => R_ADMIN,
    'PROBAR_LECTURA_IA'         => R_ADMIN,
    'REPARAR_MODELO_GEMINI'     => R_ADMIN,
    'MODELOS_GEMINI'            => R_ADMIN,
    'CONTA_PERIODOS'            => R_ADMIN,
    'CONTA_CATALOGO'            => R_ADMIN,
    'CONTA_MOVIMIENTOS'         => R_ADMIN,
    'CONTA_REEMBOLSOS'          => R_ADMIN,
    'CONTA_SALDOS'              => R_ADMIN,
    'CONTA_BALANCE'             => R_ADMIN,
    'CONTA_GUARDAR_PERIODO'     => R_ADMIN,
    'CONTA_ELIMINAR_PERIODO'    => R_ADMIN,
    'CONTA_GUARDAR_CATALOGO'    => R_ADMIN,
    'CONTA_ELIMINAR_CATALOGO'   => R_ADMIN,
    'CONTA_GUARDAR_MOVIMIENTO'  => R_ADMIN,
    'CONTA_ELIMINAR_MOVIMIENTO' => R_ADMIN,

    // ── Administrativo: personal AVBA, material, pagos y presupuestos ──
    'LISTAR_AVBA_PERSONAL'      => R_ADMV,
    'DETALLE_AVBA_PERSONAL'     => R_ADMV,
    'CONFIG_AVBA'               => R_ADMV,
    'GUARDAR_AVBA_PERSONAL'     => R_ADMV,
    'ELIMINAR_AVBA_PERSONAL'    => R_ADMV,
    'GUARDAR_CONFIG_AVBA'       => R_ADMV,
    'SUBIR_FOTO_AVBA_PERSONAL'  => R_ADMV,
    'GUARDAR_CAPACITACION_AVBA' => R_ADMV,
    'ELIMINAR_CAPACITACION_AVBA' => R_ADMV,
    'EMITIR_DOC_AVBA_PERSONAL'  => R_ADMV,
    'ENVIAR_CAPACITACION_CALIDAD' => R_ADMV,
    'GUARDAR_CERT_AVBA_PERSONAL' => R_ADMV,
    'ELIMINAR_CERT_AVBA_PERSONAL' => R_ADMV,
    'SUBIR_DOC_AVBA_PERSONAL'   => R_ADMV,
    'ELIMINAR_DOC_AVBA_PERSONAL' => R_ADMV,
    'LISTAR_MATERIAL_VALES'     => R_ADMV,
    'DETALLE_MATERIAL_VALE'     => R_ADMV,
    'GUARDAR_MATERIAL_VALE'     => R_ADMV,
    'RETIRAR_MATERIAL_VALE'     => R_ADMV,
    'REABRIR_MATERIAL_VALE'     => R_ADMV,
    'ELIMINAR_MATERIAL_VALE'    => R_ADMV,
    'SUBIR_DOC_MATERIAL'        => R_ADMV,
    'ELIMINAR_DOC_MATERIAL'     => R_ADMV,
    'LISTAR_PAGOS_SERVICIOS'    => R_ADMV,
    'LISTAR_DOCS_SERVICIO'      => R_ADMV,
    'GUARDAR_PAGO_SERVICIO'     => R_ADMV,
    'MARCAR_PAGADO_SERVICIO'    => R_ADMV,
    'ELIMINAR_PAGO_SERVICIO'    => R_ADMV,
    'SUBIR_DOC_SERVICIO'        => R_ADMV,
    'ELIMINAR_DOC_SERVICIO'     => R_ADMV,
    'PRES_CONFIG'               => R_ADMV,
    'PRES_SERVICIOS'            => R_ADMV,
    'PRES_CLIENTES'             => R_ADMV,
    'PRES_LISTAR'               => R_ADMV,
    'PRES_DETALLE'              => R_ADMV,
    'PRES_INSPECCIONES'         => R_ADMV,
    'PRES_BUSCAR_SAT'           => R_ADMV,
    'PRES_FACTURACION_INFO'     => R_ADMV,
    'PRES_VER_PROPUESTA'        => R_ADMV,
    'PRES_GUARDAR_CONFIG'       => R_ADMV,
    'PRES_GUARDAR_SERVICIO'     => R_ADMV,
    'PRES_ELIMINAR_SERVICIO'    => R_ADMV,
    'PRES_LEER_CSF'             => R_ADMV,
    'PRES_GUARDAR_CLIENTE'      => R_ADMV,
    'PRES_ELIMINAR_CLIENTE'     => R_ADMV,
    'PRES_GUARDAR'              => R_ADMV,
    'PRES_ESTADO'               => R_ADMV,
    'PRES_ELIMINAR'             => R_ADMV,
    'PRES_PDF'                  => R_ADMV,
    'PRES_GENERAR_PROPUESTA'    => R_ADMV,
    'PRES_ELIMINAR_PROPUESTA'   => R_ADMV,
    'PRES_FACTURAR'             => R_ADMV,
    'PRES_ENVIAR_FACTURA'       => R_ADMV,
    'PRES_ENVIAR'               => R_ADMV,
    'PRES_CANCELAR_FACTURA'     => R_ADMIN,

    // ── Control de accesos ────────────────────────────────
    'ACCESO_REGISTRAR'          => R_ACCESOS,
    'LISTAR_ACCESOS'            => R_ACCESOS,
    'LISTAR_ACCESOS_LUGARES'    => R_ACCESOS,
    'ACCESO_ELIMINAR'           => R_ACCESOS,
    'ACCESOS_EXISTEN'           => R_ACCESOS,
    'ACCESOS_PDF'               => R_ACCESOS,
    'ACCESOS_PDF_DATOS'         => R_ACCESOS,
    'ACCESOS_MI_PUNTO'          => R_ACCESOS,
    'ACCESOS_PUNTOS'            => R_ACCESOS,
    'ACCESOS_PUNTO_ASIGNAR'     => R_ACCESOS,
    'ACCESOS_EN_PLANTA'         => R_ACCESOS,
    'ACCESOS_PERSONA'           => R_ACCESOS,
    'ACCESOS_DAR_SALIDA'        => R_ACCESOS,
    'ACCESOS_EQUIPO_LIBERAR'    => R_ACCESOS,
    'ACCESOS_TARJETA_REGLAS'    => R_ACCESOS,

    // ── Inspector: captura y lo suyo ──────────────────────
    // Lo que precarga la app o reenvía la bandeja sin señal va por 'cuenta'.
    'NUEVA_INSPECCION'          => ['cuenta' => R_CAMPO],
    'GET_MIS_INSPECCIONES'      => ['cuenta' => R_CAMPO],
    'MI_INSPECCION_PREPARADA'   => ['cuenta' => R_CAMPO],
    'GET_MIS_ACCESORIOS'        => ['cuenta' => R_CAMPO],
    'GET_MIS_CURSOS'            => ['cuenta' => R_CAMPO],
    'GET_MIS_PND'               => ['cuenta' => R_CAMPO],
    'GET_MIS_ARNESES'           => ['cuenta' => R_CAMPO],
    'REPORTE_CHECKLIST'         => R_CAMPO,       // ReporteChecklist: la propia, o cualquiera para Admin/Calidad
    'NUEVA_PND'                 => ['cuenta' => R_CAMPO],
    'CREAR_SESION_ACCESORIOS'   => ['cuenta' => R_CAMPO],
    'GUARDAR_ACCESORIO'         => ['cuenta' => R_CAMPO],   // el inspector, sólo en sus sesiones (ver el caso)
    'DUPLICAR_ACCESORIO'        => ['cuenta' => R_CAMPO],
    'COMPLETAR_SESION_ACC'      => ['cuenta' => R_CAMPO],   // Accesorios::borradorDe: sólo su borrador
    'ENVIAR_SESION_ACC'         => ['cuenta' => R_CAMPO],
    'CREAR_SESION_ARNESES'      => ['cuenta' => R_CAMPO],
    'GUARDAR_ITEM_ARNES'        => ['cuenta' => R_CAMPO],   // el inspector, sólo en sus sesiones (ver el caso)
    'GUARDAR_PARTICIPANTE'      => ['cuenta' => R_INTERNO], // dueño y estatus al editar: Personal::guardarParticipante
    'CREAR_SESION_ACCESO'       => ['ADMIN', 'INSPECTOR'],
    'CERRAR_SESION_ACCESO'      => ['cuenta' => ['ADMIN', 'INSPECTOR']],
    'SESION_AGREGAR_EMPRESA'    => ['cuenta' => ['ADMIN', 'INSPECTOR']],
    'OBTENER_PARTICIPANTES_SESION' => R_CAMPO,    // el inspector, sólo las sesiones que él abrió
    'GET_NEXT_QR_ACC'           => R_INTERNO,
    'GET_NEXT_QRS_ACC'          => R_INTERNO,
    'GET_NEXT_QR_ARNES'         => R_INTERNO,
    // Catálogos de captura: los baja la precarga de la app.
    'LISTAR_CURSOS'             => ['cuenta' => R_STAFF],
    'LISTAR_OCUPACIONES'        => ['cuenta' => ['ADMIN', 'ADMINISTRATIVO', 'CALIDAD', 'CERTIFICACIONES', 'INSPECTOR', 'CLIENTE']],
    'LISTAR_TIPOS_ACCESORIO'    => ['cuenta' => R_INTERNO],
    'SUGERENCIAS_ACC'           => ['cuenta' => R_INTERNO],
    'LISTAR_TIPOS_ARNES'        => ['cuenta' => R_INTERNO],
    'LISTAR_CHECKLIST_ARNES'    => ['cuenta' => R_INTERNO],
    'SUGERENCIAS_ARNES'         => ['cuenta' => R_INTERNO],
    'CLIENTES_OFFLINE'          => ['cuenta' => R_INTERNO],
    'BUSCAR_CLIENTE'            => R_INTERNO,
    'LISTAR_EVIDENCIAS'         => R_INTERNO,     // y sólo carpetas de evidencia (ver el caso)
    'LISTAR_RECOMENDACIONES'    => R_INTERNO,
    'CREAR_RECOMENDACION'       => ['cuenta' => R_INTERNO],
    'ELIMINAR_RECOMENDACION'    => ['cuenta' => R_INTERNO],

    // ── Calidad ───────────────────────────────────────────
    'getDataCalidad'            => R_CALCERT,
    'GET_DATA_CALIDAD'          => R_CALCERT,
    'VALIDAR_CALIDAD'           => R_CAL,
    'APROBAR_CALIDAD'           => R_CAL,
    'RECHAZAR_CALIDAD'          => R_CAL,
    'ACTUALIZAR_CALIDAD'        => R_CALCERT,     // Certificaciones sólo la hora y el correo (ver el caso)
    'CAMBIAR_INSPECTOR_EQUIPO'  => R_CAL,
    'GENERAR_QR_LOTE'           => R_CAL,
    'LISTAR_QR_INFO'            => R_CAL,
    'QR_EXTRA_LISTAR'           => R_CAL,
    'QR_EXTRA_AGREGAR'          => R_CAL,
    'QR_EXTRA_QUITAR'           => R_CAL,
    'SUBIR_EVIDENCIA_CALIDAD'   => R_CAL,
    'GET_TODAS_INSPECCIONES'    => R_CAL,
    'ELIMINAR_EQUIPO'           => R_CAL,
    'GET_DATA_PND'              => R_CALCERT,
    'ACTUALIZAR_PND'            => R_CAL,
    'GENERAR_REPORTE_PND'       => R_CALCERT,
    'APROBAR_PND'               => R_CAL,
    'RECHAZAR_PND'              => R_CAL,
    'ELIMINAR_PND'              => R_CAL,
    'LISTAR_AUDITORIAS'         => R_CAL,
    'PREVIEW_AUDITORIA'         => R_CAL,
    'DETALLE_AUDITORIA'         => R_CAL,
    'CREAR_AUDITORIA'           => R_CAL,
    'ELIMINAR_AUDITORIA'        => R_CAL,
    'LISTAR_INFORMES_INSPECCIONES' => R_CAL,
    'DETALLE_INFORME_INSPECCIONES' => R_CAL,
    'GENERAR_INFORME_INSPECCIONES' => R_CAL,
    'DESCARGAR_INFORME_INSPECCIONES' => R_CAL,
    'EQUIPOS_ALCANCE_EMA'       => R_CAL,
    'EXPEDIENTE_GRUA_AUD'       => R_CAL,
    'LISTAR_NO_CONFORMIDADES'   => R_CALCERT,
    'ESTADO_NO_CONFORMIDAD'     => R_CALCERT,
    'AGREGAR_NO_CONFORMIDAD'    => R_CAL,
    'EDITAR_NO_CONFORMIDAD'     => R_CAL,
    'ELIMINAR_NO_CONFORMIDAD'   => R_CAL,
    'ELIMINAR_FOTO_NO_CONFORMIDAD' => R_CAL,
    'EMITIR_DICTAMEN_NC'        => R_CAL,
    'SUSTITUIR_DICTAMEN_NC'     => R_CAL,
    'QUITAR_SUSTITUTO_NC'       => R_CAL,
    'PUBLICAR_DICTAMEN_NC'      => R_CAL,
    'EDITAR_RECOMENDACION'      => R_CALCERT,
    'APROBAR_RECOMENDACION'     => R_CALCERT,
    'DESCARTAR_RECOMENDACION'   => R_CALCERT,
    'CERRAR_RECOMENDACION'      => R_CALCERT,
    'REABRIR_RECOMENDACION'     => R_CALCERT,
    'HISTORIAL_RECOMENDACION'   => R_CALCERT,
    'SOLCERT_BANDEJA'           => R_CALCERT,
    'SOLCERT_DOCS'              => R_CALCERT,
    'SOLCERT_ACTUALIZAR'        => R_CAL,
    'EXAMEN_RESULTADOS'         => R_CALCERT,
    'EXAMEN_DETALLE'            => R_CALCERT,
    'BUSCAR_CORREOS'            => R_CALCERT,
    'LISTAR_ENVIOS'             => R_CALCERT,
    'ENVIOS_DE_REGISTRO'        => R_CALCERT,
    'REENVIAR_CORREO'           => R_CALCERT,
    'USUARIOS_ENVIOS'           => R_CALCERT,
    'ESTADO_DOCUMENTOS'         => R_CALCERT,
    'ALERTAS_DOCUMENTOS'        => R_CALCERT,
    // Catálogos y plantillas
    'LISTAR_TIPOS_EQUIPO'       => R_CAL,
    'CREAR_TIPO_EQUIPO'         => R_CAL,
    'EDITAR_TIPO_EQUIPO'        => R_CAL,
    'ELIMINAR_TIPO_EQUIPO'      => R_CAL,
    'AGREGAR_SECCION'           => R_CAL,
    'EDITAR_SECCION'            => R_CAL,
    'ELIMINAR_SECCION'          => R_CAL,
    'GUARDAR_ITEM_CHECKLIST'    => R_CAL,
    'ELIMINAR_ITEM_CHECKLIST'   => R_CAL,
    'LISTAR_CATALOGO_NORMAS'    => R_CAL,
    'AGREGAR_NORMA_CATALOGO'    => R_CAL,
    'ELIMINAR_NORMA_CATALOGO'   => R_CAL,
    'REGENERAR_REPORTE'         => R_CAL,
    'SUBIR_PLANTILLA'           => R_CAL,
    'SUBIR_PLANTILLA_PDF'       => R_CAL,
    'GUARDAR_CAMPOS_PDF'        => R_CAL,
    'OBTENER_CAMPOS_PDF'        => R_CAL,
    'SET_PLANTILLA_DICT_HTML'   => R_CAL,
    'PREVISUALIZAR_PDF'         => R_CAL,
    'LISTAR_PLANTILLAS_PERSONAL' => R_CAL,
    'OBTENER_CAMPOS_PDF_PERSONAL' => R_CAL,
    'SUBIR_PLANTILLA_PDF_PERSONAL' => R_CAL,
    'GUARDAR_CAMPOS_PDF_PERSONAL' => R_CAL,
    'PREVISUALIZAR_PDF_PERSONAL' => R_CAL,
    'LISTAR_TIPOS_ACCESORIO_ADMIN' => R_CAL,
    'CREAR_TIPO_ACCESORIO'      => R_CAL,
    'EDITAR_TIPO_ACCESORIO'     => R_CAL,
    'ELIMINAR_TIPO_ACCESORIO'   => R_CAL,
    'OBTENER_PLANTILLA_ACC'     => R_CAL,
    'OBTENER_CAMPOS_PDF_ACC'    => R_CAL,
    'SUBIR_PLANTILLA_ACC'       => R_CAL,
    'ELIMINAR_PLANTILLA_ACC'    => R_CAL,
    'GUARDAR_CAMPOS_PDF_ACC'    => R_CAL,
    'GUARDAR_TIPO_ARNES'        => R_CAL,
    'GUARDAR_PUNTO_ARNES'       => R_CAL,
    'ELIMINAR_PUNTO_ARNES'      => R_CAL,

    // ── Certificaciones ───────────────────────────────────
    'getDataCertificaciones'    => R_CALCERT,
    'GET_DATA_CERTIFICACIONES'  => R_CALCERT,
    'IMPRIMIR_PDF_CERT'         => R_CALCERT,
    'IMPRIMIR_PDF_DICT'         => R_CALCERT,
    'IMPRIMIR_CERT_SIN_SELLOS'  => R_CALCERT,
    'IMPRIMIR_DICT_SIN_SELLOS'  => R_CALCERT,
    'DESCARGAR_DOCX_CERT'       => R_CALCERT,
    'DESCARGAR_DOCX_DICT'       => R_CALCERT,
    'GENERAR_PDF_WORD_CERT'     => R_CALCERT,
    'GENERAR_PDF_WORD_DICT'     => R_CALCERT,
    'GENERAR_CERT_ENVIAR'       => R_CERT,
    'GENERAR_DICT_ENVIAR'       => R_CERT,
    'GENERAR_TODO_ENVIAR'       => R_CERT,
    'RECHAZAR_CERTIFICACION'    => R_CERT,
    'GUARDAR_ENVIO_CERT'        => R_CERT,
    'GUARDAR_ENVIO'             => R_CERT,
    'PUBLICAR_PORTAL_CLIENTE'   => R_CERT,
    'SUBIR_DOC_MANUAL_CERT'     => R_CERT,

    // ── Personal y cursos ─────────────────────────────────
    'LISTAR_PARTICIPANTES'      => R_CALCERT,
    'OBTENER_PARTICIPANTE'      => R_CALCERT,
    'LISTAR_PARTICIPANTES_EMPRESA' => R_INTERNO,  // inspector.html agrega a la sesión a los ya registrados; al inspector, sin datos personales (ver el caso)
    'LISTAR_OCUPACIONES_ADMIN'  => R_CAL,
    'LISTAR_EMPRESAS_DC3'       => R_CAL,
    'LISTAR_USUARIOS_INSTRUCTOR' => R_CAL,
    'ELIMINAR_PARTICIPANTE'     => R_CAL,
    'APROBAR_PARTICIPANTE'      => R_CAL,
    'APROBAR_SELECCIONADOS_PERSONAL' => R_CAL,
    'DEVOLVER_PARTICIPANTE'     => R_CALCERT,
    'ACTUALIZAR_EMPRESA_PERSONAL' => R_CAL,
    'ACTUALIZAR_DATOS_OCR'      => R_CAL,
    'ACTUALIZAR_INFO_PARTICIPANTE' => R_CAL,
    'GUARDAR_CURSO'             => R_CAL,
    'ELIMINAR_CURSO'            => R_CAL,
    'GUARDAR_OCUPACION'         => R_CAL,
    'ELIMINAR_OCUPACION'        => R_CAL,
    'CAMBIAR_INSTRUCTOR_SESION' => R_CAL,
    'CAMBIAR_CURSO_SESION'      => R_CAL,
    'GUARDAR_EMPRESA_DC3'       => R_CAL,
    'ELIMINAR_EMPRESA_DC3'      => R_CAL,
    'RENOMBRAR_EMPRESA'         => R_CAL,
    'GENERAR_DOC_PERSONAL'      => R_CALCERT,
    'GENERAR_DOC_PERSONAL_SIN_SELLOS' => R_CALCERT,
    'VERIFICAR_IDENTIDAD_IA'    => R_CALCERT,
    'SUBIR_DOC_MANUAL_PERSONAL' => R_CALCERT,
    'ENVIAR_SESION_PERSONAL'    => R_CERT,
    'EMITIR_DOC_PERSONAL'       => R_CERT,
    'ENVIAR_DOC_PERSONAL'       => R_CERT,
    'ENVIAR_TODOS_DOCS_PERSONAL' => R_CERT,
    'PUBLICAR_PORTAL_PERSONAL'  => R_CERT,
    'PUBLICAR_DOC_PERSONAL'     => R_CERT,
    'LISTA_ASISTENCIA_PERSONAL' => R_CERT,
    'GENERAR_CREDENCIALES_LOTE' => ['CERTIFICACIONES'],
    'GENERAR_CREDENCIAL'        => ['CERTIFICACIONES'],

    // ── Accesorios de izaje ───────────────────────────────
    'LISTAR_SESIONES_ACCESORIOS' => R_CALCERT,
    'DETALLE_SESION_ACCESORIOS' => R_INTERNO,     // el inspector, sólo sus sesiones (ver el caso)
    'GENERAR_INFORME_ACCESORIOS' => R_INTERNO,    // el inspector, sólo sus sesiones (ver el caso)
    'BUSCAR_ACCESORIOS'         => ['CLIENTE', 'ADMIN', 'CALIDAD', 'CERTIFICACIONES'],  // al cliente, lo suyo
    'EDITAR_ACCESORIO'          => R_CAL,
    'ELIMINAR_ACCESORIO'        => R_CAL,
    'ASIGNAR_QR_ACCESORIO'      => R_CAL,         // ninguna pantalla la usa; cambia la placa que valida en público
    'FUSIONAR_SESIONES_ACC'     => R_CAL,
    'ELIMINAR_SESION_ACC'       => R_CAL,
    'GUARDAR_DATOS_SESION_ACC'  => R_CALCERT,     // Certificaciones sólo el correo de envío (ver el caso)
    'APROBAR_SESION_ACC'        => R_CAL,
    'DEVOLVER_SESION_ACC'       => R_CAL,         // al inspector; Certificaciones la retorna a Calidad
    'RETORNAR_SESION_ACC'       => R_CERT,
    'VISTA_PREVIA_ACC'          => R_CALCERT,
    'SUBIR_DOC_MANUAL_ACC'      => R_CALCERT,
    'PREVISUALIZAR_CERT_ACC'    => R_CALCERT,
    'GENERAR_CERT_ACC'          => R_CALCERT,
    'PREVISUALIZAR_INFORME_ACC' => R_CALCERT,
    'GENERAR_INFORME_CUMPLE'    => R_CALCERT,
    'EMITIR_INFORME_ACC'        => R_CERT,
    'EMITIR_CERT_ACC'           => R_CERT,
    'PUBLICAR_PORTAL_ACC'       => R_CERT,
    'VISIBILIDAD_DOC_ACC'       => R_CERT,
    'GENERAR_CERT_ACCESORIO'    => R_CERT,
    'GENERAR_CERTS_ACCESORIOS'  => R_CERT,
    'ENVIAR_CERT_ACC'           => R_CERT,
    'ENVIAR_INFORME_ACC'        => R_CERT,
    'ENVIAR_INFORME_CUMPLE'     => R_CERT,
    'ENVIAR_TODO_ACC'           => R_CERT,

    // ── Arneses y líneas de vida ──────────────────────────
    'LISTAR_SESIONES_ARNESES'   => R_CALCERT,
    'DETALLE_SESION_ARNESES'    => R_CALCERT,
    'DUPLICAR_ITEM_ARNES'       => R_CAL,
    'ELIMINAR_ITEM_ARNES'       => R_CAL,
    'EDITAR_ITEM_ARNES'         => R_CAL,
    'APROBAR_SESION_ARNES'      => R_CAL,
    'DEVOLVER_SESION_ARNES'     => R_CAL,
    'FUSIONAR_SESIONES_ARNES'   => R_CAL,
    'ELIMINAR_SESION_ARNES'     => R_CAL,
    'GUARDAR_DATOS_SESION_ARNES' => R_CALCERT,    // Certificaciones sólo el correo de envío (ver el caso)
    'VISTA_PREVIA_ARNES'        => R_CALCERT,
    'GENERAR_DICTAMEN_ARNES'    => R_CALCERT,
    'GENERAR_CERT_ARNES'        => R_CALCERT,
    'RETORNAR_SESION_ARNES'     => R_CERT,
    'SUBIR_DOC_MANUAL_ARNES'    => R_CERT,
    'EMITIR_SESION_ARNES'       => R_CERT,

    // ── Portal del cliente (CLIENTE, sus sub-usuarios y la vista; ADMIN) ──
    'OBTENER_DATOS_CLIENTE'     => R_PORTAL,
    'GET_MIS_EMPRESAS'          => R_PORTAL,
    'HOJA_RECOMENDACIONES'      => ['ADMIN', 'CALIDAD', 'CERTIFICACIONES', 'CLIENTE'],
    'GET_MIS_EQUIPOS'           => R_PORTAL,
    'GET_DASHBOARD_EQUIPOS'     => R_PORTAL,
    'GET_DETALLE_EQUIPO'        => R_PORTAL,
    'GUARDAR_EQUIPO_CLI'        => R_PORTAL,
    'VINCULAR_EQUIPO_AVBA'      => R_PORTAL,
    'ELIMINAR_EQUIPO_CLI'       => R_PORTAL,
    'SUBIR_DOC_EQUIPO'          => R_PORTAL,
    'ELIMINAR_DOC_EQUIPO'       => R_PORTAL,
    'REGISTRAR_HOROMETRO'       => R_PORTAL,
    'ELIMINAR_HOROMETRO'        => R_PORTAL,
    'SET_DOS_MOTORES'           => R_PORTAL,
    'GUARDAR_PLAN_MANT'         => R_PORTAL,
    'MARCAR_SERVICIO_MANT'      => R_PORTAL,
    'ELIMINAR_PLAN_MANT'        => R_PORTAL,
    'GUARDAR_CERT_EQUIPO'       => R_PORTAL,
    'ELIMINAR_CERT_EQUIPO'      => R_PORTAL,
    'GET_MI_PERSONAL'           => R_PORTAL,
    'GET_DASHBOARD_PERSONAL'    => R_PORTAL,
    'GET_DETALLE_PERSONAL'      => R_PORTAL,
    'GUARDAR_PERSONAL_CLI'      => R_PORTAL,
    'ELIMINAR_PERSONAL_CLI'     => R_PORTAL,
    'SUBIR_DOC_PERSONAL'        => R_PORTAL,
    'ELIMINAR_DOC_PERSONAL'     => R_PORTAL,
    'EDITAR_DOC_PERSONAL'       => R_PORTAL,
    'GUARDAR_CERT_PERSONAL'     => R_PORTAL,
    'ELIMINAR_CERT_PERSONAL'    => R_PORTAL,
    'GET_ALERTAS_VENCIMIENTO'   => R_PORTAL,
    'GET_PREFS_NOTIF'           => R_PORTAL,
    'GUARDAR_PREFS_NOTIF'       => R_PORTAL,
    'LISTAR_DOCS_IMPRIMIBLES'   => R_PORTAL,
    'IMPRIMIR_EXPEDIENTE'       => R_PORTAL,
    'ENVIAR_DOCS_CLIENTE'       => R_PORTAL,
    'RH_POLITICAS'              => R_PORTAL,
    'RH_SALUD'                  => R_PORTAL,
    'RH_INCIDENCIAS'            => R_PORTAL,
    'RH_GUARDAR_POLITICAS'      => R_PORTAL,
    'RH_GUARDAR_INCIDENCIA'     => R_PORTAL,
    'RH_ELIMINAR_INCIDENCIA'    => R_PORTAL,
    'LISTAR_PROVEEDORES'        => R_PORTAL,
    'GUARDAR_PROVEEDOR'         => R_PORTAL,
    'ELIMINAR_PROVEEDOR'        => R_PORTAL,
    'LISTAR_MATERIALES'         => R_PORTAL,
    'GUARDAR_MATERIAL'          => R_PORTAL,
    'ELIMINAR_MATERIAL'         => R_PORTAL,
    'LISTAR_SOLICITUDES'        => R_PORTAL,
    'DETALLE_SOLICITUD'         => R_PORTAL,
    'CREAR_SOLICITUD'           => R_PORTAL,
    'LISTAR_MANTENIMIENTOS'     => R_PORTAL,
    'DETALLE_MANTENIMIENTO'     => R_PORTAL,
    'CREAR_MANTENIMIENTO'       => R_PORTAL,
    // Sólo la cuenta principal del cliente (cada caso lo comprueba).
    'ASIGNAR_PROVEEDORES_SOL'   => R_CLIENTE,
    'GENERAR_ENVIOS_SOL'        => R_CLIENTE,
    'ELIMINAR_SOLICITUD'        => R_CLIENTE,
    'ELIMINAR_MANTENIMIENTO'    => R_CLIENTE,
    'GET_CONFIG_CLIENTE'        => R_CLIENTE,
    'GUARDAR_CONFIG_CLIENTE'    => R_CLIENTE,
    'ELIMINAR_LOGO_CLIENTE'     => R_CLIENTE,
    'PROBAR_CORREO_CLIENTE'     => R_CLIENTE,
    'LISTAR_SUBUSUARIOS'        => R_CLIENTE,
    'GET_RECURSOS_ASIGNABLES'   => R_CLIENTE,
    'GET_ACCESOS_SUBUSUARIO'    => R_CLIENTE,
    'CREAR_SUBUSUARIO'          => R_CLIENTE,
    'EDITAR_SUBUSUARIO'         => R_CLIENTE,
    'ELIMINAR_SUBUSUARIO'       => R_CLIENTE,
    'ASIGNAR_RECURSOS_SUBUSUARIO' => R_CLIENTE,
    'RESPONDER_RECOMENDACION'   => R_CLIENTE,
    'SOLCERT_CREAR'             => R_CLIENTE,
    'SOLCERT_MIS'               => R_CLIENTE,
    'SOLCERT_CANCELAR'          => R_CLIENTE,
    'SOLCERT_AGREGAR_OCUPACION' => ['CLIENTE', 'CALIDAD', 'ADMIN'],
];

/** Todos los roles de la cuenta, no sólo el activo (en mayúsculas). */
function rolesCuenta(array $usr): array {
    $roles = (array)($usr['roles'] ?? []);
    $roles[] = $usr['rol'] ?? '';
    return array_values(array_unique(array_filter(array_map(
        fn($r) => strtoupper(trim((string)$r)), $roles))));
}

/**
 * Primera puerta de cada petición: aplica PERMISOS_ACCIONES. Si la acción no
 * procede, responde y termina; si procede, no hace nada.
 */
function autorizarAccion(string $action, ?array $usr): void {
    $regla = PERMISOS_ACCIONES[$action] ?? null;
    if ($regla === null) {
        respuesta(['status' => 'error', 'message' => 'Acción no reconocida.'], 400);
    }
    if ($regla === P_PUBLICO || $regla === P_PARTICIPANTE) return;
    if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
    if ($regla === P_SESION) return;
    $tiene = isset($regla['cuenta'])
        ? rolesCuenta($usr)
        : [strtoupper(trim((string)($usr['rol'] ?? '')))];
    $piden = isset($regla['cuenta']) ? $regla['cuenta'] : $regla;
    if (!array_intersect($tiene, $piden)) {
        respuesta(['status' => 'error', 'message' => 'Tu rol no tiene permiso para esta acción.'], 403);
    }
}

if ($method === 'GET' || $method === 'POST') {
    autorizarAccion(is_string($action) ? $action : '', $sesion['usuario'] ?? null);
}

// Una sola vez por base: lo guardado pasa al texto estándar (mayúsculas, sin
// acentos ni símbolos) y las direcciones a su formato. Ver helpers.php.
repararTextosGuardados($pdo);

// ── Módulos ───────────────────────────────────────────────
$auth     = new Auth($pdo);
$insp     = new Inspecciones($pdo);
$cal      = new Calidad($pdo);
$cert     = new Certificaciones($pdo);
$qr       = new ValidarQR($pdo);
$admin    = new Admin($pdo);
$auditorias = new Auditorias($pdo);
$avbaAdmin  = new AvbaAdmin($pdo);
$personal = new Personal($pdo);
$accesorios     = new Accesorios($pdo);
$recom          = new Recomendaciones($pdo);  // su constructor migra sus tablas
$envios         = new Envios($pdo);          // bitácora de correos enviados
$diag           = new Diagnostico($pdo);     // comprobación de servicios externos
$noConf         = new NoConformidades($pdo); // su constructor migra sus tablas
$pnd            = new Pnd($pdo);
$cliEquipos     = new ClienteEquipos($pdo);
$cliPersonal    = new ClientePersonal($pdo);
$solCert        = new SolicitudesCert($pdo);  // su constructor migra sus tablas
$cliProveedores = new ClienteProveedores($pdo);
$cliMateriales  = new ClienteMateriales($pdo);
$cliConfig      = new ClienteConfig($pdo);
$cliMant        = new ClienteMantenimiento($pdo);
$cliSub         = new ClienteSubusuarios($pdo);  // su constructor migra usuarios.usuario_padre_id
$cliRH          = new ClienteRH($pdo);
$pagosServicios = new PagosServicios($pdo);
$anuncios       = new Anuncios($pdo);
$examenes       = new Examenes($pdo);
$conta       = new Contabilidad($pdo);
$material    = new MaterialControl($pdo);
$presup      = new Presupuestos($pdo);
$verifIA        = new VerificacionIA($pdo);
$arneses        = new Arneses($pdo);
$cliImpresion   = new ClienteImpresion($pdo);
$cliEnvios      = new ClienteEnvios($pdo);


// La validación pública no tiene sesión y debe encontrar el certificado sin
// importar qué división lo emitió: quien escanea una placa no sabe —ni tiene
// por qué saber— cómo está organizada la unidad por dentro.
$qr->conexionesDeDivision($conexiones);

// ══════════════════════════════════════════════════════════
//  Helpers de alcance para sub-usuarios del cliente
// ══════════════════════════════════════════════════════════
/**
 * Calcula el alcance de un usuario validado.
 * Cuenta principal → ids = null (sin restricción).
 * Sub-usuario      → ids = arrays de recursos asignados por tipo.
 */
function alcanceSub(array $usr, ClienteSubusuarios $cliSub): array {
    if (empty($usr['usuario_padre_id'])) {
        return ['es_sub' => false, 'lectura' => false, 'mantenimiento' => true,
                'equipo' => null, 'personal' => null, 'certificacion' => null];
    }
    $acc = $cliSub->accesosDe((int)$usr['id']);
    return [
        'es_sub'        => true,
        'lectura'       => (($usr['permiso_sub'] ?? 'gestion') === 'lectura'),
        'mantenimiento' => (int)($usr['permiso_mantenimiento'] ?? 0) === 1,
        'equipo'        => $acc['equipo'],
        'personal'      => $acc['personal'],
        'certificacion' => $acc['certificacion'],
    ];
}

/** Aborta con 403 si el usuario no tiene permiso de mantenimiento. */
function requiereMantenimiento(array $alc): void {
    if (!$alc['mantenimiento']) {
        respuesta(['status' => 'error',
            'message' => 'No tienes permiso para solicitudes de material ni reportes de mantenimiento.'], 403);
    }
}

/** Aborta con 403 si el usuario es un sub-usuario de solo lectura. */
function bloquearSiLectura(array $alc): void {
    if ($alc['es_sub'] && $alc['lectura']) {
        respuesta(['status' => 'error',
            'message' => 'Tu cuenta es de solo lectura; no puedes modificar la información.'], 403);
    }
}

/**
 * Módulo de RH / Asistencia: la cuenta principal del cliente siempre entra;
 * un sub-usuario solo si se le otorgó el permiso de RH. Se valida en el
 * servidor porque ocultar la pestaña en el portal no impide llamar la API.
 */
function exigirPermisoRH(array $usr): void {
    $esSub = !empty($usr['usuario_padre_id']);
    if ($esSub && empty($usr['permiso_rh'])) {
        respuesta(['status' => 'error',
            'message' => 'No tienes permiso para el módulo de RH / Asistencia.'], 403);
    }
}

/**
 * Sesión de acceso de un participante (curso o examen) a partir del token de
 * la petición, o null si no hay. Sin token no se consulta: validarTokenParticipante
 * pide string y con null lanzaba TypeError, así que entrar a examen.html o a
 * participante.html sin sesión contestaba 500 «Error interno» en vez del 401
 * que las pantallas entienden como «vuelve a entrar».
 */
function sesionParticipante(Auth $auth, ?string $token): ?array {
    if ($token === null || $token === '') return null;
    return $auth->validarTokenParticipante($token);
}

/**
 * Lo que sólo hace la cuenta principal del cliente (pedir servicios,
 * configurar la empresa, administrar sub-usuarios). Sin sesión válida → 401,
 * como siempre. Con sesión pero de un sub-usuario (o de otro rol) → 403 con el
 * mensaje de la acción: con 401 el portal borraba la sesión del sub-usuario y
 * lo mandaba a entrar de nuevo, aunque su sesión siguiera siendo buena.
 */
function exigirCuentaPrincipal(?array $usr, string $mensaje = 'Sólo la cuenta principal de la empresa puede hacer esto.'): void {
    if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
    if (($usr['rol'] ?? '') !== 'CLIENTE' || !empty($usr['usuario_padre_id'])) {
        respuesta(['status' => 'error', 'message' => $mensaje], 403);
    }
}

/** Aborta con 403 si un sub-usuario intenta escribir sobre un recurso no asignado. */
function autorizarRecurso(array $alc, string $tipo, int $recursoId): void {
    if (!$alc['es_sub']) return;
    if ($recursoId === 0) return; // creación de un recurso nuevo se valida aparte
    $ids = $alc[$tipo] ?? [];
    if (!in_array($recursoId, array_map('intval', (array)$ids), true)) {
        respuesta(['status' => 'error', 'message' => 'No autorizado para este recurso.'], 403);
    }
}

/** Sub-usuarios no pueden crear ni eliminar equipos/empleados de nivel superior. */
function soloPrincipalPuedeCrearBorrar(array $alc): void {
    if ($alc['es_sub']) {
        respuesta(['status' => 'error',
            'message' => 'Solo la cuenta principal puede crear o eliminar equipos y empleados.'], 403);
    }
}

/** Resuelve el id del equipo/empleado padre de un sub-recurso (doc/cert/horómetro). */
function parentDeRecurso(PDO $pdo, string $tabla, string $col, int $id): int {
    $s = $pdo->prepare("SELECT $col FROM $tabla WHERE id = ?");
    $s->execute([$id]);
    return (int)($s->fetchColumn() ?: 0);
}

/**
 * Resuelve el id_cliente activo para un usuario.
 * Si el campo contiene múltiples IDs separados por coma, usa el que el cliente
 * envió como 'id_cliente_sel' (validado contra la lista permitida).
 * Protege contra selección de un ID no autorizado.
 */
function resolveIdc(array $usr): string {
    $raw = trim($usr['id_cliente'] ?? '');
    if (strpos($raw, ',') === false) return $raw; // un solo cliente — ruta rápida
    $ids = array_values(array_filter(array_map('trim', explode(',', $raw))));
    if (!$ids) return '';
    // El portal manda la empresa elegida en la raíz del cuerpo, junto a
    // 'action' y 'token'. Aquí sólo se miraba dentro de 'payload', así que al
    // guardar o borrar desde la segunda empresa todo caía en la primera.
    global $payload, $body;
    $sel = trim((string)(
        $_GET['id_cliente_sel'] ??
        $_POST['id_cliente_sel'] ??
        (is_array($payload ?? null) && isset($payload['id_cliente_sel']) ? $payload['id_cliente_sel']
            : (is_array($body ?? null) ? ($body['id_cliente_sel'] ?? '') : ''))
    ));
    if ($sel && in_array($sel, $ids, true)) return $sel;
    return $ids[0]; // por defecto el primero
}

/**
 * Captura en campo (accesorios y arneses): el inspector sólo toca sus propias
 * sesiones, las que él abrió o las que Calidad le preparó (en ambas la
 * columna `usuario` es la suya). Los roles de $libres, cualquiera. Antes
 * cualquier sesión metía piezas o leía la sesión de otro inspector con sólo
 * cambiar el número. Una sesión que no existe sigue de largo: el módulo
 * responde su propio mensaje.
 */
function exigirSesionPropia(PDO $pdo, array $usr, string $tabla, int $sesionId,
                            array $libres = ['ADMIN', 'CALIDAD']): void {
    if ($sesionId <= 0 || in_array($usr['rol'] ?? '', $libres, true)) return;
    if (!in_array($tabla, ['accesorios_sesiones', 'arneses_sesiones'], true)) {
        throw new InvalidArgumentException('Tabla de sesiones no válida: ' . $tabla);
    }
    $st = $pdo->prepare("SELECT usuario FROM `$tabla` WHERE id = ?");
    $st->execute([$sesionId]);
    $dueno = $st->fetchColumn();
    if ($dueno === false) return;
    if (strcasecmp(trim((string)$dueno), trim((string)($usr['usuario'] ?? ''))) !== 0) {
        respuesta(['status' => 'error',
            'message' => 'Esta sesión es de otro inspector: sólo él, Calidad o administración la modifican.'], 403);
    }
}

/**
 * La CURP como la muestra el validador público (ValidarQR::curpPublica, que
 * es privada): las 4 primeras letras y los 2 últimos caracteres, lo de en
 * medio con asteriscos; de 6 caracteres o menos, toda con asteriscos. Basta
 * para distinguir a dos personas con el mismo nombre sin entregar la CURP.
 * Si se cambia una, cambiar la otra: la pantalla debe ver la misma máscara.
 */
function curpEnmascarada($curp): string {
    $c = mb_strtoupper(trim(is_scalar($curp) ? (string)$curp : ''), 'UTF-8');
    $n = mb_strlen($c, 'UTF-8');
    if ($n === 0) return '';
    if ($n <= 6) return str_repeat('*', $n);
    return mb_substr($c, 0, 4, 'UTF-8') . str_repeat('*', $n - 6) . mb_substr($c, -2, null, 'UTF-8');
}

// ══════════════════════════════════════════════════════════
//  RUTAS GET (lectura pública o autenticada)
// ══════════════════════════════════════════════════════════
set_exception_handler(function(Throwable $e) {
    error_log('[AVBA] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
        http_response_code(500);
    }
    echo json_encode(['status' => 'error', 'message' => 'Error interno del servidor.']);
    exit;
});

// ══════════════════════════════════════════════════════════
//  LLAVE DE ENVÍO (bandeja sin señal de la app)
//
//  La app guarda en el teléfono lo que se captura sin señal y lo reenvía
//  después (js/app-shell.js). Si el servidor sí guardó el registro pero la
//  respuesta se perdió en el camino (señal mala), el reenvío lo volvía a
//  crear: piezas, participantes o recomendaciones repetidos. Cada envío de la
//  bandeja trae su llave (campo llave_envio del cuerpo: en JSON fuera de
//  payload, en multipart como un campo más), la misma en el intento directo y
//  en cada reenvío. La primera respuesta correcta se guarda (bandeja_llaves);
//  si la misma llave vuelve con el mismo usuario y la misma acción, se
//  contesta lo guardado con 'duplicado' => true, sin volver a ejecutar nada.
//  Sin llave (el sitio web, versiones anteriores de la app) todo sigue igual.
//  ACCESO_REGISTRAR no la usa: ya reconoce los repetidos por su uid.
// ══════════════════════════════════════════════════════════
const ACCIONES_CON_LLAVE = [
    'CREAR_SESION_ACCESORIOS', 'GUARDAR_ACCESORIO', 'DUPLICAR_ACCESORIO',
    'COMPLETAR_SESION_ACC', 'ENVIAR_SESION_ACC',
    'CREAR_SESION_ARNESES', 'GUARDAR_ITEM_ARNES',
    'GUARDAR_PARTICIPANTE', 'SESION_AGREGAR_EMPRESA', 'CERRAR_SESION_ACCESO',
    'CREAR_RECOMENDACION', 'ELIMINAR_RECOMENDACION',
];

/** La llave de envío del cuerpo, si viene y tiene el formato que genera la app. */
function llaveEnvioDe(array $body): ?string {
    $llave = $body['llave_envio'] ?? null;
    return is_string($llave) && preg_match('/^[A-Za-z0-9-]{16,64}$/', $llave) ? $llave : null;
}

/**
 * Si la llave ya tiene respuesta guardada para ese usuario y esa acción, la
 * contesta y termina. Si no, deja listo que la respuesta de esta petición se
 * guarde al terminar, sólo si fue correcta (HTTP 200 y status success).
 *
 * Dos envíos con la misma llave a la vez (el intento directo todavía en curso
 * y el reenvío de la bandeja) se forman con un candado de la base (GET_LOCK):
 * el segundo espera a que termine el primero y recibe su respuesta. Si la
 * tabla o el candado fallan, la petición sigue como antes: esto sirve para no
 * repetir, nunca para impedir que algo se guarde.
 */
function atenderLlaveEnvio(PDO $pdo, string $llave, string $usuario, string $accion): void {
    $candado = 'avba_llave_' . sha1($llave);   // los nombres de candado admiten 64 caracteres
    $conCandado = false;
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS bandeja_llaves (
            llave     VARCHAR(64) NOT NULL PRIMARY KEY,
            usuario   VARCHAR(50) NOT NULL,
            accion    VARCHAR(60) NOT NULL,
            respuesta MEDIUMTEXT  NOT NULL,
            creado    DATETIME    NOT NULL,
            KEY idx_creado (creado)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $st = $pdo->prepare("SELECT GET_LOCK(?, 25)");
        $st->execute([$candado]);
        $obtenido = $st->fetchColumn();
        // 0: el envío anterior con esta llave sigue trabajando después de 25 s.
        // Ejecutar otra vez lo repetiría: se contesta 409 con 'reintentar' y
        // el siguiente reenvío ya recibe la respuesta guardada. (null es un
        // error del candado: se sigue sin él.)
        if ($obtenido !== null && (int)$obtenido === 0) {
            respuesta(['status' => 'error', 'reintentar' => true,
                'message' => 'Este mismo envío todavía se está guardando. Vuelve a intentarlo en un momento.'], 409);
        }
        $conCandado = (int)$obtenido === 1;
        $st = $pdo->prepare("SELECT respuesta FROM bandeja_llaves WHERE llave = ? AND usuario = ? AND accion = ?");
        $st->execute([$llave, $usuario, $accion]);
        $guardada = $st->fetchColumn();
    } catch (\Throwable $e) {
        error_log('[bandeja_llaves] ' . $e->getMessage());
        if ($conCandado) {
            try { $pdo->prepare("SELECT RELEASE_LOCK(?)")->execute([$candado]); } catch (\Throwable $e2) {}
        }
        return;
    }
    $soltar = static function () use ($pdo, $candado, $conCandado): void {
        if (!$conCandado) return;
        try { $pdo->prepare("SELECT RELEASE_LOCK(?)")->execute([$candado]); } catch (\Throwable $e) {}
    };
    if ($guardada !== false) {
        $previa = json_decode((string)$guardada, true);
        if (is_array($previa)) {
            $soltar();
            $previa['duplicado'] = true;
            respuesta($previa);
        }
    }
    // La respuesta se arma en un búfer y se lee al terminar la petición (las
    // funciones de cierre corren antes de que el búfer salga al teléfono).
    ob_start();
    $nivel = ob_get_level();
    register_shutdown_function(static function () use ($pdo, $llave, $usuario, $accion, $nivel, $soltar): void {
        try {
            // Lo que un módulo haya dejado en un búfer propio pasa al nuestro.
            while (ob_get_level() > $nivel) { if (!@ob_end_flush()) break; }
            $salida = ob_get_level() >= $nivel ? ob_get_contents() : false;
            $d = is_string($salida) ? json_decode($salida, true) : null;
            if (http_response_code() === 200 && is_array($d) && ($d['status'] ?? '') === 'success') {
                $pdo->prepare("INSERT IGNORE INTO bandeja_llaves (llave, usuario, accion, respuesta, creado)
                               VALUES (?, ?, ?, ?, NOW())")->execute([$llave, $usuario, $accion, $salida]);
                // Pasados 30 días ya nadie la va a reenviar.
                $pdo->exec("DELETE FROM bandeja_llaves WHERE creado < NOW() - INTERVAL 30 DAY");
            }
        } catch (\Throwable $e) {
            error_log('[bandeja_llaves] ' . $e->getMessage());
        } finally {
            $soltar();
        }
    });
}

if ($method === 'POST' && is_string($action) && in_array($action, ACCIONES_CON_LLAVE, true) && is_array($body)
    && !empty($sesion['usuario']['usuario']) && ($llaveEnvio = llaveEnvioDe($body)) !== null) {
    atenderLlaveEnvio($pdo, $llaveEnvio, (string)$sesion['usuario']['usuario'], $action);
}
// La llave no es un dato del registro: ningún módulo la recibe.
unset($_POST['llave_envio']);
if (is_array($body)) unset($body['llave_envio']);
if (isset($payload) && is_array($payload)) unset($payload['llave_envio']);

if ($method === 'GET') {

    switch ($action) {

        // Validación pública de QR / Folio
        // Pasado el límite de consultas por conexión (ValidarQR, que ya pone
        // Retry-After) se responde HTTP 429: así lo reconocen los clientes y
        // proxies como "espera", no como un error. validar.html entiende ambas.
        case 'VALIDAR_QR': {
            $r = $qr->validarQR(is_string($_GET['qr'] ?? null) ? $_GET['qr'] : '');
            respuesta($r, !empty($r['limite']) ? 429 : 200);
        }

        // Ticket de descarga: abre descargar.php sin poner el token de sesión
        // en la URL (historial, registros del servidor). Ver helpers.php.
        case 'TICKET_DESCARGA': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success'] + ticketDescargaParaSesion($pdo, $usr, (string)$token));
        }

        // Listar imágenes de carpeta de evidencia
        // Sólo carpetas de evidencia de equipos y PND, y sólo para el personal
        // técnico (mapa de permisos). Antes cualquier sesión listaba cualquier
        // carpeta de uploads: una cuenta de cliente sacaba los nombres de las
        // identificaciones de participantes y de las firmas, y la respuesta
        // traía la ruta del servidor ('_debug'). '_debug' ya sólo dice si la
        // carpeta existe y cuántas imágenes tiene, con la carpeta relativa a
        // uploads/ que mandó la pantalla: inspector.html lo usa para avisar
        // «Carpeta no encontrada» o «Carpeta vacía».
        case 'LISTAR_EVIDENCIAS': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $url = is_string($_GET['url'] ?? null) ? $_GET['url'] : '';
            if (!$url) respuesta(['status' => 'error', 'message' => 'url requerido.']);

            // Estrategia 1: extraer la porción relativa usando el path de UPLOAD_URL
            // (ignora protocolo y host, resuelve diferencias http/https)
            $uploadUrlPath = rtrim(parse_url(UPLOAD_URL, PHP_URL_PATH) ?: '', '/') . '/';
            $urlPath       = rtrim(parse_url($url,       PHP_URL_PATH) ?: $url, '/') . '/';
            $relPath       = '';
            if ($uploadUrlPath !== '/' && strpos($urlPath, $uploadUrlPath) === 0) {
                $relPath = trim(substr($urlPath, strlen($uploadUrlPath)), '/');
            }
            // Estrategia 2 (fallback): lo que sigue a "/uploads/" en la ruta (una
            // URL con otro dominio o protocolo que el de UPLOAD_URL, o con
            // UPLOAD_URL relativa); si la ruta no lo trae, sólo el último
            // segmento. Con sólo el último segmento las carpetas pnd/… y
            // evidencias/… quedaban como "<control>" y salían vacías.
            if (!$relPath) {
                $rutaUrl = '/' . ltrim(parse_url($url, PHP_URL_PATH) ?: $url, '/');
                $posUp   = strpos($rutaUrl, '/uploads/');
                $relPath = $posUp !== false
                    ? trim(substr($rutaUrl, $posUp + strlen('/uploads/')), '/')
                    : basename(rtrim($rutaUrl, '/'));
            }

            // Seguridad: sólo los tres formatos de carpeta de evidencia que se
            // crean (Inspecciones::guardarFotos → <fecha>_<cliente>_<serie>,
            // Calidad::subirEvidencia → evidencias/<control>, Pnd::guardarFotos
            // → pnd/<control>), con los caracteres que esos módulos dejan. Así
            // no hay traversal ni se llega a participantes/, firmas/, personal/…
            if (!preg_match('#^(\d{4}-\d{2}-\d{2}_[A-Za-z0-9_-]+|evidencias/[A-Za-z0-9_-]+|pnd/[A-Za-z0-9_-]+)$#', $relPath)) {
                respuesta(['status' => 'success', 'imagenes' => []]);
            }

            // Usar is_dir() en lugar de realpath() para no fallar con symlinks
            $localPath = rtrim(UPLOAD_DIR, '/') . '/' . $relPath . '/';
            if (!is_dir($localPath)) {
                respuesta(['status' => 'success', 'imagenes' => [],
                           '_debug' => ['dirExists' => false, 'localPath' => 'uploads/' . $relPath . '/']]);
            }

            // Verificación de seguridad (solo falla si realpath devuelve algo fuera de UPLOAD_DIR)
            $realPath = realpath($localPath);
            $realBase = realpath(UPLOAD_DIR);
            if ($realPath && $realBase && strncmp($realPath, $realBase, strlen($realBase)) !== 0) {
                respuesta(['status' => 'success', 'imagenes' => []]);
            }

            $archivos = glob($localPath . '*.{jpg,jpeg,png,JPG,JPEG,PNG,webp,WEBP}', GLOB_BRACE) ?: [];
            sort($archivos, SORT_NATURAL | SORT_FLAG_CASE);   // Evidencia_10 después de la 9
            $imagenes = array_map(fn($f) => str_replace(
                rtrim(UPLOAD_DIR, '/'),
                rtrim(UPLOAD_URL, '/'),
                $f
            ), array_slice($archivos, 0, 30));
            // Con la UPLOAD_URL absoluta de producción (http://…) cada foto salía
            // con http:// y, en la pantalla abierta por https, el navegador la
            // trataba como contenido mixto. respuesta() pasa por
            // normalizarUrlsRespuesta, pero ésa sólo reconoce llaves con nombre
            // de URL (url, *_url…) y aquí son los elementos de una lista (0, 1,
            // 2…). Se les quita el esquema igual que ahí («//host/…» toma el de
            // la página); con UPLOAD_URL relativa (uploads/) no cambian.
            $imagenes = array_map(fn($u) => str_starts_with($u, 'http://') ? '//' . substr($u, 7) : $u, $imagenes);
            // Mejor aún: si UPLOAD_URL es la carpeta uploads/ del mismo sitio
            // (producción: http://<host de SITE_URL>/uploads/), cada foto sale
            // como «uploads/…» relativa. En web las pantallas viven en la raíz y
            // la ruta toma el origen de la página; en la app (iOS usa el origen
            // capacitor://localhost, donde «//host/…» no carga) js/app-shell.js
            // convierte «uploads/…» en https://<servidor>/uploads/…. Si las fotos
            // vivieran en otro host se deja la forma «//host/…» de arriba.
            $baseUp    = parse_url(rtrim(UPLOAD_URL, '/') . '/');
            $hostUp    = strtolower($baseUp['host'] ?? '');
            $hostSitio = defined('SITE_URL') ? strtolower((string)(parse_url(SITE_URL, PHP_URL_HOST) ?? '')) : '';
            $rutaSitio = defined('SITE_URL') ? rtrim((string)(parse_url(SITE_URL, PHP_URL_PATH) ?? ''), '/') : '';
            if ($hostUp !== '' && $hostUp === $hostSitio && ($baseUp['path'] ?? '') === $rutaSitio . '/uploads/') {
                $baseDisco = rtrim(UPLOAD_DIR, '/') . '/';
                $imagenes  = array_map(fn($f) => 'uploads/' . substr($f, strlen($baseDisco)),
                                       array_slice($archivos, 0, 30));
            }
            respuesta(['status' => 'success', 'imagenes' => array_values($imagenes),
                       '_debug' => ['dirExists' => true, 'archivos' => count($archivos)]]);
        }

        // Opciones de maquinaria para el selector
        case 'getMaquinaria':
        case 'GET_MAQUINARIA':
            respuesta($insp->obtenerOpcionesMaquinaria());

        // Checklist por tipo de equipo
        case 'getChecklist':
        case 'GET_CHECKLIST':
            respuesta($insp->obtenerChecklistPorEquipo($_GET['equipo'] ?? ''));

        // Panel de Calidad
        case 'getDataCalidad':
        case 'GET_DATA_CALIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->getDataCalidad());

        // Con búsqueda (q) y páginas (offset): la lista trae los 200 más
        // recientes y sin esto no se llegaba a los códigos anteriores. Un
        // parámetro que no es texto (filtro[]=…) se toma como si no viniera.
        case 'LISTAR_QR_INFO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->listarQrInfo(
                is_string($_GET['filtro'] ?? null) ? $_GET['filtro'] : 'todos',
                is_string($_GET['q'] ?? null) ? $_GET['q'] : '',
                max(0, (int)(is_scalar($_GET['offset'] ?? null) ? $_GET['offset'] : 0))
            ));

        case 'GET_NEXT_QR_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->getSiguienteQrAcc());

        case 'GET_NEXT_QRS_ACC':   // varias placas de golpe, para clonar un lote
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->getSiguientesQrAcc((int)($_GET['n'] ?? 1)));

        // Panel de Certificaciones
        case 'getDataCertificaciones':
        case 'GET_DATA_CERTIFICACIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->obtenerDataCertificaciones());

        // Listado de usuarios (ADMIN)
        case 'LISTAR_USUARIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // firma_imagen es la ruta guardada (uploads/firmas, carpeta cerrada):
            // admin.html muestra firma_url, que ya viene envuelta; la ruta cruda
            // tampoco sale de aquí.
            respuesta(protegerUrlsArchivos($pdo, $auth->listarUsuarios(), ['firma_imagen']));

        case 'LISTAR_CLIENTES_ADMIN': {
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $rows = $pdo->query("SELECT primera_parte, nombre_cliente FROM clientes ORDER BY nombre_cliente")->fetchAll(PDO::FETCH_ASSOC);
            respuesta(['status' => 'success', 'data' => $rows]);
        }

        case 'GET_MIS_EMPRESAS': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $raw = trim($usr['id_cliente'] ?? '');
            if (!$raw) respuesta(['status' => 'success', 'empresas' => []]);
            $ids = array_values(array_filter(array_map('trim', explode(',', $raw))));
            if (!$ids) respuesta(['status' => 'success', 'empresas' => []]);
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $stmt = $pdo->prepare("SELECT primera_parte, nombre_cliente FROM clientes WHERE primera_parte IN ($ph) ORDER BY nombre_cliente");
            $stmt->execute($ids);
            respuesta(['status' => 'success', 'empresas' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
        }

        // Tipos de equipo (ADMIN + CALIDAD)
        case 'LISTAR_TIPOS_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->listarTiposEquipo());

        // ── Control Administrativo AVBA (ADMIN + ADMINISTRATIVO) ──
        case 'LISTAR_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->listarPersonal());

        case 'DETALLE_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Fotos y documentos del expediente (avba/personal, carpeta protegida)
            // con su enlace de descarga.
            respuesta(protegerUrlsArchivos($pdo, $avbaAdmin->detallePersonal((int)($_GET['id'] ?? 0))));

        // Datos de AVBA como patrón: van en la DC-3 de cada empleado.
        case 'CONFIG_AVBA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'config' => $avbaAdmin->config()]);

        // ── Control de material en planta (ADMIN + ADMINISTRATIVO) ──
        case 'LISTAR_MATERIAL_VALES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->listar((string)($_GET['estado'] ?? ''), (string)($_GET['q'] ?? '')));

        case 'DETALLE_MATERIAL_VALE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->detalle((int)($_GET['id'] ?? 0)));

        // ── Presupuestos: catálogo, clientes y ofertas (ADMIN + ADMINISTRATIVO) ──
        case 'PRES_CONFIG':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->config());

        case 'PRES_SERVICIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->servicios(!empty($_GET['activos'])));

        case 'PRES_CLIENTES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->clientes((string)($_GET['q'] ?? '')));

        case 'PRES_LISTAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->listar((string)($_GET['estado'] ?? ''), (string)($_GET['q'] ?? '')));

        case 'PRES_DETALLE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->detalle((int)($_GET['id'] ?? 0)));

        case 'PRES_INSPECCIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->inspeccionesDisponibles(
                (int)($_GET['cliente_pres_id'] ?? 0),
                (int)($_GET['presupuesto_id'] ?? 0)
            ));

        case 'PRES_BUSCAR_SAT':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->buscarCatalogoSat((string)($_GET['tipo'] ?? 'prodserv'), (string)($_GET['q'] ?? '')));

        case 'PRES_FACTURACION_INFO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->facturacionInfo());

        case 'PRES_VER_PROPUESTA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->verPropuesta((int)($_GET['id'] ?? 0)));

        // ── Vencimientos / pagos de servicios (ADMIN + ADMINISTRATIVO) ──
        case 'LISTAR_PAGOS_SERVICIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pagosServicios->listar());

        case 'LISTAR_DOCS_SERVICIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pagosServicios->listarDocs((int)($_GET['servicio_id'] ?? 0)));

        // ── Publicidad en validación ─────────────────────────────
        case 'LISTAR_ANUNCIOS_PUBLICO':   // público, sin token (para validar.html)
            respuesta($anuncios->listarPublico());

        case 'LISTAR_ANUNCIOS':           // admin
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($anuncios->listarAdmin());

        // ── Directorio de correos (autocompletado) ───────────────
        case 'BUSCAR_CORREOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta([
                'status'  => 'success',
                'correos' => directorioCorreosBuscar($pdo, (string)($_GET['q'] ?? ''), (int)($_GET['limit'] ?? 10)),
            ]);

        // ── Auditorías de Calidad (ADMIN + CALIDAD) ──────────────
        case 'LISTAR_AUDITORIAS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->listar());

        case 'PREVIEW_AUDITORIA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->preview((int)($_GET['anio'] ?? date('Y')), (int)($_GET['trimestre'] ?? ceil((int)date('n')/3))));

        case 'DETALLE_AUDITORIA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->detalle((int)($_GET['id'] ?? 0)));

        case 'LISTAR_INFORMES_INSPECCIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->listarInformes());

        // Las grúas del alcance acreditado que caen en un periodo, para elegir
        // cuáles entran al informe antes de generarlo.
        case 'EQUIPOS_ALCANCE_EMA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->equiposAlcance((string)($_GET['desde'] ?? ''), (string)($_GET['hasta'] ?? '')));

        // Expediente de una grúa: lo que se le entregó al cliente.
        case 'EXPEDIENTE_GRUA_AUD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->expedienteGrua((int)($_GET['id'] ?? 0)));

        // Qué equipos llevó un informe ya entregado.
        case 'DETALLE_INFORME_INSPECCIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->detalleInforme((int)($_GET['id'] ?? 0)));

        // Inspector: historial propio
        case 'GET_MIS_INSPECCIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($insp->getMisInspecciones($usr['usuario']));

        case 'GET_TODAS_INSPECCIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($insp->getTodasInspecciones());

        // Inspección preparada de antemano, a la espera de su inspector.
        case 'MI_INSPECCION_PREPARADA':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($insp->inspeccionPreparada($usr['usuario'], (int)($_GET['id'] ?? 0)));

        case 'GET_MIS_ACCESORIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->getMisSesiones($usr['usuario']));

        case 'GET_MIS_CURSOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(protegerUrlsArchivos($pdo, $personal->listarParticipantes(['inspector' => $usr['usuario']]),
                                           ['foto_documentacion_url', 'foto_persona_url']));

        // PND: inspector — historial propio
        case 'GET_MIS_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'data' => $pnd->getMisInspecciones($usr['usuario'])]);

        // PND: calidad — todos los registros
        case 'GET_DATA_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'data' => $pnd->getDataCalidad()]);

        // Personal: catálogos públicos (autenticados)
        case 'LISTAR_CURSOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->listarCursos());

        case 'LISTAR_OCUPACIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->listarOcupaciones());

        case 'LISTAR_OCUPACIONES_ADMIN':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->listarOcupacionesAdmin());

        case 'LISTAR_EMPRESAS_DC3':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->listarEmpresas());

        case 'LISTAR_USUARIOS_INSTRUCTOR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // calidad.html sólo pregunta si hay firma (data-firma): basta el
            // enlace envuelto, no la ruta a uploads/firmas.
            respuesta(protegerUrlsArchivos($pdo, $personal->listarUsuariosInstructor(), ['firma_imagen']));

        case 'LISTAR_PARTICIPANTES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Las fotos protegidas, con su enlace de descarga (idempotente: la
            // clase ya lo hace; aquí queda la garantía de la ruta).
            respuesta(protegerUrlsArchivos($pdo, $personal->listarParticipantes([
                'curso_id' => $_GET['curso_id'] ?? '',
                'buscar'   => $_GET['buscar']   ?? '',
                'estatus'  => $_GET['estatus']  ?? '',
            ]), ['foto_documentacion_url', 'foto_persona_url']));

        case 'OBTENER_PARTICIPANTE':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $p = $personal->obtenerParticipante((int)($_GET['id'] ?? 0));
            // Las fotos de carpetas protegidas van con su enlace de descarga. Se
            // envuelve aquí y no en el método: los PDF también lo usan. La firma
            // del instructor (uploads/firmas) igual: ninguna pantalla la pinta.
            respuesta($p ? protegerUrlsArchivos($pdo, $p, ['foto_documentacion_url', 'foto_persona_url', 'instructor_firma_imagen'])
                         : ['status' => 'error', 'message' => 'No encontrado.'], $p ? 200 : 404);

        // El lector de documentos ya no pasa por un OCR externo: lo lee la IA.
        // VERIFICAR_IDENTIDAD_IA compara la identificación con lo capturado y
        // devuelve lo que leyó (nombre_doc, curp_doc), que es lo que este
        // endpoint intentaba sacar con expresiones regulares sobre texto OCR.

        case 'LISTAR_TIPOS_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->listarTipos());

        case 'LISTAR_TIPOS_ACCESORIO_ADMIN':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->listarTiposAdmin());

        case 'OBTENER_CAMPOS_PDF':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->obtenerCamposPdf((int)($_GET['tipo_id'] ?? 0)));

        case 'LISTAR_PLANTILLAS_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->listarPlantillasPersonal());

        case 'OBTENER_CAMPOS_PDF_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->obtenerCamposPdfPersonal($_GET['tipo'] ?? ''));

        case 'BUSCAR_ACCESORIOS': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $idClienteBusq = '';
            if ($usr['rol'] === 'CLIENTE') {
                // Al sub-usuario el portal no le muestra accesorios; y una cuenta
                // de cliente sin empresa no busca "en todas" (sin filtro).
                $idClienteBusq = resolveIdc($usr);
                if ($idClienteBusq === '' || alcanceSub($usr, $cliSub)['es_sub'])
                    respuesta(['status' => 'success', 'data' => []]);
                if (ctype_digit($idClienteBusq))
                    $idClienteBusq = str_pad($idClienteBusq, 5, '0', STR_PAD_LEFT);
            }
            respuesta($accesorios->buscarAccesorios($_GET['q'] ?? '', $_GET['estatus'] ?? '', $idClienteBusq));
        }

        case 'LISTAR_SESIONES_ACCESORIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->listarSesiones($_GET['estatus'] ?? ''));

        // El inspector abre sus propias sesiones (su lista y la preparada);
        // Calidad, Certificaciones y Admin, cualquiera (mapa de permisos).
        case 'DETALLE_SESION_ACCESORIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirSesionPropia($pdo, $usr, 'accesorios_sesiones', (int)($_GET['id'] ?? 0),
                               ['ADMIN', 'CALIDAD', 'CERTIFICACIONES']);
            respuesta($accesorios->detalleSesion((int)($_GET['id'] ?? 0)));

        // ── Contabilidad (sólo ADMIN: son cifras del negocio) ──
        case 'CONTA_PERIODOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->periodos());

        case 'CONTA_CATALOGO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->catalogo(empty($_GET['todos'])));

        case 'CONTA_MOVIMIENTOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->listarMovimientos(
                (string)($_GET['tipo'] ?? ''), (int)($_GET['periodo_id'] ?? 0), (string)($_GET['q'] ?? '')
            ));

        case 'CONTA_REEMBOLSOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->reembolsos((int)($_GET['periodo_id'] ?? 0)));

        case 'CONTA_SALDOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->saldos((int)($_GET['periodo_id'] ?? 0)));

        case 'CONTA_BALANCE':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->balance((int)($_GET['periodo_id'] ?? 0)));

        case 'SUGERENCIAS_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->sugerenciasAcc((int)($_GET['tipo_id'] ?? 0)));

        case 'OBTENER_PLANTILLA_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->obtenerPlantillaAcc());

        case 'OBTENER_CAMPOS_PDF_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->obtenerCamposPdfAcc());

        case 'GET_SMTP_CONFIG':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->getSmtpConfig());

        // Buscar empresa/cliente en la BD (para autocomplete inspector)
        // Lista completa de clientes para que la app los busque sin señal
        // La pide la precarga de la app con el token de la cuenta, sea cual
        // sea el rol activo: basta con que la cuenta tenga un rol técnico.
        case 'CLIENTES_OFFLINE': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !array_intersect(rolesCuenta($usr), ['ADMIN','CALIDAD','CERTIFICACIONES','INSPECTOR'])) {
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            }
            $rows = $pdo->query(
                "SELECT nombre_cliente, primera_parte,
                        COALESCE(rfc,'') AS rfc,
                        COALESCE(representante,'') AS representante,
                        COALESCE(direccion,'') AS direccion,
                        COALESCE(representante_trabajadores,'') AS representante_trabajadores
                 FROM clientes ORDER BY nombre_cliente"
            )->fetchAll(PDO::FETCH_ASSOC);
            respuesta(['status' => 'success', 'clientes' => $rows]);
        }

        // Directorio de empresas (RFC, representante, dirección): sólo para el
        // personal técnico, igual que CLIENTES_OFFLINE (mapa de permisos). Los
        // comodines del LIKE (% y _) se buscan como texto: con "%%" salía el
        // catálogo entero.
        case 'BUSCAR_CLIENTE': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $q = trim($_GET['q'] ?? '');
            if (mb_strlen(str_replace(['%', '_'], '', $q)) < 2) respuesta(['status' => 'success', 'clientes' => []]);
            $stmt = $pdo->prepare(
                "SELECT nombre_cliente, primera_parte,
                        COALESCE(rfc,'') AS rfc,
                        COALESCE(representante,'') AS representante,
                        COALESCE(direccion,'') AS direccion,
                        COALESCE(representante_trabajadores,'') AS representante_trabajadores
                 FROM clientes
                 WHERE nombre_cliente LIKE ? ORDER BY nombre_cliente LIMIT 15"
            );
            $stmt->execute(['%' . addcslashes($q, '%_\\') . '%']);
            respuesta(['status' => 'success', 'clientes' => $stmt->fetchAll()]);
        }

        // Info de sesión para participante (cursos, empresas, fecha)
        case 'SESION_INFO': {
            $sesion = sesionParticipante($auth, $token);
            if (!$sesion) respuesta(['status' => 'error', 'message' => 'Sesión expirada o cerrada.'], 401);
            respuesta($auth->getSesionInfo($sesion['id']));
        }

        // Exámenes que puede presentar quien entró con una sesión de acceso.
        // Una sesión presencial no despliega examen: el grupo está en el aula
        // con su instructor y la evaluación es otra cosa.
        case 'EXAMENES_DISPONIBLES': {
            $sesion = sesionParticipante($auth, $token);
            if (!$sesion) respuesta(['status' => 'error', 'message' => 'Sesión expirada o cerrada.'], 401);
            if (($sesion['modalidad'] ?? 'PRESENCIAL') !== 'EN_LINEA') {
                respuesta(['status' => 'success', 'examenes' => [], 'modalidad' => 'PRESENCIAL']);
            }
            // La sesión ya validada; sin ella Examenes la buscaría otra vez.
            respuesta($examenes->disponibles((int)$sesion['id']));
        }

        // Resultados de exámenes (AVBA)
        case 'EXAMEN_RESULTADOS': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($examenes->resultados($_GET));
        }

        case 'EXAMEN_DETALLE': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($examenes->detalle((int)($_GET['id'] ?? 0)));
        }

        // Datos para portal de participante autenticado (lista de ya-registrados)
        case 'PARTICIPANTE_MIS_DATOS': {
            $sesion = sesionParticipante($auth, $token);
            if (!$sesion) respuesta(['status' => 'error', 'message' => 'Sesión expirada o cerrada.'], 401);
            // Ninguna pantalla la usa. Sólo los nombres del grupo: antes cada
            // asistente veía la CURP y la foto de la identificación de todos.
            $participantes = array_map(fn($p) => ['nombre_completo' => $p['nombre_completo'] ?? ''],
                                       $auth->getParticipantesEnSesion($sesion['id']));
            respuesta(['status' => 'success', 'participantes' => $participantes, 'sesion_nombre' => $sesion['sesion_nombre']]);
        }

        // ── Portal cliente: proveedores ───────────────────
        case 'LISTAR_PROVEEDORES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cliProveedores->listar(resolveIdc($usr)));

        // ── Portal cliente: catálogo de materiales ─────────
        case 'LISTAR_MATERIALES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cliMateriales->listar(resolveIdc($usr)));

        // ── Portal cliente: configuración (logo, correo de envío) ──
        case 'GET_CONFIG_CLIENTE':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliConfig->obtener(resolveIdc($usr)));

        // ── Solicitudes de material ────────────────────────
        case 'LISTAR_SOLICITUDES': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            $mec = $alc['es_sub'] ? (int)$usr['id'] : null;
            respuesta($cliMant->listarSolicitudes(resolveIdc($usr), $mec));
        }
        case 'DETALLE_SOLICITUD': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            $mec = $alc['es_sub'] ? (int)$usr['id'] : null;
            respuesta($cliMant->detalleSolicitud((int)($_GET['id'] ?? 0), resolveIdc($usr), $mec));
        }

        // ── Reportes de mantenimiento ──────────────────────
        case 'LISTAR_MANTENIMIENTOS': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            $mec = $alc['es_sub'] ? (int)$usr['id'] : null;
            respuesta($cliMant->listarMantenimientos(resolveIdc($usr), $mec));
        }
        case 'DETALLE_MANTENIMIENTO': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            $mec = $alc['es_sub'] ? (int)$usr['id'] : null;
            respuesta($cliMant->detalleMantenimiento((int)($_GET['id'] ?? 0), resolveIdc($usr), $mec));
        }

        // Personas ya registradas, para agregarlas a otro curso: inspector.html
        // («Agregar ya registrados» de su sesión) y calidad.html. La búsqueda
        // abarca toda la base. Admin, Calidad y Certificaciones reciben el
        // registro completo: Calidad lo reenvía al dar el alta. Al inspector le
        // basta con elegir a la persona, así que ya no se le mandan CURP,
        // teléfono, correo, fotos ni los datos fiscales de la empresa de nadie:
        // al agregarla, inspector.html manda origen_id y
        // Personal::guardarParticipante copia esos datos de la base.
        // tiene_identificacion y curp_mascara (la CURP como la muestra
        // validar.html) se calculan antes de recortar y van para todos los
        // roles: inspector.html también la abren Admin y Calidad.
        case 'LISTAR_PARTICIPANTES_EMPRESA': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Un parámetro que no es texto (empresa[]=…) se toma como si no viniera.
            $txt = fn(string $k) => is_string($_GET[$k] ?? null) ? trim($_GET[$k]) : '';
            $res = $personal->participantesDeEmpresa($txt('empresa'), (int)$txt('curso_id'), $txt('fecha'), $txt('buscar'));
            if (is_array($res['participantes'] ?? null)) {
                $completo   = in_array($usr['rol'], ['ADMIN', 'CALIDAD', 'CERTIFICACIONES'], true);
                $paraElegir = array_flip(['id', 'nombre_completo', 'puesto', 'empresa_nombre', 'cursos_tomados',
                                          'ultimo_curso', 'tiene_identificacion', 'curp_mascara']);
                $res['participantes'] = array_map(function ($p) use ($completo, $paraElegir) {
                    if (!is_array($p)) return $p;
                    $p['tiene_identificacion'] = trim((string)($p['foto_documentacion_url'] ?? '')) !== '';
                    $p['curp_mascara']         = curpEnmascarada($p['curp'] ?? '');
                    return $completo ? $p : array_intersect_key($p, $paraElegir);
                }, $res['participantes']);
            }
            respuesta(protegerUrlsArchivos($pdo, $res, ['foto_documentacion_url', 'foto_persona_url']));
        }

        // ── Arneses y líneas de vida ──────────────────────
        case 'LISTAR_TIPOS_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->listarTipos(($_GET['todos'] ?? '') !== '1'));

        case 'LISTAR_CHECKLIST_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->listarChecklist((int)($_GET['tipo_id'] ?? 0)));

        case 'GET_MIS_ARNESES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->misSesiones($usr['usuario']));

        case 'LISTAR_SESIONES_ARNESES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->listarSesiones(trim($_GET['estatus'] ?? '')));

        case 'DETALLE_SESION_ARNESES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->detalleSesion((int)($_GET['id'] ?? 0)));

        case 'SUGERENCIAS_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->sugerencias((int)($_GET['tipo_id'] ?? 0)));

        case 'GET_NEXT_QR_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->siguienteQr());

        // ── Portal cliente: equipos ───────────────────────
        case 'GET_MI_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            respuesta($cliPersonal->listar(resolveIdc($usr), $alc['personal']));

        case 'GET_DASHBOARD_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            respuesta($cliPersonal->dashboard(resolveIdc($usr), $alc['personal']));

        case 'GET_DETALLE_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            // Los documentos del empleado (personal_cliente/docs, protegida) van
            // con su enlace de descarga.
            respuesta(protegerUrlsArchivos($pdo,
                $cliPersonal->detalle((int)($_GET['id'] ?? 0), resolveIdc($usr), $alc['personal']),
                ['archivo_url']));

        case 'LISTAR_DOCS_IMPRIMIBLES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            $tipoImp = ($_GET['tipo'] ?? '') === 'personal' ? 'personal' : 'equipo';
            autorizarRecurso($alc, $tipoImp, (int)($_GET['id'] ?? 0));
            respuesta($cliImpresion->listarDocumentos($tipoImp, (int)($_GET['id'] ?? 0), resolveIdc($usr)));

        // ── Portal cliente: RH / Asistencia ───────────────
        case 'RH_POLITICAS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirPermisoRH($usr);
            respuesta($cliRH->obtenerPoliticas(resolveIdc($usr)));

        case 'RH_SALUD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirPermisoRH($usr);
            $alc = alcanceSub($usr, $cliSub);
            respuesta($cliRH->saludLaboral(resolveIdc($usr), $alc['personal']));

        case 'RH_INCIDENCIAS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirPermisoRH($usr);
            $alc = alcanceSub($usr, $cliSub);
            // archivo_url sale con el dominio delante; si apunta a
            // personal_cliente/docs (carpeta cerrada) va con su enlace de descarga.
            respuesta(protegerUrlsArchivos($pdo, $cliRH->listarIncidencias(resolveIdc($usr),
                ['empleado_id' => (int)($_GET['empleado_id'] ?? 0), 'tipo' => $_GET['tipo'] ?? ''], $alc['personal']),
                ['archivo_url']));

        case 'GET_PREFS_NOTIF':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status'=>'error','message'=>'No autorizado.'],401);
            $idc = resolveIdc($usr);
            respuesta($cliPersonal->getPrefsNotif($idc));

        // Un sub-usuario sólo ve los vencimientos del personal que tiene
        // asignado: antes le salían los documentos de toda la empresa (nombre,
        // documento y fecha), también en las notificaciones del teléfono.
        case 'GET_ALERTAS_VENCIMIENTO':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status'=>'error','message'=>'No autorizado.'],401);
            $idc = resolveIdc($usr);
            $r   = $cliPersonal->getAlertasVencimiento($idc);
            $alc = alcanceSub($usr, $cliSub);
            if ($alc['es_sub'] && isset($r['data']) && is_array($r['data'])) {
                $mios = array_map('intval', (array)$alc['personal']);
                $r['data'] = array_values(array_filter($r['data'],
                    fn($a) => in_array((int)($a['personal_id'] ?? 0), $mios, true)));
            }
            respuesta($r);

        case 'GET_MIS_EQUIPOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            respuesta($cliEquipos->listar(resolveIdc($usr), $alc['equipo']));

        case 'GET_DASHBOARD_EQUIPOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            respuesta($cliEquipos->dashboard(resolveIdc($usr), $alc['equipo']));

        case 'GET_DETALLE_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            respuesta($cliEquipos->detalle((int)($_GET['id'] ?? 0), resolveIdc($usr), $alc['equipo']));

        // ── Sub-usuarios del cliente (solo cuenta principal) ──
        case 'LISTAR_SUBUSUARIOS':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliSub->listar((int)$usr['id']));

        case 'GET_RECURSOS_ASIGNABLES':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliSub->recursosAsignables(resolveIdc($usr)));

        case 'GET_ACCESOS_SUBUSUARIO':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliSub->obtenerAccesos((int)($_GET['id'] ?? 0), $usr));

        // ── Control de accesos: consultas (la pantalla las pide por GET) ──
        case 'LISTAR_ACCESOS':
        case 'LISTAR_ACCESOS_LUGARES':
        case 'ACCESOS_MI_PUNTO':
        case 'ACCESOS_EN_PLANTA':
        case 'ACCESOS_PERSONA':
        case 'ACCESOS_TARJETA_REGLAS':
        case 'ACCESOS_PUNTOS': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            if (!ControlAccesos::permitido($usr)) respuesta(['status' => 'error', 'message' => 'Tu cuenta no tiene acceso al control de accesos.'], 403);
            $ca = new ControlAccesos($pdo);
            switch ($action) {
                case 'LISTAR_ACCESOS':         respuesta($ca->listar($_GET, $usr));
                case 'LISTAR_ACCESOS_LUGARES': respuesta($ca->lugares());
                case 'ACCESOS_MI_PUNTO':       respuesta($ca->miPunto($_GET, $usr));
                case 'ACCESOS_EN_PLANTA':      respuesta($ca->enPlanta($_GET, $usr));
                case 'ACCESOS_PERSONA':        respuesta($ca->persona($_GET, $usr));
                case 'ACCESOS_TARJETA_REGLAS': respuesta(ControlAccesos::reglasTarjeta());
                default:                       respuesta($ca->puntos($usr));
            }
        }

        default:
            respuesta(['status' => 'error', 'message' => 'Acción no reconocida.'], 400);
    }
}

// ══════════════════════════════════════════════════════════
//  RUTAS POST (escritura)
// ══════════════════════════════════════════════════════════
if ($method === 'POST') {

    switch ($action) {

        // ── Auditorías de Calidad (ADMIN + CALIDAD) ──────────────
        case 'CREAR_AUDITORIA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->crear($payload, $usr));

        case 'ELIMINAR_AUDITORIA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->eliminar((int)($payload['id'] ?? 0)));

        case 'GENERAR_INFORME_INSPECCIONES': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $resp = trim($payload['responsable'] ?? ($usr['nombre'] ?? 'Calidad'));
            $elegidos = is_array($payload['equipos'] ?? null) ? $payload['equipos'] : [];
            respuesta($auditorias->generarInforme(trim($payload['desde'] ?? ''), trim($payload['hasta'] ?? ''),
                                                  $resp, $elegidos));
        }

        case 'DESCARGAR_INFORME_INSPECCIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auditorias->descargarInforme((int)($payload['id'] ?? 0)));

        // ── Vencimientos / pagos de servicios (ADMIN + ADMINISTRATIVO) ──
        case 'GUARDAR_PAGO_SERVICIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pagosServicios->guardar($payload));

        case 'MARCAR_PAGADO_SERVICIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pagosServicios->marcarPagado((int)($payload['id'] ?? 0)));

        case 'ELIMINAR_PAGO_SERVICIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pagosServicios->eliminar((int)($payload['id'] ?? 0)));

        case 'SUBIR_DOC_SERVICIO':   // multipart
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pagosServicios->subirDoc((int)($_POST['servicio_id'] ?? 0), $_FILES['archivo'] ?? [], (string)($_POST['nombre'] ?? '')));

        case 'ELIMINAR_DOC_SERVICIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pagosServicios->eliminarDoc((int)($payload['id'] ?? 0)));

        // ── Auth ─────────────────────────────────────────
        case 'LOGIN': {
            // Todavía no hay token, así que no se sabe de qué división es la
            // cuenta: se prueba en cada base hasta encontrarla. Se responde el
            // primer acierto, y si en ninguna, el error de la principal para no
            // revelar cuántas divisiones hay.
            $fallo = null;
            foreach ($conexiones as $div => $c) {
                $r = (new Auth($c))->login($payload);
                if (($r['status'] ?? '') === 'success') {
                    $r['division'] = $div;
                    respuesta($r);
                }
                if ($fallo === null) $fallo = $r;
            }
            respuesta($fallo ?? ['status' => 'error', 'message' => 'Credenciales inválidas.']);
        }

        // Cerrar sesión en el servidor: el token deja de valer aunque alguien
        // lo haya copiado. Siempre responde éxito: cerrar dos veces, o con un
        // token ya vencido, no es un error (helpers.php, cerrarSesionToken).
        // Se cierra en cada base: el token es único y así también caen los que
        // validarToken no resuelve (participantes de un curso en una división).
        case 'LOGOUT':
            foreach ($conexiones as $cx) cerrarSesionToken($cx, is_string($token) ? $token : null);
            respuesta(['status' => 'success', 'message' => 'Sesión cerrada.']);

        // Ticket de descarga (también por GET, arriba). Ver helpers.php.
        case 'TICKET_DESCARGA': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success'] + ticketDescargaParaSesion($pdo, $usr, (string)$token));
        }

        // ── Control de accesos (ControlAccesos.php) ──────────────
        // Personal de AVBA (no clientes). Registrar llega como multipart con la
        // foto, o sólo con el nombre y código de la tarjeta (app AVBA Caseta);
        // en la app puede llegar tarde, desde la bandeja de salida.
        case 'ACCESO_REGISTRAR':
        case 'LISTAR_ACCESOS':
        case 'LISTAR_ACCESOS_LUGARES':
        case 'ACCESO_ELIMINAR':
        case 'ACCESOS_EXISTEN':
        case 'ACCESOS_PDF':
        case 'ACCESOS_PDF_DATOS':
        case 'ACCESOS_MI_PUNTO':
        case 'ACCESOS_PUNTOS':
        case 'ACCESOS_PUNTO_ASIGNAR':
        case 'ACCESOS_EN_PLANTA':
        case 'ACCESOS_PERSONA':
        case 'ACCESOS_DAR_SALIDA':
        case 'ACCESOS_EQUIPO_LIBERAR': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            if (!ControlAccesos::permitido($usr)) respuesta(['status' => 'error', 'message' => 'Tu cuenta no tiene acceso al control de accesos.'], 403);
            $ca = new ControlAccesos($pdo);
            $datos = $method === 'GET' ? $_GET : ($payload ?? []);
            switch ($action) {
                case 'ACCESO_REGISTRAR':       respuesta($ca->registrar($datos, $_FILES['foto'] ?? [], $usr));
                case 'LISTAR_ACCESOS':         respuesta($ca->listar($datos, $usr));
                case 'LISTAR_ACCESOS_LUGARES': respuesta($ca->lugares());
                case 'ACCESO_ELIMINAR':        respuesta($ca->eliminar((int)($datos['id'] ?? 0), $usr));
                case 'ACCESOS_EXISTEN':        respuesta($ca->existen((array)($datos['uids'] ?? [])));
                case 'ACCESOS_PDF_DATOS':      respuesta($ca->generarPdfDatos($datos, $usr));
                case 'ACCESOS_MI_PUNTO':       respuesta($ca->miPunto($datos, $usr));
                case 'ACCESOS_PUNTOS':         respuesta($ca->puntos($usr));
                case 'ACCESOS_PUNTO_ASIGNAR':  respuesta($ca->asignarPunto($datos, $usr));
                case 'ACCESOS_EQUIPO_LIBERAR': respuesta($ca->liberarEquipo($datos, $usr));
                case 'ACCESOS_EN_PLANTA':      respuesta($ca->enPlanta($datos, $usr));
                case 'ACCESOS_PERSONA':        respuesta($ca->persona($datos, $usr));
                case 'ACCESOS_DAR_SALIDA':     respuesta($ca->darSalida($datos, $usr));
                default:                       respuesta($ca->generarPdf($datos, $usr));
            }
        }

        // ── App: qué versión de las pantallas está publicada ──────
        // La arma el despliegue (mobile/scripts/paquete-servidor.mjs) en
        // app-paquete/. La app la consulta para actualizarse sola. Pública:
        // es la misma información que ya sirve el sitio.
        case 'APP_VERSION': {
            $f = dirname(__DIR__) . '/app-paquete/ultima.json';
            $d = is_file($f) ? json_decode((string)file_get_contents($f), true) : null;
            respuesta(is_array($d) && !empty($d['version'])
                ? ['status' => 'success'] + $d
                : ['status' => 'error', 'message' => 'No hay paquete de la app publicado.']);
        }

        // ── Entrar con huella, rostro o Windows Hello (Dispositivos.php) ──
        // Alta en el navegador (computadora, tablet, celular): pide sesión.
        case 'PASSKEY_OPCIONES_REGISTRO':
        case 'PASSKEY_REGISTRAR': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $disp = new Dispositivos($pdo);
            // Las opciones también reciben lo que manda la pantalla: si ya trae
            // la contraseña, se comprueba antes de que el navegador cree la
            // llave (con una clave mala el dispositivo se quedaba con una llave
            // que el servidor nunca dio de alta).
            $p = is_array($payload) ? $payload : [];
            respuesta($action === 'PASSKEY_REGISTRAR' ? $disp->registrar($usr, $p) : $disp->opcionesRegistro($usr, $p));
        }

        // Entrar en el navegador: todavía sin sesión.
        case 'PASSKEY_OPCIONES_ACCESO':
            respuesta((new Dispositivos($pdo))->opcionesAcceso($payload));

        case 'PASSKEY_ACCEDER':
        case 'APP_ACCEDER': {
            $r = $action === 'APP_ACCEDER'
                ? Dispositivos::verificarApp($payload, $conexiones)
                : (new Dispositivos($pdo))->verificarAcceso($payload, $conexiones);
            if (($r['status'] ?? '') !== 'success') respuesta($r);
            $authDiv = new Auth($r['pdo']);
            $fila = $authDiv->filaParaSesion((int)$r['usuario_id']);
            if (!$fila) respuesta(['status' => 'error', 'message' => 'La cuenta no está activa.']);
            $ses = $authDiv->abrirSesion($fila, $action === 'APP_ACCEDER' ? 'app' : 'passkey',
                                         (string)($payload['dispositivo'] ?? $r['dispositivo'] ?? ''));
            $ses['division'] = $r['division'];
            respuesta($ses);
        }

        // Alta en la app: el teléfono recibe su credencial para el llavero.
        case 'APP_REGISTRAR_DISPOSITIVO': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta((new Dispositivos($pdo))->registrarApp($usr, $payload));
        }

        case 'APP_OLVIDAR_DISPOSITIVO':
            respuesta(Dispositivos::olvidarApp($payload, $conexiones));

        // Administración: qué dispositivos entran sin contraseña a una cuenta.
        case 'LISTAR_DISPOSITIVOS_USUARIO':
        case 'QUITAR_DISPOSITIVO': {
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $disp = new Dispositivos($pdo);
            $uid = (int)($payload['usuario_id'] ?? $_GET['usuario_id'] ?? 0);
            if ($uid <= 0) respuesta(['status' => 'error', 'message' => 'Cuenta no indicada.']);
            respuesta($action === 'QUITAR_DISPOSITIVO' ? $disp->quitar($uid, (int)($payload['id'] ?? 0)) : $disp->listar($uid));
        }

        // ── Control de material en planta (ADMIN + ADMINISTRATIVO) ──
        // ── Presupuestos (ADMIN + ADMINISTRATIVO) ────────────────
        case 'PRES_GUARDAR_CONFIG':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->guardarConfig($payload));

        case 'PRES_GUARDAR_SERVICIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->guardarServicio($payload));

        case 'PRES_ELIMINAR_SERVICIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->eliminarServicio((int)($payload['id'] ?? 0)));

        case 'PRES_LEER_CSF':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->leerConstanciaFiscal($_FILES['csf'] ?? []));

        case 'PRES_GUARDAR_CLIENTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->guardarCliente($payload));

        case 'PRES_ELIMINAR_CLIENTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->eliminarCliente((int)($payload['id'] ?? 0)));

        case 'PRES_GUARDAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->guardar($payload, $usr['nombre'] ?? $usr['usuario'] ?? 'Sistema'));

        case 'PRES_ESTADO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->cambiarEstado((int)($payload['id'] ?? 0), (string)($payload['estado'] ?? '')));

        case 'PRES_ELIMINAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->eliminar((int)($payload['id'] ?? 0), $usr['nombre'] ?? $usr['usuario'] ?? 'Sistema'));

        case 'PRES_PDF':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->pdfPresupuesto((int)($payload['id'] ?? 0)));

        case 'PRES_GENERAR_PROPUESTA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->generarPropuesta((int)($payload['id'] ?? 0), $usr['nombre'] ?? $usr['usuario'] ?? 'Sistema'));

        case 'PRES_ELIMINAR_PROPUESTA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->eliminarPropuesta((int)($payload['id'] ?? 0)));

        case 'PRES_FACTURAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // confirmar_no_emitida: la casilla «Ya revisé en Facturama» del modal.
            // Es la salida manual cuando un intento anterior quedó 'por_verificar'
            // y la búsqueda automática no se puede hacer; sin pasarla, la casilla
            // no hacía nada y el presupuesto no se podía volver a timbrar.
            respuesta($presup->facturar(
                (int)($payload['id'] ?? 0),
                ['forma_pago' => (string)($payload['forma_pago'] ?? ''), 'metodo_pago' => (string)($payload['metodo_pago'] ?? ''),
                 'confirmar_no_emitida' => !empty($payload['confirmar_no_emitida'])],
                $usr['nombre'] ?? $usr['usuario'] ?? 'Sistema'
            ));

        case 'PRES_ENVIAR_FACTURA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->enviarFactura((int)($payload['id'] ?? 0), (string)($payload['correo'] ?? '')));

        // Cancelar ante el SAT es irreversible: sólo ADMIN.
        case 'PRES_CANCELAR_FACTURA':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'Solo un administrador puede cancelar una factura.'], 401);
            respuesta($presup->cancelarFactura(
                (int)($payload['id'] ?? 0),
                (string)($payload['motivo'] ?? ''),
                (string)($payload['sustitucion'] ?? ''),
                $usr['nombre'] ?? $usr['usuario'] ?? 'Sistema'
            ));

        case 'PRES_ENVIAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($presup->enviar(
                (int)($payload['id'] ?? 0),
                (string)($payload['correo'] ?? ''),
                $usr['nombre'] ?? $usr['usuario'] ?? 'Sistema',
                !array_key_exists('incluir_propuesta', $payload) || !empty($payload['incluir_propuesta'])
            ));

        case 'GUARDAR_MATERIAL_VALE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->guardar($payload, $usr['usuario']));

        case 'RETIRAR_MATERIAL_VALE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->retirar($payload));

        case 'REABRIR_MATERIAL_VALE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->reabrir((int)($payload['id'] ?? 0)));

        case 'ELIMINAR_MATERIAL_VALE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->eliminar((int)($payload['id'] ?? 0), $usr['usuario'], (string)($payload['motivo'] ?? '')));

        case 'SUBIR_DOC_MATERIAL':   // multipart
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->subirDoc($_POST, $_FILES));

        case 'ELIMINAR_DOC_MATERIAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($material->eliminarDoc((int)($payload['id'] ?? 0)));

        // ── Control Administrativo AVBA (ADMIN + ADMINISTRATIVO) ──
        case 'GUARDAR_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->guardarPersonal($payload));

        case 'ELIMINAR_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->eliminarPersonal((int)($payload['id'] ?? 0)));

        case 'GUARDAR_CONFIG_AVBA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->guardarConfig($payload));

        case 'SUBIR_FOTO_AVBA_PERSONAL':   // multipart
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(protegerUrlsArchivos($pdo, $avbaAdmin->subirFotoPersonal($_POST, $_FILES)));

        // ── Capacitaciones del personal propio ──────────────
        case 'GUARDAR_CAPACITACION_AVBA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->guardarCapacitacion($payload, $usr['usuario']));

        case 'ELIMINAR_CAPACITACION_AVBA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->eliminarCapacitacion(
                (int)($payload['id'] ?? 0), (int)($payload['personal_id'] ?? 0)
            ));

        // Camino 1: emitir aquí mismo.
        case 'EMITIR_DOC_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->emitirDocumento(
                (int)   ($payload['capacitacion_id'] ?? 0),
                (int)   ($payload['personal_id']     ?? 0),
                (string)($payload['tipo']            ?? ''),
                $usr['usuario'],
                $personal
            ));

        // Camino 2: mandarlo a la cola de Calidad.
        case 'ENVIAR_CAPACITACION_CALIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->enviarACalidad(
                (int)($payload['capacitacion_id'] ?? 0), (int)($payload['personal_id'] ?? 0)
            ));

        // ── Certificaciones internas con vigencia ───────────
        case 'GUARDAR_CERT_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->guardarCertificacion($payload));

        case 'ELIMINAR_CERT_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->eliminarCertificacion((int)($payload['id'] ?? 0)));

        case 'SUBIR_DOC_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(protegerUrlsArchivos($pdo, $avbaAdmin->subirDocPersonal($_POST, $_FILES)));

        case 'ELIMINAR_DOC_AVBA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','ADMINISTRATIVO'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($avbaAdmin->eliminarDocPersonal((int)($payload['id'] ?? 0)));

        // ── Sesión de acceso para participantes ──────────
        case 'CREAR_SESION_ACCESO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','INSPECTOR'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->crearSesionAcceso($payload, (int)$usr['id']));

        // Cerrar la sesión y sumarle empresas también los reenvía la bandeja sin
        // señal con el token de la cuenta: basta con que la cuenta tenga el rol.
        // Auth sólo toca las sesiones que abrió ese mismo usuario.
        case 'CERRAR_SESION_ACCESO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !array_intersect(rolesCuenta($usr), ['ADMIN','INSPECTOR'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->cerrarSesionAcceso((int)($payload['sesion_id'] ?? 0), (int)$usr['id']));

        case 'SESION_AGREGAR_EMPRESA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !array_intersect(rolesCuenta($usr), ['ADMIN','INSPECTOR'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->agregarEmpresaSesion($payload, (int)$usr['id']));

        // Quiénes se registraron en una sesión de acceso. El inspector sólo ve
        // las que él abrió; Admin y Calidad, cualquiera. Sólo nombre, curso y
        // empresa, que es lo que usa inspector.html: antes cualquier cuenta,
        // incluso de cliente, leía la CURP y la foto de la identificación de
        // cualquier grupo (los números de sesión son consecutivos).
        case 'OBTENER_PARTICIPANTES_SESION':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $sesionId = (int)($payload['sesion_id'] ?? 0);
            if (!$sesionId) respuesta(['status' => 'error', 'message' => 'sesion_id requerido.']);
            if (!in_array($usr['rol'], ['ADMIN', 'CALIDAD'], true)) {
                $st = $pdo->prepare("SELECT inspector_id FROM curso_sesiones_acceso WHERE id = ?");
                $st->execute([$sesionId]);
                $abrio = $st->fetchColumn();
                if ($abrio !== false && (int)$abrio !== (int)$usr['id']) {
                    respuesta(['status' => 'error', 'message' => 'Esa sesión de acceso la abrió otro inspector.'], 403);
                }
            }
            $lista = array_map(fn($p) => [
                'id'              => $p['id'] ?? null,
                'nombre_completo' => $p['nombre_completo'] ?? '',
                'curso_nombre'    => $p['curso_nombre'] ?? '',
                'empresa_nombre'  => $p['empresa_nombre'] ?? '',
            ], $auth->getParticipantesEnSesion($sesionId));
            respuesta(['status' => 'success', 'participantes' => $lista]);

        case 'PARTICIPANTE_REGISTRAR': {
            $sesion = sesionParticipante($auth, $token);
            if (!$sesion) respuesta(['status' => 'error', 'message' => 'Sesión expirada o cerrada.'], 401);
            respuesta($personal->participanteRegistrar($payload, $_FILES, $sesion['id']));
        }

        case 'PARTICIPANTE_GUARDAR': {
            $sesion = sesionParticipante($auth, $token);
            if (!$sesion) respuesta(['status' => 'error', 'message' => 'Sesión expirada o cerrada.'], 401);
            respuesta($personal->participanteAutoGuardar($payload, $sesion['id']));
        }

        // ── Solicitudes de certificación ──────────────────
        // Las pide la cuenta principal del cliente: un sub-usuario captura y
        // documenta, pero pedir el servicio compromete a la empresa.
        case 'SOLCERT_CREAR':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr, 'Sólo la cuenta principal puede solicitar certificaciones.');
            respuesta($solCert->crear($payload, resolveIdc($usr), $usr['nombre'] ?? $usr['usuario']));

        // El cliente agrega al catálogo lo que no encuentre. Queda para todos;
        // Calidad lo revisa después en Catálogos → Ocupaciones.
        case 'SOLCERT_AGREGAR_OCUPACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','CALIDAD','ADMIN']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($solCert->agregarOcupacion($payload));

        case 'SOLCERT_MIS':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'CLIENTE') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($solCert->misSolicitudes(resolveIdc($usr)));

        case 'SOLCERT_CANCELAR':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr, 'Sólo la cuenta principal puede cancelar.');
            respuesta($solCert->cancelar((int)($payload['id'] ?? 0), resolveIdc($usr)));

        // Las recibe Calidad, que es quien ya revisa documentación y aprueba el
        // dictamen. Certificaciones y Admin las ven para dar seguimiento.
        case 'SOLCERT_BANDEJA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CALIDAD','ADMIN','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($solCert->bandeja($payload));

        case 'SOLCERT_DOCS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CALIDAD','ADMIN','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Los documentos de la solicitud (solicitudes/, protegida) van con su
            // enlace de descarga.
            respuesta(protegerUrlsArchivos($pdo, $solCert->documentos((int)($payload['id'] ?? ($_GET['id'] ?? 0))),
                                           ['archivo_url', 'copia_url']));

        case 'SOLCERT_ACTUALIZAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CALIDAD','ADMIN']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($solCert->actualizar($payload, $usr['usuario']));

        // ── Multi-rol ─────────────────────────────────────
        // Cambiar de módulo no pide rol: cualquier sesión válida puede pedirlo,
        // y Auth rechaza el destino si la cuenta no lo tiene asignado. Quien
        // tiene un solo rol sólo puede "cambiar" al que ya trae.
        case 'CAMBIAR_ROL':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->cambiarRol($usr, (string)($payload['rol'] ?? ''), $token));

        // Qué roles tiene la sesión y con cuál está trabajando.
        case 'MIS_ROLES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta([
                'status'   => 'success',
                'rol'      => $usr['rol'],
                'rol_base' => $usr['rol_base'] ?? $usr['rol'],
                'roles'    => $usr['roles'] ?? [$usr['rol']],
            ]);

        case 'BITACORA_ROLES':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->bitacoraRoles($payload));

        case 'CREAR_USUARIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->crearUsuario($payload));

        case 'EDITAR_USUARIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->editarUsuario($payload, $usr['usuario']));

        case 'DESACTIVAR_USUARIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Quién desactiva, para que nadie se desactive a sí mismo (Auth).
            respuesta($auth->desactivarUsuario($payload, $usr['usuario']));

        case 'ELIMINAR_USUARIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->eliminarUsuario((int)($payload['id'] ?? 0), $usr['usuario']));

        case 'SUBIR_FIRMA':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->subirFirma((int)($_POST['usuario_id'] ?? 0), $_FILES['firma'] ?? []));

        // ── Publicidad en validación (ADMIN) ─────────────────────
        case 'SUBIR_ANUNCIO':   // multipart
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($anuncios->subir($_FILES['imagen'] ?? [], (string)($_POST['titulo'] ?? ''), (string)($_POST['enlace'] ?? '')));

        case 'ACTUALIZAR_ANUNCIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($anuncios->actualizar($payload));

        case 'ELIMINAR_ANUNCIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($anuncios->eliminar((int)($payload['id'] ?? 0)));

        case 'ELIMINAR_FIRMA':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($auth->eliminarFirma((int)($payload['usuario_id'] ?? 0)));

        case 'OBTENER_DATOS_CLIENTE':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            // Sub-usuario: forzar su propio id_cliente y filtrar certificaciones asignadas
            $idCliente = $alc['es_sub']
                ? resolveIdc($usr)
                : ($payload['id_cliente'] ?? resolveIdc($usr));
            /* Una cuenta de cliente pedía cualquier id_cliente y recibía los datos
               de esa empresa. Sólo las suyas; Admin y los internos, cualquiera. */
            if ($usr['rol'] === 'CLIENTE') {
                $propias = array_values(array_filter(array_map('trim', explode(',', (string)($usr['id_cliente'] ?? '')))));
                if (!in_array(trim((string)$idCliente), $propias, true)) $idCliente = resolveIdc($usr);
            }
            respuesta($auth->obtenerDatosCliente($idCliente, $alc['certificacion']));

        // ── Inspector ────────────────────────────────────
        case 'NUEVA_INSPECCION':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($insp->guardarInspeccion($payload, $usr['usuario'], puedeCambiarFechaInspeccion($usr)));

        // ── Calidad ──────────────────────────────────────
        // El candidato abre su examen. Entra con la sesión de acceso pública,
        // igual que un participante de curso de independientes.
        case 'EXAMEN_INICIAR': {
            $sesion = sesionParticipante($auth, $token);
            if (!$sesion) respuesta(['status' => 'error', 'message' => 'Sesión expirada o cerrada.'], 401);
            // La pantalla ya no lo ofrece en una sesión presencial, pero la
            // puerta se cierra aquí: esconder un botón no es una restricción.
            if (($sesion['modalidad'] ?? 'PRESENCIAL') !== 'EN_LINEA') {
                respuesta(['status' => 'error',
                    'message' => 'Esta sesión es presencial y no tiene evaluación en línea.'], 403);
            }
            respuesta($examenes->iniciar($payload, (int)$sesion['id'], $_SERVER['REMOTE_ADDR'] ?? ''));
        }

        // La entrega NO revalida la sesión de acceso: el token del intento es lo
        // que identifica el examen, y un candidato que tardó más de dos horas en
        // contestar no debe perder lo que ya respondió porque expiró su sesión.
        case 'EXAMEN_ENVIAR':
            respuesta($examenes->enviar($payload));

        case 'PUBLICAR_PORTAL_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            @set_time_limit(120);
            respuesta($personal->publicarPortalPersonal((int)($payload['id'] ?? 0), $usr['usuario']));

        case 'PUBLICAR_DOC_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->publicarDocPersonal($payload, $usr['usuario']));

        case 'SUBIR_EVIDENCIA_CALIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->subirEvidencia($_POST, $_FILES, $usr['usuario']));

        case 'VALIDAR_CALIDAD':
        case 'APROBAR_CALIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->aprobarCalidad($payload, $usr['usuario']));

        // Corrección del expediente desde la revisión. Admin y Calidad corrigen
        // todo; Certificaciones sólo la hora de inicio y el correo del cliente,
        // que es lo que manda certificaciones.html. Antes cualquier sesión
        // cambiaba cliente, serie, estado o la placa de cualquier equipo.
        case 'ACTUALIZAR_CALIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Las pantallas siempre mandan un objeto; otra cosa (un texto, un
            // número) terminaba en un error 500 al revisar sus campos.
            if (!is_array($payload)) respuesta(['status' => 'error', 'message' => 'Datos no válidos.'], 400);
            if (!in_array($usr['rol'], ['ADMIN', 'CALIDAD'], true)
                && array_diff(array_keys($payload), ['id', 'fila', 'hora', 'correo', 'action', 'token'])) {
                respuesta(['status' => 'error',
                    'message' => 'Desde Certificaciones sólo se corrigen la hora y el correo. Lo demás lo corrige Calidad.'], 403);
            }
            // El estado sólo pasa aquí a NO CONFORME (lo único que manda
            // calidad.html): aprobar va por APROBAR_CALIDAD, que revisa la placa
            // y los hallazgos. Tampoco se acepta una placa "manual": ninguna
            // pantalla la manda y se saltaba la revisión de formato, lote y
            // duplicado (luego salía vigente en la validación pública).
            if (array_key_exists('estado', $payload)) {
                if (strtoupper(trim((string)$payload['estado'])) !== 'NO CONFORME') {
                    respuesta(['status' => 'error',
                        'message' => 'Aquí el estado sólo cambia a NO CONFORME. Para aprobar usa «Aprobar registro».']);
                }
                $payload['estado'] = 'NO CONFORME';
            }
            unset($payload['qr_codigo']);
            respuesta($cal->actualizarCalidad($payload, $usr['usuario']));

        case 'CAMBIAR_INSPECTOR_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->cambiarInspectorEquipo($payload, $usr['usuario']));

        case 'RECHAZAR_CALIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->rechazarCalidad($payload, $usr['usuario']));

        case 'GENERAR_QR_LOTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->generarQrLote($payload));

        // ── PND (Pruebas No Destructivas) ─────────────────
        case 'NUEVA_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pnd->nueva($payload, $usr['usuario']));

        case 'ACTUALIZAR_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pnd->actualizar($payload, $usr['usuario']));

        case 'GENERAR_REPORTE_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pnd->generarReporte((int)($payload['id'] ?? 0)));

        case 'APROBAR_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pnd->aprobar($payload, $usr['usuario']));

        case 'RECHAZAR_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pnd->rechazar($payload, $usr['usuario']));

        case 'ELIMINAR_PND':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($pnd->eliminar($payload, $usr['usuario']));

        // ── Certificaciones ───────────────────────────────
        case 'IMPRIMIR_PDF_CERT':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->imprimirPDF((int)($payload['id'] ?? $payload['fila'] ?? 0), 'cert', false, $usr['usuario']));

        // Inspector: el checklist completo de una inspección suya, en PDF.
        case 'ADMIN_VISTA_PORTAL': {
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN' || !empty($usr['vista_admin'])) {
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            }
            respuesta(VistaPortal::crear($pdo, (int)($payload['usuario_id'] ?? 0), (string)$usr['usuario']));
        }

        case 'REPORTE_CHECKLIST':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta((new ReporteChecklist($pdo))->generar((int)($payload['id'] ?? 0), $usr));

        case 'IMPRIMIR_PDF_DICT':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->imprimirPDF((int)($payload['id'] ?? $payload['fila'] ?? 0), 'dict', false, $usr['usuario']));

        case 'IMPRIMIR_CERT_SIN_SELLOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->imprimirPDF((int)($payload['id'] ?? $payload['fila'] ?? 0), 'cert', true));

        case 'IMPRIMIR_DICT_SIN_SELLOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->imprimirPDF((int)($payload['id'] ?? $payload['fila'] ?? 0), 'dict', true));

        case 'DESCARGAR_DOCX_CERT':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->descargarDocx((int)($payload['id'] ?? $payload['fila'] ?? 0), 'cert'));

        case 'DESCARGAR_DOCX_DICT':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->descargarDocx((int)($payload['id'] ?? $payload['fila'] ?? 0), 'dict'));

        case 'GENERAR_PDF_WORD_CERT':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->generarPdfDesdeWord((int)($payload['id'] ?? $payload['fila'] ?? 0), 'cert', $usr['usuario']));

        case 'GENERAR_PDF_WORD_DICT':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->generarPdfDesdeWord((int)($payload['id'] ?? $payload['fila'] ?? 0), 'dict', $usr['usuario']));

        // QR adicionales de un equipo: cualquiera lleva a su validación.
        case 'QR_EXTRA_LISTAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->listarQrExtra((int)($payload['equipo_id'] ?? 0)));
        case 'QR_EXTRA_AGREGAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->agregarQrExtra((int)($payload['equipo_id'] ?? 0), (string)($payload['qr'] ?? ''),
                                           (string)($payload['nota'] ?? ''), $usr['usuario']));
        case 'QR_EXTRA_QUITAR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->quitarQrExtra((int)($payload['id'] ?? 0), $usr['usuario']));

        // ── Control de documentos: lo emitido y lo enviado contra lo de hoy ──
        // Por cada documento, con qué datos se generó el PDF vigente y con
        // cuáles salió el último correo, frente a lo que hay hoy en la base.
        case 'ESTADO_DOCUMENTOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $modDoc = (string)($payload['modulo'] ?? '');
            if (is_array($payload['ids'] ?? null)) {
                // Varios a la vez: los participantes de una sesión de Personal.
                $estados = [];
                foreach (array_slice(array_unique(array_map('intval', $payload['ids'])), 0, 200) as $idDoc) {
                    $e = Huella::estado($pdo, $modDoc, $idDoc);
                    if (($e['status'] ?? '') === 'success') $estados[$idDoc] = $e;
                }
                respuesta(['status' => 'success', 'estados' => $estados]);
            }
            respuesta(Huella::estado($pdo, $modDoc, (int)($payload['id'] ?? 0)));

        // Todo lo que ya no coincide, de maquinaria, accesorios y personal.
        case 'ALERTAS_DOCUMENTOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            @set_time_limit(90);
            respuesta(Huella::alertas($pdo));

        case 'GENERAR_CERT_ENVIAR':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->generarCertEnviar($payload, $usr['usuario']));

        case 'GENERAR_DICT_ENVIAR':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->generarDictEnviar($payload, $usr['usuario']));

        case 'GENERAR_TODO_ENVIAR':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->generarTodoEnviar($payload, $usr['usuario']));

        case 'PUBLICAR_PORTAL_CLIENTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->publicarPortalCliente($payload, $usr['usuario']));

        case 'SUBIR_DOC_MANUAL_CERT':   // multipart: reemplazo manual de PDF (cert/dict)
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->subirDocumentoManual($_POST, $_FILES['archivo'] ?? [], $usr['usuario']));

        case 'RECHAZAR_CERTIFICACION':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->rechazarACertificacion($payload, $usr['usuario']));

        case 'GUARDAR_ENVIO_CERT':
        case 'GUARDAR_ENVIO':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->guardarEnvioCert($payload));

        // ── Catálogo de normas (ADMIN + CALIDAD) ──────────
        case 'LISTAR_CATALOGO_NORMAS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->listarCatalogoNormas());

        case 'AGREGAR_NORMA_CATALOGO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->agregarNormaCatalogo($payload));

        case 'ELIMINAR_NORMA_CATALOGO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->eliminarNormaCatalogo($payload));

        // ── Admin: tipos de equipo ────────────────────────
        case 'CREAR_TIPO_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->crearTipoEquipo($payload));

        case 'EDITAR_TIPO_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->editarTipoEquipo($payload));

        case 'ELIMINAR_TIPO_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->eliminarTipoEquipo($payload));

        case 'AGREGAR_SECCION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->agregarSeccion($payload));

        case 'EDITAR_SECCION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->editarSeccion($payload));

        case 'ELIMINAR_SECCION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->eliminarSeccion($payload));

        case 'GUARDAR_ITEM_CHECKLIST':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->guardarItemChecklist($payload));

        case 'ELIMINAR_ITEM_CHECKLIST':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->eliminarItemChecklist($payload));

        case 'REGENERAR_REPORTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->regenerarReporte($payload, $usr['usuario']));

        // Subir plantilla Word para certificado/dictamen (multipart/form-data)
        case 'SUBIR_PLANTILLA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->subirPlantilla($payload, $_FILES));

        // Subir plantilla PDF (multipart/form-data)
        case 'SUBIR_PLANTILLA_PDF':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->subirPlantillaPdf($_POST, $_FILES));

        // Guardar coordenadas de campos para plantilla PDF
        case 'GUARDAR_CAMPOS_PDF':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->guardarCamposPdf($payload));

        // Asignar plantilla HTML de dictamen
        case 'SET_PLANTILLA_DICT_HTML':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->setPlantillaDictHtml($payload));

        // Vista previa de plantilla PDF con datos del primer registro
        case 'PREVISUALIZAR_PDF':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->previsualizarPdf(
                (int)($payload['tipo_id']  ?? 0),
                (string)($payload['doc_tipo'] ?? 'cert'),
                (array)($payload['campos']  ?? [])
            ));

        // ── Personal: plantillas PDF ─────────────────────────
        case 'SUBIR_PLANTILLA_PDF_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->subirPlantillaPdfPersonal($_POST, $_FILES));

        case 'GUARDAR_CAMPOS_PDF_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->guardarCamposPdfPersonal($payload));

        case 'PREVISUALIZAR_PDF_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cert->previsualizarPdfPersonal(
                (string)($payload['tipo']   ?? ''),
                (array) ($payload['campos'] ?? [])
            ));

        case 'ENVIAR_DOC_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $correosEnviar = is_array($payload['correos'] ?? null)
                ? $payload['correos']
                : [(string)($payload['correo'] ?? '')];
            respuesta($personal->enviarDocumento(
                (int)   ($payload['id']   ?? 0),
                (string)($payload['tipo'] ?? ''),
                $correosEnviar,
                $usr['usuario']
            ));

        // ── Personal / Cursos ─────────────────────────────
        case 'GUARDAR_PARTICIPANTE':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Con la sesión completa: Personal decide con el rol quién da de alta
            // y quién edita (el inspector, sólo lo suyo y mientras no se apruebe).
            respuesta($personal->guardarParticipante($payload, $_FILES, $usr['usuario'], $usr));

        // Calidad da de baja duplicados y capturas equivocadas en todos los
        // módulos. Si el registro ya está publicado en el portal del cliente la
        // clase exige un motivo y anota la baja en el historial.
        case 'ELIMINAR_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($cal->eliminarEquipo(
                (int)($payload['id'] ?? 0), $usr['usuario'], (string)($payload['motivo'] ?? '')
            ));

        case 'FUSIONAR_SESIONES_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->fusionarSesiones($payload, $usr['usuario']));

        case 'ELIMINAR_SESION_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->eliminarSesionAcc(
                (int)($payload['id'] ?? 0), $usr['usuario'], (string)($payload['motivo'] ?? '')
            ));

        case 'ELIMINAR_PARTICIPANTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->eliminarParticipante(
                (int)($payload['id'] ?? 0), $usr['rol'], $usr['usuario'], (string)($payload['motivo'] ?? '')
            ));

        case 'APROBAR_PARTICIPANTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->aprobarParticipante(
                (int)($payload['id'] ?? 0), $usr['usuario'], trim($payload['qr'] ?? ''),
                !empty($payload['sustituir_personal'])
            ));

        case 'APROBAR_SELECCIONADOS_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $ids = array_filter(array_map('intval', (array)($payload['ids'] ?? [])));
            if (empty($ids)) respuesta(['status' => 'error', 'message' => 'IDs requeridos.']);
            respuesta($personal->aprobarSeleccionados($ids, $usr['usuario']));

        case 'ENVIAR_SESION_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->enviarSesionPersonal($payload, $usr['usuario']));

        case 'DEVOLVER_PARTICIPANTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->devolverParticipante((int)($payload['id'] ?? 0), $usr['usuario']));

        case 'ACTUALIZAR_EMPRESA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->actualizarEmpresa($payload, $usr['usuario']));

        case 'ACTUALIZAR_DATOS_OCR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->actualizarDatosOCR($payload));

        case 'ACTUALIZAR_INFO_PARTICIPANTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->actualizarInfoParticipante($payload, $usr['usuario']));

        case 'EMITIR_DOC_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $correosEmitir = is_array($payload['correos'] ?? null)
                ? $payload['correos']
                : [(string)($payload['correo'] ?? '')];
            respuesta($personal->emitirDocumentoPersonal(
                (int)   ($payload['id']  ?? 0),
                (string)($payload['tipo'] ?? ''),
                $correosEmitir,
                $usr['usuario'],
                !empty($payload['enviar_credenciales'])
            ));

        case 'ENVIAR_TODOS_DOCS_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $correosTodos = is_array($payload['correos'] ?? null)
                ? $payload['correos']
                : [(string)($payload['correo'] ?? '')];
            respuesta($personal->enviarTodosDocumentosPersonal(
                (int)($payload['id'] ?? 0),
                $correosTodos,
                $usr['usuario'],
                !empty($payload['enviar_credenciales']),
                is_array($payload['tipos'] ?? null) ? $payload['tipos'] : null
            ));

        case 'GUARDAR_CURSO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->guardarCurso($payload, $usr['usuario']));

        case 'ELIMINAR_CURSO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->eliminarCurso((int)($payload['id'] ?? 0)));

        case 'GUARDAR_OCUPACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->guardarOcupacion($payload));

        case 'ELIMINAR_OCUPACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->eliminarOcupacion((int)($payload['id'] ?? 0)));

        case 'CAMBIAR_INSTRUCTOR_SESION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->cambiarInstructorSesion($payload));

        case 'CAMBIAR_CURSO_SESION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->cambiarCursoSesion($payload));

        case 'GUARDAR_EMPRESA_DC3':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->guardarEmpresaDC3($payload));

        case 'ELIMINAR_EMPRESA_DC3':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->eliminarEmpresaDC3((int)($payload['id'] ?? 0)));

        case 'RENOMBRAR_EMPRESA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->renombrarEmpresa($payload));

        case 'GENERAR_DOC_PERSONAL':
        case 'GENERAR_DOC_PERSONAL_SIN_SELLOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->generarDocumento(
                (int)($payload['id']   ?? 0),
                trim($payload['tipo']  ?? ''),
                $usr['usuario'],
                $action === 'GENERAR_DOC_PERSONAL_SIN_SELLOS'
            ));

        case 'VERIFICAR_IDENTIDAD_IA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($verifIA->verificar((int)($payload['id'] ?? 0), $usr['usuario']));

        case 'SUBIR_DOC_MANUAL_PERSONAL':   // multipart: reemplazo manual de PDF de personal
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->subirDocumentoManualPersonal($_POST, $_FILES['archivo'] ?? [], $usr['usuario']));

        case 'LISTA_ASISTENCIA_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CERTIFICACIONES','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->listaAsistencia($payload, $usr['usuario']));

        case 'GENERAR_CREDENCIALES_LOTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'CERTIFICACIONES') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->generarCredencialesLote($payload, $usr['usuario']));

        case 'GENERAR_CREDENCIAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'CERTIFICACIONES') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($personal->generarCredencial(
                (int)($payload['id'] ?? 0),
                $usr['usuario']
            ));

        case 'CREAR_TIPO_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->crearTipo($payload));

        case 'EDITAR_TIPO_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->editarTipo($payload));

        case 'ELIMINAR_TIPO_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->eliminarTipo($payload));

        case 'CREAR_SESION_ACCESORIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->crearSesion($payload, $usr['usuario']));

        case 'GUARDAR_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirSesionPropia($pdo, $usr, 'accesorios_sesiones', (int)($_POST['sesion_id'] ?? 0));
            // Calidad y Admin pueden agregar accesorios a una sesión ya cerrada,
            // igual que en arneses; el inspector sólo mientras siga abierta.
            respuesta($accesorios->guardarAccesorio(
                $_POST, $_FILES, $usr['usuario'],
                in_array($usr['rol'], ['ADMIN','CALIDAD'], true)
            ));

        case 'EDITAR_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->editarAccesorio($payload));

        case 'DUPLICAR_ACCESORIO': {
            // La bandeja sin señal la reenvía con el token de la cuenta, sea
            // cual sea el rol activo: basta con que la cuenta tenga el rol.
            $usr = validarToken($pdo, $token);
            if (!$usr || !array_intersect(rolesCuenta($usr), ['ADMIN','CALIDAD','INSPECTOR']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Calidad y Admin clonan en cualquier sesión, incluso ya cerrada;
            // el inspector sólo dentro de la suya y mientras siga abierta.
            $priv = in_array($usr['rol'], ['ADMIN','CALIDAD'], true);
            respuesta($accesorios->duplicarAccesorio($payload, $priv, $usr['usuario'], !$priv));
        }

        case 'ELIMINAR_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->eliminarAccesorio($payload, true, $usr['usuario']));

        // Sesión preparada de antemano: sólo su inspector la completa y la manda.
        case 'COMPLETAR_SESION_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->completarSesionPreparada($payload, $usr['usuario']));

        case 'ENVIAR_SESION_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->enviarSesionPreparada((int)($payload['sesion_id'] ?? 0), $usr['usuario']));

        // Encabezado de la sesión. Admin y Calidad corrigen todo; Certificaciones
        // sólo el correo de envío, que es lo que manda certificaciones.html
        // (accEditarCorreo: {id, correo}), igual que en ACTUALIZAR_CALIDAD.
        // Antes le contestaba 401 y no podía corregir el correo antes de enviar.
        // guardarDatosSesion sólo toca las claves que llegan.
        case 'GUARDAR_DATOS_SESION_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Un payload que no es objeto tumbaba la revisión de sus claves con un 500.
            if (!is_array($payload)) respuesta(['status' => 'error', 'message' => 'Datos no válidos.'], 400);
            if (!in_array($usr['rol'], ['ADMIN', 'CALIDAD'], true)) {
                // 403 y no 401: con 401 las pantallas borran la sesión y sacan al usuario.
                if ($usr['rol'] !== 'CERTIFICACIONES') {
                    respuesta(['status' => 'error', 'message' => 'Tu rol no tiene permiso para esta acción.'], 403);
                }
                if (array_diff(array_keys($payload), ['id', 'correo', 'action', 'token'])) {
                    respuesta(['status' => 'error',
                        'message' => 'Desde Certificaciones sólo se corrige el correo de envío. Lo demás lo corrige Calidad.'], 403);
                }
            }
            respuesta($accesorios->guardarDatosSesion($payload, $usr['usuario']));

        case 'RETORNAR_SESION_ACC':   // Certificaciones → Calidad
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->retornarSesion($payload, $usr['usuario']));

        case 'VISTA_PREVIA_ACC':      // genera el PDF sin emitir ni publicar
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->vistaPreviaAcc($payload));

        case 'SUBIR_DOC_MANUAL_ACC':  // multipart
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->subirDocumentoManualAcc(array_merge($_POST, ['_usuario' => $usr['usuario']]), $_FILES['archivo'] ?? []));

        // Ninguna pantalla la usa; sólo Calidad y Admin (mapa de permisos) y
        // nunca sobre una pieza ya aprobada o emitida: cambiarle la placa ahí
        // dejaba de validar en público el certificado entregado y la placa
        // nueva salía vigente sin pasar por Calidad. Eso se corrige devolviendo
        // la sesión y volviendo a emitir.
        case 'ASIGNAR_QR_ACCESORIO': {
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $st = $pdo->prepare(
                "SELECT s.estatus FROM accesorios_izaje a
                   INNER JOIN accesorios_sesiones s ON s.id = a.sesion_id
                  WHERE a.id = ?"
            );
            $st->execute([(int)($payload['id'] ?? 0)]);
            if (in_array(strtoupper((string)$st->fetchColumn()), ['APROBADO_CALIDAD', 'EMITIDO'], true)) {
                respuesta(['status' => 'error',
                    'message' => 'La sesión de esta pieza ya fue aprobada o emitida: su placa no se cambia aquí. Devuélvela a revisión y vuelve a emitirla.']);
            }
            $qrNuevo = is_scalar($payload['qr'] ?? null) ? trim((string)$payload['qr']) : '';
            respuesta($accesorios->asignarQrAccesorio((int)($payload['id'] ?? 0), $qrNuevo));
        }

        case 'APROBAR_SESION_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->aprobarSesion(
                (int)($payload['id'] ?? 0), $usr['usuario'], trim($payload['qr'] ?? ''),
                !empty($payload['sustituir_personal'])
            ));

        // Devolver al inspector es de Calidad, como en arneses: Certificaciones
        // no lo hace (calidad.html ya no le muestra «Devolver») y lo suyo es
        // RETORNAR_SESION_ACC, que regresa la sesión a Calidad.
        case 'DEVOLVER_SESION_ACC':   // Calidad → Inspector
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            if (!in_array($usr['rol'], ['ADMIN', 'CALIDAD'], true)) {
                respuesta(['status' => 'error', 'message' => 'Tu rol no tiene permiso para esta acción.'], 403);
            }
            respuesta($accesorios->devolverSesion(
                (int)($payload['id'] ?? 0), $usr['usuario'], (string)($payload['motivo'] ?? '')
            ));

        case 'EMITIR_INFORME_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->emitirInforme((int)($payload['sesion_id'] ?? 0), $usr['usuario']));

        case 'SUBIR_PLANTILLA_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->subirPlantillaAcc($_POST, $_FILES));

        case 'ELIMINAR_PLANTILLA_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->eliminarPlantillaAcc());

        case 'GUARDAR_CAMPOS_PDF_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->guardarCamposPdfAcc($payload));

        case 'PREVISUALIZAR_CERT_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->previsualizarCertAcc($payload));

        case 'GENERAR_CERT_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->generarCertAcc((int)($payload['sesion_id'] ?? 0), $usr['usuario']));

        case 'EMITIR_CERT_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->emitirCertAcc((int)($payload['sesion_id'] ?? 0), $usr['usuario']));

        // Deja el documento disponible en el portal del cliente sin enviar
        // correo. tipo: cert | informe | cumple | todo.
        case 'PUBLICAR_PORTAL_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->publicarPortalAcc(
                (int)   ($payload['sesion_id'] ?? $payload['id'] ?? 0),
                (string)($payload['tipo']      ?? 'todo'),
                $usr['usuario'],
                // Los certificados por accesorio se emiten por tandas: el
                // navegador vuelve a llamar hasta terminar, diciendo cuáles ya
                // fallaron para no reintentarlas en bucle.
                ['reemitir' => !empty($payload['reemitir']),
                 'omitir'   => (array)($payload['omitir'] ?? [])]
            ));

        // Muestra o retira del portal un documento ya generado, sin tocar los
        // otros dos y sin volver a generarlo.
        case 'VISIBILIDAD_DOC_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->visibilidadDocAcc(
                (int)   ($payload['sesion_id'] ?? $payload['id'] ?? 0),
                (string)($payload['tipo']      ?? ''),
                !empty($payload['visible']),
                $usr['usuario']
            ));

        // Certificado de UNA pieza: el cliente que entrega cada eslinga a un
        // frente distinto necesita que el certificado viaje con la pieza.
        /* ═══════════════════════════════════════════════════════════
           RECOMENDACIONES DEL INSPECTOR
           Lo que el inspector ve en campo y no pertenece al alcance de la
           certificación. Las escribe el inspector; Calidad, Certificaciones y
           Admin ajustan la redacción y las aprueban; el cliente las ve cuando
           Certificaciones publica la documentación, y responde desde su portal.
           ═══════════════════════════════════════════════════════════ */

        // Las de un equipo, para las pantallas de AVBA.
        /* ═══════════ DICTAMEN DE NO CONFORMIDAD ═══════════
           Lo emite y lo publica CALIDAD, y sólo sobre equipos NO CONFORMES.
           Certificados y dictámenes de conformidad siguen siendo de
           Certificaciones: aquí no hay ningún camino para publicarlos. */
        case 'LISTAR_NO_CONFORMIDADES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->listar((int)($payload['equipo_id'] ?? 0)));

        case 'ESTADO_NO_CONFORMIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->estado((int)($payload['equipo_id'] ?? 0)));

        // Alta con fotos: va por multipart, así que lee $_POST y $_FILES.
        case 'AGREGAR_NO_CONFORMIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'Sólo Calidad dictamina no conformidades.'], 401);
            respuesta($noConf->agregar($_POST, $_FILES, $usr['usuario']));

        case 'EDITAR_NO_CONFORMIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->editar((int)($payload['id'] ?? 0), $payload, $usr['usuario']));

        case 'ELIMINAR_NO_CONFORMIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->eliminar((int)($payload['id'] ?? 0), $usr['usuario']));

        case 'ELIMINAR_FOTO_NO_CONFORMIDAD':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->eliminarFoto((int)($payload['id'] ?? 0), $usr['usuario']));

        case 'EMITIR_DICTAMEN_NC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->emitir((int)($payload['equipo_id'] ?? 0), $usr['usuario']));

        // Sustituir el dictamen por un PDF propio. Va por multipart.
        case 'SUSTITUIR_DICTAMEN_NC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->sustituir(
                (int)($_POST['equipo_id'] ?? 0),
                $_FILES['archivo'] ?? [],
                $usr['usuario']
            ));

        case 'QUITAR_SUSTITUTO_NC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($noConf->quitarSustituto((int)($payload['equipo_id'] ?? 0), $usr['usuario']));

        case 'PUBLICAR_DICTAMEN_NC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(empty($payload['retirar'])
                ? $noConf->publicar((int)($payload['equipo_id'] ?? 0), $usr['usuario'])
                : $noConf->retirar((int)($payload['equipo_id'] ?? 0), $usr['usuario']));

        /* ═══════════ COMPROBACIÓN DE SERVICIOS ═══════════
           Prueba de verdad cada integración antes de confiar en ella. Sólo
           ADMIN: las respuestas dicen qué está configurado y qué contesta
           cada servicio, y eso no tiene por qué verlo todo el mundo. */
        case 'PROBAR_SERVICIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN')
                respuesta(['status' => 'error', 'message' => 'Sólo un administrador puede probar los servicios.'], 401);
            respuesta(empty($payload['servicio'])
                ? $diag->todo()
                : $diag->uno((string)$payload['servicio']));

        /* ═══════════ BANCO DE PRUEBAS DE LECTURA (provisional) ═══════════
           Subir una foto y ver qué saca la IA, para afinar los enunciados con
           fotos reales antes de meter esto en los formularios. No guarda nada
           ni toca ningún registro. */
        case 'PLANTILLAS_LECTURA':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN')
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'data' => LectorIA::plantillas()]);

        case 'PROBAR_LECTURA_IA': {
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN')
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);

            $plantillas = LectorIA::plantillas();
            $cual   = (string)($_POST['plantilla'] ?? 'placa');
            $campos = $plantillas[$cual]['campos']   ?? [];
            $ctx    = $plantillas[$cual]['contexto'] ?? '';

            // Campos a medida, para probar enunciados sin tocar código.
            $libres = trim((string)($_POST['campos_libres'] ?? ''));
            if ($libres !== '') {
                $campos = [];
                foreach (preg_split('/\r?\n/', $libres) as $linea) {
                    $linea = trim($linea);
                    if ($linea === '') continue;
                    [$clave, $desc] = array_pad(explode(':', $linea, 2), 2, '');
                    $clave = preg_replace('/[^a-z0-9_]/', '', strtolower(trim($clave)));
                    if ($clave !== '') $campos[$clave] = trim($desc) ?: $clave;
                }
                $ctx = trim((string)($_POST['contexto'] ?? '')) ?: $ctx;
            }
            if (!$campos) respuesta(['status' => 'error', 'message' => 'No se indicó qué extraer.']);

            // Hasta 3 fotos: una placa sucia no se lee de un tiro.
            $imagenes = [];
            $fs = $_FILES['fotos'] ?? [];
            foreach ((array)($fs['tmp_name'] ?? []) as $i => $tmp) {
                if (count($imagenes) >= 3) break;
                if (!$tmp || ($fs['error'][$i] ?? 1) !== 0) continue;
                $mime = (string)($fs['type'][$i] ?? 'image/jpeg');
                if (!in_array($mime, ['image/jpeg','image/png','image/webp'], true)) continue;
                $bytes = file_get_contents($tmp);
                if ($bytes === false || strlen($bytes) > 8 * 1024 * 1024) continue;
                $imagenes[] = ['mime' => $mime, 'bytes' => $bytes];
            }
            if (!$imagenes)
                respuesta(['status' => 'error',
                           'message' => 'No llegó ninguna imagen válida (JPG, PNG o WEBP, hasta 8 MB).']);

            respuesta((new LectorIA($pdo))->leer($campos, $imagenes, $ctx));
        }

        // Elige y guarda un modelo vigente. Diagnosticar sin poder arreglar
        // obliga a entrar por FTP por algo que el sistema sabe resolver solo.
        case 'REPARAR_MODELO_GEMINI':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN')
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta((new VerificacionIA($pdo))->repararModelo());

        // Qué modelos puede usar HOY esta clave. Google retira nombres, así
        // que la lista se pregunta en vez de llevarla escrita.
        case 'MODELOS_GEMINI':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN')
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'data' => $diag->modelosGemini()]);

        /* ═══════════ BITÁCORA DE ENVÍOS POR CORREO ═══════════
           Qué se mandó, a quién, cuándo y quién lo envió. La tabla llevaba
           años llenándose sin que nadie pudiera consultarla. */
        case 'LISTAR_ENVIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($envios->listar([
                'q'        => (string)($payload['q']       ?? ''),
                'desde'    => (string)($payload['desde']   ?? ''),
                'hasta'    => (string)($payload['hasta']   ?? ''),
                'usuario'  => (string)($payload['usuario'] ?? ''),
                'modulo'   => (string)($payload['modulo']  ?? ''),
                'ok'       => $payload['ok'] ?? '',
                'limite'         => (int)($payload['limite'] ?? 200),
                'desplazamiento' => (int)($payload['desplazamiento'] ?? 0),
            ]));

        // Los envíos de un registro, para su pestaña de historial.
        case 'ENVIOS_DE_REGISTRO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($envios->deRegistro(
                (string)($payload['modulo'] ?? 'equipo'),
                (int)($payload['registro_id'] ?? $payload['id'] ?? 0)
            ));

        // Reenvía un documento ya mandado, a la misma dirección o a otra. El
        // reenvío se anota como un envío más, apuntando al original.
        case 'REENVIAR_CORREO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($envios->reenviar(
                (int)($payload['id'] ?? 0),
                (string)($payload['correo'] ?? ''),
                $usr['usuario']
            ));

        case 'USUARIOS_ENVIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'data' => $envios->usuarios()]);

        case 'LISTAR_RECOMENDACIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES','INSPECTOR']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'data' => $recom->listar(
                (string)($payload['origen'] ?? 'equipo'),
                (int)($payload['origen_id'] ?? $payload['equipo_id'] ?? 0),
                $usr['rol'] !== 'INSPECTOR'   // al inspector no le interesan las descartadas
            )]);

        /* Alta suelta. Las de una inspección entran con la inspección misma;
           ésta es para agregar una después.
           La escribe el inspector, pero Calidad y Certificaciones también
           pueden capturarla: una inspección anterior a este apartado no tiene
           ningún otro camino para recibirla, y el inspector ya no vuelve a
           abrir ese registro. Cuando no la teclea el inspector queda anotado
           quién lo hizo, en el registro y a la vista: no es lo mismo que la
           dicte quien estuvo frente al equipo. */
        // La bandeja sin señal la reenvía con el token de la cuenta: basta con
        // que la cuenta tenga uno de estos roles (quién la capturó sigue
        // saliendo del rol activo).
        case 'CREAR_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !array_intersect(rolesCuenta($usr), ['ADMIN','INSPECTOR','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($recom->crear(
                (string)($payload['origen'] ?? 'equipo'),
                (int)($payload['origen_id'] ?? $payload['equipo_id'] ?? 0),
                (string)($payload['texto'] ?? ''),
                (string)($payload['prioridad'] ?? 'media'),
                $usr['usuario'],
                0,
                in_array($usr['rol'], ['CALIDAD','CERTIFICACIONES','ADMIN'], true) ? $usr['rol'] : ''
            ));

        // Ajuste de redacción. El texto original del inspector no se toca:
        // queda guardado aparte para poder comprobar que el sentido es el suyo.
        // Borrar la propia, mientras nadie la haya revisado. Una vez aprobada
        // ya es parte de lo que se le dijo al cliente y se descarta, no se borra.
        case 'ELIMINAR_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !array_intersect(rolesCuenta($usr), ['ADMIN','INSPECTOR','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($recom->eliminar((int)($payload['id'] ?? 0), $usr['usuario'],
                                       $usr['rol'] === 'ADMIN'));

        case 'EDITAR_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($recom->editar((int)($payload['id'] ?? 0), $payload, $usr['usuario']));

        case 'APROBAR_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($recom->aprobar((int)($payload['id'] ?? 0), $usr['usuario']));

        case 'DESCARTAR_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($recom->descartar((int)($payload['id'] ?? 0), $usr['usuario'],
                                        (string)($payload['motivo'] ?? '')));

        case 'CERRAR_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($recom->cerrar((int)($payload['id'] ?? 0), $usr['usuario'],
                                     (string)($payload['comentario'] ?? '')));

        case 'REABRIR_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($recom->reabrir((int)($payload['id'] ?? 0), $usr['usuario'],
                                      (string)($payload['motivo'] ?? '')));

        case 'HISTORIAL_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta(['status' => 'success', 'data' => $recom->historial((int)($payload['id'] ?? 0))]);

        // El cliente responde: acusa recibo o reporta que ya la atendió, con
        // evidencia. Va por multipart, así que lee $_POST y $_FILES.
        // Sólo la cuenta principal: los subusuarios no intervienen aquí.
        case 'RESPONDER_RECOMENDACION':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr, 'Sólo la cuenta principal del cliente puede responder.');
            respuesta($recom->responderCliente(
                (int)($_POST['id'] ?? 0),
                (string)($_POST['tipo'] ?? 'enterado'),
                (string)($_POST['comentario'] ?? ''),
                $_FILES,
                resolveIdc($usr),
                (string)($usr['nombre'] ?? $usr['usuario'] ?? '')
            ));

        // La hoja de recomendaciones. Al cliente se le acota a sus equipos; a
        // AVBA no, porque ya pasó por el filtro de rol.
        case 'HOJA_RECOMENDACIONES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            if (!in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES','CLIENTE']))
                respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Un sub-usuario sólo ve en el portal las certificaciones de equipo
            // que tiene asignadas (ni accesorios, ni arneses, ni PND): la hoja, igual.
            if ($usr['rol'] === 'CLIENTE') {
                $alc = alcanceSub($usr, $cliSub);
                if ($alc['es_sub'] && ((string)($payload['origen'] ?? 'equipo') !== 'equipo'
                    || !in_array((int)($payload['registro_id'] ?? $payload['equipo_id'] ?? 0),
                                 array_map('intval', (array)$alc['certificacion']), true))) {
                    respuesta(['status' => 'error', 'message' => 'No autorizado para este recurso.'], 403);
                }
            }
            respuesta($recom->hojaPdf(
                (int)($payload['registro_id'] ?? $payload['equipo_id'] ?? 0),
                $usr['rol'] === 'CLIENTE' ? resolveIdc($usr) : '',
                (string)($payload['origen'] ?? 'equipo')
            ));

        case 'GENERAR_CERT_ACCESORIO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->generarCertAccesorio((int)($payload['id'] ?? 0), $usr['usuario']));

        // Uno por cada accesorio apto de la sesión, SIN publicarlos. Emite por
        // tandas igual que PUBLICAR_PORTAL_ACC: la respuesta dice si quedó
        // 'completado' y cuántas 'pendientes', y hay que volver a llamar
        // pasando en 'omitir' las que ya fallaron, o no terminaría nunca.
        case 'GENERAR_CERTS_ACCESORIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->generarCertsAccesorios(
                (int)($payload['sesion_id'] ?? 0),
                $usr['usuario'],
                !empty($payload['reemitir']),
                (array)($payload['omitir'] ?? [])
            ));

        case 'ENVIAR_CERT_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->enviarCertAcc(
                (int)   ($payload['sesion_id'] ?? 0),
                (string)($payload['correo']    ?? ''),
                $usr['usuario']
            ));

        case 'ENVIAR_INFORME_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->enviarInformeAcc(
                (int)   ($payload['sesion_id'] ?? 0),
                (string)($payload['correo']    ?? ''),
                $usr['usuario']
            ));

        case 'GENERAR_INFORME_CUMPLE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->generarInformeCumple((int)($payload['sesion_id'] ?? 0), $usr['usuario']));

        case 'ENVIAR_INFORME_CUMPLE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->enviarInformeCumple(
                (int)   ($payload['sesion_id'] ?? 0),
                (string)($payload['correo']    ?? ''),
                $usr['usuario']
            ));

        case 'ENVIAR_TODO_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->enviarTodoAcc(
                (int)   ($payload['sesion_id'] ?? 0),
                (string)($payload['correo']    ?? ''),
                $usr['usuario']
            ));

        case 'PREVISUALIZAR_INFORME_ACC':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($accesorios->previsualizarInformeAcc($usr['usuario']));

        case 'GENERAR_INFORME_ACCESORIOS':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirSesionPropia($pdo, $usr, 'accesorios_sesiones', (int)($payload['sesion_id'] ?? 0),
                               ['ADMIN', 'CALIDAD', 'CERTIFICACIONES']);
            respuesta($accesorios->generarInforme((int)($payload['sesion_id'] ?? 0), $usr['usuario']));

        // ── Contabilidad ──────────────────────────────────
        case 'CONTA_GUARDAR_PERIODO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->guardarPeriodo($payload));

        case 'CONTA_ELIMINAR_PERIODO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->eliminarPeriodo((int)($payload['id'] ?? 0)));

        case 'CONTA_GUARDAR_CATALOGO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->guardarCatalogo($payload));

        case 'CONTA_ELIMINAR_CATALOGO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->eliminarCatalogo((int)($payload['id'] ?? 0)));

        case 'CONTA_GUARDAR_MOVIMIENTO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->guardarMovimiento((string)($payload['tipo'] ?? ''), $payload));

        case 'CONTA_ELIMINAR_MOVIMIENTO':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($conta->eliminarMovimiento((string)($payload['tipo'] ?? ''), (int)($payload['id'] ?? 0)));

        case 'SAVE_SMTP_CONFIG':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->saveSmtpConfig($payload));

        case 'TEST_SMTP_CONFIG':
            $usr = validarToken($pdo, $token);
            if (!$usr || $usr['rol'] !== 'ADMIN') respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($admin->testSmtpConfig($payload));

        // ── Portal cliente: gestión de equipos ───────────────
        case 'GUARDAR_EQUIPO_CLI':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            if ((int)($_POST['id'] ?? 0) === 0) soloPrincipalPuedeCrearBorrar($alc); // crear nuevo
            else autorizarRecurso($alc, 'equipo', (int)$_POST['id']);
            respuesta($cliEquipos->guardar($_POST, $_FILES, resolveIdc($usr)));

        case 'VINCULAR_EQUIPO_AVBA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            bloquearSiLectura(alcanceSub($usr, $cliSub));
            respuesta($cliEquipos->vincularAvba((int)($payload['avba_equipo_id'] ?? 0), resolveIdc($usr)));

        case 'ELIMINAR_EQUIPO_CLI':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            soloPrincipalPuedeCrearBorrar(alcanceSub($usr, $cliSub));
            respuesta($cliEquipos->eliminar((int)($payload['id'] ?? 0), resolveIdc($usr)));

        case 'SUBIR_DOC_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', (int)($_POST['equipo_id'] ?? 0));
            respuesta($cliEquipos->subirDoc($_POST, $_FILES, resolveIdc($usr)));

        case 'ELIMINAR_DOC_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', parentDeRecurso($pdo, 'cliente_equipos_docs', 'equipo_id', (int)($payload['id'] ?? 0)));
            respuesta($cliEquipos->eliminarDoc((int)($payload['id'] ?? 0), resolveIdc($usr)));

        case 'REGISTRAR_HOROMETRO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', (int)($payload['equipo_id'] ?? 0));
            respuesta($cliEquipos->registrarHora($payload, resolveIdc($usr)));

        case 'ELIMINAR_HOROMETRO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', parentDeRecurso($pdo, 'cliente_equipos_horometro', 'equipo_id', (int)($payload['id'] ?? 0)));
            respuesta($cliEquipos->eliminarHora((int)($payload['id'] ?? 0), resolveIdc($usr)));

        case 'SET_DOS_MOTORES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', (int)($payload['id'] ?? 0));
            respuesta($cliEquipos->setDosMotores((int)($payload['id'] ?? 0), resolveIdc($usr), !empty($payload['valor'])));

        // ── Plan de mantenimiento preventivo (por horómetro / fecha) ──
        case 'GUARDAR_PLAN_MANT':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', (int)($payload['id'] ?? 0));
            respuesta($cliEquipos->guardarPlanMantenimiento((int)($payload['id'] ?? 0), resolveIdc($usr), $payload));

        case 'MARCAR_SERVICIO_MANT':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', (int)($payload['id'] ?? 0));
            respuesta($cliEquipos->marcarServicioMant((int)($payload['id'] ?? 0), resolveIdc($usr)));

        case 'ELIMINAR_PLAN_MANT':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', (int)($payload['id'] ?? 0));
            respuesta($cliEquipos->eliminarPlanMantenimiento((int)($payload['id'] ?? 0), resolveIdc($usr)));

        case 'GUARDAR_CERT_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', (int)($_POST['equipo_id'] ?? 0));
            respuesta($cliEquipos->guardarCert($_POST, $_FILES, resolveIdc($usr)));

        case 'ELIMINAR_CERT_EQUIPO':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'equipo', parentDeRecurso($pdo, 'cliente_equipos_cert', 'equipo_id', (int)($payload['id'] ?? 0)));
            respuesta($cliEquipos->eliminarCert((int)($payload['id'] ?? 0), resolveIdc($usr)));

        // ── Proveedores del cliente ──────────────────────────────
        case 'GUARDAR_PROVEEDOR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            bloquearSiLectura(alcanceSub($usr, $cliSub));
            respuesta($cliProveedores->guardar($payload, resolveIdc($usr)));

        case 'ELIMINAR_PROVEEDOR':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            bloquearSiLectura(alcanceSub($usr, $cliSub));
            respuesta($cliProveedores->eliminar((int)($payload['id'] ?? 0), resolveIdc($usr)));

        // ── Catálogo de materiales del cliente ───────────────────
        case 'GUARDAR_MATERIAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            bloquearSiLectura(alcanceSub($usr, $cliSub));
            respuesta($cliMateriales->guardar($payload, resolveIdc($usr)));

        case 'ELIMINAR_MATERIAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            bloquearSiLectura(alcanceSub($usr, $cliSub));
            respuesta($cliMateriales->eliminar((int)($payload['id'] ?? 0), resolveIdc($usr)));

        // ── Solicitudes de material ──────────────────────────────
        case 'CREAR_SOLICITUD': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            if ($alc['es_sub']) {
                requiereMantenimiento($alc);
                bloquearSiLectura($alc);
                autorizarRecurso($alc, 'equipo', (int)($payload['equipo_ref_id'] ?? 0));
            }
            respuesta($cliMant->crearSolicitud($payload, resolveIdc($usr), $usr));
        }
        case 'ASIGNAR_PROVEEDORES_SOL': {
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr, 'Solo la cuenta principal puede procesar solicitudes.');
            respuesta($cliMant->asignarProveedores((int)($payload['id'] ?? 0), (array)($payload['asignaciones'] ?? []), resolveIdc($usr)));
        }
        case 'GENERAR_ENVIOS_SOL': {
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr, 'Solo la cuenta principal puede enviar a proveedores.');
            respuesta($cliMant->generarEnvios((int)($payload['id'] ?? 0), resolveIdc($usr)));
        }
        case 'ELIMINAR_SOLICITUD': {
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliMant->eliminarSolicitud((int)($payload['id'] ?? 0), resolveIdc($usr)));
        }

        // ── Reportes de mantenimiento ────────────────────────────
        case 'CREAR_MANTENIMIENTO': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            if ($alc['es_sub']) {
                requiereMantenimiento($alc);
                bloquearSiLectura($alc);
                autorizarRecurso($alc, 'equipo', (int)($_POST['equipo_ref_id'] ?? 0));
            }
            respuesta($cliMant->crearMantenimiento($_POST, $_FILES, resolveIdc($usr), $usr));
        }
        case 'ELIMINAR_MANTENIMIENTO': {
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliMant->eliminarMantenimiento((int)($payload['id'] ?? 0), resolveIdc($usr)));
        }

        // ── Configuración del cliente (solo cuenta principal) ────
        case 'GUARDAR_CONFIG_CLIENTE':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliConfig->guardar($_POST, $_FILES, resolveIdc($usr)));

        case 'ELIMINAR_LOGO_CLIENTE':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliConfig->eliminarLogo(resolveIdc($usr)));

        case 'PROBAR_CORREO_CLIENTE': {
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            $cc = $cliConfig->obtenerRaw(resolveIdc($usr));
            $dest = trim($payload['destino'] ?? ($cc['mail_from'] ?? ''));
            if (!$dest || !filter_var($dest, FILTER_VALIDATE_EMAIL))
                respuesta(['status' => 'error', 'message' => 'Indica un correo de destino válido para la prueba.']);
            if (!class_exists('PHPMailer\\PHPMailer\\PHPMailer'))
                respuesta(['status' => 'error', 'message' => 'Servicio de correo no disponible.']);
            try {
                $mail = new PHPMailer\PHPMailer\PHPMailer(true);
                $modo = configurarMailerCliente($mail, $pdo, $cc);
                $mail->addAddress($dest);
                $mail->isHTML(true);
                $mail->Subject = 'Prueba de correo — Solicitudes de material';
                $mail->Body    = '<p>Este es un correo de prueba del sistema de AVBA Inspección. Si lo recibes, tu correo de envío está configurado correctamente.</p>';
                $mail->send();
                respuesta(['status' => 'success', 'message' => 'Correo de prueba enviado (modo: ' . $modo . '). Revisa la bandeja de ' . $dest . '.']);
            } catch (\Throwable $e) {
                respuesta(['status' => 'error', 'message' => 'No se pudo enviar: ' . $e->getMessage()]);
            }
        }

        // ── Personal del cliente ─────────────────────────────────
        case 'GUARDAR_PERSONAL_CLI':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            if ((int)($payload['id'] ?? 0) === 0) soloPrincipalPuedeCrearBorrar($alc);
            else autorizarRecurso($alc, 'personal', (int)$payload['id']);
            respuesta($cliPersonal->guardar($payload, resolveIdc($usr)));

        case 'ELIMINAR_PERSONAL_CLI':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            soloPrincipalPuedeCrearBorrar(alcanceSub($usr, $cliSub));
            respuesta($cliPersonal->eliminar((int)($payload['id'] ?? 0), resolveIdc($usr)));

        case 'IMPRIMIR_EXPEDIENTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            $tipoImp = ($payload['tipo'] ?? '') === 'personal' ? 'personal' : 'equipo';
            autorizarRecurso($alc, $tipoImp, (int)($payload['id'] ?? 0));
            respuesta($cliImpresion->generarCombinado($tipoImp, (int)($payload['id'] ?? 0), (array)($payload['documentos'] ?? []), resolveIdc($usr)));

        // ── Arneses y líneas de vida ─────────────────────────────
        case 'CREAR_SESION_ARNESES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->crearSesion($payload, $usr['usuario']));

        case 'GUARDAR_ITEM_ARNES':   // multipart (lleva fotos)
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirSesionPropia($pdo, $usr, 'arneses_sesiones', (int)($_POST['sesion_id'] ?? 0));
            // Sólo Calidad y administración pueden sumar piezas a una sesión ya cerrada.
            respuesta($arneses->guardarItem($_POST, $_FILES, in_array($usr['rol'], ['ADMIN','CALIDAD'])));

        case 'ELIMINAR_ITEM_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->eliminarItem($payload, true, $usr['usuario']));

        case 'DUPLICAR_ITEM_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->duplicarItem($payload, in_array($usr['rol'], ['ADMIN','CALIDAD'])));

        case 'EDITAR_ITEM_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->editarItem($payload));

        case 'APROBAR_SESION_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->aprobarSesion($payload, $usr['usuario']));

        case 'DEVOLVER_SESION_ARNES':   // Calidad → Inspector
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->devolverSesion($payload, $usr['usuario']));

        case 'RETORNAR_SESION_ARNES':   // Certificaciones → Calidad
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->retornarSesion($payload, $usr['usuario']));

        // Encabezado de la sesión de arneses, igual que GUARDAR_DATOS_SESION_ACC:
        // Admin y Calidad corrigen todo; Certificaciones sólo el correo de
        // envío, que es lo único que le mandan certificaciones.html
        // (arncEditarCorreo: {id, correo}) y calidad.html en modo consulta
        // (guardarDatosArn deja fuera los campos deshabilitados). Antes, con
        // sólo mandarlos, Certificaciones cambiaba cliente, fecha, lugar e
        // inspector que firma el dictamen.
        case 'GUARDAR_DATOS_SESION_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Un payload que no es objeto terminaba en un error 500 (guardarDatosSesion pide arreglo).
            if (!is_array($payload)) respuesta(['status' => 'error', 'message' => 'Datos no válidos.'], 400);
            if (!in_array($usr['rol'], ['ADMIN', 'CALIDAD'], true)) {
                // 403 y no 401: con 401 las pantallas borran la sesión y sacan al usuario.
                if ($usr['rol'] !== 'CERTIFICACIONES') {
                    respuesta(['status' => 'error', 'message' => 'Tu rol no tiene permiso para esta acción.'], 403);
                }
                if (array_diff(array_keys($payload), ['id', 'correo', 'action', 'token'])) {
                    respuesta(['status' => 'error',
                        'message' => 'Desde Certificaciones sólo se corrige el correo de envío. Lo demás lo corrige Calidad.'], 403);
                }
            }
            respuesta($arneses->guardarDatosSesion($payload, $usr['usuario']));

        case 'VISTA_PREVIA_ARNES':      // genera el PDF sin emitir ni publicar
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->vistaPrevia($payload));

        case 'ENVIAR_DOCS_CLIENTE':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            // Un sub-usuario de solo lectura sí puede enviar: no modifica nada.
            // Pero sólo lo que tiene asignado y ve en el portal. Antes mandaba
            // por correo documentos de personal o equipos que no le tocan, y
            // hasta PND, accesorios y arneses, que el portal no le muestra.
            $alc = alcanceSub($usr, $cliSub);
            if ($alc['es_sub']) {
                // tipo => [lista del alcance, y si el id es de un documento: su
                // tabla y la columna del equipo o empleado dueño]. Lo que no está
                // (accesorio, arnes, arnes_pieza, personal de cursos, pnd) el
                // portal no se lo muestra a un sub-usuario.
                $porTipo = [
                    'equipo'              => ['certificacion', null, null],
                    'expediente_equipo'   => ['equipo', null, null],
                    'doc_equipo'          => ['equipo', 'cliente_equipos_docs', 'equipo_id'],
                    'cert_equipo'         => ['equipo', 'cliente_equipos_cert', 'equipo_id'],
                    'expediente_personal' => ['personal', null, null],
                    'doc_personal'        => ['personal', 'cliente_personal_docs', 'personal_id'],
                    'cert_personal'       => ['personal', 'cliente_personal_cert', 'personal_id'],
                ];
                foreach ((array)($payload['docs'] ?? []) as $d) {
                    $regla = is_array($d) ? ($porTipo[(string)($d['tipo'] ?? '')] ?? null) : null;
                    $id    = is_array($d) ? (int)($d['id'] ?? 0) : 0;
                    if ($regla && $regla[1]) $id = parentDeRecurso($pdo, $regla[1], $regla[2], $id);
                    if (!$regla || !in_array($id, array_map('intval', (array)$alc[$regla[0]]), true)) {
                        respuesta(['status' => 'error', 'message' => 'No autorizado para este recurso.'], 403);
                    }
                }
            }
            // Con varias empresas, los documentos son los de la que tiene elegida.
            respuesta($cliEnvios->enviar($payload, ['id_cliente' => resolveIdc($usr)] + $usr));

        case 'SUBIR_DOC_MANUAL_ARNES':  // multipart
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->subirDocumentoManual($_POST, $_FILES['archivo'] ?? []));

        case 'FUSIONAR_SESIONES_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->fusionarSesiones($payload, $usr['usuario']));

        case 'ELIMINAR_SESION_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->eliminarSesion(
                (int)($payload['id'] ?? 0), $usr['usuario'], (string)($payload['motivo'] ?? '')
            ));

        case 'GUARDAR_TIPO_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->guardarTipo($payload));

        case 'GUARDAR_PUNTO_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->guardarPuntoChecklist($payload));

        case 'ELIMINAR_PUNTO_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->eliminarPuntoChecklist((int)($payload['id'] ?? 0)));

        case 'GENERAR_DICTAMEN_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->generarDictamen((int)($payload['id'] ?? 0)));

        case 'GENERAR_CERT_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CALIDAD','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->generarCertificado((int)($payload['item_id'] ?? 0)));

        case 'EMITIR_SESION_ARNES':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['ADMIN','CERTIFICACIONES'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            respuesta($arneses->emitirSesion($payload, $usr['usuario']));

        // ── RH / Asistencia del cliente ──────────────────────────
        case 'RH_GUARDAR_POLITICAS':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirPermisoRH($usr);
            bloquearSiLectura(alcanceSub($usr, $cliSub));
            respuesta($cliRH->guardarPoliticas(resolveIdc($usr), $payload));

        case 'RH_GUARDAR_INCIDENCIA':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirPermisoRH($usr);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'personal', (int)($payload['empleado_id'] ?? 0));
            respuesta($cliRH->guardarIncidencia(resolveIdc($usr), $payload, $usr['nombre'] ?? $usr['usuario']));

        // Como al registrarla: un sub-usuario sólo borra incidencias de los
        // empleados que tiene asignados (antes borraba las de cualquiera de la
        // empresa con sólo cambiar el número), y una que no existe ya no
        // responde "eliminada".
        case 'RH_ELIMINAR_INCIDENCIA': {
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            exigirPermisoRH($usr);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            $idc = trim(resolveIdc($usr));
            // id_cliente con el mismo formato que guarda ClienteRH (5 dígitos).
            $st  = $pdo->prepare("SELECT empleado_id FROM cliente_rh_incidencias WHERE id = ? AND id_cliente = ?");
            $st->execute([(int)($payload['id'] ?? 0), ctype_digit($idc) ? str_pad($idc, 5, '0', STR_PAD_LEFT) : $idc]);
            $empleado = $st->fetchColumn();
            if ($empleado === false) respuesta(['status' => 'error', 'message' => 'La incidencia no existe o ya se había eliminado.']);
            // autorizarRecurso deja pasar el 0 (es "alta"); aquí no hay alta.
            if ($alc['es_sub'] && (int)$empleado <= 0) {
                respuesta(['status' => 'error', 'message' => 'No autorizado para este recurso.'], 403);
            }
            autorizarRecurso($alc, 'personal', (int)$empleado);
            respuesta($cliRH->eliminarIncidencia((int)($payload['id'] ?? 0), $idc));
        }

        case 'GUARDAR_PREFS_NOTIF':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status'=>'error','message'=>'No autorizado.'],401);
            bloquearSiLectura(alcanceSub($usr, $cliSub));
            $idc = resolveIdc($usr);
            respuesta($cliPersonal->guardarPrefsNotif($payload, $idc));

        case 'SUBIR_DOC_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'personal', (int)($_POST['personal_id'] ?? 0));
            respuesta($cliPersonal->subirDoc($_POST, $_FILES, resolveIdc($usr)));

        case 'ELIMINAR_DOC_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'personal', parentDeRecurso($pdo, 'cliente_personal_docs', 'personal_id', (int)($payload['id'] ?? 0)));
            respuesta($cliPersonal->eliminarDoc((int)($payload['id'] ?? 0), resolveIdc($usr)));

        case 'EDITAR_DOC_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'personal', parentDeRecurso($pdo, 'cliente_personal_docs', 'personal_id', (int)(($payload['id'] ?? $_POST['id']) ?? 0)));
            $idc = resolveIdc($usr);
            respuesta($cliPersonal->editarDoc($payload ?? $_POST, $_FILES, $idc));

        case 'GUARDAR_CERT_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'personal', (int)($_POST['personal_id'] ?? 0));
            respuesta($cliPersonal->guardarCert($_POST, $_FILES, resolveIdc($usr)));

        case 'ELIMINAR_CERT_PERSONAL':
            $usr = validarToken($pdo, $token);
            if (!$usr || !in_array($usr['rol'], ['CLIENTE','ADMIN'])) respuesta(['status' => 'error', 'message' => 'No autorizado.'], 401);
            $alc = alcanceSub($usr, $cliSub);
            bloquearSiLectura($alc);
            autorizarRecurso($alc, 'personal', parentDeRecurso($pdo, 'cliente_personal_cert', 'personal_id', (int)($payload['id'] ?? 0)));
            respuesta($cliPersonal->eliminarCert((int)($payload['id'] ?? 0), resolveIdc($usr)));

        // ── Sub-usuarios del cliente (solo cuenta principal) ──
        case 'CREAR_SUBUSUARIO':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliSub->crear($payload, $usr));

        case 'EDITAR_SUBUSUARIO':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliSub->actualizar($payload, $usr));

        case 'ELIMINAR_SUBUSUARIO':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            respuesta($cliSub->eliminar((int)($payload['id'] ?? 0), $usr));

        case 'ASIGNAR_RECURSOS_SUBUSUARIO':
            $usr = validarToken($pdo, $token);
            exigirCuentaPrincipal($usr);
            // Los recursos se validan contra la empresa que tiene a la vista.
            respuesta($cliSub->asignar($payload, ['id_cliente' => resolveIdc($usr)] + $usr));

        default:
            respuesta(['status' => 'error', 'message' => "Acción POST desconocida: {$action}"], 400);
    }
}

// Método no soportado
respuesta(['status' => 'error', 'message' => 'Método no soportado.'], 405);
