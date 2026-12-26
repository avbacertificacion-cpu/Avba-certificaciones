<?php
/**
 * AVBA — Aplicar el esquema dinámico de forma controlada (sólo línea de comandos).
 *
 * El sistema crea sus tablas, columnas e índices nuevos "sobre la marcha": cada
 * clase de api/ revisa su parte del esquema en el constructor o la primera vez
 * que se usa una función. En producción eso pasaría en la primera petición web
 * después del despliegue, con el usuario esperando y sin que nadie vea si un
 * ALTER falló (los módulos atrapan el error y siguen). Este script hace lo
 * mismo, a propósito y a la vista, justo después de subir el código.
 *
 * Dónde vive y cómo se corre
 *   Este archivo está en tools/, que el despliegue NO sube (y no debe quedar en
 *   public_html). Se copia una vez a una carpeta privada del servidor, fuera
 *   del sitio, y se corre desde la raíz del sitio: toma api/ y config/ de la
 *   carpeta en la que estás (getcwd()).
 *
 *     cd ~/domains/<sitio>/public_html && php ~/avba-privado/aplicar_esquema.php
 *
 *   En una copia local del repositorio, desde la raíz:  php tools/aplicar_esquema.php
 *   Se puede correr las veces que haga falta: lo que ya está no se vuelve a
 *   tocar, y la segunda corrida debe decir «sin cambios de esquema» y
 *   «0 filas de datos tocadas».
 *
 * Qué hace
 *  - Carga config/, la conexión y las clases de api/ igual que api/index.php
 *    (misma lista de archivos, leída del propio index.php).
 *  - Por cada base (la principal y, si las hay, las de DB_DIVISIONES):
 *      1. la migración única de textos (repararTextosGuardados), que index.php
 *         corre al inicio de cada petición;
 *      2. construye cada módulo en el mismo orden que index.php (sus
 *         constructores crean tablas, columnas y siembran catálogos);
 *      3. llama, por reflexión, a toda función del módulo cuyo nombre empieza
 *         con ensure / asegurar / migrar / migrate y no pide parámetros (o sólo
 *         la conexión): son las que el código llama la primera vez que hace
 *         falta;
 *      4. las funciones de esquema de api/helpers.php;
 *      5. los ALTER/CREATE que están escritos dentro de una acción que escribe
 *         datos (no se puede llamar la acción sin efectos): se repiten aquí con
 *         el MISMO texto idempotente (IF NOT EXISTS) y se dice de dónde salen;
 *      6. las reparaciones únicas de datos que se disparan al abrir una
 *         pantalla (p. ej. la evidencia de Calidad);
 *      7. ensancha usuarios.id_cliente a VARCHAR(255) si es más angosta (ver
 *         abajo) y cuenta las cuentas cuya lista de empresas parece cortada.
 *  - Nunca deja una tabla congelada: la sesión usa lock_wait_timeout = 5 e
 *    innodb_lock_wait_timeout = 5. Un ALTER necesita el candado de metadatos
 *    de su tabla y, si una consulta larga o una transacción abierta lo tiene,
 *    MariaDB lo deja esperando (86400 s por omisión) y TODAS las consultas que
 *    lleguen después a esa tabla se forman detrás de él: el sistema se queda
 *    colgado. Con 5 s, ese paso sale como ERROR («Lock wait timeout»), el
 *    script sigue con los demás y al final avisa que hay que correrlo otra
 *    vez: la segunda corrida reintenta lo que faltó.
 *  - usuarios.id_cliente: en producción sigue siendo VARCHAR(10) y una cuenta
 *    de cliente con dos empresas («45155,45160», 11 caracteres) se guardó
 *    cortada en silencio («45155,4516»: la segunda clave ya no es de nadie),
 *    porque el sql_mode del servidor no es estricto. Se ensancha aquí, antes de
 *    que alguien vuelva a asignar varias empresas, y se dice cuántas cuentas
 *    tienen una lista que parece cortada (una clave más corta que las demás o
 *    que no existe en clientes.primera_parte) para reasignarlas en Admin. Sólo
 *    el número: ni usuarios ni claves.
 *  - Imprime por paso OK / ERROR con el mensaje de SQL. Nunca imprime datos:
 *    de cada cambio de datos sólo dice la tabla y cuántas filas tocó (y el
 *    total por base), y a los mensajes de error se les quitan los valores
 *    ("Duplicate entry '…'").
 *  - No envía correos, no llama servicios externos y no simula peticiones web.
 *  - Al final compara el esquema antes y después: en una segunda corrida debe
 *    decir "sin cambios de esquema".
 *
 * Opciones
 *   --sql-mode=VALOR   fija el sql_mode de la sesión (sólo para pruebas locales;
 *                      en el servidor se usa el de la base).
 *   --solo-revisar     no ejecuta nada: sólo muestra el encabezado de cada
 *                      base (versión, sql_mode, número de tablas, ancho de
 *                      usuarios.id_cliente) y cuántas listas de empresas
 *                      parecen cortadas (útil para un diagnóstico).
 *
 * Código de salida: 0 si todo salió bien, 1 si hubo algún ERROR.
 */

if (PHP_SAPI !== 'cli') {
    // Nunca desde el navegador: si alguien lo deja en public_html, no hace nada.
    http_response_code(404);
    exit;
}

$opciones = [];
foreach (array_slice($argv, 1) as $a) {
    if (preg_match('/^--([a-z-]+)(?:=(.*))?$/', $a, $m)) $opciones[$m[1]] = $m[2] ?? true;
}

// ── Raíz del sitio ─────────────────────────────────────────
// Junto al script (copia vieja en la raíz), la carpeta en la que se corre (lo
// normal: el script vive fuera del sitio) o la de arriba (tools/ del repo).
$raiz = null;
foreach ([__DIR__, getcwd(), dirname(__DIR__)] as $cand) {
    if (is_string($cand) && is_file($cand . '/api/index.php') && is_file($cand . '/config/config.php')) { $raiz = $cand; break; }
}
if ($raiz === null) {
    fwrite(STDERR, "No encuentro api/index.php y config/config.php. Corre el script desde la raíz del sitio.\n");
    exit(1);
}
chdir($raiz);

// Que ningún error de PHP se mezcle con la salida: se recogen y se cuentan.
ini_set('display_errors', '0');
error_reporting(E_ALL);
@set_time_limit(0);
$logOriginal = (string)ini_get('error_log');
$logTemporal = tempnam(sys_get_temp_dir(), 'avba_esq_');
ini_set('error_log', $logTemporal);
ini_set('log_errors', '1');

// ── Carga igual que api/index.php ──────────────────────────
require_once $raiz . '/config/config.php';
require_once $raiz . '/config/database.php';
if (!@date_default_timezone_set('Etc/GMT+6')) {
    @date_default_timezone_set('America/Mexico_City');
}
$indexPhp = (string)file_get_contents($raiz . '/api/index.php');
preg_match_all("#require_once\s+__DIR__\s*\.\s*'/([A-Za-z0-9_]+\.php)'#", $indexPhp, $mReq);
$cargados = [];
foreach ($mReq[1] as $archivo) {
    $ruta = $raiz . '/api/' . $archivo;
    if (!is_file($ruta)) { echo "AVISO  falta api/$archivo (index.php lo carga con guarda o fallaría)\n"; continue; }
    require_once $ruta;
    $cargados[] = $archivo;
}
// Las clases que index.php construye, en su orden: «$x = new Clase($pdo);».
preg_match_all('#^\s*\$[A-Za-z_]+\s*=\s*new\s+([A-Za-z_]+)\(\$pdo\);#m', $indexPhp, $mNew);
$modulos = array_values(array_unique($mNew[1]));

// ── Conexión con registro de sentencias ────────────────────
/** Mensaje de error sin valores de los datos (identificadores sí). */
function esqLimpiar(string $msg): string {
    $msg = preg_replace("/(entry|value:?|valor)\s+'[^']*'/i", "$1 '…'", $msg);
    $msg = preg_replace('/\s+/', ' ', (string)$msg);
    return mb_substr(trim((string)$msg), 0, 400);
}
/** Lo que se imprime de una sentencia: el DDL completo; de los datos, sólo verbo y tabla. */
function esqResumen(string $sql): string {
    $s = preg_replace('/\s+/', ' ', trim($sql));
    if (preg_match('/^(CREATE|ALTER|DROP|RENAME)\b/i', $s)) {
        // Comentarios SQL de las definiciones fuera, y largo acotado.
        $s = preg_replace('/--[^,)]*?(?=\s[A-Za-z`]+\s|\)|,)/', '', $s);
        return mb_substr($s, 0, 220) . (mb_strlen($s) > 220 ? '…' : '');
    }
    if (preg_match('/^(INSERT(?:\s+IGNORE)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+`?([A-Za-z0-9_]+)`?/i', $s, $m)) {
        return strtoupper(preg_replace('/\s+/', ' ', $m[1])) . ' ' . $m[2];
    }
    return strtoupper(strtok($s, ' '));
}
final class EsqRegistro {
    /** @var array<int,array{sql:string,ok:bool,error:?string,filas:int}> */
    public static array $sentencias = [];
    public static function anotar(string $sql, ?string $error, int $filas): void {
        if (!preg_match('/^\s*(CREATE|ALTER|DROP|RENAME|TRUNCATE|UPDATE|DELETE|INSERT|REPLACE)\b/i', $sql)) return;
        self::$sentencias[] = ['sql' => $sql, 'ok' => $error === null, 'error' => $error, 'filas' => $filas];
    }
}
class EsqStmt extends PDOStatement {
    protected function __construct() {}
    public function execute(?array $params = null): bool {
        try { $r = parent::execute($params); }
        catch (\Throwable $e) { EsqRegistro::anotar($this->queryString, $e->getMessage(), 0); throw $e; }
        EsqRegistro::anotar($this->queryString, null, $this->rowCount());
        return $r;
    }
}
class EsqPdo extends PDO {
    public function exec(string $statement): int|false {
        try { $r = parent::exec($statement); }
        catch (\Throwable $e) { EsqRegistro::anotar($statement, $e->getMessage(), 0); throw $e; }
        EsqRegistro::anotar($statement, null, (int)$r);
        return $r;
    }
    public function query(string $query, ?int $fetchMode = null, mixed ...$args): PDOStatement|false {
        try { $r = $fetchMode === null ? parent::query($query) : parent::query($query, $fetchMode, ...$args); }
        catch (\Throwable $e) { EsqRegistro::anotar($query, $e->getMessage(), 0); throw $e; }
        EsqRegistro::anotar($query, null, $r instanceof PDOStatement ? $r->rowCount() : 0);
        return $r;
    }
}
function esqConectar(string $base, array $opciones): PDO {
    // Mismo DSN y opciones que config/database.php y Divisiones.php.
    $pdo = new EsqPdo(
        'mysql:host=' . DB_HOST . ';dbname=' . $base . ';charset=utf8mb4',
        DB_USER, DB_PASS,
        [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
            PDO::MYSQL_ATTR_INIT_COMMAND => "SET time_zone = '-06:00'",
            PDO::ATTR_STATEMENT_CLASS    => [EsqStmt::class],
        ]
    );
    // Esperar un candado a lo más 5 s (ver el encabezado): un ALTER formado
    // detrás de una consulta larga congela la tabla para todos los demás. Con
    // esto el paso falla rápido, se reporta y la siguiente corrida lo reintenta.
    $pdo->exec("SET SESSION lock_wait_timeout = 5");
    $pdo->exec("SET SESSION innodb_lock_wait_timeout = 5");
    if (isset($opciones['sql-mode']) && is_string($opciones['sql-mode'])) {
        $pdo->prepare("SET SESSION sql_mode = ?")->execute([$opciones['sql-mode']]);
    }
    return $pdo;
}
/** Deja la conexión como la única que verán Database y Divisiones. */
function esqInyectar(PDO $pdo, string $base): void {
    if ($base === DB_NAME) {
        $p = new ReflectionProperty('Database', 'instance');
        $p->setValue(null, $pdo);
    }
    if (class_exists('Divisiones') && property_exists('Divisiones', 'conexiones')) {
        $p = new ReflectionProperty('Divisiones', 'conexiones');
        $actual = (array)$p->getValue();
        $actual[$base] = $pdo;
        $p->setValue(null, $actual);
    }
}
/** Foto del esquema: tablas, columnas (tipo, nulo, omisión) e índices. */
function esqFoto(PDO $pdo): array {
    $f = [];
    foreach ($pdo->query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'")->fetchAll(PDO::FETCH_COLUMN) as $t) {
        $f["tabla $t"] = '';
    }
    foreach ($pdo->query("SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()")->fetchAll(PDO::FETCH_NUM) as [$t, $c, $tipo, $nulo, $def]) {
        $f["columna $t.$c"] = "$tipo " . ($nulo === 'YES' ? 'NULL' : 'NOT NULL') . ($def !== null ? " DEFAULT $def" : '');
    }
    foreach ($pdo->query("SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE")->fetchAll(PDO::FETCH_NUM) as [$t, $i, $nu, $cols]) {
        $f["índice $t.$i"] = ($nu ? '' : 'UNIQUE ') . "($cols)";
    }
    return $f;
}

// ── Pasos ──────────────────────────────────────────────────
$errores = 0;
$logLeido = 0;
$pasosCandado = 0;   // pasos que no consiguieron el candado de su tabla en 5 s
$filasBase = 0;      // filas de datos tocadas en la base que se está revisando
/** ¿El error es un candado que no llegó a tiempo (lock_wait_timeout)? */
function esqEsCandado(?string $msg): bool {
    return $msg !== null && preg_match('/Lock wait timeout|\b1205\b/i', $msg) === 1;
}
/** Líneas nuevas del error_log de PHP desde la última vez. */
function esqLogNuevo(string $archivo, int &$leido): array {
    clearstatcache(true, $archivo);
    $tam = @filesize($archivo) ?: 0;
    if ($tam <= $leido) return [];
    $fh = fopen($archivo, 'r');
    fseek($fh, $leido);
    $txt = stream_get_contents($fh);
    fclose($fh);
    $leido = $tam;
    return array_values(array_filter(array_map('trim', explode("\n", (string)$txt))));
}
/**
 * Corre un paso y dice cómo le fue. Cuenta como ERROR: una excepción que sale
 * del paso, un DDL que falló aunque el módulo lo haya atrapado, o un mensaje de
 * SQL en el error_log. Un ALTER que choca con lo que ya existe ("Duplicate
 * column/key name", que el código usa a propósito como "ya está") no cuenta.
 * También cuenta una sentencia de datos que falló aunque el módulo la haya
 * atrapado sin dejar nada en el error_log (repararTextosGuardados atrapa cada
 * UPDATE por fila en silencio): un candado ahí salía «OK» y la corrida decía
 * «TERMINADO SIN ERRORES». No cuenta el choque con una llave única
 * ("Duplicate entry"), que esos arreglos dejan como estaba a propósito.
 * Devuelve si el paso no consiguió algún candado.
 */
function esqPaso(string $nombre, callable $fn): bool {
    global $errores, $logTemporal, $logLeido, $pasosCandado, $filasBase;
    $desde = count(EsqRegistro::$sentencias);
    $excepcion = null;
    try { $fn(); } catch (\Throwable $e) { $excepcion = $e; }
    $nuevas = array_slice(EsqRegistro::$sentencias, $desde);
    $ddlOk = 0; $ddlFallos = []; $datos = [];
    foreach ($nuevas as $s) {
        $esDdl = preg_match('/^\s*(CREATE|ALTER|DROP|RENAME|TRUNCATE)\b/i', $s['sql']) === 1;
        if ($esDdl) {
            if ($s['ok']) { $ddlOk++; continue; }
            if (preg_match('/Duplicate (column|key) name|already exists|check that column\/key exists/i', (string)$s['error'])) { $ddlOk++; continue; }
            $ddlFallos[] = $s;
        } else {
            $k = esqResumen($s['sql']);
            $datos[$k] ??= ['veces' => 0, 'filas' => 0, 'fallos' => 0, 'error' => null];
            $datos[$k]['veces']++;
            $datos[$k]['filas'] += $s['filas'];
            $filasBase += $s['filas'];
            if (!$s['ok']) { $datos[$k]['fallos']++; $datos[$k]['error'] = $s['error']; }
        }
    }
    $logSql = array_values(array_filter(esqLogNuevo($logTemporal, $logLeido),
        fn($l) => preg_match('/SQLSTATE|PDOException|Fatal|Uncaught/i', $l)));
    $datosMal = array_filter($datos, fn($d) => $d['fallos'] > 0
        && !preg_match('/Duplicate entry|\b1062\b/i', (string)$d['error']));
    $mal = $excepcion !== null || $ddlFallos || $logSql || $datosMal;
    if ($mal) $errores++;
    // Un candado que no llegó: no es un error del esquema, sólo hay que repetir.
    $candado = esqEsCandado($excepcion?->getMessage())
        || array_filter($ddlFallos, fn($s) => esqEsCandado($s['error']))
        || array_filter($datos, fn($d) => esqEsCandado($d['error']))
        || array_filter($logSql, fn($l) => esqEsCandado($l));
    if ($candado) $pasosCandado++;
    printf("%-6s %s  (DDL: %d", $mal ? 'ERROR' : 'OK', $nombre, $ddlOk + count($ddlFallos));
    if ($ddlFallos) printf(", %d con error", count($ddlFallos));
    echo ")\n";
    if ($excepcion) echo "         excepción: " . esqLimpiar(get_class($excepcion) . ': ' . $excepcion->getMessage()) . "\n";
    foreach ($ddlFallos as $s) {
        echo "         SQL: " . esqResumen($s['sql']) . "\n";
        echo "           -> " . esqLimpiar((string)$s['error']) . "\n";
    }
    foreach ($datos as $k => $d) {
        if ($d['filas'] === 0 && $d['fallos'] === 0) continue;   // sin efecto: no se lista
        printf("         datos: %s — %d fila(s)%s\n", $k, $d['filas'],
            $d['fallos'] ? ", {$d['fallos']} con error: " . esqLimpiar((string)$d['error']) : '');
    }
    foreach ($logSql as $l) echo "         registro: " . esqLimpiar(preg_replace('/^\[[^\]]+\]\s*/', '', $l)) . "\n";
    if ($candado) echo "         (la tabla estaba ocupada: se dejó de esperar a los 5 s; una segunda corrida lo reintenta)\n";
    return (bool)$candado;
}
/** Llama un método aunque sea privado (las funciones de esquema lo son). */
function esqLlamar(object|string $objeto, string $metodo, array $args = []): mixed {
    $r = new ReflectionMethod($objeto, $metodo);
    return $r->invokeArgs(is_object($objeto) ? $objeto : null, $args);
}

/**
 * Paso 7: usuarios.id_cliente a VARCHAR(255) si es un VARCHAR más angosto.
 * Misma sentencia que Auth::asegurarAnchoIdCliente, que sólo la corre al
 * asignar la segunda empresa: hasta entonces la columna seguiría cortando en
 * silencio. Si ya es de 255 o más (o TEXT), no se toca.
 */
function esqAnchoIdCliente(PDO $pdo): void {
    $tipo = $pdo->query("SELECT COLUMN_TYPE FROM information_schema.COLUMNS
                          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'id_cliente'")
                ->fetchColumn();
    if (!is_string($tipo) || !preg_match('/^varchar\((\d+)\)/i', $tipo, $m) || (int)$m[1] >= 255) return;
    $pdo->exec("ALTER TABLE usuarios MODIFY `id_cliente` VARCHAR(255) NULL DEFAULT NULL");
}
/**
 * Cuántas cuentas tienen una lista de empresas (claves separadas por coma) que
 * parece cortada: alguna clave más corta que la más larga de la lista, o que
 * no existe en clientes.primera_parte. Devuelve [todas, activas de CLIENTE].
 * Lee las listas pero no imprime ninguna.
 */
function esqListasCortadas(PDO $pdo): array {
    $claves = [];
    foreach ($pdo->query("SELECT primera_parte FROM clientes")->fetchAll(PDO::FETCH_COLUMN) as $c) {
        $claves[strtoupper(trim((string)$c))] = true;
    }
    $todas = 0; $activas = 0;
    $filas = $pdo->query("SELECT rol, activo, id_cliente FROM usuarios WHERE id_cliente LIKE '%,%'")->fetchAll(PDO::FETCH_NUM);
    foreach ($filas as [$rol, $activo, $lista]) {
        $partes = array_values(array_filter(array_map('trim', explode(',', (string)$lista)), 'strlen'));
        if (!$partes) continue;
        $largo = max(array_map('strlen', $partes));
        $cortada = false;
        foreach ($partes as $p) {
            if (strlen($p) < $largo || !isset($claves[strtoupper($p)])) { $cortada = true; break; }
        }
        if (!$cortada) continue;
        $todas++;
        if ($rol === 'CLIENTE' && (int)$activo === 1) $activas++;
    }
    return [$todas, $activas];
}

/** ALTER/CREATE escritos dentro de acciones que escriben datos (ver paso 5). */
$EN_ACCIONES = [
    // [origen en el código, sentencia idéntica e idempotente]
    ['Calidad::getDataCalidad / Inspecciones::guardarInspeccion', "ALTER TABLE equipos ADD COLUMN IF NOT EXISTS comentarios_inspector TEXT NULL"],
    ['Calidad::actualizarCalidad / Inspecciones::guardarInspeccion', "ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_hidrostatica JSON NULL"],
    ['Inspecciones::guardarInspeccion', "ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_carga JSON NULL"],
    ['Inspecciones::guardarInspeccion', "ALTER TABLE equipos ADD COLUMN IF NOT EXISTS horquillas JSON NULL"],
    ['Admin::guardarNormasParaTipo', "ALTER TABLE maquinaria_normas ADD COLUMN IF NOT EXISTS tipo ENUM('acreditada','referencia') NOT NULL DEFAULT 'acreditada' AFTER norma"],
    ['Admin::setPlantillaDictHtml', "ALTER TABLE maquinaria_tipos ADD COLUMN IF NOT EXISTS plantilla_dict_html VARCHAR(100) NULL"],
    ['Personal::listarParticipantes', "ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS control VARCHAR(30) NULL"],
    ['Personal::aprobarParticipante', "ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS qr_codigo VARCHAR(20) NULL"],
    ['Personal::generarCredencial', "ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS credencial_url VARCHAR(500) NULL"],
    ['Personal::listarEmpresas / guardarEmpresaDC3 / actualizarEmpresa / enviarSesionPersonal',
     "ALTER TABLE clientes ADD COLUMN IF NOT EXISTS rfc VARCHAR(20) DEFAULT NULL, ADD COLUMN IF NOT EXISTS representante VARCHAR(200) DEFAULT NULL, ADD COLUMN IF NOT EXISTS direccion VARCHAR(300) DEFAULT NULL, ADD COLUMN IF NOT EXISTS correo_contacto VARCHAR(200) DEFAULT NULL"],
    ['SolicitudesCert::agregarOcupacion', "ALTER TABLE ocupaciones_especificas ADD COLUMN IF NOT EXISTS origen VARCHAR(20) NULL"],
    ['PagosServicios::conAncla', "ALTER TABLE servicios_pagos ADD COLUMN IF NOT EXISTS dia_ancla TINYINT NULL"],
    ['Pnd::sufijoReporte', "ALTER TABLE pnd_inspecciones ADD COLUMN IF NOT EXISTS doc_token VARCHAR(32) NULL"],
    ['ClienteEnvios::registrar', "CREATE TABLE IF NOT EXISTS cliente_envios (
        id INT AUTO_INCREMENT PRIMARY KEY, id_cliente VARCHAR(10) NULL, usuario VARCHAR(100) NULL,
        destinos VARCHAR(500) NULL, documentos TEXT NULL, total INT NOT NULL DEFAULT 0,
        fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_cli (id_cliente)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"],
    ['helpers.php apartarNumero', "CREATE TABLE IF NOT EXISTS numeros_apartados (
        serie VARCHAR(20) NOT NULL, valor VARCHAR(30) NOT NULL, expira DATETIME NOT NULL,
        dueno CHAR(16) NOT NULL DEFAULT '', PRIMARY KEY (serie, valor), KEY idx_expira (expira)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"],
    ['helpers.php apartarNumero', "ALTER TABLE numeros_apartados ADD COLUMN IF NOT EXISTS dueno CHAR(16) NOT NULL DEFAULT ''"],
    ['ValidarQR::esperaPorLimite', "CREATE TABLE IF NOT EXISTS validar_qr_consultas (
        ip VARCHAR(64) NOT NULL, minuto INT UNSIGNED NOT NULL, conteo INT UNSIGNED NOT NULL DEFAULT 0,
        PRIMARY KEY (ip, minuto), KEY idx_minuto (minuto)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"],
    ['api/index.php atenderLlaveEnvio', "CREATE TABLE IF NOT EXISTS bandeja_llaves (
        llave VARCHAR(64) NOT NULL PRIMARY KEY, usuario VARCHAR(50) NOT NULL, accion VARCHAR(60) NOT NULL,
        respuesta MEDIUMTEXT NOT NULL, creado DATETIME NOT NULL, KEY idx_creado (creado)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"],
];

// ── Ejecución ──────────────────────────────────────────────
echo "AVBA — aplicar esquema dinámico   " . date('Y-m-d H:i:s') . " (UTC-6)\n";
echo "PHP " . PHP_VERSION . " · " . count($cargados) . " archivos de api/ · " . count($modulos) . " módulos\n";

$bases = class_exists('Divisiones') ? Divisiones::bases() : ['principal' => DB_NAME];
foreach ($bases as $division => $base) {
    echo "\n== Base de la división «{$division}»\n";
    try {
        $pdo = esqConectar($base, $opciones);
    } catch (\Throwable $e) {
        $errores++;
        echo "ERROR  no se pudo conectar: " . esqLimpiar($e->getMessage()) . "\n";
        continue;
    }
    esqInyectar($pdo, $base);
    $ver = $pdo->query("SELECT VERSION(), @@SESSION.sql_mode, @@character_set_database, @@collation_database")->fetch(PDO::FETCH_NUM);
    echo "MariaDB/MySQL {$ver[0]} · sql_mode «{$ver[1]}» · {$ver[2]} / {$ver[3]}\n";
    $antes = esqFoto($pdo);
    $filasBase = 0;
    echo "Esquema al empezar: " . count(array_filter(array_keys($antes), fn($k) => str_starts_with($k, 'tabla '))) . " tablas"
        . " · usuarios.id_cliente " . ($antes['columna usuarios.id_cliente'] ?? '(no existe)') . "\n";
    // Sólo lectura: también con --solo-revisar.
    try {
        [$cortadas, $cortadasActivas] = esqListasCortadas($pdo);
        if ($cortadas) {
            echo "AVISO  $cortadas cuenta(s) con una lista de empresas que parece cortada"
               . " ($cortadasActivas activa(s) de CLIENTE): la columna usuarios.id_cliente era"
               . " angosta y la segunda clave se guardó incompleta. Reasígnales las empresas"
               . " en Admin → Usuarios (se buscan con: SELECT id, usuario FROM usuarios WHERE id_cliente LIKE '%,%').\n";
        } else {
            echo "Listas de empresas por cuenta: ninguna parece cortada.\n";
        }
    } catch (\Throwable $e) {
        echo "AVISO  no se pudieron revisar las listas de empresas: " . esqLimpiar($e->getMessage()) . "\n";
    }
    echo "\n";

    if (isset($opciones['solo-revisar'])) { echo "(--solo-revisar: no se ejecutó nada)\n"; continue; }

    // 1. Lo que index.php corre al principio de cada petición.
    $textosCandado = esqPaso('index.php: repararTextosGuardados (migración única de textos)', fn() => repararTextosGuardados($pdo));
    if ($textosCandado) {
        // repararTextosGuardados atrapa el UPDATE de cada fila y al final se
        // marca como hecha aunque alguna fila no entrara por un candado. Se
        // quita la marca para que la segunda corrida la repita de verdad (lo
        // ya convertido no vuelve a cambiar: textoEstandar de un texto
        // estándar da el mismo texto).
        try {
            $pdo->prepare("DELETE FROM avba_migraciones WHERE clave = ?")->execute(['texto_estandar_2026_11']);
        } catch (\Throwable $e) {
            echo "         no se pudo quitar la marca texto_estandar_2026_11: " . esqLimpiar($e->getMessage()) . "\n";
        }
    }

    // Inspecciones, tras un ALTER de equipos que no entró (tabla ocupada), deja
    // una marca en la carpeta temporal y no lo reintenta en 120 s, para no
    // hacer esperar cinco segundos a cada inspector que guarda. Aquí sí se
    // quiere reintentar ya: quien corre el script de nuevo es porque la vez
    // anterior hubo candados. Sin quitarla, la segunda corrida decía «OK» sin
    // agregar id_envio ni ensanchar las columnas.
    if (class_exists('Inspecciones') && method_exists('Inspecciones', 'marcaFalloDdl')) {
        try {
            $marca = (string)esqLlamar('Inspecciones', 'marcaFalloDdl');
            if ($marca !== '' && is_file($marca)) {
                @unlink($marca);
                echo "Se quitó la pausa de reintento de Inspecciones (equipos) que dejó un candado anterior.\n";
            }
        } catch (\Throwable $e) {}
    }

    // 7 (va primero: es el que más urge). usuarios.id_cliente a VARCHAR(255).
    esqPaso('usuarios.id_cliente a VARCHAR(255) (cuentas con varias empresas)', fn() => esqAnchoIdCliente($pdo));

    // 2 y 3. Cada módulo: su constructor y sus funciones de esquema.
    $instancias = [];
    foreach ($modulos as $clase) {
        if (!class_exists($clase)) { echo "AVISO  la clase $clase no existe\n"; continue; }
        esqPaso("$clase: constructor", function () use ($clase, $pdo, &$instancias) {
            $instancias[$clase] = new $clase($pdo);
        });
    }
    foreach (array_unique(array_merge($modulos, ['Auth', 'Dispositivos', 'ControlAccesos', 'VistaPortal', 'Huella'])) as $clase) {
        if (!class_exists($clase)) continue;
        $rc = new ReflectionClass($clase);
        foreach ($rc->getMethods() as $m) {
            if ($m->getDeclaringClass()->getName() !== $clase) continue;
            if (!preg_match('/^(ensure|asegurar|migrar|migrate)/i', $m->getName())) continue;
            $req = $m->getNumberOfRequiredParameters();
            $args = null;
            if ($req === 0) $args = [];
            elseif ($req === 1 && $m->isStatic()) {
                $t = $m->getParameters()[0]->getType();
                if ($t instanceof ReflectionNamedType && $t->getName() === 'PDO') $args = [$pdo];
            }
            if ($args === null) continue;   // pide datos (p. ej. una empresa): sólo corre en su acción
            if (!$m->isStatic() && !isset($instancias[$clase])) {
                try { $instancias[$clase] = $rc->newInstance($pdo); } catch (\Throwable $e) { continue; }
            }
            esqPaso("$clase::" . $m->getName(), function () use ($m, $clase, $args, &$instancias) {
                $m->invokeArgs($m->isStatic() ? null : $instancias[$clase], $args);
            });
        }
    }
    // Funciones privadas de esquema que no siguen el patrón de nombre.
    foreach ([['Accesorios', 'ampliarOrden'], ['Accesorios', 'cargarMarcas'], ['Admin', 'ensureColumnsPdf']] as [$clase, $met]) {
        if (isset($instancias[$clase]) && method_exists($instancias[$clase], $met)) {
            esqPaso("$clase::$met", fn() => esqLlamar($instancias[$clase], $met));
        }
    }

    // 4. Las de api/helpers.php.
    foreach (['asegurarQrExtraEquipos', 'ensurePublicado', 'getSmtpConfigTabla', 'directorioCorreosMigrar', 'asegurarTablaTicketsDescarga'] as $fn) {
        if (function_exists($fn)) esqPaso("helpers.php: $fn", fn() => $fn($pdo));
    }

    // 5. Los que viven dentro de acciones que escriben datos.
    foreach ($EN_ACCIONES as [$origen, $sql]) {
        esqPaso("en acción ($origen)", function () use ($pdo, $sql) {
            try {
                $pdo->exec($sql);
            } catch (\PDOException $e) {
                // Tabla que no existe en esta instalación: la acción tampoco correría.
                if (str_contains($e->getMessage(), "doesn't exist")) return;
                throw $e;
            }
        });
    }

    // 6. Reparaciones únicas que se disparan al abrir una pantalla.
    if (isset($instancias['Calidad']) && method_exists($instancias['Calidad'], 'repararEvidenciaCalidad')) {
        esqPaso('Calidad::repararEvidenciaCalidad (al abrir Calidad; una vez por base)',
            fn() => esqLlamar($instancias['Calidad'], 'repararEvidenciaCalidad'));
    }

    // Resultado: qué cambió en el esquema.
    $despues = esqFoto($pdo);
    $nuevos = array_diff_key($despues, $antes);
    $cambiados = [];
    foreach (array_intersect_key($despues, $antes) as $k => $v) if ($antes[$k] !== $v) $cambiados[$k] = $antes[$k] . '  →  ' . $v;
    $quitados = array_diff_key($antes, $despues);
    echo "\nCambios de esquema en esta corrida: " . (count($nuevos) + count($cambiados) + count($quitados)) . "\n";
    if (!$nuevos && !$cambiados && !$quitados) echo "   (sin cambios de esquema: ya estaba al día)\n";
    foreach ($nuevos as $k => $v) echo "   + $k" . ($v !== '' ? "  $v" : '') . "\n";
    foreach ($cambiados as $k => $v) echo "   ~ $k  $v\n";
    foreach ($quitados as $k => $v) echo "   - $k\n";
    echo "Filas de datos tocadas en esta corrida: $filasBase\n";

    // Marcas de migraciones únicas (sólo claves y fechas, nunca el detalle).
    try {
        $marcas = $pdo->query("SELECT clave, aplicada_at, detalle IS NOT NULL AS terminada FROM avba_migraciones ORDER BY clave")->fetchAll(PDO::FETCH_NUM);
        echo "Migraciones únicas (avba_migraciones): ";
        echo $marcas ? implode(', ', array_map(fn($r) => "{$r[0]}" . ($r[2] ? '' : ' (SIN TERMINAR)'), $marcas)) : 'ninguna';
        echo "\n";
    } catch (\Throwable $e) {}
}

// Lo que los módulos escribieron en el error_log pasa al registro de siempre
// (puede traer nombres o folios: por eso no se imprime aquí).
$resto = @file_get_contents($logTemporal);
if ($resto !== false && $resto !== '') {
    $n = substr_count($resto, "\n");
    if ($logOriginal !== '' && @file_put_contents($logOriginal, $resto, FILE_APPEND | LOCK_EX) !== false) {
        echo "\n$n línea(s) de los módulos quedaron en el error_log de PHP ($logOriginal).\n";
    } else {
        echo "\n$n línea(s) de los módulos en el error_log (no se imprimen: pueden traer datos).\n";
    }
}
@unlink($logTemporal);

echo "\n" . ($errores ? "TERMINADO CON $errores PASO(S) CON ERROR." : "TERMINADO SIN ERRORES.") . "\n";
if ($pasosCandado) {
    echo "$pasosCandado paso(s) no consiguieron el candado de su tabla en 5 s (había consultas o"
       . " transacciones abiertas). La sentencia que esperaba no cambió nada: vuelve a correr el script,"
       . " de preferencia en un momento con menos uso; reintenta sólo lo que faltó.\n";
}
exit($errores ? 1 : 0);
