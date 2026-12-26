<?php
/**
 * AVBA Certificaciones — Inspección de arneses y líneas de vida
 *
 * Equipo de protección contra caídas (NOM-009-STPS-2011). Sigue el patrón
 * probado del módulo de Accesorios de Izaje —una sesión agrupa las piezas
 * inspeccionadas en una visita— con dos diferencias propias de este equipo:
 *
 *   1. CHECKLIST por pieza: cada tipo tiene sus puntos de inspección
 *      (configurables desde Calidad) y cada punto se responde C / NC / NA.
 *   2. VIGENCIA POR PIEZA: los arneses caducan por fecha de fabricación
 *      (retiro obligatorio), no por lote, así que cada pieza lleva su propia
 *      fecha de retiro y su propio certificado con QR.
 *
 * Una inspección individual es simplemente una sesión con una sola pieza, así
 * que el mismo modelo cubre el trabajo por lote y el de una pieza suelta.
 *
 * El recorrido entre departamentos es el mismo que el de grúas:
 *
 *   Inspector captura (PENDIENTE)
 *     → Calidad revisa: aprueba con folio y QR (APROBADO_CALIDAD)
 *                       o devuelve al inspector (DEVUELTO)
 *     → Certificaciones emite documentos y los publica/envía (EMITIDO)
 *                       o retorna el expediente a Calidad (RETORNADO)
 *
 * Igual que en grúas, RETORNADO conserva el QR reservado y vuelve a ser
 * aprobable, mientras que DEVUELTO regresa la captura al inspector.
 */
require_once __DIR__ . '/FirmaInspector.php';
require_once __DIR__ . '/FusionSesiones.php';

class Arneses {
    private PDO $pdo;

    /** Resultado de la inspección de una pieza. */
    private const RESULTADOS = ['APTO', 'CONDICIONADO', 'NO APTO'];

    /** Estatus desde los que Certificaciones puede emitir o retornar. */
    private const EMITIBLES = ['APROBADO_CALIDAD', 'EMITIDO'];

    /**
     * Versión del esquema del módulo. Las tablas y columnas se revisaban en
     * CADA petición (este constructor corre en todas, incluida la de iniciar
     * sesión): seis CREATE TABLE, seis ALTER que fallaban porque la columna ya
     * existía y un ALTER ... MODIFY que pide arneses_items en exclusiva; si
     * otra conexión tenía la tabla ocupada, todas las demás consultas hacían
     * fila detrás de él. Ahora se revisan una vez por base: al terminar sin
     * errores se guarda esta clave en arneses_catalogo_seed. Si se agrega una
     * tabla o columna, se sube el número para que la revisión corra otra vez.
     */
    private const ESQUEMA_VERSION = 'esquema_arn_v1';

    /**
     * Marca con la hora del último intento fallido de revisar el esquema o de
     * una limpieza única.
     */
    private const MARCA_INTENTO_FALLIDO = 'mantenimiento_ultimo_intento';

    /**
     * Cada cuántos segundos, como mucho, se reintenta una revisión del esquema
     * o una limpieza única que falló (sin permiso de ALTER, tabla ocupada por
     * otra conexión). Sin esta pausa cada petición la repetía, con hasta cinco
     * segundos de espera por bloqueo: el mismo costo por petición que la
     * versión del esquema quería quitar.
     */
    private const ESPERA_REINTENTO = 60;

    /**
     * Limpieza única de los certificados que quedaron publicados en piezas
     * NO APTO (ver retirarCertsNoAptosAntiguos).
     */
    private const LIMPIEZA_NO_APTOS = 'limpieza_cert_noapto_v1';

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->migrate();
    }

    // ════════════════════════════════════════════════════════
    //  ESQUEMA
    // ════════════════════════════════════════════════════════

    private function migrate(): void {
        try {
            // Una sola consulta en la petición normal: si la versión del
            // esquema y todo el catálogo base ya están marcados, no hay nada
            // más que hacer.
            $aplicadas = $this->marcasAplicadas();
            // Lo que falló hace poco (esquema o limpieza) no se repite en cada
            // petición: como mucho cada ESPERA_REINTENTO segundos.
            $edad = $aplicadas[self::MARCA_INTENTO_FALLIDO] ?? null;
            $puedeReintentar = $edad === null || $edad >= self::ESPERA_REINTENTO;
            if ($aplicadas !== null && isset($aplicadas[self::ESQUEMA_VERSION])) {
                if (!isset($aplicadas[self::LIMPIEZA_NO_APTOS]) && $puedeReintentar) $this->retirarCertsNoAptosAntiguos();
                if (!array_diff_key($this->catalogoBase(), $aplicadas)) return;
                $this->seedCatalogo();
                return;
            }
            if (!$puedeReintentar) return;
            $ok = $this->conEsperaCorta(fn(): bool => $this->migrarEsquema());
            $this->seedCatalogo();
            if ($ok) {
                try {
                    $this->pdo->prepare("INSERT IGNORE INTO arneses_catalogo_seed (clave) VALUES (?)")
                        ->execute([self::ESQUEMA_VERSION]);
                    $this->retirarCertsNoAptosAntiguos();
                } catch (\Throwable $e) {
                    error_log('[Arneses] versión del esquema: ' . $e->getMessage());
                }
            } else {
                $this->anotarIntentoFallido();
            }
        } catch (\Throwable $e) {
            // Se atrapa Throwable, no sólo PDOException: este constructor corre
            // en TODAS las peticiones, incluida la de iniciar sesión, así que un
            // fallo de migración no puede tumbar el sistema entero.
            error_log('[Arneses] migrate: ' . $e->getMessage()
                . ' en ' . basename($e->getFile()) . ':' . $e->getLine());
        }
    }

    /**
     * Claves ya aplicadas (catálogo, versión del esquema, limpiezas, último
     * intento): clave => segundos desde que se anotó. null si la tabla aún no
     * existe.
     */
    private function marcasAplicadas(): ?array {
        try {
            $out = [];
            foreach ($this->pdo->query(
                "SELECT clave, TIMESTAMPDIFF(SECOND, aplicado, NOW()) AS edad FROM arneses_catalogo_seed"
            )->fetchAll(PDO::FETCH_ASSOC) as $f) {
                $out[(string)$f['clave']] = $f['edad'] === null ? PHP_INT_MAX : (int)$f['edad'];
            }
            return $out;
        } catch (\Throwable $e) {
            // Sin la hora (tabla de otra forma) se leen sólo las claves: sin
            // esto cada petición correría la migración completa.
            try {
                return array_fill_keys($this->pdo->query("SELECT clave FROM arneses_catalogo_seed")
                    ->fetchAll(PDO::FETCH_COLUMN), PHP_INT_MAX);
            } catch (\Throwable $e2) {
                return null;
            }
        }
    }

    /**
     * Limpieza única por base (LIMPIEZA_NO_APTOS). Hoy editar una pieza a NO
     * APTO o volver a emitir retiran su certificado, pero lo que cambió antes
     * de esa corrección se quedó publicado: el portal del cliente y su envío
     * de documentos ofrecen cert_url sin mirar el resultado, así que esas
     * piezas seguían mostrando el certificado de una emisión anterior hasta
     * que alguien volviera a emitir. Se aplica una vez la misma regla que al
     * emitir (emitirSesion). El archivo no se borra. Si algo falla no se
     * marca y se reintenta más tarde (ESPERA_REINTENTO).
     */
    private function retirarCertsNoAptosAntiguos(): void {
        try {
            $this->conEsperaCorta(fn() => $this->pdo->exec(
                "UPDATE arneses_items SET cert_url = NULL
                  WHERE resultado = 'NO APTO' AND cert_url IS NOT NULL AND cert_url <> ''"
            ));
            $this->pdo->prepare("INSERT IGNORE INTO arneses_catalogo_seed (clave) VALUES (?)")
                ->execute([self::LIMPIEZA_NO_APTOS]);
        } catch (\Throwable $e) {
            error_log('[Arneses] limpieza de certificados no aptos: ' . $e->getMessage());
            $this->anotarIntentoFallido();
        }
    }

    /** Anota la hora de un intento fallido, para no repetirlo en cada petición. */
    private function anotarIntentoFallido(): void {
        try {
            $this->pdo->prepare(
                "INSERT INTO arneses_catalogo_seed (clave) VALUES (?)
                 ON DUPLICATE KEY UPDATE aplicado = CURRENT_TIMESTAMP"
            )->execute([self::MARCA_INTENTO_FALLIDO]);
        } catch (\Throwable $e) {
            error_log('[Arneses] intento fallido: ' . $e->getMessage());
        }
    }

    /**
     * Corre las migraciones con una espera de bloqueo corta. Un ALTER TABLE
     * necesita la tabla en exclusiva: si otra conexión la tiene ocupada, por
     * omisión espera hasta un día y, mientras tanto, todas las consultas a esa
     * tabla hacen fila detrás de él. Con cinco segundos se rinde, la versión
     * no se marca y se reintenta en otra petición.
     */
    private function conEsperaCorta(callable $fn) {
        $previo = null;
        try {
            $previo = $this->pdo->query("SELECT @@SESSION.lock_wait_timeout")->fetchColumn();
            $this->pdo->exec("SET SESSION lock_wait_timeout = 5");
        } catch (\Throwable $e) { $previo = null; }
        // Las limpiezas de datos (UPDATE) esperan por renglones, no por la
        // tabla: también con un tope corto en vez de los 50 s de siempre.
        $previoFilas = null;
        try {
            $previoFilas = $this->pdo->query("SELECT @@SESSION.innodb_lock_wait_timeout")->fetchColumn();
            $this->pdo->exec("SET SESSION innodb_lock_wait_timeout = 5");
        } catch (\Throwable $e) { $previoFilas = null; }
        try {
            return $fn();
        } finally {
            if ($previo !== null && $previo !== false) {
                try { $this->pdo->exec("SET SESSION lock_wait_timeout = " . (int)$previo); }
                catch (\Throwable $e) { /* la conexión se cierra al terminar la petición */ }
            }
            if ($previoFilas !== null && $previoFilas !== false) {
                try { $this->pdo->exec("SET SESSION innodb_lock_wait_timeout = " . (int)$previoFilas); }
                catch (\Throwable $e) { /* ídem */ }
            }
        }
    }

    /** Tablas y columnas del módulo. true si todo quedó en su lugar. */
    private function migrarEsquema(): bool {
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_tipos (
                  id       INT AUTO_INCREMENT PRIMARY KEY,
                  nombre   VARCHAR(200) NOT NULL,
                  familia  VARCHAR(20)  NOT NULL DEFAULT 'arnes',
                  activo   TINYINT(1)   NOT NULL DEFAULT 1,
                  creado   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_checklist (
                  id          INT AUTO_INCREMENT PRIMARY KEY,
                  tipo_id     INT NOT NULL,
                  tag         VARCHAR(20)  NOT NULL,
                  descripcion VARCHAR(250) NOT NULL,
                  orden       INT NOT NULL DEFAULT 0,
                  activo      TINYINT(1) NOT NULL DEFAULT 1,
                  UNIQUE KEY uk_tipo_tag (tipo_id, tag),
                  KEY idx_tipo (tipo_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_sesiones (
                  id            INT AUTO_INCREMENT PRIMARY KEY,
                  cliente       VARCHAR(300) NOT NULL,
                  fecha         DATE NULL,
                  coordenadas   VARCHAR(100) NULL,
                  direccion     TEXT NULL,
                  usuario       VARCHAR(100) NULL,
                  control       VARCHAR(30)  NULL,
                  estatus       VARCHAR(30)  NOT NULL DEFAULT 'PENDIENTE',
                  qr_codigo     VARCHAR(20)  NULL,
                  dictamen_url  VARCHAR(500) NULL,
                  motivo        TEXT NULL,
                  fecha_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  KEY idx_estatus (estatus),
                  KEY idx_control (control)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_items (
                  id            INT AUTO_INCREMENT PRIMARY KEY,
                  sesion_id     INT NOT NULL,
                  tipo_id       INT NULL,
                  id_arnes      VARCHAR(100) NULL,
                  marca         VARCHAR(200) NULL,
                  modelo        VARCHAR(200) NULL,
                  serie         VARCHAR(200) NULL,
                  talla         VARCHAR(50)  NULL,
                  norma         VARCHAR(400) NULL,
                  longitud      VARCHAR(80)  NULL,
                  fecha_fabricacion DATE NULL,
                  fecha_retiro      DATE NULL,
                  vigencia          DATE NULL,
                  resultado     VARCHAR(20) NOT NULL DEFAULT 'APTO',
                  observaciones TEXT NULL,
                  qr_codigo     VARCHAR(20)  NULL,
                  cert_url      VARCHAR(500) NULL,
                  orden         INT NOT NULL DEFAULT 0,
                  fecha_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  KEY idx_sesion (sesion_id),
                  KEY idx_qr (qr_codigo),
                  KEY idx_serie (serie)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_item_checklist (
                  id      INT AUTO_INCREMENT PRIMARY KEY,
                  item_id INT NOT NULL,
                  tag     VARCHAR(20) NOT NULL,
                  valor   ENUM('C','NC','NA') NULL,
                  UNIQUE KEY uk_item_tag (item_id, tag),
                  KEY idx_item (item_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_fotos (
                  id      INT AUTO_INCREMENT PRIMARY KEY,
                  item_id INT NOT NULL,
                  url     VARCHAR(500) NOT NULL,
                  orden   TINYINT NOT NULL DEFAULT 0,
                  KEY idx_item (item_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_catalogo_seed (
                  clave   VARCHAR(40) NOT NULL PRIMARY KEY,
                  aplicado TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) {
            error_log('[Arneses] tablas: ' . $e->getMessage());
            return false;
        }

        $ok = true;
        // Al pasar la norma a selección múltiple hace falta más espacio. Sólo
        // si todavía es más corta: el MODIFY reescribe la tabla y la pide en
        // exclusiva aunque ya mida 400.
        try {
            $largo = $this->pdo->query(
                "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'arneses_items' AND COLUMN_NAME = 'norma'"
            )->fetchColumn();
            if ($largo !== false && $largo !== null && (int)$largo < 400) {
                $this->pdo->exec("ALTER TABLE arneses_items MODIFY norma VARCHAR(400) NULL");
            }
        } catch (\Throwable $e) {
            error_log('[Arneses] columna norma: ' . $e->getMessage());
            $ok = false;
        }

        // Columnas que alinean el flujo con el de grúas (envío por correo,
        // sustitución manual de documentos e inspector firmante). Se pregunta
        // antes de lanzar el ALTER, en lugar de lanzarlo y dejar que falle.
        foreach ([
            ['arneses_sesiones', 'correo',              "ALTER TABLE arneses_sesiones ADD COLUMN correo VARCHAR(300) NULL"],
            ['arneses_sesiones', 'inspector_firma',     "ALTER TABLE arneses_sesiones ADD COLUMN inspector_firma VARCHAR(150) NULL"],
            // El usuario, además del nombre: la firma se resuelve por cuenta,
            // no emparejando nombres, que cambian y se escriben distinto.
            ['arneses_sesiones', 'inspector_usuario',   "ALTER TABLE arneses_sesiones ADD COLUMN inspector_usuario VARCHAR(100) NULL"],
            ['arneses_sesiones', 'dictamen_manual_url', "ALTER TABLE arneses_sesiones ADD COLUMN dictamen_manual_url VARCHAR(500) NULL"],
            ['arneses_sesiones', 'fecha_enviado',       "ALTER TABLE arneses_sesiones ADD COLUMN fecha_enviado DATETIME NULL"],
            ['arneses_items',    'cert_manual_url',     "ALTER TABLE arneses_items ADD COLUMN cert_manual_url VARCHAR(500) NULL"],
        ] as [$tabla, $col, $ddl]) {
            try {
                if (!columnaExiste($this->pdo, $tabla, $col)) $this->pdo->exec($ddl);
            } catch (\Throwable $e) {
                error_log("[Arneses] columna $col: " . $e->getMessage());
                $ok = false;
            }
        }
        return $ok;
    }

    /**
     * Carga por única vez los tipos y sus puntos de inspección, basados en la
     * NOM-009-STPS-2011. Calidad puede editarlos después; este seed solo corre
     * cuando el catálogo está vacío, así que no pisa cambios posteriores.
     */
    private function catalogoBase(): array {
        // Puntos comunes a todo el equipo textil contra caídas.
        $etiqueta = ['ETIQUETA','Etiquetas legibles — marca, modelo, número de serie, fecha de fabricación y norma'];
        $vidaUtil = ['VIDAUTIL','Dentro de la vida útil indicada por el fabricante'];
        $ganchos  = ['GANCHOS', 'Ganchos y mosquetones — seguro automático funcional, sin deformación ni corrosión'];
        $cintas   = ['CINTAS',  'Cintas y bandas — sin cortes, deshilachado, abrasión, quemaduras ni decoloración'];
        $costura  = ['COSTURA', 'Costuras — sin hilos rotos, sueltos o deshilachados'];
        $herraje  = ['HERRAJE', 'Herrajes, hebillas y ajustadores — sin deformación, fisuras, corrosión ni bordes filosos'];
        $impacto  = ['IMPACTO', 'Indicador de impacto sin activar'];

        // La clave identifica al tipo para el alta automática; el nombre sí se
        // muestra y Calidad puede editarlo sin que se vuelva a dar de alta.
        return [
            // ── Arneses (clasificación por aplicación, ANSI/ASSP Z359.11) ──
            'ARNES_COMPLETO' => ['Arnés de cuerpo completo', 'arnes', [
                $cintas, $costura, $herraje,
                ['ARGOLLA', 'Argolla dorsal D — sin deformación ni desgaste, con libre movimiento'],
                $etiqueta, $impacto, $vidaUtil,
            ]],
            'ARNES_POSICION' => ['Arnés de posicionamiento (Clase P)', 'arnes', [
                $cintas, $costura, $herraje,
                ['ARGLAT',  'Argollas laterales de posicionamiento — sin deformación ni desgaste'],
                ['CINTURON','Cinturón y almohadilla lumbar — sin daño, con soporte firme'],
                $etiqueta, $impacto, $vidaUtil,
            ]],
            'ARNES_SUSPENSION' => ['Arnés de suspensión y descenso controlado (Clase D)', 'arnes', [
                $cintas, $costura, $herraje,
                ['ARGVENT', 'Argolla ventral o frontal — sin deformación, alineada y con libre movimiento'],
                ['ASIENTO', 'Asiento o bandas de suspensión — sin daño y correctamente ajustables'],
                $etiqueta, $impacto, $vidaUtil,
            ]],
            'ARNES_CONFINADO' => ['Arnés para espacios confinados (Clase E)', 'arnes', [
                $cintas, $costura, $herraje,
                ['ARGHOMB', 'Argollas de hombros — sin deformación, alineadas para izaje vertical'],
                ['SEPARAD', 'Separador o yugo de izaje — completo y compatible con el trípode'],
                $etiqueta, $impacto, $vidaUtil,
            ]],
            'ARNES_ESCALA' => ['Arnés para ascenso en escalas (Clase L)', 'arnes', [
                $cintas, $costura, $herraje,
                ['ARGESTE', 'Argolla esternal — sin deformación y compatible con el sistema guiado'],
                $etiqueta, $impacto, $vidaUtil,
            ]],
            'ARNES_RESCATE' => ['Arnés de rescate', 'arnes', [
                $cintas, $costura, $herraje,
                ['ARGRESC', 'Puntos de anclaje de rescate — completos, sin deformación ni desgaste'],
                $etiqueta, $impacto, $vidaUtil,
            ]],

            // ── Líneas de vida y conectores ────────────────────────────
            'LV_VERTICAL' => ['Línea de vida vertical', 'linea', [
                ['CUERPO',  'Cuerda, cinta o cable — sin cortes, deshilachado, torceduras, nudos ni corrosión'],
                ['ABSORB',  'Absorbedor de energía sin desplegar y con cubierta íntegra'],
                $ganchos,
                ['TERMIN',  'Terminales y ojales — guardacabos, prensas y costuras en buen estado'],
                $etiqueta,
                ['COMPAT',  'Longitud y compatibilidad adecuadas al sistema y al punto de anclaje'],
            ]],
            'LV_HORIZONTAL' => ['Línea de vida horizontal', 'linea', [
                ['CUERPO',  'Cable o cinta — sin cortes, deshilachado, torceduras ni corrosión'],
                ['TENSION', 'Tensión y flecha dentro de lo especificado por el fabricante'],
                ['ANCLAJE', 'Anclajes extremos e intermedios — firmes, sin deformación ni corrosión'],
                ['GANCHOS', 'Conectores y mosquetones — seguro funcional, sin deformación'],
                ['TERMIN',  'Terminales, prensas y tensores en buen estado'],
                ['ETIQUETA','Etiquetas y capacidad de usuarios legibles'],
            ]],
            'CONECTOR_ESLINGA' => ['Conector de anclaje / eslinga', 'linea', [
                ['CUERPO',  'Cinta o cuerda — sin cortes, deshilachado, quemaduras ni abrasión'],
                ['COSTURA', 'Costuras — sin hilos rotos o sueltos'],
                ['GANCHOS', 'Ganchos y mosquetones — seguro automático funcional, sin deformación'],
                ['ETIQUETA','Etiquetas legibles — capacidad, norma y fecha de fabricación'],
                $vidaUtil,
            ]],
            'ABSORBEDOR' => ['Absorbedor de energía', 'linea', [
                ['ABSORB',  'Sin desplegar, con cubierta y costuras íntegras'],
                ['GANCHOS', 'Conectores — seguro funcional, sin deformación ni corrosión'],
                ['ETIQUETA','Etiquetas legibles — norma, capacidad y fecha de fabricación'],
                $vidaUtil,
            ]],
            'ESLINGA_ABSORB' => ['Eslinga con absorbedor de energía (Z359.13)', 'linea', [
                ['CUERPO',  'Cinta, cuerda o cable — sin cortes, deshilachado, quemaduras ni abrasión'],
                ['COSTURA', 'Costuras — sin hilos rotos, sueltos o deshilachados'],
                ['ABSORB',  'Absorbedor sin desplegar, con cubierta y testigo íntegros'],
                $ganchos,
                ['CAIDALIB','Longitud y caída libre compatibles con el claro disponible'],
                $etiqueta, $vidaUtil,
            ]],

            // ── Dispositivos autorretráctiles (ANSI/ASSP Z359.14) ──────
            'SRL' => ['Dispositivo autorretráctil (SRL)', 'linea', [
                ['CARCASA', 'Carcasa — sin fisuras, golpes, tornillería completa y apretada'],
                ['RETRACC', 'Retracción — la línea sale y recoge libremente, sin atascos'],
                ['BLOQUEO', 'Bloqueo — frena con un tirón seco y sostiene la carga'],
                ['CUERPO',  'Cable o cinta — sin hilos rotos, deshilachado, torceduras, dobleces ni corrosión'],
                ['ABSORB',  'Absorbedor de energía sin desplegar y con testigo íntegro'],
                ['GIRATOR', 'Gancho giratorio con seguro automático e indicador de impacto sin activar'],
                ['CLASE',   'Clase del dispositivo (1 o 2) acorde al punto de anclaje y a la caída libre'],
                $etiqueta,
                ['SERVICIO','Dentro del intervalo de servicio o recertificación del fabricante'],
            ]],
            'SRL_P' => ['Autorretráctil personal montado en arnés (SRL-P)', 'linea', [
                ['CARCASA', 'Carcasa — sin fisuras, golpes, tornillería completa y apretada'],
                ['RETRACC', 'Retracción — la línea sale y recoge libremente, sin atascos'],
                ['BLOQUEO', 'Bloqueo — frena con un tirón seco y sostiene la carga'],
                ['CUERPO',  'Cinta o cable — sin cortes, deshilachado, torceduras ni corrosión'],
                ['MONTAJE', 'Montaje al arnés — anclaje correcto, compatible y sin holgura'],
                ['ABSORB',  'Absorbedor de energía sin desplegar y con testigo íntegro'],
                ['GIRATOR', 'Conectores con seguro automático e indicador de impacto sin activar'],
                ['CLASE',   'Clase del dispositivo (1 o 2) acorde al punto de anclaje y a la caída libre'],
                $etiqueta,
                ['SERVICIO','Dentro del intervalo de servicio o recertificación del fabricante'],
            ]],
            'SRL_R' => ['Autorretráctil con rescate integrado (SRL-R)', 'linea', [
                ['CARCASA', 'Carcasa — sin fisuras, golpes, tornillería completa y apretada'],
                ['RETRACC', 'Retracción — la línea sale y recoge libremente, sin atascos'],
                ['BLOQUEO', 'Bloqueo — frena con un tirón seco y sostiene la carga'],
                ['RESCATE', 'Mecanismo de rescate — cambio de modo, manivela e izaje o descenso funcionales'],
                ['CUERPO',  'Cable o cinta — sin hilos rotos, deshilachado, torceduras ni corrosión'],
                ['GIRATOR', 'Gancho giratorio con seguro automático e indicador de impacto sin activar'],
                ['MONTAJE', 'Montaje al trípode o pescante — firme y compatible'],
                ['CLASE',   'Clase del dispositivo (1 o 2) acorde al punto de anclaje y a la caída libre'],
                $etiqueta,
                ['SERVICIO','Dentro del intervalo de servicio o recertificación del fabricante'],
            ]],

            // ── Otros componentes del sistema ──────────────────────────
            'ARRESTADOR' => ['Freno o arrestador de caídas para línea vertical (Z359.15)', 'linea', [
                ['CUERPO',  'Cuerpo del freno — sin fisuras, deformación ni corrosión'],
                ['BLOQUEO', 'Bloqueo — muerde la línea con un tirón y sostiene la carga'],
                ['DESLIZ',  'Deslizamiento libre en ambos sentidos sin atascarse'],
                ['COMPAT',  'Compatible con el diámetro y el tipo de línea del fabricante'],
                $ganchos, $etiqueta, $vidaUtil,
            ]],
            'ESCALA_SISTEMA' => ['Sistema anticaídas para escalas fijas (Z359.16)', 'linea', [
                ['RIEL',    'Riel o cable guía — continuo, alineado, sin deformación ni corrosión'],
                ['ANCLAJE', 'Soportes y anclajes a la estructura — completos, firmes y sin corrosión'],
                ['CARRO',   'Carro o freno — desliza libre y bloquea con un tirón'],
                ['TENSION', 'Tensión del cable y topes de extremo conforme al fabricante'],
                $ganchos, $etiqueta,
            ]],
            'ANCLAJE_CONECTOR' => ['Conector de anclaje (Z359.18)', 'linea', [
                ['CUERPO',  'Cuerpo — sin deformación, fisuras, desgaste ni corrosión'],
                ['CINTA',   'Cinta o cable — sin cortes, deshilachado, quemaduras ni abrasión'],
                ['ANCLAJE', 'Instalación sobre la estructura — firme y sin bordes filosos en contacto'],
                ['CAPACID', 'Capacidad marcada acorde a la carga y al número de usuarios'],
                $ganchos, $etiqueta, $vidaUtil,
            ]],
        ];
    }

    /**
     * Da de alta los tipos del catálogo que aún no existen, sin tocar los que ya
     * están ni sus puntos de inspección editados por Calidad.
     *
     * El alta se registra por clave en arneses_catalogo_seed: así un tipo que
     * Calidad borre a propósito no vuelve a aparecer en el siguiente arranque.
     */
    private function seedCatalogo(): void {
        try { $this->seedCatalogoInterno(); }
        catch (\Throwable $e) { error_log('[Arneses] seedCatalogo: ' . $e->getMessage()); }
    }

    private function seedCatalogoInterno(): void {
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS arneses_catalogo_seed (
                  clave   VARCHAR(40) NOT NULL PRIMARY KEY,
                  aplicado TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\PDOException $e) { /* motor sin ENGINE, p. ej. en pruebas */
            try { $this->pdo->exec("CREATE TABLE IF NOT EXISTS arneses_catalogo_seed (clave VARCHAR(40) NOT NULL PRIMARY KEY, aplicado TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"); }
            catch (\Throwable $e2) { return; }
        }

        $aplicadas = $this->pdo->query("SELECT clave FROM arneses_catalogo_seed")->fetchAll(PDO::FETCH_COLUMN);
        $aplicadas = array_flip($aplicadas);

        $existentes = [];
        foreach ($this->pdo->query("SELECT nombre FROM arneses_tipos")->fetchAll(PDO::FETCH_COLUMN) as $n) {
            $existentes[mb_strtolower(trim((string)$n))] = true;
        }

        $insTipo  = $this->pdo->prepare("INSERT INTO arneses_tipos (nombre, familia, activo) VALUES (?,?,1)");
        $insChk   = $this->pdo->prepare("INSERT INTO arneses_checklist (tipo_id, tag, descripcion, orden) VALUES (?,?,?,?)");
        $marcar   = $this->pdo->prepare("INSERT INTO arneses_catalogo_seed (clave) VALUES (?)");

        foreach ($this->catalogoBase() as $clave => [$nombre, $familia, $puntos]) {
            if (isset($aplicadas[$clave])) continue;

            // Cada tipo va aislado: si uno falla, los demás se siguen dando de
            // alta en lugar de quedarse el catálogo a medias.
            try {
                // Instalaciones anteriores ya traen los primeros tipos sin
                // clave: se marcan como aplicados para no duplicarlos.
                if (!isset($existentes[mb_strtolower($nombre)])) {
                    $insTipo->execute([$nombre, $familia]);
                    $tipoId = (int)$this->pdo->lastInsertId();
                    $orden  = 1;
                    foreach ($puntos as [$tag, $desc]) $insChk->execute([$tipoId, $tag, $desc, $orden++]);
                }
                $marcar->execute([$clave]);
            } catch (\Throwable $e) {
                error_log('[Arneses] catálogo ' . $clave . ': ' . $e->getMessage());
            }
        }
    }

    // ════════════════════════════════════════════════════════
    //  CATÁLOGO DE TIPOS Y CHECKLIST (Calidad)
    // ════════════════════════════════════════════════════════

    /**
     * Valores ya capturados en marca, modelo y talla, para ofrecerlos como
     * sugerencia al escribir. Mismo criterio que en accesorios: ordenados por
     * uso, y con los del tipo indicado al frente.
     */
    public function sugerencias(int $tipoId = 0): array {
        $out = [];
        foreach (['marca', 'modelo', 'talla'] as $campo) {
            $lista = [];
            $filtros = $tipoId > 0 ? [$tipoId, 0] : [0];
            foreach ($filtros as $filtro) {
                $sql = "SELECT `$campo` AS v, COUNT(*) AS n
                        FROM arneses_items
                        WHERE `$campo` IS NOT NULL AND TRIM(`$campo`) <> ''";
                $params = [];
                if ($filtro > 0) { $sql .= " AND tipo_id = ?"; $params[] = $filtro; }
                $sql .= " GROUP BY `$campo` ORDER BY n DESC, v ASC LIMIT 200";
                try {
                    $st = $this->pdo->prepare($sql);
                    $st->execute($params);
                    foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $v) {
                        $v = trim((string)$v);
                        if ($v !== '' && !in_array($v, $lista, true)) $lista[] = $v;
                    }
                } catch (\Throwable $e) {
                    error_log("[Arneses] sugerencias $campo: " . $e->getMessage());
                }
            }
            $out[$campo] = array_slice($lista, 0, 200);
        }
        return ['status' => 'success', 'data' => $out];
    }

    public function listarTipos(bool $soloActivos = true): array {
        $sql = "SELECT id, nombre, familia, activo FROM arneses_tipos"
             . ($soloActivos ? " WHERE activo = 1" : "")
             . " ORDER BY familia, nombre";
        $rows = $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) { $r['id'] = (int)$r['id']; $r['activo'] = (int)$r['activo']; }
        unset($r);
        return ['status' => 'success', 'tipos' => $rows];
    }

    /** Puntos de inspección de un tipo (los que verá el inspector). */
    public function listarChecklist(int $tipoId): array {
        $s = $this->pdo->prepare(
            "SELECT id, tag, descripcion, orden FROM arneses_checklist
             WHERE tipo_id = ? AND activo = 1 ORDER BY orden, id"
        );
        $s->execute([$tipoId]);
        $rows = $s->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) { $r['id'] = (int)$r['id']; $r['orden'] = (int)$r['orden']; }
        unset($r);
        return ['status' => 'success', 'checklist' => $rows];
    }

    public function guardarTipo(array $p): array {
        $id      = (int)($p['id'] ?? 0);
        $nombre  = trim((string)($p['nombre'] ?? ''));
        $familia = in_array($p['familia'] ?? '', ['arnes', 'linea'], true) ? $p['familia'] : 'arnes';
        $activo  = isset($p['activo']) ? (int)(bool)$p['activo'] : 1;
        if ($nombre === '') return ['status' => 'error', 'message' => 'El nombre del tipo es obligatorio.'];

        if ($id) {
            $this->pdo->prepare("UPDATE arneses_tipos SET nombre=?, familia=?, activo=? WHERE id=?")
                ->execute([$nombre, $familia, $activo, $id]);
            return ['status' => 'success', 'message' => 'Tipo actualizado.', 'id' => $id];
        }
        $this->pdo->prepare("INSERT INTO arneses_tipos (nombre, familia, activo) VALUES (?,?,?)")
            ->execute([$nombre, $familia, $activo]);
        return ['status' => 'success', 'message' => 'Tipo creado.', 'id' => (int)$this->pdo->lastInsertId()];
    }

    public function guardarPuntoChecklist(array $p): array {
        $id      = (int)($p['id'] ?? 0);
        $tipoId  = (int)($p['tipo_id'] ?? 0);
        $tag     = strtoupper(preg_replace('/[^A-Za-z0-9_]/', '', (string)($p['tag'] ?? '')));
        $desc    = trim((string)($p['descripcion'] ?? ''));
        $orden   = (int)($p['orden'] ?? 0);
        if ($desc === '') return ['status' => 'error', 'message' => 'La descripción del punto es obligatoria.'];

        if ($id) {
            $this->pdo->prepare("UPDATE arneses_checklist SET descripcion=?, orden=? WHERE id=?")
                ->execute([$desc, $orden, $id]);
            return ['status' => 'success', 'message' => 'Punto actualizado.'];
        }
        if (!$tipoId || $tag === '') return ['status' => 'error', 'message' => 'Tipo y clave del punto son obligatorios.'];
        try {
            $this->pdo->prepare("INSERT INTO arneses_checklist (tipo_id, tag, descripcion, orden) VALUES (?,?,?,?)")
                ->execute([$tipoId, $tag, $desc, $orden]);
        } catch (\PDOException $e) {
            return ['status' => 'error', 'message' => 'Ya existe un punto con esa clave en este tipo.'];
        }
        return ['status' => 'success', 'message' => 'Punto agregado.'];
    }

    public function eliminarPuntoChecklist(int $id): array {
        $this->pdo->prepare("DELETE FROM arneses_checklist WHERE id = ?")->execute([$id]);
        return ['status' => 'success', 'message' => 'Punto eliminado.'];
    }

    // ════════════════════════════════════════════════════════
    //  INSPECCIÓN (Inspector)
    // ════════════════════════════════════════════════════════

    public function crearSesion(array $p, string $usuario): array {
        $cliente = trim((string)($p['cliente'] ?? ''));
        if ($cliente === '') return ['status' => 'error', 'message' => 'El cliente es obligatorio.'];
        // Sin fecha, la de hoy (la app manda la del día). Con una que no existe
        // se avisa, en vez de guardar 1969-12-31.
        $fRaw  = trim((string)($p['fecha'] ?? ''));
        $fecha = $fRaw === '' ? date('Y-m-d') : self::fechaInspeccion($fRaw);
        if ($fecha === null) {
            return ['status' => 'error', 'message' => "La fecha «{$fRaw}» no es válida. Usa dd/mm/aaaa."];
        }

        $this->pdo->prepare("
            INSERT INTO arneses_sesiones (cliente, fecha, coordenadas, direccion, correo, usuario, estatus)
            VALUES (?,?,?,?,?,?, 'PENDIENTE')
        ")->execute([
            textoEstandar($cliente), $fecha,
            trim((string)($p['coordenadas'] ?? '')) ?: null,
            formatoDireccion($p['direccion'] ?? '') ?: null,
            trim((string)($p['correo'] ?? '')) ?: null,
            $usuario,
        ]);
        return ['status' => 'success', 'sesion_id' => (int)$this->pdo->lastInsertId()];
    }

    /**
     * Guarda una pieza con su checklist y fotos. $post viene de un FormData
     * (multipart) porque puede traer imágenes.
     */
    /**
     * Alta de una pieza.
     *
     * $permitirCerrada deja añadir piezas a una sesión ya aprobada o emitida:
     * siempre aparece equipo que llegó después o que se detectó al revisar, y
     * obligar a devolver todo el expediente para sumar una pieza era peor. Sólo
     * Calidad y administración pueden hacerlo, y la pieza nueva entra sin
     * documento hasta que Certificaciones vuelva a emitir.
     */
    public function guardarItem(array $post, array $files, bool $permitirCerrada = false): array {
        $sesionId = (int)($post['sesion_id'] ?? 0);
        if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $chk = $this->pdo->prepare("SELECT id, estatus, fecha FROM arneses_sesiones WHERE id = ?");
        $chk->execute([$sesionId]);
        $ses = $chk->fetch(PDO::FETCH_ASSOC);
        if (!$ses) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        $abierta = in_array($ses['estatus'], ['PENDIENTE', 'DEVUELTO'], true);
        if (!$abierta && !$permitirCerrada) {
            return ['status' => 'error', 'message' => 'La sesión ya fue aprobada; no admite cambios.'];
        }

        $tipoId = (int)($post['tipo_id'] ?? 0);
        if (!$tipoId) return ['status' => 'error', 'message' => 'Selecciona el tipo de equipo.'];

        // Un resultado que no es uno de los tres no se guarda como APTO: eso
        // certificaría una pieza cuyo dictamen nadie dio. Si el campo no viene
        // se conserva el valor por omisión de siempre (la app lo manda).
        $resultado = strtoupper(trim((string)($post['resultado'] ?? 'APTO')));
        if (!in_array($resultado, self::RESULTADOS, true)) {
            return ['status' => 'error', 'message' =>
                'Resultado no válido: usa APTO, CONDICIONADO o NO APTO.'];
        }
        // Checklist: llega como JSON {"TAG":"C"|"NC"|"NA"}. Un solo punto no
        // conforme basta para que la pieza deje de ser apta (la misma regla que
        // aplica la pantalla del inspector): APTO con un NC se guarda NO APTO
        // en vez de certificarla. CONDICIONADO se respeta: es una decisión.
        $chkRaw  = $post['checklist'] ?? '';
        $valores = is_string($chkRaw) ? json_decode($chkRaw, true) : (is_array($chkRaw) ? $chkRaw : []);
        $forzadoNoApto = false;
        if ($resultado === 'APTO' && self::hayNoConforme($valores)) {
            $resultado = 'NO APTO';
            $forzadoNoApto = true;
        }

        $fFab    = $this->fecha($post['fecha_fabricacion'] ?? '');
        $fRetiro = $this->fecha($post['fecha_retiro'] ?? '');
        // Si no se indica retiro pero sí fabricación, se asume la regla común
        // de 5 años de vida útil para equipo textil contra caídas.
        if (!$fRetiro && $fFab) $fRetiro = date('Y-m-d', strtotime($fFab . ' +5 years'));

        // Vigencia del certificado: un año desde la inspección, o el retiro del
        // equipo si cae antes.
        $vigencia = self::vigenciaDe($ses['fecha'] ?? null, $fRetiro);

        // El QR es opcional al capturar, pero si viene no puede estar ocupado
        $qrItem = trim((string)($post['qr_codigo'] ?? ''));
        if ($qrItem !== '' && !qrEsDeSerie($qrItem, QR_PREFIJO_EQUIPO)) {
            return ['status' => 'error', 'message' =>
                'Los códigos QR de equipo empiezan con ' . QR_PREFIJO_EQUIPO . '. El código indicado no pertenece a esa serie.'];
        }
        if ($qrItem !== '' && !$this->qrDisponible($qrItem)) {
            return ['status' => 'error', 'message' => avisoQrOcupado($this->pdo, $qrItem)];
        }

        $up = fn($k) => textoEstandar($post[$k] ?? '') ?: null;

        $orden = (int)$this->pdo->query("SELECT COALESCE(MAX(orden),0) FROM arneses_items WHERE sesion_id = " . $sesionId)->fetchColumn();

        $this->pdo->prepare("
            INSERT INTO arneses_items
              (sesion_id, tipo_id, id_arnes, marca, modelo, serie, talla, norma, longitud,
               fecha_fabricacion, fecha_retiro, vigencia, resultado, observaciones, qr_codigo, orden)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ")->execute([
            $sesionId, $tipoId, $up('id_arnes'), $up('marca'), $up('modelo'), $up('serie'),
            // La norma es una clave ("EN 361:2002"): sólo mayúsculas, sin quitarle nada.
            $up('talla'), mb_strtoupper(trim((string)($post['norma'] ?? '')), 'UTF-8') ?: null, $up('longitud'),
            $fFab, $fRetiro, $vigencia, $resultado,
            trim((string)($post['observaciones'] ?? '')) ?: null,
            $qrItem ?: null,
            $orden + 1,
        ]);
        $itemId = (int)$this->pdo->lastInsertId();
        $this->ocuparQr($qrItem);

        // Checklist (ya leído arriba para revisar los no conformes)
        if (is_array($valores) && $valores) {
            $ins = $this->pdo->prepare("INSERT INTO arneses_item_checklist (item_id, tag, valor) VALUES (?,?,?)");
            foreach ($valores as $tag => $val) {
                $val = strtoupper((string)$val);
                if (!in_array($val, ['C', 'NC', 'NA'], true)) continue;
                $tagLimpio = strtoupper(preg_replace('/[^A-Za-z0-9_]/', '', (string)$tag));
                if ($tagLimpio === '') continue;
                try { $ins->execute([$itemId, $tagLimpio, $val]); } catch (\PDOException $e) { /* duplicado */ }
            }
        }

        $this->guardarFotos($itemId, $sesionId, $files);

        $r = [
            'status'    => 'success',
            'item_id'   => $itemId,
            'estatus'   => $ses['estatus'],
            'resultado' => $resultado,
            'reemitir'  => !$abierta,   // la sesión ya estaba cerrada
        ];
        if ($forzadoNoApto) {
            $r['message'] = 'Pieza registrada como NO APTO: su lista de verificación tiene puntos no conformes.';
        }
        return $r;
    }

    /** ¿La lista de verificación {"TAG": "C"|"NC"|"NA"} trae algún no conforme? */
    private static function hayNoConforme($valores): bool {
        if (!is_array($valores)) return false;
        foreach ($valores as $v) {
            if (strtoupper(trim((string)$v)) === 'NC') return true;
        }
        return false;
    }

    /**
     * Elimina una pieza de la inspección: su lista de verificación, sus fotos y
     * el certificado que tuviera. El QR vuelve al banco para poder reasignarlo.
     *
     * A diferencia de retornar el expediente, esto SÍ le quita la pieza al
     * cliente: se borra porque no debía estar, no porque haya que corregirla.
     * La interfaz avisa de ello cuando la inspección ya está emitida.
     */
    public function eliminarItem(array $p, bool $permitirCerrada = false, string $usuario = ''): array {
        $itemId = (int)($p['item_id'] ?? $p['id'] ?? 0);
        if (!$itemId) return ['status' => 'error', 'message' => 'Pieza no indicada.'];

        $s = $this->pdo->prepare(
            "SELECT i.id, i.sesion_id, i.serie, i.id_arnes, i.qr_codigo, i.cert_url, i.cert_manual_url,
                    se.estatus, se.control
             FROM arneses_items i JOIN arneses_sesiones se ON se.id = i.sesion_id
             WHERE i.id = ?"
        );
        $s->execute([$itemId]);
        $it = $s->fetch(PDO::FETCH_ASSOC);
        if (!$it) return ['status' => 'error', 'message' => 'Pieza no encontrada.'];

        $abierta = in_array($it['estatus'], ['PENDIENTE', 'DEVUELTO', 'RETORNADO'], true);
        if (!$abierta && !$permitirCerrada) {
            return ['status' => 'error', 'message' => 'La inspección ya fue aprobada; no admite cambios.'];
        }

        // Una inspección sin piezas no puede dictaminarse: en vez de dejarla
        // vacía y con folio asignado, se avisa para que se elimine entera. El
        // aviso lleva `ultima` para que la interfaz ofrezca hacerlo de una vez.
        $quedan = (int)$this->pdo->query(
            "SELECT COUNT(*) FROM arneses_items WHERE sesion_id = " . (int)$it['sesion_id']
        )->fetchColumn();
        if ($quedan <= 1) {
            return [
                'status'    => 'error',
                'ultima'    => true,
                'sesion_id' => (int)$it['sesion_id'],
                'message'   => 'Es la única pieza de la inspección: al quitarla no quedaría nada que dictaminar. Elimina la inspección completa.',
            ];
        }

        // El QR vuelve al banco: si no, se perdería al borrar la pieza.
        if (!empty($it['qr_codigo'])) {
            try {
                $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?")
                    ->execute([$it['qr_codigo']]);
            } catch (\Throwable $e) { error_log('[Arneses] liberar QR: ' . $e->getMessage()); }
        }

        // La evidencia se borra también del disco, no sólo su registro.
        try {
            $f = $this->pdo->prepare("SELECT url FROM arneses_fotos WHERE item_id = ?");
            $f->execute([$itemId]);
            foreach ($f->fetchAll(PDO::FETCH_COLUMN) as $url) {
                $abs = __DIR__ . '/../' . ltrim((string)$url, '/');
                if (is_file($abs)) @unlink($abs);
            }
        } catch (\Throwable $e) {}

        $this->pdo->prepare("DELETE FROM arneses_item_checklist WHERE item_id = ?")->execute([$itemId]);
        $this->pdo->prepare("DELETE FROM arneses_fotos WHERE item_id = ?")->execute([$itemId]);
        $this->pdo->prepare("DELETE FROM arneses_items WHERE id = ?")->execute([$itemId]);
        // Su certificado (generado o subido a mano) tampoco debe seguir
        // abriéndose con la liga.
        $this->borrarPdfsReporte(array_merge([$it['cert_url'] ?? '', $it['cert_manual_url'] ?? ''], $this->versionesPdf(
            (string)($it['control'] ?? ''), str_pad((string)$itemId, 4, '0', STR_PAD_LEFT)
        )));

        if (function_exists('registrarEliminacion')) {
            registrarEliminacion(
                $this->pdo, $usuario ?: 'sistema', 'arnes#' . (int)$it['sesion_id'] . '.pieza',
                'Pieza ' . ($it['serie'] ?: $it['id_arnes'] ?: "#$itemId") . ' de la inspección '
                    . ($it['control'] ?: 's/folio') . ' — estatus ' . ($it['estatus'] ?: 'PENDIENTE'),
                (string)($p['motivo'] ?? '')
            );
        }

        return [
            'status'   => 'success',
            'reemitir' => !$abierta,
            'message'  => 'Pieza eliminada' . ($it['serie'] ? ' (' . $it['serie'] . ')' : '') . '.',
        ];
    }

    /**
     * Duplica una pieza con todo y su lista de verificación. Pensado para lotes
     * de equipo idéntico, donde lo único que cambia es el número de serie: se
     * capturan una vez los datos y después sólo se ajusta lo distinto.
     *
     * No se copian las fotografías ni el QR: la evidencia y el código son de
     * cada unidad, no del modelo.
     */
    public function duplicarItem(array $p, bool $permitirCerrada = false): array {
        $itemId = (int)($p['item_id'] ?? 0);
        $copias = max(1, min(50, (int)($p['copias'] ?? 1)));
        if (!$itemId) return ['status' => 'error', 'message' => 'Pieza no indicada.'];

        $s = $this->pdo->prepare("SELECT * FROM arneses_items WHERE id = ?");
        $s->execute([$itemId]);
        $it = $s->fetch(PDO::FETCH_ASSOC);
        if (!$it) return ['status' => 'error', 'message' => 'Pieza no encontrada.'];

        $sesionId = (int)$it['sesion_id'];
        $e = $this->pdo->prepare("SELECT estatus FROM arneses_sesiones WHERE id = ?");
        $e->execute([$sesionId]);
        $estatus = (string)$e->fetchColumn();
        $abierta = in_array($estatus, ['PENDIENTE', 'DEVUELTO'], true);
        if (!$abierta && !$permitirCerrada) {
            return ['status' => 'error', 'message' => 'La sesión ya fue aprobada; no admite cambios.'];
        }

        // Series para las copias: una por copia, en el orden recibido. Las que
        // no se indiquen quedan vacías para completarlas después.
        $series = $p['series'] ?? [];
        if (is_string($series)) $series = array_filter(array_map('trim', preg_split('/[\n,;]+/', $series)));
        $series = array_values((array)$series);

        $checklist = $this->pdo->prepare("SELECT tag, valor FROM arneses_item_checklist WHERE item_id = ?");
        $checklist->execute([$itemId]);
        $puntos = $checklist->fetchAll(PDO::FETCH_ASSOC);

        $orden = (int)$this->pdo->query("SELECT COALESCE(MAX(orden),0) FROM arneses_items WHERE sesion_id = " . $sesionId)->fetchColumn();

        $insItem = $this->pdo->prepare("
            INSERT INTO arneses_items
              (sesion_id, tipo_id, id_arnes, marca, modelo, serie, talla, norma, longitud,
               fecha_fabricacion, fecha_retiro, vigencia, resultado, observaciones, qr_codigo, orden)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?)
        ");
        $insChk = $this->pdo->prepare("INSERT INTO arneses_item_checklist (item_id, tag, valor) VALUES (?,?,?)");

        $creados = [];
        for ($i = 0; $i < $copias; $i++) {
            $serie = textoEstandar($series[$i] ?? '') ?: null;
            $insItem->execute([
                $sesionId, $it['tipo_id'], $it['id_arnes'], $it['marca'], $it['modelo'], $serie,
                $it['talla'], $it['norma'], $it['longitud'],
                $it['fecha_fabricacion'], $it['fecha_retiro'], $it['vigencia'],
                $it['resultado'], $it['observaciones'],
                ++$orden,
            ]);
            $nuevoId = (int)$this->pdo->lastInsertId();
            foreach ($puntos as $pt) {
                try { $insChk->execute([$nuevoId, $pt['tag'], $pt['valor']]); } catch (\PDOException $ex) {}
            }
            $creados[] = $nuevoId;
        }

        $sinSerie = 0;
        foreach ($creados as $n => $_) if (trim((string)($series[$n] ?? '')) === '') $sinSerie++;

        $msg = count($creados) . ' copia(s) creada(s). Falta asignarles su código QR';
        $msg .= $sinSerie ? ", y el número de serie de $sinSerie de ellas." : '.';

        return [
            'status'   => 'success',
            'ids'      => $creados,
            'reemitir' => !$abierta,
            'message'  => $msg,
        ];
    }

    /**
     * Marca la placa como ocupada en el banco y libera la anterior si se
     * sustituyó. El código NO tiene que existir de antemano: se captura libre y
     * aquí se da de alta. Sin esto el banco no se entera de las placas puestas
     * en una pieza y volvería a proponerlas como disponibles.
     */
    private function ocuparQr(string $nuevo, ?string $anterior = null): void {
        $nuevo    = trim($nuevo);
        $anterior = trim((string)$anterior);
        if ($anterior !== '' && $anterior !== $nuevo) {
            try {
                $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?")
                    ->execute([$anterior]);
            } catch (\Throwable $e) { error_log('[Arneses] liberar QR: ' . $e->getMessage()); }
        }
        if ($nuevo !== '' && function_exists('qrRegistrarUsado')) qrRegistrarUsado($this->pdo, $nuevo);
    }

    private function guardarFotos(int $itemId, int $sesionId, array $files): void {
        if (empty($files['fotos']) || empty($files['fotos']['tmp_name'])) return;
        $dir = UPLOAD_DIR . 'arneses/' . $sesionId . '/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);

        $nombres = (array)$files['fotos']['name'];
        $tmps    = (array)$files['fotos']['tmp_name'];
        $ins = $this->pdo->prepare("INSERT INTO arneses_fotos (item_id, url, orden) VALUES (?,?,?)");
        $n = 0;
        foreach ($tmps as $i => $tmp) {
            if ($n >= 6 || !$tmp || !is_uploaded_file($tmp)) continue;
            $ext = strtolower(pathinfo($nombres[$i] ?? '', PATHINFO_EXTENSION)) ?: 'jpg';
            if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp'], true)) continue;
            $n++;
            $destino = $dir . 'arn_' . $itemId . '_' . $n . '.' . $ext;
            $final = function_exists('comprimirImagen') ? comprimirImagen($tmp, $destino) : null;
            if (!$final) { if (!@move_uploaded_file($tmp, $destino)) continue; $final = basename($destino); }
            $ins->execute([$itemId, 'uploads/arneses/' . $sesionId . '/' . $final, $n]);
        }
    }

    /**
     * Un código QR solo puede pertenecer a un registro en todo el sistema, así
     * que se revisa el banco y todas las tablas que consumen QR. $excluirItem
     * permite reasignar el mismo QR a la pieza que ya lo tenía.
     */
    private function qrDisponible(string $qr, int $excluirItem = 0, int $excluirSesion = 0): bool {
        // Un expediente retornado por Certificaciones conserva su QR reservado.
        // Al volver a aprobarlo, ese mismo código sigue siendo suyo: no puede
        // tratarse como ocupado por otro registro.
        if ($excluirSesion > 0) {
            $s = $this->pdo->prepare("SELECT qr_codigo FROM arneses_sesiones WHERE id = ?");
            $s->execute([$excluirSesion]);
            if (trim((string)$s->fetchColumn()) === $qr) return true;
        }

        /* El banco dice "usada", pero eso sólo pesa si algún registro la trae
           de verdad. Una marca huérfana —de un registro que soltó su código
           sin devolverlo al banco— dejaba bloqueada una placa libre. */
        $r = $this->pdo->prepare("SELECT id FROM qr_codigos WHERE identificador = ? AND usado = 1");
        $r->execute([$qr]);
        if ($r->fetch()
            && !qrHuerfano($this->pdo, $qr, ['tabla' => 'arneses_items', 'id' => $excluirItem])) {
            return false;
        }

        foreach (['equipos', 'participantes_cursos', 'accesorios_sesiones', 'accesorios_izaje', 'arneses_sesiones'] as $tabla) {
            try {
                $r = $this->pdo->prepare("SELECT id FROM `$tabla` WHERE qr_codigo = ? LIMIT 1");
                $r->execute([$qr]);
                if ($r->fetch()) return false;
            } catch (\PDOException $e) { /* tabla aún no existe */ }
        }

        // Los QR adicionales de un equipo también son suyos: la validación
        // pública los resuelve a ese equipo. Sin esta consulta, la placa extra
        // de una grúa podía asignarse a un arnés y el código quedaba repetido.
        try {
            $r = $this->pdo->prepare("SELECT 1 FROM equipos_qr_extra WHERE qr = ? LIMIT 1");
            $r->execute([$qr]);
            if ($r->fetch()) return false;
        } catch (\PDOException $e) { /* la tabla aún no existe: no hay adicionales */ }

        $sql = "SELECT id FROM arneses_items WHERE qr_codigo = ?";
        $params = [$qr];
        if ($excluirItem > 0) { $sql .= " AND id != ?"; $params[] = $excluirItem; }
        $r = $this->pdo->prepare($sql);
        $r->execute($params);
        return !$r->fetch();
    }

    /**
     * Siguiente QR libre para sugerirlo en la captura. El equipo contra caídas
     * es equipo, así que va en la serie 4.
     */
    public function siguienteQr(): array {
        $r = $this->pdo->prepare(
            "SELECT identificador FROM qr_codigos
             WHERE usado = 0 AND identificador LIKE ? AND LENGTH(identificador) = 10
             ORDER BY CAST(identificador AS UNSIGNED) LIMIT 50"
        );
        $r->execute([QR_PREFIJO_EQUIPO . '%']);
        foreach ($r->fetchAll(PDO::FETCH_COLUMN) as $qr) {
            if ($this->qrDisponible((string)$qr)) return ['status' => 'success', 'qr' => $qr];
        }
        // Serie agotada en el banco: continuar la numeración.
        return ['status' => 'success', 'qr' => siguienteQrSerie($this->pdo, QR_PREFIJO_EQUIPO)];
    }

    private function fecha($v): ?string {
        $v = trim((string)$v);
        if ($v === '') return null;
        $t = strtotime(str_replace('/', '-', $v));
        return $t ? date('Y-m-d', $t) : null;
    }

    /**
     * Fecha de la inspección en Y-m-d, o null si no es una fecha real.
     *
     * Acepta AAAA-MM-DD y DD/MM/AAAA (también con guiones o puntos) y comprueba
     * que el día exista. La de la sesión no pasa por strtotime(): un texto que
     * no fuera fecha se guardaba como 1969-12-31 y salía así en el dictamen,
     * en la vigencia de cada pieza y en el año del folio.
     */
    private static function fechaInspeccion($v): ?string {
        $v = trim((string)$v);
        if ($v === '') return null;
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T][\d:.]*)?$/', $v, $m)) {
            [$anio, $mes, $dia] = [(int)$m[1], (int)$m[2], (int)$m[3]];
        } elseif (preg_match('#^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$#', $v, $m)) {
            [$dia, $mes, $anio] = [(int)$m[1], (int)$m[2], (int)$m[3]];
        } else {
            return null;
        }
        if ($anio < 1990 || $anio > 2999 || !checkdate($mes, $dia, $anio)) return null;
        return sprintf('%04d-%02d-%02d', $anio, $mes, $dia);
    }

    /**
     * Vigencia del certificado de una pieza: un año desde la fecha de la
     * INSPECCIÓN —no desde el día en que se captura, se corrige o se aprueba—,
     * recortada a la fecha de retiro si ésta cae antes. Es la misma regla con
     * que la validación pública calcula la vigencia cuando la pieza no la trae.
     */
    private static function vigenciaDe(?string $fechaInspeccion, ?string $retiro): string {
        $base = ($fechaInspeccion && strtotime($fechaInspeccion)) ? substr($fechaInspeccion, 0, 10) : date('Y-m-d');
        $vig  = date('Y-m-d', strtotime($base . ' +1 year'));
        if ($retiro && strtotime($retiro) && strtotime($retiro) < strtotime($vig)) $vig = $retiro;
        return $vig;
    }

    // ════════════════════════════════════════════════════════
    //  CONSULTA
    // ════════════════════════════════════════════════════════

    public function misSesiones(string $usuario): array {
        $s = $this->pdo->prepare("
            SELECT s.id, s.cliente, DATE_FORMAT(s.fecha,'%d/%m/%Y') AS fecha, s.control, s.estatus,
                   (SELECT COUNT(*) FROM arneses_items i WHERE i.sesion_id = s.id) AS total
            FROM arneses_sesiones s WHERE s.usuario = ?
            ORDER BY s.id DESC LIMIT 100
        ");
        $s->execute([$usuario]);
        return ['status' => 'success', 'sesiones' => $s->fetchAll(PDO::FETCH_ASSOC)];
    }

    public function listarSesiones(string $estatus = ''): array {
        $sql = "SELECT s.id, s.cliente, DATE_FORMAT(s.fecha,'%d/%m/%Y') AS fecha, s.direccion,
                       s.control, s.estatus, s.usuario, s.qr_codigo, s.dictamen_url,
                       s.dictamen_manual_url, s.correo, s.inspector_firma, s.inspector_usuario, s.motivo,
                       DATE_FORMAT(s.fecha_enviado,'%d/%m/%Y %H:%i') AS fecha_enviado,
                       (SELECT COUNT(*) FROM arneses_items i WHERE i.sesion_id = s.id) AS total,
                       (SELECT COUNT(*) FROM arneses_items i WHERE i.sesion_id = s.id AND i.resultado = 'APTO') AS aptos,
                       (SELECT COUNT(*) FROM arneses_items i WHERE i.sesion_id = s.id AND i.resultado = 'NO APTO') AS no_aptos
                FROM arneses_sesiones s";
        $params = [];
        if ($estatus !== '') { $sql .= " WHERE s.estatus = ?"; $params[] = $estatus; }
        $sql .= " ORDER BY s.id DESC LIMIT 300";
        $s = $this->pdo->prepare($sql);
        $s->execute($params);
        return ['status' => 'success', 'sesiones' => $s->fetchAll(PDO::FETCH_ASSOC)];
    }

    public function detalleSesion(int $id): array {
        $s = $this->pdo->prepare("
            SELECT s.*, DATE_FORMAT(s.fecha,'%d/%m/%Y') AS fecha_fmt
            FROM arneses_sesiones s WHERE s.id = ?
        ");
        $s->execute([$id]);
        $ses = $s->fetch(PDO::FETCH_ASSOC);
        if (!$ses) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        // Como debe imprimirse: mayúsculas con acento y la dirección con su formato.
        $ses['cliente'] = textoEstandar($ses['cliente'] ?? '');
        if (!empty($ses['direccion'])) $ses['direccion'] = direccionImprimible($ses['direccion']);

        $it = $this->pdo->prepare("
            SELECT i.*, COALESCE(t.nombre,'') AS tipo_nombre,
                   DATE_FORMAT(i.fecha_fabricacion,'%d/%m/%Y') AS fabricacion_fmt,
                   DATE_FORMAT(i.fecha_retiro,'%d/%m/%Y')      AS retiro_fmt,
                   DATE_FORMAT(i.vigencia,'%d/%m/%Y')          AS vigencia_fmt
            FROM arneses_items i
            LEFT JOIN arneses_tipos t ON t.id = i.tipo_id
            WHERE i.sesion_id = ? ORDER BY i.orden, i.id
        ");
        $it->execute([$id]);
        $items = $it->fetchAll(PDO::FETCH_ASSOC);

        if ($items) {
            $ids = array_column($items, 'id');
            $in  = implode(',', array_fill(0, count($ids), '?'));

            $ck = $this->pdo->prepare("
                SELECT c.item_id, c.tag, c.valor, COALESCE(d.descripcion, c.tag) AS descripcion
                FROM arneses_item_checklist c
                LEFT JOIN arneses_items i  ON i.id = c.item_id
                LEFT JOIN arneses_checklist d ON d.tipo_id = i.tipo_id AND d.tag = c.tag
                WHERE c.item_id IN ($in) ORDER BY d.orden
            ");
            $ck->execute($ids);
            $porItem = [];
            foreach ($ck->fetchAll(PDO::FETCH_ASSOC) as $r) $porItem[(int)$r['item_id']][] = $r;

            $ft = $this->pdo->prepare("SELECT item_id, url FROM arneses_fotos WHERE item_id IN ($in) ORDER BY orden");
            $ft->execute($ids);
            $fotosPorItem = [];
            foreach ($ft->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $fotosPorItem[(int)$r['item_id']][] = rtrim(SITE_URL, '/') . '/' . ltrim($r['url'], '/');
            }

            foreach ($items as &$i) {
                $i['id'] = (int)$i['id'];
                $i['checklist'] = $porItem[$i['id']] ?? [];
                $i['fotos']     = $fotosPorItem[$i['id']] ?? [];
            }
            unset($i);
        }

        $ses['id'] = (int)$ses['id'];
        return ['status' => 'success', 'sesion' => $ses, 'items' => $items];
    }

    // ════════════════════════════════════════════════════════
    //  CALIDAD
    // ════════════════════════════════════════════════════════

    /** Corrige los datos de una pieza (antes de aprobar). */
    public function editarItem(array $p): array {
        $id = (int)($p['id'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'Pieza no indicada.'];

        // La pieza como está, con la fecha y el estatus de su sesión: la
        // vigencia se cuenta desde la inspección y el aviso de reemitir depende
        // de si ya se emitió.
        $act = $this->pdo->prepare(
            "SELECT i.*, se.fecha AS sesion_fecha, se.estatus AS sesion_estatus
               FROM arneses_items i LEFT JOIN arneses_sesiones se ON se.id = i.sesion_id
              WHERE i.id = ?"
        );
        $act->execute([$id]);
        $actual = $act->fetch(PDO::FETCH_ASSOC);
        if (!$actual) return ['status' => 'error', 'message' => 'Pieza no encontrada.'];

        $campos = [];
        $vals   = [];
        foreach (['id_arnes','marca','modelo','serie','talla','norma','longitud'] as $c) {
            if (!array_key_exists($c, $p)) continue;
            $campos[] = "$c = ?";
            // La norma es una clave ("EN 361:2002"): sólo mayúsculas, sin quitarle nada.
            $vals[] = ($c === 'norma' ? mb_strtoupper(trim((string)$p[$c]), 'UTF-8') : textoEstandar($p[$c])) ?: null;
        }
        if (array_key_exists('observaciones', $p)) { $campos[] = "observaciones = ?"; $vals[] = trim((string)$p['observaciones']) ?: null; }
        if (array_key_exists('tipo_id', $p) && (int)$p['tipo_id']) { $campos[] = "tipo_id = ?"; $vals[] = (int)$p['tipo_id']; }
        $resultadoNuevo = (string)$actual['resultado'];
        $resultadoPedido = false;
        if (array_key_exists('resultado', $p)) {
            $r = strtoupper(trim((string)$p['resultado']));
            // Vacío deja el que tenía; algo que no es uno de los tres se avisa
            // en vez de ignorarlo en silencio.
            if ($r !== '' && !in_array($r, self::RESULTADOS, true)) {
                return ['status' => 'error', 'message' => 'Resultado no válido: usa APTO, CONDICIONADO o NO APTO.'];
            }
            if ($r !== '') { $resultadoNuevo = $r; $resultadoPedido = true; }
        }
        // La lista de verificación que va a quedar: la que llega o, si no
        // llega, la guardada. Con un punto no conforme la pieza no queda APTA
        // (misma regla que al capturarla).
        $valoresChk = null;
        if (array_key_exists('checklist', $p)) {
            $raw = $p['checklist'];
            $valoresChk = is_string($raw) ? json_decode($raw, true) : (is_array($raw) ? $raw : []);
            if (!is_array($valoresChk)) $valoresChk = null;
        }
        $forzadoNoApto = false;
        if ($resultadoNuevo === 'APTO' && ($resultadoPedido || $valoresChk !== null)) {
            if ($valoresChk !== null) {
                $hayNc = self::hayNoConforme($valoresChk);
            } else {
                $nc = $this->pdo->prepare("SELECT COUNT(*) FROM arneses_item_checklist WHERE item_id = ? AND valor = 'NC'");
                $nc->execute([$id]);
                $hayNc = (int)$nc->fetchColumn() > 0;
            }
            if ($hayNc) { $resultadoNuevo = 'NO APTO'; $forzadoNoApto = true; }
        }
        if ($resultadoPedido || $forzadoNoApto) { $campos[] = "resultado = ?"; $vals[] = $resultadoNuevo; }
        // Fechas. Si cambia la fabricación y no se indica un retiro explícito, se
        // recalcula igual que al capturar: los cinco años de vida útil del equipo
        // textil, y la vigencia recortada si el retiro cae antes. Sin esto, una
        // pieza clonada conservaba el retiro de la original al corregirle la
        // fecha de fabricación.
        $fabNueva = array_key_exists('fecha_fabricacion', $p) ? $this->fecha($p['fecha_fabricacion']) : null;
        $retExpl  = array_key_exists('fecha_retiro', $p) ? $this->fecha($p['fecha_retiro']) : null;

        if (array_key_exists('fecha_fabricacion', $p)) { $campos[] = "fecha_fabricacion = ?"; $vals[] = $fabNueva; }

        $retFinal = $retExpl;
        if ($retFinal === null && $fabNueva && !array_key_exists('fecha_retiro', $p)) {
            $retFinal = date('Y-m-d', strtotime($fabNueva . ' +5 years'));
        }
        if (array_key_exists('fecha_retiro', $p) || $retFinal !== null) {
            $campos[] = "fecha_retiro = ?"; $vals[] = $retFinal;
        }

        if (array_key_exists('vigencia', $p)) {
            $campos[] = "vigencia = ?"; $vals[] = $this->fecha($p['vigencia']);
        } elseif ($retFinal !== null || array_key_exists('fecha_retiro', $p)) {
            // Desde la fecha de la inspección, no desde hoy: corregir el retiro
            // de una pieza meses después le alargaba la vigencia un año entero.
            // Si el retiro se borra, la vigencia vuelve al año completo.
            $campos[] = "vigencia = ?"; $vals[] = self::vigenciaDe($actual['sesion_fecha'] ?? null, $retFinal);
        }
        if (array_key_exists('qr_codigo', $p)) {
            $q = trim((string)$p['qr_codigo']);
            if ($q !== '' && !qrEsDeSerie($q, QR_PREFIJO_EQUIPO)) {
                return ['status' => 'error', 'message' =>
                    'Los códigos QR de equipo empiezan con ' . QR_PREFIJO_EQUIPO . '. El código indicado no pertenece a esa serie.'];
            }
            if ($q !== '' && !$this->qrDisponible($q, $id)) {
                return ['status' => 'error',
                    'message' => avisoQrOcupado($this->pdo, $q, ['tabla' => 'arneses_items', 'id' => $id])];
            }
            $campos[] = "qr_codigo = ?"; $vals[] = $q ?: null;
            $qrPrevio = $this->pdo->prepare("SELECT qr_codigo FROM arneses_items WHERE id = ?");
            $qrPrevio->execute([$id]);
            $this->ocuparQr($q, (string)($qrPrevio->fetchColumn() ?: ''));
        }
        // Una pieza NO APTA no conserva el certificado de una emisión anterior:
        // se retira del portal con el cambio, no hasta que alguien reemita.
        $retirarCert = $resultadoNuevo === 'NO APTO' && trim((string)($actual['cert_url'] ?? '')) !== '';
        if ($retirarCert) $campos[] = "cert_url = NULL";

        if ($campos) {
            $vals[] = $id;
            $this->pdo->prepare("UPDATE arneses_items SET " . implode(', ', $campos) . " WHERE id = ?")->execute($vals);
        }

        // Checklist: llega como JSON {"TAG":"C"|"NC"|"NA"}, igual que al
        // capturar. Se reemplaza completo porque al cambiar el tipo de equipo
        // los puntos anteriores ya no corresponden a los del tipo nuevo.
        if (array_key_exists('checklist', $p)) {
            $valores = $valoresChk;
            if (is_array($valores)) {
                $this->pdo->prepare("DELETE FROM arneses_item_checklist WHERE item_id = ?")->execute([$id]);
                $ins = $this->pdo->prepare("INSERT INTO arneses_item_checklist (item_id, tag, valor) VALUES (?,?,?)");
                foreach ($valores as $tag => $val) {
                    $val = strtoupper((string)$val);
                    if (!in_array($val, ['C', 'NC', 'NA'], true)) continue;
                    $tagLimpio = strtoupper(preg_replace('/[^A-Za-z0-9_]/', '', (string)$tag));
                    if ($tagLimpio === '') continue;
                    try { $ins->execute([$id, $tagLimpio, $val]); } catch (\PDOException $e) { /* duplicado */ }
                }
            }
            $campos[] = 'checklist';
        }

        if (!$campos) return ['status' => 'success', 'message' => 'Sin cambios.'];
        $msg = 'Pieza actualizada.';
        if ($forzadoNoApto) {
            $msg .= ' Quedó NO APTO: su lista de verificación tiene puntos no conformes.';
        }
        if ($retirarCert) {
            $msg .= ' Se retiró su certificado del portal del cliente: una pieza NO APTA no se certifica.';
        }
        // El dictamen ya emitido cuenta aptos y no aptos: con otro resultado
        // hay que volver a emitir.
        $reemitir = ($actual['sesion_estatus'] ?? '') === 'EMITIDO' && $resultadoNuevo !== (string)$actual['resultado'];
        if ($reemitir) {
            $msg .= ' La inspección ya está emitida: pide a Certificaciones que vuelva a emitir los documentos.';
        }
        return ['status' => 'success', 'message' => $msg, 'resultado' => $resultadoNuevo,
                'reemitir' => $reemitir, 'cert_retirado' => $retirarCert];
    }

    /**
     * Aprueba la sesión: asigna el folio y el QR de la sesión, y verifica que
     * cada pieza tenga su QR (porque cada una lleva certificado propio).
     */
    public function aprobarSesion(array $p, string $usuario): array {
        $id = (int)($p['id'] ?? 0);
        $qr = trim((string)($p['qr'] ?? ''));
        if (!$id) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $s = $this->pdo->prepare("SELECT * FROM arneses_sesiones WHERE id = ?");
        $s->execute([$id]);
        $ses = $s->fetch(PDO::FETCH_ASSOC);
        if (!$ses) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        // Si no se indica código pero el expediente ya tiene uno reservado
        // (caso de un retorno de Certificaciones), se conserva el mismo.
        if ($qr === '') $qr = trim((string)($ses['qr_codigo'] ?? ''));
        if ($qr === '') return ['status' => 'error', 'message' => 'Indica el código QR de la sesión.'];
        // RETORNADO entra aquí igual que en grúas: Certificaciones lo regresó a
        // Calidad, conserva su QR y vuelve a ser aprobable sin recapturar.
        if (!in_array($ses['estatus'], ['PENDIENTE', 'DEVUELTO', 'RETORNADO', ''], true)) {
            return ['status' => 'error', 'message' => 'Esta sesión ya fue aprobada.'];
        }

        $n = (int)$this->pdo->query("SELECT COUNT(*) FROM arneses_items WHERE sesion_id = " . $id)->fetchColumn();
        if ($n === 0) return ['status' => 'error', 'message' => 'La sesión no tiene piezas inspeccionadas.'];

        // Cada pieza necesita QR propio: de ahí cuelga su certificado individual
        $sin = (int)$this->pdo->query(
            "SELECT COUNT(*) FROM arneses_items WHERE sesion_id = " . $id . " AND (qr_codigo IS NULL OR qr_codigo = '')"
        )->fetchColumn();
        if ($sin > 0) {
            return ['status' => 'error', 'message' => "Faltan códigos QR: $sin pieza(s) sin QR asignado. Cada pieza lleva su propio certificado."];
        }

        if (!qrEsDeSerie($qr, QR_PREFIJO_EQUIPO)) {
            return ['status' => 'error', 'message' =>
                'Los códigos QR de equipo empiezan con ' . QR_PREFIJO_EQUIPO . '. El código indicado no pertenece a esa serie.'];
        }
        $avisoSustitucion = '';
        if (!$this->qrDisponible($qr, 0, $id)) {
            $excepto = ['tabla' => 'arneses_sesiones', 'id' => $id];
            if (!empty($p['sustituir_personal'])) {
                $sus = sustituirQrDePersonal($this->pdo, $qr, $usuario);
                if (!$sus['ok']) return ['status' => 'error', 'message' => $sus['message']];
                $avisoSustitucion = ' ' . $sus['message'];
            } else {
                return respuestaQrOcupado($this->pdo, $qr, $excepto);
            }
        }

        $control = $ses['control'] ?: generarControl($this->pdo, $ses['cliente']);
        $this->pdo->prepare(
            "UPDATE arneses_sesiones SET estatus='APROBADO_CALIDAD', qr_codigo=?, control=?, motivo=NULL WHERE id=?"
        )->execute([$qr, $control, $id]);

        if (function_exists('qrRegistrarUsado')) qrRegistrarUsado($this->pdo, $qr, null);
        $this->historial($usuario, $id, $ses['estatus'], 'APROBADO_CALIDAD');

        return ['status' => 'success', 'message' => 'Sesión aprobada y enviada a Certificaciones.', 'control' => $control];
    }

    public function devolverSesion(array $p, string $usuario): array {
        $id     = (int)($p['id'] ?? 0);
        $motivo = trim((string)($p['motivo'] ?? ''));
        if (!$id) return ['status' => 'error', 'message' => 'Sesión no indicada.'];
        $ant = $this->pdo->prepare("SELECT estatus FROM arneses_sesiones WHERE id = ?");
        $ant->execute([$id]);
        $anterior = $ant->fetchColumn();
        if ($anterior === false) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        $anterior = (string)$anterior;
        // Sólo lo que está en manos de Calidad vuelve al inspector. Una
        // inspección ya aprobada o emitida salía de la bandeja de
        // Certificaciones sin que nadie la retornara.
        if (!in_array($anterior, ['PENDIENTE', 'DEVUELTO', 'RETORNADO', ''], true)) {
            return ['status' => 'error', 'message' =>
                'La inspección está en ' . $anterior . ' y no puede devolverse al inspector. '
              . 'Si ya está en Certificaciones, primero debe retornarse a Calidad.'];
        }
        $this->pdo->prepare("UPDATE arneses_sesiones SET estatus='DEVUELTO', motivo=? WHERE id=?")
            ->execute([$motivo ?: null, $id]);
        $this->historial($usuario, $id, $anterior, 'DEVUELTO');
        return ['status' => 'success', 'message' => 'Sesión devuelta para corrección.'];
    }

    /**
     * Certificaciones regresa el expediente a Calidad. Equivale a
     * `rechazarACertificacion` en grúas: borra los documentos emitidos para que
     * no queden visibles en el portal del cliente, pero CONSERVA el QR
     * reservado, de modo que al re-aprobar aparece precargado.
     */
    public function retornarSesion(array $p, string $usuario): array {
        $id     = (int)($p['id'] ?? 0);
        $motivo = trim((string)($p['motivo'] ?? ''));
        if (!$id) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $s = $this->pdo->prepare("SELECT estatus FROM arneses_sesiones WHERE id = ?");
        $s->execute([$id]);
        $anterior = $s->fetchColumn();
        if ($anterior === false) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        // Sólo se retorna lo que está en Certificaciones (aprobado o emitido).
        if (!in_array((string)$anterior, self::EMITIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La inspección está en ' . ($anterior ?: 'PENDIENTE') . ': sólo se retorna a Calidad una inspección aprobada o emitida.'];
        }

        // Los documentos NO se borran ni se despublica el expediente: el cliente
        // conserva en su portal lo que ya recibió mientras Calidad corrige, y se
        // sustituirán solos cuando Certificaciones vuelva a emitir.
        $this->pdo->prepare(
            "UPDATE arneses_sesiones SET estatus='RETORNADO', motivo=? WHERE id=?"
        )->execute([$motivo ?: null, $id]);

        $this->historial($usuario, $id, (string)$anterior, 'RETORNADO');
        return ['status' => 'success', 'message' => 'Expediente retornado a Calidad.'];
    }

    /**
     * Calidad corrige el encabezado de la sesión: cliente, fecha, lugar, correo
     * de envío e inspector que firma (mismo criterio que en grúas, donde Calidad
     * puede cambiar el inspector firmante de cada reporte).
     */
    public function guardarDatosSesion(array $p, string $usuario): array {
        $id = (int)($p['id'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $mapa = [
            'cliente'         => fn($v) => textoEstandar($v) ?: null,
            'direccion'       => fn($v) => formatoDireccion($v) ?: null,
            'correo'          => fn($v) => trim((string)$v) ?: null,
            'inspector_firma' => fn($v) => trim((string)$v) ?: null,
            'inspector_usuario' => fn($v) => trim((string)$v) ?: null,
            'fecha'           => fn($v) => self::fechaInspeccion($v),
        ];

        $act = $this->pdo->prepare("SELECT * FROM arneses_sesiones WHERE id = ?");
        $act->execute([$id]);
        $actual = $act->fetch(PDO::FETCH_ASSOC);
        if (!$actual) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        // El cliente no admite vacío (la columna lo rechazaba con un 500). Una
        // fecha que no existe se rechaza con su motivo; vacía se deja como
        // estaba, en vez de borrar la fecha de la inspección.
        if (array_key_exists('cliente', $p) && textoEstandar($p['cliente'] ?? '') === '') {
            return ['status' => 'error', 'message' => 'El cliente no puede quedar vacío.'];
        }
        if (array_key_exists('fecha', $p)) {
            $fRaw = trim((string)$p['fecha']);
            if ($fRaw === '') unset($p['fecha']);
            elseif (self::fechaInspeccion($fRaw) === null) {
                return ['status' => 'error', 'message' => "La fecha «{$fRaw}» no es válida. Usa dd/mm/aaaa."];
            }
        }

        $campos = []; $vals = [];
        foreach ($mapa as $campo => $norm) {
            if (!array_key_exists($campo, $p)) continue;
            $campos[] = "$campo = ?";
            $vals[]   = $norm($p[$campo]);
        }
        if (!$campos) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $correo = trim((string)($p['correo'] ?? ''));
        if ($correo !== '') {
            foreach (array_filter(array_map('trim', explode(',', $correo))) as $addr) {
                if (!filter_var($addr, FILTER_VALIDATE_EMAIL)) {
                    return ['status' => 'error', 'message' => "Correo inválido: $addr"];
                }
            }
        }

        // Cliente corregido: si la sesión ya tiene folio, cambia con él (ver
        // folioConCliente). Sin esto seguía en el portal del cliente anterior.
        /* Una empresa que no está en el catálogo no se da de alta sin
           preguntar (igual que en equipos, Calidad::actualizarCalidad): casi
           siempre es la misma empresa mal escrita, y darla de alta le cambia
           el número de cliente al folio y saca la inspección —con su dictamen
           y sus certificados— del portal de la empresa. Se contesta
           'confirmar' sin guardar nada; calidad.html pregunta y reenvía con
           confirmar_cliente_nuevo. */
        $altaAutorizada = !empty($p['confirmar_cliente_nuevo']);
        $controlNuevo = null;
        if (array_key_exists('cliente', $p)) {
            $clienteNuevo = textoEstandar($p['cliente']);
            // Los dos lados normalizados: un nombre guardado antes de normalizar
            // («&», comillas, guiones tipográficos) no cuenta como cambio si
            // Calidad guarda el formulario sin tocar el cliente.
            if (textoEstandar((string)$actual['cliente']) !== $clienteNuevo) {
                $faltaAlta = false;
                $controlNuevo = $this->folioConCliente((string)($actual['control'] ?? ''), $clienteNuevo,
                                                       $altaAutorizada, $faltaAlta);
                if ($faltaAlta) return $this->respuestaConfirmarAlta($actual, $clienteNuevo);
                if ($controlNuevo !== null) { $campos[] = 'control = ?'; $vals[] = $controlNuevo; }
            }
        }
        $fechaNueva = array_key_exists('fecha', $p) ? self::fechaInspeccion($p['fecha']) : null;

        $vals[] = $id;
        $this->pdo->prepare("UPDATE arneses_sesiones SET " . implode(', ', $campos) . " WHERE id = ?")->execute($vals);
        $this->historial($usuario, $id, null, 'datos actualizados');

        // La vigencia de cada pieza se cuenta desde la inspección: si la fecha
        // cambió, se recalcula (recortada a su retiro, como al capturarla).
        if ($fechaNueva !== null && $fechaNueva !== substr((string)($actual['fecha'] ?? ''), 0, 10)) {
            try {
                $its = $this->pdo->prepare("SELECT id, fecha_retiro FROM arneses_items WHERE sesion_id = ?");
                $its->execute([$id]);
                $upd = $this->pdo->prepare("UPDATE arneses_items SET vigencia = ? WHERE id = ?");
                foreach ($its->fetchAll(PDO::FETCH_ASSOC) as $it) {
                    $upd->execute([self::vigenciaDe($fechaNueva, $it['fecha_retiro'] ?: null), (int)$it['id']]);
                }
            } catch (\Throwable $e) {
                error_log('[Arneses] vigencia tras cambio de fecha: ' . $e->getMessage());
            }
        }

        $msg = 'Datos de la inspección actualizados.';
        $reemitir = false;
        if ($controlNuevo !== null) {
            if (function_exists('registrarHistorial')) {
                try {
                    registrarHistorial($this->pdo, $usuario, null, "arnes#$id.control",
                                       (string)$actual['control'], $controlNuevo);
                } catch (\Throwable $e) { error_log('[Arneses] historial folio: ' . $e->getMessage()); }
            }
            $msg .= ' El folio pasó de ' . $actual['control'] . ' a ' . $controlNuevo
                  . ' porque cambió el cliente: la inspección ya aparece en el portal del cliente correcto.';
            $reemitir = ($actual['estatus'] ?? '') === 'EMITIDO' || trim((string)($actual['dictamen_url'] ?? '')) !== '';
            if ($reemitir) {
                $msg .= ' Los documentos ya emitidos llevan el cliente y el folio anteriores: hay que volver a emitirlos.';
            }
        }
        return ['status' => 'success', 'message' => $msg,
                'control' => $controlNuevo ?? ($actual['control'] ?? null), 'reemitir' => $reemitir];
    }

    /**
     * El folio que corresponde a la sesión con el cliente corregido.
     *
     * El folio es «número de cliente – consecutivo», y el portal de cada
     * cliente lista las inspecciones por ese primer número: corregir el nombre
     * sin tocar el folio dejaba la inspección —con su dictamen y sus
     * certificados— en el portal del cliente equivocado. Se conserva el
     * consecutivo y sólo cambia la parte del cliente. Si el cliente no está en
     * el catálogo (ni con el nombre exacto ni con su texto estándar) se da de
     * alta igual que al aprobar (el consecutivo que aparta generarControl no
     * se usa y vuelve a quedar libre).
     *
     * No cambia si es el mismo cliente escrito de otra forma: el nombre que
     * tiene en el catálogo el número que ya lleva el folio, pasado a texto
     * estándar, es el cliente nuevo («Grúas & Co» → «GRUAS Y CO»). Mismo
     * criterio que folioConCliente en Calidad.
     *
     * El consecutivo no siempre fue único (el cálculo no contaba las
     * inspecciones de arneses y dos aprobaciones seguidas lo repetían): si el
     * folio que resulta ya lo lleva otro registro, las dos inspecciones se
     * mezclarían en todo lo que busca por folio —portal, huella, envíos—, así
     * que entonces se da un folio completo nuevo, como al aprobar.
     *
     * Con $permitirAlta = false no da de alta al cliente que no está en el
     * catálogo: deja $faltaAlta = true y devuelve null (ver
     * respuestaConfirmarAlta). Lo deja igual cuando la inspección todavía no
     * tiene folio, porque el alta llegaría al aprobarla.
     *
     * @return string|null El folio nuevo, o null si no hay nada que cambiar
     *                     (por ejemplo, la sesión todavía no tiene folio).
     */
    private function folioConCliente(string $control, string $cliente,
                                     bool $permitirAlta = true, bool &$faltaAlta = false): ?string {
        $faltaAlta = false;
        $control = trim($control);
        $cliente = textoEstandar($cliente);   // ya viene así; pasarlo dos veces no lo cambia
        if ($cliente === '') return null;
        if ($control === '') {
            /* Sin folio todavía no hay número que mover, pero el que le toque
               al aprobar saldrá de este nombre (generarControl): una empresa
               que no está en el catálogo se daría de alta entonces, sin
               preguntar, con otro número, y el dictamen y los certificados
               irían al portal de ese duplicado. Se pide confirmarlo ahora,
               igual que cuando ya hay folio; el alta la sigue haciendo la
               aprobación. */
            if (!$permitirAlta && $this->prefijoDeCatalogo($cliente) === '') $faltaAlta = true;
            return null;
        }
        if (!preg_match('/^(\d+)-(.+)$/', $control, $m)) return null;   // folio antiguo sin número de cliente: se conserva

        // El número que ya lleva el folio es de esta misma empresa, escrita en
        // el catálogo con «&», acentos o comillas: el folio ya es el correcto.
        $numActual = ltrim($m[1], '0');
        if ($numActual !== '') {
            $st = $this->pdo->prepare("SELECT nombre_cliente FROM clientes WHERE primera_parte IN (?, ?)");
            $st->execute([$m[1], $numActual]);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $nombre) {
                if (textoEstandar($nombre) === $cliente) return null;
            }
        }

        // La misma búsqueda que generarControl, para dar con el número que
        // tendría una inspección nueva de ese cliente (ver prefijoDeCatalogo).
        $pref = $this->prefijoDeCatalogo($cliente);
        if ($pref === '') {
            // Sin autorización no se da de alta: quien llama pide confirmarlo.
            if (!$permitirAlta) { $faltaAlta = true; return null; }
            $pref = (string)strstr(generarControl($this->pdo, $cliente), '-', true);
        }
        if ($pref === '' || !ctype_digit($pref)) return null;
        $pref  = str_pad($pref, 5, '0', STR_PAD_LEFT);
        $nuevo = $pref . '-' . $m[2];
        if ($nuevo === $control) return null;
        if ($this->controlEnUso($nuevo)) {
            // Consecutivo nuevo con el número ya encontrado, que es lo que
            // devuelve generarControl para un cliente del catálogo. Llamarla
            // aquí volvía a buscar sólo el nombre exacto y, con la empresa
            // hallada por su texto estándar, daba de alta el duplicado.
            $otro = $pref . '-' . consecutivoControl($this->pdo);
            return $otro !== $control ? $otro : null;
        }
        return $nuevo;
    }

    /**
     * El número de cliente que el catálogo ya tiene para ese nombre, o '' si
     * no está. La misma búsqueda que generarControl: primero el nombre exacto
     * (sin distinguir mayúsculas) y luego el texto estándar. Una empresa del
     * catálogo con «&», acentos o comillas en el nombre no coincide con su
     * texto estándar, que es lo que guarda la inspección («GRÚAS & CO» →
     * «GRUAS Y CO»): sin la segunda búsqueda se tomaba por empresa nueva y
     * se daba de alta otra vez con otro número.
     */
    private function prefijoDeCatalogo(string $cliente): string {
        $cliente = textoEstandar($cliente);
        if ($cliente === '') return '';
        $st = $this->pdo->prepare(
            "SELECT primera_parte FROM clientes WHERE UPPER(TRIM(nombre_cliente)) = UPPER(TRIM(?)) ORDER BY id LIMIT 1"
        );
        $st->execute([$cliente]);
        $pref = trim((string)($st->fetchColumn() ?: ''));
        if ($pref !== '') return $pref;
        foreach ($this->pdo->query("SELECT nombre_cliente, primera_parte FROM clientes ORDER BY id")
                           ->fetchAll(PDO::FETCH_ASSOC) as $c) {
            if (trim((string)$c['primera_parte']) !== '' && textoEstandar((string)$c['nombre_cliente']) === $cliente) {
                return trim((string)$c['primera_parte']);
            }
        }
        return '';
    }

    /**
     * La respuesta cuando corregir el cliente obligaría a dar de alta una
     * empresa nueva: no se guardó nada, y se dice qué pasaría para que Calidad
     * decida (calidad.html lo pregunta y, si acepta, reenvía lo mismo con
     * confirmar_cliente_nuevo). Mismo texto que en equipos
     * (Calidad::respuestaConfirmarAlta). Se nombra el portal del que saldría
     * la inspección: el de la empresa que hoy tiene el número del folio.
     */
    private function respuestaConfirmarAlta(array $row, string $clienteNuevo): array {
        $control = trim((string)($row['control'] ?? ''));
        $portal  = trim((string)($row['cliente'] ?? ''));
        if (preg_match('/^(\d+)-/', $control, $m)) {
            try {
                $st = $this->pdo->prepare("SELECT nombre_cliente FROM clientes WHERE primera_parte IN (?, ?) ORDER BY id LIMIT 1");
                $st->execute([$m[1], ltrim($m[1], '0')]);
                $enCatalogo = trim((string)($st->fetchColumn() ?: ''));
                if ($enCatalogo !== '') $portal = $enCatalogo;
            } catch (\Throwable $e) { /* se nombra el cliente capturado */ }
        }
        $nuevo = textoEstandar($clienteNuevo);
        if ($control === '') {
            /* Todavía sin folio: el alta llegaría al aprobar. El portal que se
               nombra es el de la empresa capturada hoy, si está en el catálogo. */
            $portal = '';
            try {
                $pref = $this->prefijoDeCatalogo((string)($row['cliente'] ?? ''));
                if ($pref !== '') {
                    $st = $this->pdo->prepare("SELECT nombre_cliente FROM clientes WHERE primera_parte IN (?, ?) ORDER BY id LIMIT 1");
                    $st->execute([$pref, ltrim($pref, '0')]);
                    $portal = trim((string)($st->fetchColumn() ?: ''));
                }
            } catch (\Throwable $e) { /* sin nombre de portal */ }
            return ['status' => 'confirmar', 'cliente_nuevo' => $nuevo,
                'message' => "No se guardó nada todavía. «{$nuevo}» no está en el catálogo de clientes: si continúas, "
                           . 'al aprobar la inspección se dará de alta como cliente nuevo con su propio número'
                           . ($portal !== '' ? " y la inspección (con sus documentos) no se verá en el portal de «{$portal}»" : '')
                           . '. Si es una empresa del catálogo con el nombre mal escrito, cancela y elígela en el buscador de clientes.'];
        }
        return ['status' => 'confirmar', 'cliente_nuevo' => $nuevo,
            'message' => "No se guardó nada todavía. «{$nuevo}» no está en el catálogo de clientes: si continúas, "
                       . 'se dará de alta como cliente nuevo con otro número, el folio ' . ($control !== '' ? "{$control} " : '')
                       . 'cambiará de número de cliente y la inspección (con sus documentos) dejará de verse en el portal de '
                       . ($portal !== '' ? "«{$portal}»" : 'la empresa actual') . '. Si es la misma empresa con el nombre '
                       . 'mal escrito, cancela y elígela en el buscador de clientes.'];
    }

    /**
     * ¿Algún registro (equipo, sesión de accesorios o de arneses, curso, PND)
     * lleva ya ese folio? Son las mismas tablas de las que sale el
     * consecutivo (consecutivoControl).
     */
    private function controlEnUso(string $control): bool {
        foreach (['equipos', 'accesorios_sesiones', 'arneses_sesiones', 'participantes_cursos', 'pnd_inspecciones'] as $tabla) {
            try {
                $st = $this->pdo->prepare("SELECT 1 FROM `$tabla` WHERE control = ? LIMIT 1");
                $st->execute([$control]);
                if ($st->fetchColumn() !== false) return true;
            } catch (\Throwable $e) { /* tabla de un módulo que aún no existe en esta división */ }
        }
        return false;
    }

    /**
     * Anota el cambio en historial_general. `equipo_id` queda en NULL porque esa
     * columna referencia la tabla `equipos` (grúas) y un id de sesión de arneses
     * apuntaría a un equipo ajeno; la referencia va en el nombre del campo.
     */
    private function historial(string $usuario, int $sesionId, ?string $anterior, ?string $nuevo): void {
        if (!function_exists('registrarHistorial')) return;
        try {
            registrarHistorial($this->pdo, $usuario, null, "arnes#$sesionId.estatus", $anterior ?: null, $nuevo);
        } catch (\Throwable $e) {
            error_log('[Arneses] historial: ' . $e->getMessage());
        }
    }

    // ════════════════════════════════════════════════════════
    //  DOCUMENTOS
    // ════════════════════════════════════════════════════════

    /** HTML → PDF con mPDF, guardado en uploads/reportes/. */
    private function htmlToPdf(string $html, string $folio, string $sufijo, string $pieDoc = ''): string {
        if (!class_exists('\\Mpdf\\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\Mpdf\\Mpdf')) throw new \RuntimeException('mPDF no disponible.');

        $dir = UPLOAD_DIR . 'reportes/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);

        $mpdf = new \Mpdf\Mpdf([
            'mode' => 'utf-8', 'format' => 'A4',
            'margin_left' => 13, 'margin_right' => 13, 'margin_top' => 12, 'margin_bottom' => 16,
            'margin_footer' => 7,
            'default_font' => 'dejavusans',
            'tempDir' => sys_get_temp_dir() . '/mpdf',
        ]);
        $mpdf->SetBasePath(__DIR__ . '/../');

        // Pie con folio y paginación en todas las hojas: un documento de varias
        // páginas necesita que cada hoja se pueda identificar por sí sola.
        if ($pieDoc !== '') {
            $mpdf->SetHTMLFooter(
                '<table width="100%" style="border-top:1px solid #dde5f0;font-size:6.8pt;color:#7a8494;padding-top:3px">
                   <tr>
                     <td width="60%">' . $pieDoc . '</td>
                     <td width="40%" style="text-align:right">Página {PAGENO} de {nbpg}</td>
                   </tr>
                 </table>'
            );
        }

        $prev = (int)ini_get('pcre.backtrack_limit');
        ini_set('pcre.backtrack_limit', 10000000);
        $mpdf->WriteHTML($html);
        ini_set('pcre.backtrack_limit', $prev);
        // La contraseña de propietario sale de la configuración del servidor
        // (clavePropietarioPdf), no del código publicado en el repositorio.
        $mpdf->SetProtection(['print'], '', clavePropietarioPdf());

        $nombre = $sufijo . '_AVBA_' . preg_replace('/[^A-Za-z0-9._-]/', '', $folio) . '_' . date('Ymd_His') . '.pdf';
        $mpdf->Output($dir . $nombre, 'F');   // mPDF: (nombre, destino)
        if (!is_file($dir . $nombre)) {
            throw new \RuntimeException('El PDF no se pudo guardar en el servidor (revisa permisos de uploads/reportes).');
        }
        return 'uploads/reportes/' . $nombre;
    }

    private function esc($v): string {
        return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    }

    /**
     * Rellena la plantilla diseñada del certificado (la misma familia que la de
     * equipos, registrada en config/plantillas.php) sustituyendo sus marcadores.
     * Los marcadores que la plantilla traiga y no se pasen quedan vacíos, para
     * que no salgan impresos en el documento.
     */
    private function renderPlantillaCert(array $campos, string $qrB64): string {
        $registros = require __DIR__ . '/../config/plantillas.php';
        $archivo   = $registros['arneses']['archivo'] ?? 'certificado_arneses_preview.html';
        $ruta      = __DIR__ . '/../' . $archivo;
        if (!is_file($ruta)) {
            throw new \RuntimeException('No se encontró la plantilla del certificado: ' . $archivo);
        }

        $html = file_get_contents($ruta);

        $mapa = ['{qr_imagen}' => $qrB64];
        foreach ($campos as $clave => $valor) {
            $mapa['{' . $clave . '}'] = $this->esc($valor === '' || $valor === null ? '—' : $valor);
        }
        // El año del folio es el de la inspección (no el del día de emisión):
        // un certificado reemitido después conserva su folio.
        $mapa['{folio}']           = $this->esc(formatoFolio((string)($campos['folio'] ?? ''),
                                                             $campos['fecha_inspeccion'] ?? null));
        $mapa['{no_acreditacion}'] = $this->esc(numeroAcreditacion());
        $mapa['{anexo_acreditacion}'] = $this->esc(textoAnexoAcreditacion());
        $mapa['{anexo_clausula}'] = $this->esc(textoAnexoClausula());

        $html = str_replace(array_keys($mapa), array_values($mapa), $html);
        // Cualquier marcador sobrante de la plantilla se limpia.
        return preg_replace('/\{[a-z_]+\}/', '', $html);
    }

    /**
     * Imagen de firma del inspector que ampara el documento. Se busca por cuenta
     * de usuario; si el expediente es anterior a que se guardara la cuenta, se
     * intenta por nombre. Devuelve '' si no hay firma registrada, y entonces el
     * documento sale sólo con la línea y el nombre.
     */
    /* El tratamiento de la firma vive en FirmaInspector: lo comparten arneses y
       accesorios, y tenerlo en un solo sitio evita que el arreglo del recuadro
       negro se aplique en un módulo y se olvide en el otro. */
    private function firmaDe(string $usuario, string $nombre): string {
        return FirmaInspector::rutaDe($this->pdo, $usuario, $nombre);
    }

    private function firmaProcesada(string $firmaRel): string {
        return FirmaInspector::procesada($firmaRel);
    }

    private function aplanarSobreBlanco(string $rel): string {
        return FirmaInspector::aplanada($rel);
    }

    /**
     * Barra del índice de conformidad.
     *
     * Se dibuja con una tabla y celdas CON contenido: mPDF no pinta el fondo de
     * un div vacío ni respeta su altura, y una celda de ancho 0% igual reserva
     * espacio, por lo que al 100% la barra se quedaba corta. Por eso la celda
     * del resto sólo se emite cuando falta algo por cubrir.
     */
    private function barraConformidad(int $pct): string {
        $pct  = max(0, min(100, $pct));
        $alto = 'font-size:1pt;line-height:9px';
        $html = '<table width="100%" style="border-collapse:collapse;background:#e6eaf0"><tr>';
        if ($pct > 0) {
            $html .= '<td width="' . $pct . '%" style="background:#1b7a3d;' . $alto . '">&nbsp;</td>';
        }
        if ($pct < 100) {
            $html .= '<td width="' . (100 - $pct) . '%" style="' . $alto . '">&nbsp;</td>';
        }
        return $html . '</tr></table>';
    }

    /** Ruta relativa de un activo de marca si existe (mPDF resuelve sobre la raíz). */
    private function activo(string $rel): string {
        return is_file(__DIR__ . '/../' . $rel) ? $rel : '';
    }

    /**
     * Hoja de estilos común de los documentos de arneses. Reproduce el lenguaje
     * visual de los certificados de maquinaria (banda azul, barra de título,
     * etiquetas de sección) para que el cliente reciba documentos consistentes.
     * mPDF no soporta flexbox: toda la maquetación va con tablas.
     */
    private function estilosDoc(): string {
        // Sin regla @page: define los márgenes en el constructor de mPDF. Una
        // @page en la hoja de estilos desplaza el pie de página HTML y lo deja
        // fuera de la hoja.
        return '<style>
  body { font-family: dejavusans; font-size: 9pt; color: #1a1a2e; margin: 0; }
  h1,h2,h3,p { margin: 0; }

  .hdr        { border-bottom: 3px solid #185FA5; padding: 0 2px 6px; }
  .hdr-t      { font-size: 13.5pt; font-weight: bold; color: #0C447C; }
  .hdr-s      { font-size: 7.5pt; color: #5a6072; }
  .hdr-r      { text-align: right; font-size: 7.5pt; color: #5a6072; line-height: 1.55; }
  .title-bar  { background: #0C447C; text-align: center; padding: 7px 0; }
  .title-bar h2 { color: #fff; font-size: 12.5pt; font-weight: bold; letter-spacing: 2.5px; }
  .title-bar .sub { color: #a8c6e8; font-size: 7.5pt; letter-spacing: .5px; margin-top: 2px; }
  .folio-bar  { background: #E6F1FB; text-align: center; padding: 5px 0;
                border-bottom: 2px solid #185FA5; }
  .folio-bar span { font-size: 10.5pt; color: #0C447C; font-weight: bold; letter-spacing: 1px; }

  .slabel     { background: #185FA5; color: #fff; font-size: 7.5pt; font-weight: bold;
                letter-spacing: 1.2px; padding: 4px 10px; margin: 11px 0 0; }
  .dt         { width: 100%; border-collapse: collapse; }
  .dt td      { padding: 3.5px 9px; border-bottom: 1px solid #dde5f0; font-size: 8.5pt; }
  .dt .lbl    { width: 22%; font-weight: bold; color: #185FA5; background: #f5f8fd; }
  .dt .val    { color: #1a1a2e; }

  .grid       { width: 100%; border-collapse: collapse; font-size: 7.8pt; }
  .grid th    { background: #0C447C; color: #fff; padding: 5px 4px; font-size: 6.8pt; }
  .grid td    { padding: 3px 4px; border-bottom: 1px solid #dde5f0; }
  .grid .alt  { background: #f7fafd; }
  .juntos     { page-break-inside: avoid; }

  .kpi        { width: 100%; border-collapse: separate; border-spacing: 6px 0; margin-top: 8px; }
  .kpi td     { text-align: center; padding: 9px 4px; border-radius: 5px; }
  .kpi .n     { font-size: 16pt; font-weight: bold; }
  .kpi .l     { font-size: 7pt; letter-spacing: .8px; }

  .nota       { font-size: 7.8pt; color: #5a6072; line-height: 1.55; }
  .legal      { margin-top: 6px; padding: 5px 10px; background: #f5f8fd;
                border-top: 1px solid #dde5f0; font-size: 7pt; color: #7a8494;
                text-align: center; line-height: 1.5; }
  .sign-t     { font-size: 8pt; font-weight: bold; }
  .sign-s     { font-size: 7pt; color: #5a6072; }
</style>';
    }

    /**
     * Línea de firma. mPDF no dibuja el borde de un div vacío, así que la línea
     * se traza con la celda de una tabla.
     */
    private function lineaFirma(): string {
        return '<table width="82%" style="margin:0 auto 3px"><tr>
                  <td style="border-top:1px solid #333;font-size:1pt">&nbsp;</td>
                </tr></table>';
    }

    /** Banda superior, barra de título y folio: encabezado común. */
    private function encabezado(string $titulo, string $folio, string $subtitulo = '', ?string $fecha = null): string {
        // Membrete en blanco: el logotipo es azul oscuro y sobre la banda azul
        // quedaba ilegible.
        $logo  = $this->activo('assets/logos/avba.png');
        $img   = $logo
            ? '<img src="' . $logo . '" style="height:34px">'
            : '<div class="hdr-t">AVBA Inspections</div>';
        $acred = numeroAcreditacion();
        $sub   = $subtitulo ?: 'Equipo de protección personal contra caídas';

        return '
        <div class="hdr">
          <table width="100%"><tr>
            <td width="34%" style="vertical-align:middle">' . $img . '</td>
            <td width="66%" class="hdr-r">
              <strong style="color:#0C447C;font-size:8.5pt">AVBA Inspections, Certifications &amp; Maintenance S.A.S. de C.V.</strong><br>'
              . ($acred ? 'Unidad de Inspección ' . $this->esc($acred) . ' · ' : '')
              . 'Altamira, Tamaulipas · México<br>gestion.avba.com.mx
            </td>
          </tr></table>
        </div>
        <div class="title-bar">
          <h2>' . $this->esc($titulo) . '</h2>
          <div class="sub">' . $this->esc($sub) . '</div>
        </div>
        <div class="folio-bar"><span>Folio: ' . $this->esc(formatoFolio($folio, $fecha)) . '</span></div>';
    }

    /** Franja de acreditaciones al pie de los documentos. */
    private function franjaAcreditaciones(): string {
        $imgs = '';
        foreach ([['assets/logos/stps.png', 22], ['assets/logos/iso.png', 22], ['assets/logos/asme.png', 22]] as [$rel, $h]) {
            $ok = $this->activo($rel);
            if ($ok) $imgs .= '<td style="text-align:center"><img src="' . $ok . '" style="height:' . $h . 'px"></td>';
        }
        if ($imgs === '') return '';
        return '<table width="100%" style="margin-top:8px"><tr>' . $imgs . '</tr></table>';
    }

    /**
     * Consolida las normas capturadas (selección múltiple, separadas por coma o
     * salto de línea) en una lista sin repeticiones.
     */
    private function normasDe(array $items): array {
        $out = [];
        foreach ($items as $i) {
            foreach (preg_split('/[,\n;]+/', (string)($i['norma'] ?? '')) as $n) {
                $n = trim($n);
                if ($n !== '' && !in_array($n, $out, true)) $out[] = $n;
            }
        }
        if (!$out) $out[] = 'NOM-009-STPS-2011';
        return $out;
    }

    /** Fotos de una pieza como rutas relativas (mPDF no descarga por HTTP). */
    private function fotosDe(int $itemId): array {
        $s = $this->pdo->prepare("SELECT url FROM arneses_fotos WHERE item_id = ? ORDER BY orden LIMIT 6");
        $s->execute([$itemId]);
        $out = [];
        foreach ($s->fetchAll(PDO::FETCH_COLUMN) as $u) {
            $rel = ltrim(str_replace(rtrim(SITE_URL, '/'), '', (string)$u), '/');
            if (is_file(__DIR__ . '/../' . $rel)) $out[] = $rel;
        }
        return $out;
    }

    /** Color y fondo asociados a un resultado de inspección. */
    private function colorRes(string $r): array {
        if ($r === 'APTO')    return ['#1b7a3d', '#e8f5e9'];
        if ($r === 'NO APTO') return ['#b91c1c', '#fdecea'];
        return ['#92400e', '#fff8e1'];
    }

    /**
     * DICTAMEN TÉCNICO del lote: documento completo que ampara la inspección —
     * alcance, marco normativo, metodología, relación de equipos, hallazgos y
     * conclusiones — con el mismo lenguaje visual que los certificados de
     * maquinaria.
     */
    public function generarDictamen(int $sesionId, bool $persistir = true): array {
        $det = $this->detalleSesion($sesionId);
        if ($det['status'] !== 'success') return $det;
        $ses = $det['sesion']; $items = $det['items'];
        if (!$items) return ['status' => 'error', 'message' => 'La inspección no tiene piezas.'];
        if (empty($ses['control'])) return ['status' => 'error', 'message' => 'La inspección aún no tiene folio; debe aprobarse en Calidad.'];
        // Guardarlo es emitirlo: sólo desde una inspección aprobada por Calidad.
        if ($persistir && !in_array((string)($ses['estatus'] ?? ''), self::EMITIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La inspección está en ' . (($ses['estatus'] ?? '') ?: 'PENDIENTE') . ': sólo se emite una inspección aprobada por Calidad.'];
        }

        $total  = count($items);
        $aptos  = count(array_filter($items, fn($i) => $i['resultado'] === 'APTO'));
        $noApt  = count(array_filter($items, fn($i) => $i['resultado'] === 'NO APTO'));
        $cond   = $total - $aptos - $noApt;
        $pct    = $total ? (int)round($aptos * 100 / $total) : 0;

        // Dictamen global: basta una pieza no apta para que el lote quede
        // condicionado; el resto se sigue amparando individualmente.
        if ($noApt > 0)      { $veredicto = 'CON EQUIPO FUERA DE SERVICIO'; $vColor = '#b91c1c'; $vFondo = '#fdecea'; }
        elseif ($cond > 0)   { $veredicto = 'APTO CON CONDICIONES';         $vColor = '#92400e'; $vFondo = '#fff8e1'; }
        else                 { $veredicto = 'APTO PARA SERVICIO';           $vColor = '#1b7a3d'; $vFondo = '#e8f5e9'; }

        // ── Relación de equipos ──────────────────────────────
        $filas = '';
        foreach ($items as $n => $i) {
            [$c] = $this->colorRes($i['resultado']);
            $alt = $n % 2 ? ' class="alt"' : '';
            $filas .= '<tr' . $alt . '>
                <td style="text-align:center">' . ($n + 1) . '</td>
                <td>' . $this->esc($i['tipo_nombre']) . '</td>
                <td>' . $this->esc(trim(($i['marca'] ?? '') . ' ' . ($i['modelo'] ?? '')) ?: '—') . '</td>
                <td>' . $this->esc($i['serie'] ?: '—') . '</td>
                <td style="text-align:center">' . $this->esc($i['id_arnes'] ?: '—') . '</td>
                <td style="text-align:center">' . $this->esc($i['fabricacion_fmt'] ?: '—') . '</td>
                <td style="text-align:center">' . $this->esc($i['retiro_fmt'] ?: '—') . '</td>
                <td style="text-align:center;color:' . $c . ';font-weight:bold;font-size:7pt;white-space:nowrap">' . $this->esc($i['resultado']) . '</td>
              </tr>';
        }

        // ── Hallazgos: puntos no conformes y observaciones ───
        $hallazgos = '';
        foreach ($items as $n => $i) {
            $nc = array_values(array_filter($i['checklist'] ?? [], fn($c) => ($c['valor'] ?? '') === 'NC'));
            if (!$nc && empty($i['observaciones'])) continue;
            [$c] = $this->colorRes($i['resultado']);
            $hallazgos .= '<div style="border-left:3px solid ' . $c . ';background:#f9fafb;padding:7px 10px;margin-top:7px">
                <div style="font-size:8.5pt;font-weight:bold">Equipo ' . ($n + 1) . ' — '
                . $this->esc($i['tipo_nombre']) . ($i['serie'] ? ' · Serie ' . $this->esc($i['serie']) : '')
                . ' <span style="color:' . $c . '">(' . $this->esc($i['resultado']) . ')</span></div>';
            foreach ($nc as $c2) {
                $hallazgos .= '<div class="nota" style="margin-top:3px">• No conforme: ' . $this->esc($c2['descripcion']) . '</div>';
            }
            if (!empty($i['observaciones'])) {
                $hallazgos .= '<div class="nota" style="margin-top:3px;font-style:italic">Observaciones: '
                            . $this->esc($i['observaciones']) . '</div>';
            }
            $hallazgos .= '</div>';
        }
        if ($hallazgos === '') {
            $hallazgos = '<div class="nota" style="margin-top:7px">No se detectaron no conformidades ni observaciones en los equipos inspeccionados.</div>';
        }

        // ── Marco normativo ──────────────────────────────────
        $normas = '';
        foreach ($this->normasDe($items) as $nm) {
            $normas .= '<tr><td width="4%" style="border:none;padding:2px 0">•</td>
                        <td style="border:none;padding:2px 0;font-size:8pt">' . $this->esc($nm) . '</td></tr>';
        }

        $qrImg = !empty($ses['qr_codigo'])
            ? '<img src="' . qrDataUri(textoQR($ses['qr_codigo']), 260, 3) . '" style="width:78px">'
              . '<div style="font-size:6.5pt;color:#5a6072;margin-top:2px">Valida este dictamen</div>'
            : '';
        $inspector = $this->esc($ses['inspector_firma'] ?: $ses['usuario'] ?: '');
        $sello     = $this->aplanarSobreBlanco($this->activo('assets/sellos/sello.png'));
        $firma     = $this->firmaDe((string)($ses['inspector_usuario'] ?? ''), (string)($ses['inspector_firma'] ?? ''));
        $rubrica   = $firma ? $this->firmaProcesada($firma) : '';

        $html = '<html><head><meta charset="UTF-8">' . $this->estilosDoc() . '</head><body>'
          . $this->encabezado('DICTAMEN TÉCNICO DE INSPECCIÓN', $ses['control'],
                              'Equipo de protección personal contra caídas', $ses['fecha'] ?? null)

          . '<div class="slabel">DATOS DEL CLIENTE Y DE LA INSPECCIÓN</div>
             <table class="dt">
               <tr><td class="lbl">CLIENTE</td><td class="val">' . $this->esc($ses['cliente']) . '</td>
                   <td rowspan="4" width="20%" style="text-align:center;background:#fff">' . $qrImg . '</td></tr>
               <tr><td class="lbl">LUGAR DE INSPECCIÓN</td><td class="val">' . $this->esc($ses['direccion'] ?: '—') . '</td></tr>
               <tr><td class="lbl">FECHA DE INSPECCIÓN</td><td class="val">' . $this->esc($ses['fecha_fmt']) . '</td></tr>
               <tr><td class="lbl">INSPECTOR RESPONSABLE</td><td class="val">' . $inspector . '</td></tr>
             </table>

             <div class="slabel">RESUMEN DEL DICTAMEN</div>
             <table class="kpi">
               <tr>
                 <td style="background:#eef2f7"><div class="n" style="color:#0C447C">' . $total . '</div><div class="l">EQUIPOS</div></td>
                 <td style="background:#e8f5e9"><div class="n" style="color:#1b7a3d">' . $aptos . '</div><div class="l">APTOS</div></td>
                 <td style="background:#fff8e1"><div class="n" style="color:#92400e">' . $cond . '</div><div class="l">CONDICIONADOS</div></td>
                 <td style="background:#fdecea"><div class="n" style="color:#b91c1c">' . $noApt . '</div><div class="l">NO APTOS</div></td>
               </tr>
             </table>
             <table width="100%" style="margin-top:9px;border-collapse:collapse">
               <tr>
                 <td width="26%" style="font-size:7.5pt;color:#5a6072">Índice de conformidad</td>
                 <td width="58%">' . $this->barraConformidad($pct) . '</td>
                 <td width="16%" style="text-align:right;font-size:10pt;font-weight:bold;color:#1b7a3d">' . $pct . '%</td>
               </tr>
             </table>
             <div style="background:' . $vFondo . ';border:2px solid ' . $vColor . ';border-radius:5px;text-align:center;padding:9px;margin-top:10px">
               <div style="font-size:7pt;color:#5a6072;letter-spacing:1px">DICTAMEN GENERAL DEL LOTE</div>
               <div style="font-size:14pt;font-weight:bold;color:' . $vColor . '">' . $veredicto . '</div>
             </div>

             <div class="slabel">OBJETIVO Y ALCANCE</div>
             <div class="nota" style="padding:7px 2px">
               Verificar el estado físico y funcional del equipo de protección personal contra
               caídas relacionado en este dictamen, a fin de determinar si es apto para
               continuar en servicio. El alcance comprende la inspección visual y funcional
               de los ' . $total . ' equipo(s) listados, en las condiciones y el lugar
               indicados. No comprende ensayos destructivos, pruebas de carga dinámica ni
               equipos no relacionados en este documento.
             </div>

             <div class="slabel">MARCO NORMATIVO APLICADO</div>
             <table width="100%" style="margin:5px 0 0"><tbody>' . $normas . '</tbody></table>

             <div class="slabel">METODOLOGÍA Y CRITERIOS DE ACEPTACIÓN</div>
             <div class="nota" style="padding:7px 2px">
               Cada equipo se sometió a una lista de verificación específica por tipo, en la que
               cada punto se califica como <strong>C</strong> (conforme), <strong>NC</strong>
               (no conforme) o <strong>NA</strong> (no aplica). Los criterios de dictamen son:
             </div>
             <table class="grid" style="margin-top:4px">
               <tr><th width="22%">RESULTADO</th><th>CRITERIO</th></tr>
               <tr><td style="color:#1b7a3d;font-weight:bold;text-align:center">APTO</td>
                   <td>Sin puntos no conformes. El equipo puede permanecer en servicio hasta su fecha de retiro.</td></tr>
               <tr class="alt"><td style="color:#92400e;font-weight:bold;text-align:center">CONDICIONADO</td>
                   <td>Presenta desviaciones menores que no comprometen la resistencia. Requiere corrección y seguimiento.</td></tr>
               <tr><td style="color:#b91c1c;font-weight:bold;text-align:center">NO APTO</td>
                   <td>Presenta daño, deterioro o vencimiento. Debe retirarse de servicio y destruirse para impedir su reutilización.</td></tr>
             </table>

             <div class="juntos">
             <div class="slabel">RELACIÓN DE EQUIPOS INSPECCIONADOS</div>
             <table class="grid" style="margin-top:4px">
               <thead><tr>
                 <th width="4%">#</th><th width="20%">TIPO DE EQUIPO</th><th width="17%">MARCA / MODELO</th>
                 <th width="15%">No. SERIE</th><th width="10%">ID</th><th width="10%">FABRIC.</th>
                 <th width="10%">RETIRO</th><th width="15%">RESULTADO</th>
               </tr></thead>
               <tbody>' . $filas . '</tbody>
             </table>
             </div>

             <div class="slabel">HALLAZGOS Y NO CONFORMIDADES</div>'
             . $hallazgos

             . '<div class="slabel">CONCLUSIONES Y RECOMENDACIONES</div>
             <div class="nota" style="padding:7px 2px">
               De los ' . $total . ' equipo(s) inspeccionados, <strong>' . $aptos . '</strong> resultaron
               aptos para continuar en servicio, <strong>' . $cond . '</strong> quedaron condicionados y
               <strong>' . $noApt . '</strong> resultaron no aptos.'
               . ($noApt > 0
                  ? ' Los equipos dictaminados como NO APTOS deben retirarse de servicio de forma
                     inmediata y destruirse para impedir su reutilización; no se emite certificado para ellos.'
                  : '')
               . ($cond > 0
                  ? ' Los equipos CONDICIONADOS pueden usarse una vez atendidas las observaciones
                     señaladas, bajo responsabilidad del usuario.'
                  : '') . '
               Se recomienda mantener la inspección previa al uso por parte del usuario en cada
               jornada, la inspección documentada por persona competente al menos cada doce meses,
               y el resguardo del equipo en lugar seco, ventilado y libre de químicos, bordes
               filosos y radiación solar directa. Cada equipo apto cuenta con certificado
               individual y código QR de validación.
             </div>

             <div class="juntos">
             <table width="100%" style="margin-top:26px">
               <tr>
                 <td width="55%" style="text-align:center;vertical-align:bottom">'
                   . ($rubrica
                       ? '<img src="' . $rubrica . '" style="height:58px"><br>'
                       : '<div style="height:58px"></div>')
                   . '' . $this->lineaFirma() . '
                      <div class="sign-t">' . ($inspector ?: 'Inspector responsable') . '</div>
                      <div class="sign-s">Inspector · AVBA Inspections</div></td>
                 <td width="45%" style="text-align:center;vertical-align:bottom">'
                   . ($sello ? '<img src="' . $sello . '" style="height:76px">' : '')
                   . '<div class="sign-s" style="margin-top:4px">Sello de la unidad de inspección</div></td>
               </tr>
             </table>'
             . $this->franjaAcreditaciones()
             . '<div class="legal">
                  Este dictamen ampara únicamente los equipos relacionados y las condiciones
                  observadas al momento de la inspección. Pierde validez si el equipo sufre un
                  evento de caída, alteración, reparación no autorizada o daño, o al llegar su
                  fecha de retiro obligatorio, lo que ocurra primero.
                  Folio <strong>' . $this->esc(formatoFolio($ses['control'], $ses['fecha'] ?? null)) . '</strong> · '
                  . date('Y') . ' AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.
                </div></div>
             </body></html>';

        $pie = 'Dictamen técnico ' . $this->esc(formatoFolio($ses['control'], $ses['fecha'] ?? null))
             . ' · ' . $this->esc($ses['cliente']);
        $url = $this->htmlToPdf($html, $ses['control'], 'DICT_ARN', $pie);
        $abs = rtrim(SITE_URL, '/') . '/' . $url;
        // En vista previa no se guarda la URL: el documento aún no es el que
        // ampara al cliente, sólo sirve para revisarlo antes de emitir.
        if ($persistir) {
            $this->pdo->prepare("UPDATE arneses_sesiones SET dictamen_url = ? WHERE id = ?")->execute([$abs, $sesionId]);
        }
        return ['status' => 'success', 'url' => $abs];
    }

    /** CERTIFICADO individual de una pieza (con su QR de validación). */
    public function generarCertificado(int $itemId, bool $persistir = true): array {
        $s = $this->pdo->prepare("
            SELECT i.*, COALESCE(t.nombre,'') AS tipo_nombre,
                   DATE_FORMAT(i.fecha_fabricacion,'%d/%m/%Y') AS fabricacion_fmt,
                   DATE_FORMAT(i.fecha_retiro,'%d/%m/%Y')      AS retiro_fmt,
                   DATE_FORMAT(i.vigencia,'%d/%m/%Y')          AS vigencia_fmt,
                   se.cliente, se.control, se.estatus, se.direccion,
                   DATE_FORMAT(se.fecha,'%d/%m/%Y') AS fecha_fmt
            FROM arneses_items i
            LEFT JOIN arneses_tipos t ON t.id = i.tipo_id
            LEFT JOIN arneses_sesiones se ON se.id = i.sesion_id
            WHERE i.id = ?
        ");
        $s->execute([$itemId]);
        $it = $s->fetch(PDO::FETCH_ASSOC);
        if (!$it) return ['status' => 'error', 'message' => 'Pieza no encontrada.'];
        if (empty($it['control'])) return ['status' => 'error', 'message' => 'La inspección aún no tiene folio; debe aprobarse en Calidad.'];
        if ($persistir && !in_array((string)($it['estatus'] ?? ''), self::EMITIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La inspección está en ' . (($it['estatus'] ?? '') ?: 'PENDIENTE') . ': sólo se emite una inspección aprobada por Calidad.'];
        }
        if ($it['resultado'] === 'NO APTO') {
            return ['status' => 'error', 'message' => 'No se emite certificado para equipo NO APTO; debe retirarse de servicio.'];
        }
        if (empty($it['qr_codigo'])) return ['status' => 'error', 'message' => 'La pieza no tiene código QR asignado.'];

        // Firmante e identificación del expediente
        $sIns = $this->pdo->prepare("SELECT inspector_firma, usuario FROM arneses_sesiones WHERE id = ?");
        $sIns->execute([(int)$it['sesion_id']]);
        $rIns = $sIns->fetch(PDO::FETCH_ASSOC) ?: [];
        $inspector = $this->esc($rIns['inspector_firma'] ?: ($rIns['usuario'] ?? ''));

        // El certificado usa la misma plantilla diseñada que el de equipos: el
        // detalle punto por punto vive en el dictamen, no aquí.
        $normas = implode(' · ', $this->normasDe([$it]));

        // El texto se mantiene corto a propósito: la plantilla es de una sola
        // hoja y una línea de más empuja el pie a una segunda página.
        $resultadoTexto = $it['resultado'] === 'APTO'
            ? 'SEGURAS para su uso'
            : 'SEGURAS CON CONDICIONES';

        $folio = $it['control'] . '-' . str_pad((string)$itemId, 4, '0', STR_PAD_LEFT);
        $qrB64 = qrDataUri(textoQR($it['qr_codigo']), 320, 3);

        $html = $this->renderPlantillaCert([
            'folio'             => $folio,
            'cliente'           => $it['cliente'] ?? '',
            'domicilio'         => $it['direccion'] ?? '',
            'tipo_equipo'       => $it['tipo_nombre'] ?? '',
            'talla'             => trim(($it['talla'] ?? '') . ' ' . ($it['longitud'] ?? '')),
            'marca'             => $it['marca'] ?? '',
            'modelo'            => $it['modelo'] ?? '',
            'no_serie'          => $it['serie'] ?? '',
            'no_identificacion' => $it['id_arnes'] ?? '',
            'fecha_fabricacion' => $it['fabricacion_fmt'] ?? '',
            'fecha_retiro'      => $it['retiro_fmt'] ?? '',
            'normas'            => $normas,
            'fecha_inspeccion'  => $it['fecha_fmt'] ?? '',
            'vigencia'          => $it['vigencia_fmt'] ?? '',
            'resultado_texto'   => $resultadoTexto,
        ], $qrB64);

        $url = $this->htmlToPdf($html, $folio, 'CERT_ARN');
        $abs = rtrim(SITE_URL, '/') . '/' . $url;
        if ($persistir) {
            $this->pdo->prepare("UPDATE arneses_items SET cert_url = ? WHERE id = ?")->execute([$abs, $itemId]);
        }
        return ['status' => 'success', 'url' => $abs];
    }

    /**
     * Reemplaza manualmente el dictamen de la sesión o el certificado de una
     * pieza. Igual que en grúas, el archivo subido sustituye al generado tanto
     * en el portal del cliente como en el correo de envío.
     * $p['tipo']: 'dict' (usa $p['id'] = sesión) | 'cert' (usa $p['item_id']).
     */
    public function subirDocumentoManual(array $p, array $file): array {
        $tipo = ($p['tipo'] ?? '') === 'cert' ? 'cert' : 'dict';

        if (empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return ['status' => 'error', 'message' => 'Selecciona un archivo PDF válido.'];
        }
        if (strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION)) !== 'pdf') {
            return ['status' => 'error', 'message' => 'El documento debe ser un PDF.'];
        }
        if (($file['size'] ?? 0) > 20 * 1024 * 1024) {
            return ['status' => 'error', 'message' => 'El PDF no debe superar 20 MB.'];
        }

        if ($tipo === 'cert') {
            $itemId = (int)($p['item_id'] ?? 0);
            if (!$itemId) return ['status' => 'error', 'message' => 'Pieza no indicada.'];
            $s = $this->pdo->prepare(
                "SELECT i.id, i.serie, i.cert_url AS publicado, i.cert_manual_url AS previo, se.control
                   FROM arneses_items i
                   JOIN arneses_sesiones se ON se.id = i.sesion_id WHERE i.id = ?"
            );
            $s->execute([$itemId]);
            $row = $s->fetch(PDO::FETCH_ASSOC);
            if (!$row) return ['status' => 'error', 'message' => 'Pieza no encontrada.'];
            $folio = ($row['control'] ?: 'SF') . '-' . str_pad((string)$itemId, 4, '0', STR_PAD_LEFT);
            $sufijo = 'CERT_ARN';
        } else {
            $sesionId = (int)($p['id'] ?? 0);
            if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];
            $s = $this->pdo->prepare(
                "SELECT control, dictamen_url AS publicado, dictamen_manual_url AS previo FROM arneses_sesiones WHERE id = ?"
            );
            $s->execute([$sesionId]);
            $row = $s->fetch(PDO::FETCH_ASSOC);
            if (!$row) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
            $folio  = $row['control'] ?: ('S' . $sesionId);
            $sufijo = 'DICT_ARN';
        }

        $dir = UPLOAD_DIR . 'reportes/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        // El nombre lleva fecha y una parte aleatoria: con sólo el folio
        // (CERT_ARN_MANUAL_00123-0456-0012.pdf) cualquiera podía adivinar el de
        // otro cliente en una carpeta que se sirve sin sesión, y el documento
        // lleva el nombre y la firma del inspector.
        $nombre  = $sufijo . '_MANUAL_' . preg_replace('/[^A-Za-z0-9._-]/', '', (string)$folio)
                 . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        $destino = $dir . $nombre;
        if (!move_uploaded_file($file['tmp_name'], $destino)) {
            return ['status' => 'error', 'message' => 'No se pudo guardar el PDF.'];
        }

        $abs    = rtrim(SITE_URL, '/') . '/uploads/reportes/' . $nombre;
        $previo = trim((string)($row['previo'] ?? ''));
        // Antes el archivo nuevo sobrescribía al anterior (mismo nombre) y el
        // portal mostraba el nuevo al instante. Con nombre nuevo, lo publicado
        // con el manual anterior pasa al nuevo, y el anterior se borra.
        $sigue = $previo !== '' && $previo !== $abs && trim((string)($row['publicado'] ?? '')) === $previo;
        if ($tipo === 'cert') {
            $this->pdo->prepare("UPDATE arneses_items SET cert_manual_url = ?" . ($sigue ? ", cert_url = ?" : '') . " WHERE id = ?")
                ->execute($sigue ? [$abs, $abs, $itemId] : [$abs, $itemId]);
            $msg = 'Certificado reemplazado correctamente.';
        } else {
            $this->pdo->prepare("UPDATE arneses_sesiones SET dictamen_manual_url = ?" . ($sigue ? ", dictamen_url = ?" : '') . " WHERE id = ?")
                ->execute($sigue ? [$abs, $abs, $sesionId] : [$abs, $sesionId]);
            $msg = 'Dictamen reemplazado correctamente.';
        }
        if ($previo !== '' && $previo !== $abs) $this->borrarPdfsReporte([$previo]);

        return ['status' => 'success', 'message' => $msg, 'url' => $abs];
    }

    /**
     * Genera un documento SÓLO para revisarlo: no cambia el estado de la
     * inspección, no publica nada en el portal del cliente y no manda correo.
     * Si el documento ya fue sustituido manualmente, devuelve ese archivo, que
     * es el que realmente recibirá el cliente.
     * $p['tipo']: 'dict' (usa $p['id']) | 'cert' (usa $p['item_id']).
     */
    public function vistaPrevia(array $p): array {
        $tipo = ($p['tipo'] ?? '') === 'cert' ? 'cert' : 'dict';

        if ($tipo === 'cert') {
            $itemId = (int)($p['item_id'] ?? 0);
            if (!$itemId) return ['status' => 'error', 'message' => 'Pieza no indicada.'];
            $s = $this->pdo->prepare("SELECT cert_manual_url FROM arneses_items WHERE id = ?");
            $s->execute([$itemId]);
            $manual = trim((string)($s->fetchColumn() ?: ''));
            if ($manual !== '') return ['status' => 'success', 'url' => $manual, 'manual' => true];
            return $this->generarCertificado($itemId, false) + ['manual' => false];
        }

        $sesionId = (int)($p['id'] ?? 0);
        if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];
        $s = $this->pdo->prepare("SELECT dictamen_manual_url FROM arneses_sesiones WHERE id = ?");
        $s->execute([$sesionId]);
        $manual = trim((string)($s->fetchColumn() ?: ''));
        if ($manual !== '') return ['status' => 'success', 'url' => $manual, 'manual' => true];
        return $this->generarDictamen($sesionId, false) + ['manual' => false];
    }

    /** Ruta local de un PDF a partir de su URL absoluta, o '' si no existe. */
    private function rutaLocal(?string $url): string {
        $url = trim((string)$url);
        if ($url === '') return '';
        $rel = ltrim(str_replace(rtrim(SITE_URL, '/'), '', $url), '/');
        $abs = __DIR__ . '/../' . $rel;
        return is_file($abs) ? $abs : '';
    }

    /**
     * Borra del disco los PDF de una pieza o inspección que se da de baja.
     *
     * uploads/reportes se sirve sin sesión: el dictamen o el certificado de un
     * expediente eliminado seguía abriéndose con su liga. Sólo se borra lo que
     * de verdad está dentro de esa carpeta y es PDF. Al volver a emitir NO se
     * borra la versión anterior: el reenvío de un correo ya mandado adjunta
     * ese mismo archivo.
     *
     * Nunca se borra un archivo que todavía enlaza una inspección o una pieza
     * vigente (ver pdfsEnUso): las piezas que una fusión pasó a otra
     * inspección conservan el certificado con el folio de la de origen, y
     * hay datos viejos con el consecutivo repetido.
     */
    private function borrarPdfsReporte(array $urls): void {
        $base = realpath(__DIR__ . '/../uploads/reportes');
        if ($base === false) return;
        $borrar = [];
        foreach (array_unique(array_filter(array_map(fn($u) => trim((string)$u), $urls))) as $url) {
            $abs  = $this->rutaLocal($url);
            $real = $abs !== '' ? realpath($abs) : false;
            if ($real === false || strpos($real, $base . DIRECTORY_SEPARATOR) !== 0) continue;
            if (strtolower(pathinfo($real, PATHINFO_EXTENSION)) !== 'pdf') continue;
            $borrar[basename($real)] = $real;
        }
        if (!$borrar) return;
        $enUso = $this->pdfsEnUso(array_keys($borrar));
        if ($enUso === null) return;   // no se pudo comprobar: mejor no borrar nada
        foreach ($borrar as $nombre => $real) {
            if (!isset($enUso[$nombre])) @unlink($real);
        }
    }

    /**
     * De esos nombres de archivo, los que alguna inspección o pieza vigente
     * todavía enlaza (dictamen, certificado, generado o subido a mano).
     * Se llama cuando el expediente ya soltó esos archivos (sus renglones se
     * borraron o su liga cambió), así que lo que aparezca aquí es de otro.
     * null si la consulta falla: ante la duda, el llamador no borra.
     *
     * @param string[] $nombres Nombres de archivo (sin carpeta).
     * @return array<string,true>|null
     */
    private function pdfsEnUso(array $nombres): ?array {
        $enUso = [];
        if (!$nombres) return $enUso;
        $columnas = [['arneses_sesiones', 'dictamen_url'], ['arneses_sesiones', 'dictamen_manual_url'],
                     ['arneses_items', 'cert_url'], ['arneses_items', 'cert_manual_url']];
        foreach (array_chunk(array_values($nombres), 200) as $lote) {
            $marcas = implode(',', array_fill(0, count($lote), '?'));
            foreach ($columnas as [$tabla, $col]) {
                try {
                    // Se guardan como URL completa o relativa: se compara el nombre.
                    $st = $this->pdo->prepare(
                        "SELECT DISTINCT SUBSTRING_INDEX(`$col`, '/', -1) FROM `$tabla`
                          WHERE `$col` IS NOT NULL AND SUBSTRING_INDEX(`$col`, '/', -1) IN ($marcas)"
                    );
                    $st->execute($lote);
                    foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $n) $enUso[(string)$n] = true;
                } catch (\Throwable $e) {
                    // Una columna que aún no existe no enlaza nada; otro error,
                    // no se puede saber qué sigue en uso.
                    if (columnaExiste($this->pdo, $tabla, $col)) {
                        error_log('[Arneses] PDF en uso: ' . $e->getMessage());
                        return null;
                    }
                }
            }
        }
        return $enUso;
    }

    /**
     * ¿Otra inspección de arneses lleva ese consecutivo de folio?
     *
     * Debería ser único, pero no siempre lo fue: el cálculo del consecutivo
     * (consecutivoControl) no contaba arneses_sesiones, así que aprobar dos
     * inspecciones seguidas repetía el número —y con el mismo cliente, el
     * folio completo—. En una base con esos datos, borrar por consecutivo al
     * eliminar una inspección se llevaba el dictamen y los certificados de la
     * otra, que sigue vigente. Si la consulta falla se responde que sí: vale
     * más dejar un PDF huérfano que borrar uno vigente.
     */
    private function consecutivoCompartido(string $consecutivo, int $excepto): bool {
        try {
            $st = $this->pdo->prepare(
                "SELECT 1 FROM arneses_sesiones WHERE id <> ? AND TRIM(control) LIKE ? LIMIT 1"
            );
            $st->execute([$excepto, '%-' . $consecutivo]);
            return $st->fetchColumn() !== false;
        } catch (\Throwable $e) {
            error_log('[Arneses] consecutivo compartido: ' . $e->getMessage());
            return true;
        }
    }

    /**
     * Las versiones anteriores de los PDF de una inspección (o de una pieza)
     * que se da de baja. Cada emisión escribe un archivo nuevo y deja el
     * anterior para los reenvíos de correo; eliminado el expediente ya no hay
     * reenvío que valga. Se reconocen por el prefijo de este módulo y el
     * consecutivo del folio (el número de cliente pudo cambiar al corregir el
     * cliente). Si el número había sido de un expediente borrado antes, sus
     * PDF también son huérfanos: borrarlos es lo correcto.
     *
     * Los de una inspección completa sólo se buscan si ninguna otra inspección
     * lleva el mismo consecutivo (consecutivoCompartido): con datos viejos
     * repetidos no hay forma de saber de cuál es cada archivo, y entonces sólo
     * se borra lo que la inspección tenía guardado. Los de una pieza llevan
     * además su número, que es único, y se buscan siempre.
     *
     * @param string      $control  Folio de la sesión (00123-004567).
     * @param string|null $pieza    Número de pieza como va en el folio (0054), o
     *                              null para todos los documentos de la sesión.
     * @param int         $sesionId La inspección que se da de baja (para no
     *                              contarla a ella misma al buscar repetidos).
     * @return string[] Rutas relativas (uploads/reportes/…).
     */
    private function versionesPdf(string $control, ?string $pieza = null, int $sesionId = 0): array {
        if (!preg_match('/^\d+-(\d+)$/', trim($control), $m)) return [];
        if ($pieza === null && $this->consecutivoCompartido($m[1], $sesionId)) return [];
        $consec = preg_quote($m[1], '/');
        $re = $pieza === null
            ? '/^(DICT_ARN|CERT_ARN)_(AVBA|MANUAL)_\d+-' . $consec . '[-_.]/'
            : '/^CERT_ARN_(AVBA|MANUAL)_\d+-' . $consec . '-' . preg_quote($pieza, '/') . '[_.]/';
        $out = [];
        foreach (['DICT_ARN_', 'CERT_ARN_'] as $pre) {
            foreach (glob(__DIR__ . '/../uploads/reportes/' . $pre . '*.pdf') ?: [] as $f) {
                if (preg_match($re, basename($f))) $out[] = 'uploads/reportes/' . basename($f);
            }
        }
        return $out;
    }

    /**
     * Emite todo: dictamen del lote + certificado de cada pieza apta, y publica
     * el expediente en el portal del cliente (estatus EMITIDO). Si
     * $p['enviar'] viene activo, además manda el correo con los adjuntos,
     * igual que "Generar y enviar" en grúas.
     *
     * Los documentos sustituidos manualmente NO se regeneran: se respetan tal
     * cual, tanto para el portal como para el correo.
     */
    public function emitirSesion(array $p, string $usuario): array {
        $sesionId = (int)($p['id'] ?? 0);
        if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $det = $this->detalleSesion($sesionId);
        if ($det['status'] !== 'success') return $det;
        $ses = $det['sesion'];
        // Sólo se emite lo que Calidad aprobó. Antes cualquier inspección —una
        // devuelta al inspector o retornada a Calidad— quedaba EMITIDA y
        // publicada con datos que alguien estaba corrigiendo.
        if (!in_array((string)($ses['estatus'] ?? ''), self::EMITIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La inspección está en ' . (($ses['estatus'] ?? '') ?: 'PENDIENTE') . ': sólo se emite una inspección aprobada por Calidad.'];
        }

        $enviar = !empty($p['enviar']);
        $correo = trim((string)($ses['correo'] ?? ''));
        if ($enviar && $correo === '') {
            return ['status' => 'error', 'message' => 'La inspección no tiene correo registrado. Agrégalo en los datos de la sesión.'];
        }

        // ── Dictamen del lote (manual si lo hay) ──────────────
        $dictUrl = trim((string)($ses['dictamen_manual_url'] ?? ''));
        if ($dictUrl === '') {
            $dict = $this->generarDictamen($sesionId);
            if ($dict['status'] !== 'success') return $dict;
            $dictUrl = $dict['url'];
        } else {
            $this->pdo->prepare("UPDATE arneses_sesiones SET dictamen_url = ? WHERE id = ?")
                ->execute([$dictUrl, $sesionId]);
        }

        // ── Certificado por pieza (manual si lo hay) ──────────
        // Una pieza que quedó NO APTA no conserva el certificado de una emisión
        // anterior: antes se saltaba y su certificado seguía en el portal.
        $this->pdo->prepare(
            "UPDATE arneses_items SET cert_url = NULL
              WHERE sesion_id = ? AND resultado = 'NO APTO' AND cert_url IS NOT NULL AND cert_url <> ''"
        )->execute([$sesionId]);
        $ok = 0; $errores = []; $adjuntos = [];
        foreach ($det['items'] as $i) {
            if ($i['resultado'] === 'NO APTO') continue;
            $manual = trim((string)($i['cert_manual_url'] ?? ''));
            if ($manual !== '') {
                $this->pdo->prepare("UPDATE arneses_items SET cert_url = ? WHERE id = ?")
                    ->execute([$manual, (int)$i['id']]);
                $ok++;
                $certUrl = $manual;
            } else {
                $r = $this->generarCertificado((int)$i['id']);
                if ($r['status'] !== 'success') {
                    $errores[] = ($i['serie'] ?: ('#' . $i['id'])) . ': ' . $r['message'];
                    continue;
                }
                $ok++;
                $certUrl = $r['url'];
            }
            if ($enviar) {
                $ruta = $this->rutaLocal($certUrl);
                if ($ruta !== '') $adjuntos[$ruta] = basename($ruta);
            }
        }

        ensurePublicado($this->pdo);
        $this->pdo->prepare("UPDATE arneses_sesiones SET estatus='EMITIDO', publicado=1 WHERE id=?")->execute([$sesionId]);
        $this->historial($usuario, $sesionId, $ses['estatus'] ?? null, 'EMITIDO');

        $mensaje = "Dictamen emitido y $ok certificado(s) generado(s). Ya están disponibles en el portal del cliente.";

        if ($enviar) {
            $rutaDict = $this->rutaLocal($dictUrl);
            if ($rutaDict !== '') $adjuntos = [$rutaDict => basename($rutaDict)] + $adjuntos;
            try {
                $this->enviarCorreo($correo, $ses, $adjuntos, $usuario);
                $this->pdo->prepare("UPDATE arneses_sesiones SET fecha_enviado = NOW() WHERE id = ?")
                    ->execute([$sesionId]);
                $this->registrarEnvio($ses, implode(', ', $adjuntos), $usuario);
                $mensaje = "Documentos enviados a $correo y publicados en el portal del cliente.";
            } catch (\Throwable $e) {
                // Los documentos ya quedaron publicados; sólo falló el correo.
                $errores[] = 'No se pudo enviar el correo: ' . $e->getMessage();
                $mensaje  .= ' El envío por correo falló.';
            }
        }

        return [
            'status'   => 'success',
            'message'  => $mensaje,
            'dictamen' => $dictUrl,
            'errores'  => $errores,
        ];
    }

    /**
     * Correo al cliente con el dictamen y los certificados adjuntos. Recibe la
     * sesión completa para que el folio lleve el año de la inspección y para
     * que un envío fallido quede ligado a la sesión en la bitácora.
     */
    private function enviarCorreo(string $to, array $ses, array $adjuntos, string $usuario = ''): void {
        $cliente = (string)($ses['cliente'] ?? '');
        $folio   = (string)(($ses['control'] ?? '') ?: ($ses['id'] ?? ''));
        if (!class_exists('\\PHPMailer\\PHPMailer\\PHPMailer')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\PHPMailer\\PHPMailer\\PHPMailer')) {
            throw new \RuntimeException('PHPMailer no disponible.');
        }

        $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
        configurarMailer($mail, $this->pdo);

        $hay = false;
        foreach (array_filter(array_map('trim', explode(',', $to))) as $addr) {
            if (filter_var($addr, FILTER_VALIDATE_EMAIL)) { $mail->addAddress($addr); $hay = true; }
        }
        if (!$hay) throw new \RuntimeException('No hay destinatarios válidos.');

        $folioFmt = !empty($ses['control']) ? formatoFolio((string)$ses['control'], $ses['fecha'] ?? null) : $folio;
        $mail->Subject = "Inspección de equipo contra caídas AVBA — Folio {$folioFmt}";
        $mail->isHTML(true);

        $n = max(0, count($adjuntos) - 1);
        $cuerpo = '
      <p style="font-size:15px;color:#1a1a2e;margin:0 0 12px">Estimado(a) cliente <strong>'
        . htmlspecialchars($cliente) . '</strong>,</p>
      <p style="font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 20px">
        Adjuntamos el <strong>dictamen técnico de inspección</strong> de su equipo de
        protección contra caídas, junto con ' . $n . ' certificado(s) individual(es),
        emitidos conforme a la NOM-009-STPS-2011.
      </p>
      <div style="background:#E6F1FB;border-radius:8px;padding:14px 18px;margin-bottom:20px">
        <p style="font-size:13px;color:#0C447C;margin:0"><strong>Folio:</strong> ' . htmlspecialchars($folioFmt) . '</p>
        <p style="font-size:12px;color:#1B2A6B;margin:6px 0 0">
          Cada pieza conserva su vigencia hasta su fecha de retiro, siempre que no
          sufra un evento de caída, alteración o daño.
        </p>
      </div>';
        $mail->Body = function_exists('plantillaCorreoHtml')
            ? plantillaCorreoHtml($this->pdo, $cuerpo)
            : $cuerpo;

        foreach ($adjuntos as $ruta => $nombre) $mail->addAttachment($ruta, $nombre);
        // El envío correcto lo anota registrarEnvio() con la lista de archivos;
        // aquí va el contexto para que un FALLO no quede anónimo en la bitácora
        // (enviarYRegistrar lo anota con estos datos y relanza la excepción).
        enviarYRegistrar($this->pdo, $mail, [
            'sin_bitacora' => true,
            'modulo'       => 'arnes',
            'registro_id'  => (int)($ses['id'] ?? 0) ?: null,
            'cliente'      => $ses['cliente'] ?? null,
            'control'      => $ses['control'] ?? null,
            'correo'       => $to,
            'usuario'      => $usuario,
        ]);
    }

    /** Deja constancia del envío en la bitácora, como en grúas. */
    private function registrarEnvio(array $ses, string $archivos, string $usuario): void {
        Envios::anotar($this->pdo, [
            'cliente'     => $ses['cliente'] ?? null,
            'control'     => $ses['control'] ?? null,
            'correo'      => $ses['correo']  ?? null,
            'archivo'     => $archivos,
            'usuario'     => $usuario,
            'modulo'      => 'arnes',
            'registro_id' => $ses['id'] ?? null,
            'ok'          => 1,
        ]);
    }

    /**
     * Elimina la inspección completa: piezas, listas de verificación y fotos.
     *
     * Calidad puede eliminar aunque el expediente ya esté emitido y publicado
     * —para eso está: quitar duplicados y capturas equivocadas—, pero entonces
     * se exige un motivo y la baja queda anotada en el historial, porque el
     * registro desaparece también del portal del cliente.
     */
    /**
     * Junta varias inspecciones del mismo cliente en una sola.
     *
     * El cliente que mandó revisar su equipo espera un expediente, no tres
     * porque el inspector volvió otro día. La lógica vive en FusionSesiones,
     * compartida con accesorios.
     */
    public function fusionarSesiones(array $p, string $usuario): array {
        $f = new FusionSesiones($this->pdo, [
            'tabla_sesion' => 'arneses_sesiones',
            'tabla_item'   => 'arneses_items',
            'col_sesion'   => 'sesion_id',
            'etiqueta'     => 'inspección de arneses',
            'ref'          => 'arnes',
            'tabla_foto'   => 'arneses_fotos',
            'col_foto_item'=> 'item_id',
            'dir_fotos'    => 'uploads/arneses/',
        ]);
        return $f->fusionar(
            (int)($p['destino_id'] ?? 0),
            (array)($p['origenes'] ?? []),
            $usuario,
            (string)($p['motivo'] ?? ''),
            ['fecha' => (string)($p['fecha'] ?? '')]
        );
    }

    public function eliminarSesion(int $id, string $usuario = '', string $motivo = ''): array {
        if (!$id) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $s = $this->pdo->prepare("SELECT * FROM arneses_sesiones WHERE id = ?");
        $s->execute([$id]);
        $ses = $s->fetch(PDO::FETCH_ASSOC);
        if (!$ses) return ['status' => 'error', 'message' => 'Inspección no encontrada.'];

        $publicado = in_array((string)$ses['estatus'], ['EMITIDO', 'RETORNADO'], true);
        $motivo    = trim($motivo);
        if ($publicado && $motivo === '') {
            return ['status' => 'error', 'requiere_motivo' => true, 'message' =>
                'Esta inspección ya fue emitida al cliente. Indica el motivo de la baja para poder eliminarla.'];
        }

        // Los QR vuelven al banco para poder reasignarlos (igual que en Calidad
        // al eliminar un equipo); si no, se perderían al borrar la sesión.
        $libera = function (?string $qr): void {
            $qr = trim((string)$qr);
            if ($qr === '') return;
            try {
                $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?")
                    ->execute([$qr]);
            } catch (\Throwable $e) { error_log('[Arneses] liberar QR: ' . $e->getMessage()); }
        };

        $libera($ses['qr_codigo']);

        $items = $this->pdo->prepare("SELECT id, qr_codigo, cert_url, cert_manual_url FROM arneses_items WHERE sesion_id = ?");
        $items->execute([$id]);
        $filas = $items->fetchAll(PDO::FETCH_ASSOC);
        foreach ($filas as $it) {
            $libera($it['qr_codigo']);
            // Las fotos se borran del disco: si no, la evidencia de un
            // expediente dado de baja se queda ocupando espacio para siempre.
            try {
                $f = $this->pdo->prepare("SELECT url FROM arneses_fotos WHERE item_id = ?");
                $f->execute([$it['id']]);
                foreach ($f->fetchAll(PDO::FETCH_COLUMN) as $url) {
                    $abs = __DIR__ . '/../' . ltrim((string)$url, '/');
                    if (is_file($abs)) @unlink($abs);
                }
            } catch (\Throwable $e) {}
            $this->pdo->prepare("DELETE FROM arneses_item_checklist WHERE item_id = ?")->execute([$it['id']]);
            $this->pdo->prepare("DELETE FROM arneses_fotos WHERE item_id = ?")->execute([$it['id']]);
        }
        $this->pdo->prepare("DELETE FROM arneses_items WHERE sesion_id = ?")->execute([$id]);
        $this->pdo->prepare("DELETE FROM arneses_sesiones WHERE id = ?")->execute([$id]);

        // El dictamen y los certificados (generados y subidos a mano) dejan de
        // servirse: ya no hay registro que los respalde.
        $pdfs = [$ses['dictamen_url'] ?? '', $ses['dictamen_manual_url'] ?? ''];
        foreach ($filas as $it) { $pdfs[] = $it['cert_url'] ?? ''; $pdfs[] = $it['cert_manual_url'] ?? ''; }
        $this->borrarPdfsReporte(array_merge($pdfs, $this->versionesPdf((string)($ses['control'] ?? ''), null, $id)));

        if (function_exists('registrarEliminacion')) {
            registrarEliminacion(
                $this->pdo, $usuario ?: 'sistema', "arnes#$id",
                'Inspección de arneses ' . ($ses['control'] ?: 's/folio') . ' — ' . $ses['cliente']
                    . ' — ' . count($filas) . ' pieza(s) — estatus ' . ($ses['estatus'] ?: 'PENDIENTE'),
                $motivo
            );
        }

        return [
            'status'    => 'success',
            'publicado' => $publicado,
            'message'   => 'Inspección eliminada.' . ($publicado ? ' Ya no aparece en el portal del cliente.' : ''),
        ];
    }
}
