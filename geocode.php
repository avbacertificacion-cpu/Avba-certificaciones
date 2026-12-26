<?php
/**
 * AVBA Certificaciones — Proxy interno de geocodificación (Nominatim / OSM)
 *
 * El navegador no puede llamar directamente a nominatim.openstreetmap.org
 * porque la política de seguridad (CSP: connect-src 'self') sólo permite
 * peticiones al propio dominio. Este endpoint reenvía la consulta desde el
 * servidor —que sí tiene salida a internet y un User-Agent identificable,
 * requerido por Nominatim— y devuelve el mismo JSON.
 *
 * Uso:
 *   geocode.php?q=<dirección>              → búsqueda (autocomplete)
 *   geocode.php?lat=<lat>&lon=<lon>        → geocodificación inversa
 *
 * Ya no es un proxy abierto: antes reenviaba a Nominatim cualquier consulta de
 * cualquiera, sin límite, con la identidad de AVBA (y Nominatim bloquea la IP
 * que se pasa de una petición por segundo, lo que dejaría sin direcciones a
 * los inspectores). Ahora sólo atiende a las pantallas del sistema, cada IP
 * tiene un límite y hacia Nominatim sale como mucho una consulta por segundo.
 * Si se pasa de algo, contesta vacío ([] o {}), que las pantallas ya tratan
 * como «sin resultados».
 */

const GEO_LIMITE_IP  = 120;   // consultas por IP…
const GEO_VENTANA    = 300;   // …cada 5 minutos
const GEO_ESPERA_MAX = 3.0;   // segundos que una consulta espera su turno hacia Nominatim

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
// La app móvil llama desde su propio origen (ver api/index.php)
$origenApp = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origenApp, ['capacitor://localhost', 'https://localhost', 'ionic://localhost'], true)) {
    header('Access-Control-Allow-Origin: ' . $origenApp);
    header('Vary: Origin');
}

/**
 * ¿La petición viene de una pantalla del sistema? Igual que en tile.php: el
 * navegador lo dice con Sec-Fetch-Site; si no, Origin o Referer (la app
 * nativa llama desde https://localhost o capacitor://localhost). Sin ninguna
 * de esas cabeceras sólo pasa un navegador interno de iOS.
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
 * Directorio para los contadores: el temporal del sistema o, si no se puede
 * escribir ahí, uno dentro de uploads/ (uploads/.htaccess no los sirve).
 */
function dirContadores(string $nombre): ?string {
    $dir = rtrim(sys_get_temp_dir(), '/\\') . '/avba_limite_' . $nombre;
    if (is_dir($dir) || @mkdir($dir, 0700, true) || is_dir($dir)) return $dir;
    $dir = __DIR__ . '/uploads/tiles/.limite_' . $nombre;
    if (is_dir($dir) || @mkdir($dir, 0755, true) || is_dir($dir)) return $dir;
    return null;
}

/**
 * Cuenta una consulta de esta IP y dice si todavía está dentro del límite.
 * Un archivo por IP (con su hash, no la dirección) y flock: las consultas en
 * paralelo no se pierden. Una IPv6 cuenta por su /64. Si no hay dónde
 * contar, no se bloquea a nadie.
 */
function dentroDelLimite(string $nombre, int $max, int $ventana): bool {
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    $bin = $ip !== '' ? @inet_pton($ip) : false;
    if (is_string($bin) && strlen($bin) === 16) $ip = bin2hex(substr($bin, 0, 8)) . '/64';

    $dir = dirContadores($nombre);
    if ($dir === null) return true;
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

/**
 * Turno hacia Nominatim: como mucho una consulta por segundo desde este
 * servidor, sumando a todos los usuarios (su política de uso). Se espera el
 * turno hasta GEO_ESPERA_MAX segundos; si no llega, false y se contesta vacío.
 */
function turnoNominatim(): bool {
    $dir = dirContadores('geocode');
    if ($dir === null) return true;
    $h = @fopen($dir . '/turno', 'c+');
    if (!$h) return true;
    $desde = microtime(true);
    try {
        while (!flock($h, LOCK_EX | LOCK_NB)) {
            if (microtime(true) - $desde > GEO_ESPERA_MAX) return false;
            usleep(50000);
        }
        $ultima = (float)trim((string)stream_get_contents($h));
        $falta  = $ultima + 1.0 - microtime(true);
        if ($falta > GEO_ESPERA_MAX) $falta = 0.0;    // reloj movido: no esperar de más
        if ($falta > 0) usleep((int)ceil($falta * 1000000));
        ftruncate($h, 0);
        rewind($h);
        fwrite($h, sprintf('%.3F', microtime(true)));
        fflush($h);
        return true;
    } finally {
        flock($h, LOCK_UN);
        fclose($h);
    }
}

function pedirNominatim(string $url): string {
    if (!function_exists('curl_init')) return '';
    if (!turnoNominatim()) return '';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 6,
        CURLOPT_TIMEOUT        => 12,
        CURLOPT_USERAGENT      => 'AVBA-Certificaciones/1.0 (+https://gestion.avba.com.mx)',
        CURLOPT_HTTPHEADER     => ['Accept: application/json', 'Referer: https://gestion.avba.com.mx'],
    ]);
    $resp = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ($resp !== false && $code === 200) ? $resp : '';
}

$q   = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
$lat = is_string($_GET['lat'] ?? null) ? $_GET['lat'] : '';
$lon = is_string($_GET['lon'] ?? null) ? $_GET['lon'] : '';

// Qué se contesta cuando no hay resultado: lo mismo que ya esperan las pantallas.
$vacio = $q !== '' ? '[]' : '{}';
if ($q === '' && ($lat === '' || $lon === '')) {
    http_response_code(400);
    echo json_encode(['error' => 'Faltan parámetros (q o lat/lon).']);
    exit;
}
if (!deOrigenPropio()) {
    http_response_code(403);
    echo $vacio;
    exit;
}
if (!dentroDelLimite('geocode', GEO_LIMITE_IP, GEO_VENTANA)) {
    http_response_code(429);
    header('Retry-After: ' . GEO_VENTANA);
    echo $vacio;
    exit;
}

if ($q !== '') {
    if (strlen($q) > 300) { echo '[]'; exit; }
    $url = 'https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=es&q='
         . rawurlencode($q);
    $out = pedirNominatim($url);
    echo ($out !== '') ? $out : '[]';
    exit;
}

// Validar que sean coordenadas numéricas
if (!is_numeric($lat) || !is_numeric($lon)) { echo '{}'; exit; }
$la = (float)$lat; $lo = (float)$lon;
if ($la < -90 || $la > 90 || $lo < -180 || $lo > 180) { echo '{}'; exit; }
$url = 'https://nominatim.openstreetmap.org/reverse?format=json&accept-language=es'
     . '&lat=' . rawurlencode($lat) . '&lon=' . rawurlencode($lon);
$out = pedirNominatim($url);
echo ($out !== '') ? $out : '{}';
