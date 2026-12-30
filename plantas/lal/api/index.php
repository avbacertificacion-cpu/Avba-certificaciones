<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — API (gestion.avba.com.mx/controlaccesos/api/)

   Punto de entrada único. Sólo sesión, cuentas y control de accesos: nada del
   Sistema de Gestión. Respuestas JSON {status, message, …}.

     GET  api/index.php?action=XXX&…           consultas
     POST api/index.php  {action, payload}      cambios (JSON)
     POST api/index.php  multipart (action, …)  registro con foto

   El token va en «Authorization: Bearer …» (en la dirección, sólo descargar.php).
   ══════════════════════════════════════════════════════════════ */

// Un espacio o salto de línea fuera de las etiquetas de PHP en config.php no debe colarse en las respuestas
ob_start();

if (!is_file(__DIR__ . '/../config/config.php')) {
    header('Content-Type: application/json; charset=utf-8');
    http_response_code(500);
    // Una planta nueva (CDU…) se instala con instalar.php: escribe su config/config.php con los datos de su base
    echo json_encode(['status' => 'error', 'message' => 'Esta planta todavía no está instalada: falta config/config.php en el servidor.', 'sin_config' => true], JSON_UNESCAPED_UNICODE);
    exit;
}
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/Auth.php';
require_once __DIR__ . '/ControlAccesos.php';
require_once __DIR__ . '/Tablero.php';
require_once __DIR__ . '/Personal.php';
require_once __DIR__ . '/Asistencia.php';
require_once __DIR__ . '/Diagnostico.php';
require_once __DIR__ . '/Drive.php';
require_once __DIR__ . '/SharePoint.php';
require_once __DIR__ . '/EnlaceSupervisor.php';
require_once __DIR__ . '/VistaPrevia.php';
require_once __DIR__ . '/RegistroAvba.php';
require_once __DIR__ . '/Pagos.php';
require_once __DIR__ . '/Correo.php';
require_once __DIR__ . '/CarnetsPdf.php';
require_once __DIR__ . '/ReportesMedico.php';
require_once __DIR__ . '/ReportesInduccion.php';
require_once __DIR__ . '/Gemini.php';
require_once __DIR__ . '/Documental.php';
require_once __DIR__ . '/Vencimientos.php';
require_once __DIR__ . '/BaseEmpresas.php';
require_once __DIR__ . '/AreaAccesos.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header_remove('X-Powered-By');
// Sin encabezados CORS a propósito: las pantallas y la app (que abre el sitio
// con server.url) llaman desde el mismo dominio.

$metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($metodo === 'OPTIONS') { http_response_code(204); exit; }
Planta::exigirCompleta();                              // sin sus reglas no contesta (503): nunca trabaja con las de otra planta

// ── Petición ──────────────────────────────────────────────
$cuerpo = [];
if ($metodo === 'POST') {
    $crudo = file_get_contents('php://input');
    if ($crudo !== '' && $crudo !== false && stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== false) {
        $cuerpo = json_decode($crudo, true);
        if (!is_array($cuerpo)) respuesta(['status' => 'error', 'message' => 'Petición no válida.'], 400);
    } elseif (!empty($_POST)) {
        $cuerpo = $_POST;                               // multipart: registro con foto
    }
}
$accion = (string)($metodo === 'GET' ? ($_GET['action'] ?? '') : ($cuerpo['action'] ?? ''));
$datos  = $metodo === 'GET' ? $_GET : (is_array($cuerpo['payload'] ?? null) ? $cuerpo['payload'] : $cuerpo);
$token  = tokenDePeticion();

try {
    $pdo  = Database::conexion();
    $auth = new Auth($pdo);

    // ── Sin sesión ────────────────────────────────────────
    switch ($accion) {
        case 'LOGIN':
            if ($metodo !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
            respuesta($auth->login($datos));
        case 'INSTALAR_ESTADO':
            respuesta($auth->estadoInstalacion() + ['planta_publica' => Planta::nombrePublico()]);      // el inicio de sesión dice qué planta es (cuidado 61)
        case 'INSTALAR':
            if ($metodo !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
            respuesta($auth->instalar($datos));
        case 'LOGOUT':
            // En la vista previa de los perfiles (js/vista-previa.js), «Salir» de la cuenta que se está viendo no cierra la sesión
            // de Administración AVBA (la página ya no lo manda; esto es por si acaso)
            if (trim((string)($_SERVER['HTTP_X_VISTA_PREVIA'] ?? '')) !== '') respuesta(['status' => 'success', 'vista_previa' => true, 'message' => 'Vista previa: tu sesión sigue abierta.']);
            respuesta($auth->cerrarSesion($token));
        case 'APP_ANUNCIADA':
            // La versión de la app que ya se anunció (regla appMinima de api/accesos-tarjeta.json): la app la pregunta cada
            // rato para avisar que hay que actualizar, en cualquier pantalla y con cualquier cuenta (o sin sesión). Sólo el número.
            // Cada app le pregunta a SU planta: la de ATC, appMinima; la propia de otra planta (app=cdu), appMinimaCdu en la suya. Por
            // la app de otra planta aquí no se contesta un número (0: nada anunciado).
            $r = ControlAccesos::reglasTarjeta()['reglas'] ?? [];
            $app = strtolower((string)($datos['app'] ?? '')) ?: 'atc';
            $regla = $app === 'atc' ? 'appMinima' : 'appMinima' . ucfirst($app);
            $suya = $app === 'atc' || $app === Planta::clave();
            respuesta(['status' => 'success', 'app' => $suya ? $app : 'atc', 'version' => $suya && is_array($r) ? (int)($r[$regla] ?? 0) : 0]);
        case 'DRIVE_COPIA':
            // La copia de la base del personal que manda cada hora el script de Google (sólo lee el archivo del cliente en
            // Drive): sin sesión, con la clave de la copia automática que da Administración AVBA (api/Drive.php).
            if ($metodo !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
            $r = (new CopiaDrive($pdo))->recibir($datos, $_FILES['archivo'] ?? []);
            respuesta($r, ($r['codigo'] ?? '') === 'CLAVE' ? 403 : 200);
        case 'BASE_HOJA':
            // (TMZ, cuidado 54) La hoja de la base por empresa, que manda el script que vive en ella: sin sesión, con su clave
            if ($metodo !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
            if (!BaseEmpresas::disponible()) respuesta(['status' => 'error', 'message' => 'Esta planta no tiene la base por empresa.'], 404);
            $r = (new BaseEmpresas($pdo))->hoja($datos);
            respuesta($r, ($r['codigo'] ?? '') === 'CLAVE' ? 403 : 200);
    }

    // ── El enlace especial de los supervisores (sólo la planta con supervisores: CDU; api/EnlaceSupervisor.php) ──
    // Pedido del usuario: «Para los supervisores no será necesario iniciar sesión, solo debe ser una URL especial». Sin cuenta,
    // con la clave del enlace en el encabezado X-Enlace: sólo su copia de los cursos, las reglas del lector de QR y sus incidencias
    // (levantar una y quitar la que anotó por error: api/IncidenciasSupervisor.php).
    $enlace = EnlaceSupervisor::dePeticion();
    if ($enlace !== '' && in_array($accion, EnlaceSupervisor::ACCIONES, true)) {
        if (!EnlaceSupervisor::valida($pdo, $enlace)) {
            usleep(300000);                                                // frena a quien quiera adivinar la clave
            respuesta(['status' => 'error', 'codigo' => 'ENLACE', 'message' => 'Este enlace ya no sirve: Administración AVBA lo cambió o lo desactivó. Pídele el enlace nuevo.'], 401);
        }
        if ($accion === 'CURSOS_CAJA') respuesta((new Personal($pdo))->cursosCaja($datos));
        if ($accion === 'CURSOS_PERSONA') respuesta((new Personal($pdo))->cursosPersona($datos));    // con internet, los de la persona al momento
        if ($accion === 'SUP_INCIDENCIA' || $accion === 'SUP_INCIDENCIA_QUITAR') {
            if ($metodo !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
            $quien = ['usuario' => '', 'nombre' => '', 'enlace' => true];       // sin cuenta: el nombre lo escribe el supervisor
            $is = new IncidenciasSupervisor($pdo);
            respuesta($accion === 'SUP_INCIDENCIA' ? $is->registrar($datos, $_FILES['foto'] ?? [], $quien) : $is->quitar($datos, $quien, false));
        }
        respuesta(ControlAccesos::reglasTarjeta());
    }

    // ── El registro del personal de AVBA por enlace (sólo la planta con su QR propio: CDU; api/RegistroAvba.php, cuidado 32) ──
    // Pedido del usuario: «un apartado donde yo le pueda compartir este link al personal de AVBA y ellos llenen sus datos». Sin
    // cuenta, con la clave del enlace en el encabezado X-Registro: sólo saber que el enlace sirve (REG_FORM) y mandar un registro
    // (REG_ENVIAR). Cómo va (REG_ESTADO) se pregunta con la clave que guardó el teléfono que lo mandó (sin el enlace: sirve aunque
    // Nómina lo haya cambiado). Nada de esto da acceso a la caseta: cada registro lo revisa y lo aprueba Nómina.
    if ($accion === 'REG_ESTADO') {
        if ($metodo !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
        respuesta((new RegistroAvba($pdo))->estado($datos));
    }
    if (in_array($accion, RegistroAvba::ACCIONES_ENLACE, true)) {
        if (!RegistroAvba::disponible()) respuesta(RegistroAvba::noDisponible());
        if (!RegistroAvba::valida($pdo, RegistroAvba::dePeticion())) {
            usleep(300000);                                                // frena a quien quiera adivinar la clave
            respuesta(['status' => 'error', 'codigo' => 'ENLACE', 'message' => 'Este enlace ya no sirve: Nómina de AVBA lo cambió o lo desactivó. Pídele el enlace nuevo.'], 401);
        }
        $rg = new RegistroAvba($pdo);
        if ($accion === 'REG_FORM') respuesta($rg->form());
        if ($metodo !== 'POST') respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
        $r = $rg->enviar($datos, $_FILES['frente'] ?? [], $_FILES['reverso'] ?? []);
        $http = (int)($r['http'] ?? 200); unset($r['http']);
        respuesta($r, $http);
    }

    // ── Con sesión ────────────────────────────────────────
    // Lo que el teléfono guardó sin señal llega con la llave de subida de la cuenta que lo capturó
    // (Auth::usuarioDeLlave): se sube a nombre de esa cuenta aunque su sesión se haya cerrado o
    // vencido, o aunque ahora haya entrado otra. La llave sólo sirve para estas acciones.
    $llave = (string)($datos['llave_envio'] ?? '');
    if ($llave !== '' && in_array($accion, ['ACCESO_REGISTRAR', 'ACCESO_INCIDENCIA', 'ACCESO_OBSERVACION', 'OBSERVACION_REVISAR', 'ACCESO_TEMPORAL', 'PERMISO_AGREGAR', 'PERSONA_FOTO', 'ACCESOS_EXISTEN', 'MEDICO_REGISTRAR', 'MEDICO_EXISTEN', 'ASIS_MARCAR',
                                        'MED_REPORTE_ENVIAR', 'MED_REPORTE_ARCHIVO', 'IND_REPORTE_ENVIAR', 'IND_REPORTE_ARCHIVO'], true)) {
        $usr = Auth::usuarioDeLlave($pdo, $llave);
        // La copia de una cuenta de otra planta: su llave sirve mientras su planta la deje ver ésta. Si allá sólo cambió su contraseña o
        // su perfil, sus sesiones se cierran pero la cuenta sigue activa: lo que guardó sin señal entra igual (si no, se perdería)
        if ($usr && in_array((string)$usr['rol'], CuentasPlantas::ROLES, true) && !CuentasPlantas::sigueValiendo($pdo, $usr)) $usr = Auth::usuarioDeLlave($pdo, $llave);
        if (!$usr) respuesta(['status' => 'error', 'codigo' => 'LLAVE', 'message' => 'No se pudo identificar la cuenta que capturó este registro (la llave venció o la cuenta se desactivó).'], 401);
        $usr['por_llave'] = true;
        $token = '';
    } else {
        $usr = validarToken($pdo, $token);
        // La cuenta de OTRA planta que también ve ésta (su copia aquí: api/CuentasPlantas.php): cada tanto se le pregunta a su planta
        // si todavía puede verla, si sigue activa y si su contraseña es la misma; si no, su sesión de aquí se cierra
        if ($usr && in_array((string)$usr['rol'], CuentasPlantas::ROLES, true) && !CuentasPlantas::sigueValiendo($pdo, $usr)) $usr = null;
    }
    if (!$usr) respuesta(['status' => 'error', 'codigo' => 'SIN_SESION', 'message' => 'Tu sesión venció. Vuelve a iniciar sesión.'], 401);
    $usr['token'] = $token;
    Vencimientos::alTerminar($pdo, $accion);                              // (cuidado 70) una vez al día, el correo de lo que está por vencer
    Documental::alTerminar($pdo, $accion);                                // (cuidado 72) después de publicar, lo que la tableta sabe de cada quien se decide otra vez
    if (CuentasCaseta::es($pdo, $usr)) $usr['caseta'] = true;             // (TMZ, cuidado 58) el administrador de la planta que también es la caseta
    // Crear o cambiar cuentas, invitar, dar un enlace o una clave (sirven sin cuenta) o agregar un correo: si la cuenta es de otra planta,
    // se confirma con ella en ese momento
    if (preg_match('/^(CUENTA_(CREAR|EDITAR)|ASIS_CUENTA_(CREAR|EDITAR)|DOC_(CUENTA_(CREAR|EDITAR)|EMPRESA_GUARDAR|INVITAR|INVITACION_REENVIAR|IA_GUARDAR)|(SUP|REG)_ENLACE(_NUEVO)?|DRIVE_CLAVE|BASE_HOJA_CLAVE|SP_ENLACE_GUARDAR|CORREO_DESTINO_GUARDAR)$/', $accion)
        && ($vale = CuentasPlantas::confirmaAhora($pdo, $usr)) !== true) {
        if ($vale === false) respuesta(['status' => 'error', 'codigo' => 'SIN_SESION', 'message' => 'Tu sesión venció. Vuelve a iniciar sesión.'], 401);
        respuesta(['status' => 'error', 'message' => 'No se pudo confirmar tu cuenta con la planta ' . CuentasPlantas::nombreDe(CuentasPlantas::suPlanta($pdo, $usr)['clave'] ?? 'atc') . ' (su base no respondió): inténtalo en un momento.'], 503);
    }
    if (!ControlAccesos::permitido($usr)) respuesta(['status' => 'error', 'message' => 'Tu cuenta no tiene un perfil válido.'], 403);
    // Vista previa: quien administra ve la pantalla como otra cuenta (sólo consultas). Desde aquí todo responde como esa cuenta,
    // con sus mismas reglas. En la planta con la vista previa de los perfiles (CDU), Administración AVBA puede ver cualquier cuenta
    // o la de ejemplo de un perfil (VistaPrevia; perfiles.html y js/vista-previa.js, que manda «como» en el encabezado
    // X-Vista-Previa); si no, la del control de asistencia (Asistencia::vistaPrevia: sus cuentas de asistencia), como siempre.
    $como = trim((string)($datos['como'] ?? ''));
    if ($como === '' || $como === '0') $como = trim((string)($_SERVER['HTTP_X_VISTA_PREVIA'] ?? ''));
    if ($como !== '' && $como !== '0') {
        $vp = VistaPrevia::puede($usr) ? VistaPrevia::como($pdo, $usr, $como, $accion, $datos) : Asistencia::vistaPrevia($pdo, $usr, (int)$como, $accion);
        if (isset($vp['error'])) respuesta(['status' => 'error', 'codigo' => 'VISTA_PREVIA', 'message' => $vp['error']], 403);
        $usr = $vp['usr'];
    }

    // CDU (regla modoEquipo, api/plantas/cdu.json): cómo registra cada tableta lo decide el guardia en la caseta (pedido del
    // usuario: «Esta opción se deberá poder cambiar aún cuando ya se inició sesión, eso lo decide el guardia»). Cada lectura trae
    // cómo estaba su tableta (modo_equipo) y eso manda sobre el modo de la cuenta: la de una tableta «Siempre ENTRADA/SALIDA»
    // cuenta como la de un equipo fijo (turno del reloj y sólo de su tipo: MODO_FIJO) y la de una «Normal», como la de cualquier
    // guardia. Sin modo_equipo (una página anterior, lo que ya estaba en la cola), Normal: en CDU la cuenta ya no dice cómo registra
    // (pedido del usuario: «que ya no pida el cómo registra, que sea decisión del guardia desde su perfil»; una cuenta de antes que
    // lo tenía ya no cuenta aquí). En ATC, como siempre: el modo de la cuenta.
    if ($accion === 'ACCESO_REGISTRAR' && ControlAccesos::esCaseta($usr) && Planta::modoEquipo()) {
        $m = strtoupper(trim((string)($datos['modo_equipo'] ?? '')));
        $usr['modo'] = isset(ControlAccesos::MODOS[$m]) ? $m : '';
        // TMZ (regla entradaSalidaAuto): la tableta en «ENTRADA Y SALIDA» registra los dos tipos y, como un equipo fijo, trabaja día y
        // noche: con el turno del reloj, no con el del guardia que la abrió
        if ($m === 'A' && Planta::entradaSalidaAuto()) $usr['turno'] = '';
    }

    // El guardia de caseta sólo registra: todo lo demás se rechaza aquí, sin
    // depender de que cada acción revise el perfil por su cuenta.
    if (ControlAccesos::esCaseta($usr) && !in_array($accion, [
            'SESION', 'CAMBIAR_MI_CONTRASENA',
            'VERIFICAR_MI_CONTRASENA',                             // CDU: para quitar «Siempre ENTRADA/SALIDA» de la tableta
            'ACCESO_REGISTRAR', 'LISTAR_ACCESOS', 'LISTAR_ACCESOS_LUGARES', 'ACCESO_ELIMINAR', 'ACCESOS_COPIA',
            'ACCESO_INCIDENCIA', 'INCIDENCIA_ELIMINAR',
            'ACCESO_OBSERVACION', 'OBSERVACION_REVISAR', 'OBSERVACION_ELIMINAR', 'REVISION_ELIMINAR',
            'ACCESO_TEMPORAL', 'TEMPORAL_ELIMINAR',
            'ACCESOS_EXISTEN', 'ACCESOS_MI_PUNTO', 'ACCESOS_TARJETA_REGLAS', 'ACCESOS_ALERTAS_16H', 'LLAVE_ENVIO',
            'PADRON_CAJA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR',
            'PERMISO_VIGENCIA',                                    // ATC y CDU (regla permisosEditables): cambiar la vigencia
            'PERSONA_FOTO',                                        // la fotografía de la persona, la primera vez que pasa su credencial
            'PERSONA_FOTO_QUITAR',                                 // …y quitarla para tomarle otra («Buscar persona»: «Cambiar la fotografía»)
            'VETO_AGREGAR', 'VETO_QUITAR',                         // CDU: vetar desde «Buscar persona» (y quitar los vetos que él puso)
            'ACCESOS_PERSONA',                                     // «Buscar persona»: sus entradas y salidas, cuánto lleva dentro o fuera
            'PERSONA_EN_LINEA',                                    // CDU, con internet: lo de la persona que se leyó, de la base de datos
            'DOCOF_LIGAR', 'DOCOF_BUSCAR', 'DOCOF_QUITAR',         // TMZ: entrar con la INE, la licencia o el pasaporte
            'CASETA_APTO',                                         // TMZ (regla guardiaAutoriza, cuidado 57): autorizar o negar la entrada de alguien
            'APP_DIAGNOSTICO',                                     // lo que la app anotó cuando la pantalla se trabó
            'CORREO_DESTINOS', 'INC_CORREO', 'INC_CORREO_ESTADO',  // mandar por correo las incidencias del turno (api/Correo.php)
        ], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo puede registrar entradas y salidas.'], 403);
    }
    // El servicio médico sólo toma la tensión arterial (con la copia de la base y las reglas del lector)
    if (Medico::esMedico($usr) && !in_array($accion, [
            'SESION', 'CAMBIAR_MI_CONTRASENA', 'PADRON_CAJA', 'ACCESOS_TARJETA_REGLAS', 'LLAVE_ENVIO',
            'MEDICO_REGISTRAR', 'MEDICO_EXISTEN', 'MEDICO_LISTAR', 'MEDICO_PERSONA', 'MEDICO_REGLAS', 'APP_DIAGNOSTICO',
            'PERSONA_EN_LINEA',                                    // CDU, con internet: el nombre y la compañía de la base de datos
            'MED_REPORTE_ENVIAR', 'MED_REPORTE_ARCHIVO', 'MED_REPORTES', 'MED_REPORTE_QUITAR',   // el reporte del turno (api/ReportesMedico.php)
        ], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo registra tomas del servicio médico.'], 403);
    }
    // Control de asistencia AVBA: quien pasa lista sólo marca asistió / no asistió en sus plantas;
    // quien administra, además plantas, colaboradores, cuentas de pase de lista, las llegadas por turno y el resumen de la semana.
    // Nada del control de accesos para ninguno de los dos.
    $asisLista = ['SESION', 'CAMBIAR_MI_CONTRASENA', 'LLAVE_ENVIO', 'ASIS_INICIO', 'ASIS_LISTA', 'ASIS_MARCAR', 'APP_DIAGNOSTICO'];
    if (Asistencia::esLista($usr) && !in_array($accion, $asisLista, true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo pasa lista de asistencia.'], 403);
    }
    if (Asistencia::esNomina($usr) && !in_array($accion, array_merge($asisLista, [
            'ASIS_PLANTAS', 'ASIS_PLANTA_GUARDAR', 'ASIS_COLABORADORES', 'ASIS_COLABORADOR_GUARDAR', 'ASIS_IMPORTAR',
            'ASIS_CREDENCIALES', 'ASIS_CREDENCIALES_GUARDAR', 'ASIS_CREDENCIAL_NUEVA', 'ASIS_CARNETS_APAGAR',
            'ASIS_CUENTAS', 'ASIS_CUENTA_CREAR', 'ASIS_CUENTA_EDITAR', 'ASIS_SEMANA', 'ASIS_SEMANA_EXCEL', 'ASIS_TURNOS',
            'ASIS_PLANTILLA', 'ASIS_SEMANA_CARGAR',          // la plantilla de la semana en Excel: descargarla y cargarla llena
            'ASIS_APOYO_GUARDAR',                            // el apoyo por día laborado a los foráneos
            'ASIS_PAGOS', 'ASIS_SUELDO_GUARDAR', 'ASIS_PAGO_REGISTRAR', 'ASIS_PAGO_QUITAR',   // los pagos de nómina (api/Pagos.php)
            'ASIS_PAGOS_EXCEL',                              // el reporte semanal de asistencias y pagos, por turno
            'ASIS_CUENTA_PAGO', 'ASIS_CUENTA_PAGO_GUARDAR',  // los datos de pago de cada persona (tarjeta, CLABE o cuenta)
            'QR_ETIQUETAS',                      // sólo los QR de su personal (Personal::etiquetasQr): en CDU les da su credencial
            'CARNETS_AVBA',                      // (CDU) los carnets del personal de AVBA para enmicar (Asistencia::carnets)
        ], RegistroAvba::ACCIONES), true)) {     // (CDU) los registros del personal de AVBA por enlace: el enlace, revisar, aprobar
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo maneja el control de asistencia.'], 403);
    }
    // El cliente sólo consulta el tablero y descarga sus reportes (también los del servicio médico)
    if (ControlAccesos::esCliente($usr) && !in_array($accion, [
            'SESION', 'CAMBIAR_MI_CONTRASENA', 'TABLERO', 'TABLERO_EXCEL', 'TABLERO_PDF', 'TABLERO_INC_PDF', 'MEDICO_TABLERO', 'MEDICO_EXCEL', 'MEDICO_PDF', 'APP_DIAGNOSTICO',
            'DESCANSOS_LISTAR', 'DESCANSO_AGREGAR', 'DESCANSO_QUITAR',   // (ATC) sólo con la casilla «Puede programar descansos» (Descansos::puede)
        ], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo consulta el tablero y sus reportes.'], 403);
    }
    // El personal de AVBA sólo consulta el tablero de entradas y salidas de su gente (Tablero::soloPersonal lo filtra):
    // ni el servicio médico ni nada de las demás empresas
    if (ControlAccesos::esPersonalAvba($usr) && !in_array($accion, ['SESION', 'CAMBIAR_MI_CONTRASENA', 'TABLERO', 'TABLERO_EXCEL', 'TABLERO_PDF', 'TABLERO_INC_PDF', 'APP_DIAGNOSTICO'], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo consulta las entradas y salidas del personal de AVBA.'], 403);
    }
    // El supervisor (perfil de la planta que lo tiene: CDU) sólo consulta los cursos DC-3 de cada persona: su copia de la base
    // (CURSOS_CAJA: nombre, empresa y cursos; sin permisos ni la salud) y las reglas del lector de QR, y levanta incidencias
    // (SUP_INCIDENCIA; api/IncidenciasSupervisor.php). No registra entradas ni salidas.
    if (ControlAccesos::esSupervisor($usr) && !in_array($accion, ['SESION', 'CAMBIAR_MI_CONTRASENA', 'ACCESOS_TARJETA_REGLAS', 'CURSOS_CAJA', 'CURSOS_PERSONA', 'APP_DIAGNOSTICO',
                                                                   'SUP_INCIDENCIA', 'SUP_INCIDENCIA_QUITAR'], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo consulta los cursos de cada persona y levanta incidencias.'], 403);
    }
    // El auxiliar (perfil de la planta que lo tiene: CDU) sólo sube el Excel de la base del personal (cargar-base.html): el enlace de
    // SharePoint y «Cargar Excel» con su revisión. No ve la lista del personal, la caseta, el tablero ni la copia de Drive (en la revisión sí: nombres, empresas y su color) (pedido del usuario:
    // «necesito poder crear un usuario que sea auxiliar, es decir, ese usuario solo podrá entrar a la pestaña para subir el Excel»).
    // Algunas acciones (PADRON_CAJA…) no revisan el perfil: esta lista es lo que lo protege.
    // También imprime los carnets de ingreso (carnets.html, CARNETS_INGRESO; pedido del usuario, 14/12/2026: «También desde el perfil auxiliar»)
    // y da permisos de dispositivos electrónicos (PERMISOS_PERSONA, PERMISO_AGREGAR, PERMISO_QUITAR —los suyos, en sus primeras horas— y
    // PERMISOS_IMPORTAR; pedido del usuario, 16/12/2026: «el perfil de auxiliar deberá poder asignar permisos de dispositivos electrónicos»;
    // Personal::auxiliarPermisos y fueraDeAuxiliar: ni herramientas ni mochilas, sólo a quien está en la base). PERMISO_VIGENCIA, no.
    if (ControlAccesos::esAuxiliar($usr) && !in_array($accion, ['SESION', 'CAMBIAR_MI_CONTRASENA', 'SP_ENLACE', 'SP_ENLACE_GUARDAR', 'PADRON_IMPORTAR', 'APP_DIAGNOSTICO',
                                                                 'CARNETS_INGRESO', 'CARNETS_PDF', 'CARNETS_CORREO', 'CORREO_DESTINOS',
                                                                 'PERMISOS_PERSONA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR', 'PERMISOS_IMPORTAR'], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo carga el Excel de la base del personal, imprime los carnets y da permisos de dispositivos electrónicos.'], 403);
    }
    // Permisos de dispositivos electrónicos (en las dos plantas; dispositivos.html). Pedido del usuario (17/12/2026): «Necesito crear otro
    // tipo de usuario para ATC. Esta persona solo podrá dar de alta o de baja dispositivos electrónicos. Realizar una búsqueda. Y de ahí
    // asignar los permisos o quitarlos». Sólo busca a una persona (PERMISOS_PERSONA), le da un permiso de celular, computadora o tablet,
    // radio u otro dispositivo electrónico (PERMISO_AGREGAR) y le quita uno de ésos (PERMISO_QUITAR): Personal::dispositivosPermisos.
    // Ni la caseta, ni la base, ni el tablero, ni cambiar vigencias ni la lista de Excel; tampoco recibe llave de subida.
    if (ControlAccesos::esDispositivos($usr) && !in_array($accion, ['SESION', 'CAMBIAR_MI_CONTRASENA', 'APP_DIAGNOSTICO',
                                                                     'PERMISOS_PERSONA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR'], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo da y quita permisos de dispositivos electrónicos.'], 403);
    }
    // El encargado de las inducciones (en las dos plantas; inducciones.html, cuidado 49). Pedido del usuario (19/12/2026): «Vamos a
    // habilitar un perfil para inducciones… el encargado de dar los cursos de inducción, va a anotar el número de inducciones y va a
    // tomar la evidencia fotográfica de las listas». Sólo manda su reporte (api/ReportesInduccion.php) y ve los suyos; con la llave de
    // subida, lo que se quedó en su teléfono sin señal sube a su nombre.
    if (ReportesInduccion::esInduccion($usr) && !in_array($accion, ['SESION', 'CAMBIAR_MI_CONTRASENA', 'LLAVE_ENVIO', 'APP_DIAGNOSTICO',
                                                                     'IND_REPORTE_ENVIAR', 'IND_REPORTE_ARCHIVO', 'IND_REPORTES', 'IND_REPORTE_QUITAR'], true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo manda el reporte de las inducciones.'], 403);
    }
    // El control documental (sólo la planta que lo tiene: TMZ; api/Documental.php, cuidado 51). La cuenta de cada empresa (PROVEEDOR,
    // proveedor.html) sólo ve lo suyo: su personal y sus documentos, y los sube; la revisión documental de AVBA (REVISOR, documental.html)
    // sólo revisa, ve las empresas y su personal y sube por ellas. Ninguna de las dos recibe llave de subida.
    // (fase 2) Los dos imprimen carnets de ingreso (CARNETS_INGRESO: el proveedor, sólo los de su empresa)
    if (Documental::esProveedor($usr) && !in_array($accion, array_merge(['SESION', 'CAMBIAR_MI_CONTRASENA', 'APP_DIAGNOSTICO', 'CARNETS_INGRESO'], Documental::ACCIONES_PROVEEDOR), true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo sube los documentos de su empresa y de su personal.'], 403);
    }
    // (cuidado 66) La primera vez, la empresa acepta el aviso de privacidad: antes no ve ni sube nada
    if (Documental::esProveedor($usr) && !in_array($accion, ['SESION', 'CAMBIAR_MI_CONTRASENA', 'APP_DIAGNOSTICO', 'DOC_PRIVACIDAD'], true) && (new Privacidad($pdo))->falta($usr)) {
        respuesta(['status' => 'error', 'codigo' => 'AVISO_PRIVACIDAD', 'message' => 'Antes de seguir, lee y acepta el aviso de privacidad.', 'planta_publica' => Planta::nombrePublico()], $accion === 'DOC_MIO' ? 200 : 403);      // el portal pregunta con DOC_MIO: no es un error, es su primera vez
    }
    if (Documental::esRevisor($usr) && !in_array($accion, array_merge(['SESION', 'CAMBIAR_MI_CONTRASENA', 'APP_DIAGNOSTICO', 'CARNETS_INGRESO'], Documental::ACCIONES_REVISOR), true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo hace la revisión documental.'], 403);
    }
    // (LAL, cuidado 67) El servicio médico de Quantum sólo valida los documentos médicos: su fila, los que ya validó y la lectura de cada uno (documental.html). Tampoco recibe llave de subida
    if (DocMedicos::es($usr) && !in_array($accion, array_merge(['SESION', 'CAMBIAR_MI_CONTRASENA', 'APP_DIAGNOSTICO'], DocMedicos::ACCIONES), true)) {
        respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo valida los documentos médicos.'], 403);
    }

    // Lo que cambia algo va por POST (un enlace no puede borrar ni dar salidas)
    $soloPost = ['CAMBIAR_MI_CONTRASENA', 'VERIFICAR_MI_CONTRASENA', 'CUENTA_CREAR', 'CUENTA_EDITAR', 'ACCESO_REGISTRAR', 'ACCESO_ELIMINAR',
                 'ACCESO_INCIDENCIA', 'INCIDENCIA_ELIMINAR', 'ACCESO_OBSERVACION', 'OBSERVACION_REVISAR', 'OBSERVACION_ELIMINAR', 'REVISION_ELIMINAR',
                 'ACCESO_TEMPORAL', 'TEMPORAL_ELIMINAR', 'ACCESOS_PDF', 'ACCESOS_PDF_DATOS', 'ACCESOS_DAR_SALIDA', 'ACCESOS_FOTOS_BORRAR', 'TABLERO_EXCEL', 'TABLERO_PDF', 'TABLERO_INC_PDF',
                 'PADRON_GUARDAR', 'PADRON_ELIMINAR', 'PADRON_IMPORTAR', 'PERMISOS_IMPORTAR', 'PADRON_EXCEL', 'PERMISO_AGREGAR', 'PERMISO_QUITAR', 'PERMISO_VIGENCIA',
                 'DRIVE_CLAVE', 'DRIVE_PAUSA', 'SP_ENLACE_GUARDAR', 'SUP_ENLACE_NUEVO', 'SUP_ENLACE_QUITAR', 'SUP_INCIDENCIA', 'SUP_INCIDENCIA_QUITAR',
                 'PERSONA_FOTO', 'PERSONA_FOTO_QUITAR', 'VETO_AGREGAR', 'VETO_QUITAR',
                 'OMITIR', 'OMITIDO_QUITAR', 'MEDICO_REGISTRAR', 'MEDICO_EXCEL', 'MEDICO_PDF',
                 'MED_REPORTE_ENVIAR', 'MED_REPORTE_ARCHIVO', 'MED_REPORTE_QUITAR', 'IND_REPORTE_ENVIAR', 'IND_REPORTE_ARCHIVO', 'IND_REPORTE_QUITAR',
                 'REG_ENLACE_NUEVO', 'REG_ENLACE_QUITAR', 'REG_APROBAR', 'REG_RECHAZAR',
                 'ASIS_MARCAR', 'ASIS_PLANTA_GUARDAR', 'ASIS_COLABORADOR_GUARDAR', 'ASIS_IMPORTAR', 'ASIS_CREDENCIALES_GUARDAR', 'ASIS_CREDENCIAL_NUEVA', 'ASIS_CARNETS_APAGAR', 'ASIS_CUENTA_CREAR', 'ASIS_CUENTA_EDITAR', 'ASIS_SEMANA_EXCEL',
                 'ASIS_PLANTILLA', 'ASIS_SEMANA_CARGAR', 'ASIS_APOYO_GUARDAR', 'ASIS_SUELDO_GUARDAR', 'ASIS_PAGO_REGISTRAR', 'ASIS_PAGO_QUITAR', 'ASIS_PAGOS_EXCEL', 'ASIS_CUENTA_PAGO_GUARDAR', 'APP_DIAGNOSTICO',
                 'DESCANSO_AGREGAR', 'DESCANSO_QUITAR', 'DOCOF_LIGAR', 'DOCOF_BUSCAR', 'DOCOF_QUITAR',
                 'CORREO_DESTINO_GUARDAR', 'CORREO_DESTINO_QUITAR', 'CORREO_PRUEBA', 'INC_CORREO', 'CARNETS_CORREO', 'CARNETS_PDF',
                 'BASE_EMPRESAS_CARGAR', 'BASE_EMPRESAS_ENVIAR', 'BASE_EMPRESA_GUARDAR', 'BASE_EMPRESA_QUITAR', 'BASE_PERSONA_GUARDAR', 'BASE_PERSONA_APTO', 'BASE_PERSONA_QUITAR',
                 'BASE_HOJA_CLAVE', 'BASE_HOJA_FORZAR', 'CASETA_APTO'];
    $soloPost = array_merge($soloPost, Documental::SOLO_POST, AreaAccesos::SOLO_POST);
    if ($metodo !== 'POST' && in_array($accion, $soloPost, true)) respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);

    $esAdmin = ($usr['rol'] ?? '') === 'ADMIN';
    // Sólo en las pruebas (MODO_PRUEBAS): un error a propósito en una acción, para probar qué ve cada cuenta y qué queda en el diagnóstico
    if (defined('MODO_PRUEBAS') && MODO_PRUEBAS && ($_SERVER['HTTP_X_PRUEBA_EXCEPCION'] ?? '') === $accion)
        throw new RuntimeException('Error de prueba en ' . $accion . ' (SQLSTATE[23000]: Duplicate entry \'00001\' for key \'uk_clave\')');
    $ca = new ControlAccesos($pdo);
    switch ($accion) {
        // ── Sesión y cuentas ──
        case 'SESION':
            // A quien administra la base se le dice cuántas personas tiene: vacía, todos los nombres faltan (menú y accesos)
            // Administración AVBA en la planta con la vista previa de los perfiles (CDU): su menú ofrece «Ver como otro perfil»
            respuesta(['status' => 'success', 'usuario' => $usr['usuario'], 'nombre' => $usr['nombre'], 'rol' => $usr['rol'],
                       'turno' => ControlAccesos::turnoCuenta($usr), 'modo' => ControlAccesos::modoCuenta($usr),
                       'nombre_rol' => Auth::NOMBRES_ROL[$usr['rol']] ?? $usr['rol']]
                      + (Personal::puedeAdministrar($usr) ? ['base_personal' => Personal::cuantos($pdo)] : [])
                      + (VistaPrevia::puede($usr) ? ['vista_perfiles' => true] : [])
                      // (ATC) quien programa descansos (Administración y el cliente con la casilla): su menú y su tablero lo ofrecen
                      + (Descansos::puede($pdo, $usr) ? ['descansos' => true] : [])
                      // (CDU) el auxiliar: lo que su página (cargar-base.html) necesita saber antes de la primera revisión
                      + (ControlAccesos::esAuxiliar($usr) ? ['carga' => ['ids_automaticos' => Planta::ids()['automaticos'], 'sharepoint' => Planta::sharepoint()]] : [])
                      // (TMZ) El control documental: Administración AVBA lo ve en su menú (la revisión y el proveedor entran directo a su página)
                      + (Documental::disponible() && in_array((string)$usr['rol'], ['ADMIN', Documental::REVISOR, DocMedicos::ROL], true) ? ['documental' => true] : [])
                      + (Documental::disponible() && (string)$usr['rol'] === 'ADMIN' && empty($usr['vista_previa']) ? ['gemini_alerta' => Documental::alertaIa($pdo)] : [])   // su menú: si Gemini dejó de leer
                      + (empty($usr['vista_previa']) && AreaAccesos::puede($usr) ? ['area_pruebas' => true] : [])      // (LAL, cuidado 63) manda el acceso a la prueba
                      // (TMZ) …y el administrador de la planta: las empresas, su personal, sus documentos y las invitaciones (no la revisión)
                      + (Documental::disponible() && (string)$usr['rol'] === 'PLANTA' ? ['documental' => true, 'documental_invita' => true] : [])
                      // (TMZ) la base de personal por empresa (cuidado 54): Administración AVBA y el administrador de la planta
                      + (BaseEmpresas::puede($usr) ? ['base_empresas' => true] : [])
                      + (!empty($usr['caseta']) ? ['caseta' => true] : [])                       // (TMZ, cuidado 58) también registra: su menú empieza por la caseta
                      + (!empty($usr['vista_previa']) ? ['vista_previa' => true, 'ejemplo' => !empty($usr['ejemplo'])] : [])
                      // La cuenta que ve varias plantas: las otras (sus botones en el menú y el tablero) y, si su cuenta es de otra
                      // planta, cuál (ahí se cambia su contraseña). Administración, además, las instaladas: a cuál pasar una tableta
                      + (in_array((string)$usr['rol'], CuentasPlantas::ROLES, true) && empty($usr['vista_previa'])
                         ? ['plantas' => CuentasPlantas::deSesion($pdo, $usr), 'cuenta_de' => CuentasPlantas::suPlanta($pdo, $usr)]
                           + ((string)$usr['rol'] === 'ADMIN' ? ['plantas_instaladas' => CuentasPlantas::otras()] : []) : []));
        case 'CAMBIAR_MI_CONTRASENA':
            respuesta($auth->cambiarMiContrasena($datos, $usr));
        case 'VERIFICAR_MI_CONTRASENA':
            // CDU (regla modoEquipo): el guardia confirma que es él para quitar «Siempre ENTRADA/SALIDA» de la tableta (cualquiera
            // que pase por la tableta sola podría tocarla). Sólo con su sesión, no con la llave de subida
            if (!empty($usr['por_llave'])) respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
            if (!Planta::modoEquipo()) respuesta(['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' cómo registra cada equipo lo decide la cuenta (Cuentas).']);
            respuesta($auth->verificarMiContrasena($datos, $usr));
        case 'LLAVE_ENVIO':                 // un teléfono que inició sesión antes de que existiera la llave de subida
            if ($metodo !== 'POST' || !empty($usr['por_llave'])) respuesta(['status' => 'error', 'message' => 'Método no permitido.'], 405);
            if (ControlAccesos::esCliente($usr) || ControlAccesos::esPersonalAvba($usr) || ControlAccesos::esAuxiliar($usr) || ControlAccesos::esDispositivos($usr))
                respuesta(['status' => 'error', 'message' => 'Esta cuenta sólo consulta.'], 403);
            respuesta(['status' => 'success', 'llave_envio' => Auth::llaveNueva($pdo, (int)$usr['id'])]);
        // (TMZ) Los documentos oficiales con los que entra cada persona (api/DocumentoOficial.php, cuidado 53)
        case 'DOCOF_LIGAR':
        case 'DOCOF_BUSCAR':
        case 'DOCOF_QUITAR':
            if (!DocumentoOficial::disponible()) respuesta(['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no se entra con documentos oficiales.']);
            if (!DocumentoOficial::puede($usr)) respuesta(['status' => 'error', 'message' => 'Tu cuenta no liga documentos.'], 403);
            if ($accion === 'DOCOF_LIGAR') respuesta(DocumentoOficial::ligar($pdo, $datos, $usr));
            if ($accion === 'DOCOF_BUSCAR') respuesta(DocumentoOficial::buscar($pdo, $datos, $usr));
            respuesta(DocumentoOficial::quitar($pdo, $datos, $usr));
        // (ATC) Los descansos programados (api/Descansos.php, descansos.html): Administración AVBA y el cliente con la casilla
        // «Puede programar descansos». Ese día la caseta no deja entrar a esa persona
        case 'DESCANSOS_LISTAR':
        case 'DESCANSO_AGREGAR':
        case 'DESCANSO_QUITAR':
            if (!Descansos::disponible()) respuesta(['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no se programan descansos.']);
            if (!Descansos::puede($pdo, $usr)) respuesta(['status' => 'error', 'message' => 'Tu cuenta no programa descansos: pídeselo a Administración AVBA.'], 403);
            if ($accion === 'DESCANSOS_LISTAR') respuesta(Descansos::listar($pdo, $datos, $usr));
            if ($accion === 'DESCANSO_AGREGAR') respuesta(Descansos::agregar($pdo, $datos, $usr));
            respuesta(Descansos::quitar($pdo, $datos, $usr));
        case 'CUENTAS_LISTAR':
        case 'CUENTA_CREAR':
        case 'CUENTA_EDITAR':
            if (!$esAdmin) respuesta(['status' => 'error', 'message' => 'Sólo Administración AVBA maneja las cuentas.'], 403);
            if ($accion === 'CUENTAS_LISTAR') respuesta($auth->listar($usr));
            // (TMZ) La cuenta de una empresa del control documental se crea y se cambia allá: va ligada a su empresa (api/Documental.php)
            $esProv = strtoupper(trim((string)($datos['rol'] ?? ''))) === Documental::PROVEEDOR;
            if ($accion === 'CUENTA_EDITAR' && !$esProv) {
                $st = $pdo->prepare("SELECT rol FROM usuarios WHERE id = ?");
                $st->execute([(int)($datos['id'] ?? 0)]);
                $esProv = (string)$st->fetchColumn() === Documental::PROVEEDOR;
            }
            if ($esProv) respuesta(['status' => 'error', 'message' => 'Las cuentas de los proveedores se crean y se cambian en Control documental → Empresas (van ligadas a su empresa).']);
            if ($accion === 'CUENTA_CREAR') respuesta($auth->crear($datos, $usr));
            respuesta($auth->editar($datos, $usr));
        // La vista previa de los perfiles (api/VistaPrevia.php, perfiles.html): cada perfil de la planta con sus cuentas. Sólo
        // Administración AVBA y sólo en la planta que la tiene (CDU)
        case 'VISTA_PERFILES':
            if (!$esAdmin || !empty($usr['vista_previa'])) respuesta(['status' => 'error', 'message' => 'Sólo Administración AVBA ve el sistema como los demás perfiles.'], 403);
            if (!VistaPrevia::disponible()) respuesta(['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no está la vista previa de los perfiles.']);
            respuesta(VistaPrevia::lista($pdo));
        // El enlace especial de los supervisores (api/EnlaceSupervisor.php; tarjeta en Cuentas): verlo, crearlo o cambiarlo y
        // desactivarlo. Sólo Administración AVBA y sólo en la planta con supervisores (CDU)
        case 'SUP_ENLACE':
        case 'SUP_ENLACE_NUEVO':
        case 'SUP_ENLACE_QUITAR':
            if (!$esAdmin) respuesta(['status' => 'error', 'message' => 'Sólo Administración AVBA maneja el enlace de los supervisores.'], 403);
            if (!EnlaceSupervisor::disponible()) respuesta(['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no hay supervisores: el enlace no existe aquí.']);
            if ($accion === 'SUP_ENLACE_NUEVO') respuesta(EnlaceSupervisor::nuevo($pdo, $usr, $datos));
            if ($accion === 'SUP_ENLACE_QUITAR') respuesta(EnlaceSupervisor::quitar($pdo, $datos));
            respuesta(EnlaceSupervisor::estado($pdo, $datos));
        // Las incidencias que levanta el supervisor desde su pantalla (supervisor.html; api/IncidenciasSupervisor.php): con su cuenta
        // o la de Administración AVBA (con el enlace, arriba). Sólo en la planta con supervisores (CDU)
        case 'SUP_INCIDENCIA':
        case 'SUP_INCIDENCIA_QUITAR':
            if (!ControlAccesos::esSupervisor($usr) && !$esAdmin) respuesta(['status' => 'error', 'message' => 'Estas incidencias se levantan desde la pantalla del supervisor.'], 403);
            if (!IncidenciasSupervisor::disponible()) respuesta(['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' no hay supervisores.']);
            $quien = ['usuario' => (string)($usr['usuario'] ?? ''), 'nombre' => (string)(($usr['nombre'] ?? '') ?: ($usr['usuario'] ?? '')), 'enlace' => false];
            $is = new IncidenciasSupervisor($pdo);
            respuesta($accion === 'SUP_INCIDENCIA' ? $is->registrar($datos, $_FILES['foto'] ?? [], $quien) : $is->quitar($datos, $quien, $esAdmin));

        // ── Control de accesos (ControlAccesos.php) ──
        case 'ACCESO_REGISTRAR':       respuesta($ca->registrar($datos, $_FILES['foto'] ?? [], $usr));
        case 'LISTAR_ACCESOS':         respuesta($ca->listar($datos, $usr));
        case 'LISTAR_ACCESOS_LUGARES': respuesta($ca->lugares());
        case 'ACCESO_ELIMINAR':        respuesta($ca->eliminar((int)($datos['id'] ?? 0), $usr));
        // Botón INCIDENCIA de la caseta (alcoholímetro, conducta, problema con la persona)
        case 'ACCESO_INCIDENCIA':      respuesta($ca->registrarIncidencia($datos, $_FILES['foto'] ?? [], $usr));
        case 'INCIDENCIA_ELIMINAR':    respuesta($ca->eliminarIncidencia((int)($datos['id'] ?? 0), $usr));
        // Botón OBSERVACIÓN de la caseta (trae algo prohibido: se revisa a la salida) y su revisión (cumplió / no cumplió)
        case 'ACCESO_OBSERVACION':     respuesta((new Observaciones($pdo))->registrar($datos, $usr));
        case 'OBSERVACION_REVISAR':    respuesta((new Observaciones($pdo))->revisar($datos, $usr));
        case 'OBSERVACION_ELIMINAR':   respuesta((new Observaciones($pdo))->eliminar((int)($datos['id'] ?? 0), $usr));
        case 'REVISION_ELIMINAR':      respuesta((new Observaciones($pdo))->eliminarRevision((int)($datos['id'] ?? 0), $usr));
        // Botones INGRESO TEMPORAL y SALIDA TEMPORAL: credencial temporal («ATC-0100») y, al entrar, el nombre de la INE
        case 'ACCESO_TEMPORAL':        respuesta((new Temporales($pdo))->registrar($datos, $usr));
        case 'TEMPORAL_ELIMINAR':      respuesta((new Temporales($pdo))->eliminar((int)($datos['id'] ?? 0), $usr));
        case 'ACCESOS_EXISTEN':        respuesta($ca->existen((array)($datos['uids'] ?? [])));
        case 'ACCESOS_MI_PUNTO':       respuesta($ca->miPunto($datos, $usr));
        case 'ACCESOS_TARJETA_REGLAS': respuesta(ControlAccesos::reglasTarjeta());
        case 'ACCESOS_EN_PLANTA':      respuesta($ca->enPlanta($datos, $usr));
        case 'ACCESOS_COPIA':          respuesta($ca->copia($datos, $usr));
        case 'ACCESOS_ALERTAS_16H':
            // (LAL, cuidado 9) La caseta pregunta esto cada minuto: mientras se use, su sesión se alarga sola. Duraba 12 h fijas y, al vencer, la cámara seguía abierta decidiendo con la copia de
            // antes: dejaba pasar a quien se acababa de negar. Sólo las cuentas de la caseta (Administración y la vista previa, no) y cuando ya se gastó un doceavo de su tiempo: con 12 h, si le
            // quedan menos de 11 (se escribe una vez por hora, no cada minuto). La página guarda la hora nueva: con ella se sabe si en ese navegador hay alguien con su sesión abierta (js/planta.js)
            $alargada = [];
            if ($token && (ControlAccesos::esCaseta($usr) || !empty($usr['caseta'])) && empty($usr['vista_previa'])) {
                $dura = max(600, defined('TOKEN_TTL') ? (int)TOKEN_TTL : 43200); $hasta = date('Y-m-d H:i:s', time() + $dura);
                $st = $pdo->prepare("UPDATE sesiones_usuario SET expira = ? WHERE token = ? AND expira < ?");
                $st->execute([$hasta, $token, date('Y-m-d H:i:s', time() + $dura - intdiv($dura, 12))]);
                if ($st->rowCount() > 0) $alargada = ['sesion_expira' => $hasta];
            }
            respuesta($ca->alertas16($datos, $usr) + $alargada);
        case 'ACCESOS_PERSONA':        respuesta($ca->persona($datos, $usr));
        // CDU (regla consultaEnLinea, cuidado 25): con internet, lo de la persona que se acaba de leer, de la base de datos
        case 'PERSONA_EN_LINEA':       respuesta($ca->personaEnLinea($datos, $usr));
        case 'ACCESOS_DAR_SALIDA':     respuesta($ca->darSalida($datos, $usr));
        case 'ACCESOS_PDF':            respuesta($ca->generarPdf($datos, $usr));
        case 'ACCESOS_PDF_DATOS':      respuesta($ca->generarPdfDatos($datos, $usr));
        // Fotos de credenciales de antes que siguen en el servidor (ahora sólo se guardan en los teléfonos): cuántas hay y borrarlas
        case 'ACCESOS_FOTOS_SERVIDOR': respuesta($ca->fotosEnServidor($usr));
        case 'ACCESOS_FOTOS_BORRAR':   respuesta($ca->borrarFotosDelServidor($datos, $usr));

        // ── Base del personal y permisos (Personal.php). La caseta consulta su copia y agrega permisos ──
        case 'PADRON_CAJA':       respuesta((new Personal($pdo))->caja($datos, $usr));
        // La copia del supervisor (supervisor.html): de cada persona su ID, nombre, empresa y cursos DC-3 (también Administración AVBA)
        case 'CURSOS_CAJA':
            if (!ControlAccesos::esSupervisor($usr) && !$esAdmin) respuesta(['status' => 'error', 'message' => 'Sólo el supervisor consulta esta copia.'], 403);
            respuesta((new Personal($pdo))->cursosCaja($datos));
        // CDU (regla consultaEnLinea, cuidado 25): con internet, los cursos de la persona que se leyó, de la base de datos
        case 'CURSOS_PERSONA':
            if (!ControlAccesos::esSupervisor($usr) && !$esAdmin) respuesta(['status' => 'error', 'message' => 'Sólo el supervisor consulta los cursos.'], 403);
            respuesta((new Personal($pdo))->cursosPersona($datos));
        case 'PERMISO_AGREGAR':   respuesta((new Personal($pdo))->permisoAgregar($datos, $_FILES['foto'] ?? [], $usr, $_FILES['foto_equipo'] ?? []));
        case 'PERMISO_QUITAR':    respuesta((new Personal($pdo))->permisoQuitar($datos, $usr));
        case 'PERMISO_VIGENCIA':  respuesta((new Personal($pdo))->permisoVigencia($datos, $usr));
        case 'PERMISOS_PERSONA':  respuesta((new Personal($pdo))->permisosPersona($datos, $usr));   // (el auxiliar de CDU) buscar a quién darle un permiso
        // La fotografía de cada persona (se toma la primera vez) y los vetos (acceso negado): api/Personas.php
        case 'PERSONA_FOTO':        respuesta((new Personas($pdo))->fotoSubir($datos, $_FILES['foto'] ?? [], $usr));
        case 'PERSONA_FOTO_QUITAR': respuesta((new Personas($pdo))->fotoQuitar($datos, $usr));
        case 'VETO_AGREGAR':        respuesta((new Personas($pdo))->vetar($datos, $usr));
        case 'VETO_QUITAR':         respuesta((new Personas($pdo))->quitarVeto($datos, $usr));
        case 'VETOS_LISTAR':        respuesta((new Personas($pdo))->vetos($usr));
        case 'PADRON_LISTAR':     respuesta((new Personal($pdo))->listar($datos, $usr));
        case 'PADRON_FICHA':      respuesta((new Personal($pdo))->ficha($datos, $usr));
        case 'PADRON_FALTANTES':  respuesta((new Personal($pdo))->faltantes($datos, $usr));
        case 'PADRON_GUARDAR':    respuesta((new Personal($pdo))->guardar($datos, $usr));
        case 'PADRON_ELIMINAR':   respuesta((new Personal($pdo))->eliminar($datos, $usr));
        case 'PADRON_IMPORTAR':   respuesta((new Personal($pdo))->importar($datos, $_FILES['archivo'] ?? [], $usr));
        // El historial de las cargas de la base (quién, cuándo, de dónde y qué pasó; también las del auxiliar): ADMIN y PLANTA
        case 'PADRON_CARGAS':     respuesta((new Personal($pdo))->cargas($datos, $usr));
        // Copia automática de la base desde Drive (api/Drive.php): el estado y las copias (ADMIN y PLANTA), la clave y la pausa (ADMIN)
        case 'DRIVE_ESTADO':      respuesta((new CopiaDrive($pdo))->estado($usr));
        case 'DRIVE_CLAVE':       respuesta((new CopiaDrive($pdo))->nuevaClave($datos, $usr));
        case 'DRIVE_PAUSA':       respuesta((new CopiaDrive($pdo))->pausa($datos, $usr));
        // Actualizar la base desde el SharePoint del cliente (sólo CDU, regla sharepoint; api/SharePoint.php): el enlace del archivo
        case 'SP_ENLACE':         respuesta(SharePointBase::estado($pdo, $usr));
        case 'SP_ENLACE_GUARDAR': respuesta(SharePointBase::guardar($pdo, $datos, $usr));
        case 'PERMISOS_IMPORTAR': respuesta((new Personal($pdo))->importarPermisos($datos, $_FILES['archivo'] ?? [], $usr));
        case 'PADRON_EXCEL':      respuesta((new Personal($pdo))->excel($usr));
        // Etiquetas con el código QR para imprimir (la planta que lee QR: qr.html)
        case 'QR_ETIQUETAS':      respuesta((new Personal($pdo))->etiquetasQr($datos, $usr));
        // El envío por correo (api/Correo.php, cuidado 43): los correos del cliente (Administración AVBA en Cuentas), las incidencias
        // que elige el guardia y los carnets de ingreso en PDF (api/CarnetsPdf.php), con el correo del Sistema de Gestión
        case 'CORREO_ESTADO':          respuesta((new Correo($pdo))->estado($usr));
        case 'CORREO_DESTINOS':        respuesta((new Correo($pdo))->destinos($usr));
        case 'CORREO_DESTINO_GUARDAR': respuesta((new Correo($pdo))->destinoGuardar($datos, $usr));
        case 'CORREO_DESTINO_QUITAR':  respuesta((new Correo($pdo))->destinoQuitar($datos, $usr));
        case 'CORREO_PRUEBA':          respuesta((new Correo($pdo))->prueba($datos, $usr));
        case 'CORREOS_ENVIADOS':       respuesta((new Correo($pdo))->enviados($usr));
        case 'INC_CORREO':             respuesta((new Correo($pdo))->enviarIncidencias($datos, $usr));
        case 'INC_CORREO_ESTADO':      respuesta((new Correo($pdo))->incidenciasEnviadas($datos, $usr));
        // (TMZ, cuidado 54) la base de personal por empresa: verla, cargarla a mano y mandar los QR de una empresa a su correo
        case 'BASE_EMPRESAS':          respuesta((new BaseEmpresas($pdo))->lista($usr));
        case 'BASE_EMPRESAS_CARGAR':   respuesta((new BaseEmpresas($pdo))->subir($datos, $_FILES['archivo'] ?? [], $usr));
        case 'BASE_EMPRESAS_ENVIAR':   respuesta((new Correo($pdo))->enviarQrEmpresa($datos, $usr));
        case 'BASE_EMPRESA_GUARDAR':   respuesta((new BaseEmpresas($pdo))->guardarEmpresa($datos, $usr));
        case 'BASE_EMPRESA_QUITAR':    respuesta((new BaseEmpresas($pdo))->quitarEmpresa($datos, $usr));
        case 'BASE_PERSONA_GUARDAR':   respuesta((new BaseEmpresas($pdo))->guardarPersona($datos, $usr));
        case 'BASE_PERSONA_APTO':      respuesta((new BaseEmpresas($pdo))->revisar($datos, $usr));
        case 'CASETA_APTO':            respuesta((new BaseEmpresas($pdo))->deCaseta($datos, $usr));
        case 'BASE_PERSONA_QUITAR':    respuesta((new BaseEmpresas($pdo))->quitarPersona($datos, $usr));
        case 'BASE_HOJA_CLAVE':        respuesta((new BaseEmpresas($pdo))->claveHoja($usr));
        case 'BASE_HOJA_FORZAR':       respuesta((new BaseEmpresas($pdo))->forzarHoja($usr));
        case 'CARNETS_PDF':            respuesta((new Correo($pdo))->pdfCarnets($datos, $usr));
        case 'CARNETS_CORREO':         respuesta((new Correo($pdo))->enviarCarnets($datos, $usr));
        case 'CARNETS_INGRESO':   respuesta((new Personal($pdo))->carnetsIngreso($datos, $usr));      // (CDU) los carnets de ingreso para enmicar (carnets.html)

        // ── Días omitidos (Omitidos.php): lo de las pruebas no cuenta. Sólo Administración AVBA ──
        case 'OMITIDOS_LISTAR':   respuesta((new Omitidos($pdo))->listar($usr));
        case 'OMITIR':            respuesta((new Omitidos($pdo))->omitir($datos, $usr));
        case 'OMITIDO_QUITAR':    respuesta((new Omitidos($pdo))->quitar($datos, $usr));
        // ── Diagnóstico de la app (Diagnostico.php): lo que una tableta anotó al trabarse; lo lee Administración AVBA ──
        case 'APP_DIAGNOSTICO':   respuesta((new Diagnostico($pdo))->recibir($datos, $usr));
        case 'APP_DIAGNOSTICOS':  respuesta((new Diagnostico($pdo))->listar($datos, $usr));

        // ── Servicio médico (Medico.php): tomas de tensión arterial ──
        case 'MEDICO_REGLAS':     respuesta(Medico::reglasPublicas());
        case 'MEDICO_REGISTRAR':  respuesta((new Medico($pdo))->registrar($datos, $usr));
        case 'MEDICO_EXISTEN':    respuesta((new Medico($pdo))->existen((array)($datos['uids'] ?? [])));
        case 'MEDICO_LISTAR':     respuesta((new Medico($pdo))->listar($datos, $usr));
        case 'MEDICO_PERSONA':    respuesta((new Medico($pdo))->persona($datos, $usr));
        case 'MEDICO_TABLERO':
        case 'MEDICO_EXCEL':
        case 'MEDICO_PDF':
            if (!Tablero::puede($usr)) respuesta(['status' => 'error', 'message' => 'Tu cuenta no tiene acceso al tablero.'], 403);
            $md = new Medico($pdo);
            if ($accion === 'MEDICO_TABLERO') respuesta($md->tablero($datos, $usr));
            if ($accion === 'MEDICO_EXCEL') respuesta($md->excel($datos, $usr));
            respuesta($md->pdf($datos, $usr));
        // El reporte del turno del servicio médico (api/ReportesMedico.php, cuidado 44): cuántas TA tomó y la foto de sus hojas. Lo manda
        // el servicio médico (los datos y después cada hoja); lo ven el administrador de la planta y Administración AVBA
        case 'MED_REPORTE_ENVIAR':  respuesta((new ReportesMedico($pdo))->enviar($datos, $usr));
        case 'MED_REPORTE_ARCHIVO': respuesta((new ReportesMedico($pdo))->archivo($datos, $_FILES['archivo'] ?? [], $usr));
        case 'MED_REPORTES':        respuesta((new ReportesMedico($pdo))->listar($datos, $usr));
        case 'MED_REPORTE_QUITAR':  respuesta((new ReportesMedico($pdo))->quitar($datos, $usr));
        // El reporte de las inducciones (api/ReportesInduccion.php, cuidado 49): de un día, cuántas personas tomaron la inducción y la
        // foto de las listas. Lo manda el encargado (los datos y después cada hoja); lo ven el administrador de la planta y Administración AVBA
        case 'IND_REPORTE_ENVIAR':  respuesta((new ReportesInduccion($pdo))->enviar($datos, $usr));
        case 'IND_REPORTE_ARCHIVO': respuesta((new ReportesInduccion($pdo))->archivo($datos, $_FILES['archivo'] ?? [], $usr));
        case 'IND_REPORTES':        respuesta((new ReportesInduccion($pdo))->listar($datos, $usr));
        case 'IND_REPORTE_QUITAR':  respuesta((new ReportesInduccion($pdo))->quitar($datos, $usr));
        // El control documental de contratistas (api/Documental.php, cuidado 51; sólo la planta con la regla documental: TMZ). Cada
        // acción revisa quién la pide (Administración AVBA, la revisión documental o la cuenta de la empresa)
        case 'DOC_MIO': case 'DOC_COLA': case 'DOC_REVISAR': case 'DOC_EMPRESAS': case 'DOC_EMPRESA': case 'DOC_EMPRESA_GUARDAR':
        case 'DOC_CUENTA_CREAR': case 'DOC_CUENTA_EDITAR': case 'DOC_TIPOS': case 'DOC_TIPO_GUARDAR': case 'DOC_TIPO_ORDEN':
        case 'DOC_TIPOS_TIPICOS': case 'DOC_PERSONA': case 'DOC_PERSONA_GUARDAR': case 'DOC_PERSONA_BAJA': case 'DOC_SUBIR':
        case 'DOC_ARCHIVO': case 'DOC_QUITAR':
        // …marcar que un documento «sí cumple» aunque no haya archivo (el administrador de la planta y Administración AVBA)
        case 'DOC_CUMPLE': case 'DOC_CUMPLE_QUITAR':
        // …el QR de cada persona (la imagen para descargarla) y los datos que completa la empresa
        case 'DOC_QR': case 'DOC_MI_EMPRESA':
        // …el análisis automático de cada documento con Gemini y su conexión (Administración AVBA)
        case 'DOC_ANALIZAR': case 'DOC_PEDIR_REVISION': case 'DOC_LISTA_MARCA': case 'DOC_IA': case 'DOC_IA_GUARDAR': case 'DOC_IA_MODELOS': case 'DOC_IA_PROBAR':
        // …y las invitaciones: el administrador de la planta (y Administración AVBA) escribe el nombre y el correo de la empresa y le
        // llegan su usuario y su contraseña para subir sus documentos (pedido del usuario, 21/12/2026). El administrador de la planta también da de alta a las
        // empresas, registra a su personal y sube por ellas (Documental::ACCIONES_PLANTA); no revisa ni cambia la lista de documentos.
        case 'DOC_INVITAR': case 'DOC_SUB_AGREGAR': case 'DOC_SUB_REENVIAR': case 'DOC_PRIVACIDAD': case 'DOC_INVITACIONES': case 'DOC_INVITACION_REENVIAR': case 'DOC_INVITACION_CANCELAR': case 'DOC_MEDICOS':
        // …el registro en Excel y, al terminar el proyecto de una empresa, eliminar sus documentos (sólo Administración AVBA; cuidado 68)
        case 'DOC_REGISTRO': case 'DOC_FIN_VER': case 'DOC_FIN':
            if (!Documental::disponible()) respuesta(Documental::noDisponible());
            $planta = ($usr['rol'] ?? '') === 'PLANTA' && in_array($accion, Documental::ACCIONES_PLANTA, true);
            if (!$esAdmin && !$planta && !Documental::esRevisor($usr) && !Documental::esProveedor($usr) && !DocMedicos::es($usr))
                respuesta(['status' => 'error', 'message' => ($usr['rol'] ?? '') === 'PLANTA' ? 'La revisión de los documentos y la lista de lo que se pide son de AVBA.'
                    : 'El control documental lo ven la revisión documental de AVBA, Administración AVBA, el administrador de la planta y cada empresa.'], 403);
            respuesta((new Documental($pdo))->accion($accion, $datos, $_FILES['archivo'] ?? [], $usr, $auth));

        // ── El acceso al área de pruebas (AreaAccesos.php, cuidado 63): Administración AVBA manda por correo un usuario y una contraseña ──
        case 'AREA_ACCESOS': case 'AREA_INVITAR': case 'AREA_REENVIAR': case 'AREA_QUITAR': case 'AREA_ABRIR': case 'AREA_IA':
            if (!$esAdmin) respuesta(['status' => 'error', 'message' => 'El acceso a la prueba lo manda Administración AVBA.'], 403);
            respuesta(AreaAccesos::accion($pdo, $accion, $datos, $usr));

        // ── Control de asistencia AVBA (Asistencia.php): plantas, colaboradores y pase de lista ──
        case 'ASIS_INICIO':              respuesta((new Asistencia($pdo))->inicio($datos, $usr));
        case 'ASIS_LISTA':               respuesta((new Asistencia($pdo))->lista($datos, $usr));
        case 'ASIS_MARCAR':              respuesta((new Asistencia($pdo))->marcar($datos, $usr));
        case 'ASIS_PLANTAS':             respuesta((new Asistencia($pdo))->plantas($datos, $usr));
        case 'ASIS_PLANTA_GUARDAR':      respuesta((new Asistencia($pdo))->plantaGuardar($datos, $usr));
        case 'ASIS_COLABORADORES':       respuesta((new Asistencia($pdo))->colaboradores($datos, $usr));
        case 'ASIS_COLABORADOR_GUARDAR': respuesta((new Asistencia($pdo))->colaboradorGuardar($datos, $usr));
        case 'ASIS_IMPORTAR':            respuesta((new Asistencia($pdo))->importar($datos, $_FILES['archivo'] ?? [], $usr));
        case 'ASIS_CREDENCIALES':        respuesta((new Asistencia($pdo))->credencialesRevisar($datos, $usr));
        case 'ASIS_CREDENCIALES_GUARDAR': respuesta((new Asistencia($pdo))->credencialesGuardar($datos, $usr));
        case 'ASIS_CREDENCIAL_NUEVA':    respuesta((new Asistencia($pdo))->credencialesNuevas($datos, $usr));
        case 'ASIS_CARNETS_APAGAR':      respuesta((new Asistencia($pdo))->carnetsApagar($datos, $usr));      // (CDU) los carnets del cliente del personal de AVBA con QR propio
        case 'ASIS_CUENTAS':             respuesta((new Asistencia($pdo))->cuentas($usr));
        case 'ASIS_CUENTA_CREAR':        respuesta((new Asistencia($pdo))->cuentaCrear($datos, $usr, $auth));
        case 'ASIS_CUENTA_EDITAR':       respuesta((new Asistencia($pdo))->cuentaEditar($datos, $usr, $auth));
        case 'ASIS_SEMANA':              respuesta((new Asistencia($pdo))->semana($datos, $usr));
        case 'ASIS_SEMANA_EXCEL':        respuesta((new Asistencia($pdo))->semanaExcel($datos, $usr));
        case 'CARNETS_AVBA':             respuesta((new Asistencia($pdo))->carnets($datos, $usr));           // (CDU) el carnet del personal de AVBA para enmicar
        case 'ASIS_PLANTILLA':           respuesta((new Asistencia($pdo))->plantilla($datos, $usr));          // la plantilla de la semana (A/F, bonos y descuentos)
        case 'ASIS_SEMANA_CARGAR':       respuesta((new Asistencia($pdo))->semanaCargar($datos, $_FILES['archivo'] ?? [], $usr));
        case 'ASIS_APOYO_GUARDAR':       respuesta((new Asistencia($pdo))->apoyoGuardar($datos, $usr));      // el apoyo por día a los foráneos (cuidado 35)
        case 'ASIS_TURNOS':              respuesta((new Asistencia($pdo))->turnos($datos, $usr));
        // Los pagos de nómina (api/Pagos.php, cuidado 36): el total de cada persona, sus datos de pago y el comprobante. Nómina y ADMIN
        case 'ASIS_PAGOS':               respuesta((new PagosNomina($pdo))->semana($datos, $usr));
        case 'ASIS_PAGOS_EXCEL':         respuesta((new PagosNomina($pdo))->excel($datos, $usr));        // el reporte semanal por turno (Excel)
        case 'ASIS_SUELDO_GUARDAR':      respuesta((new PagosNomina($pdo))->sueldoGuardar($datos, $usr));
        case 'ASIS_PAGO_REGISTRAR':      respuesta((new PagosNomina($pdo))->registrar($datos, $_FILES['comprobante'] ?? [], $usr));
        case 'ASIS_PAGO_QUITAR':         respuesta((new PagosNomina($pdo))->quitar($datos, $usr));
        case 'ASIS_CUENTA_PAGO':         respuesta((new PagosNomina($pdo))->cuentaPago($datos, $usr));          // el número completo
        case 'ASIS_CUENTA_PAGO_GUARDAR': respuesta((new PagosNomina($pdo))->cuentaPagoGuardar($datos, $usr));
        // (CDU) El registro del personal de AVBA por enlace (api/RegistroAvba.php): el enlace, revisar, aprobar y rechazar. Nómina y ADMIN
        case 'REG_ENLACE':
        case 'REG_ENLACE_NUEVO':
        case 'REG_ENLACE_QUITAR':
        case 'REG_LISTAR':
        case 'REG_VER':
        case 'REG_APROBAR':
        case 'REG_RECHAZAR':
            if (!Asistencia::puedeAdministrar($usr)) respuesta(['status' => 'error', 'message' => 'Sólo Nómina y Administración AVBA revisan los registros del personal de AVBA.'], 403);
            if (!RegistroAvba::disponible()) respuesta(RegistroAvba::noDisponible());
            $rg = new RegistroAvba($pdo);
            if ($accion === 'REG_ENLACE') respuesta($rg->enlace($datos));
            if ($accion === 'REG_ENLACE_NUEVO') respuesta($rg->enlaceNuevo($usr, $datos));
            if ($accion === 'REG_ENLACE_QUITAR') respuesta($rg->enlaceQuitar($datos));
            if ($accion === 'REG_LISTAR') respuesta($rg->listar($datos));
            if ($accion === 'REG_VER') respuesta($rg->ver($datos));
            if ($accion === 'REG_APROBAR') respuesta($rg->aprobar($datos, $usr));
            respuesta($rg->rechazar($datos, $usr));

        // ── Tablero (Tablero.php): gráficas, Excel y PDF. Cliente, planta y Administración ──
        case 'TABLERO':
        case 'TABLERO_EXCEL':
        case 'TABLERO_PDF':
        case 'TABLERO_INC_PDF':                              // el PDF sólo de las incidencias del periodo
            if (!Tablero::puede($usr)) respuesta(['status' => 'error', 'message' => 'Tu cuenta no tiene acceso al tablero.'], 403);
            $tb = new Tablero($pdo);
            if ($accion === 'TABLERO') respuesta($tb->datos($datos, $usr));
            if ($accion === 'TABLERO_EXCEL') respuesta($tb->excel($datos, $usr));
            if ($accion === 'TABLERO_INC_PDF') respuesta($tb->pdfIncidencias($datos, $usr));
            respuesta($tb->pdf($datos, $usr));
    }
    respuesta(['status' => 'error', 'message' => 'Acción no reconocida.'], 400);
} catch (\Throwable $e) {
    error_log('[api] ' . $accion . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    // Lo que falló se anota en el «Diagnóstico de la app» (sólo lo ve Administración AVBA) con una referencia corta, y a Administración
    // se le dice el motivo aquí mismo: antes sólo decía «Ocurrió un error» y no había forma de saber qué pasó (15/12/2026: «Sustituir toda
    // la base» falló en producción y no se pudo saber por qué). A las demás cuentas, sólo la referencia.
    $ref = '';
    if (isset($pdo) && $pdo instanceof PDO) {
        try { if ($pdo->inTransaction()) $pdo->rollBack(); } catch (\Throwable $e2) {}
        $ref = Diagnostico::anotarError($pdo, isset($usr) && is_array($usr) ? $usr : null, $accion, $e);
    }
    $admin = isset($usr) && is_array($usr) && ($usr['rol'] ?? '') === 'ADMIN';
    respuesta(['status' => 'error', 'codigo' => 'SERVIDOR', 'referencia' => $ref,
               'message' => 'Ocurrió un error en el servidor. Inténtalo de nuevo.'
                          . ($ref !== '' ? ' Referencia: ' . $ref . ($admin ? ' (en «Diagnóstico de la app»).' : '.') : '')
                          . ($admin ? ' Motivo: ' . Diagnostico::motivo($e) : '')], 500);
}
