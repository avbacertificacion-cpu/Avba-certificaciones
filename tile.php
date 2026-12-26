<?php
/**
 * AVBA Certificaciones — Proxy interno de teselas (tiles) de OpenStreetMap
 *
 * En algunas redes móviles/DNS de los inspectores, el navegador no logra
 * cargar las teselas directamente desde tile.openstreetmap.org (el mapa se
 * queda en gris). Este proxy las descarga desde el servidor —que sí tiene
 * conectividad estable— y las sirve desde el propio dominio, de modo que el
 * mapa siempre pinta. Las teselas se cachean en disco para respetar la
 * política de uso de OSM y acelerar cargas posteriores.
 *
 * Uso: tile.php?z=<zoom>&x=<col>&y=<fila>
 *
 * No pide sesión (el mapa de la demo de flotilla es público), pero ya no es un
 * proxy abierto: antes cualquiera podía pedir teselas hasta zoom 19 —cientos
 * de miles de millones de combinaciones—, cada una se bajaba de OSM con la
 * identidad de AVBA y se guardaba para siempre, sin tope de disco. Ahora:
 *   · sólo se atiende a las pantallas del sistema (propio sitio o la app);
 *   · cada dirección IP tiene un límite de teselas bajadas de OSM por ventana
 *     de tiempo (las que ya están en la caché no cuentan);
 *   · se guardan sólo hasta zoom 17 y hasta un tope de archivos; lo demás se
 *     sirve sin guardar (el navegador lo conserva 30 días de todos modos).
 */

const TESELA_LIMITE_IP     = 1200;   // teselas bajadas de OSM por IP…
const TESELA_VENTANA       = 300;    // …cada 5 minutos (una oficina detrás de una sola IP cabe de sobra)
const TESELA_Z_MAX_CACHE   = 17;     // más cerca casi no se repiten y son la mayor parte del espacio
const TESELA_MAX_ARCHIVOS  = 20000;  // unos 300 MB con teselas de ~15 KB

function rechazar(int $code, string $msg): void {
    http_response_code($code);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    if ($code === 429) header('Retry-After: ' . TESELA_VENTANA);
    exit($msg);
}

/**
 * ¿La petición viene de una pantalla del sistema? El navegador lo dice con
 * Sec-Fetch-Site; si no lo manda, con Origin o Referer. La app nativa carga
 * las pantallas desde https://localhost (Android) o capacitor://localhost
 * (iOS), así que para el servidor sus teselas son de otro sitio: se reconocen
 * por ese origen. Un WKWebView de iOS puede no mandar ni Referer: sin ninguna
 * de esas cabeceras sólo pasa un navegador interno de iOS (su agente no dice
 * «Safari/»); una página ajena abierta en Safari o Chrome, no.
 *
 * No es una barrera contra quien arme las cabeceras a mano: para eso están el
 * límite por IP y el tope del disco. Sirve para que otro sitio no pueda usar
 * este proxy en los navegadores de sus visitantes.
 */
function deOrigenPropio(): bool {
    $sitio = strtolower(trim((string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '')));
    if ($sitio === 'same-origin' || $sitio === 'same-site') return true;

    $host  = strtolower(trim((string)($_SERVER['HTTP_HOST'] ?? '')));
    $app   = ['https://localhost', 'capacitor://localhost', 'ionic://localhost'];
    $esPropia = function (string $url) use ($host, $app): bool {
        $p = parse_url($url);
        if (!is_array($p) || empty($p['scheme']) || empty($p['host'])) return false;
        $puerto = isset($p['port']) ? ':' . $p['port'] : '';
        if (in_array(strtolower($p['scheme'] . '://' . $p['host'] . $puerto), $app, true)) return true;
        return $host !== '' && strtolower($p['host'] . $puerto) === $host;
    };

    $origin  = trim((string)($_SERVER['HTTP_ORIGIN'] ?? ''));
    $referer = trim((string)($_SERVER['HTTP_REFERER'] ?? ''));
    if ($origin !== '' && $origin !== 'null') return $esPropia($origin);
    if ($referer !== '') return $esPropia($referer);

    // (Un iPad pide la versión de escritorio y se anuncia como «Macintosh».)
    $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
    return (bool)preg_match('/\b(iPhone|iPad|iPod|Macintosh)\b.*AppleWebKit/i', $ua) && stripos($ua, 'Safari/') === false;
}

/**
 * Cuenta una petición de esta IP y dice si todavía está dentro del límite.
 * Un archivo por IP (con su hash, no la dirección) y flock: peticiones en
 * paralelo no se pierden ni se cuentan dos veces. Una IPv6 cuenta por su /64,
 * que es lo que le toca a una casa o a un celular. Si no hay dónde contar, no
 * se bloquea a nadie.
 */
function dentroDelLimite(string $nombre, int $max, int $ventana): bool {
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    $bin = $ip !== '' ? @inet_pton($ip) : false;
    if (is_string($bin) && strlen($bin) === 16) $ip = bin2hex(substr($bin, 0, 8)) . '/64';

    $dir = rtrim(sys_get_temp_dir(), '/\\') . '/avba_limite_' . $nombre;
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        $dir = __DIR__ . '/uploads/tiles/.limite';
        if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) return true;
    }
    // De vez en cuando se borran los contadores que ya vencieron.
    if (mt_rand(1, 500) === 1) {
        foreach ((array)glob($dir . '/*.cnt') as $viejo) {
            if (is_file($viejo) && @filemtime($viejo) < time() - 2 * $ventana) @unlink($viejo);
        }
    }

    $h = @fopen($dir . '/' . substr(hash('sha256', $ip . '|' . __DIR__), 0, 32) . '.cnt', 'c+');
    if (!$h) return true;
    try {
        if (!flock($h, LOCK_EX)) return true;
        [$inicio, $n] = array_map('intval', array_pad(explode(' ', trim((string)stream_get_contents($h))), 2, 0));
        $ahora = time();
        if ($ahora - $inicio >= $ventana || $inicio > $ahora) { $inicio = $ahora; $n = 0; }
        $n++;
        ftruncate($h, 0);
        rewind($h);
        fwrite($h, $inicio . ' ' . $n);
        fflush($h);
        return $n <= $max;
    } finally {
        flock($h, LOCK_UN);
        fclose($h);
    }
}

/** Teselas guardadas (cuenta hasta $tope + 1: no hace falta saber más). */
function contarTeselas(string $raiz, int $tope): int {
    $n = 0;
    if (!is_dir($raiz)) return 0;
    try {
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($raiz, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if ($f->isFile() && substr($f->getFilename(), -4) === '.png' && ++$n > $tope) break;
        }
    } catch (\Throwable $e) {
        return $tope + 1;   // si no se puede contar, no se guarda más
    }
    return $n;
}

/**
 * Aparta lugar para una tesela nueva en la caché. Lleva la cuenta en
 * uploads/tiles/.conteo (con flock) y la rehace contando archivos una vez al
 * día —o la primera vez, que es cuando se encuentra la caché que creció sin
 * tope—, para no fiarse de una cuenta vieja si alguien borró teselas.
 */
function reservarLugarTesela(string $raiz): bool {
    if (!is_dir($raiz) && !@mkdir($raiz, 0755, true) && !is_dir($raiz)) return false;
    $h = @fopen($raiz . '/.conteo', 'c+');
    if (!$h) return false;
    try {
        if (!flock($h, LOCK_EX)) return false;
        [$n, $contado] = array_map('intval', array_pad(explode(' ', trim((string)stream_get_contents($h))), 2, 0));
        if ($contado < time() - 86400) {
            $n = contarTeselas($raiz, TESELA_MAX_ARCHIVOS);
            $contado = time();
        }
        $hay = $n < TESELA_MAX_ARCHIVOS;
        if ($hay) $n++;
        ftruncate($h, 0);
        rewind($h);
        fwrite($h, $n . ' ' . $contado);
        fflush($h);
        return $hay;
    } finally {
        flock($h, LOCK_UN);
        fclose($h);
    }
}

$z = isset($_GET['z']) ? (int)$_GET['z'] : -1;
$x = isset($_GET['x']) ? (int)$_GET['x'] : -1;
$y = isset($_GET['y']) ? (int)$_GET['y'] : -1;

// Validar rangos válidos de una tesela XYZ
$max = (1 << max(min($z, 19), 0)) - 1;
if ($z < 0 || $z > 19 || $x < 0 || $y < 0 || $x > $max || $y > $max) {
    rechazar(400, 'Parámetros de tesela inválidos.');
}

if (!deOrigenPropio()) rechazar(403, 'Sólo para los mapas del sistema.');

$raizCache = __DIR__ . '/uploads/tiles';
$cacheDir  = $raizCache . '/' . $z . '/' . $x;
$cacheFile = $cacheDir . '/' . $y . '.png';

function servirTesela(string $bytes): void {
    header('Content-Type: image/png');
    header('Cache-Control: public, max-age=2592000'); // 30 días
    echo $bytes;
    exit;
}

// 1) Servir desde caché si existe y es reciente (30 días). No cuenta contra el
//    límite por IP: no le cuesta nada a OSM, y varias personas que salen por
//    la misma IP (una oficina detrás de un NAT, el CGNAT de un operador móvil)
//    recorren juntas muchas teselas ya guardadas. Antes se contaba primero y
//    2 o 3 usuarios moviendo el mapa a la vez podían quedarse en gris.
if (is_file($cacheFile) && (time() - filemtime($cacheFile)) < 2592000) {
    $bytes = @file_get_contents($cacheFile);
    if ($bytes !== false && $bytes !== '') servirTesela($bytes);
}

// 2) Límite por IP: sólo para lo que hay que bajar de OSM. Si ya se pasó, una
//    copia vieja de la caché sigue sirviendo; si no hay, 429.
if (!dentroDelLimite('teselas', TESELA_LIMITE_IP, TESELA_VENTANA)) {
    $viejo = is_file($cacheFile) ? @file_get_contents($cacheFile) : false;
    if ($viejo !== false && $viejo !== '') servirTesela($viejo);
    rechazar(429, 'Demasiadas teselas pedidas desde esta conexión. Espera unos minutos.');
}

// 3) Descargar desde OpenStreetMap (con User-Agent identificable, requerido)
$url = "https://tile.openstreetmap.org/{$z}/{$x}/{$y}.png";
$bytes = '';
if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 6,
        CURLOPT_TIMEOUT        => 12,
        CURLOPT_USERAGENT      => 'AVBA-Certificaciones/1.0 (+https://gestion.avba.com.mx)',
        CURLOPT_HTTPHEADER     => ['Referer: https://gestion.avba.com.mx'],
    ]);
    $resp = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($resp !== false && $code === 200) $bytes = $resp;
}

// 4) Fallback: si falló la descarga pero hay una copia cacheada vieja, úsala
if ($bytes === '' && is_file($cacheFile)) {
    $viejo = @file_get_contents($cacheFile);
    if ($viejo !== false && $viejo !== '') servirTesela($viejo);
}

if ($bytes === '') {
    http_response_code(502);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    exit('No se pudo obtener la tesela del mapa.');
}

// 5) Guardar en caché (mejor esfuerzo) y servir. Una tesela vieja se
//    reemplaza; una nueva, sólo hasta zoom 17 y si queda lugar.
if (is_file($cacheFile)) {
    @file_put_contents($cacheFile, $bytes);
} elseif ($z <= TESELA_Z_MAX_CACHE && reservarLugarTesela($raizCache)) {
    if (!is_dir($cacheDir)) @mkdir($cacheDir, 0755, true);
    if (is_dir($cacheDir)) @file_put_contents($cacheFile, $bytes);
}

servirTesela($bytes);
