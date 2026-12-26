<?php
/**
 * AVBA Certificaciones — Funciones de apoyo
 */

/**
 * Comprime y redimensiona una imagen subida para ahorrar almacenamiento.
 * Redimensiona el lado mayor a $maxW/$maxH (manteniendo proporción) y la
 * guarda como JPEG (o PNG si tiene transparencia) con la calidad indicada.
 * Requiere la extensión GD.
 *
 * La extensión de $dest es solo una sugerencia: si el contenido resulta
 * tener transparencia se fuerza a .png (y a .jpg en caso contrario) para
 * que el archivo en disco siempre coincida con sus bytes reales — de lo
 * contrario un .jpg/.webp puede terminar con bytes PNG adentro, lo que
 * rompe su MIME type al servirlo o embeberlo en un PDF.
 *
 * @param string $src    Ruta del archivo origen (tmp_name)
 * @param string $dest   Ruta destino sugerida (se ajusta la extensión real)
 * @param int    $maxW   Ancho máximo
 * @param int    $maxH   Alto máximo
 * @param int    $calidad Calidad JPEG (0-100)
 * @return string|false  Nombre de archivo final (basename, con la extensión
 *                        real) en éxito, o false si no se pudo procesar.
 */
function comprimirImagen(string $src, string $dest, int $maxW = 1280, int $maxH = 1280, int $calidad = 72) {
    if (!function_exists('imagecreatefromstring') || !function_exists('getimagesize')) return false;
    $info = @getimagesize($src);
    if (!$info) return false;
    [$w, $h] = $info;
    $type = $info[2] ?? IMAGETYPE_JPEG;

    $data = @file_get_contents($src);
    if ($data === false) return false;
    $img = @imagecreatefromstring($data);
    if (!$img) return false;

    // Escala (solo si excede el máximo)
    $ratio = min($maxW / max(1, $w), $maxH / max(1, $h), 1);
    $nw = max(1, (int)round($w * $ratio));
    $nh = max(1, (int)round($h * $ratio));

    $hasAlpha = in_array($type, [IMAGETYPE_PNG, IMAGETYPE_WEBP], true);

    if ($nw !== $w || $nh !== $h) {
        $dst = imagecreatetruecolor($nw, $nh);
        if ($hasAlpha) {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            $transparent = imagecolorallocatealpha($dst, 0, 0, 0, 127);
            imagefilledrectangle($dst, 0, 0, $nw, $nh, $transparent);
        }
        imagecopyresampled($dst, $img, 0, 0, 0, 0, $nw, $nh, $w, $h);
        imagedestroy($img);
        $img = $dst;
    }

    $sinExt = preg_replace('/\.[a-zA-Z0-9]+$/', '', $dest);
    $ok = false;
    $destFinal = $dest;
    try {
        if ($hasAlpha && function_exists('imagepng')) {
            // Conserva transparencia (logos). PNG comprimido nivel 8.
            $destFinal = $sinExt . '.png';
            $ok = imagepng($img, $destFinal, 8);
        } else {
            $destFinal = $sinExt . '.jpg';
            $ok = imagejpeg($img, $destFinal, max(40, min(95, $calidad)));
        }
    } catch (\Throwable $e) {
        $ok = false;
    }
    imagedestroy($img);
    // imagejpeg()/imagepng() responden que sí aunque el disco se llene a media
    // escritura: el archivo queda cortado o en 0 bytes y la foto «se guardó»
    // rota. Se revisa lo escrito; si no está completo se borra y se responde
    // false, para que quien llama intente guardarla como viene o avise.
    if ($ok && !imagenEscritaCompleta($destFinal)) {
        error_log('[comprimirImagen] archivo incompleto en disco: ' . basename($destFinal));
        $real = @realpath($destFinal);
        if ($real !== false && $real !== @realpath($src)) @unlink($destFinal);
        $ok = false;
    }
    return $ok ? basename($destFinal) : false;
}

/**
 * ¿El JPEG o PNG que acaba de escribir comprimirImagen quedó completo? Un
 * JPEG termina en FFD9 y un PNG en el bloque IEND (más su CRC); con el disco
 * lleno lo que queda es un archivo vacío o cortado sin ese final.
 */
function imagenEscritaCompleta(string $ruta): bool {
    clearstatcache(true, $ruta);
    if ((int)@filesize($ruta) < 16 || !($f = @fopen($ruta, 'rb'))) return false;
    fseek($f, -12, SEEK_END);
    $cola = (string)fread($f, 12);
    fclose($f);
    $ext = strtolower(pathinfo($ruta, PATHINFO_EXTENSION));
    if ($ext === 'png') return substr($cola, -8, 4) === 'IEND';
    if ($ext === 'jpg' || $ext === 'jpeg') return substr($cola, -2) === "\xFF\xD9";
    return true;
}

/**
 * Valida la CURP: formato + dígito verificador matemático (algoritmo RENAPO).
 * @return array ['valida' => bool, 'error' => string|null]
 */
function validarCURPCompleta(string $curp): array {
    $curp = strtoupper(trim($curp));

    if (strlen($curp) !== 18) {
        return ['valida' => false, 'error' => 'La CURP debe tener exactamente 18 caracteres.'];
    }
    if (!preg_match('/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/', $curp)) {
        return ['valida' => false, 'error' => 'El formato de la CURP no es válido.'];
    }

    $tabla  = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
    $chars  = preg_split('//u', $tabla, -1, PREG_SPLIT_NO_EMPTY);
    $mapa   = array_flip($chars);

    $curpChars = preg_split('//u', $curp, -1, PREG_SPLIT_NO_EMPTY);
    $suma = 0;
    for ($i = 0; $i < 17; $i++) {
        $val = $mapa[$curpChars[$i]] ?? -1;
        if ($val < 0) return ['valida' => false, 'error' => 'Carácter no reconocido en la CURP.'];
        $suma += $val * (18 - $i);
    }
    $digitoEsperado = (10 - ($suma % 10)) % 10;
    $digitoReal     = (int)$curpChars[17];

    if ($digitoEsperado !== $digitoReal) {
        return ['valida' => false, 'error' => "CURP inválida: dígito verificador incorrecto (esperado {$digitoEsperado})."];
    }
    return ['valida' => true, 'error' => null];
}

/**
 * Genera un token seguro de 64 caracteres hex.
 */
function generarToken(): string {
    return bin2hex(random_bytes(32));
}

/**
 * Prefijo reservado para los folios sin empresa. Los clientes reales arrancan
 * en 45155, así que 00000 no colisiona con ninguno.
 */
const CONTROL_PREFIJO_SIN_EMPRESA = '00000';

/**
 * Formatea el folio para mostrar en documentos.
 * "24568-45698" + fecha de inspección 18/12/2025 → "AB.24568-45698-2025MX"
 * La BD guarda el valor sin formato.
 *
 * El año sale de la fecha del propio registro (la de inspección en equipos y
 * PND, la de la sesión en accesorios y arneses, la del curso en personal),
 * igual que el número de dictamen del informe a la ema (Auditorias::
 * folioDictamen). Antes era el año en curso: un certificado de diciembre que
 * se volvía a generar en enero cambiaba de folio, y el cliente se quedaba con
 * dos documentos del mismo equipo con folio distinto.
 *
 * $fecha acepta 'AAAA-MM-DD' (como viene de la base), 'dd/mm/aaaa', el año
 * solo o un DateTime.
 *
 * Sin fecha válida se busca la del propio registro por su número de control
 * (fechaDeControl), en la base de la petición en curso (avbaPdoPeticion). Así
 * quien todavía llama sin fecha —el asunto de un correo, una etiqueta, un
 * documento que nadie ha tocado— pone el mismo año que los demás documentos
 * del equipo, y no el de hoy. Sólo si el registro no aparece (todavía no se
 * guarda) o no hay base a la mano (una tarea de consola sin sesión) se usa el
 * año en curso, como antes.
 */
function formatoFolio(string $control, $fecha = null): string {
    if (!$control) return '';
    $anio = anioDeFecha($fecha);
    if ($anio === null) {
        $pdo = avbaPdoPeticion();
        if ($pdo !== null) $anio = anioDeFecha(fechaDeControl($pdo, $control));
    }
    return 'AB.' . $control . '-' . ($anio ?? date('Y')) . 'MX';
}

/**
 * El folio formateado cuando sólo se tiene el número de control (el asunto de
 * un correo, una bitácora): busca la fecha del registro que lo lleva
 * (fechaDeControl) para sacar el año. Si se tiene la fila a la mano, es más
 * barato formatoFolio($fila['control'], $fila['fecha_inspeccion']).
 */
function formatoFolioDe(PDO $pdo, string $control): string {
    return formatoFolio($control, fechaDeControl($pdo, $control));
}

/**
 * La fecha del registro que lleva ese número de control, en la tabla de su
 * módulo: la de inspección (equipos, PND), la de la sesión (accesorios,
 * arneses) o la del curso (personal). null si no aparece.
 */
function fechaDeControl(PDO $pdo, string $control): ?string {
    $control = trim($control);
    if ($control === '') return null;
    foreach ([['equipos', 'fecha_inspeccion'], ['pnd_inspecciones', 'fecha_inspeccion'],
              ['accesorios_sesiones', 'fecha'], ['arneses_sesiones', 'fecha'],
              ['participantes_cursos', 'fecha_curso']] as [$tabla, $col]) {
        try {
            $st = $pdo->prepare("SELECT `$col` FROM `$tabla` WHERE control = ? AND `$col` IS NOT NULL LIMIT 1");
            $st->execute([$control]);
            $f = $st->fetchColumn();
            if ($f && anioDeFecha((string)$f) !== null) return (string)$f;
        } catch (\Throwable $e) { /* tabla o columna aún no existe */ }
    }
    return null;
}

/**
 * El año (cuatro dígitos) de una fecha tal como la usa el sistema, o null si
 * no se reconoce. Ver formatoFolio().
 */
function anioDeFecha($fecha): ?string {
    if ($fecha instanceof \DateTimeInterface) return $fecha->format('Y');
    if (is_int($fecha)) $fecha = (string)$fecha;
    if (!is_string($fecha)) return null;
    $f = trim($fecha);
    if (preg_match('/^(\d{4})(?:$|[-\/.\sT])/', $f, $m)) $anio = $m[1];          // 2025, 2025-12-18, 2025-12-18 10:00
    elseif (preg_match('/^\d{1,2}[\/.\-]\d{1,2}[\/.\-](\d{4})\b/', $f, $m)) $anio = $m[1];  // 18/12/2025
    else return null;
    // '0000-00-00' y años absurdos no son una fecha de inspección.
    return ((int)$anio >= 1990 && (int)$anio <= 2999) ? $anio : null;
}

/**
 * Genera el folio de control (NNNNN-NNNNN).
 * Crea el cliente si no existe.
 */
function generarControl(PDO $pdo, string $nombreCliente): string {
    $nombreCliente = trim($nombreCliente);

    // Dos registros de una empresa nueva que llegan juntos (un grupo que se
    // registra a la vez desde el celular) calculaban el mismo número de
    // cliente: el segundo chocaba con la llave única de primera_parte y la
    // petición terminaba en «Error interno», o la misma empresa quedaba dada
    // de alta dos veces con números distintos y sus documentos repartidos.
    // Buscar y dar de alta va con un candado de la base (unos milisegundos),
    // y si aun así hay choque se vuelve a buscar o se toma el siguiente.
    $candado = "LEFT(CONCAT('avba_clientes_', DATABASE()), 64)";   // MySQL: nombre de 64 como máximo
    $conCandado = false;
    try {
        $conCandado = (int)$pdo->query("SELECT GET_LOCK($candado, 5)")->fetchColumn() === 1;
    } catch (\Throwable $e) { /* sin candado: queda el reintento de abajo */ }

    $numA = null;
    try {
        for ($intento = 0; $intento < 5 && $numA === null; $intento++) {
            // Buscar cliente existente (case-insensitive)
            $stmt = $pdo->prepare("SELECT primera_parte FROM clientes WHERE UPPER(TRIM(nombre_cliente)) = UPPER(TRIM(?))");
            $stmt->execute([$nombreCliente]);
            $row = $stmt->fetch();

            if ($row) {
                $numA = str_pad($row['primera_parte'], 5, '0', STR_PAD_LEFT);
                break;
            }
            // La misma empresa escrita de otra forma —«Grúas & Co» en el
            // catálogo, «GRUAS Y CO» en el registro— no es una empresa nueva:
            // darla de alta otra vez le daba otro número de cliente y sus
            // documentos quedaban repartidos entre los dos. Se compara con
            // textoEstandar (mayúsculas, sin acentos ni signos, & → Y), dentro
            // del mismo candado, y gana el registro más antiguo. Sólo se lee el
            // nombre y el número (logo es un longtext).
            $clave = textoEstandar($nombreCliente);
            if ($clave !== '') {
                $todos = $pdo->query("SELECT nombre_cliente, primera_parte FROM clientes ORDER BY id")->fetchAll();
                foreach ($todos as $c) {
                    if (trim((string)$c['primera_parte']) !== ''
                        && textoEstandar((string)$c['nombre_cliente']) === $clave) {
                        $numA = str_pad((string)$c['primera_parte'], 5, '0', STR_PAD_LEFT);
                        break 2;
                    }
                }
            }
            // Obtener el siguiente ID global de cliente
            $stmt = $pdo->query("SELECT MAX(CAST(primera_parte AS UNSIGNED)) AS max_id FROM clientes");
            $r = $stmt->fetch();
            $newId = max(($r['max_id'] ?? 45154), 45154) + 1;

            try {
                $ins = $pdo->prepare("INSERT INTO clientes (nombre_cliente, primera_parte) VALUES (?, ?)");
                $ins->execute([$nombreCliente, $newId]);
                $numA = str_pad($newId, 5, '0', STR_PAD_LEFT);
            } catch (\PDOException $e) {
                // Otro registro tomó ese número (o dio de alta la misma
                // empresa) en este instante: otra vuelta. Otro error, se propaga.
                if (!esLlaveDuplicada($e) || $intento === 4) throw $e;
                usleep(random_int(20000, 120000));
            }
        }
    } finally {
        if ($conCandado) {
            try { $pdo->query("SELECT RELEASE_LOCK($candado)")->fetchColumn(); } catch (\Throwable $e) {}
        }
    }

    return "{$numA}-" . consecutivoControl($pdo);
}

/** ¿La excepción es un choque con una llave única (MySQL 1062)? */
function esLlaveDuplicada(\Throwable $e): bool {
    if (!$e instanceof \PDOException) return false;
    return (int)($e->errorInfo[1] ?? 0) === 1062
        || ((string)$e->getCode() === '23000' && stripos($e->getMessage(), 'duplicate') !== false);
}

/**
 * Segunda mitad del folio: consecutivo global, el máximo entre todas las
 * tablas que llevan número de control, más uno.
 *
 * Arneses estaba fuera de la lista: aprobar dos sesiones de arneses seguidas
 * —o una de arneses y luego registrar un equipo— repetía el folio, y la
 * validación pública mostraba «Código duplicado».
 *
 * El número se aparta (apartarNumero) antes de devolverlo: dos peticiones que
 * llegan al mismo tiempo leían el mismo máximo y salían con el mismo folio
 * (un grupo que se registra a la vez desde el celular). Ahora la segunda
 * recibe el siguiente. El apartado dura lo que dura la petición que lo pidió:
 * al terminar, guardado o no, se suelta (ver apartarNumero).
 *
 * Pedirlo ANTES de abrir una transacción, como ya hacen Inspecciones,
 * Examenes y Pnd (ver apartarNumero).
 */
function consecutivoControl(PDO $pdo): string {
    $maxB = 0;
    foreach (['equipos', 'accesorios_sesiones', 'arneses_sesiones', 'participantes_cursos', 'pnd_inspecciones'] as $tabla) {
        try {
            $r = $pdo->query(
                "SELECT MAX(CAST(SUBSTRING_INDEX(control,'-',-1) AS UNSIGNED)) AS max_b
                 FROM `{$tabla}` WHERE control LIKE '%-%'"
            )->fetch();
            $maxB = max($maxB, (int)($r['max_b'] ?? 0));
        } catch (\PDOException $e) { /* tabla o columna aún no existe */ }
    }
    $n = $maxB + 1;
    for ($i = 0; $i < 200; $i++, $n++) {
        // false: otra petición lo tiene apartado → el siguiente.
        // null: no se pudo apartar (sin tabla) → como antes, máximo + 1.
        if (apartarNumero($pdo, 'control', (string)$n) !== false) break;
    }
    return str_pad((string)$n, 5, '0', STR_PAD_LEFT);
}

/**
 * Aparta un número de una serie ('control', 'qr') mientras dura la petición,
 * para que dos peticiones simultáneas no reciban el mismo. La llave primaria
 * de la tabla es la que decide: de dos INSERT iguales al mismo tiempo, sólo
 * uno entra.
 *
 * Devuelve true si quedó apartado para esta petición, false si otra petición
 * ya lo tiene (o esta misma ya lo pidió antes, sin guardarlo todavía), y null
 * si no se pudo usar la tabla (en ese caso el llamador sigue como antes, sin
 * apartar: vale más un folio que ningún folio).
 *
 * Al terminar la petición se suelta lo que apartó (soltarApartadosAlTerminar):
 * si se guardó, el número ya cuenta en el máximo de su tabla o el código quedó
 * usado en el banco; si no —la petición falló, o sólo quería el prefijo del
 * cliente, como folioConCliente en Accesorios y Arneses—, vuelve a quedar
 * libre en el acto. Antes el apartado duraba 3 minutos fijos: un número pedido
 * y no usado dejaba un hueco en la numeración en cuanto otro registro se
 * guardaba en ese lapso, y una petición lenta (fotos de PND) podía quedarse
 * sin apartado antes de guardar. El vencimiento ($segundos, de la base: NOW())
 * queda sólo de respaldo, por si la petición muere sin llegar al final.
 *
 * Cada apartado lleva el dueño (la petición que lo hizo), para que al soltar
 * no se borre uno que, vencido el nuestro, ya retomó otra petición.
 *
 * Dentro de una transacción funciona, pero conviene evitarlo: ahí no se crea
 * la tabla (en MySQL un CREATE TABLE confirma la transacción abierta) y la
 * fila apartada queda bloqueada hasta el commit, así que otra petición que
 * pida el mismo número espera; si la espera se agota, sigue sin apartar.
 */
function apartarNumero(PDO $pdo, string $serie, string $valor, int $segundos = 900): ?bool {
    static $listo = [];
    $k = spl_object_id($pdo);
    try {
        if (!isset($listo[$k])) {
            if ($pdo->inTransaction()) {
                // Sólo se comprueba que exista; si no, no se aparta (null).
                $pdo->query("SELECT dueno FROM numeros_apartados LIMIT 0");
            } else {
                $pdo->exec(
                    "CREATE TABLE IF NOT EXISTS numeros_apartados (
                       serie  VARCHAR(20) NOT NULL,
                       valor  VARCHAR(30) NOT NULL,
                       expira DATETIME    NOT NULL,
                       dueno  CHAR(16)    NOT NULL DEFAULT '',
                       PRIMARY KEY (serie, valor),
                       KEY idx_expira (expira)
                     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
                );
                // La tabla de la primera versión no traía el dueño.
                try {
                    $pdo->exec("ALTER TABLE numeros_apartados ADD COLUMN IF NOT EXISTS dueno CHAR(16) NOT NULL DEFAULT ''");
                } catch (\Throwable $e) { /* ya está */ }
            }
            $listo[$k] = true;
        }
        $dueno = duenoApartadosPeticion();
        // Una sola sentencia: entra si está libre, o lo retoma si el apartado
        // anterior ya venció (un número que nadie guardó vuelve a servir).
        // Filas afectadas: 1 nuevo, 2 retomado, 0 lo tiene otra petición.
        // El dueño se asigna antes que expira: en ON DUPLICATE KEY UPDATE cada
        // asignación ya ve las anteriores, y el IF tiene que ver el vencimiento
        // viejo.
        $st = $pdo->prepare(
            "INSERT INTO numeros_apartados (serie, valor, expira, dueno)
             VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND), ?)
             ON DUPLICATE KEY UPDATE dueno  = IF(expira < NOW(), VALUES(dueno), dueno),
                                     expira = IF(expira < NOW(), VALUES(expira), expira)"
        );
        $st->execute([$serie, $valor, max(30, $segundos), $dueno]);
        $tomado = $st->rowCount() > 0;
        if ($tomado) {
            soltarApartadosAlTerminar($pdo, $serie, $valor, $dueno);
            if (!$pdo->inTransaction() && random_int(1, 50) === 1) {
                $pdo->exec("DELETE FROM numeros_apartados WHERE expira < NOW()");
            }
        }
        return $tomado;
    } catch (\Throwable $e) {
        if (esLlaveDuplicada($e)) return false;
        error_log('[apartarNumero] ' . $e->getMessage());
        return null;
    }
}

/** Identificador de esta petición como dueña de sus apartados (16 hex). */
function duenoApartadosPeticion(): string {
    static $dueno = null;
    return $dueno ??= bin2hex(random_bytes(8));
}

/**
 * Anota un número apartado por esta petición para soltarlo al terminar (ver
 * apartarNumero). La primera vez registra la función de cierre; si la base ya
 * no contesta en ese momento, el apartado vence solo.
 */
function soltarApartadosAlTerminar(PDO $pdo, string $serie, string $valor, string $dueno): void {
    if (!isset($GLOBALS['avba_apartados'])) {
        $GLOBALS['avba_apartados'] = [];
        register_shutdown_function(static function (): void {
            foreach ($GLOBALS['avba_apartados'] ?? [] as [$p, $s, $v, $d]) {
                try {
                    $p->prepare("DELETE FROM numeros_apartados WHERE serie = ? AND valor = ? AND dueno = ?")
                      ->execute([$s, $v, $d]);
                } catch (\Throwable $e) { /* vence solo */ }
            }
            $GLOBALS['avba_apartados'] = [];
        });
    }
    $GLOBALS['avba_apartados'][] = [$pdo, $serie, $valor, $dueno];
}

/**
 * Folio para un registro que no pertenece a ninguna empresa (por ejemplo, una
 * persona que toma un curso por su cuenta). Usa un prefijo reservado y NO da
 * de alta un cliente: si no, cada participante independiente acabaría en el
 * catálogo de empresas y saldría en los autocompletados de "nombre de la
 * empresa".
 */
function controlSinCliente(PDO $pdo): string {
    return CONTROL_PREFIJO_SIN_EMPRESA . '-' . consecutivoControl($pdo);
}

/**
 * Valores por omisión de la configuración opcional.
 *
 * config/config.php vive sólo en el servidor y no siempre trae todas las
 * constantes que el código fue incorporando. Faltando una, PHP 8 lanza un Error
 * fatal y el sistema responde "Error interno del servidor" sin más pista. Aquí
 * se les da un valor razonable para que una constante ausente degrade en vez de
 * tumbar la petición.
 */
foreach ([
    'LOGIN_MAX_INTENTOS' => 5,
    'LOGIN_BLOQUEO_MIN'  => 15,
    'TOKEN_TTL'          => 28800,
    'NO_ACREDITACION'    => '',
    // Datos del anexo técnico de la acreditación. El diploma de la ema avisa
    // que el certificado no tiene validez sin su anexo correspondiente, así
    // que los documentos lo citan.
    'ACREDITACION_REF'      => '25UI5073',
    'ACREDITACION_TIPO'     => 'Tipo A',
    'ACREDITACION_NORMA'    => 'NMX-EC-17020-IMNC-2014 (ISO/IEC 17020:2012)',
    'ACREDITACION_VIGENTE'  => '28/01/2026',
    'CORS_ORIGINS'       => '',
    'GEMINI_API_KEY'     => '',
    'GEMINI_MODEL'       => '',
    'CLAUDE_API_KEY'     => '',
    'CLAUDE_MODEL'       => '',
    'CLAUDE_EFFORT'      => '',
    'FACTURA_PROVEEDOR'  => 'facturama',
    'FACTURAMA_USER'     => '',
    'FACTURAMA_PASS'     => '',
    'FACTURAMA_MODO'     => 'pruebas',
    'FACTURAMA_CP_EXPEDICION' => '',
    'APP_ENV'            => 'production',
    // Contraseña de propietario con que se protegen los PDF contra edición
    // (protegerPdf y los generadores con mPDF). Debe definirse en el
    // config/config.php del servidor con un valor propio: ésta, la de
    // siempre, está en el repositorio y sólo queda de respaldo para que nada
    // cambie mientras el servidor no tenga la suya. Los PDF ya emitidos no se
    // tocan: cada uno conserva la contraseña con que se generó, y nada del
    // sistema la necesita para volver a abrirlos.
    'PDF_CLAVE_PROPIETARIO' => 'Avba@Cert2024!',
    // Días que el acceso de participantes de un curso (código y contraseña
    // del grupo) sigue abierto después de la fecha del curso, o de cuando se
    // abrió si es más tarde; luego cierra solo (Auth::accesoCursoVigente).
    // En línea es más largo: cada quien presenta la evaluación a su ritmo.
    // 0 = sin cierre automático, sólo el del inspector.
    'PARTICIPANTE_ACCESO_DIAS'          => 7,
    'PARTICIPANTE_ACCESO_DIAS_EN_LINEA' => 30,
] as $constante => $valor) {
    if (!defined($constante)) define($constante, $valor);
}

/**
 * La contraseña de propietario para proteger un PDF (ver PDF_CLAVE_PROPIETARIO).
 * Vacía en la configuración del servidor se toma como no definida.
 */
function clavePropietarioPdf(): string {
    $c = trim((string)PDF_CLAVE_PROPIETARIO);
    return $c !== '' ? $c : 'Avba@Cert2024!';
}

/**
 * El texto como se guarda y se imprime en AVBA: en mayúsculas, sin acentos ni
 * símbolos, para que no dé problemas en documentos, búsquedas ni en otros
 * sistemas a los que llegue.
 *
 *   "María José O'Neil"            → "MARIA JOSE ONEIL"
 *   "Construcciones Peña & Hijos"  → "CONSTRUCCIONES PEÑA Y HIJOS"
 *   "2\" x 6'"                     → "2 IN X 6 FT"
 *   "1.45 TON (3,200 LB)"          → "1.45 TON 3,200 LB"
 *
 * Se quedan: letras A-Z, la Ñ, números, espacios y . , / - _ (los guiones y
 * el punto están en series, modelos y capacidades; quitarlos cambiaría el
 * dato). Las comillas de pulgada y pie después de un número pasan a IN y FT
 * para no perder la medida; "&" pasa a "Y". Los saltos de renglón se
 * conservan (la lista de componentes va uno por renglón).
 *
 * strtoupper() no sirve para esto: trabaja byte por byte y dejaba "ZúñIGA".
 */
function textoEstandar($v, bool $esDireccion = false): string {
    $s = mb_strtoupper(trim((string)($v ?? '')), 'UTF-8');
    if ($s === '') return '';
    $s = str_replace(["\r\n", "\r"], "\n", $s);
    // Cualquier guion tipográfico (–, —, ‑, −) es un guion normal.
    $s = preg_replace('/[\x{2010}-\x{2015}\x{2212}]/u', '-', $s);
    // Medidas: 2" → 2 IN, 6' → 6 FT (también con comillas tipográficas).
    $s = preg_replace('/(\d)\s*(?:"|\'\'|\x{201D}|\x{2033})/u', '$1 IN', $s);
    $s = preg_replace('/(\d)\s*(?:\'|\x{2019}|\x{2032})/u', '$1 FT', $s);
    if ($esDireccion) {
        // "N° 120", "#120" → "NO. 120"
        $s = preg_replace('/\bN\s*[°º]\s*/u', 'NO. ', $s);
        $s = preg_replace('/#\s*/u', 'NO. ', $s);
    }
    $s = str_replace('&', ' Y ', $s);
    $s = str_replace('@', ' A ', $s);   // "5 TON @ 3 M" → "5 TON A 3 M"
    // Acentos fuera; la Ñ se queda.
    $s = strtr($s, [
        'Á' => 'A', 'À' => 'A', 'Â' => 'A', 'Ä' => 'A', 'Ã' => 'A', 'Å' => 'A',
        'É' => 'E', 'È' => 'E', 'Ê' => 'E', 'Ë' => 'E',
        'Í' => 'I', 'Ì' => 'I', 'Î' => 'I', 'Ï' => 'I',
        'Ó' => 'O', 'Ò' => 'O', 'Ô' => 'O', 'Ö' => 'O', 'Õ' => 'O',
        'Ú' => 'U', 'Ù' => 'U', 'Û' => 'U', 'Ü' => 'U',
        'Ç' => 'C', 'Ý' => 'Y',
    ]);
    // Comillas y apóstrofos se quitan sin dejar hueco (O'NEIL → ONEIL).
    $s = preg_replace('/[\'"`´\x{2018}\x{2019}\x{201C}\x{201D}]/u', '', $s);
    // Todo lo demás que no sea letra, número, Ñ, espacio o . , / - _ → espacio.
    $s = preg_replace('/[^A-Z0-9Ñ .,\/\-_\n]/u', ' ', $s);
    $s = preg_replace('/[ \t]+/', ' ', $s);
    $s = preg_replace('/ *\n */', "\n", $s);
    $s = preg_replace('/\n{2,}/', "\n", $s);
    $s = preg_replace('/ +,/', ',', $s);
    $s = preg_replace('/,{2,}/', ',', $s);
    return trim($s, " \n");
}

/**
 * Una dirección como debe verse en los documentos:
 *
 *   "Circuito Logística Aeropuerto, El Refugio, Tlajomulco de Zúñiga,
 *    Región Centro, Jalisco, 45659, México"
 *   → "CIRCUITO LOGISTICA AEROPUERTO, EL REFUGIO, TLAJOMULCO DE ZUÑIGA,
 *      JALISCO, C.P. 45659, MEXICO"
 *
 * El texto estándar, partes separadas por ", ", sin la "Región …"
 * administrativa que agrega el mapa (no es parte de ninguna dirección postal),
 * con el código postal como "C.P. 45659" y sin partes repetidas.
 */
function formatoDireccion($v): string {
    $s = textoEstandar(str_replace([';', "\n"], ',', (string)($v ?? '')), true);
    if ($s === '') return '';
    $partes = [];
    foreach (preg_split('/\s*,\s*/', $s) ?: [] as $p) {
        $p = trim($p);
        if ($p === '') continue;
        if (preg_match('/^REGION\s/', $p)) continue;
        if (preg_match('/^(?:C\.?\s?P\.?\s*)?(\d{5})$/', $p, $m)) $p = 'C.P. ' . $m[1];
        else $p = preg_replace('/\bC\.?\s?P\.?\s*(\d{5})\b/', 'C.P. $1', $p) ?? $p;
        if ($partes && end($partes) === $p) continue;
        $partes[] = $p;
    }
    return implode(', ', $partes);
}

/**
 * La dirección para imprimirla: con su formato y con "C.P." pegado a su
 * número (espacio que no se parte), para que el renglón no corte entre
 * "C.P." y "45659". Sólo para documentos; lo que se guarda lleva espacio
 * normal, para que las búsquedas lo encuentren.
 */
function direccionImprimible($v): string {
    return str_replace('C.P. ', "C.P.\u{00A0}", formatoDireccion($v));
}

/**
 * Pasa UNA VEZ al texto estándar lo que ya estaba guardado: acentos en
 * minúscula de strtoupper() ("ZúñIGA"), acentos y símbolos en general, y
 * direcciones con el formato crudo del mapa.
 *
 * Se anota en avba_migraciones para no repetirse; si algo falla a medias se
 * borra la anota y se reintenta en la siguiente petición (es idempotente:
 * pasar dos veces un texto estándar no lo cambia). Cada división tiene su
 * base, así que corre una vez en cada una.
 *
 * No toca catálogos (tipos de maquinaria, de accesorio, cursos: con esos
 * nombres se buscan plantillas y checklists), ni correos, CURP, RFC, folios,
 * códigos QR o claves de norma.
 */
function repararTextosGuardados(PDO $pdo): void {
    $clave = 'texto_estandar_2026_11';
    $fila  = null;
    try {
        $st = $pdo->prepare("SELECT aplicada_at, detalle, aplicada_at < (NOW() - INTERVAL 10 MINUTE) AS vieja
                             FROM avba_migraciones WHERE clave = ?");
        $st->execute([$clave]);
        $fila = $st->fetch(PDO::FETCH_ASSOC) ?: null;
    } catch (\Throwable $e) {
        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS avba_migraciones (
                clave       VARCHAR(80) NOT NULL PRIMARY KEY,
                aplicada_at DATETIME    NULL,
                detalle     TEXT        NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e2) { return; }
    }
    if ($fila && $fila['detalle'] !== null) return;          // ya se hizo
    try {
        if (!$fila) {
            // Se aparta antes de empezar: dos peticiones a la vez no la corren dos veces.
            $pdo->prepare("INSERT INTO avba_migraciones (clave, aplicada_at) VALUES (?, NOW())")->execute([$clave]);
        } elseif ((int)$fila['vieja'] === 1) {
            // Apartada hace más de 10 minutos y sin terminar: el servidor cortó
            // aquella petición. Se retoma (lo ya convertido no vuelve a cambiar).
            $up = $pdo->prepare("UPDATE avba_migraciones SET aplicada_at = NOW() WHERE clave = ? AND aplicada_at = ?");
            $up->execute([$clave, $fila['aplicada_at']]);
            if ($up->rowCount() !== 1) return;
        } else {
            return;                                             // otra petición la está haciendo
        }
    } catch (\Throwable $e) { return; }
    @ignore_user_abort(true);

    $D = 'dir'; $T = 'texto';
    $tablas = [
        'equipos'              => ['direccion' => $D, 'envio_direccion' => $D, 'cliente' => $T, 'marca' => $T,
                                   'modelo' => $T, 'serie' => $T, 'id_equipo' => $T, 'capacidad' => $T],
        'accesorios_sesiones'  => ['direccion' => $D, 'cliente' => $T],
        'accesorios_izaje'     => ['id_accesorio' => $T, 'marca' => $T, 'modelo' => $T, 'serie' => $T,
                                   'capacidad' => $T, 'medidas' => $T, 'componentes' => $T],
        'arneses_sesiones'     => ['direccion' => $D, 'cliente' => $T],
        'arneses_items'        => ['id_arnes' => $T, 'marca' => $T, 'modelo' => $T, 'serie' => $T,
                                   'talla' => $T, 'longitud' => $T],
        'participantes_cursos' => ['nombre_completo' => $T, 'puesto' => $T, 'capacidad' => $T,
                                   'empresa_nombre' => $T, 'empresa_direccion' => $D,
                                   'empresa_representante' => $T, 'empresa_rep_trabajadores' => $T],
        'clientes'             => ['nombre_cliente' => $T, 'direccion' => $D, 'representante' => $T,
                                   'representante_trabajadores' => $T],
        'pnd_inspecciones'     => ['cliente' => $T],
    ];
    @set_time_limit(300);
    $cambios = [];
    try {
        foreach ($tablas as $tabla => $cols) {
            foreach ($cols as $col => $modo) {
                if (!columnaExiste($pdo, $tabla, $col)) continue;
                try {
                    $rows = $pdo->query("SELECT id, `$col` AS v FROM `$tabla` WHERE `$col` IS NOT NULL AND `$col` <> ''")
                                ->fetchAll(PDO::FETCH_ASSOC);
                } catch (\Throwable $e) { continue; }
                $up = $pdo->prepare("UPDATE `$tabla` SET `$col` = ? WHERE id = ?");
                $n = 0;
                foreach ($rows as $r) {
                    $v     = (string)$r['v'];
                    $nuevo = $modo === $D ? formatoDireccion($v) : textoEstandar($v);
                    if ($nuevo === '' || $nuevo === $v) continue;
                    // Un nombre de empresa que ya exista escrito en estándar
                    // choca con la llave única: ése se queda como estaba.
                    try { $up->execute([$nuevo, (int)$r['id']]); $n++; } catch (\Throwable $e) {}
                }
                if ($n) $cambios[] = "$tabla.$col: $n";
            }
        }
        $pdo->prepare("UPDATE avba_migraciones SET detalle = ? WHERE clave = ?")
            ->execute([mb_substr(implode('; ', $cambios) ?: 'sin cambios', 0, 60000), $clave]);
        if ($cambios) error_log('[Texto estándar] ' . implode('; ', $cambios));
    } catch (\Throwable $e) {
        error_log('[Texto estándar] interrumpido: ' . $e->getMessage());
        try { $pdo->prepare("DELETE FROM avba_migraciones WHERE clave = ?")->execute([$clave]); } catch (\Throwable $e2) {}
    }
}

/**
 * La cuenta PRINCIPAL del portal de un cliente, o null.
 *
 * Al enviar documentos con "Incluir usuario y contraseña" se buscaba la
 * primera cuenta CLIENTE con ese id_cliente —cualquiera, sin orden— y se le
 * ponía una contraseña nueva. Así una cuenta secundaria que el cliente ya
 * usaba (la de una persona de su equipo) amanecía con otra contraseña y quien
 * la tenía quedaba fuera, bloqueado por intentos fallidos. Aquí sólo cuenta
 * la principal (sin usuario_padre_id), y se dice si ya se ha usado.
 *
 * @return array{id:int, usuario:string, usada:bool}|null
 */
function cuentaPrincipalCliente(PDO $pdo, string $idCliente): ?array {
    if (trim($idCliente) === '') return null;
    $soloPrincipal = columnaExiste($pdo, 'usuarios', 'usuario_padre_id')
        ? ' AND (usuario_padre_id IS NULL OR usuario_padre_id = 0)' : '';
    $usada = columnaExiste($pdo, 'usuarios', 'ultimo_acceso') ? 'ultimo_acceso' : 'NULL AS ultimo_acceso';
    $st = $pdo->prepare("SELECT id, usuario, {$usada} FROM usuarios
                          WHERE rol = 'CLIENTE' AND id_cliente = ?{$soloPrincipal}
                          ORDER BY id LIMIT 1");
    $st->execute([$idCliente]);
    $r = $st->fetch(PDO::FETCH_ASSOC);
    if (!$r) return null;
    return ['id' => (int)$r['id'], 'usuario' => (string)$r['usuario'], 'usada' => !empty($r['ultimo_acceso'])];
}

/**
 * QR adicionales de un equipo.
 *
 * Caso real: el cliente ya entregó un certificado cuyo QR no quedó ligado al
 * registro, y se le emitió otro. Los documentos ya están impresos: lo que se
 * necesita es que cualquiera de sus QR lleve a la validación de ese equipo.
 * Un equipo puede tener los que haga falta; el certificado sólo imprime el
 * principal (equipos.qr_codigo). Los asigna Calidad.
 */
function asegurarQrExtraEquipos(PDO $pdo): bool {
    static $listo = null;
    if ($listo !== null && isset($listo[spl_object_id($pdo)])) return true;
    // duenoDelQR (y con él cualquier revisión de una placa) llama aquí. A media
    // transacción no se crea ni se migra nada —todo DDL confirmaría la
    // transacción abierta—: sólo se mira si la tabla ya está. Si no está, se
    // busca sin los QR adicionales y la siguiente llamada fuera la crea.
    if ($pdo->inTransaction()) {
        try {
            $pdo->query("SELECT 1 FROM equipos_qr_extra LIMIT 0");
            return true;
        } catch (\Throwable $e) {
            return false;
        }
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS equipos_qr_extra (
            id         INT AUTO_INCREMENT PRIMARY KEY,
            equipo_id  INT          NOT NULL,
            qr         VARCHAR(30)  NOT NULL,
            nota       VARCHAR(200) NULL,
            creado_por VARCHAR(100) NULL,
            creado_at  DATETIME     NULL,
            UNIQUE KEY uq_qr (qr),
            KEY idx_equipo (equipo_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // Lo que se alcanzó a capturar en la columna de la versión anterior.
        if (columnaExiste($pdo, 'equipos', 'qr_codigo_2')) {
            $rows = $pdo->query("SELECT id, qr_codigo_2 FROM equipos WHERE qr_codigo_2 IS NOT NULL AND qr_codigo_2 <> ''")->fetchAll(PDO::FETCH_ASSOC);
            foreach ($rows as $r) {
                try {
                    $pdo->prepare("INSERT INTO equipos_qr_extra (equipo_id, qr, creado_at) VALUES (?, ?, NOW())")
                        ->execute([(int)$r['id'], $r['qr_codigo_2']]);
                } catch (\Throwable $e) { /* ya estaba */ }
            }
            $pdo->exec("UPDATE equipos SET qr_codigo_2 = NULL WHERE qr_codigo_2 IS NOT NULL");
        }
        $listo[spl_object_id($pdo)] = true;
        return true;
    } catch (\Throwable $e) {
        error_log('[QR extra] tabla: ' . $e->getMessage());
        return false;
    }
}

/** Un QR adicional acepta los códigos de siempre y, por si el documento viejo traía otro formato, letras, números, - y _. */
function qrExtraValido(string $qr): bool {
    return (bool)preg_match('/^[A-Z0-9_-]{4,30}$/', $qr);
}

/**
 * Número de acreditación ante la ema para los documentos.
 *
 * Sale de NO_ACREDITACION en config/config.php. Si el servidor no la trae
 * —o la trae vacía— los certificados decían "acreditada por la ema bajo el
 * número , conforme a…": se usa el número de AVBA en lugar de dejar el hueco.
 */
function numeroAcreditacion(): string {
    $n = trim((string)(defined('NO_ACREDITACION') ? NO_ACREDITACION : ''));
    return $n !== '' ? $n : 'UVNMX 057';
}

/**
 * ¿Existe esa columna? Se consulta una vez por columna y se recuerda.
 *
 * Sirve para armar consultas que deben seguir funcionando en una base donde la
 * migración aún no corrió o falló por permisos. Nombrar la columna directamente
 * en el SELECT haría fallar la consulta entera, y en el portal del cliente eso
 * significa una sección en blanco en lugar de los documentos que ya tenía.
 */
/**
 * Una sola redacción del anexo de acreditación para todos los documentos.
 *
 * El diploma de la ema advierte que "el presente documento no tiene validez sin
 * su anexo técnico correspondiente", de modo que el número de acreditación solo
 * no basta: hay que decir cuál es el anexo, bajo qué norma y desde cuándo.
 *
 * Si el servidor no tiene las constantes, se devuelve lo que sí haya en lugar
 * de una frase coja: vale más omitir el dato que afirmar uno vacío.
 */
function textoAnexoAcreditacion(): string {
    $partes = [];

    $tipo  = trim((string)(defined('ACREDITACION_TIPO')  ? ACREDITACION_TIPO  : ''));
    $norma = trim((string)(defined('ACREDITACION_NORMA') ? ACREDITACION_NORMA : ''));
    $num   = numeroAcreditacion();
    $ref   = trim((string)(defined('ACREDITACION_REF')   ? ACREDITACION_REF   : ''));
    $desde = trim((string)(defined('ACREDITACION_VIGENTE') ? ACREDITACION_VIGENTE : ''));

    $cabeza = 'Unidad de Inspección' . ($tipo !== '' ? ' ' . $tipo : '')
            . ' acreditada por la Entidad Mexicana de Acreditación (ema)';
    if ($norma !== '') $cabeza .= ' conforme a ' . $norma;
    $partes[] = $cabeza;

    if ($num !== '')   $partes[] = 'Acreditación ' . $num;
    if ($ref !== '')   $partes[] = 'Anexo técnico ' . $ref;
    if ($desde !== '') $partes[] = 'vigente a partir del ' . $desde;

    return implode(' · ', $partes) . '.';
}

/**
 * El mismo anexo, pero como cláusula para intercalar en una frase.
 *
 * Los certificados ya dicen "en su carácter de Unidad de Inspección Tipo A,
 * acreditada por la ema bajo el número X": ahí la forma completa repetiría todo
 * eso. Va dentro del párrafo y no en el pie porque el pie no da de sí —el texto
 * justificado absorbe la cláusula en el hueco de su última línea— y porque
 * decir bajo qué anexo se certifica es parte de la certificación, no una nota.
 */
function textoAnexoClausula(): string {
    $norma = trim((string)(defined('ACREDITACION_NORMA')   ? ACREDITACION_NORMA   : ''));
    $ref   = trim((string)(defined('ACREDITACION_REF')     ? ACREDITACION_REF     : ''));
    $desde = trim((string)(defined('ACREDITACION_VIGENTE') ? ACREDITACION_VIGENTE : ''));

    $partes = [];
    if ($norma !== '') $partes[] = 'conforme a la norma ' . $norma;
    if ($ref !== '')   $partes[] = 'anexo técnico ' . $ref
                                 . ($desde !== '' ? ' vigente a partir del ' . $desde : '');
    if (!$partes) return '';
    return implode(', ', $partes) . ',';
}

/**
 * Envía el correo Y lo anota en la bitácora, incluido si falla.
 *
 * Antes cada módulo llamaba a $mail->send() a secas: un envío que reventaba
 * no dejaba rastro, y de los que salían bien sólo dos módulos anotaban algo.
 * Aquí se registra siempre, y lo que se puede se saca del propio mensaje
 * —destinatarios, asunto, adjuntos— para que el que llama no tenga que
 * repetirlo.
 *
 * El fallo se re-lanza: quien llama decide qué hacer con él. Lo único que
 * esta función garantiza es que quede constancia.
 *
 * @param array $meta modulo, registro_id, usuario, cliente, control,
 *                    reenvio_de (id en historico_envios del envío original)
 */
function enviarYRegistrar(PDO $pdo, $mail, array $meta = []): void {
    $destinos = '';
    $asunto   = '';
    $archivo  = '';
    try {
        $destinos = implode(', ', array_map(fn($a) => $a[0] ?? '', $mail->getToAddresses()));
        $asunto   = (string)($mail->Subject ?? '');
        $adj      = method_exists($mail, 'getAttachments') ? $mail->getAttachments() : [];
        $archivo  = implode(', ', array_map(fn($a) => $a[2] ?? '', $adj));
    } catch (\Throwable $e) { /* si no se puede leer, se anota lo que haya */ }

    $base = [
        'cliente' => $meta['cliente'] ?? null,
        'control' => $meta['control'] ?? null,
        'correo'  => $destinos ?: ($meta['correo'] ?? ''),
        'archivo' => $archivo,
        'usuario' => $meta['usuario'] ?? '',
        'asunto'  => $asunto,
    ];
    if (!empty($meta['modulo']))      $base['modulo'] = $meta['modulo'];
    if (!empty($meta['registro_id'])) $base['registro_id'] = (int)$meta['registro_id'];
    // Un reenvío apunta al envío original (Envios::reenviar lo manda aquí).
    // Sin copiarlo, historico_envios.reenvio_de quedaba siempre en NULL y la
    // bitácora no podía marcar la fila como reenvío ni seguir la cadena; va
    // también en la fila del fallo. Sólo ids válidos: un 0 o un texto no
    // apuntan a ningún envío, y la columna se queda en NULL ("no es reenvío").
    $reenvioDe = (int)($meta['reenvio_de'] ?? 0);
    if ($reenvioDe > 0) $base['reenvio_de'] = $reenvioDe;
    // Los de maquinaria se siguen guardando también en equipo_id, que es por
    // donde los busca el historial de los registros viejos.
    if (($meta['modulo'] ?? '') === 'equipo' && !empty($meta['registro_id']))
        $base['equipo_id'] = (int)$meta['registro_id'];

    // Algunos módulos anotan por su cuenta un instante después, porque tienen
    // a mano el id del registro que aquí no se ve. Esos piden no duplicar,
    // pero un FALLO se anota igual: si revienta, el otro registro nunca corre.
    $soloFallo = !empty($meta['sin_bitacora']);

    try {
        $mail->send();
    } catch (\Throwable $e) {
        if (class_exists('Envios')) Envios::anotarFallo($pdo, $base, $e->getMessage());
        throw $e;
    }
    if (!$soloFallo && class_exists('Envios')) Envios::anotar($pdo, $base + ['ok' => 1]);
}

function columnaExiste(PDO $pdo, string $tabla, string $columna): bool {
    // La conexión forma parte de la clave: dos conexiones pueden apuntar a bases
    // distintas, y recordar la respuesta de una para la otra haría nombrar una
    // columna que allí no existe, rompiendo la consulta entera.
    //
    // Se indexa con WeakMap y no con spl_object_id() porque PHP REUTILIZA ese
    // id en cuanto el objeto anterior se libera: una conexión nueva heredaba
    // las respuestas de una ya cerrada, y con un "sí" prestado la migración se
    // saltaba la columna que todavía no existía. El WeakMap suelta la entrada
    // cuando se muere la conexión, así que no hay id que colisione.
    static $cache = null;
    if ($cache === null) $cache = new WeakMap();
    $vistas = $cache[$pdo] ?? [];
    // Sólo se recuerda el "sí". Un "no" no se guarda porque es inestable: en la
    // misma petición, una migración puede crear la columna un instante después,
    // y recordar el "no" haría que el guardado posterior se saltara ese campo
    // sin avisar a nadie. Un "sí", en cambio, no se vuelve falso: las columnas
    // no desaparecen solas.
    if (!empty($vistas["$tabla.$columna"])) return true;
    try {
        $st = $pdo->prepare(
            "SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?"
        );
        $st->execute([$tabla, $columna]);
        $hay = ((int)$st->fetchColumn()) > 0;
    } catch (\Throwable $e) {
        return false;
    }
    if ($hay) {
        $vistas["$tabla.$columna"] = true;
        $cache[$pdo] = $vistas;
    }
    return $hay;
}

/**
 * Marca "publicado en el portal del cliente".
 *
 * El portal mostraba los registros filtrando por su estado de flujo
 * (ENVIADO / EMITIDO / APROBADO). Con eso, devolver un expediente a Calidad
 * para corregirlo se lo quitaba al cliente de inmediato, junto con documentos
 * que ya tenía y podía necesitar ese mismo día.
 *
 * La bandera separa las dos ideas: el ESTADO dice en qué punto del flujo va el
 * expediente internamente; PUBLICADO dice si el cliente lo ve. Al retornar sólo
 * cambia el estado; lo publicado se mantiene hasta que Certificaciones vuelve a
 * emitir y sobrescribe los documentos.
 */
function ensurePublicado(PDO $pdo): void {
    static $hecho = false;
    if ($hecho) return;
    // El ALTER confirmaría la transacción que tenga abierta quien llama: ahí
    // no se hace nada (cualquier base que ya pasó por aquí tiene la columna) y
    // queda para la siguiente llamada fuera de una transacción.
    if ($pdo->inTransaction()) return;
    $hecho = true;

    // El relleno es idempotente: marca como publicado lo que está en el estado
    // de "ya entregado". Un expediente retenido en Calidad no está en ese
    // estado, así que repetirlo no lo publica. Por eso no hace falta una tabla
    // marcadora, cuya creación podría fallar y dejar sin marcar todo lo emitido
    // antes de este cambio.
    $tablas = [
        ['equipos',              "estado  = 'ENVIADO'"],
        ['accesorios_sesiones',  "estatus = 'EMITIDO'"],
        ['arneses_sesiones',     "estatus = 'EMITIDO'"],
        ['participantes_cursos', "estatus = 'EMITIDO'"],
        ['pnd_inspecciones',     "estado  = 'APROBADO'"],
    ];
    foreach ($tablas as [$t, $cond]) {
        // Cada sentencia va aislada: que una tabla falte no puede impedir que
        // las demás queden marcadas.
        try { $pdo->exec("ALTER TABLE `$t` ADD COLUMN IF NOT EXISTS publicado TINYINT NOT NULL DEFAULT 0"); }
        catch (\Throwable $e) { /* la columna ya existe */ }
        try { $pdo->exec("UPDATE `$t` SET publicado = 1 WHERE $cond AND publicado = 0"); }
        catch (\Throwable $e) { error_log("[ensurePublicado] $t: " . $e->getMessage()); }
    }
}

/**
 * Series de códigos QR por tipo de registro: el primer dígito identifica a qué
 * corresponde la etiqueta. Los equipos (maquinaria, accesorios de izaje y
 * equipo contra caídas) usan la serie 4; el personal de cursos, la 7.
 */
const QR_PREFIJO_EQUIPO   = '4';
const QR_PREFIJO_PERSONAL = '7';

/**
 * Longitud admitida de un código impreso en placa.
 *
 * Conviven varias series: maquinaria y personal traen 10 dígitos, el lote
 * anterior de accesorios 9, y las placas grabadas de aluminio 6.
 *
 * Se acepta lo que venga impreso y NUNCA se rellena ni se recorta: quien valida
 * teclea lo que ve en la placa, así que el código guardado tiene que ser el
 * mismo carácter por carácter —012871 no es 12871—. No hay riesgo de choque
 * entre lotes porque distinta longitud es distinto código.
 *
 * El rango es de longitudes, no una lista de las tres que hoy existen: un lote
 * nuevo de 7 u 8 dígitos entra sin tocar código. Teclear de menos no afecta a
 * nadie: el código simplemente no aparece.
 */
const QR_LONGITUD_MIN = 6;
const QR_LONGITUD_MAX = 10;

/** ¿Tiene forma de código de placa (sólo dígitos, entre 6 y 10)? */
function qrFormatoValido(string $qr): bool {
    return (bool)preg_match('/^\d{' . QR_LONGITUD_MIN . ',' . QR_LONGITUD_MAX . '}$/', trim($qr));
}

/**
 * La cuenta activa de inspector que lleva $busca como palabra completa en su
 * nombre o en su usuario: con "MICHEL", "Michel García" o "michel.g" sí,
 * "Michelle" no.
 *
 * Devuelve null si no hay ninguna o si hay más de una que podría ser: una
 * precarga que se equivoca de persona es peor que una que no se aplica y se
 * reintenta. Cuando hay varias, gana la que tiene Inspector como rol principal
 * sobre la que sólo lo tiene como rol adicional.
 */
function cuentaInspectorPorNombre(PDO $pdo, string $busca): ?string {
    try {
        $st = $pdo->prepare(
            "SELECT * FROM usuarios WHERE UPPER(nombre) LIKE ? OR UPPER(usuario) LIKE ?"
        );
        $st->execute(['%' . $busca . '%', '%' . $busca . '%']);
        $filas = $st->fetchAll();
    } catch (\Throwable $e) {
        return null;
    }

    $palabra   = '/(^|[^\p{L}])' . preg_quote($busca, '/') . '($|[^\p{L}])/u';
    $principal = [];
    $adicional = [];
    foreach ($filas as $u) {
        if (isset($u['activo']) && (int)$u['activo'] === 0) continue;
        if (!preg_match($palabra, mb_strtoupper((string)($u['nombre'] ?? '')))
            && !preg_match($palabra, mb_strtoupper((string)($u['usuario'] ?? '')))) continue;

        $rol   = strtoupper(trim((string)($u['rol'] ?? '')));
        $extra = array_map('trim', explode(',', strtoupper((string)($u['roles_extra'] ?? ''))));
        if ($rol === 'INSPECTOR')                    $principal[] = (string)$u['usuario'];
        elseif (in_array('INSPECTOR', $extra, true)) $adicional[] = (string)$u['usuario'];
    }

    if (count($principal) === 1) return $principal[0];
    if (!$principal && count($adicional) === 1) return $adicional[0];
    if ($principal || $adicional) {
        error_log("[precarga] más de una cuenta de inspector con '$busca', no se adivina");
    }
    return null;
}

/** Mensaje único para cuando el formato no cuadra. */
function qrMensajeFormato(): string {
    return 'El código debe tener entre ' . QR_LONGITUD_MIN . ' y ' . QR_LONGITUD_MAX
         . ' dígitos, tal como viene impreso en la placa (con sus ceros de adelante).';
}

/** ¿El código pertenece a la serie indicada? */
function qrEsDeSerie(string $qr, string $prefijo): bool {
    $qr = trim($qr);
    return $qr !== '' && $qr[0] === $prefijo;
}

/**
 * Placas del lote anterior: 9 dígitos que empiezan con 6. Se imprimieron para
 * accesorios, pero también quedaron pegadas en equipos (p. ej. recipientes
 * sujetos a presión), y la placa ya está en el equipo: se aceptan como código
 * de equipo. El choque con otro registro lo sigue impidiendo la revisión de
 * dueño del código, igual que con cualquier otro.
 */
const QR_PREFIJO_LOTE_ANTERIOR = '6';

/** ¿Sirve como código de un equipo? Serie 4, o placa del lote anterior. */
function qrSirveParaEquipo(string $qr): bool {
    $qr = trim($qr);
    if (qrEsDeSerie($qr, QR_PREFIJO_EQUIPO)) return true;
    return strlen($qr) === 9 && ctype_digit($qr) && qrEsDeSerie($qr, QR_PREFIJO_LOTE_ANTERIOR);
}

/** Nombre legible de una serie, para los mensajes de error. */
function qrNombreSerie(string $prefijo): string {
    return $prefijo === QR_PREFIJO_PERSONAL ? 'personal' : 'equipo';
}

/**
 * Siguiente código libre de una serie. Primero se reaprovecha el más bajo sin
 * usar del banco; si la serie está agotada, se continúa a partir del mayor
 * emitido. Devuelve siempre 10 dígitos empezando por el prefijo.
 *
 * El código se aparta antes de devolverlo (apartarNumero): dos aprobaciones
 * al mismo tiempo recibían el mismo «libre más bajo» y dos participantes
 * quedaban con la misma placa. Ahora la segunda recibe el siguiente. El
 * apartado se suelta al terminar la petición: quien lo pidió ya lo marcó como
 * usado (qrRegistrarUsado) o, si no lo usó, vuelve a quedar libre.
 */
function siguienteQrSerie(PDO $pdo, string $prefijo): string {
    $like = $prefijo . '%';

    try {
        $st = $pdo->prepare(
            "SELECT identificador FROM qr_codigos
             WHERE usado = 0 AND identificador LIKE ? AND LENGTH(identificador) = 10
             ORDER BY CAST(identificador AS UNSIGNED) LIMIT 50"
        );
        $st->execute([$like]);
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $libre) {
            // false: lo tiene apartado otra petición en este momento.
            if ($libre && apartarNumero($pdo, 'qr', (string)$libre) !== false) return (string)$libre;
        }
    } catch (\Throwable $e) { /* el banco aún no existe */ }

    // Serie sin códigos libres: continuar desde el mayor ya emitido en ella.
    $max = (int)($prefijo . '000000000');
    $fuentes = [
        ['qr_codigos',           'identificador'],
        ['equipos',              'qr_codigo'],
        ['participantes_cursos', 'qr_codigo'],
        ['accesorios_sesiones',  'qr_codigo'],
        ['accesorios_izaje',     'qr_codigo'],
        ['arneses_sesiones',     'qr_codigo'],
        ['arneses_items',        'qr_codigo'],
    ];
    foreach ($fuentes as [$tabla, $col]) {
        try {
            $st = $pdo->prepare(
                "SELECT MAX(CAST(`$col` AS UNSIGNED)) FROM `$tabla`
                 WHERE `$col` LIKE ? AND LENGTH(`$col`) = 10"
            );
            $st->execute([$like]);
            $max = max($max, (int)$st->fetchColumn());
        } catch (\Throwable $e) { /* tabla o columna aún no existe */ }
    }
    $n = $max + 1;
    for ($i = 0; $i < 200; $i++, $n++) {
        $qr = str_pad((string)$n, 10, '0', STR_PAD_LEFT);
        if (apartarNumero($pdo, 'qr', $qr) !== false) break;
    }
    return str_pad((string)$n, 10, '0', STR_PAD_LEFT);
}

/**
 * Siguiente código libre para un accesorio de izaje.
 *
 * Los accesorios no tienen serie propia definida todavía y sus placas conviven
 * en dos longitudes, así que en vez de calcular un número se entrega el más
 * bajo sin usar del banco: son las placas que realmente están en la mano. Sólo
 * se descartan los de la serie de personal, que sí está definida y no debe
 * acabar pegada en un accesorio.
 *
 * Devuelve '' si el banco no tiene códigos libres; entonces se capturan a mano
 * o se carga el lote nuevo desde Calidad.
 */
function siguienteQrAccesorio(PDO $pdo): string {
    $lote = siguientesQrAccesorio($pdo, 1);
    return $lote[0] ?? '';
}

/**
 * Los mismos códigos, pero varios de golpe: al clonar un accesorio se asignan
 * tantas placas como copias. Devuelve menos de $n (o vacío) si el banco no
 * alcanza; nunca inventa números.
 */
function siguientesQrAccesorio(PDO $pdo, int $n = 1): array {
    $n = max(1, min(50, $n));
    try {
        $st = $pdo->prepare(
            "SELECT identificador FROM qr_codigos
             WHERE usado = 0
               AND identificador NOT LIKE ?
               AND LENGTH(identificador) BETWEEN ? AND ?
             ORDER BY LENGTH(identificador), CAST(identificador AS UNSIGNED) LIMIT $n"
        );
        // Los límites van como enteros: LENGTH() devuelve número y un
        // parámetro de texto no compara igual en todos los motores.
        $st->bindValue(1, QR_PREFIJO_PERSONAL . '%');
        $st->bindValue(2, QR_LONGITUD_MIN, PDO::PARAM_INT);
        $st->bindValue(3, QR_LONGITUD_MAX, PDO::PARAM_INT);
        $st->execute();
        return array_map('strval', $st->fetchAll(PDO::FETCH_COLUMN) ?: []);
    } catch (\Throwable $e) {
        return [];
    }
}

/**
 * Genera un código QR de 10 dígitos desde el catálogo o uno nuevo.
 */
function generarCodigoQR(PDO $pdo): string {
    // Se reclama con «AND usado = 0»: si dos peticiones leen el mismo código
    // libre, sólo una lo marca (rowCount 1) y la otra prueba con el siguiente.
    for ($i = 0; $i < 20; $i++) {
        $stmt = $pdo->query("SELECT identificador FROM qr_codigos WHERE usado = 0 LIMIT 1");
        $row  = $stmt->fetch();
        if (!$row) break;
        $up = $pdo->prepare("UPDATE qr_codigos SET usado = 1 WHERE identificador = ? AND usado = 0");
        $up->execute([$row['identificador']]);
        if ($up->rowCount() === 1) return $row['identificador'];
    }
    // Si no hay en catálogo, generar uno nuevo
    return str_pad((string) random_int(1000000000, 9999999999), 10, '0', STR_PAD_LEFT);
}

/**
 * Genera un código QR en PNG con un generador interno (sin depender de un
 * servicio externo como quickchart.io) y devuelve los bytes del archivo.
 * $sizeTotal es el ancho/alto total deseado en px; se calcula el tamaño por
 * módulo del QR para acercarse a esa medida (mínimo 2 px/módulo, para que
 * siga siendo legible).
 */
function qrPngBytes(string $texto, int $sizeTotal = 300, int $margin = 8): string {
    if ($texto === '') return '';
    if (!class_exists('QRCode')) {
        require_once __DIR__ . '/lib/qrcode.php';
    }
    try {
        $qr = QRCode::getMinimumQRCode($texto, QR_ERROR_CORRECT_LEVEL_M);
        $moduleCount = $qr->getModuleCount();
        $px  = max(2, (int)round(($sizeTotal - $margin * 2) / max(1, $moduleCount)));
        $img = $qr->createImage($px, $margin);
        ob_start();
        imagepng($img);
        $bytes = (string)ob_get_clean();
        imagedestroy($img);
        return $bytes;
    } catch (\Throwable $e) {
        error_log('[qrPngBytes] ' . $e->getMessage());
        return '';
    }
}

/** Igual que qrPngBytes() pero como data URI, lista para <img src="..."> o para incrustar en un PDF sin descargas por HTTP. */
function qrDataUri(string $texto, int $sizeTotal = 300, int $margin = 8): string {
    $bytes = qrPngBytes($texto, $sizeTotal, $margin);
    return $bytes !== '' ? ('data:image/png;base64,' . base64_encode($bytes)) : '';
}

/** Texto que codifica el QR de validación de un folio/código de certificado. */
function textoQR(string $codigo): string {
    if (!$codigo) return '';
    return rtrim(SITE_URL, '/') . '/validar.html?qr=' . urlencode($codigo);
}

/** Bytes PNG del QR de validación de un folio/código — para incrustar directo en PDFs (sin red). */
function qrCodigoPngBytes(string $codigo, int $sizeTotal = 300, int $margin = 8): string {
    return qrPngBytes(textoQR($codigo), $sizeTotal, $margin);
}

/**
 * Construye la URL del QR usando nuestro generador interno (qr.php), para
 * usarse en <img src> del lado del navegador. Antes apuntaba a quickchart.io
 * (servicio externo) — se quitó esa dependencia para no depender de la
 * disponibilidad ni de la red de un tercero.
 */
function urlQR(string $codigo): string {
    $texto = textoQR($codigo);
    if (!$texto) return '';
    return rtrim(SITE_URL, '/') . '/qr.php?text=' . urlencode($texto) . '&size=300';
}

/**
 * Registra en el banco (qr_codigos) un código QR capturado manualmente por
 * Calidad y lo marca como usado. Si el código no existía en el banco, lo
 * inserta; de esta forma el código captado queda registrado (y no se vuelve a
 * asignar a otro registro) SIN exigir que haya sido pre-generado.
 *
 * @param int|null $equipoId  ID del equipo que lo usa (para el catálogo de equipos).
 */
function qrRegistrarUsado(PDO $pdo, string $qr, ?int $equipoId = null): void {
    $qr = trim($qr);
    if ($qr === '') return;
    try {
        $pdo->prepare(
            "INSERT INTO qr_codigos (identificador, usado, equipo_id)
             VALUES (?, 1, ?)
             ON DUPLICATE KEY UPDATE usado = 1, equipo_id = VALUES(equipo_id)"
        )->execute([$qr, $equipoId]);
    } catch (\Throwable $e) {
        error_log('[qrRegistrarUsado] ' . $e->getMessage());
    }
}

/**
 * A quién pertenece un código QR que ya está en uso.
 *
 * Cuando Calidad captura una placa y el sistema contesta "ese código ya está en
 * uso", ahí se acaba la ayuda: hay que ir a buscar a mano en qué registro
 * quedó, entre equipos, personal, arneses y accesorios. Esta función responde
 * la pregunta que de verdad se está haciendo, que es de quién es.
 *
 * Se busca en las seis tablas que guardan un QR. Cada consulta va aislada: que
 * una tabla falte —una base de división recién creada, un módulo que ahí no se
 * usa— no puede impedir que las demás contesten.
 *
 * @param string $qr       El identificador capturado.
 * @param array  $excepto  ['tabla' => 'equipos', 'id' => 12] para no reportar
 *                         como ajeno el registro que se está editando.
 * @param array|null $fallas  Devuelve las tablas que no se pudieron consultar.
 *                         Importa para qrHuerfano: "nadie lo trae" no significa
 *                         lo mismo si media tabla no contestó.
 * @return array|null      ['modulo','quien','folio','cliente'] o null si nadie lo tiene.
 */
function duenoDelQR(PDO $pdo, string $qr, array $excepto = [], ?array &$fallas = null): ?array {
    $fallas = [];
    $qr = trim($qr);
    if ($qr === '') return null;

    $saltar = fn(string $tabla, $id) =>
        ($excepto['tabla'] ?? '') === $tabla && (int)($excepto['id'] ?? 0) === (int)$id;

    // Los QR adicionales de un equipo también son suyos.
    $condEquipo = asegurarQrExtraEquipos($pdo)
        ? '(qr_codigo = ? OR id IN (SELECT equipo_id FROM equipos_qr_extra WHERE qr = ?))' : 'qr_codigo = ?';

    // Cada entrada: [tabla, SQL, cómo describir al dueño].
    $fuentes = [
        ['equipos',
         "SELECT id, control, cliente, maquinaria, marca, modelo, serie
            FROM equipos WHERE {$condEquipo} LIMIT 1",
         'Equipos',
         fn($r) => trim(implode(' ', array_filter([$r['maquinaria'], $r['marca'], $r['modelo']])))
                 . (trim((string)$r['serie']) !== '' ? ' · s/n ' . $r['serie'] : '')],

        ['participantes_cursos',
         "SELECT id, control, empresa_nombre AS cliente, nombre_completo
            FROM participantes_cursos WHERE qr_codigo = ? LIMIT 1",
         'Personal',
         fn($r) => (string)$r['nombre_completo']],

        ['arneses_sesiones',
         "SELECT id, control, cliente FROM arneses_sesiones WHERE qr_codigo = ? LIMIT 1",
         'Arneses',
         fn($r) => 'Sesión de arneses'],

        ['arneses_items',
         "SELECT i.id, s.control, s.cliente, i.id_arnes, i.marca, i.serie
            FROM arneses_items i LEFT JOIN arneses_sesiones s ON s.id = i.sesion_id
           WHERE i.qr_codigo = ? LIMIT 1",
         'Arneses',
         fn($r) => trim(implode(' ', array_filter([$r['id_arnes'], $r['marca']])))
                 . (trim((string)$r['serie']) !== '' ? ' · s/n ' . $r['serie'] : '')],

        ['accesorios_sesiones',
         "SELECT id, control, cliente FROM accesorios_sesiones WHERE qr_codigo = ? LIMIT 1",
         'Accesorios',
         fn($r) => 'Sesión de accesorios'],

        ['accesorios_izaje',
         "SELECT a.id, s.control, s.cliente, a.id_accesorio, a.marca, a.serie
            FROM accesorios_izaje a LEFT JOIN accesorios_sesiones s ON s.id = a.sesion_id
           WHERE a.qr_codigo = ? LIMIT 1",
         'Accesorios',
         fn($r) => trim(implode(' ', array_filter([$r['id_accesorio'], $r['marca']])))
                 . (trim((string)$r['serie']) !== '' ? ' · s/n ' . $r['serie'] : '')],
    ];

    foreach ($fuentes as [$tabla, $sql, $modulo, $describir]) {
        try {
            $st = $pdo->prepare($sql);
            $st->execute(array_fill(0, substr_count($sql, '?'), $qr));
            $r = $st->fetch(PDO::FETCH_ASSOC);
            if (!$r || $saltar($tabla, $r['id'] ?? 0)) continue;
            return [
                'modulo'  => $modulo,
                'quien'   => trim((string)$describir($r)) ?: 'Registro sin descripción',
                'folio'   => trim((string)($r['control'] ?? '')),
                'cliente' => trim((string)($r['cliente'] ?? '')),
            ];
        } catch (\Throwable $e) {
            // Tabla ausente o columna que aún no existe en esta base.
            $fallas[] = $tabla;
            continue;
        }
    }
    return null;
}

/**
 * Una placa que el banco da por ocupada y que ningún registro trae.
 *
 * Pasa cuando un registro suelta su código por un camino que no lo devolvió al
 * banco. La marca se queda ocupando una placa que de verdad está libre, y al
 * intentar asignarla el sistema se niega sin poder decir de quién es: ése es
 * exactamente el aviso genérico "ya está en uso por otro registro", que no
 * nombra a nadie porque no hay nadie.
 *
 * Se contesta que sí SÓLO si las seis tablas se pudieron consultar y ninguna
 * lo trae. Si alguna falla, se contesta que no: ante la duda la placa se queda
 * ocupada. Liberar de más sería acabar con el mismo número en dos registros, y
 * eso es justo lo que rompe la validación pública.
 */
function qrHuerfano(PDO $pdo, string $qr, array $excepto = []): bool {
    $qr = trim($qr);
    if ($qr === '') return false;
    $fallas = [];
    $dueno  = duenoDelQR($pdo, $qr, $excepto, $fallas);
    return $dueno === null && $fallas === [];
}

/**
 * Le quita el código a un registro de personal y le asigna otro de su serie.
 *
 * Existe para un caso concreto: una placa ya pegada en un equipo —o en una
 * pieza— que resulta estar también en una persona. El adhesivo no se despega
 * sin dañarlo; el código de la persona sí se puede cambiar. Así que cede el
 * personal, y sólo el personal: si quien tiene el código es un equipo, un
 * arnés o un accesorio, esta función no hace nada. Detrás de esos hay una
 * etiqueta física que nadie va a ir a cambiar.
 *
 * El código nuevo sale de la serie que le toca al personal, no del primero
 * libre que haya: las series son la forma en que el sistema distingue de un
 * vistazo qué tipo de registro es cada placa.
 *
 * No toca los documentos ni el estado del participante. Si ya tenía papeles
 * emitidos, quedan apuntando a un código que dejó de ser suyo, y eso se avisa
 * en el mensaje para que se decida qué hacer; el sistema no lo decide solo.
 */
function sustituirQrDePersonal(PDO $pdo, string $qr, string $usuario): array {
    $qr = trim($qr);
    if ($qr === '') return ['ok' => false, 'message' => 'Falta el código.'];

    try {
        $st = $pdo->prepare(
            "SELECT id, nombre_completo, control, estatus
               FROM participantes_cursos WHERE qr_codigo = ? LIMIT 1"
        );
        $st->execute([$qr]);
        $p = $st->fetch(PDO::FETCH_ASSOC);
    } catch (\Throwable $e) {
        error_log('[sustituirQrDePersonal] ' . $e->getMessage());
        return ['ok' => false, 'message' => 'No se pudo consultar el registro de personal.'];
    }

    if (!$p) {
        return ['ok' => false,
            'message' => 'Ese código no lo tiene un registro de personal, así que no se puede sustituir. '
                       . 'Detrás de un equipo, un arnés o un accesorio hay una etiqueta física.'];
    }

    $nuevo = siguienteQrSerie($pdo, QR_PREFIJO_PERSONAL);
    if ($nuevo === '' || $nuevo === $qr) {
        return ['ok' => false, 'message' => 'No hay códigos disponibles en la serie de personal.'];
    }
    // El siguiente de la serie sale del banco, pero se comprueba igual: si por
    // lo que sea ya estuviera puesto en algún registro, cambiaríamos un choque
    // por otro.
    if (duenoDelQR($pdo, $nuevo) !== null) {
        return ['ok' => false,
            'message' => 'El siguiente código de la serie de personal ya está en uso. Revisa el banco de placas.'];
    }

    try {
        $pdo->prepare("UPDATE participantes_cursos SET qr_codigo = ? WHERE id = ?")
            ->execute([$nuevo, (int)$p['id']]);
        qrRegistrarUsado($pdo, $nuevo);
    } catch (\Throwable $e) {
        error_log('[sustituirQrDePersonal] ' . $e->getMessage());
        return ['ok' => false, 'message' => 'No se pudo reasignar el código del participante.'];
    }

    $quien  = trim((string)$p['nombre_completo']) ?: ('participante ' . $p['id']);
    $folio  = trim((string)$p['control']);
    $emitido = (string)($p['estatus'] ?? '') === 'EMITIDO';

    error_log(sprintf('[QR] %s sustituyó %s: pasó de %s a %s (%s)',
        $usuario, $quien, $qr, $nuevo, $folio !== '' ? $folio : 's/folio'));

    $msg = "El código quedó libre: a $quien"
         . ($folio !== '' ? " (folio $folio)" : '')
         . " se le asignó el $nuevo.";
    if ($emitido) {
        $msg .= ' Ojo: sus documentos ya estaban emitidos con el código anterior, '
              . 'así que hay que regenerarlos y reenviarlos.';
    }

    return ['ok' => true, 'message' => $msg, 'persona' => $quien,
            'folio' => $folio, 'nuevo' => $nuevo, 'emitido' => $emitido];
}

/**
 * La negativa por código ocupado, diciendo además si se puede sustituir.
 *
 * El frontend usa `sustituible` para ofrecer la casilla de autorización. Sólo
 * se marca cuando el dueño es personal: es el único caso en que ceder el
 * código no obliga a despegar una etiqueta.
 */
function respuestaQrOcupado(PDO $pdo, string $qr, array $excepto = []): array {
    $d = duenoDelQR($pdo, $qr, $excepto);
    $r = ['status' => 'error', 'message' => avisoQrOcupado($pdo, $qr, $excepto)];
    if ($d && $d['modulo'] === 'Personal') {
        $r['sustituible'] = true;
        $r['ocupado_por'] = $d['quien'] . ($d['folio'] !== '' ? ' (folio ' . $d['folio'] . ')' : '');
        $r['message']     = rtrim($r['message'], '.') . '. Puedes autorizar la sustitución: '
                          . 'el código pasa a este registro y a ' . $d['quien']
                          . ' se le asigna otro de la serie de personal.';
    }
    return $r;
}

/**
 * Los códigos QR que están puestos en más de un registro.
 *
 * Una placa duplicada no se anuncia sola: cada registro se ve bien por su
 * lado, y el choque sólo aparece cuando alguien escanea y le sale lo que no
 * es. Esta función los saca todos de una vez.
 *
 * @return array Lista de ['qr' => …, 'registros' => [ ['modulo','quien','folio','cliente'], … ]].
 */
function qrDuplicados(PDO $pdo): array {
    $fuentes = [
        ['Equipos', "SELECT qr_codigo AS qr, control, cliente,
                            TRIM(CONCAT_WS(' ', maquinaria, marca, modelo)) AS quien
                       FROM equipos WHERE qr_codigo IS NOT NULL AND qr_codigo <> ''"],
        ['Personal', "SELECT qr_codigo AS qr, control, empresa_nombre AS cliente,
                             nombre_completo AS quien
                        FROM participantes_cursos WHERE qr_codigo IS NOT NULL AND qr_codigo <> ''"],
        ['Arneses', "SELECT qr_codigo AS qr, control, cliente, 'Sesión de arneses' AS quien
                       FROM arneses_sesiones WHERE qr_codigo IS NOT NULL AND qr_codigo <> ''"],
        ['Arneses', "SELECT i.qr_codigo AS qr, s.control, s.cliente,
                            TRIM(CONCAT_WS(' ', i.id_arnes, i.marca)) AS quien
                       FROM arneses_items i LEFT JOIN arneses_sesiones s ON s.id = i.sesion_id
                      WHERE i.qr_codigo IS NOT NULL AND i.qr_codigo <> ''"],
        ['Accesorios', "SELECT qr_codigo AS qr, control, cliente, 'Sesión de accesorios' AS quien
                          FROM accesorios_sesiones WHERE qr_codigo IS NOT NULL AND qr_codigo <> ''"],
        ['Accesorios', "SELECT a.qr_codigo AS qr, s.control, s.cliente,
                               TRIM(CONCAT_WS(' ', a.id_accesorio, a.marca)) AS quien
                          FROM accesorios_izaje a LEFT JOIN accesorios_sesiones s ON s.id = a.sesion_id
                         WHERE a.qr_codigo IS NOT NULL AND a.qr_codigo <> ''"],
    ];

    $porCodigo = [];
    foreach ($fuentes as [$modulo, $sql]) {
        try {
            foreach ($pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
                $qr = trim((string)$r['qr']);
                if ($qr === '') continue;
                $porCodigo[$qr][] = [
                    'modulo'  => $modulo,
                    'quien'   => trim((string)($r['quien'] ?? '')) ?: 'Registro sin descripción',
                    'folio'   => trim((string)($r['control'] ?? '')),
                    'cliente' => trim((string)($r['cliente'] ?? '')),
                ];
            }
        } catch (\Throwable $e) {
            continue;   // tabla ausente en esta base
        }
    }

    $out = [];
    foreach ($porCodigo as $qr => $regs) {
        // El casteo importa: PHP convierte a entero una clave numérica, y una
        // placa es una cadena (puede traer ceros a la izquierda).
        if (count($regs) > 1) $out[] = ['qr' => (string)$qr, 'registros' => $regs];
    }
    // Los choques entre módulos distintos son los que rompen la validación
    // pública, así que van primero.
    usort($out, function ($a, $b) {
        $mods = fn($x) => count(array_unique(array_column($x['registros'], 'modulo')));
        return ($mods($b) <=> $mods($a)) ?: strcmp($a['qr'], $b['qr']);
    });
    return $out;
}

/**
 * El aviso de QR ocupado, con el dueño cuando se puede averiguar.
 *
 * Si no se encuentra a nadie se devuelve el aviso de siempre: el código puede
 * estar marcado como usado en el banco sin que ningún registro lo traiga
 * todavía, y decir "no se sabe de quién" sería peor que no decir nada.
 */
function avisoQrOcupado(PDO $pdo, string $qr, array $excepto = []): string {
    $d = duenoDelQR($pdo, $qr, $excepto);
    if (!$d) return 'Ese código QR ya está en uso por otro registro.';

    $partes = [$d['quien']];
    if ($d['cliente'] !== '') $partes[] = 'de ' . $d['cliente'];
    if ($d['folio']   !== '') $partes[] = '(folio ' . $d['folio'] . ')';

    return 'Ese código QR ya está asignado a ' . implode(' ', $partes)
         . ', en ' . $d['modulo'] . '. Usa una placa distinta.';
}

/**
 * Formatea una fecha a dd/MM/yyyy.
 */
function formatFecha(?string $fecha): string {
    if (!$fecha) return '';
    try {
        $d = new DateTime($fecha);
        return $d->format('d/m/Y');
    } catch (Exception $e) {
        return $fecha;
    }
}

/**
 * Calcula días restantes hasta la fecha de vencimiento (1 año desde $fechaCert).
 * Devuelve [dias, vencimiento_str, vigente]
 */
function calcularVigencia(?string $fechaCert): array {
    // '0000-00-00' (cabe con el sql_mode de producción) es «sin fecha»: si no,
    // salía «vence el 30/11/0000».
    if (!$fechaCert || str_starts_with(trim($fechaCert), '0000-00-00')) {
        return ['dias' => null, 'vencimiento' => '', 'vigente' => false];
    }
    try {
        $f   = new DateTime($fechaCert);
        $venc = clone $f;
        $venc->modify('+1 year');
        $hoy = new DateTime('today');
        $diff = (int) $hoy->diff($venc)->format('%r%a');
        return [
            'dias'       => $diff,
            'vencimiento'=> $venc->format('d/m/Y'),
            'vigente'    => $diff >= 0,
        ];
    } catch (Exception $e) {
        return ['dias' => null, 'vencimiento' => '', 'vigente' => false];
    }
}

/**
 * Condición SQL: la cuenta «u» no es un sub-usuario, o su cuenta principal
 * «p» (LEFT JOIN usuarios p ON p.id = u.usuario_padre_id) existe y está
 * activa. La usan validarToken, Auth::login, Auth::filaParaSesion,
 * Dispositivos y VistaPortal: un sub-usuario no entra si su cliente fue dado
 * de baja o eliminado, y vuelve a entrar en cuanto se reactiva la principal,
 * sin desactivar a nadie en cascada.
 */
const SQL_PADRE_ACTIVO = '(u.usuario_padre_id IS NULL OR u.usuario_padre_id = 0 OR p.activo = 1)';

/**
 * Valida el token de sesión enviado en cada request.
 * Busca en: Authorization header o campo "token" del body/query.
 */
function validarToken(PDO $pdo, ?string $token): ?array {
    if (!$token) return null;

    // Vista del portal desde Administración: entra como la cuenta del cliente,
    // de sólo consulta (ver VistaPortal.php). Su token no es el del cliente.
    if (str_starts_with($token, 'vista.')) {
        if (!class_exists('VistaPortal')) require_once __DIR__ . '/VistaPortal.php';
        $u = VistaPortal::usuarioDeToken($pdo, $token);
        if (!$u) return null;
        $admin = (string)$u['vista_admin'];
        $u = resolverRolActivo($u);
        $u['vista_admin'] = $admin;
        return $u;
    }

    // Sesión de un dispositivo (ver Auth::abrirSesion): cada teléfono,
    // tablet o computadora tiene la suya, con su propio rol activo, y entrar en
    // uno ya no cierra la de los demás.
    //
    // Un sub-usuario de cliente vale sólo mientras su cuenta principal exista
    // y esté activa (SQL_PADRE_ACTIVO): al dar de baja a un cliente, sus
    // mecánicos y su gente de RH seguían viendo y descargando los documentos
    // de la empresa. Vuelven solos si se reactiva la principal.
    try {
        $st = $pdo->prepare(
            "SELECT u.id, u.usuario, u.rol, u.nombre, u.id_cliente, u.usuario_padre_id, u.permiso_sub,
                    u.permiso_mantenimiento, u.permiso_rh, u.roles_extra, s.rol_activo
             FROM sesiones_usuario s
             INNER JOIN usuarios u ON u.id = s.usuario_id
             LEFT JOIN usuarios p ON p.id = u.usuario_padre_id
             WHERE s.token = ? AND s.expira > ? AND u.activo = 1 AND " . SQL_PADRE_ACTIVO
        );
        $st->execute([$token, date('Y-m-d H:i:s')]);
        $usr = $st->fetch();
        if ($usr) return resolverRolActivo($usr);
    } catch (\Throwable $e) {
        // Tabla todavía no creada o columnas sin migrar: se sigue como antes.
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT u.id, u.usuario, u.rol, u.nombre, u.id_cliente, u.usuario_padre_id, u.permiso_sub,
                    u.permiso_mantenimiento, u.permiso_rh, u.roles_extra, u.rol_activo
             FROM usuarios u
             LEFT JOIN usuarios p ON p.id = u.usuario_padre_id
             WHERE u.session_token = ? AND u.activo = 1 AND u.token_expires > NOW() AND " . SQL_PADRE_ACTIVO
        );
        $stmt->execute([$token]);
    } catch (\PDOException $e) {
        // Compatibilidad: columnas de sub-usuario o de multi-rol aún no migradas
        $stmt = $pdo->prepare(
            "SELECT id, usuario, rol, nombre, id_cliente
             FROM usuarios
             WHERE session_token = ? AND activo = 1 AND token_expires > NOW()"
        );
        $stmt->execute([$token]);
    }
    $usr = $stmt->fetch();
    return $usr ? resolverRolActivo($usr) : null;
}

/**
 * Deja en 'rol' el rol con el que la sesión está trabajando.
 *
 * Una cuenta puede tener varios roles —el inspector que además entra a Calidad
 * y a Certificaciones—, y en vez de repasar los cientos de permisos que ya
 * comparan contra 'rol', se cambia lo que 'rol' contiene. Cada permiso sigue
 * preguntando lo mismo y la respuesta pasa a depender del sombrero puesto.
 *
 * El rol activo se valida SIEMPRE contra la lista de la cuenta en este momento:
 * si Admin le quitó el rol adicional, la sesión que lo tuviera puesto vuelve
 * sola a su rol principal sin esperar a que cierre sesión.
 *
 * Se agregan 'rol_base' (el principal, el que nadie puede quitarle) y 'roles'
 * (todos los que puede usar), para quien necesite el panorama completo.
 */
/**
 * ¿Puede esta cuenta poner una fecha de inspección distinta a la de hoy?
 *
 * Sólo quien además de inspeccionar tiene otro permiso de la casa —Calidad,
 * Certificaciones o Admin—. El inspector a secas no: su fecha es la del día.
 */
function puedeCambiarFechaInspeccion(array $usr): bool {
    $roles = array_map(fn($r) => strtoupper(trim((string)$r)), (array)($usr['roles'] ?? [$usr['rol'] ?? '']));
    return count(array_unique($roles)) > 1
        && (bool)array_intersect($roles, ['CALIDAD', 'CERTIFICACIONES', 'ADMIN']);
}

function resolverRolActivo(array $usr): array {
    $principal = strtoupper(trim((string)($usr['rol'] ?? '')));
    $roles     = $principal !== '' ? [$principal] : [];

    // Una cuenta de cliente no acumula nada, venga lo que venga en la columna.
    // El alta ya lo impide, pero esto no puede depender de que la única vía de
    // escritura sea el panel: un registro tocado a mano en la base no debe
    // poder convertir a un cliente en ADMIN.
    $deFuera = in_array($principal, ['CLIENTE', 'PARTICIPANTE', 'ACCESOS'], true);

    $extra = $deFuera ? '' : trim((string)($usr['roles_extra'] ?? ''));
    if ($extra !== '') {
        // CLIENTE y PARTICIPANTE no se acumulan: no son otro módulo de la casa,
        // son gente de fuera viendo sus propios documentos.
        $permitidos = array_diff(
            defined('ROLES_VALIDOS') ? ROLES_VALIDOS : ['ADMIN','INSPECTOR','CALIDAD','CERTIFICACIONES','ADMINISTRATIVO'],
            ['CLIENTE', 'PARTICIPANTE']
        );
        $permitidos = array_merge($permitidos, ['ADMINISTRATIVO']);
        foreach (explode(',', $extra) as $r) {
            $r = strtoupper(trim($r));
            if ($r !== '' && in_array($r, $permitidos, true) && !in_array($r, $roles, true)) {
                $roles[] = $r;
            }
        }
    }

    $activo = strtoupper(trim((string)($usr['rol_activo'] ?? '')));
    $usr['rol_base'] = $principal;
    $usr['roles']    = $roles;
    $usr['rol']      = in_array($activo, $roles, true) ? $activo : $principal;
    return $usr;
}

/**
 * Encuentra en qué división vive una sesión.
 *
 * Cada división tiene su propia base con el mismo esquema y sus propias
 * cuentas, así que una persona existe en una y sólo en una. El token no dice
 * de cuál es —viene del navegador— de modo que se busca en orden: la principal
 * primero, que es donde está casi todo el mundo.
 *
 * Devuelve ['division','pdo','usuario'] o null si el token no vale en ninguna.
 * La base encontrada queda registrada como la de esta petición
 * (avbaPdoPeticion).
 */
function resolverSesion(array $conexiones, ?string $token): ?array {
    if (!$token) return null;
    foreach ($conexiones as $division => $pdo) {
        try {
            $usr = validarToken($pdo, $token);
        } catch (\Throwable $e) {
            error_log("[resolverSesion] división '$division': " . $e->getMessage());
            continue;
        }
        if ($usr) {
            $usr['division'] = $division;
            avbaFijarPdoPeticion($pdo);
            return ['division' => $division, 'pdo' => $pdo, 'usuario' => $usr];
        }
    }
    return null;
}

/**
 * Registra un cambio en el historial_general.
 */
function registrarHistorial(PDO $pdo, string $usuario, ?int $equipoId, string $campo, ?string $anterior, ?string $nuevo, string $accion = 'UPDATE'): void {
    $stmt = $pdo->prepare(
        "INSERT INTO historial_general (usuario, equipo_id, campo, valor_anterior, valor_nuevo, accion)
         VALUES (?, ?, ?, ?, ?, ?)"
    );
    $stmt->execute([$usuario, $equipoId, $campo, $anterior, $nuevo, $accion]);
}

/**
 * Anota la baja de un registro de inspección.
 *
 * Cuando se elimina un expediente el registro desaparece de la base y, si ya
 * estaba emitido, también del portal del cliente: esta anotación es lo único
 * que queda de él. Guarda qué era y por qué se dio de baja, porque la unidad
 * de inspección tiene que poder justificar la baja de un folio emitido.
 *
 * Nunca lanza: no se puede impedir una eliminación legítima porque falle la
 * bitácora, pero sí queda constancia en el log del servidor.
 *
 * @param string $referencia  Identificador corto del expediente (cabe en 50).
 * @param string $descripcion Qué se eliminó, en texto legible.
 * @param string $motivo      Razón capturada por quien elimina.
 */
function registrarEliminacion(PDO $pdo, string $usuario, string $referencia, string $descripcion, string $motivo = ''): void {
    try {
        registrarHistorial(
            $pdo, $usuario, null,
            mb_substr($referencia, 0, 50),
            mb_substr($descripcion, 0, 2000),
            $motivo !== '' ? mb_substr($motivo, 0, 2000) : null,
            'DELETE'
        );
    } catch (\Throwable $e) {
        error_log("[registrarEliminacion] $referencia: " . $e->getMessage());
    }
}

/**
 * Corrige UTF-8 doblemente codificado que ocurre cuando datos se insertaron
 * con una conexión latin1 hacia columnas utf8/utf8mb4.
 * Ejemplo: "JuÃ¡rez" → "Juárez"
 * Si el string ya es UTF-8 correcto, lo deja intacto.
 *
 * La reparación sólo se acepta si al volver a codificarla se obtiene
 * exactamente el texto original. Sin esa prueba, un texto correcto con algún
 * carácter que no existe en Latin-1 —una raya «—», unos puntos suspensivos
 * «…», comillas de Word, «✓», un emoji— y sin acentos salía con '?' en su
 * lugar en TODAS las respuestas de la API (respuesta() pasa todo por aquí):
 * mb_convert_encoding pone '?' en lo que no puede representar, el resultado
 * queda en puro ASCII y pasaba por UTF-8 válido. Un texto doblemente
 * codificado de verdad sí cumple la ida y vuelta, así que se sigue reparando.
 */
function fixEncoding(mixed $v): mixed {
    if (is_string($v)) {
        // Solo strings con bytes multi-byte (≥ 0x80)
        if (!preg_match('/[\x80-\xff]/', $v)) return $v;
        // Convertir cada carácter UTF-8 a su equivalente ISO-8859-1
        $decoded = mb_convert_encoding($v, 'ISO-8859-1', 'UTF-8');
        // Era doble-codificado si el resultado es diferente, es UTF-8 válido
        // y regresa al original sin perder nada (ningún carácter se volvió '?').
        if ($decoded !== $v && mb_check_encoding($decoded, 'UTF-8')
            && mb_convert_encoding($decoded, 'UTF-8', 'ISO-8859-1') === $v) {
            return $decoded;
        }
        return $v;
    }
    if (is_array($v)) {
        foreach ($v as $k => $item) {
            $v[$k] = fixEncoding($item);
        }
        return $v;
    }
    return $v;
}

/**
 * Detecta el error de compresión de FPDI y devuelve un mensaje amigable.
 * Retorna null si el error es de otro tipo.
 */
function fpdiMsgCompresion(\Exception $e): ?string {
    if (str_contains($e->getMessage(), 'compression technique')) {
        return 'La plantilla PDF usa compresión no compatible (PDF 1.5+). '
             . 'Re-guárdala como PDF 1.4: en Adobe Acrobat → Guardar como → '
             . 'Compatibilidad: Acrobat 5 (PDF 1.4); o usa LibreOffice '
             . '→ Exportar como PDF → Versión PDF 1.4.';
    }
    return null;
}

/**
 * Convierte un string UTF-8 a ISO-8859-1 para FPDF (que es Latin-1).
 * Aplica fixEncoding primero por si el dato viene doble-codificado de la BD.
 */
function fpdfStr(string $s): string {
    return mb_convert_encoding(fixEncoding($s), 'ISO-8859-1', 'UTF-8');
}

/**
 * Escribe texto en el PDF con ajuste de línea automático si no cabe en el ancho disponible.
 * Llama a SetXY internamente; SetFont debe haberse llamado antes.
 *
 * @param mixed $pdf   Instancia de FPDF/FPDI
 * @param float $x     Posición X en mm
 * @param float $y     Posición Y en mm
 * @param float $ancho Ancho de la celda (0 = resto de la página)
 * @param int   $tamano Tamaño de fuente en puntos (para calcular alto de línea)
 * @param string $text Texto ya convertido a ISO-8859-1 (usar fpdfStr() antes)
 */
function pdfCell($pdf, float $x, float $y, float $ancho, int $tamano, string $text): void {
    $avail = $ancho > 0 ? $ancho : ($pdf->GetPageWidth() - $x - 5);
    $pdf->SetXY($x, $y);
    if ($pdf->GetStringWidth($text) > $avail + 0.5) {
        $lineH = max(3.5, round($tamano * 0.4, 1));
        $pdf->MultiCell($avail, $lineH, $text, 0, '');
    } else {
        $pdf->Cell($ancho ?: 0, 0, $text, 0, 0, '');
    }
}

/**
 * Convierte URLs http:// a protocol-relative // para evitar mixed-content
 * cuando el frontend se sirve sobre HTTPS pero UPLOAD_URL usa HTTP.
 */
function normalizarUrlsRespuesta(array $data): array {
    foreach ($data as $k => $v) {
        if (is_string($v) && str_starts_with($v, 'http://')) {
            $key = (string)$k;
            if ($key === 'url' || str_ends_with($key, '_url') || str_ends_with($key, 'Url')
                || str_ends_with($key, '_pdf') || str_ends_with($key, '_imagen')
                || str_ends_with($key, '_img') || str_ends_with($key, 'Path')) {
                $data[$k] = '//' . substr($v, 7);
            }
        } elseif (is_array($v)) {
            $data[$k] = normalizarUrlsRespuesta($v);
        }
    }
    return $data;
}

/**
 * Devuelve una respuesta JSON y termina la ejecución.
 */
function respuesta(array $data, int $httpCode = 200): void {
    http_response_code($httpCode);
    echo json_encode(fixEncoding(normalizarUrlsRespuesta($data)), JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Lee la configuración SMTP desde la BD (tabla avba_smtp_config).
 * Si no existe o está vacía, cae en las constantes de config.php.
 *
 * La tabla se crea y se completa una sola vez por petición (y por base), y
 * nunca a media transacción. En MySQL/MariaDB todo DDL —CREATE TABLE IF NOT
 * EXISTS y ALTER incluidos, aunque no cambien nada— confirma en silencio la
 * transacción abierta, y configurarMailer y plantillaCorreoHtml llaman aquí en
 * cada correo: un envío hecho dentro de una transacción la dejaba confirmada a
 * medias y el rollBack de después ya no deshacía nada («There is no active
 * transaction»). Dentro de una transacción sólo se lee; si la tabla todavía no
 * existe, se usan las constantes, como antes.
 */
function getSmtpConfig(PDO $pdo): array {
    static $tablaLista = [];
    $k = spl_object_id($pdo);
    if (!isset($tablaLista[$k]) && !$pdo->inTransaction()) {
        $tablaLista[$k] = true;   // una vez por petición, salga bien o mal
        try {
            getSmtpConfigTabla($pdo);
        } catch (\PDOException $e) {
            error_log('[getSmtpConfig] tabla: ' . $e->getMessage());
        }
    }
    try {
        $row = $pdo->query("SELECT * FROM avba_smtp_config WHERE id = 1")->fetch();
        if ($row && !empty($row['host']) && !empty($row['username'])) {
            return (array) $row;
        }
    } catch (\PDOException $e) {}

    return [
        'host'       => defined('MAIL_HOST')      ? MAIL_HOST      : '',
        'port'       => defined('MAIL_PORT')       ? (int)MAIL_PORT : 465,
        'encryption' => 'ssl',
        'username'   => defined('MAIL_USER')       ? MAIL_USER      : '',
        'password'   => defined('MAIL_PASS')       ? MAIL_PASS      : '',
        'from_email' => defined('MAIL_FROM')       ? MAIL_FROM      : '',
        'from_name'  => defined('MAIL_FROM_NAME')  ? MAIL_FROM_NAME : 'AVBA Certificaciones',
    ];
}

/**
 * Crea avba_smtp_config si falta, le agrega las columnas que se fueron sumando
 * y deja su único renglón (id = 1). Sólo la llama getSmtpConfig, fuera de una
 * transacción.
 */
function getSmtpConfigTabla(PDO $pdo): void {
    $pdo->exec("CREATE TABLE IF NOT EXISTS avba_smtp_config (
        id          TINYINT UNSIGNED NOT NULL DEFAULT 1,
        host        VARCHAR(200)     NULL,
        port        SMALLINT         NOT NULL DEFAULT 465,
        encryption  VARCHAR(10)      NOT NULL DEFAULT 'ssl',
        username    VARCHAR(200)     NULL,
        password    VARCHAR(500)     NULL,
        from_email  VARCHAR(200)     NULL,
        from_name   VARCHAR(200)     NULL DEFAULT 'AVBA Certificaciones',
        firma_nombre  VARCHAR(300) NULL DEFAULT 'AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.',
        firma_web     VARCHAR(200) NULL DEFAULT 'avba.com.mx',
        firma_extra   VARCHAR(500) NULL,
        asunto_cert   VARCHAR(300) NULL,
        cuerpo_intro  TEXT NULL,
        firma_html    TEXT NULL,
        PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    foreach (['firma_nombre' => "ALTER TABLE avba_smtp_config ADD COLUMN firma_nombre VARCHAR(300) NULL DEFAULT 'AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.'",
              'firma_web'    => "ALTER TABLE avba_smtp_config ADD COLUMN firma_web    VARCHAR(200) NULL DEFAULT 'avba.com.mx'",
              'firma_extra'  => "ALTER TABLE avba_smtp_config ADD COLUMN firma_extra  VARCHAR(500) NULL",
              'asunto_cert'  => "ALTER TABLE avba_smtp_config ADD COLUMN asunto_cert  VARCHAR(300) NULL",
              'cuerpo_intro' => "ALTER TABLE avba_smtp_config ADD COLUMN cuerpo_intro TEXT NULL",
              'firma_html'   => "ALTER TABLE avba_smtp_config ADD COLUMN firma_html   TEXT NULL"] as $col => $ddl) {
        $exists = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'avba_smtp_config' AND COLUMN_NAME = '{$col}'")->fetchColumn();
        if (!$exists) { try { $pdo->exec($ddl); } catch (\PDOException $e) {} }
    }
    $pdo->exec("INSERT IGNORE INTO avba_smtp_config (id) VALUES (1)");
}

/**
 * Configura un objeto PHPMailer con los datos de getSmtpConfig().
 * Aplica host, puerto, autenticación, cifrado y remitente.
 */
function configurarMailer(object $mail, PDO $pdo): void {
    $cfg = getSmtpConfig($pdo);
    $mail->isSMTP();
    $mail->Host     = $cfg['host'];
    $mail->SMTPAuth = true;
    $mail->Username = $cfg['username'];
    $mail->Password = $cfg['password'];
    $mail->Port     = (int)($cfg['port'] ?? 465);
    $mail->CharSet  = 'UTF-8';
    $enc = strtolower($cfg['encryption'] ?? 'ssl');
    if (class_exists('PHPMailer\PHPMailer\PHPMailer')) {
        $mail->SMTPSecure = ($enc === 'tls')
            ? \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS
            : \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS;
    } else {
        $mail->SMTPSecure = ($enc === 'tls') ? 'tls' : 'ssl';
    }
    $fromEmail = !empty($cfg['from_email']) ? $cfg['from_email'] : $cfg['username'];
    $fromName  = !empty($cfg['from_name'])  ? $cfg['from_name']  : 'AVBA Certificaciones';
    $mail->setFrom($fromEmail, $fromName);
}

/**
 * Configura PHPMailer con el correo de envío PROPIO del cliente (cliente_config).
 * Si el cliente tiene SMTP completo (host+user+pass), envía desde su servidor.
 * Si no, cae al SMTP de AVBA pero pone Reply-To al correo del cliente.
 * @param array $cc  Fila de cliente_config (obtenerRaw)
 * @return string    Descripción del modo usado (para logs)
 */
function configurarMailerCliente(object $mail, PDO $pdo, array $cc): string {
    $from  = trim($cc['mail_from'] ?? '');
    $fromN = trim($cc['mail_from_name'] ?? '') ?: ($from ?: 'Cliente AVBA');
    $host  = trim($cc['mail_host'] ?? '');
    $user  = trim($cc['mail_user'] ?? '');
    $pass  = (string)($cc['mail_pass'] ?? '');

    if ($host && $user && $pass !== '') {
        $mail->isSMTP();
        $mail->Host     = $host;
        $mail->SMTPAuth = true;
        $mail->Username = $user;
        $mail->Password = $pass;
        $mail->Port     = (int)($cc['mail_port'] ?? 465) ?: 465;
        $mail->CharSet  = 'UTF-8';
        $enc = strtolower($cc['mail_secure'] ?? 'ssl');
        if (class_exists('PHPMailer\PHPMailer\PHPMailer')) {
            $mail->SMTPSecure = ($enc === 'tls')
                ? \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS
                : \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS;
        } else {
            $mail->SMTPSecure = ($enc === 'tls') ? 'tls' : 'ssl';
        }
        $mail->setFrom($from ?: $user, $fromN);
        return 'cliente';
    }

    // Respaldo: SMTP de AVBA, con Reply-To al correo del cliente si lo definió
    configurarMailer($mail, $pdo);
    if ($from) {
        try { $mail->addReplyTo($from, $fromN); } catch (\Throwable $e) {}
    }
    return 'avba-fallback';
}

/**
 * Genera el HTML de correo estándar con la firma configurada en BD.
 * $cuerpo debe ser HTML interno (párrafos, etc.)
 */
function plantillaCorreoHtml(PDO $pdo, string $cuerpo): string {
    $cfg      = getSmtpConfig($pdo);
    $empresa  = htmlspecialchars($cfg['firma_nombre'] ?? 'AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.');
    $webRaw   = trim($cfg['firma_web'] ?? 'avba.com.mx');
    $webUrl   = (strpos($webRaw, 'http') === 0) ? $webRaw : 'https://' . $webRaw;
    $webLabel = htmlspecialchars($webRaw);
    $extra    = trim($cfg['firma_extra'] ?? '');
    $extraHtml = $extra ? '<br>' . nl2br(htmlspecialchars($extra)) : '';

    $firmaHtml   = trim($cfg['firma_html'] ?? '');
    $footerInner = $firmaHtml
        ? $firmaHtml
        : "<p style=\"font-size:12px;color:#9299a8;margin:0\">{$empresa}<br><a href=\"{$webUrl}\" style=\"color:#185FA5\">{$webLabel}</a>{$extraHtml}</p>";

    return "<!DOCTYPE html>
<html>
<body style=\"font-family:'Segoe UI',sans-serif;background:#f4f7fb;margin:0;padding:20px\">
<div style=\"max-width:560px;margin:auto;background:white;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08)\">
  <div style=\"background:#185FA5;padding:24px;text-align:center\">
    <h1 style=\"color:white;font-size:20px;margin:0\">{$empresa}</h1>
  </div>
  <div style=\"padding:28px 32px\">{$cuerpo}</div>
  <div style=\"background:#f4f7fb;padding:16px 32px;border-top:1px solid #dfe5ef;text-align:center\">
    {$footerInner}
  </div>
</div>
</body>
</html>";
}

/**
 * Protege un PDF contra modificaciones con cifrado RC4 128-bit: se abre sin
 * contraseña, se imprime, se copia el texto y se puede comentar, pero no
 * editar su contenido ni insertar, quitar o girar páginas.
 * Re-importa todas las páginas con FpdiProtected y devuelve los bytes cifrados.
 *
 * @param  string $pdfBytes  Bytes del PDF original (sin protección)
 * @return string            Bytes del PDF protegido (o los originales si falla)
 */
function protegerPdf(string $pdfBytes): string
{
    if (!$pdfBytes) return $pdfBytes;

    $loader = __DIR__ . '/../lib/FpdiProtected.php';
    if (!class_exists('FpdiProtected', false) && file_exists($loader)) {
        require_once $loader;
    }
    if (!class_exists('FpdiProtected', false)) {
        return $pdfBytes;
    }

    $tmpIn = tempnam(sys_get_temp_dir(), 'avba_prot_');
    file_put_contents($tmpIn, $pdfBytes);

    try {
        $pdf = new FpdiProtected();
        $pageCount = $pdf->setSourceFile($tmpIn);

        for ($i = 1; $i <= $pageCount; $i++) {
            $tpl = $pdf->importPage($i);
            $sz  = $pdf->getTemplateSize($tpl);
            $pdf->AddPage(($sz['width'] > $sz['height']) ? 'L' : 'P', [$sz['width'], $sz['height']]);
            $pdf->useTemplate($tpl, 0, 0, $sz['width'], $sz['height']);
        }

        // Solo proteger contra modificaciones; permitir apertura y copia libre.
        // Por eso no van 'modify' ni 'assemble': la lista es de lo que SÍ se
        // permite, y con ellos el cifrado no impedía editar nada. Antes no se
        // notaba porque FpdiProtected no llegaba a cifrar bien; desde que
        // cifra, los permisos surten efecto. Comentar y llenar campos
        // ('annot-forms', 'fill-forms') siguen permitidos, como hasta ahora:
        // no cambian el contenido del documento.
        // La contraseña de propietario viene de la configuración del servidor
        // (PDF_CLAVE_PROPIETARIO), no del código público. No es un sello de
        // autenticidad: eso lo da el QR de validación.
        $pdf->SetProtection(['print', 'print-hi', 'copy', 'annot-forms', 'fill-forms', 'extract'], '', clavePropietarioPdf());
        $result = $pdf->Output('', 'S');
        @unlink($tmpIn);
        return $result;
    } catch (\Throwable $e) {
        @unlink($tmpIn);
        return $pdfBytes;
    }
}

/* ══════════════════════════════════════════════════════════════════════
   DIRECTORIO DE CORREOS — autocompletado y registro para consultas futuras
   Reúne los correos usados en toda la plataforma (participantes de cursos,
   contactos de clientes, correos de equipos certificados) más un catálogo
   propio que va creciendo cada vez que se envía algo a un correo nuevo.
══════════════════════════════════════════════════════════════════════ */

function directorioCorreosMigrar(PDO $pdo): void {
    static $hecho = false;
    // A media transacción no se crea (el DDL la confirmaría); si la tabla
    // faltara, registrar o buscar sólo se omite y se reintenta fuera de ella.
    if ($hecho || $pdo->inTransaction()) return;
    $hecho = true;
    try {
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS directorio_correos (
              id         INT AUTO_INCREMENT PRIMARY KEY,
              correo     VARCHAR(200) NOT NULL,
              nombre     VARCHAR(200) NULL,
              usos       INT NOT NULL DEFAULT 1,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              UNIQUE KEY uniq_correo (correo)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
    } catch (\Throwable $e) {
        error_log('[directorioCorreosMigrar] ' . $e->getMessage());
    }
}

/** Normaliza un correo: minúsculas, sin espacios. Devuelve '' si no es válido. */
function normalizarCorreo(string $correo): string {
    $correo = strtolower(trim($correo));
    return filter_var($correo, FILTER_VALIDATE_EMAIL) ? $correo : '';
}

/**
 * Registra uno o varios correos en el directorio (upsert). Se llama al enviar
 * documentos, para que un correo nuevo quede disponible en el autocompletado
 * de la próxima vez. $nombre es opcional (a quién pertenece el correo).
 */
function directorioCorreosRegistrar(PDO $pdo, array $correos, ?string $nombre = null): void {
    directorioCorreosMigrar($pdo);
    $nombre = $nombre !== null ? trim($nombre) : null;
    try {
        $st = $pdo->prepare(
            "INSERT INTO directorio_correos (correo, nombre, usos) VALUES (?, ?, 1)
             ON DUPLICATE KEY UPDATE usos = usos + 1, nombre = COALESCE(VALUES(nombre), nombre)"
        );
        foreach ($correos as $c) {
            $c = normalizarCorreo((string)$c);
            if ($c === '') continue;
            $st->execute([$c, ($nombre !== null && $nombre !== '') ? $nombre : null]);
        }
    } catch (\Throwable $e) {
        error_log('[directorioCorreosRegistrar] ' . $e->getMessage());
    }
}

/**
 * Busca correos que coincidan con $q en todas las fuentes de la plataforma.
 * Devuelve [ ['correo'=>..., 'nombre'=>...], ... ] deduplicado, priorizando
 * el directorio propio (por número de usos) y limitado a $limit resultados.
 */
function directorioCorreosBuscar(PDO $pdo, string $q, int $limit = 10): array {
    directorioCorreosMigrar($pdo);
    $q     = strtolower(trim($q));
    $limit = max(1, min(25, $limit));
    if (strlen($q) < 2) return [];
    $like  = '%' . str_replace(['%','_'], ['\%','\_'], $q) . '%';

    $out = [];   // correo => nombre (primero que gane)
    $push = function(?string $correo, ?string $nombre) use (&$out, $q) {
        $correo = strtolower(trim((string)$correo));
        if ($correo === '' || !str_contains($correo, $q)) return;
        if (!filter_var($correo, FILTER_VALIDATE_EMAIL)) return;
        if (!array_key_exists($correo, $out)) {
            $out[$correo] = ($nombre !== null && trim($nombre) !== '') ? trim($nombre) : '';
        } elseif ($out[$correo] === '' && $nombre !== null && trim($nombre) !== '') {
            $out[$correo] = trim($nombre);
        }
    };

    // 1) Directorio propio (prioridad por usos)
    try {
        $st = $pdo->prepare("SELECT correo, nombre FROM directorio_correos WHERE correo LIKE ? ORDER BY usos DESC, updated_at DESC LIMIT 50");
        $st->execute([$like]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) $push($r['correo'], $r['nombre']);
    } catch (\Throwable $e) {}

    // 2) Participantes de cursos
    try {
        $st = $pdo->prepare("SELECT DISTINCT correo, nombre_completo FROM participantes_cursos WHERE correo LIKE ? LIMIT 50");
        $st->execute([$like]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
            foreach (explode(',', (string)$r['correo']) as $c) $push($c, $r['nombre_completo'] ?? '');
        }
    } catch (\Throwable $e) {}

    // 3) Contactos de clientes
    try {
        $st = $pdo->prepare("SELECT DISTINCT correo_contacto, nombre_cliente FROM clientes WHERE correo_contacto LIKE ? LIMIT 50");
        $st->execute([$like]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
            foreach (explode(',', (string)$r['correo_contacto']) as $c) $push($c, $r['nombre_cliente'] ?? '');
        }
    } catch (\Throwable $e) {}

    // 4) Correos de equipos certificados
    try {
        $st = $pdo->prepare("SELECT DISTINCT correo, cliente FROM equipos WHERE correo LIKE ? LIMIT 50");
        $st->execute([$like]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
            foreach (explode(',', (string)$r['correo']) as $c) $push($c, $r['cliente'] ?? '');
        }
    } catch (\Throwable $e) {}

    $res = [];
    foreach ($out as $correo => $nombre) {
        $res[] = ['correo' => $correo, 'nombre' => $nombre];
        if (count($res) >= $limit) break;
    }
    return $res;
}


/* ══════════════════════════════════════════════════════════════════════
   SESIÓN DE LA PETICIÓN, CIERRE DE SESIÓN Y DESCARGAS SIN TOKEN EN LA URL

   · avbaFijarZonaHoraria(): el mismo reloj (UTC−6) en todo punto de entrada.
   · avbaFijarTokenSesion() / avbaTokenSesionActual(): el token con el que
     llegó la petición, para que una clase firme enlaces de descarga sin que
     se lo pasen de mano en mano. index.php lo registra donde lo lee.
   · cerrarSesionToken(): lo que hace la acción LOGOUT.
   · Tickets de descarga: descargar.php se abre con ?ticket= en lugar de
     ?token=. Un ticket sólo sirve para descargar, dura unas horas y muere con
     la sesión que lo pidió, porque al usarlo se vuelve a validar esa sesión.
     Así el token de sesión ya no queda en el historial del navegador ni en
     los registros del hospedaje.
   · Carpetas protegidas: documentos de identidad y de RH que no deben
     servirse como archivo estático. urlArchivoProtegido() convierte su URL en
     un enlace a descargar.php?tipo=archivo, que revisa sesión y permiso.
   ══════════════════════════════════════════════════════════════════════ */

/**
 * Pone el reloj de PHP en la hora del centro de México (UTC−6): la misma de
 * la base (SET time_zone en config/database.php) y la que fija index.php.
 *
 * Todo punto de entrada que compare horas de la base con date() la necesita.
 * descargar.php no la fijaba: con PHP en UTC —lo habitual en un hospedaje—
 * date() iba seis horas adelante y una sesión de 8 horas (sesiones_usuario.
 * expira, escrita con la hora de index.php) parecía vencida a las 2 horas.
 * Al descargar el informe, el expediente o una foto de accesos salía «No
 * autorizado» con la sesión todavía viva.
 *
 * 'Etc/GMT+6' es UTC−6 fijo (en esa familia de nombres el signo va invertido);
 * si la instalación no lo conoce se usa el de la ciudad, igual que index.php.
 */
function avbaFijarZonaHoraria(): void {
    if (!@date_default_timezone_set('Etc/GMT+6')) {
        @date_default_timezone_set('America/Mexico_City');
    }
}

/**
 * Registra el token de sesión con el que llegó esta petición. index.php lo
 * llama una vez, donde lee el token. Lo que no sea un texto razonable se
 * ignora: el token viene del navegador y puede llegar con cualquier forma.
 */
function avbaFijarTokenSesion(mixed $t): void {
    $t = is_string($t) ? trim($t) : '';
    $GLOBALS['avba_token_sesion'] = ($t !== '' && strlen($t) <= 200) ? $t : null;
}

/** El token de sesión de esta petición, o null si llegó sin token. */
function avbaTokenSesionActual(): ?string {
    $t = $GLOBALS['avba_token_sesion'] ?? null;
    return (is_string($t) && $t !== '') ? $t : null;
}

/**
 * Registra la base (la de la división) donde vale la sesión de esta petición.
 * La llama resolverSesion al encontrarla; no hace falta llamarla en otro lado.
 * La usa formatoFolio para buscar la fecha de un registro cuando quien la
 * llama no se la pasa, sin cambiar la firma de la función.
 */
function avbaFijarPdoPeticion(PDO $pdo): void {
    $GLOBALS['avba_pdo_peticion'] = $pdo;
}

/** La base de la sesión de esta petición, o null (sin sesión, consola). */
function avbaPdoPeticion(): ?PDO {
    $p = $GLOBALS['avba_pdo_peticion'] ?? null;
    return $p instanceof PDO ? $p : null;
}

/**
 * Cierra en el servidor la sesión de un token (acción LOGOUT).
 *
 * Borrar localStorage no basta: el token seguía valiendo hasta vencer (8 h) y
 * quien lo hubiera copiado —del historial, de un registro, de una PC
 * compartida— seguía entrando. Aquí deja de valer en todas sus formas:
 *   · sesiones_usuario (la sesión del dispositivo),
 *   · usuarios.session_token (el respaldo de validarToken),
 *   · sesiones_vista, si es una vista del portal desde Administración,
 *   · sesion_acceso_tokens, si es la sesión de un curso (participantes),
 *   · y los tickets de descarga que esa sesión haya pedido.
 *
 * No falla nunca ni avisa si el token no existía: cerrar dos veces, o cerrar
 * una sesión ya vencida, no es un error. Cada tabla puede no existir todavía
 * en una instalación vieja; se sigue con las demás.
 */
function cerrarSesionToken(PDO $pdo, ?string $token): void {
    $token = trim((string)$token);
    if ($token === '' || strlen($token) > 200) return;
    $pasos = [
        "DELETE FROM sesiones_usuario WHERE token = ?",
        "UPDATE usuarios SET session_token = NULL, token_expires = NULL WHERE session_token = ?",
        "DELETE FROM tickets_descarga WHERE token = ?",
        "DELETE FROM sesion_acceso_tokens WHERE token = ?",
    ];
    if (str_starts_with($token, 'vista.')) $pasos[] = "DELETE FROM sesiones_vista WHERE token = ?";
    foreach ($pasos as $sql) {
        try {
            $pdo->prepare($sql)->execute([$token]);
        } catch (\Throwable $e) {
            // Tabla todavía no creada en esta base: no hay nada que cerrar ahí.
        }
    }
}

/* ── Tickets de descarga ──────────────────────────────────────────────── */

/**
 * Tabla de tickets de descarga; se crea sola la primera vez.
 *
 * A media transacción no se crea: todo DDL confirma la transacción abierta, y
 * urlArchivoProtegido firma enlaces desde cualquier método, también desde uno
 * que tenga una abierta. Ahí sólo se comprueba que exista; si no existe, lanza
 * y el enlace sale sin firmar (como sin sesión), sin tocar la transacción.
 */
function asegurarTablaTicketsDescarga(PDO $pdo): void {
    static $hecho = [];
    $k = spl_object_id($pdo);
    if (isset($hecho[$k])) return;
    if ($pdo->inTransaction()) {
        $pdo->query("SELECT 1 FROM tickets_descarga LIMIT 0");
        $hecho[$k] = true;
        return;
    }
    $pdo->exec(
        "CREATE TABLE IF NOT EXISTS tickets_descarga (
           ticket     CHAR(64)     NOT NULL PRIMARY KEY,
           token      VARCHAR(100) NOT NULL,
           usuario_id INT          NULL,
           creado     DATETIME     NOT NULL,
           expira     DATETIME     NOT NULL,
           KEY idx_token (token),
           KEY idx_expira (expira)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
    );
    $hecho[$k] = true;
}

/** Borra los tickets vencidos. */
function limpiarTicketsDescarga(PDO $pdo): void {
    try {
        $pdo->exec("DELETE FROM tickets_descarga WHERE expira < NOW()");
    } catch (\Throwable $e) {
        // Sin tabla todavía: no hay nada que limpiar.
    }
}

/**
 * Crea un ticket de descarga para la sesión $tokenSesion de $usr y lo devuelve
 * (64 caracteres hexadecimales). Dura $ttl segundos (entre 1 minuto y 1 día).
 *
 * Las horas se toman del reloj de la base (NOW()) al crear y al validar: así
 * el ticket vence a la hora correcta aunque PHP y la base no marquen la misma
 * zona horaria.
 *
 * Lanza una excepción si no se pudo guardar (sin base no hay ticket).
 */
function crearTicketDescarga(PDO $pdo, array $usr, string $tokenSesion, int $ttl = 14400): string {
    $tokenSesion = trim($tokenSesion);
    if ($tokenSesion === '' || strlen($tokenSesion) > 100) {
        throw new InvalidArgumentException('Sesión no válida para un ticket de descarga.');
    }
    $ttl = max(60, min(86400, $ttl));
    asegurarTablaTicketsDescarga($pdo);
    // La limpieza bloquearía los renglones vencidos hasta que termine la
    // transacción de quien llama; se deja para un ticket pedido fuera de ella.
    if (!$pdo->inTransaction()) limpiarTicketsDescarga($pdo);
    $ticket = bin2hex(random_bytes(32));
    $pdo->prepare(
        "INSERT INTO tickets_descarga (ticket, token, usuario_id, creado, expira)
         VALUES (?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND))"
    )->execute([$ticket, $tokenSesion, isset($usr['id']) ? (int)$usr['id'] : null, $ttl]);
    return $ticket;
}

/**
 * El token de sesión detrás de un ticket vigente, o null si el ticket no
 * existe, ya venció o no tiene la forma de un ticket.
 *
 * Esto no autoriza nada por sí solo: quien lo usa (descargar.php) pasa el
 * token por validarToken(), de modo que si la sesión se cerró (LOGOUT), venció
 * o la cuenta se desactivó, el ticket ya no sirve aunque no haya vencido.
 */
function tokenSesionDeTicket(PDO $pdo, string $ticket): ?string {
    $ticket = strtolower(trim($ticket));
    if (!preg_match('/^[a-f0-9]{64}$/', $ticket)) return null;
    try {
        $st = $pdo->prepare("SELECT token FROM tickets_descarga WHERE ticket = ? AND expira > NOW()");
        $st->execute([$ticket]);
        $t = $st->fetchColumn();
    } catch (\Throwable $e) {
        return null;   // sin tabla todavía: no hay tickets
    }
    return ($t !== false && (string)$t !== '') ? (string)$t : null;
}

/**
 * El ticket de descarga de una sesión: el vigente si todavía le queda al menos
 * la mitad de $ttl (tope: una hora), o uno nuevo. Una pantalla que consulta
 * seguido no llena la tabla con un ticket por consulta.
 *
 * Devuelve ['ticket' => …, 'expira' => 'AAAA-MM-DD hh:mm:ss' (reloj de la
 * base), 'ttl' => segundos que le quedan]. Lanza excepción si no hay base.
 */
function ticketDescargaParaSesion(PDO $pdo, array $usr, string $tokenSesion, int $ttl = 14400): array {
    asegurarTablaTicketsDescarga($pdo);
    $margen = min(3600, intdiv(max(60, $ttl), 2));
    $st = $pdo->prepare(
        "SELECT ticket, expira, TIMESTAMPDIFF(SECOND, NOW(), expira) AS restan
         FROM tickets_descarga
         WHERE token = ? AND expira > DATE_ADD(NOW(), INTERVAL ? SECOND)
         ORDER BY expira DESC LIMIT 1"
    );
    $st->execute([trim($tokenSesion), $margen]);
    $f = $st->fetch(PDO::FETCH_ASSOC);
    if (!$f) {
        $ticket = crearTicketDescarga($pdo, $usr, $tokenSesion, $ttl);
        $st = $pdo->prepare(
            "SELECT ticket, expira, TIMESTAMPDIFF(SECOND, NOW(), expira) AS restan
             FROM tickets_descarga WHERE ticket = ?"
        );
        $st->execute([$ticket]);
        $f = $st->fetch(PDO::FETCH_ASSOC) ?: ['ticket' => $ticket, 'expira' => '', 'restan' => $ttl];
    }
    return ['ticket' => (string)$f['ticket'], 'expira' => (string)$f['expira'], 'ttl' => max(0, (int)$f['restan'])];
}

/**
 * Ticket de descarga de la sesión de ESTA petición (avbaTokenSesionActual),
 * uno solo por petición aunque se firmen muchos enlaces. null si la petición
 * no trae una sesión válida en esta base o no se pudo guardar el ticket.
 */
function ticketDescargaActual(PDO $pdo): ?string {
    static $cache = [];
    $tok = avbaTokenSesionActual();
    if ($tok === null) return null;
    $k = spl_object_id($pdo) . '|' . $tok;
    if (array_key_exists($k, $cache)) return $cache[$k];
    $cache[$k] = null;
    try {
        $usr = validarToken($pdo, $tok);
        if ($usr) $cache[$k] = ticketDescargaParaSesion($pdo, $usr, $tok)['ticket'];
    } catch (\Throwable $e) {
        error_log('[ticketDescargaActual] ' . $e->getMessage());
    }
    return $cache[$k];
}

/* ── Carpetas protegidas (documentos de identidad y de RH) ────────────────
 *
 *  participantes/documentos  identificaciones que suben los participantes de
 *                            un curso al registrarse (Personal::participanteRegistrar).
 *  avba/personal             expediente del personal de AVBA: INE y demás
 *                            documentos de RH, y la foto de la credencial
 *                            (AvbaAdmin::subirFotoPersonal / subirDocPersonal).
 *  personal_cliente/docs     documentos de los empleados de cada cliente: INE,
 *                            NSS, contrato, examen médico, antidoping…
 *                            (ClientePersonal::subirDoc / editarDoc).
 *  solicitudes               copias de esos mismos documentos que se guardan
 *                            al pedir una certificación (SolicitudesCert).
 *  firmas                    firmas autógrafas de las cuentas (Auth::subirFirma)
 *                            y el archivo fijo del Director Técnico titular.
 *                            Los generadores de PDF las leen del disco (por la
 *                            ruta de usuarios.firma_imagen), nunca por URL; la
 *                            única pantalla que las muestra es admin.html, que
 *                            pide la miniatura con avbaUrlDescarga. Servidas
 *                            directo, cualquiera podía copiar una firma.
 *  impresiones               expedientes combinados del portal del cliente
 *                            (ClienteImpresion::generarCombinado): un PDF con
 *                            la INE, licencias y certificados de un empleado o
 *                            de un equipo, con un nombre que se puede adivinar
 *                            (EXPEDIENTE_<idCliente>_<TIPO>_<id>_<fecha>.pdf).
 *
 * Fuera a propósito: participantes/persona (la foto de rostro que va en la
 * credencial). firmas_procesadas/ (copias de trabajo que FirmaInspector
 * prepara para los dictámenes de arneses y accesorios) no se tocó en este
 * cambio. personal/docs tampoco: ahí conviven las constancias y certificados
 * emitidos —con enlaces ya enviados a clientes— con fotos de identificación
 * viejas, y cerrarla rompería esos enlaces.
 */
if (!defined('AVBA_CARPETAS_PROTEGIDAS')) {
    define('AVBA_CARPETAS_PROTEGIDAS', [
        'participantes/documentos',
        'avba/personal',
        'personal_cliente/docs',
        'solicitudes',
        'firmas',
        'impresiones',
    ]);
}

/**
 * Normaliza una ruta relativa a uploads/ y la devuelve sólo si cae dentro de
 * una carpeta protegida; null en cualquier otro caso. Rechaza lo que pudiera
 * salirse de la carpeta o esconder otra cosa: '..', '.', segmentos vacíos,
 * archivos ocultos (.htaccess), barras invertidas y caracteres de control.
 */
function normalizarRutaProtegida(string $rel): ?string {
    if ($rel === '' || strlen($rel) > 500) return null;
    if (preg_match('/[\x00-\x1F\x7F\\\\]/', $rel)) return null;
    $segs = explode('/', ltrim($rel, '/'));
    foreach ($segs as $s) {
        if ($s === '' || $s[0] === '.') return null;
    }
    $rel = implode('/', $segs);
    foreach (AVBA_CARPETAS_PROTEGIDAS as $c) {
        if (str_starts_with($rel, $c . '/')) return $rel;
    }
    return null;
}

/** Carpeta protegida a la que pertenece una ruta ya normalizada, o null. */
function carpetaProtegidaDe(string $rel): ?string {
    foreach (AVBA_CARPETAS_PROTEGIDAS as $c) {
        if (str_starts_with($rel, $c . '/')) return $c;
    }
    return null;
}

/**
 * Si $url apunta a un archivo dentro de una carpeta protegida, su ruta
 * relativa a uploads/ (p. ej. 'participantes/documentos/x.jpg'); si no, null.
 *
 * Entiende las formas con que el sistema guarda y emite esas URL:
 * 'uploads/…', '/uploads/…', 'http(s)://dominio/uploads/…' (con o sin 'www.'),
 * '//dominio/uploads/…', 'dominio/uploads/…' y la ruta de UPLOAD_URL si fuera
 * otra; con el nombre tal cual (espacios, acentos) o codificado (%20, %C3%A9),
 * y con barras repetidas ('uploads//x'), que Apache servía igual.
 *
 * Un enlace ya envuelto (descargar.php?tipo=archivo&f=…, con dominio o sin
 * él) se reconoce por su f: es el mismo archivo. Así envolverlo otra vez no lo
 * anida, sólo le pone el ticket de la petición en curso (el que traía pudo
 * haber vencido si la pantalla lo guardó y lo reenvía).
 */
function rutaArchivoProtegido(?string $url): ?string {
    $u = trim((string)$url);
    if ($u === '' || strlen($u) > 2000) return null;
    $orig = urlArchivoOriginal($u);
    if ($orig !== $u) return normalizarRutaProtegida(substr((string)$orig, strlen('uploads/')));
    // Sólo la ruta: sin esquema, dominio, consulta ni ancla.
    $conHost = false;
    if (preg_match('#^(?:[a-z][a-z0-9+.\-]*:)?//[^/?\#]*(.*)$#is', $u, $m)) {
        $u = $m[1];
        $conHost = true;
    } elseif (preg_match('#^[a-z][a-z0-9+.\-]*:#i', $u)) {
        return null;   // data:, blob:, mailto:… no son archivos de uploads/
    }
    $u = (string)preg_replace('/[?#].*$/s', '', $u);
    $relativa = !$conHost && !str_starts_with($u, '/');
    $p = '/' . ltrim(rawurldecode($u), '/');
    $p = (string)preg_replace('#/{2,}#', '/', $p);

    $prefijos = ['/uploads/'];
    $deConfig = defined('UPLOAD_URL') ? (string)parse_url((string)UPLOAD_URL, PHP_URL_PATH) : '';
    if ($deConfig !== '' && trim($deConfig, '/') !== '') $prefijos[] = '/' . trim($deConfig, '/') . '/';
    foreach (array_unique($prefijos) as $pre) {
        $i = strpos($p, $pre);
        if ($i === false) continue;
        $rel = normalizarRutaProtegida(substr($p, $i + strlen($pre)));
        if ($rel !== null) return $rel;
    }
    // Hay registros que guardaron la ruta sin 'uploads/' delante
    // ('participantes/documentos/x.jpg', 'avba/personal/5/x.pdf'): sin esto
    // salían crudos a la pantalla, sin envolver, y ya no abren. Sólo una ruta
    // relativa sin dominio; ninguna carpeta de la raíz se llama así.
    if ($relativa) return normalizarRutaProtegida(rawurldecode($u));
    return null;
}

/**
 * Las rutas protegidas que puede querer decir el parámetro f de
 * descargar.php?tipo=archivo, de la más literal a la más interpretada.
 *
 * Lo normal es la ruta dentro de uploads/ ('solicitudes/SC-1/x.jpg'), que es
 * lo que arma urlArchivoProtegido. Pero una pantalla o un enlace viejo pueden
 * mandar la URL guardada completa ('http://dominio/uploads/…', 'uploads/…'),
 * un enlace ya envuelto, o el nombre todavía codificado ('INE%20frente.jpg'):
 * antes todo eso era «Ruta no permitida» o «ya no está disponible». Cada
 * candidata sale de normalizarRutaProtegida (nada fuera de su carpeta), y
 * descargar.php revisa el permiso de cada una antes de servir nada.
 */
function rutasProtegidasCandidatas(string $f): array {
    $f = trim($f);
    if ($f === '' || strlen($f) > 2000) return [];
    $out = [normalizarRutaProtegida($f), rutaArchivoProtegido($f)];
    if (strpos($f, '%') !== false) $out[] = normalizarRutaProtegida(rawurldecode($f));
    return array_values(array_unique(array_filter($out, fn($r) => $r !== null)));
}

/**
 * La URL que la pantalla debe usar para un archivo: si está en una carpeta
 * protegida, 'descargar.php?tipo=archivo&f=<ruta>&ticket=<ticket>' (un solo
 * ticket por petición, el de la sesión que hizo la consulta); si no, la misma
 * URL sin tocar.
 *
 * Va en lo que se RESPONDE a la pantalla, nunca en lo que se guarda en la base
 * ni en lo que leen los generadores de PDF: el enlace caduca con el ticket.
 * Si la petición no trae sesión (no hay con qué firmar), devuelve la URL tal
 * cual, como antes.
 */
function urlArchivoProtegido(PDO $pdo, ?string $url): ?string {
    $rel = rutaArchivoProtegido($url);
    if ($rel === null) return $url;
    $ticket = ticketDescargaActual($pdo);
    if ($ticket === null) return $url;
    return 'descargar.php?tipo=archivo&f=' . rawurlencode($rel) . '&ticket=' . $ticket;
}

/**
 * Aplica urlArchivoProtegido a una respuesta completa, a cualquier
 * profundidad. Con $campos = null revisa todos los textos (sólo cambian los
 * que apuntan a una carpeta protegida); con una lista, sólo esas llaves
 * (p. ej. ['foto_documentacion_url', 'archivo_url']). Es idempotente.
 *
 *   respuesta(protegerUrlsArchivos($pdo, $personal->listarParticipantes($f)));
 */
function protegerUrlsArchivos(PDO $pdo, array $datos, ?array $campos = null): array {
    foreach ($datos as $k => $v) {
        if (is_array($v)) {
            $datos[$k] = protegerUrlsArchivos($pdo, $v, $campos);
        } elseif (is_string($v) && $v !== '' && ($campos === null || in_array((string)$k, $campos, true))) {
            $datos[$k] = urlArchivoProtegido($pdo, $v);
        }
    }
    return $datos;
}

/**
 * Lo contrario de urlArchivoProtegido: si una pantalla devuelve un enlace
 * descargar.php?tipo=archivo&f=…, la ruta 'uploads/…' que se guarda en la
 * base. Cualquier otra URL se devuelve igual.
 *
 * Hace falta donde la pantalla reenvía una URL que recibió —p. ej. al
 * reutilizar las fotos de un participante ya registrado (GUARDAR_PARTICIPANTE
 * con foto_documentacion_url)—: sin esto se guardaría un enlace con ticket,
 * que deja de servir en unas horas.
 */
function urlArchivoOriginal(?string $url): ?string {
    if ($url === null) return null;
    $u = trim($url);
    if ($u === '' || stripos($u, 'descargar.php') === false) return $url;
    $q = parse_url($u, PHP_URL_QUERY);
    if (!is_string($q) || $q === '') return $url;
    parse_str(str_replace('&amp;', '&', $q), $p);
    if (($p['tipo'] ?? '') !== 'archivo' || !is_string($p['f'] ?? null)) return $url;
    $rel = normalizarRutaProtegida($p['f']);
    return $rel === null ? $url : 'uploads/' . $rel;
}

/**
 * Ruta en disco de un archivo protegido, o null si no existe, no es un
 * archivo, su extensión no es de documento, o (resolviendo enlaces simbólicos)
 * queda fuera de su carpeta protegida.
 */
function rutaDiscoArchivoProtegido(string $rel): ?string {
    $rel = normalizarRutaProtegida($rel);
    if ($rel === null) return null;
    // Lo mismo que uploads/.htaccess deja servir: imágenes, PDF y Office.
    $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
    if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf', 'doc', 'docx', 'xls', 'xlsx'], true)) return null;
    $base = realpath(rtrim(defined('UPLOAD_DIR') ? (string)UPLOAD_DIR : dirname(__DIR__) . '/uploads/', '/\\'));
    if (!$base) return null;
    $raiz = realpath($base . '/' . carpetaProtegidaDe($rel));
    $abs  = realpath($base . '/' . $rel);
    if (!$raiz || !$abs || !is_file($abs)) return null;
    return str_starts_with($abs, $raiz . DIRECTORY_SEPARATOR) ? $abs : null;
}

/**
 * Empresas de una cuenta de cliente, como aparecen en los nombres de archivo y
 * en las tablas: cada id del campo id_cliente (puede traer varias, separadas
 * por coma) tal cual y, si es numérico, también a 5 dígitos.
 */
function idsClienteCuenta(array $usr): array {
    $out = [];
    foreach (explode(',', (string)($usr['id_cliente'] ?? '')) as $id) {
        $id = trim($id);
        if ($id === '') continue;
        $out[] = $id;
        if (ctype_digit($id)) $out[] = str_pad($id, 5, '0', STR_PAD_LEFT);
    }
    return array_values(array_unique($out));
}

/**
 * ¿Puede esta cuenta de cliente ver los documentos de este empleado? El
 * empleado tiene que ser de una de sus empresas y, si es un sub-usuario,
 * estar entre los que su cuenta principal le asignó (el mismo criterio que
 * alcanceSub en index.php: sin asignaciones, ninguno).
 */
function clientePuedeVerEmpleado(PDO $pdo, array $usr, int $personalId): bool {
    if ($personalId <= 0) return false;
    $ids = idsClienteCuenta($usr);
    if (!$ids) return false;
    try {
        $st = $pdo->prepare("SELECT id_cliente FROM cliente_personal WHERE id = ?");
        $st->execute([$personalId]);
        $idc = $st->fetchColumn();
        if ($idc === false) return false;
        $idc = trim((string)$idc);
        $norm = ctype_digit($idc) ? str_pad($idc, 5, '0', STR_PAD_LEFT) : $idc;
        if (!in_array($idc, $ids, true) && !in_array($norm, $ids, true)) return false;
        if (empty($usr['usuario_padre_id'])) return true;
        $st = $pdo->prepare(
            "SELECT 1 FROM cliente_subusuario_acceso WHERE usuario_id = ? AND tipo = 'personal' AND recurso_id = ? LIMIT 1"
        );
        $st->execute([(int)($usr['id'] ?? 0), $personalId]);
        return (bool)$st->fetchColumn();
    } catch (\Throwable $e) {
        return false;
    }
}

/**
 * ¿Este archivo es la foto o la identificación de una capacitación? Las del
 * personal de AVBA viven en avba/personal y AvbaAdmin::guardarCapacitacion las
 * copia a participantes_cursos; ahí las ve Calidad al revisar el curso.
 */
function archivoDeCapacitacion(PDO $pdo, string $rel): bool {
    // Sólo la foto y la identificación: AvbaAdmin::subirFotoPersonal las
    // nombra foto_… e ident_…, y son las que guardarCapacitacion copia. Los
    // documentos de RH (doc_…: contratos, INE, NSS) nunca, aunque alguna fila
    // de participantes_cursos los nombre: cualquier cuenta interna puede dar de
    // alta un participante con la URL que quiera y así se los bajaba.
    $nombre = basename($rel);
    if (!preg_match('/^(foto|ident)_/i', $nombre)) return false;
    // Se guarda como 'uploads/…' o con el dominio delante: se compara el final
    // de la ruta. RIGHT() y no LIKE, para no depender de cómo escape la base
    // los '_' que llevan todos los nombres de archivo.
    $fin = '/' . $rel;
    try {
        // Y si por lo que sea está registrado como documento del expediente,
        // tampoco (la tabla puede no existir aún: entonces no hay documentos).
        try {
            $st = $pdo->prepare(
                "SELECT 1 FROM avba_personal_doc
                 WHERE archivo_url = ? OR RIGHT(archivo_url, CHAR_LENGTH(?)) = ? LIMIT 1"
            );
            $st->execute([$rel, $fin, $fin]);
            if ($st->fetchColumn()) return false;
        } catch (\PDOException $e) {
            if (!in_array((string)$e->getCode(), ['42S02', '42S22'], true)) return false;
        }
        $st = $pdo->prepare(
            "SELECT 1 FROM participantes_cursos
             WHERE foto_persona_url = ? OR foto_documentacion_url = ?
                OR RIGHT(foto_persona_url, CHAR_LENGTH(?)) = ?
                OR RIGHT(foto_documentacion_url, CHAR_LENGTH(?)) = ?
             LIMIT 1"
        );
        $st->execute([$rel, $rel, $fin, $fin, $fin, $fin]);
        return (bool)$st->fetchColumn();
    } catch (\Throwable $e) {
        return false;
    }
}

/**
 * Por qué esta sesión NO puede abrir un expediente combinado del portal, o
 * null si sí puede. $archivo es el nombre que pone
 * ClienteImpresion::generarCombinado: EXPEDIENTE_<idCliente>_<TIPO>_<id>_<fecha>_<hora>.pdf.
 *
 * Lo usan descargar.php?tipo=expediente (devuelve [código HTTP, mensaje]
 * tal cual) y puedeVerArchivoProtegido para uploads/impresiones/, así las dos
 * entradas al mismo PDF deciden igual: ADMIN; CLIENTE sólo de sus empresas
 * (una cuenta puede llevar varias) y, si es sub-usuario, sólo del equipo o
 * empleado que su cuenta principal le asignó — lo mismo que revisa
 * IMPRIMIR_EXPEDIENTE al generarlo (alcanceSub / autorizarRecurso). La vista
 * del administrador («vista.», VistaPortal) llega como la cuenta del cliente.
 */
function motivoExpedienteNegado(PDO $pdo, array $usr, string $archivo): ?array {
    $rol = strtoupper(trim((string)($usr['rol'] ?? '')));
    if (!in_array($rol, ['CLIENTE', 'ADMIN'], true)) return [401, 'No autorizado.'];
    if (!preg_match('/^EXPEDIENTE_[A-Za-z0-9]+_[A-Z]+_\d+_\d{8}_\d{6}\.pdf$/', $archivo)) {
        return [400, 'Nombre de archivo no válido.'];
    }
    if ($rol === 'ADMIN') return null;
    $partes = explode('_', $archivo);
    if (!in_array($partes[1], idsClienteCuenta($usr), true)) {
        return [403, 'Este expediente no pertenece a tu empresa.'];
    }
    if (!empty($usr['usuario_padre_id'])) {
        try {
            $st = $pdo->prepare(
                "SELECT 1 FROM cliente_subusuario_acceso WHERE usuario_id = ? AND tipo = ? AND recurso_id = ? LIMIT 1"
            );
            $st->execute([(int)($usr['id'] ?? 0), $partes[2] === 'PERSONAL' ? 'personal' : 'equipo', (int)$partes[3]]);
            if (!$st->fetchColumn()) return [403, 'No autorizado para este expediente.'];
        } catch (\Throwable $e) {
            error_log('[expediente] acceso de sub-usuario: ' . $e->getMessage());
            return [403, 'No autorizado para este expediente.'];
        }
    }
    return null;
}

/**
 * ¿Es esta copia (uploads/solicitudes/<folio>/<archivo>) de una solicitud de
 * certificación de las empresas de esta cuenta de cliente? Se busca la copia
 * en cliente_solicitudes_cert_doc —se guarda con UPLOAD_URL delante, así que
 * se compara el final de la ruta, como archivoDeCapacitacion— y la empresa en
 * la solicitud. Un sub-usuario, además, sólo si el empleado o equipo del
 * renglón es de los que su cuenta principal le asignó.
 */
function clientePuedeVerCopiaSolicitud(PDO $pdo, array $usr, string $rel): bool {
    $ids = idsClienteCuenta($usr);
    if (!$ids) return false;
    $fin = '/' . $rel;
    try {
        $st = $pdo->prepare(
            "SELECT s.id_cliente, s.tipo, i.origen_id
               FROM cliente_solicitudes_cert_doc d
               JOIN cliente_solicitudes_cert s ON s.id = d.solicitud_id
               LEFT JOIN cliente_solicitudes_cert_item i ON i.id = d.item_id
              WHERE RIGHT(d.copia_url, CHAR_LENGTH(?)) = ?
              LIMIT 1"
        );
        $st->execute([$fin, $fin]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return false;
        $idc  = trim((string)$f['id_cliente']);
        $norm = ctype_digit($idc) ? str_pad($idc, 5, '0', STR_PAD_LEFT) : $idc;
        if (!in_array($idc, $ids, true) && !in_array($norm, $ids, true)) return false;
        if (empty($usr['usuario_padre_id'])) return true;
        if (empty($f['origen_id'])) return false;
        $st = $pdo->prepare(
            "SELECT 1 FROM cliente_subusuario_acceso WHERE usuario_id = ? AND tipo = ? AND recurso_id = ? LIMIT 1"
        );
        $st->execute([(int)($usr['id'] ?? 0), $f['tipo'] === 'personal' ? 'personal' : 'equipo', (int)$f['origen_id']]);
        return (bool)$st->fetchColumn();
    } catch (\Throwable $e) {
        return false;
    }
}

/**
 * ¿Puede esta sesión ver este archivo protegido? Decide por carpeta, con el
 * rol activo ($usr['rol'] de validarToken):
 *
 *  participantes/documentos  ADMIN, CALIDAD, CERTIFICACIONES, INSPECTOR
 *                            (revisan y registran participantes: calidad.html,
 *                            inspector.html).
 *  avba/personal             ADMIN y ADMINISTRATIVO (administrativo.html).
 *                            CALIDAD, CERTIFICACIONES e INSPECTOR sólo la foto
 *                            o la identificación copiada a una capacitación;
 *                            los documentos de RH, no.
 *  personal_cliente/docs     ADMIN, CALIDAD, CERTIFICACIONES (la solicitud de
 *                            certificación enlaza el original si no quedó
 *                            copia), y CLIENTE sólo de empleados de sus
 *                            empresas, respetando lo asignado al sub-usuario.
 *  solicitudes               ADMIN, CALIDAD, CERTIFICACIONES (las procesan:
 *                            SOLCERT_BANDEJA / SOLCERT_DOCS), y CLIENTE sólo
 *                            las copias de solicitudes de sus empresas
 *                            (clientePuedeVerCopiaSolicitud).
 *  firmas                    sólo ADMIN: es quien las sube y las revisa en
 *                            admin.html (LISTAR_USUARIOS, SUBIR_FIRMA, ambas
 *                            de ADMIN). Los PDF no pasan por aquí: las leen
 *                            del disco.
 *  impresiones               el expediente combinado: ADMIN, y CLIENTE sólo
 *                            de sus empresas y lo asignado al sub-usuario
 *                            (motivoExpedienteNegado; lo genera sólo el
 *                            portal, IMPRIMIR_EXPEDIENTE es CLIENTE/ADMIN).
 *
 * Nadie más: ni ACCESOS, ni PARTICIPANTE, ni otro cliente. La vista del
 * portal que abre el administrador («vista.») es la cuenta del cliente: le
 * aplica lo del CLIENTE.
 */
function puedeVerArchivoProtegido(PDO $pdo, array $usr, string $rel): bool {
    $rel = normalizarRutaProtegida($rel);
    if ($rel === null) return false;
    $rol = strtoupper(trim((string)($usr['rol'] ?? '')));
    $seg = explode('/', $rel);
    switch (carpetaProtegidaDe($rel)) {
        case 'participantes/documentos':
            return in_array($rol, ['ADMIN', 'CALIDAD', 'CERTIFICACIONES', 'INSPECTOR'], true);

        case 'avba/personal':
            if (in_array($rol, ['ADMIN', 'ADMINISTRATIVO'], true)) return true;
            return in_array($rol, ['CALIDAD', 'CERTIFICACIONES', 'INSPECTOR'], true)
                && archivoDeCapacitacion($pdo, $rel);

        case 'personal_cliente/docs':
            if (in_array($rol, ['ADMIN', 'CALIDAD', 'CERTIFICACIONES'], true)) return true;
            // personal_cliente/docs/<id del empleado>/<archivo>
            return $rol === 'CLIENTE' && ctype_digit($seg[2] ?? '')
                && clientePuedeVerEmpleado($pdo, $usr, (int)$seg[2]);

        case 'solicitudes':
            if (in_array($rol, ['ADMIN', 'CALIDAD', 'CERTIFICACIONES'], true)) return true;
            return $rol === 'CLIENTE' && clientePuedeVerCopiaSolicitud($pdo, $usr, $rel);

        case 'firmas':
            return $rol === 'ADMIN';

        case 'impresiones':
            // impresiones/<EXPEDIENTE_….pdf>, sin subcarpetas
            return count($seg) === 2 && motivoExpedienteNegado($pdo, $usr, $seg[1]) === null;
    }
    return false;
}

/**
 * Cierra al acceso directo (Apache) cada carpeta protegida, como ya está
 * uploads/accesos/: un .htaccess «Require all denied» y un index.html vacío.
 * Crea la carpeta si todavía no existe, para que lo primero que se suba ya
 * quede cerrado. Devuelve las carpetas que quedaron cerradas.
 *
 * NO se llama sola: cerrar una carpeta rompe cualquier pantalla que todavía
 * enlace sus archivos directo. Se activa cuando todas las respuestas que
 * emiten esas URL ya pasan por urlArchivoProtegido (ver CONTRATO).
 */
function protegerCarpetasPersonales(): array {
    $base = rtrim(defined('UPLOAD_DIR') ? (string)UPLOAD_DIR : dirname(__DIR__) . '/uploads/', '/\\') . '/';
    $cerradas = [];
    foreach (AVBA_CARPETAS_PROTEGIDAS as $c) {
        $dir = $base . $c . '/';
        if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) continue;
        $ht = $dir . '.htaccess';
        if (!is_file($ht)) {
            @file_put_contents($ht,
                "# Datos personales (identificaciones, RH, firmas, expedientes). Sólo por descargar.php, con sesión.\n" .
                "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n" .
                "<IfModule !mod_authz_core.c>\n  Order Allow,Deny\n  Deny from all\n</IfModule>\n");
        }
        if (!is_file($dir . 'index.html')) @file_put_contents($dir . 'index.html', '');
        if (is_file($ht)) $cerradas[] = $c;
    }
    return $cerradas;
}
