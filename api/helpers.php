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
    return $ok ? basename($destFinal) : false;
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
 * "24568-45698" → "AB.24568-45698-2026MX"
 * La BD guarda el valor sin formato.
 */
function formatoFolio(string $control): string {
    if (!$control) return '';
    return 'AB.' . $control . '-' . date('Y') . 'MX';
}

/**
 * Genera el folio de control (NNNNN-NNNNN).
 * Crea el cliente si no existe.
 */
function generarControl(PDO $pdo, string $nombreCliente): string {
    $nombreCliente = trim($nombreCliente);

    // Buscar cliente existente (case-insensitive)
    $stmt = $pdo->prepare("SELECT primera_parte FROM clientes WHERE UPPER(TRIM(nombre_cliente)) = UPPER(TRIM(?))");
    $stmt->execute([$nombreCliente]);
    $row = $stmt->fetch();

    if ($row) {
        $numA = str_pad($row['primera_parte'], 5, '0', STR_PAD_LEFT);
    } else {
        // Obtener el siguiente ID global de cliente
        $stmt = $pdo->query("SELECT MAX(CAST(primera_parte AS UNSIGNED)) AS max_id FROM clientes");
        $r = $stmt->fetch();
        $newId = max(($r['max_id'] ?? 45154), 45154) + 1;
        $numA  = str_pad($newId, 5, '0', STR_PAD_LEFT);

        $ins = $pdo->prepare("INSERT INTO clientes (nombre_cliente, primera_parte) VALUES (?, ?)");
        $ins->execute([$nombreCliente, $newId]);
    }

    return "{$numA}-" . consecutivoControl($pdo);
}

/**
 * Segunda mitad del folio: consecutivo global, el máximo entre todas las
 * tablas que llevan número de control.
 */
function consecutivoControl(PDO $pdo): string {
    $maxB = 0;
    foreach (['equipos', 'accesorios_sesiones', 'participantes_cursos', 'pnd_inspecciones'] as $tabla) {
        try {
            $r = $pdo->query(
                "SELECT MAX(CAST(SUBSTRING_INDEX(control,'-',-1) AS UNSIGNED)) AS max_b
                 FROM `{$tabla}` WHERE control LIKE '%-%'"
            )->fetch();
            $maxB = max($maxB, (int)($r['max_b'] ?? 0));
        } catch (\PDOException $e) { /* tabla o columna aún no existe */ }
    }
    return str_pad($maxB + 1, 5, '0', STR_PAD_LEFT);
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
] as $constante => $valor) {
    if (!defined($constante)) define($constante, $valor);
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
 * @param array $meta modulo, registro_id, usuario, cliente, control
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
 */
function siguienteQrSerie(PDO $pdo, string $prefijo): string {
    $like = $prefijo . '%';

    try {
        $st = $pdo->prepare(
            "SELECT identificador FROM qr_codigos
             WHERE usado = 0 AND identificador LIKE ? AND LENGTH(identificador) = 10
             ORDER BY CAST(identificador AS UNSIGNED) LIMIT 1"
        );
        $st->execute([$like]);
        $libre = $st->fetchColumn();
        if ($libre) return (string)$libre;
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
    return str_pad((string)($max + 1), 10, '0', STR_PAD_LEFT);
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
    $stmt = $pdo->query("SELECT identificador FROM qr_codigos WHERE usado = 0 LIMIT 1");
    $row  = $stmt->fetch();
    if ($row) {
        $pdo->prepare("UPDATE qr_codigos SET usado = 1 WHERE identificador = ?")->execute([$row['identificador']]);
        return $row['identificador'];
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
    if (!$fechaCert) return ['dias' => null, 'vencimiento' => '', 'vigente' => false];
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
    try {
        $st = $pdo->prepare(
            "SELECT u.id, u.usuario, u.rol, u.nombre, u.id_cliente, u.usuario_padre_id, u.permiso_sub,
                    u.permiso_mantenimiento, u.permiso_rh, u.roles_extra, s.rol_activo
             FROM sesiones_usuario s
             INNER JOIN usuarios u ON u.id = s.usuario_id
             WHERE s.token = ? AND s.expira > ? AND u.activo = 1"
        );
        $st->execute([$token, date('Y-m-d H:i:s')]);
        $usr = $st->fetch();
        if ($usr) return resolverRolActivo($usr);
    } catch (\Throwable $e) {
        // Tabla todavía no creada o columnas sin migrar: se sigue como antes.
    }

    try {
        $stmt = $pdo->prepare(
            "SELECT id, usuario, rol, nombre, id_cliente, usuario_padre_id, permiso_sub, permiso_mantenimiento, permiso_rh,
                    roles_extra, rol_activo
             FROM usuarios
             WHERE session_token = ? AND activo = 1 AND token_expires > NOW()"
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
 */
function fixEncoding(mixed $v): mixed {
    if (is_string($v)) {
        // Solo strings con bytes multi-byte (≥ 0x80)
        if (!preg_match('/[\x80-\xff]/', $v)) return $v;
        // Convertir cada carácter UTF-8 a su equivalente ISO-8859-1
        $decoded = mb_convert_encoding($v, 'ISO-8859-1', 'UTF-8');
        // Si el resultado es diferente Y es UTF-8 válido, era doble-codificado
        if ($decoded !== $v && mb_check_encoding($decoded, 'UTF-8')) {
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
 */
function getSmtpConfig(PDO $pdo): array {
    try {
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
 * Protege un PDF aplicando cifrado RC4 128-bit (solo lectura e impresión).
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

        // Solo proteger contra modificaciones; permitir apertura y copia libre
        $pdf->SetProtection(['print', 'print-hi', 'copy', 'modify', 'annot-forms', 'fill-forms', 'extract', 'assemble'], '', 'Avba@Cert2024!');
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
    if ($hecho) return;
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
