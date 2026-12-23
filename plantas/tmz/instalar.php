<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — instalar una planta nueva (CDU…)

   Cada planta es una copia del sistema en su propia carpeta (public_html/controlaccesos-cdu) con su PROPIA base de
   datos. El despliegue publica el código, pero no config/config.php (vive sólo en el servidor). Esta página lo crea
   sin tener que editar archivos en el hosting:
     1. En hPanel se crea una base de datos MySQL NUEVA y vacía para la planta (con su usuario y contraseña).
     2. Aquí se escriben esos datos y la CLAVE_INSTALACION de la planta ATC (la de su config.php: así sólo
        Administración AVBA puede instalar).
     3. La página prueba la conexión, revisa que la base esté vacía (o que ya sea de esta plataforma) y que no sea la de otra planta,
        y escribe config/config.php con lo mismo que el de ATC (sesiones, clave de instalación) salvo la base, la dirección, las
        carpetas y la hora, si esta planta está en otra zona (sus turnos y sus reportes van con ella).
     4. Después se entra en login.html con la cuenta de Administración AVBA de ATC que ve todas las plantas (api/CuentasPlantas.php);
        si no hay ninguna, ahí mismo se crea la primera de esta planta (con la misma clave).
   En cuanto existe config/config.php esta página ya no hace nada (sólo dice que la planta está instalada).
   Sin datos de personas; los intentos fallidos se limitan (10 por hora).
   ══════════════════════════════════════════════════════════════ */
declare(strict_types=1);
require_once __DIR__ . '/api/Planta.php';

header('Content-Type: text/html; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');

$CONFIG = __DIR__ . '/config/config.php';
$ATC = dirname(__DIR__) . '/controlaccesos/config/config.php';
$planta = Planta::nombre();
$carpeta = basename(__DIR__);

function e(string $s): string { return htmlspecialchars($s, ENT_QUOTES, 'UTF-8'); }
function pagina(string $titulo, string $cuerpo): void {
    global $planta;
    echo '<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
       . '<meta name="robots" content="noindex"><title>' . e($titulo) . ' · Control de Accesos · AVBA</title>'
       . '<link rel="stylesheet" href="css/ca.css"><style>main{max-width:560px}.campo small{display:block;color:var(--sub,#666);margin-top:3px}'
       . 'ol{padding-left:20px}ol li{margin:6px 0}code{background:#f1f1f1;padding:1px 5px;border-radius:5px}</style></head><body>'
       . '<header class="cab"><img src="assets/logos/avba.png" alt="AVBA"><h1>Control de Accesos · Planta ' . e($planta) . '</h1>'
       . '<p>Instalación de la planta</p></header><main>' . $cuerpo . '</main></body></html>';
    exit;
}

/* ── Ya instalada: nada que hacer ── */
if (is_file($CONFIG)) {
    pagina('Planta instalada', '<div class="card"><h2>La planta ' . e($planta) . ' ya está instalada</h2>'
        . '<p>Esta página sólo sirve antes de instalarla. Para entrar usa el inicio de sesión.</p>'
        . '<p style="margin-top:14px"><a class="btn" href="login.html">Iniciar sesión</a></p></div>');
}

/* ── Sin la configuración de ATC no se puede comprobar quién instala ── */
if (Planta::clave() === '' || !is_file($ATC)) {
    pagina('Instalar', '<div class="card"><h2>No se puede instalar desde aquí</h2>'
        . '<p>Esta página instala una planta nueva (en su carpeta <code>controlaccesos-…</code>) usando la clave de instalación de la planta ATC, '
        . 'y no encontró su configuración. Crea <code>config/config.php</code> a mano a partir de <code>config/config.example.php</code>.</p></div>');
}

/* ── Sin sus reglas trabajaría con las de ATC ── */
if (!Planta::completa()) {
    pagina('Instalar', '<div class="card"><h2>Falta el archivo de reglas de la planta</h2><p>No está (o no se entiende) <code>api/plantas/' . e(Planta::clave())
        . '.json</code>: se publica con el proyecto de la planta.</p></div>');
}

/* ── La hora de la planta: la de ATC, o la de su zona ── */
$ZONAS = array_filter([
    'America/Mexico_City'   => 'Centro (Ciudad de México, Monterrey, San Luis Potosí, Querétaro…)',
    'America/Cancun'        => 'Quintana Roo (una hora más que el centro)',
    'America/Mazatlan'      => 'Sinaloa, Nayarit y Baja California Sur (una hora menos)',
    'America/Hermosillo'    => 'Sonora (una hora menos)',
    'America/Tijuana'       => 'Baja California (dos horas menos; cambia en verano)',
    'America/Ciudad_Juarez' => 'Ciudad Juárez (una hora menos; cambia en verano)',
    'America/Matamoros'     => 'Frontera de Tamaulipas, Nuevo León y Coahuila (cambia en verano)',
], fn($z) => in_array($z, timezone_identifiers_list(), true), ARRAY_FILTER_USE_KEY);
$zonaAtc = (string)(Planta::definesDe($ATC)['ZONA_HORARIA'] ?? '');
if ($zonaAtc !== '' && !isset($ZONAS[$zonaAtc])) $ZONAS[$zonaAtc] = 'La de la planta ATC (' . $zonaAtc . ')';

/* ── Límite de intentos (sin base de datos todavía: un archivo en la carpeta de la plataforma) ── */
$dirTmp = __DIR__ . '/uploads/accesos/tmp';
if (!is_dir($dirTmp)) @mkdir($dirTmp, 0755, true);
$archivoIntentos = $dirTmp . '/instalar_intentos.json';
function intentos(string $archivo): array {
    $j = @file_get_contents($archivo);
    $l = is_string($j) ? json_decode($j, true) : null;
    $hace = time() - 3600;
    return array_values(array_filter(is_array($l) ? $l : [], fn($t) => is_int($t) && $t > $hace));
}
function anotarIntento(string $archivo): void {
    $l = intentos($archivo);
    $l[] = time();
    @file_put_contents($archivo, json_encode(array_slice($l, -50)), LOCK_EX);
}

$err = '';
$v = ['host' => 'localhost', 'base' => '', 'usuario' => '', 'clave_atc' => '', 'zona' => $zonaAtc !== '' ? $zonaAtc : 'America/Mexico_City'];
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    foreach (['host', 'base', 'usuario'] as $k) $v[$k] = trim((string)($_POST[$k] ?? ''));
    if (isset($ZONAS[(string)($_POST['zona'] ?? '')])) $v['zona'] = (string)$_POST['zona'];
    $pass = (string)($_POST['pass'] ?? '');
    $claveAtc = (string)($_POST['clave_atc'] ?? '');
    if (count(intentos($archivoIntentos)) >= 10) {
        $err = 'Demasiados intentos fallidos. Espera una hora y vuelve a intentarlo.';
    } elseif (!preg_match('/^[A-Za-z0-9_.-]{1,100}$/', $v['host']) || !preg_match('/^[A-Za-z0-9_]{1,64}$/', $v['base'])
              || !preg_match('/^[A-Za-z0-9_.-]{1,80}$/', $v['usuario']) || $pass === '' || strlen($pass) > 200) {
        $err = 'Revisa los datos de la base: el nombre y el usuario sólo llevan letras, números y guion bajo (como los muestra hPanel).';
    } else {
        // La configuración de ATC: su clave de instalación autoriza; de ella se copia lo demás (las sesiones).
        // Se carga tal cual (es el archivo del propio servidor): esta carpeta todavía no tiene el suyo
        $atc = (static function (string $f): array {
            ob_start();
            try { include $f; } catch (\Throwable $e) {} finally { ob_end_clean(); }
            $c = fn(string $k) => defined($k) ? (string)constant($k) : '';
            return ['clave' => $c('CLAVE_INSTALACION'), 'base' => $c('DB_NAME'), 'sitio' => $c('SITE_URL'), 'ttl' => (int)($c('TOKEN_TTL') ?: 43200)];
        })($ATC);
        $claveReal = $atc['clave'];
        $baseAtc = $atc['base'];
        usleep(800000);                              // cada intento cuesta casi un segundo
        if (strlen($claveReal) < 8 || $claveReal === 'cambia-esta-clave' || !hash_equals($claveReal, $claveAtc)) {
            anotarIntento($archivoIntentos);
            $err = 'La clave de instalación no coincide con la de la planta ATC (CLAVE_INSTALACION de su config/config.php).';
        } elseif ($baseAtc !== '' && strcasecmp($baseAtc, $v['base']) === 0) {
            $err = 'Ésa es la base de datos de la planta ATC. Cada planta necesita la suya: crea en hPanel una base nueva y vacía para ' . $planta . '.';
        } elseif ($deOtra = array_values(array_filter(glob(dirname(__DIR__) . '/controlaccesos*/config/config.php') ?: [],
                  fn($f) => $f !== $ATC && strcasecmp((string)(Planta::definesDe($f)['DB_NAME'] ?? ''), $v['base']) === 0))) {
            $err = 'Ésa es la base de datos de otra planta (' . basename(dirname($deOtra[0], 2)) . '). Cada planta necesita la suya: crea en hPanel una base nueva y vacía para ' . $planta . '.';
        } else {
            try {
                $pdo = new PDO('mysql:host=' . $v['host'] . ';dbname=' . $v['base'] . ';charset=utf8mb4', $v['usuario'], $pass,
                               [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 8]);
                $tablas = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
                // Vacía, o ya de esta plataforma (tiene sus tablas de cuentas y de ajustes): nunca la de otro sistema
                $propia = in_array('ca_ajustes', $tablas, true) && in_array('usuarios', $tablas, true) && in_array('accesos_registros', $tablas, true);
                if ($tablas && !$propia) {
                    $err = 'Esa base de datos ya tiene tablas de otro sistema (' . count($tablas) . '). Crea en hPanel una base nueva y vacía para ' . $planta . '.';
                }
            } catch (\Throwable $ex) {
                anotarIntento($archivoIntentos);
                $err = 'No se pudo conectar a esa base de datos: revisa el nombre, el usuario y la contraseña (como los diste de alta en hPanel).';
            }
        }
        if ($err === '') {
            // El sitio de esta planta: el de ATC con su carpeta
            $sitioAtc = $atc['sitio'];
            $sitio = $sitioAtc !== '' ? preg_replace('#/controlaccesos/?$#', '/' . $carpeta, rtrim($sitioAtc, '/')) : '';
            if ($sitio === '' || $sitio === rtrim($sitioAtc, '/')) {
                $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
                $sitio = ($https ? 'https' : 'http') . '://' . preg_replace('/[^A-Za-z0-9.:-]/', '', (string)($_SERVER['HTTP_HOST'] ?? 'localhost')) . '/' . $carpeta;
            }
            $ttl = $atc['ttl'] > 0 ? $atc['ttl'] : 43200;
            $php = "<?php\n"
                 . "/**\n * AVBA Control de Accesos — configuración de la planta " . str_replace('*/', '', $planta) . " (carpeta " . $carpeta . ").\n"
                 . " * La escribió instalar.php el " . date('Y-m-d H:i') . ". Vive sólo en el servidor: no se sube al repositorio.\n */\n"
                 . "define('DB_HOST', " . var_export($v['host'], true) . ");\n"
                 . "define('DB_NAME', " . var_export($v['base'], true) . ");\n"
                 . "define('DB_USER', " . var_export($v['usuario'], true) . ");\n"
                 . "define('DB_PASS', " . var_export($pass, true) . ");\n"
                 . "// La misma de la planta ATC: con ella se crea la primera cuenta de Administración (login.html)\n"
                 . "define('CLAVE_INSTALACION', " . var_export($claveReal, true) . ");\n"
                 . "define('TOKEN_TTL', " . $ttl . ");\n"
                 . "define('SITE_URL', " . var_export($sitio, true) . ");\n"
                 . "define('UPLOAD_DIR', __DIR__ . '/../uploads/');\n"
                 . "// La hora de la planta: la de sus turnos, sus registros y sus reportes\n"
                 . "date_default_timezone_set(" . var_export($v['zona'], true) . ");\n";
            $tmp = $CONFIG . '.' . bin2hex(random_bytes(4)) . '.tmp';
            $escrito = @file_put_contents($tmp, $php, LOCK_EX) === strlen($php);
            if ($escrito) @chmod($tmp, 0640);
            if ($escrito && @rename($tmp, $CONFIG)) {
                pagina('Planta instalada', '<div class="card"><h2>Listo: la planta ' . e($planta) . ' quedó instalada</h2>'
                    . '<p>Ya tiene su propia base de datos. Lo que sigue:</p>'
                    . '<ol><li>Toca «Entrar» y usa tu cuenta de <b>Administración AVBA de la planta ATC</b> (la que ve todas las plantas), con su mismo usuario y contraseña. '
                    . 'Si no hay ninguna así, esa página ofrece crear la primera cuenta de ' . e($planta) . ' con la misma clave de instalación.</li>'
                    . '<li>Ya dentro, en «Cuentas» das de alta a los guardias de ' . e($planta) . ' y en «Personal y permisos» cargas su base del personal.</li></ol>'
                    . '<p style="margin-top:14px"><a class="btn" href="login.html">Entrar</a></p></div>');
            }
            @unlink($tmp);
            $err = 'No se pudo escribir config/config.php en el servidor (permisos de la carpeta config). Créalo a mano a partir de config/config.example.php.';
        }
    }
}

$cuerpo = '<form class="card" method="post" autocomplete="off">'
    . '<h2>Instalar la planta ' . e($planta) . '</h2>'
    . '<p>Esta planta tiene su <b>propia base de datos</b>: su personal, sus registros y sus cuentas no se mezclan con los de otra. Antes de seguir:</p>'
    . '<ol><li>En <b>hPanel → Bases de datos → Administración</b>, crea una base de datos MySQL <b>nueva</b> para ' . e($planta) . ' (por ejemplo «controlaccesos_' . e(Planta::clave()) . '») con su usuario y una contraseña.</li>'
    . '<li>Escribe aquí esos mismos datos.</li></ol>'
    . ($err !== '' ? '<div class="aviso mal" role="alert" style="margin:12px 0">' . e($err) . '</div>' : '')
    . '<div class="campo"><label for="base">Nombre de la base de datos</label><input id="base" name="base" required maxlength="64" value="' . e($v['base']) . '" autocapitalize="none" spellcheck="false">'
    . '<small>Como lo muestra hPanel, con su prefijo (p. ej. u000000000_controlaccesos_' . e(Planta::clave()) . ').</small></div>'
    . '<div class="campo"><label for="usuario">Usuario de la base de datos</label><input id="usuario" name="usuario" required maxlength="80" value="' . e($v['usuario']) . '" autocapitalize="none" spellcheck="false"></div>'
    . '<div class="campo"><label for="pass">Contraseña de la base de datos</label><input id="pass" name="pass" type="password" required maxlength="200" autocomplete="new-password"></div>'
    . '<div class="campo"><label for="host">Servidor de la base</label><input id="host" name="host" required maxlength="100" value="' . e($v['host']) . '" autocapitalize="none" spellcheck="false">'
    . '<small>Casi siempre «localhost» (déjalo así si no sabes).</small></div>'
    . '<div class="campo"><label for="zona">Hora de la planta</label><select id="zona" name="zona">'
    . implode('', array_map(fn($z, $t) => '<option value="' . e($z) . '"' . ($z === $v['zona'] ? ' selected' : '') . '>' . e($t) . '</option>', array_keys($ZONAS), $ZONAS))
    . '</select><small>Con ella van sus turnos, sus registros y sus reportes.</small></div>'
    . '<div class="campo"><label for="clave_atc">Clave de instalación de la planta ATC</label><input id="clave_atc" name="clave_atc" type="password" required maxlength="200" autocomplete="off">'
    . '<small>La CLAVE_INSTALACION del config.php de ATC (la que usaste para crear la primera cuenta de ATC). Sólo Administración AVBA la conoce.</small></div>'
    . '<button class="btn ancho" type="submit">Instalar la planta ' . e($planta) . '</button></form>';
pagina('Instalar la planta ' . $planta, $cuerpo);
