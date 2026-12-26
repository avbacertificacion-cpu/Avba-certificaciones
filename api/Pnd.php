<?php
/**
 * AVBA Certificaciones — Módulo PND (Pruebas No Destructivas: Líquidos Penetrantes)
 * Gestión completa de inspecciones PT: registro, consulta, actualización y reporte PDF.
 */

class Pnd {
    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->ensureTable();
    }

    // ── Crear tabla si no existe ───────────────────────────
    public function ensureTable(): void {
        $this->pdo->exec("
            CREATE TABLE IF NOT EXISTS pnd_inspecciones (
                id                    INT AUTO_INCREMENT PRIMARY KEY,
                control               VARCHAR(50),
                marca_temporal        DATETIME DEFAULT NOW(),
                inspector             VARCHAR(150),
                cliente               VARCHAR(300),
                correo                VARCHAR(300),
                planta                TEXT,
                fecha_inspeccion      DATE,
                componente            TEXT,
                identificacion        VARCHAR(200),
                material              VARCHAR(200),
                proceso               VARCHAR(200),
                longitud_area         VARCHAR(200),
                condicion_superficie  VARCHAR(200),
                norma                 VARCHAR(300),
                criterio_aceptacion   VARCHAR(300),
                tecnica               VARCHAR(50),
                tipo_penetrante       VARCHAR(50),
                temperatura           VARCHAR(20),
                penetrante_producto   VARCHAR(300),
                removedor_producto    VARCHAR(300),
                revelador_producto    VARCHAR(300),
                tipo_revelador        VARCHAR(50),
                tiempo_penetracion    INT,
                tiempo_revelado       INT,
                condicion_iluminacion VARCHAR(200),
                indicaciones          JSON,
                sin_indicaciones      TINYINT(1) DEFAULT 0,
                resultado             VARCHAR(50),
                observaciones         TEXT,
                evidencia_url         VARCHAR(500),
                reporte_url           VARCHAR(500),
                estado                VARCHAR(50) DEFAULT 'PENDIENTE',
                motivo                TEXT
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        ");
    }

    /**
     * Largo máximo de cada texto: el de su columna en pnd_inspecciones (el del
     * cliente, el de clientes.nombre_cliente, porque ahí se da de alta). Un
     * texto más largo hacía fallar el INSERT y la pantalla mostraba el error
     * de la base tal cual (o, peor, «registrada exitosamente»).
     */
    private const LARGOS = [
        'cliente'               => [150, 'Cliente'],
        'correo'                => [300, 'Correo electrónico'],
        'identificacion'        => [200, 'ID / TAG del componente'],
        'material'              => [200, 'Material'],
        'proceso'               => [200, 'Proceso de fabricación'],
        'longitud_area'         => [200, 'Longitud / Área'],
        'condicion_superficie'  => [200, 'Condición de la superficie'],
        'norma'                 => [300, 'Norma / Procedimiento'],
        'criterio_aceptacion'   => [300, 'Criterio de aceptación'],
        'tecnica'               => [50,  'Técnica'],
        'tipo_penetrante'       => [50,  'Tipo de penetrante'],
        'temperatura'           => [20,  'Temperatura'],
        'penetrante_producto'   => [300, 'Penetrante'],
        'removedor_producto'    => [300, 'Removedor'],
        'revelador_producto'    => [300, 'Revelador'],
        'tipo_revelador'        => [50,  'Tipo de revelador'],
        'condicion_iluminacion' => [200, 'Condición de iluminación'],
        'resultado'             => [50,  'Resultado'],
    ];

    // ── Registrar nueva inspección PND ─────────────────────
    public function nueva(array $payload, string $usuario): array {
        // Primero se revisa todo lo que puede rechazar el registro: antes el
        // folio y las fotos se apartaban primero y un dato inválido dejaba
        // fotos huérfanas y un número de control gastado.
        foreach (self::LARGOS as $campo => [$max, $etiqueta]) {
            $largo = mb_strlen(trim((string)($payload[$campo] ?? '')), 'UTF-8');
            if ($largo > $max) {
                return ['status' => 'error', 'campo' => $campo,
                        'message' => "«{$etiqueta}» admite hasta {$max} caracteres (tiene {$largo}). Acórtalo y vuelve a enviar."];
            }
        }
        $fechaInsp = null;
        $fechaTxt  = trim((string)($payload['fecha_inspeccion'] ?? ''));
        if ($fechaTxt !== '') {
            $f = \DateTime::createFromFormat('!Y-m-d', $fechaTxt);
            if (!$f || $f->format('Y-m-d') !== $fechaTxt) {
                return ['status' => 'error', 'campo' => 'fecha_inspeccion', 'message' => 'La fecha de inspección no es válida.'];
            }
            $fechaInsp = $fechaTxt;
        }
        // Los minutos son números: un campo vacío se guarda vacío, no como 0.
        $minutos = function (string $k) use ($payload): ?int {
            $v = trim((string)($payload[$k] ?? ''));
            return ($v !== '' && is_numeric($v)) ? max(0, min(100000, (int)round((float)$v))) : null;
        };

        $cli = $this->resolverCliente($payload);
        if (isset($cli['error'])) return $cli['error'];

        $control = '';
        $evidenciaUrl = '';
        try {
            $control = $cli['prefijo'] !== null
                ? $cli['prefijo'] . '-' . consecutivoControl($this->pdo)
                : generarControl($this->pdo, $cli['nombre']);   // empresa nueva confirmada: aquí se da de alta

            $fotos = $payload['fotos'] ?? [];
            $omitidas = 0;
            if (!empty($fotos) && is_array($fotos)) {
                [$evidenciaUrl, $omitidas] = $this->guardarFotos($fotos, $control);
            }

            $stmt = $this->pdo->prepare("
                INSERT INTO pnd_inspecciones (
                    control, marca_temporal, inspector, cliente, correo, planta,
                    fecha_inspeccion, componente, identificacion, material,
                    proceso, longitud_area, condicion_superficie, norma,
                    criterio_aceptacion, tecnica, tipo_penetrante, temperatura,
                    penetrante_producto, removedor_producto, revelador_producto,
                    tipo_revelador, tiempo_penetracion, tiempo_revelado,
                    condicion_iluminacion, indicaciones, sin_indicaciones,
                    resultado, observaciones, evidencia_url, estado
                ) VALUES (
                    ?, NOW(), ?, ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?,
                    ?, ?, ?,
                    ?, ?, ?,
                    ?, ?, ?, 'PENDIENTE'
                )
            ");

            $stmt->execute([
                $control,
                $usuario,
                $cli['nombre'],
                $payload['correo']                ?? null,
                $payload['planta']                ?? null,
                $fechaInsp,
                $payload['componente']            ?? null,
                $payload['identificacion']        ?? null,
                $payload['material']              ?? null,
                $payload['proceso']               ?? null,
                $payload['longitud_area']         ?? null,
                $payload['condicion_superficie']  ?? null,
                $payload['norma']                 ?? null,
                $payload['criterio_aceptacion']   ?? null,
                $payload['tecnica']               ?? null,
                $payload['tipo_penetrante']       ?? null,
                $payload['temperatura']           ?? null,
                $payload['penetrante_producto']   ?? null,
                $payload['removedor_producto']    ?? null,
                $payload['revelador_producto']    ?? null,
                $payload['tipo_revelador']        ?? null,
                $minutos('tiempo_penetracion'),
                $minutos('tiempo_revelado'),
                $payload['condicion_iluminacion'] ?? null,
                json_encode($payload['indicaciones'] ?? [], JSON_UNESCAPED_UNICODE),
                (int)!empty($payload['sin_indicaciones']),
                $payload['resultado']             ?? null,
                $payload['observaciones']         ?? null,
                $evidenciaUrl                     ?: null,
            ]);

            $r = [
                'status'  => 'success',
                'control' => $control,
                'message' => 'PND registrada correctamente.',
            ];
            if ($omitidas) {
                $r['fotos_omitidas'] = $omitidas;
                $r['message'] .= ' ' . ($omitidas === 1 ? 'Una foto no se guardó porque no es una imagen JPG, PNG o WEBP válida.'
                                                        : "{$omitidas} fotos no se guardaron porque no son imágenes JPG, PNG o WEBP válidas.");
            }
            return $r;
        } catch (\Throwable $e) {
            // El detalle va al registro del servidor; a la pantalla, un mensaje
            // que el inspector entienda (antes recibía el SQLSTATE tal cual).
            error_log('[Pnd] nueva (' . $control . '): ' . $e->getMessage());
            if ($control !== '') $this->borrarEvidencia($control);   // fotos de un registro que no quedó
            return ['status' => 'error',
                    'message' => 'No se pudo registrar la PND por un error del servidor. Tus datos siguen en el formulario: inténtalo de nuevo en un momento.'];
        }
    }

    /**
     * La empresa de la PND. El folio lleva el número de la empresa y el portal
     * del cliente lista las PND por ese número; con el nombre escrito a mano,
     * «ACME S.A. DE C.V.» en lugar de «ACME SA DE CV» daba de alta otra empresa
     * en silencio y la PND aprobada nunca llegaba al portal del cliente real.
     *
     *  · cliente_id: la empresa elegida en el buscador (su primera_parte).
     *  · Sin él, un nombre igual a uno del catálogo es esa empresa, como antes.
     *  · Un nombre que no está en el catálogo sólo se da de alta si la pantalla
     *    lo confirma (cliente_nuevo). Si no, se responde requiere_confirmar_cliente
     *    con las empresas de nombre parecido, para que el inspector elija.
     *
     * Devuelve ['nombre' => …, 'prefijo' => '45155' | null (dar de alta)] o
     * ['error' => respuesta para la pantalla].
     */
    private function resolverCliente(array $payload): array {
        $nombre = textoEstandar($payload['cliente'] ?? '');
        if ($nombre === '') {
            return ['error' => ['status' => 'error', 'campo' => 'cliente', 'message' => 'Escribe o elige el cliente.']];
        }
        $prefijo = fn($pp) => str_pad((string)$pp, 5, '0', STR_PAD_LEFT);

        $id = trim((string)($payload['cliente_id'] ?? ''));
        if ($id !== '' && preg_match('/^\d{1,10}$/', $id)) {
            $st = $this->pdo->prepare("SELECT primera_parte, nombre_cliente FROM clientes WHERE primera_parte = ? OR primera_parte = ? LIMIT 1");
            $st->execute([$id, ltrim($id, '0') ?: '0']);
            if ($r = $st->fetch(PDO::FETCH_ASSOC)) {
                return ['nombre' => trim((string)$r['nombre_cliente']) ?: $nombre, 'prefijo' => $prefijo($r['primera_parte'])];
            }
        }

        $st = $this->pdo->prepare(
            "SELECT primera_parte, nombre_cliente FROM clientes
              WHERE UPPER(TRIM(nombre_cliente)) = UPPER(TRIM(?)) ORDER BY id LIMIT 1"
        );
        $st->execute([$nombre]);
        if ($r = $st->fetch(PDO::FETCH_ASSOC)) {
            return ['nombre' => trim((string)$r['nombre_cliente']) ?: $nombre, 'prefijo' => $prefijo($r['primera_parte'])];
        }

        if (!empty($payload['cliente_nuevo'])) return ['nombre' => $nombre, 'prefijo' => null];

        return ['error' => [
            'status'                    => 'error',
            'requiere_confirmar_cliente' => true,
            'campo'                     => 'cliente',
            'cliente'                   => $nombre,
            'sugerencias'               => $this->clientesParecidos($nombre),
            'message'                   => "La empresa «{$nombre}» no está registrada.",
        ]];
    }

    /** Hasta 5 empresas del catálogo con nombre parecido (mismas letras sin
     *  puntos ni espacios, o que contienen la primera palabra larga). */
    private function clientesParecidos(string $nombre): array {
        $clave = preg_replace('/[^A-Z0-9Ñ]/u', '', $nombre);
        $palabra = '';
        foreach (preg_split('/[\s.,\/\-_]+/u', $nombre) as $p) {
            if (mb_strlen($p, 'UTF-8') >= 4 && !in_array($p, ['GRUPO', 'EMPRESA', 'COMPANIA', 'SERVICIOS', 'CONSTRUCTORA', 'INDUSTRIAS'], true)) { $palabra = $p; break; }
        }
        try {
            $sql = "SELECT primera_parte, nombre_cliente,
                           (REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(UPPER(nombre_cliente), ' ', ''), '.', ''), ',', ''), '-', ''), '/', '') = ?) AS igual
                      FROM clientes
                     WHERE REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(UPPER(nombre_cliente), ' ', ''), '.', ''), ',', ''), '-', ''), '/', '') = ?";
            $args = [$clave, $clave];
            if ($palabra !== '') { $sql .= " OR nombre_cliente LIKE ?"; $args[] = '%' . addcslashes($palabra, '%_\\') . '%'; }
            $st = $this->pdo->prepare($sql . " ORDER BY igual DESC, nombre_cliente LIMIT 5");
            $st->execute($args);
            return array_map(fn($r) => ['primera_parte' => (string)$r['primera_parte'], 'nombre_cliente' => (string)$r['nombre_cliente']],
                             $st->fetchAll(PDO::FETCH_ASSOC));
        } catch (\Throwable $e) {
            error_log('[Pnd] clientesParecidos: ' . $e->getMessage());
            return [];
        }
    }

    // ── Obtener todos los registros (panel Calidad) ────────
    public function getDataCalidad(): array {
        $stmt = $this->pdo->query("
            SELECT *,
                   DATE_FORMAT(marca_temporal,   '%d/%m/%Y %H:%i') AS marca_temporal_fmt,
                   DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y')        AS fecha_inspeccion_fmt
            FROM pnd_inspecciones
            ORDER BY marca_temporal DESC
        ");
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['indicaciones'] = !empty($r['indicaciones'])
                ? (json_decode($r['indicaciones'], true) ?? [])
                : [];
        }
        unset($r);
        return $rows;
    }

    // ── Obtener inspecciones del inspector autenticado ─────
    public function getMisInspecciones(string $usuario): array {
        $stmt = $this->pdo->prepare("
            SELECT *,
                   DATE_FORMAT(marca_temporal,   '%d/%m/%Y %H:%i') AS marca_temporal_fmt,
                   DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y')        AS fecha_inspeccion_fmt
            FROM pnd_inspecciones
            WHERE inspector = ?
            ORDER BY marca_temporal DESC
        ");
        $stmt->execute([$usuario]);
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['indicaciones'] = !empty($r['indicaciones'])
                ? (json_decode($r['indicaciones'], true) ?? [])
                : [];
        }
        unset($r);
        return $rows;
    }

    /** Campos que Calidad puede corregir, con su nombre en pantalla (avisos e historial). */
    private const EDITABLES = [
        'cliente' => 'Cliente', 'planta' => 'Planta / ubicación', 'correo' => 'Correo electrónico',
        'componente' => 'Componente', 'identificacion' => 'ID / TAG del componente', 'material' => 'Material',
        'proceso' => 'Proceso de fabricación', 'longitud_area' => 'Longitud / Área',
        'condicion_superficie' => 'Condición de la superficie', 'norma' => 'Norma / Procedimiento',
        'criterio_aceptacion' => 'Criterio de aceptación', 'tecnica' => 'Técnica',
        'tipo_penetrante' => 'Tipo de penetrante', 'temperatura' => 'Temperatura',
        'penetrante_producto' => 'Penetrante', 'removedor_producto' => 'Removedor',
        'revelador_producto' => 'Revelador', 'tipo_revelador' => 'Tipo de revelador',
        'tiempo_penetracion' => 'Tiempo de penetración', 'tiempo_revelado' => 'Tiempo de revelado',
        'condicion_iluminacion' => 'Condición de iluminación', 'resultado' => 'Resultado',
        'observaciones' => 'Observaciones',
    ];

    // ── Actualizar campos de una inspección ───────────────
    /**
     * Correcciones de Calidad. Sólo se escribe lo que de verdad cambió.
     *
     * Una PND que el cliente ya ve en su portal (aprobada o publicada alguna
     * vez: la misma condición con que la lista Auth.php) se podía cambiar sin
     * dejar rastro —el resultado de NO CONFORME a CONFORME, por ejemplo— y el
     * reporte se volvía a generar con el dato nuevo. Ahora un cambio a una PND
     * publicada exige un motivo (requiere_motivo, como las bajas) y queda en
     * historial_general el antes y el después de cada campo, el motivo, quién
     * y cuándo. Si el historial no se puede guardar, el cambio no se aplica.
     */
    public function actualizar(array $payload, string $usuario): array {
        $id = (int)($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de inspección requerido.'];

        $stmt = $this->pdo->prepare("SELECT * FROM pnd_inspecciones WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        // Qué cambia: [campo => [antes, después]] (null = vacío).
        $cambios = [];
        $texto = fn($v) => ($v === null || trim((string)$v) === '') ? null : trim((string)$v);
        foreach (self::EDITABLES as $campo => $etiqueta) {
            if (!array_key_exists($campo, $payload)) continue;
            $v = $payload[$campo];
            if ($v !== null && !is_scalar($v)) {
                return ['status' => 'error', 'campo' => $campo, 'message' => "«{$etiqueta}» no tiene un valor válido."];
            }
            if ($campo === 'tiempo_penetracion' || $campo === 'tiempo_revelado') {
                $t = trim((string)$v);
                if ($t !== '' && !is_numeric($t)) {
                    return ['status' => 'error', 'campo' => $campo, 'message' => "«{$etiqueta}» debe ser un número de minutos."];
                }
                $nuevo = $t === '' ? null : (string)max(0, min(100000, (int)round((float)$t)));
            } else {
                $nuevo = $texto($v);
                $max = isset(self::LARGOS[$campo]) ? ($campo === 'cliente' ? 300 : self::LARGOS[$campo][0]) : null;
                if ($nuevo !== null && $max !== null && mb_strlen($nuevo, 'UTF-8') > $max) {
                    return ['status' => 'error', 'campo' => $campo,
                            'message' => "«{$etiqueta}» admite hasta {$max} caracteres. Acórtalo y vuelve a guardar."];
                }
            }
            $antes = $texto($row[$campo] ?? null);
            if ($antes !== $nuevo) $cambios[$campo] = [$antes, $nuevo];
        }
        if (array_key_exists('indicaciones', $payload)) {
            $nuevo = json_encode(is_array($payload['indicaciones']) ? array_values($payload['indicaciones']) : [], JSON_UNESCAPED_UNICODE);
            $viejo = json_decode((string)($row['indicaciones'] ?? ''), true);
            $antes = json_encode(is_array($viejo) ? array_values($viejo) : [], JSON_UNESCAPED_UNICODE);
            if ($antes !== $nuevo) $cambios['indicaciones'] = [$antes, $nuevo];
        }
        if (array_key_exists('sin_indicaciones', $payload)) {
            $nuevo = (string)(int)!empty($payload['sin_indicaciones']);
            $antes = (string)(int)!empty($row['sin_indicaciones']);
            if ($antes !== $nuevo) $cambios['sin_indicaciones'] = [$antes, $nuevo];
        }

        if (!$cambios) return ['status' => 'success', 'message' => 'Sin cambios.', 'campos' => []];

        $etiquetas = array_map(fn($c) => self::EDITABLES[$c] ?? ($c === 'indicaciones' ? 'Indicaciones' : 'Sin indicaciones'),
                               array_keys($cambios));
        $publicada = (int)($row['publicado'] ?? 0) === 1 || in_array((string)($row['estado'] ?? ''), ['APROBADO', 'RETORNADO'], true);
        $motivo = trim((string)($payload['motivo_cambio'] ?? $payload['motivo'] ?? ''));
        if ($publicada && $motivo === '') {
            return [
                'status'          => 'error',
                'requiere_motivo' => true,
                'campos'          => array_keys($cambios),
                'message'         => 'La PND ' . ($row['control'] ?: "#$id") . ' ya se publicó y el cliente la ve en su portal. '
                                   . 'Para cambiar ' . implode(', ', $etiquetas) . ' indica el motivo del cambio: '
                                   . 'queda en el historial con tu usuario y la fecha.',
            ];
        }

        $sets = []; $params = [];
        foreach ($cambios as $campo => [, $nuevo]) { $sets[] = "`{$campo}` = ?"; $params[] = $nuevo; }
        $params[] = $id;
        try {
            $this->pdo->beginTransaction();
            $this->pdo->prepare("UPDATE pnd_inspecciones SET " . implode(', ', $sets) . " WHERE id = ?")->execute($params);
            if ($publicada) {
                // historial_general.campo es VARCHAR(50): "pnd#<id>.<campo>" cabe.
                foreach ($cambios as $campo => [$antes, $nuevo]) {
                    registrarHistorial($this->pdo, $usuario, null, "pnd#{$id}.{$campo}", $antes, $nuevo, 'UPDATE');
                }
                registrarHistorial($this->pdo, $usuario, null, "pnd#{$id}.motivo_cambio",
                                   $row['control'] ?: null, mb_substr($motivo, 0, 2000), 'MOTIVO_CAMBIO');
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log('[Pnd] actualizar #' . $id . ': ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo guardar el cambio por un error del servidor. Inténtalo de nuevo.'];
        }

        $r = ['status' => 'success', 'message' => 'Inspección actualizada correctamente.', 'campos' => array_keys($cambios)];
        if ($publicada) {
            // El antes, el después y el motivo ya quedaron en historial_general
            // (en la misma transacción): se avisa siempre, tenga o no reporte.
            // Antes sólo se decía cuando había PDF, y en una PND aprobada o
            // retornada sin reporte parecía que el cambio no dejaba rastro.
            $r['historial'] = true;
            $r['message'] .= ' El cambio quedó en el historial.';
            if (trim((string)($row['reporte_url'] ?? '')) !== '') {
                // El PDF que el cliente ya tiene no cambia solo.
                $r['reporte_desactualizado'] = true;
                $r['message'] .= ' Vuelve a generar el reporte para que el PDF lo refleje.';
            }
        }
        return $r;
    }

    // ── Generar reporte PDF ────────────────────────────────
    public function generarReporte(int $id): array {
        try {
            if (!class_exists('Mpdf\Mpdf')) {
                $autoload = __DIR__ . '/../vendor/autoload.php';
                if (!file_exists($autoload)) {
                    return ['status' => 'error', 'message' => 'Composer vendor no encontrado.'];
                }
                require_once $autoload;
            }

            $stmt = $this->pdo->prepare("SELECT * FROM pnd_inspecciones WHERE id = ?");
            $stmt->execute([$id]);
            $d = $stmt->fetch();
            if (!$d) return ['status' => 'error', 'message' => 'Registro PND no encontrado.'];

            $d['indicaciones'] = !empty($d['indicaciones'])
                ? (json_decode($d['indicaciones'], true) ?? [])
                : [];

            $html = $this->buildReporteHtml($d);

            $mpdf = new \Mpdf\Mpdf([
                'mode'        => 'utf-8',
                'format'      => 'A4',
                'orientation' => 'P',
                'margin_top'  => 0,
                'margin_right'=> 0,
                'margin_bottom'=> 0,
                'margin_left' => 0,
                'margin_header'=> 0,
                'margin_footer'=> 0,
            ]);

            $mpdf->SetTitle('Reporte PND - ' . ($d['control'] ?? $id));
            $mpdf->WriteHTML($html);

            $carpeta = rtrim(UPLOAD_DIR, '/\\') . DIRECTORY_SEPARATOR . 'certificados' . DIRECTORY_SEPARATOR;
            if (!is_dir($carpeta) && !@mkdir($carpeta, 0755, true)) {
                error_log("[Pnd] generarReporte: no se pudo crear {$carpeta}");   // la ruta del servidor no va a la pantalla
                return ['status' => 'error', 'message' => 'No se pudo crear la carpeta de reportes en el servidor.'];
            }

            $control = preg_replace('/[^a-zA-Z0-9\-_]/', '_', $d['control'] ?? (string)$id);
            $archivo = "PND_{$control}" . $this->sufijoReporte($id, $d) . ".pdf";
            $path    = $carpeta . $archivo;

            $mpdf->SetProtection(['print'], '', clavePropietarioPdf());
            $mpdf->Output($path, 'F');

            $url = rtrim(UPLOAD_URL, '/') . '/certificados/' . basename($path);

            $this->pdo->prepare(
                "UPDATE pnd_inspecciones SET reporte_url = ? WHERE id = ?"
            )->execute([$url, $id]);

            return ['status' => 'success', 'url' => $url];
        } catch (\Throwable $e) {
            error_log('[Pnd] generarReporte #' . $id . ': ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo generar el reporte PDF. Inténtalo de nuevo; si sigue fallando, avisa a sistemas.'];
        }
    }

    /**
     * Parte al azar y fija del nombre del reporte (pnd_inspecciones.doc_token),
     * como equipos.doc_token en los certificados: uploads/certificados se sirve
     * sin sesión y PND_<folio>.pdf se adivinaba con el prefijo de la empresa y
     * el consecutivo. Regenerar escribe el mismo nombre. Un reporte que ya
     * existía conserva el suyo: el cliente pudo recibir ese enlace por correo.
     * Devuelve "_<16 hex>" o '' (nombre de siempre).
     */
    private function sufijoReporte(int $id, array $d): string {
        $sufijo = fn($t) => preg_match('/^[a-f0-9]{16}$/', (string)$t) ? '_' . $t : '';
        try {
            try {
                $this->pdo->query("SELECT doc_token FROM pnd_inspecciones LIMIT 0");
            } catch (\Throwable $e) {
                $this->pdo->exec("ALTER TABLE pnd_inspecciones ADD COLUMN doc_token VARCHAR(32) NULL");
            }
            $tok = trim((string)($d['doc_token'] ?? ''));
            if ($tok !== '') return $sufijo($tok);
            if (trim((string)($d['reporte_url'] ?? '')) !== '') return '';
            $this->pdo->prepare("UPDATE pnd_inspecciones SET doc_token = ? WHERE id = ? AND (doc_token IS NULL OR doc_token = '')")
                ->execute([bin2hex(random_bytes(8)), $id]);
            // Si dos peticiones lo asignan a la vez gana la primera; las dos leen la misma.
            $st = $this->pdo->prepare("SELECT doc_token FROM pnd_inspecciones WHERE id = ?");
            $st->execute([$id]);
            return $sufijo(trim((string)$st->fetchColumn()));
        } catch (\Throwable $e) {
            error_log('[Pnd] doc_token: ' . $e->getMessage());
            return '';
        }
    }

    // ── Aprobar inspección ─────────────────────────────────
    public function aprobar(array $payload, string $usuario): array {
        ensurePublicado($this->pdo);
        $id = (int)($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de inspección requerido.'];

        $this->pdo->prepare(
            "UPDATE pnd_inspecciones SET estado = 'APROBADO', publicado = 1, motivo = NULL WHERE id = ?"
        )->execute([$id]);

        return ['status' => 'success', 'message' => 'Inspección PND aprobada correctamente.'];
    }

    // ── Rechazar inspección ────────────────────────────────
    public function rechazar(array $payload, string $usuario): array {
        $id     = (int)($payload['id'] ?? $payload['fila'] ?? 0);
        $motivo = trim($payload['motivo'] ?? '');
        if (!$id) return ['status' => 'error', 'message' => 'ID de inspección requerido.'];

        $this->pdo->prepare(
            "UPDATE pnd_inspecciones SET estado = 'RECHAZADO', motivo = ? WHERE id = ?"
        )->execute([$motivo ?: null, $id]);

        return ['status' => 'success', 'message' => 'Inspección PND rechazada.'];
    }

    /**
     * Elimina una inspección PND.
     *
     * Calidad puede eliminar aunque ya esté aprobada y publicada —para eso
     * está: quitar duplicados y capturas equivocadas—, pero entonces se exige
     * un motivo y la baja queda anotada en el historial, porque el registro
     * desaparece también del portal del cliente.
     */
    public function eliminar(array $payload, string $usuario = ''): array {
        $id     = (int)($payload['id'] ?? $payload['fila'] ?? 0);
        $motivo = trim((string)($payload['motivo'] ?? ''));
        if (!$id) return ['status' => 'error', 'message' => 'ID de inspección requerido.'];

        // SELECT *: la columna publicado se crea sola (ensurePublicado) y en una
        // base que aún no la tiene, nombrarla rompería la baja.
        $s = $this->pdo->prepare("SELECT * FROM pnd_inspecciones WHERE id = ?");
        $s->execute([$id]);
        $row = $s->fetch();
        if (!$row) return ['status' => 'error', 'message' => 'Inspección no encontrada.'];

        // Mismo criterio que actualizar(): el cliente la ve en su portal si se
        // publicó alguna vez (publicado = 1 no se borra al rechazar) o si está
        // aprobada, así que darla de baja también pide el motivo.
        $publicado = (int)($row['publicado'] ?? 0) === 1
            || in_array((string)$row['estado'], ['APROBADO', 'RETORNADO'], true);
        if ($publicado && $motivo === '') {
            return ['status' => 'error', 'requiere_motivo' => true, 'message' =>
                'Esta inspección ya se publicó en el portal del cliente. Indica el motivo de la baja para poder eliminarla.'];
        }

        // La evidencia vive en una carpeta por folio: se borra completa para no
        // dejar fotografías de un expediente que ya no existe.
        $this->borrarEvidencia((string)$row['control']);

        $this->pdo->prepare("DELETE FROM pnd_inspecciones WHERE id = ?")->execute([$id]);

        // El PDF del reporte (uploads/certificados/PND_<folio>_<token>.pdf) se
        // servía todavía a quien conservara el enlace —el cliente que lo vio en
        // su portal— y quedaba huérfano. Se borra después del DELETE: si la baja
        // fallara, el registro no se queda apuntando a un PDF que ya no existe.
        $this->borrarReporte($id, (string)($row['reporte_url'] ?? ''));

        if (function_exists('registrarEliminacion')) {
            registrarEliminacion(
                $this->pdo, $usuario ?: 'sistema', "pnd#$id",
                'Inspección PND ' . ($row['control'] ?: 's/folio') . ' — ' . $row['cliente']
                    . ' — ' . mb_substr((string)$row['componente'], 0, 120)
                    . ' — estado ' . ($row['estado'] ?: 'PENDIENTE'),
                $motivo
            );
        }

        return [
            'status'    => 'success',
            'publicado' => $publicado,
            'message'   => 'Inspección eliminada.' . ($publicado ? ' Ya no aparece en el portal del cliente.' : ''),
        ];
    }

    /** Borra la carpeta de evidencia de un folio (uploads/pnd/<control>/). */
    private function borrarEvidencia(string $control): void {
        try {
            $control = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $control);
            $dir     = rtrim(UPLOAD_DIR, '/') . '/pnd/' . $control . '/';
            if ($control !== '' && is_dir($dir)) {
                foreach ((array)glob($dir . '*') as $f) { if (is_file($f)) @unlink($f); }
                @rmdir($dir);
            }
        } catch (\Throwable $e) { error_log('[Pnd] limpiar evidencia: ' . $e->getMessage()); }
    }

    /**
     * Borra el PDF del reporte de una PND dada de baja. Sólo un archivo
     * PND_*.pdf de uploads/certificados (la URL guardada viene absoluta http o
     * https, relativa 'uploads/…' o '/uploads/…': se toma sólo su nombre) y
     * sólo si ninguna otra PND apunta al mismo archivo (los reportes viejos,
     * sin token, se llaman PND_<folio>.pdf).
     */
    private function borrarReporte(int $id, string $url): void {
        try {
            $ruta = (string)(parse_url(trim($url), PHP_URL_PATH) ?? '');
            if (!preg_match('#(?:^|/)certificados/(PND_[A-Za-z0-9_\-]+\.pdf)$#', $ruta, $m)) return;
            $archivo = $m[1];

            $patron = '%/certificados/' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $archivo);
            $st = $this->pdo->prepare("SELECT reporte_url FROM pnd_inspecciones WHERE id <> ? AND reporte_url LIKE ?");
            $st->execute([$id, $patron]);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $otra) {
                if (basename((string)parse_url((string)$otra, PHP_URL_PATH)) === $archivo) return;
            }

            $carpeta = realpath(rtrim(UPLOAD_DIR, '/\\') . DIRECTORY_SEPARATOR . 'certificados');
            if ($carpeta === false) return;
            $path = realpath($carpeta . DIRECTORY_SEPARATOR . $archivo);
            if ($path === false || dirname($path) !== $carpeta || !is_file($path)) return;
            if (!@unlink($path)) error_log("[Pnd] borrarReporte #{$id}: no se pudo borrar {$archivo}");
        } catch (\Throwable $e) { error_log('[Pnd] borrarReporte #' . $id . ': ' . $e->getMessage()); }
    }

    // ── Guardar fotos en disco ─────────────────────────────
    /** Devuelve [url de la carpeta ('' si no quedó ninguna), fotos omitidas]. */
    private function guardarFotos(array $fotos, string $control): array {
        $dirName = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $control);
        $rutaDir = rtrim(UPLOAD_DIR, '/') . '/pnd/' . $dirName . '/';
        $urlDir  = rtrim(UPLOAD_URL, '/') . '/pnd/' . $dirName . '/';

        if (!is_dir($rutaDir)) {
            mkdir($rutaDir, 0755, true);
        }

        $n = 0; $omitidas = 0;
        foreach ($fotos as $foto) {
            if (!is_array($foto)) { $omitidas++; continue; }
            $base64 = (string)($foto['base64'] ?? '');

            $base64 = preg_replace('/^data:[^;]+;base64,/', '', $base64);
            $base64 = str_replace(["\n", "\r", ' '], '', $base64);

            $bytes = base64_decode($base64, true);
            if ($bytes === false || $bytes === '') { $omitidas++; continue; }

            // Sólo fotos de verdad (la carpeta se publica en uploads/): el tipo
            // se toma del contenido, no del que declara el navegador.
            $info = @getimagesizefromstring($bytes);
            if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) { $omitidas++; continue; }

            // Con una parte al azar: la carpeta lleva el folio (consecutivo) y
            // uploads/ se sirve sin sesión; «Evidencia_1_<folio>.jpg» se
            // adivinaba. Las pantallas listan la carpeta (orden natural por el número).
            $ext  = $info[2] === IMAGETYPE_PNG ? 'png' : ($info[2] === IMAGETYPE_WEBP ? 'webp' : 'jpg');
            $file = $rutaDir . 'Evidencia_' . (++$n) . '_' . $dirName . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
            file_put_contents($file, $bytes);
        }

        if (!$n) { @rmdir($rutaDir); return ['', $omitidas]; }
        return [$urlDir, $omitidas];
    }

    // ── Construir HTML del reporte PDF ─────────────────────
    private function buildReporteHtml(array $d): string {
        $h = fn(mixed $v): string => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');

        // Formatear fecha de inspección
        $fechaFmt = '';
        if (!empty($d['fecha_inspeccion'])) {
            try {
                $fechaFmt = (new DateTime($d['fecha_inspeccion']))->format('d/m/Y');
            } catch (\Exception $e) {
                $fechaFmt = $d['fecha_inspeccion'];
            }
        }

        $control        = $h($d['control'] ?? '');
        $inspector      = $h($d['inspector'] ?? '');
        $cliente        = $h($d['cliente'] ?? '');
        $correo         = $h($d['correo'] ?? '');
        $planta         = $h($d['planta'] ?? '');
        $componente     = $h($d['componente'] ?? '');
        $identificacion = $h($d['identificacion'] ?? '');
        $material       = $h($d['material'] ?? '');
        $proceso        = $h($d['proceso'] ?? '');
        $longitudArea   = $h($d['longitud_area'] ?? '');
        $condSuperficie = $h($d['condicion_superficie'] ?? '');
        $norma          = $h($d['norma'] ?? '');
        $criterio       = $h($d['criterio_aceptacion'] ?? '');
        $tecnica        = $h($d['tecnica'] ?? '');
        $tipoPenetrante = $h($d['tipo_penetrante'] ?? '');
        $temperatura    = $h($d['temperatura'] ?? '');
        $penetranteProd = $h($d['penetrante_producto'] ?? '');
        $removedorProd  = $h($d['removedor_producto'] ?? '');
        $reveladorProd  = $h($d['revelador_producto'] ?? '');
        $tipoRevelador  = $h($d['tipo_revelador'] ?? '');
        $tiempoPen      = $h($d['tiempo_penetracion'] ?? '');
        $tiempoRev      = $h($d['tiempo_revelado'] ?? '');
        $condIlum       = $h($d['condicion_iluminacion'] ?? '');
        $resultado      = strtoupper(trim($d['resultado'] ?? ''));
        $observaciones  = $h($d['observaciones'] ?? '');
        $sinIndicaciones= (int)($d['sin_indicaciones'] ?? 0);
        $indicaciones   = is_array($d['indicaciones']) ? $d['indicaciones'] : [];
        $fechaGeneracion= date('d/m/Y H:i');

        // ── SECCIÓN: Indicaciones ──────────────────────────
        if ($sinIndicaciones) {
            $indicacionesHtml = '
            <tr>
                <td colspan="6" style="text-align:center;padding:14px 10px;font-size:12px;
                    color:#15803d;font-weight:bold;background:#f0fdf4;
                    border:1px solid #bbf7d0;border-radius:4px;">
                    Sin indicaciones relevantes detectadas
                </td>
            </tr>';
        } elseif (!empty($indicaciones)) {
            $indicacionesHtml = '';
            foreach ($indicaciones as $idx => $ind) {
                $num         = $h($ind['numero']    ?? ($idx + 1));
                $ubicacion   = $h($ind['ubicacion'] ?? '');
                $tipo        = $h($ind['tipo']       ?? '');
                $dimension   = $h($ind['dimension']  ?? '');
                $relevante   = $h($ind['relevante']  ?? '');
                $disposicion = strtoupper(trim($ind['disposicion'] ?? ''));
                $dispColor   = (str_contains($disposicion, 'RECHAZ')) ? '#b91c1c' : '#15803d';
                $dispBg      = (str_contains($disposicion, 'RECHAZ')) ? '#fef2f2' : '#f0fdf4';
                $dispText    = $disposicion ?: '—';
                $indicacionesHtml .= "
                <tr style=\"background:" . ($idx % 2 === 0 ? '#ffffff' : '#f8fafc') . ";\">
                    <td style=\"text-align:center;padding:7px 6px;font-size:11px;border-bottom:1px solid #e2e8f0;\">{$num}</td>
                    <td style=\"padding:7px 8px;font-size:11px;border-bottom:1px solid #e2e8f0;\">{$ubicacion}</td>
                    <td style=\"padding:7px 8px;font-size:11px;border-bottom:1px solid #e2e8f0;\">{$tipo}</td>
                    <td style=\"text-align:center;padding:7px 8px;font-size:11px;border-bottom:1px solid #e2e8f0;\">{$dimension}</td>
                    <td style=\"text-align:center;padding:7px 8px;font-size:11px;border-bottom:1px solid #e2e8f0;\">{$relevante}</td>
                    <td style=\"text-align:center;padding:7px 4px;font-size:10px;font-weight:bold;
                        border-bottom:1px solid #e2e8f0;\">
                        <span style=\"color:{$dispColor};background:{$dispBg};padding:3px 8px;
                            border-radius:10px;border:1px solid {$dispColor};\">{$h($dispText)}</span>
                    </td>
                </tr>";
            }
        } else {
            $indicacionesHtml = '
            <tr>
                <td colspan="6" style="text-align:center;padding:12px;font-size:11px;
                    color:#6b7280;font-style:italic;">
                    No se registraron indicaciones
                </td>
            </tr>';
        }

        // ── SECCIÓN: Resultado ─────────────────────────────
        if ($resultado === 'CONFORME') {
            $resultadoHtml = '
            <div style="display:inline-block;background:#15803d;color:#ffffff;
                font-size:18px;font-weight:bold;padding:14px 36px;
                border-radius:8px;letter-spacing:1px;">
                &#10004; CONFORME
            </div>';
        } elseif ($resultado === 'NO CONFORME' || str_contains($resultado, 'NO')) {
            $resultadoHtml = '
            <div style="display:inline-block;background:#b91c1c;color:#ffffff;
                font-size:18px;font-weight:bold;padding:14px 36px;
                border-radius:8px;letter-spacing:1px;">
                &#10006; NO CONFORME
            </div>';
        } else {
            $resText = $resultado ?: 'PENDIENTE';
            $resultadoHtml = '
            <div style="display:inline-block;background:#374151;color:#ffffff;
                font-size:18px;font-weight:bold;padding:14px 36px;
                border-radius:8px;letter-spacing:1px;">
                ' . $h($resText) . '
            </div>';
        }

        return <<<HTML
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    font-size: 11px;
    color: #1e293b;
    background: #ffffff;
    margin: 0;
    padding: 0;
  }
  .page-wrap {
    width: 100%;
    padding: 0;
  }
  /* HEADER */
  .header {
    background: #1a2e4a;
    padding: 18px 24px;
    display: table;
    width: 100%;
  }
  .header-left {
    display: table-cell;
    vertical-align: middle;
    width: 32%;
  }
  .header-center {
    display: table-cell;
    vertical-align: middle;
    text-align: center;
    width: 36%;
  }
  .header-right {
    display: table-cell;
    vertical-align: middle;
    text-align: right;
    width: 32%;
  }
  .header-company {
    color: #ffffff;
    font-size: 17px;
    font-weight: bold;
    letter-spacing: 1px;
  }
  .header-subtitle {
    color: #94a3b8;
    font-size: 9px;
    margin-top: 3px;
    letter-spacing: 0.5px;
  }
  .header-title {
    color: #ffffff;
    font-size: 13px;
    font-weight: bold;
    letter-spacing: 0.5px;
  }
  .header-method {
    color: #4ECDC4;
    font-size: 10px;
    font-weight: bold;
    margin-top: 4px;
    letter-spacing: 0.5px;
  }
  .header-folio-label {
    color: #94a3b8;
    font-size: 9px;
    text-transform: uppercase;
    letter-spacing: 1px;
  }
  .header-folio {
    color: #4ECDC4;
    font-size: 22px;
    font-weight: bold;
    letter-spacing: 2px;
    display: block;
  }
  /* INFO STRIP */
  .info-strip {
    background: #2d4a6e;
    padding: 7px 24px;
    color: #ffffff;
    font-size: 10px;
    letter-spacing: 0.3px;
  }
  .info-strip span {
    margin-right: 20px;
  }
  /* SECTIONS */
  .section {
    margin: 14px 20px 0 20px;
  }
  .section-title {
    background: #2d4a6e;
    border-left: 5px solid #4ECDC4;
    color: #ffffff;
    font-size: 11px;
    font-weight: bold;
    padding: 7px 14px;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }
  .section-body {
    border: 1px solid #cbd5e1;
    border-top: none;
    padding: 12px 14px;
    background: #ffffff;
  }
  /* GRID 2 COLS */
  .grid-2 {
    display: table;
    width: 100%;
    border-collapse: collapse;
  }
  .grid-2 .col {
    display: table-cell;
    width: 50%;
    padding: 5px 8px 5px 0;
    vertical-align: top;
  }
  .grid-2 .col:last-child {
    padding-right: 0;
    padding-left: 8px;
    border-left: 1px solid #e2e8f0;
  }
  .field-label {
    font-size: 9px;
    color: #64748b;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: 2px;
  }
  .field-value {
    font-size: 11px;
    color: #1e293b;
    border-bottom: 1px solid #e2e8f0;
    padding-bottom: 4px;
    min-height: 17px;
  }
  .field-value-full {
    font-size: 11px;
    color: #1e293b;
    border-bottom: 1px solid #e2e8f0;
    padding-bottom: 4px;
    min-height: 17px;
    margin-bottom: 8px;
  }
  /* TABLE STYLES */
  .data-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
  }
  .data-table th {
    background: #1a2e4a;
    color: #ffffff;
    padding: 8px 10px;
    text-align: left;
    font-size: 10px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .data-table td {
    padding: 7px 10px;
    border-bottom: 1px solid #e2e8f0;
    vertical-align: middle;
  }
  .data-table tr:nth-child(even) td {
    background: #f8fafc;
  }
  /* RESULT BOX */
  .result-box {
    text-align: center;
    padding: 18px 10px 14px 10px;
  }
  .obs-label {
    font-size: 9px;
    color: #64748b;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-top: 14px;
    margin-bottom: 4px;
  }
  .obs-text {
    font-size: 11px;
    color: #374151;
    padding: 8px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 4px;
    min-height: 30px;
  }
  /* FIRMAS */
  .firmas-wrap {
    display: table;
    width: 100%;
    border-collapse: collapse;
  }
  .firma-col {
    display: table-cell;
    width: 50%;
    padding: 18px 20px 14px 20px;
    text-align: center;
    vertical-align: bottom;
  }
  .firma-col:first-child {
    border-right: 1px solid #e2e8f0;
  }
  .firma-line {
    border-top: 2px solid #1a2e4a;
    margin: 10px auto 6px auto;
    width: 80%;
  }
  .firma-name {
    font-size: 12px;
    font-weight: bold;
    color: #1a2e4a;
  }
  .firma-cert {
    font-size: 9px;
    color: #4ECDC4;
    margin-top: 2px;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .firma-role {
    font-size: 10px;
    color: #64748b;
    margin-top: 3px;
  }
  /* FOOTER */
  .footer {
    background: #1a2e4a;
    color: #94a3b8;
    font-size: 9px;
    padding: 8px 24px;
    margin-top: 18px;
    text-align: center;
    letter-spacing: 0.3px;
  }
  .footer strong {
    color: #4ECDC4;
  }
</style>
</head>
<body>
<div class="page-wrap">

  <!-- ═══ HEADER ═══ -->
  <div class="header">
    <div class="header-left">
      <div class="header-company">AVBA</div>
      <div class="header-subtitle">Certificaciones e Inspección Industrial</div>
    </div>
    <div class="header-center">
      <div class="header-title">REPORTE DE PRUEBA NO DESTRUCTIVA</div>
      <div class="header-method">MÉTODO: LÍQUIDOS PENETRANTES (LP)</div>
    </div>
    <div class="header-right">
      <span class="header-folio-label">Folio</span>
      <span class="header-folio">{$control}</span>
    </div>
  </div>

  <!-- ═══ INFO STRIP ═══ -->
  <div class="info-strip">
    <span><strong>Inspector:</strong> {$inspector}</span>
    <span><strong>Fecha:</strong> {$h($fechaFmt)}</span>
    <span><strong>Cert:</strong> ASNT SNT-TC-1A</span>
  </div>

  <!-- ═══ 1. DATOS GENERALES ═══ -->
  <div class="section">
    <div class="section-title">1. Datos Generales</div>
    <div class="section-body">
      <div class="grid-2">
        <div class="col">
          <div class="field-label">Cliente / Empresa</div>
          <div class="field-value">{$cliente}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Planta / Lugar</div>
          <div class="field-value">{$planta}</div>
        </div>
        <div class="col">
          <div class="field-label">Fecha de Inspección</div>
          <div class="field-value">{$h($fechaFmt)}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Correo de Contacto</div>
          <div class="field-value">{$correo}</div>
        </div>
      </div>
    </div>
  </div>

  <!-- ═══ 2. COMPONENTE INSPECCIONADO ═══ -->
  <div class="section">
    <div class="section-title">2. Componente Inspeccionado</div>
    <div class="section-body">
      <div class="field-label">Descripción del Componente</div>
      <div class="field-value-full">{$componente}</div>
      <div class="grid-2">
        <div class="col">
          <div class="field-label">Identificación / TAG</div>
          <div class="field-value">{$identificacion}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Proceso</div>
          <div class="field-value">{$proceso}</div>
        </div>
        <div class="col">
          <div class="field-label">Material</div>
          <div class="field-value">{$material}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Longitud / Área de Inspección</div>
          <div class="field-value">{$longitudArea}</div>
        </div>
      </div>
      <div style="height:8px;"></div>
      <div class="field-label">Condición de Superficie</div>
      <div class="field-value">{$condSuperficie}</div>
    </div>
  </div>

  <!-- ═══ 3. PARÁMETROS DEL ENSAYO ═══ -->
  <div class="section">
    <div class="section-title">3. Parámetros del Ensayo</div>
    <div class="section-body">
      <div class="grid-2">
        <div class="col">
          <div class="field-label">Norma de Procedimiento</div>
          <div class="field-value">{$norma}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Técnica</div>
          <div class="field-value">{$tecnica}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Temperatura Superficial</div>
          <div class="field-value">{$temperatura} °C</div>
        </div>
        <div class="col">
          <div class="field-label">Criterio de Aceptación</div>
          <div class="field-value">{$criterio}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Tipo de Penetrante</div>
          <div class="field-value">{$tipoPenetrante}</div>
          <div style="height:8px;"></div>
          <div class="field-label">Condiciones de Iluminación</div>
          <div class="field-value">{$condIlum}</div>
        </div>
      </div>
    </div>
  </div>

  <!-- ═══ 4. PRODUCTOS Y TIEMPOS ═══ -->
  <div class="section">
    <div class="section-title">4. Productos Utilizados y Tiempos</div>
    <div class="section-body">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:28%;">Elemento</th>
            <th style="width:47%;">Producto</th>
            <th style="width:25%;text-align:center;">Tiempo</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Penetrante</strong></td>
            <td>{$penetranteProd}</td>
            <td style="text-align:center;color:#1a2e4a;font-weight:bold;">
              Penetración: {$tiempoPen} min
            </td>
          </tr>
          <tr style="background:#f8fafc;">
            <td><strong>Removedor</strong></td>
            <td>{$removedorProd}</td>
            <td style="text-align:center;color:#6b7280;">—</td>
          </tr>
          <tr>
            <td><strong>Revelador</strong><br>
              <span style="font-size:9px;color:#64748b;">{$tipoRevelador}</span>
            </td>
            <td>{$reveladorProd}</td>
            <td style="text-align:center;color:#1a2e4a;font-weight:bold;">
              Revelado: {$tiempoRev} min
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- ═══ 5. INDICACIONES ═══ -->
  <div class="section">
    <div class="section-title">5. Indicaciones Encontradas</div>
    <div class="section-body" style="padding:10px 14px;">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:6%;text-align:center;">N°</th>
            <th style="width:22%;">Ubicación</th>
            <th style="width:18%;">Tipo</th>
            <th style="width:15%;text-align:center;">Dimensión</th>
            <th style="width:18%;text-align:center;">¿Relevante?</th>
            <th style="width:21%;text-align:center;">Disposición</th>
          </tr>
        </thead>
        <tbody>
          {$indicacionesHtml}
        </tbody>
      </table>
    </div>
  </div>

  <!-- ═══ 6. RESULTADO ═══ -->
  <div class="section">
    <div class="section-title">6. Resultado de la Inspección</div>
    <div class="section-body">
      <div class="result-box">
        {$resultadoHtml}
      </div>
      <div class="obs-label">Observaciones</div>
      <div class="obs-text">{$observaciones}</div>
    </div>
  </div>

  <!-- ═══ 7. FIRMAS ═══ -->
  <div class="section">
    <div class="section-title">7. Firmas</div>
    <div class="section-body" style="padding:0;">
      <div class="firmas-wrap">
        <div class="firma-col">
          <div style="min-height:40px;"></div>
          <div class="firma-line"></div>
          <div class="firma-name">{$inspector}</div>
          <div class="firma-cert">Cert: ASNT SNT-TC-1A</div>
          <div class="firma-role">Inspector PND</div>
        </div>
        <div class="firma-col">
          <div style="min-height:40px;"></div>
          <div class="firma-line"></div>
          <div class="firma-name">&nbsp;</div>
          <div class="firma-cert">&nbsp;</div>
          <div class="firma-role">Calidad AVBA</div>
        </div>
      </div>
    </div>
  </div>

  <!-- ═══ FOOTER ═══ -->
  <div class="footer">
    <strong>AVBA Certificaciones e Inspección Industrial</strong> &nbsp;|&nbsp;
    Este reporte es confidencial y de uso exclusivo del cliente indicado. Queda prohibida su reproducción parcial o total sin autorización escrita.
    &nbsp;|&nbsp; Generado: {$h($fechaGeneracion)}
  </div>

</div>
</body>
</html>
HTML;
    }
}
