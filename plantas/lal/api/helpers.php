<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — funciones de apoyo

   Tomadas del Sistema de Gestión (api/helpers.php de la rama principal),
   sólo las que usa esta plataforma: conexión a la base PROPIA, respuesta
   JSON, token de sesión, texto estándar y compresión de fotos.
   ══════════════════════════════════════════════════════════════ */

/* ── Conexión a la base propia de Control de Accesos ───────────
   Los datos salen de config/config.php (sólo en el servidor). Va aquí y no en
   config/ porque el despliegue no publica esa carpeta. */
class Database {
    private static ?PDO $instancia = null;

    /* El hosting acepta 20 conexiones NUEVAS por segundo a la base, entre todas las plantas y el Sistema de Gestión; las que pasan de ahí las
       rechaza en ese instante («[2002] Operation not permitted»: ~/.logs/mysql_connection_limit.log). No es una falla: al segundo siguiente ya
       las acepta. Por eso se espera un momento (con algo de azar, para que no regresen todas juntas) y se intenta otra vez, hasta dos: la
       persona no lo nota. Otro error (la base apagada, una contraseña equivocada) no se reintenta. */
    private const ESPERAS_MS = [300, 800];
    /** ¿Es de esos rechazos de un momento? También los límites del propio MySQL: demasiadas conexiones a la vez (1040, 1203, 1226). */
    public static function deUnMomento(\Throwable $e): bool {
        return (bool)preg_match('/\[2002\] Operation not permitted|\[(?:1040|1203|1226)\]/', $e->getMessage());
    }
    /** Abre una conexión; si la rechazan por un momento, espera y lo intenta otra vez. Lo demás (o si sigue igual): su PDOException. */
    public static function abrir(string $dsn, string $usuario, string $pass, array $opciones): PDO {
        for ($n = 0; ; $n++) {
            try {
                return new PDO($dsn, $usuario, $pass, $opciones);
            } catch (PDOException $e) {
                if (!isset(self::ESPERAS_MS[$n]) || !self::deUnMomento($e)) throw $e;
                usleep((self::ESPERAS_MS[$n] + random_int(0, 300)) * 1000);
            }
        }
    }

    public static function conexion(): PDO {
        if (self::$instancia === null) {
            $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
            try {
                self::$instancia = self::abrir($dsn, DB_USER, DB_PASS, [
                    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES   => false,
                    // La hora de la planta: la de su config.php (date_default_timezone_set). PHP y la base dicen siempre la misma
                    PDO::MYSQL_ATTR_INIT_COMMAND => "SET time_zone = '" . date('P') . "'",
                ]);
            } catch (PDOException $e) {
                error_log('[Database] ' . $e->getMessage());
                respuesta(['status' => 'error', 'message' => 'No se pudo conectar a la base de datos.'], 500);
            }
        }
        return self::$instancia;
    }
}

/** Devuelve una respuesta JSON y termina. */
function respuesta(array $data, int $codigo = 200): void {
    while (ob_get_level() > 0) ob_end_clean();       // lo que se haya colado antes (ver api/index.php)
    http_response_code($codigo);
    $json = (string)json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    // Comprimida (gzip) si el teléfono la acepta y vale la pena: menos datos móviles (la base del personal
    // baja de unos 90 KB a unos 20 KB)
    if (strlen($json) > 1024 && function_exists('gzencode') && !headers_sent() && !ini_get('zlib.output_compression')
        && stripos((string)($_SERVER['HTTP_ACCEPT_ENCODING'] ?? ''), 'gzip') !== false) {
        $gz = gzencode($json, 6);
        if ($gz !== false) {
            header('Content-Encoding: gzip');
            header('Vary: Accept-Encoding');
            header('Content-Length: ' . strlen($gz));
            echo $gz;
            exit;
        }
    }
    header('Vary: Accept-Encoding');
    echo $json;
    exit;
}

/** Token de sesión seguro (64 caracteres hexadecimales). */
function generarToken(): string {
    return bin2hex(random_bytes(32));
}

/**
 * La cuenta de una sesión vigente, o null. Cada equipo tiene su propia sesión
 * (tabla sesiones_usuario): entrar en la computadora no cierra la del teléfono.
 */
function validarToken(PDO $pdo, ?string $token): ?array {
    $token = trim((string)$token);
    if ($token === '' || strlen($token) > 100) return null;
    // Con el turno (guardias de día o de noche) y el modo (equipos fijos de entrada o salida) de la
    // cuenta; si una base vieja todavía no tiene esas columnas, sin ellos.
    foreach (['u.turno, u.modo', 'u.turno, NULL AS modo', 'NULL AS turno, NULL AS modo'] as $colTurno) {
        try {
            $st = $pdo->prepare(
                "SELECT u.id, u.usuario, u.rol, u.nombre, $colTurno
                   FROM sesiones_usuario s
                   INNER JOIN usuarios u ON u.id = s.usuario_id
                  WHERE s.token = ? AND s.expira > ? AND u.activo = 1"
            );
            $st->execute([$token, date('Y-m-d H:i:s')]);
            $usr = $st->fetch(PDO::FETCH_ASSOC);
            return $usr ?: null;
        } catch (\Throwable $e) {
            // sin la columna turno: se intenta sin ella; sin tablas: no hay sesión
        }
    }
    return null;
}

/**
 * La sesión que manda la pantalla: «Authorization: Bearer …». En la dirección (?token=) sólo vale en descargar.php, que se abre en otra pestaña o como imagen:
 * si alguien comparte ese enlace, con él ya no se entra a la API (ver la nómina, las cuentas…).
 */
function tokenDePeticion(): ?string {
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/Bearer\s+(\S+)/i', $h, $m)) return $m[1];
    return basename((string)($_SERVER['SCRIPT_NAME'] ?? '')) === 'descargar.php' && is_string($_GET['token'] ?? null) ? $_GET['token'] : null;
}
/**
 * (LAL, cuidado 72) La sesión de la llave de las descargas, la que va en la dirección de descargar.php (js/llave-descarga.js: «d» y el SHA-256 de la sesión). De la llave no se puede sacar la sesión: quien reciba
 * ese enlace no entra como esa cuenta. Lo que no es una llave se toma como la sesión: así la manda una página abierta desde antes de publicar esto. null: la sesión ya no está.
 */
function sesionDeLlave(PDO $pdo, ?string $llave): ?string {
    if (!preg_match('/^d[0-9a-f]{64}$/', (string)$llave)) return $llave;
    $st = $pdo->prepare("SELECT token FROM sesiones_usuario WHERE SHA2(CONCAT('descargas ', token), 256) = ? AND expira > ? LIMIT 1");
    $st->execute([substr((string)$llave, 1), date('Y-m-d H:i:s')]);
    $t = $st->fetchColumn();
    return $t === false ? null : (string)$t;
}

/**
 * Texto estándar: mayúsculas, sin acentos (la Ñ se queda), sin símbolos raros.
 * strtoupper() no sirve: trabaja byte por byte y dejaba «ZúñIGA».
 */
/** El texto tal cual, sin caracteres de control ni espacios de más (hasta «max» caracteres): para lo que no debe
 *  cambiar, como lo que leía la cámara cuando el guardia escribió el ID a mano (las rayas se leen «|», «¢»…). */
function textoLibre($v, int $max = 255): string {
    $s = preg_replace('/[\x{0000}-\x{001F}\x{007F}-\x{009F}]+/u', ' ', (string)($v ?? ''));
    $s = preg_replace('/\s+/u', ' ', (string)$s);
    return mb_substr(trim((string)$s), 0, $max);
}

/**
 * Las letras de otros países con las de aquí, en mayúsculas: «SØREN ŁUKASZ» → «SOREN LUKASZ». Antes las que no estaban en la lista se volvían un espacio («S REN  UKASZ») y así quedaba el nombre de un
 * extranjero en la base y en su QR (30/12/2026, cuidado 74). La Ñ no se toca.
 */
function letrasLatinas(string $s): string {
    static $m = null;
    if ($m === null) foreach (['A' => 'ÁÀÂÄÃÅĀĂĄǍẠẢẤẦẨẪẬẮẰẲẴẶ', 'AE' => 'ÆǼ', 'C' => 'ÇĆĈĊČ', 'D' => 'ĎĐÐ', 'E' => 'ÉÈÊËĒĔĖĘĚẸẺẼẾỀỂỄỆ', 'G' => 'ĜĞĠĢǦ', 'H' => 'ĤĦ', 'I' => 'ÍÌÎÏĨĪĬĮİǏỈỊ', 'J' => 'Ĵ', 'K' => 'Ķ', 'L' => 'ĹĻĽĿŁ', 'N' => 'ŃŅŇŊ',
        'O' => 'ÓÒÔÖÕØŌŎŐƠǑỌỎỐỒỔỖỘỚỜỞỠỢ', 'OE' => 'Œ', 'R' => 'ŔŖŘ', 'S' => 'ŚŜŞŠȘ', 'SS' => 'ẞß', 'T' => 'ŢŤŦȚ', 'TH' => 'Þ', 'U' => 'ÚÙÛÜŨŪŬŮŰŲƯǓỤỦỨỪỬỮỰ', 'W' => 'Ŵ', 'Y' => 'ÝŶŸỲỴỶỸ', 'Z' => 'ŹŻŽ'] as $a => $l) foreach (mb_str_split($l) as $x) $m[$x] = $a;
    return (string)preg_replace('/\p{M}+/u', '', strtr($s, $m));
}

function textoEstandar($v): string {
    $s = mb_strtoupper(trim((string)($v ?? '')), 'UTF-8');
    if ($s === '') return '';
    $s = str_replace(["\r\n", "\r"], "\n", $s);
    $s = preg_replace('/[\x{2010}-\x{2015}\x{2212}]/u', '-', $s);
    $s = preg_replace('/(\d)\s*(?:"|\'\'|\x{201D}|\x{2033})/u', '$1 IN', $s);
    $s = preg_replace('/(\d)\s*(?:\'|\x{2019}|\x{2032})/u', '$1 FT', $s);
    $s = str_replace('&', ' Y ', $s);
    $s = str_replace('@', ' A ', $s);
    $s = letrasLatinas(str_replace("N\u{0303}", 'Ñ', $s));      // (la Ñ en dos piezas sigue siendo una Ñ)
    $s = preg_replace('/[\'"`´\x{2018}\x{2019}\x{201C}\x{201D}]/u', '', $s);
    $s = preg_replace('/[^A-Z0-9Ñ .,\/\-_\n]/u', ' ', $s);
    $s = preg_replace('/[ \t]+/', ' ', $s);
    $s = preg_replace('/ *\n */', "\n", $s);
    $s = preg_replace('/\n{2,}/', "\n", $s);
    $s = preg_replace('/ +,/', ',', $s);
    $s = preg_replace('/,{2,}/', ',', $s);
    return trim($s, " \n");
}

/**
 * Comprime y achica una foto (lado mayor a $maxW/$maxH). La guarda como JPEG
 * (o PNG si tiene transparencia) y devuelve el nombre final, o false sin GD.
 */
function comprimirImagen(string $src, string $dest, int $maxW = 1280, int $maxH = 1280, int $calidad = 72) {
    if (!function_exists('imagecreatefromstring') || !function_exists('getimagesize')) return false;
    $info = @getimagesize($src);
    if (!$info) return false;
    [$w, $h] = $info;
    $tipo = $info[2] ?? IMAGETYPE_JPEG;
    $datos = @file_get_contents($src);
    if ($datos === false) return false;
    $img = @imagecreatefromstring($datos);
    if (!$img) return false;

    $k = min($maxW / max(1, $w), $maxH / max(1, $h), 1);
    $nw = max(1, (int)round($w * $k));
    $nh = max(1, (int)round($h * $k));
    $alfa = in_array($tipo, [IMAGETYPE_PNG, IMAGETYPE_WEBP], true);
    if ($nw !== $w || $nh !== $h) {
        $dst = imagecreatetruecolor($nw, $nh);
        if ($alfa) {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            imagefilledrectangle($dst, 0, 0, $nw, $nh, imagecolorallocatealpha($dst, 0, 0, 0, 127));
        }
        imagecopyresampled($dst, $img, 0, 0, 0, 0, $nw, $nh, $w, $h);
        imagedestroy($img);
        $img = $dst;
    }
    $sinExt = preg_replace('/\.[a-zA-Z0-9]+$/', '', $dest);
    $final = $dest;
    try {
        if ($alfa && function_exists('imagepng')) { $final = $sinExt . '.png'; $ok = imagepng($img, $final, 8); }
        else { $final = $sinExt . '.jpg'; $ok = imagejpeg($img, $final, max(40, min(95, $calidad))); }
    } catch (\Throwable $e) {
        $ok = false;
    }
    imagedestroy($img);
    return $ok ? basename($final) : false;
}
