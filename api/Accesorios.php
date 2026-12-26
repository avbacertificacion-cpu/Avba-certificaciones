<?php
/**
 * AVBA Certificaciones — Módulo Accesorios de Izaje
 */

if (file_exists(__DIR__ . '/../vendor/autoload.php')) {
    require_once __DIR__ . '/../vendor/autoload.php';
}
require_once __DIR__ . '/FirmaInspector.php';
require_once __DIR__ . '/FusionSesiones.php';

class Accesorios {
    /** null mientras no se ha comprobado si el catálogo tiene la columna. */
    private ?bool $codigoUnicoDisponible = null;

    /** Igual, para la columna de los campos que comparten código. */
    private ?bool $codigoCamposDisponible = null;

    private PDO $pdo;

    /**
     * Versión del esquema del módulo. Las columnas que el código fue agregando
     * con el tiempo se revisaban en CADA petición —esta clase se construye en
     * todas, incluida la de iniciar sesión—: diecinueve consultas a
     * information_schema por cada detalle de sesión y ALTER TABLE que piden la
     * tabla en exclusiva. Ahora se revisan una vez por base: al terminar sin
     * errores se guarda esta clave en accesorios_tipos_seed y las peticiones
     * siguientes ya no lo intentan. Si se agrega una columna o tabla, se sube
     * el número para que la revisión corra una vez más.
     */
    private const ESQUEMA_VERSION = 'esquema_acc_v1';

    /** Marca con la hora del último intento de las precargas pendientes. */
    private const MARCA_INTENTO_PRECARGAS = 'precargas_ultimo_intento';

    /** Cada cuántos segundos, como mucho, se reintenta una precarga pendiente. */
    private const ESPERA_PRECARGAS = 600;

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
     * que ya no cumplen (ver retirarDocsNoAptosAntiguos).
     */
    private const LIMPIEZA_NO_APTOS = 'limpieza_cert_noapto_v1';

    /**
     * Marcas de accesorios_tipos_seed (siembras, precargas, versión del
     * esquema), leídas UNA vez por petición: clave => segundos desde que se
     * aplicó. Antes cada siembra y cada precarga hacía su propia consulta.
     */
    private array $marcas = [];

    /** false si la tabla de marcas no existe ni pudo crearse. */
    private bool $marcasOk = false;

    /** true cuando la versión actual del esquema ya quedó aplicada en esta base. */
    private bool $esquemaListo = false;

    /** Estatus en los que la sesión todavía admite cambios del inspector. */
    private const ABIERTOS = ['PENDIENTE', 'DEVUELTO', 'RETORNADO', '', self::BORRADOR];

    /** Estatus desde los que Calidad puede devolver la sesión al inspector. */
    private const DEVOLVIBLES = ['PENDIENTE', 'DEVUELTO', 'RETORNADO', ''];

    /**
     * Sesión preparada de antemano para un inspector: ya trae las piezas, pero
     * le falta lo que sólo él puede poner —cliente y lugar— y que la mande.
     * Mientras siga así no existe para Calidad ni para el buscador: no aparece
     * en sus listas hasta que el inspector la envía y pasa a PENDIENTE.
     */
    private const BORRADOR = 'BORRADOR';

    /**
     * Conjuntos que se inspeccionan y se dictaminan como una sola pieza, con su
     * capacidad —la del componente más débil— y su propio resultado. El detalle
     * de las piezas que los integran va en el campo "Componentes del juego".
     *
     * Se dan de alta una sola vez cada uno; después Calidad los renombra,
     * desactiva o elimina y no vuelven a aparecer.
     */
    private const TIPOS_BASE = [
        'juego_poleas'      => 'JUEGO DE POLEAS CON GRILLETE',
        'eslinga_cable_gri' => 'ESLINGA DE CABLE DE ACERO CON TERMINACIÓN EN GRILLETE',
        // No es un conjunto, pero va aquí por lo mismo: debe existir. Las orejas
        // se inspeccionan por lote, como los grilletes.
        'oreja_carga'       => 'OREJA DE CARGA',
    ];

    /**
     * Familias que arrancan con la casilla de código único puesta: piezas sin
     * número de serie de fábrica, donde lo que las identifica es la placa que
     * les pegamos, y ese número es a la vez su etiqueta interna y su QR.
     *
     * Se compara por el principio del nombre y no por "contiene": el juego de
     * poleas y la eslinga con terminación en grillete llevan la palabra al
     * final y ésos sí tienen serie propia.
     *
     * Agregar una familia aquí basta: la siembra la aplica una sola vez y sin
     * tocar las anteriores, de modo que lo que Calidad haya desmarcado a mano
     * se respeta.
     */
    private const PREFIJOS_CODIGO_UNICO = ['GRILLETE', 'SOPORTE DE IZAJE', 'OREJA DE CARGA'];

    /** Marca de siembra de cada familia, para aplicarla una sola vez. */
    private static function claveSiembra(string $prefijo): string {
        return 'codigo_unico_' . strtolower(str_replace(' ', '_', $prefijo));
    }

    /** ¿El nombre pertenece a alguna familia de código único? */
    private static function esFamiliaCodigoUnico(string $nombre): bool {
        $nombre = mb_strtoupper(trim($nombre));
        foreach (self::PREFIJOS_CODIGO_UNICO as $p) {
            if (str_starts_with($nombre, $p)) return true;
        }
        return false;
    }

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->cargarMarcas();
        $this->asegurarEsquema();
        $this->retirarDocsNoAptosAntiguos();
        $this->seedTipos();
        if ($this->precargasPendientes()) {
            $this->precargarOrejasMichel();
            $this->precargarLotesAcc();
        }
    }

    /**
     * Lee de una vez todas las marcas aplicadas. Si la tabla todavía no
     * existe (base nueva), la crea vacía.
     */
    private function cargarMarcas(): void {
        $leer = fn() => $this->pdo->query(
            "SELECT clave, TIMESTAMPDIFF(SECOND, aplicado, NOW()) AS edad FROM accesorios_tipos_seed"
        )->fetchAll(PDO::FETCH_ASSOC);
        try {
            try {
                $filas = $leer();
            } catch (\Throwable $e) {
                // Base nueva: la tabla todavía no existe. Se crea sólo en ese
                // caso, en vez de lanzar el CREATE en cada petición.
                $this->pdo->exec(
                    "CREATE TABLE IF NOT EXISTS accesorios_tipos_seed (
                       clave    VARCHAR(40) NOT NULL PRIMARY KEY,
                       aplicado TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
                );
                $filas = $leer();
            }
            $this->marcas = [];
            foreach ($filas as $f) {
                $this->marcas[(string)$f['clave']] = $f['edad'] === null ? PHP_INT_MAX : (int)$f['edad'];
            }
            $this->marcasOk = true;
        } catch (\Throwable $e) {
            // Sin la marca no se puede sembrar sin arriesgar reponer lo borrado:
            // siembras y precargas se saltan, y el esquema se revisa como antes.
            error_log('[Accesorios] marcas: ' . $e->getMessage());
            $this->marcasOk = false;
        }
    }

    private function marcado(string $clave): bool {
        return isset($this->marcas[$clave]);
    }

    /** Columnas que crea la migración versionada de este módulo. */
    private const COLUMNAS_DEL_ESQUEMA = [
        'accesorios_izaje'    => ['qr_codigo', 'componentes', 'cert_url'],
        'accesorios_sesiones' => ['cert_url', 'informe_url', 'informe_cumple_url', 'docs_ocultos',
                                  'cert_manual_url', 'informe_manual_url',
                                  'equipo_tipo', 'equipo_marca', 'equipo_modelo', 'equipo_serie', 'equipo_id'],
    ];

    /**
     * ¿Existe la columna? Con la versión del esquema aplicada, las que crea
     * este módulo existen sin preguntar a information_schema en cada consulta;
     * las demás (p. ej. publicado, que crea helpers.php) se siguen comprobando.
     */
    private function hayColumna(string $tabla, string $col): bool {
        if ($this->esquemaListo && in_array($col, self::COLUMNAS_DEL_ESQUEMA[$tabla] ?? [], true)) return true;
        return columnaExiste($this->pdo, $tabla, $col);
    }

    /**
     * Revisa tablas y columnas una sola vez por base (ver ESQUEMA_VERSION).
     * Si algo falla no se marca, y se vuelve a intentar más tarde: como mucho
     * cada ESPERA_REINTENTO segundos, no en cada petición.
     */
    private function asegurarEsquema(): void {
        if ($this->marcasOk && $this->marcado(self::ESQUEMA_VERSION)) {
            $this->esquemaListo = true;
            return;
        }
        if ($this->marcasOk && !$this->puedeReintentar()) return;
        $ok = $this->conEsperaCorta(function (): bool {
            $ok = $this->ensureAccSesionesColumns();
            $ok = $this->ensureAccIzajeQrColumn() && $ok;
            $ok = $this->ampliarOrden() && $ok;
            $ok = $this->ensureTipoCodigoUnico() && $ok;
            $ok = $this->ensureTipoCodigoCampos() && $ok;
            try { $this->ensurePlantillaAccTable(); }
            catch (\Throwable $e) { error_log('[Accesorios] plantilla: ' . $e->getMessage()); $ok = false; }
            return $ok;
        });
        if (!$this->marcasOk) return;
        if (!$ok) {
            $this->anotarIntentoFallido();
            return;
        }
        try {
            $this->pdo->prepare("INSERT IGNORE INTO accesorios_tipos_seed (clave) VALUES (?)")
                ->execute([self::ESQUEMA_VERSION]);
            $this->marcas[self::ESQUEMA_VERSION] = 0;
            $this->esquemaListo = true;
        } catch (\Throwable $e) {
            error_log('[Accesorios] versión del esquema: ' . $e->getMessage());
        }
    }

    /** ¿Ya pasó la pausa desde el último intento fallido (ESPERA_REINTENTO)? */
    private function puedeReintentar(): bool {
        $edad = $this->marcas[self::MARCA_INTENTO_FALLIDO] ?? null;
        return $edad === null || $edad >= self::ESPERA_REINTENTO;
    }

    /** Anota la hora de un intento fallido, para no repetirlo en cada petición. */
    private function anotarIntentoFallido(): void {
        if (!$this->marcasOk) return;
        try {
            $this->pdo->prepare(
                "INSERT INTO accesorios_tipos_seed (clave) VALUES (?)
                 ON DUPLICATE KEY UPDATE aplicado = CURRENT_TIMESTAMP"
            )->execute([self::MARCA_INTENTO_FALLIDO]);
            $this->marcas[self::MARCA_INTENTO_FALLIDO] = 0;
        } catch (\Throwable $e) {
            error_log('[Accesorios] intento fallido: ' . $e->getMessage());
        }
    }

    /**
     * Corre las migraciones con una espera de bloqueo corta. Un ALTER TABLE
     * necesita la tabla en exclusiva: si otra conexión la tiene ocupada, por
     * omisión espera hasta un día, y mientras tanto todas las consultas a esa
     * tabla hacen fila detrás de él y el sistema se congela. Con cinco
     * segundos se rinde, la versión no se marca y se reintenta más tarde.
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

    /**
     * Limpieza única por base (LIMPIEZA_NO_APTOS). Hoy editar una pieza a NO
     * CUMPLE, emitir o publicar retiran su certificado individual, pero lo que
     * cambió antes de esa corrección se quedó publicado: el portal del cliente
     * y su envío de documentos ofrecen cert_url sin mirar el estado, así que
     * esas piezas seguían mostrando el certificado de una emisión anterior
     * hasta que alguien volviera a publicar la sesión. Se aplica una vez a
     * todas las sesiones la misma regla que al emitir (retirarDocsNoAptos):
     * fuera el certificado de cada pieza que no cumple y, en las sesiones sin
     * ninguna pieza que cumpla, el certificado del lote (salvo uno sustituido
     * a mano) y el informe de aprobados. Los archivos no se borran. Si algo
     * falla no se marca y se reintenta más tarde (ESPERA_REINTENTO).
     */
    private function retirarDocsNoAptosAntiguos(): void {
        if (!$this->esquemaListo || !$this->marcasOk || $this->marcado(self::LIMPIEZA_NO_APTOS)) return;
        if (!$this->puedeReintentar()) return;
        try {
            $this->conEsperaCorta(function (): void {
                $this->pdo->exec(
                    "UPDATE accesorios_izaje SET cert_url = NULL
                      WHERE estado <> 'CUMPLE' AND cert_url IS NOT NULL AND cert_url <> ''"
                );
                $sinAptas = "EXISTS (SELECT 1 FROM accesorios_izaje a WHERE a.sesion_id = s.id)
                    AND NOT EXISTS (SELECT 1 FROM accesorios_izaje a WHERE a.sesion_id = s.id AND a.estado = 'CUMPLE')";
                $this->pdo->exec(
                    "UPDATE accesorios_sesiones s SET s.cert_url = NULL
                      WHERE s.cert_url IS NOT NULL AND s.cert_url <> ''
                        AND (s.cert_manual_url IS NULL OR s.cert_manual_url = '') AND $sinAptas"
                );
                $this->pdo->exec(
                    "UPDATE accesorios_sesiones s SET s.informe_cumple_url = NULL
                      WHERE s.informe_cumple_url IS NOT NULL AND s.informe_cumple_url <> '' AND $sinAptas"
                );
            });
            $this->pdo->prepare("INSERT IGNORE INTO accesorios_tipos_seed (clave) VALUES (?)")
                ->execute([self::LIMPIEZA_NO_APTOS]);
            $this->marcas[self::LIMPIEZA_NO_APTOS] = 0;
        } catch (\Throwable $e) {
            error_log('[Accesorios] limpieza de certificados no aptos: ' . $e->getMessage());
            $this->anotarIntentoFallido();
        }
    }

    /**
     * El orden de las piezas era TINYINT: la pieza 128 de una sesión ya no
     * cabía y el alta reventaba. Se amplía a INT una sola vez, y sólo si la
     * columna sigue siendo de un tipo corto.
     */
    private function ampliarOrden(): bool {
        try {
            $tipo = $this->pdo->query(
                "SELECT DATA_TYPE FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'accesorios_izaje'
                    AND COLUMN_NAME = 'orden'"
            )->fetchColumn();
            if ($tipo !== false && in_array(strtolower((string)$tipo), ['tinyint', 'smallint'], true)) {
                $this->pdo->exec("ALTER TABLE accesorios_izaje MODIFY orden INT NOT NULL DEFAULT 1");
            }
            return true;
        } catch (\Throwable $e) {
            error_log('[Accesorios] ampliar orden: ' . $e->getMessage());
            return false;
        }
    }

    /**
     * ¿Hay que intentar las precargas en esta petición? Sólo si queda alguna
     * sin aplicar y no se intentó en los últimos diez minutos. Antes, una
     * precarga que no podía aplicarse —la cuenta del inspector no existe, una
     * placa está ocupada— se reintentaba en CADA petición: seis consultas más
     * y una línea en el log cada vez.
     */
    private function precargasPendientes(): bool {
        if (!$this->marcasOk) return false;
        $claves = array_merge([self::PRECARGA_OREJAS['clave']], array_column(self::PRECARGAS_ACC, 'clave'));
        $falta  = false;
        foreach ($claves as $c) {
            if (!$this->marcado($c)) { $falta = true; break; }
        }
        if (!$falta) return false;

        $edad = $this->marcas[self::MARCA_INTENTO_PRECARGAS] ?? null;
        if ($edad !== null && $edad < self::ESPERA_PRECARGAS) return false;
        try {
            $this->pdo->prepare(
                "INSERT INTO accesorios_tipos_seed (clave) VALUES (?)
                 ON DUPLICATE KEY UPDATE aplicado = CURRENT_TIMESTAMP"
            )->execute([self::MARCA_INTENTO_PRECARGAS]);
            $this->marcas[self::MARCA_INTENTO_PRECARGAS] = 0;
        } catch (\Throwable $e) {
            error_log('[Accesorios] intento de precargas: ' . $e->getMessage());
        }
        return true;
    }

    /**
     * Precarga única, pedida por la dirección: diez orejas de carga iguales
     * —placa de 1/4", ojo de 2", 500 kg— que inspeccionó Michel y de las que
     * no hay más datos. Le quedan como sesión por enviar en su cuenta de
     * inspector: al entrar ve el aviso, pone cliente y lugar, revisa las piezas
     * y la manda a Calidad.
     *
     * Cada oreja lleva un mismo número como etiqueta, serie y QR, y los diez
     * números son consecutivos. Se toman del banco de placas cuando hay diez
     * seguidas libres; si no, se numeran después de la más alta del banco, para
     * no chocar con placas ya impresas.
     *
     * Corre una sola vez por base. Si la cuenta de Michel no aparece, o hay
     * más de una que podría ser, no hace nada y vuelve a intentar más tarde
     * (cada diez minutos como mucho, ver precargasPendientes): es preferible
     * a cargarle la sesión a otra persona.
     */
    /**
     * Lotes de accesorios cuyas placas YA están grabadas y numeradas.
     *
     * A diferencia de la precarga de orejas, que tomaba la primera racha libre
     * del banco, aquí los códigos vienen dados: son las placas de aluminio que
     * ya están puestas en las piezas, así que el rango manda y no se negocia.
     * Si alguno estuviera ocupado por otro registro, el lote entero no se crea:
     * un código repetido es lo que la pantalla de validación marca como
     * conflicto, y vale más no tener la sesión que tenerla mal.
     *
     * Para agregar el siguiente lote basta otro renglón aquí. La clave es lo
     * que impide que se repita: una vez aplicada, no vuelve a correr.
     */
    private const PRECARGAS_ACC = [
        [
            'clave'     => 'precarga_grilletes_012801_012835',
            'busca'     => 'MARCOS',
            'tipo'      => 'GRILLETE',
            'marca'     => 'CROSBY',
            'modelo'    => 'PERNO ROSCADO',
            'capacidad' => '3 1/4 TON',
            'medidas'   => '5/8"',
            'desde'     => '012801',
            'hasta'     => '012835',
        ],
        [
            // Mismo trabajo y numeración seguida, así que entra en la MISMA
            // sesión: una visita es una sesión, con un informe y un juego de
            // certificados. 'continua' dice a cuál sumarse, nombrando una placa
            // que ya está dentro.
            'clave'     => 'precarga_grilletes_012836_012839',
            'busca'     => 'MARCOS',
            'continua'  => '012801',
            'tipo'      => 'GRILLETE',
            'marca'     => 'CROSBY',
            'modelo'    => 'PERNO, TUERCA Y CHAVETA',
            'capacidad' => '35 TON',
            'medidas'   => '2"',
            'desde'     => '012836',
            'hasta'     => '012839',
        ],
        [
            // Los seis grilletes de 8.5 t van en la MISMA sesión que los 39
            // anteriores: un certificado para todos los grilletes del trabajo.
            'clave'     => 'precarga_grilletes_012840_012845',
            'busca'     => 'MARCOS',
            'continua'  => '012801',
            'tipo'      => 'GRILLETE',
            'marca'     => 'CROSBY',
            'modelo'    => 'PERNO, TUERCA Y CHAVETA',
            'capacidad' => '8.5 TON',
            'medidas'   => '1"',
            'desde'     => '012840',
            'hasta'     => '012845',
        ],
        [
            /* Eslingas planas: sesión propia, su propio certificado. A
               diferencia de los grilletes, cada pieza trae serie de fábrica
               impresa en la etiqueta, distinta de la placa; van una por una.
               Sólo se certifica el amarre vertical. */
            'clave'     => 'precarga_eslingas_planas_012846_012860',
            'busca'     => 'MARCOS',
            'tipo'      => ['ESLINGA PLANA SINTÉTICA', 'ESLINGA PLANA', 'ESLINGA DE BANDA'],
            'marca'     => "AMERICAN RIGGER'S SUPPLY",
            'modelo'    => 'EE1-902',
            'capacidad' => '1.45 TON (3,200 LB) VERTICAL',
            'medidas'   => '2" X 6 FT',
            'desde'     => '012846',
            'hasta'     => '012860',
            'series'    => [
                '012846' => '278601-006', '012847' => '274746-020', '012848' => '274746-053', '012849' => '274746-009',
                '012850' => '274746-029', '012851' => '297218-003', '012852' => '278601-007', '012853' => '274746-056',
                '012854' => '274746-007', '012855' => '274746-027', '012856' => '278601-016', '012857' => '274746-005',
                '012858' => '274746-054', '012859' => '274746-018', '012860' => '274746-025',
            ],
        ],
        [
            /* Eslingas redondas Tuffy: sesión propia. La serie es el número
               con guion escrito a mano en la etiqueta —el otro número, 146391
               o 1494456, es el pedido y se repite—. Se confirmaron una por una
               contra las fotos. La 012898 es otra pieza: etiqueta impresa
               nueva, 6 ft en lugar de 12. */
            'clave'     => 'precarga_eslingas_redondas_012861_012898',
            'busca'     => 'MARCOS',
            'tipo'      => ['ESLINGA REDONDA SINTÉTICA', 'ESLINGA REDONDA'],
            'marca'     => 'TUFFY',
            'modelo'    => 'FG0600 RS1',
            'capacidad' => '1.18 TON (2,600 LB) VERTICAL',
            'medidas'   => '12 FT · MORADA',
            'desde'     => '012861',
            'hasta'     => '012898',
            'series'    => [
                '012861' => '149-003', '012862' => '149-009', '012863' => '146-029', '012864' => '149-018',
                '012865' => '149-027', '012866' => '149-004', '012867' => '149-006', '012868' => '149-033',
                '012869' => '146-028', '012870' => '149-002', '012871' => '149-025', '012872' => '149-010',
                '012873' => '149-012', '012874' => '149-005-02', '012875' => '149-032', '012876' => '149-022',
                '012877' => '149-017', '012878' => '149-014', '012879' => '149-005-01', '012880' => '149-026',
                '012881' => '149-021', '012882' => '149-035', '012883' => '149-011', '012884' => '146-007',
                '012885' => '149-031', '012886' => '149-007', '012887' => '149-015', '012888' => '149-008',
                '012889' => '149-023', '012890' => '146-010', '012891' => '149-001', '012892' => '149-034',
                '012893' => '149-016', '012894' => '149-019', '012895' => '146-033', '012896' => '149-020',
                '012897' => '149-024', '012898' => 'HST-00633449-013',
            ],
            'piezas'    => [
                '012898' => ['modelo' => 'FG0600 TFG01', 'medidas' => '6 FT · MORADA'],
            ],
        ],
    ];

    private const PRECARGA_OREJAS = [
        // La marca conserva la grafía con que se publicó primero: cambiarla
        // haría que la precarga corriera otra vez donde ya se aplicó.
        'clave'     => 'precarga_orejas_michelle',
        'busca'     => 'MICHEL',
        'piezas'    => 10,
        'tipo'      => 'OREJA DE CARGA',
        'capacidad' => '500 KG',
        'medidas'   => 'ESPESOR 1/4" · DIÁMETRO 2"',
    ];

    /** Cada lote de PRECARGAS_ACC, una sola vez. */
    private function precargarLotesAcc(): void {
        foreach (self::PRECARGAS_ACC as $cfg) $this->precargarLoteAcc($cfg);
    }

    /**
     * Prepara una sesión de accesorios con los códigos ya grabados en placa.
     *
     * Queda en BORRADOR, que Calidad no ve: es del inspector hasta que él la
     * revisa y la manda. Las piezas entran marcadas como CUMPLE porque es lo
     * normal en un lote nuevo, pero eso es una suposición y el inspector tiene
     * que confirmarla pieza por pieza antes de enviar.
     */
    private function precargarLoteAcc(array $cfg): void {
        try {
            if ($this->marcado($cfg['clave'])) return;

            $usuario = cuentaInspectorPorNombre($this->pdo, $cfg['busca']);
            if ($usuario === null) return;

            $tipoId = $this->tipoAccesorioDeLote($cfg['tipo']);
            if (!$tipoId) return;

            $codigos = self::rangoCodigos($cfg['desde'], $cfg['hasta']);
            if (!$codigos) {
                error_log("[Accesorios] lote {$cfg['clave']}: el rango no es válido");
                return;
            }

            /* Series de fábrica, una por placa. Si el lote las trae, tienen que
               venir TODAS y ser distintas: una pieza sin serie, o dos con la
               misma, saldrían así en el certificado. Mejor no crear nada. */
            $series = $cfg['series'] ?? null;
            if ($series !== null) {
                $faltan = array_diff($codigos, array_keys($series));
                $vals   = array_map('strval', array_values($series));
                if ($faltan || count($series) !== count($codigos) || count(array_unique($vals)) !== count($vals)) {
                    error_log("[Accesorios] lote {$cfg['clave']}: las series no cuadran con las placas, no se crea nada");
                    return;
                }
            }

            // Las columnas del código QR, antes de consultarlas: en una base
            // recién creada todavía no existen, la consulta de abajo fallaba y
            // el lote se reintentaba (y fallaba) en cada petición.
            $this->ensureAccSesionesColumns();
            $this->ensureAccIzajeQrColumn();

            // Todos o ninguno. Un lote a medias deja piezas sin placa y obliga a
            // adivinar cuáles faltaron.
            foreach ($codigos as $c) {
                if (!$this->qrDisponible($c)) {
                    error_log("[Accesorios] lote {$cfg['clave']}: el código $c ya está ocupado, no se crea nada");
                    return;
                }
            }

            // Si el lote continúa a otro, se suma a su sesión en vez de abrir
            // una nueva: un mismo trabajo no debe quedar partido en dos
            // sesiones, porque serían dos informes de una sola visita.
            $sesionId = !empty($cfg['continua'])
                ? $this->sesionBorradorDe((string)$cfg['continua'], $usuario) : 0;
            $orden    = $sesionId ? $this->ultimoOrden($sesionId) : 0;

            $this->pdo->beginTransaction();
            if (!$sesionId) {
                $this->pdo->prepare(
                    "INSERT INTO accesorios_sesiones (cliente, fecha, coordenadas, direccion, usuario, control, estatus)
                     VALUES ('', ?, '', '', ?, '', ?)"
                )->execute([date('Y-m-d'), $usuario, self::BORRADOR]);
                $sesionId = (int)$this->pdo->lastInsertId();
                $orden    = 0;
            }

            $ins = $this->pdo->prepare(
                "INSERT INTO accesorios_izaje
                 (sesion_id, id_accesorio, tipo_id, marca, modelo, serie, capacidad, medidas, estado, orden, qr_codigo)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CUMPLE', ?, ?)"
            );
            foreach ($codigos as $i => $codigo) {
                // Sin series de fábrica, el número de la placa hace de
                // identificador y de serie: es lo único que trae la pieza.
                $serie = $series !== null ? (string)$series[$codigo] : $codigo;
                $p     = $cfg['piezas'][$codigo] ?? [];
                $ins->execute([$sesionId, $codigo, $tipoId, $cfg['marca'], $p['modelo'] ?? $cfg['modelo'],
                               $serie, $p['capacidad'] ?? $cfg['capacidad'], $p['medidas'] ?? $cfg['medidas'],
                               $orden + $i + 1, $codigo]);
            }
            $this->pdo->prepare("INSERT INTO accesorios_tipos_seed (clave) VALUES (?)")->execute([$cfg['clave']]);
            $this->pdo->commit();
            $this->marcas[$cfg['clave']] = 0;

            // Fuera de la transacción: que el banco falle no debe deshacer la sesión.
            foreach ($codigos as $codigo) $this->ocuparQr($codigo);
            error_log("[Accesorios] lote {$cfg['clave']}: sesión $sesionId para $usuario, "
                . count($codigos) . ' piezas, ' . $codigos[0] . '–' . end($codigos));
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log("[Accesorios] lote " . ($cfg['clave'] ?? '?') . ': ' . $e->getMessage());
        }
    }

    /**
     * La sesión preparada que contiene esa placa, si sigue siendo del inspector.
     *
     * Se busca por una pieza y no por un identificador de sesión guardado
     * aparte, porque la placa es el dato que no cambia. Sólo vale si la sesión
     * sigue en BORRADOR: una vez enviada a Calidad ya no se le agregan piezas
     * por detrás, que sería modificar lo que alguien ya revisó.
     */
    private function sesionBorradorDe(string $codigo, string $usuario): int {
        try {
            $st = $this->pdo->prepare(
                "SELECT s.id FROM accesorios_izaje i
                   INNER JOIN accesorios_sesiones s ON s.id = i.sesion_id
                  WHERE i.qr_codigo = ? AND s.estatus = ? AND s.usuario = ?
                  LIMIT 1"
            );
            $st->execute([trim($codigo), self::BORRADOR, $usuario]);
            return (int)($st->fetchColumn() ?: 0);
        } catch (\Throwable $e) {
            error_log('[Accesorios] sesionBorradorDe: ' . $e->getMessage());
            return 0;
        }
    }

    /** El último número de orden de una sesión, para seguir contando desde ahí. */
    private function ultimoOrden(int $sesionId): int {
        try {
            $st = $this->pdo->prepare("SELECT MAX(orden) FROM accesorios_izaje WHERE sesion_id = ?");
            $st->execute([$sesionId]);
            return (int)($st->fetchColumn() ?: 0);
        } catch (\Throwable $e) { return 0; }
    }

    /**
     * El id del tipo de accesorio, tolerante con cómo esté escrito.
     *
     * Se busca primero el nombre exacto y luego cualquiera que empiece igual:
     * "GRILLETE" encuentra también "GRILLETE DE PERNO ROSCADO" si así lo dieron
     * de alta. Si no existe ninguno, se crea con el nombre de la configuración,
     * porque sin tipo no hay sesión que valga.
     */
    /**
     * El tipo de un lote, que puede darse con nombres alternativos.
     *
     * El catálogo lo edita Calidad y no se sabe cómo nombró cada familia: la
     * eslinga plana puede estar como "ESLINGA PLANA" o "ESLINGA DE BANDA". Se
     * usa la primera que exista con ese nombre exacto; si ninguna existe, se
     * sigue el camino de siempre con la primera. Por prefijo no se busca aquí:
     * "ESLINGA" a secas encontraría la de cable con grillete.
     */
    private function tipoAccesorioDeLote(string|array $tipo): int {
        $opciones = (array)$tipo;
        if (count($opciones) > 1) {
            try {
                $st = $this->pdo->prepare("SELECT id FROM accesorios_tipos WHERE UPPER(TRIM(nombre)) = ? LIMIT 1");
                foreach ($opciones as $o) {
                    $st->execute([mb_strtoupper(trim($o))]);
                    $id = (int)($st->fetchColumn() ?: 0);
                    if ($id) return $id;
                }
            } catch (\Throwable $e) {
                error_log('[Accesorios] tipoAccesorioDeLote: ' . $e->getMessage());
            }
        }
        return $this->tipoAccesorioPara((string)$opciones[0]);
    }

    private function tipoAccesorioPara(string $nombre): int {
        $nombre = mb_strtoupper(trim($nombre));
        try {
            $st = $this->pdo->prepare("SELECT id FROM accesorios_tipos WHERE UPPER(TRIM(nombre)) = ? LIMIT 1");
            $st->execute([$nombre]);
            $id = (int)($st->fetchColumn() ?: 0);
            if ($id) return $id;

            $st = $this->pdo->prepare(
                "SELECT id FROM accesorios_tipos WHERE UPPER(TRIM(nombre)) LIKE ? ORDER BY id LIMIT 1");
            $st->execute([$nombre . '%']);
            $id = (int)($st->fetchColumn() ?: 0);
            if ($id) return $id;

            $this->pdo->prepare("INSERT INTO accesorios_tipos (nombre) VALUES (?)")->execute([$nombre]);
            return (int)$this->pdo->lastInsertId();
        } catch (\Throwable $e) {
            error_log('[Accesorios] tipoAccesorioPara: ' . $e->getMessage());
            return 0;
        }
    }

    /**
     * Los códigos de un rango, conservando los ceros de adelante.
     *
     * 012801 a 012835 son treinta y cinco placas, no veintiocho mil: se cuenta
     * por el número pero se escribe con el ancho impreso, porque 012801 y 12801
     * no son la misma placa.
     */
    private static function rangoCodigos(string $desde, string $hasta): array {
        $desde = trim($desde); $hasta = trim($hasta);
        if (!ctype_digit($desde) || !ctype_digit($hasta)) return [];
        if (strlen($desde) !== strlen($hasta)) return [];   // dos series distintas
        $a = (int)$desde; $b = (int)$hasta;
        if ($b < $a || ($b - $a) > 999) return [];          // tope de cordura
        $ancho = strlen($desde);
        $out = [];
        for ($n = $a; $n <= $b; $n++) $out[] = str_pad((string)$n, $ancho, '0', STR_PAD_LEFT);
        return $out;
    }

    private function precargarOrejasMichel(): void {
        $cfg = self::PRECARGA_OREJAS;
        try {
            if ($this->marcado($cfg['clave'])) return;

            $usuario = cuentaInspectorPorNombre($this->pdo, $cfg['busca']);
            if ($usuario === null) return;

            $t = $this->pdo->prepare("SELECT id FROM accesorios_tipos WHERE UPPER(TRIM(nombre)) = ? LIMIT 1");
            $t->execute([$cfg['tipo']]);
            $tipoId = (int)($t->fetchColumn() ?: 0);
            if (!$tipoId) return;

            $this->ensureAccSesionesColumns();
            $this->ensureAccIzajeQrColumn();
            $codigos = $this->codigosConsecutivos($cfg['piezas']);
            if (count($codigos) !== $cfg['piezas']) return;

            $this->pdo->beginTransaction();
            $this->pdo->prepare(
                "INSERT INTO accesorios_sesiones (cliente, fecha, coordenadas, direccion, usuario, control, estatus)
                 VALUES ('', ?, '', '', ?, '', ?)"
            )->execute([date('Y-m-d'), $usuario, self::BORRADOR]);
            $sesionId = (int)$this->pdo->lastInsertId();

            $ins = $this->pdo->prepare(
                "INSERT INTO accesorios_izaje
                 (sesion_id, id_accesorio, tipo_id, marca, modelo, serie, capacidad, medidas, estado, orden, qr_codigo)
                 VALUES (?, ?, ?, '', '', ?, ?, ?, 'CUMPLE', ?, ?)"
            );
            foreach ($codigos as $i => $codigo) {
                $ins->execute([$sesionId, $codigo, $tipoId, $codigo, $cfg['capacidad'], $cfg['medidas'], $i + 1, $codigo]);
            }
            $this->pdo->prepare("INSERT INTO accesorios_tipos_seed (clave) VALUES (?)")->execute([$cfg['clave']]);
            $this->pdo->commit();
            $this->marcas[$cfg['clave']] = 0;

            // Fuera de la transacción: registrar la placa como usada no debe
            // poder deshacer la sesión si el banco falla.
            foreach ($codigos as $codigo) $this->ocuparQr($codigo);
            error_log("[Accesorios] precarga de orejas: sesión $sesionId para $usuario, códigos "
                . $codigos[0] . '–' . end($codigos));
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log('[Accesorios] precargarOrejasMichel: ' . $e->getMessage());
        }
    }

    /**
     * $n números consecutivos, libres en todo el sistema, para usar como
     * etiqueta, serie y QR de un lote.
     *
     * Primero el banco de placas: la primera racha de $n seguidas sin usar.
     * Si no la hay, se numera a continuación del número más alto conocido de
     * diez dígitos —en el banco o ya asignado—, saltando cualquiera ocupado.
     */
    private function codigosConsecutivos(int $n): array {
        $banco = [];
        try {
            $st = $this->pdo->query(
                "SELECT identificador FROM qr_codigos WHERE usado = 0
                 ORDER BY LENGTH(identificador), CAST(identificador AS UNSIGNED) LIMIT 500"
            );
            $banco = $st ? $st->fetchAll(PDO::FETCH_COLUMN) : [];
        } catch (\Throwable $e) { /* sin banco: se numera aparte */ }

        $racha = [];
        foreach ($banco as $id) {
            $id = trim((string)$id);
            if (!qrFormatoValido($id) || str_starts_with($id, QR_PREFIJO_PERSONAL) || !$this->qrDisponible($id)) {
                $racha = []; continue;
            }
            $previo = end($racha);
            if ($previo !== false && (strlen($previo) !== strlen($id) || (int)$id !== (int)$previo + 1)) $racha = [];
            $racha[] = $id;
            if (count($racha) === $n) return $racha;
        }

        // Sin racha en el banco: después del más alto de diez dígitos.
        $max = 0;
        foreach ([
            "SELECT identificador AS c FROM qr_codigos",
            "SELECT qr_codigo AS c FROM accesorios_izaje WHERE qr_codigo IS NOT NULL",
        ] as $sql) {
            try {
                foreach ($this->pdo->query($sql)->fetchAll(PDO::FETCH_COLUMN) as $c) {
                    $c = trim((string)$c);
                    if (strlen($c) === 10 && ctype_digit($c) && !str_starts_with($c, QR_PREFIJO_PERSONAL)) {
                        $max = max($max, (int)$c);
                    }
                }
            } catch (\Throwable $e) { /* tabla ausente */ }
        }
        $siguiente = $max > 0 ? $max + 1 : 1000000001;
        $racha = [];
        for ($i = 0; $i < 1000 && count($racha) < $n; $i++, $siguiente++) {
            $c = str_pad((string)$siguiente, 10, '0', STR_PAD_LEFT);
            if (str_starts_with($c, QR_PREFIJO_PERSONAL) || !$this->qrDisponible($c)) { $racha = []; continue; }
            $racha[] = $c;
        }
        return count($racha) === $n ? $racha : [];
    }

    /**
     * Alta única de los tipos base. La marca de aplicado se guarda aparte para
     * no reponer lo que Calidad haya decidido quitar: sin ella, un tipo borrado
     * reaparecería en la siguiente petición.
     */
    private function seedTipos(): void {
        // La tabla de marcas la crea cargarMarcas(). Sin ella no se puede
        // sembrar sin arriesgar reponer lo borrado.
        if (!$this->marcasOk) return;

        foreach (self::TIPOS_BASE as $clave => $nombre) {
            // Las marcas ya se leyeron todas juntas: lo aplicado no cuesta
            // ninguna consulta más.
            if ($this->marcado($clave)) continue;
            try {
                // Puede existir ya con ese nombre si alguien lo capturó a mano.
                $dup = $this->pdo->prepare("SELECT id FROM accesorios_tipos WHERE UPPER(TRIM(nombre)) = ?");
                $dup->execute([$nombre]);
                if (!$dup->fetch()) {
                    $this->pdo->prepare("INSERT INTO accesorios_tipos (nombre) VALUES (?)")->execute([$nombre]);
                }
                $this->pdo->prepare("INSERT INTO accesorios_tipos_seed (clave) VALUES (?)")->execute([$clave]);
                $this->marcas[$clave] = 0;
            } catch (\Throwable $e) {
                // Cada tipo va aislado: que uno falle no impide sembrar el resto.
                error_log("[Accesorios] seedTipos ($clave): " . $e->getMessage());
            }
        }

        // Los grilletes ya capturados se marcan una sola vez. Con su propia
        // marca, para que quitar la casilla a mano no se deshaga sola.
        try {
            // Cada familia lleva su propia marca, así que agregar una nueva no
            // vuelve a tocar las que ya se sembraron: si a un grillete le
            // quitaron la casilla a mano, se queda sin ella.
            $upd = null;
            foreach (self::PREFIJOS_CODIGO_UNICO as $prefijo) {
                $clave = self::claveSiembra($prefijo);
                if ($this->marcado($clave) || !$this->ensureTipoCodigoUnico()) continue;

                $upd = $upd ?: $this->pdo->prepare(
                    "UPDATE accesorios_tipos SET codigo_unico = 1 WHERE UPPER(TRIM(nombre)) LIKE ?"
                );
                $upd->execute([$prefijo . '%']);
                $this->pdo->prepare("INSERT INTO accesorios_tipos_seed (clave) VALUES (?)")->execute([$clave]);
                $this->marcas[$clave] = 0;
            }
        } catch (\Throwable $e) {
            error_log('[Accesorios] seedTipos (codigo_unico): ' . $e->getMessage());
        }
    }

    /**
     * Valores ya capturados en marca, modelo, capacidad y medidas, para
     * ofrecerlos como sugerencia al escribir.
     *
     * Van ordenados por uso: lo que más se ha capturado sale primero, que es lo
     * que casi siempre se busca. Si se indica el tipo de accesorio, sus valores
     * encabezan la lista —la medida de una eslinga no se parece a la de un
     * grillete— y detrás va el resto, por si el equipo se capturó antes bajo
     * otro tipo.
     */
    public function sugerenciasAcc(int $tipoId = 0): array {
        $this->ensureAccIzajeQrColumn();
        $campos = ['marca', 'modelo', 'capacidad', 'medidas'];
        $out    = [];

        foreach ($campos as $campo) {
            $lista = [];
            // Primero los del tipo indicado, después todos: al unir se quitan
            // los repetidos conservando ese orden.
            $consultas = [];
            if ($tipoId > 0) $consultas[] = [$tipoId];
            $consultas[] = [0];

            foreach ($consultas as [$filtro]) {
                $sql = "SELECT `$campo` AS v, COUNT(*) AS n
                        FROM accesorios_izaje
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
                    error_log("[Accesorios] sugerencias $campo: " . $e->getMessage());
                }
            }
            $out[$campo] = array_slice($lista, 0, 200);
        }

        return ['status' => 'success', 'data' => $out];
    }

    // ── Catálogo de tipos (público autenticado) ────────────
    public function listarTipos(): array {
        $col  = $this->ensureTipoCodigoUnico() ? 'codigo_unico' : '0 AS codigo_unico';
        $cmp  = $this->ensureTipoCodigoCampos() ? 'codigo_unico_campos' : "'' AS codigo_unico_campos";
        $rows = $this->pdo->query(
            "SELECT id, nombre, $col, $cmp FROM accesorios_tipos WHERE activo = 1 ORDER BY nombre"
        )->fetchAll();
        return ['status' => 'success', 'data' => $this->conCampos($rows)];
    }

    /**
     * Completa el conjunto de campos para las filas que vengan del modo viejo.
     *
     * Un tipo guardado antes de la columna trae codigo_unico = 1 y el conjunto
     * vacío; la pantalla necesita ver los tres marcados, no ninguno.
     */
    private function conCampos(array $rows): array {
        foreach ($rows as &$r) {
            $campos = self::normalizarCampos((string)($r['codigo_unico_campos'] ?? ''));
            if (!$campos && (int)($r['codigo_unico'] ?? 0) === 1) $campos = self::CAMPOS_CODIGO;
            $r['campos_codigo'] = $campos;
        }
        unset($r);
        return $rows;
    }

    // ── Catálogo de tipos (admin — incluye inactivos) ──────
    public function listarTiposAdmin(): array {
        $col  = $this->ensureTipoCodigoUnico() ? 'codigo_unico' : '0 AS codigo_unico';
        $cmp  = $this->ensureTipoCodigoCampos() ? 'codigo_unico_campos' : "'' AS codigo_unico_campos";
        $rows = $this->pdo->query(
            "SELECT id, nombre, activo, $col, $cmp, fecha_creacion FROM accesorios_tipos ORDER BY nombre"
        )->fetchAll();
        return ['status' => 'success', 'data' => $this->conCampos($rows)];
    }

    /**
     * Interpreta lo que manda la pantalla y devuelve [campos, codigo_unico].
     *
     * Acepta las dos formas: el conjunto nuevo y la casilla de siempre, porque
     * la app móvil y cualquier integración vieja siguen mandando codigo_unico
     * a secas y no deben romperse.
     *
     * codigo_unico se mantiene en 1 cuando hay dos o más campos compartidos:
     * hay lugares que todavía lo leen, y dejarlo desfasado haría que un tipo
     * se comportara distinto según quién lo consulte.
     */
    private function camposDesdePayload(array $payload, string $nombre): array {
        if (array_key_exists('campos_codigo', $payload)) {
            $campos = self::normalizarCampos($payload['campos_codigo']);
        } elseif (array_key_exists('codigo_unico', $payload)) {
            $campos = !empty($payload['codigo_unico']) ? self::CAMPOS_CODIGO : [];
        } else {
            // Sin instrucción: una familia sin serie de fábrica nace con los
            // tres compartidos, que es como se comportaba antes.
            $campos = self::esFamiliaCodigoUnico($nombre) ? self::CAMPOS_CODIGO : [];
        }
        // Una sola casilla no comparte con nadie.
        if (count($campos) < 2) $campos = [];
        return [$campos, $campos ? 1 : 0];
    }

    // ── Crear tipo ─────────────────────────────────────────
    public function crearTipo(array $payload): array {
        $nombre = trim($payload['nombre'] ?? '');
        if (!$nombre) return ['status' => 'error', 'message' => 'El nombre es requerido.'];

        $dup = $this->pdo->prepare("SELECT id FROM accesorios_tipos WHERE nombre = ?");
        $dup->execute([$nombre]);
        if ($dup->fetch()) return ['status' => 'error', 'message' => 'Ya existe un tipo con ese nombre.'];

        [$campos, $unico] = $this->camposDesdePayload($payload, $nombre);

        if ($this->ensureTipoCodigoCampos()) {
            $this->pdo->prepare(
                "INSERT INTO accesorios_tipos (nombre, codigo_unico, codigo_unico_campos) VALUES (?,?,?)"
            )->execute([$nombre, $unico, implode(',', $campos)]);
        } elseif ($this->ensureTipoCodigoUnico()) {
            $this->pdo->prepare("INSERT INTO accesorios_tipos (nombre, codigo_unico) VALUES (?,?)")
                ->execute([$nombre, $unico]);
        } else {
            $this->pdo->prepare("INSERT INTO accesorios_tipos (nombre) VALUES (?)")->execute([$nombre]);
        }
        return ['status' => 'success', 'message' => 'Tipo creado.', 'id' => (int)$this->pdo->lastInsertId()];
    }

    // ── Editar tipo ────────────────────────────────────────
    public function editarTipo(array $payload): array {
        $id     = (int)($payload['id'] ?? 0);
        $nombre = trim($payload['nombre'] ?? '');
        if (!$id || !$nombre) return ['status' => 'error', 'message' => 'id y nombre son requeridos.'];

        $dup = $this->pdo->prepare("SELECT id FROM accesorios_tipos WHERE nombre = ? AND id != ?");
        $dup->execute([$nombre, $id]);
        if ($dup->fetch()) return ['status' => 'error', 'message' => 'Ya existe otro tipo con ese nombre.'];

        $activo = isset($payload['activo']) ? (int)$payload['activo'] : 1;
        [$campos, $unico] = $this->camposDesdePayload($payload, $nombre);

        if ($this->ensureTipoCodigoCampos()) {
            $this->pdo->prepare(
                "UPDATE accesorios_tipos SET nombre = ?, activo = ?, codigo_unico = ?, codigo_unico_campos = ?
                  WHERE id = ?"
            )->execute([$nombre, $activo, $unico, implode(',', $campos), $id]);
        } elseif ($this->ensureTipoCodigoUnico()) {
            $this->pdo->prepare("UPDATE accesorios_tipos SET nombre = ?, activo = ?, codigo_unico = ? WHERE id = ?")
                ->execute([$nombre, $activo, $unico, $id]);
        } else {
            $this->pdo->prepare("UPDATE accesorios_tipos SET nombre = ?, activo = ? WHERE id = ?")
                ->execute([$nombre, $activo, $id]);
        }

        return ['status' => 'success', 'message' => 'Tipo actualizado.'];
    }

    // ── Eliminar tipo ──────────────────────────────────────
    public function eliminarTipo(array $payload): array {
        $id = (int)($payload['id'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'id requerido.'];

        // Un tipo con piezas capturadas no se borra: la llave foránea (ON
        // DELETE SET NULL) dejaba esas piezas sin tipo, y sus documentos y la
        // validación pública pasaban a decir sólo «Accesorio de Izaje». Se
        // desactiva: deja de ofrecerse al capturar y las piezas conservan su
        // descripción.
        $uso = $this->pdo->prepare("SELECT COUNT(*) FROM accesorios_izaje WHERE tipo_id = ?");
        $uso->execute([$id]);
        $piezas = (int)$uso->fetchColumn();
        if ($piezas > 0) {
            $this->pdo->prepare("UPDATE accesorios_tipos SET activo = 0 WHERE id = ?")->execute([$id]);
            return ['status' => 'success', 'desactivado' => true, 'piezas' => $piezas,
                    'message' => "El tipo lo usan $piezas pieza(s) ya capturada(s): se desactivó en lugar de borrarlo, "
                               . 'para que conserven su descripción. Ya no aparece al capturar.'];
        }

        $this->pdo->prepare("DELETE FROM accesorios_tipos WHERE id = ?")->execute([$id]);
        return ['status' => 'success', 'message' => 'Tipo eliminado.'];
    }

    // ── Crear sesión (cliente + ubicación + fecha) ─────────
    public function crearSesion(array $payload, string $usuario): array {
        $cliente = textoEstandar($payload['cliente'] ?? '');
        $fecha   = trim($payload['fecha']   ?? '');  // DD/MM/YYYY
        $coords  = trim($payload['coordenadas'] ?? '');
        $dir     = formatoDireccion($payload['direccion'] ?? '');

        if (!$cliente) return ['status' => 'error', 'message' => 'El cliente es requerido.'];
        if (!$fecha)   return ['status' => 'error', 'message' => 'La fecha es requerida.'];

        // DD/MM/AAAA (lo que manda la app) o AAAA-MM-DD → Y-m-d. Se valida
        // ANTES de pedir el folio: con una fecha inválida el INSERT fallaba
        // después de dar de alta al cliente y apartar el consecutivo.
        $fechaOk = $this->fechaIso($fecha);
        if ($fechaOk === null) {
            return ['status' => 'error', 'message' => "La fecha «{$fecha}» no es válida. Usa dd/mm/aaaa."];
        }
        $fecha = $fechaOk;

        $control = generarControl($this->pdo, $cliente);

        $this->pdo->prepare(
            "INSERT INTO accesorios_sesiones (cliente, fecha, coordenadas, direccion, usuario, control)
             VALUES (?, ?, ?, ?, ?, ?)"
        )->execute([$cliente, $fecha, $coords, $dir, $usuario, $control]);
        $sesionId = (int)$this->pdo->lastInsertId();
        $this->guardarEquipoKit($sesionId, $payload);

        return ['status' => 'success', 'sesion_id' => $sesionId, 'control' => $control];
    }

    // ── Guardar un accesorio (multipart) ───────────────────
    /**
     * @param bool $permitirCerrada Calidad puede agregar accesorios a una sesión
     *        ya enviada o emitida (mismo permiso que en arneses); el inspector
     *        sólo mientras el expediente siga abierto.
     */
    public function guardarAccesorio(array $post, array $files, string $usuario, bool $permitirCerrada = false): array {
        $this->ensureAccIzajeQrColumn();
        $this->ensureAccSesionesColumns();
        $sesionId = (int)($post['sesion_id'] ?? 0);
        if (!$sesionId) return ['status' => 'error', 'message' => 'sesion_id requerido.'];

        $chk = $this->pdo->prepare("SELECT id, estatus FROM accesorios_sesiones WHERE id = ?");
        $chk->execute([$sesionId]);
        $ses = $chk->fetch();
        if (!$ses) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        $abierta = in_array((string)$ses['estatus'], self::ABIERTOS, true);
        if (!$abierta && !$permitirCerrada) {
            return ['status' => 'error', 'message' => 'La sesión ya fue aprobada; no admite nuevos accesorios.'];
        }

        $tipoId = ($post['tipo_id'] ?? '') !== '' ? (int)$post['tipo_id'] : null;
        // Un estado que no es CUMPLE ni NO CUMPLE no se guarda como CUMPLE: eso
        // certificaría una pieza cuyo resultado nadie dio. Si el campo no viene
        // se conserva el valor por omisión de siempre (las pantallas lo mandan).
        $estado = array_key_exists('estado', $post)
            ? mb_strtoupper(trim((string)$post['estado']), 'UTF-8') : 'CUMPLE';
        if (!in_array($estado, ['CUMPLE', 'NO CUMPLE'], true)) {
            return ['status' => 'error', 'message' => 'Estado no válido. Use CUMPLE o NO CUMPLE.'];
        }

        $qrCodigo = trim($post['qr_codigo'] ?? '');
        $idAcc    = textoEstandar($post['id_accesorio'] ?? '');
        $serie    = textoEstandar($post['serie']        ?? '');

        // Grilletes y demás tipos de código único: etiqueta, serie y QR son el
        // mismo dato, se capture por donde se capture.
        $qrFueraDeFormato = false;
        $camposUnicos = $this->tipoCodigoCampos($tipoId);
        if (count($camposUnicos) >= 2) {
            [$idAcc, $serie, $qrCodigo, $qrFueraDeFormato] =
                $this->unificarCodigos($idAcc, $serie, $qrCodigo, $camposUnicos);
        }

        if ($qrCodigo !== '' && !qrFormatoValido($qrCodigo))
            return ['status' => 'error', 'message' => qrMensajeFormato()];
        // Igual que en asignarQrAccesorio: un código de la serie de personal no
        // puede acabar en un accesorio.
        if ($qrCodigo !== '' && qrEsDeSerie($qrCodigo, QR_PREFIJO_PERSONAL))
            return ['status' => 'error', 'message' =>
                'Ese código pertenece a la serie de personal (empieza con ' . QR_PREFIJO_PERSONAL . '); no puede asignarse a un accesorio.'];
        if ($qrCodigo !== '' && !$this->qrDisponible($qrCodigo))
            return ['status' => 'error', 'message' => avisoQrOcupado($this->pdo, $qrCodigo)];

        // El orden sigue al último, no al total: si Calidad borró un renglón
        // intermedio, contar daría un número ya ocupado y dos accesorios
        // acabarían compartiendo posición en el informe.
        $cntStmt = $this->pdo->prepare("SELECT COALESCE(MAX(orden),0) FROM accesorios_izaje WHERE sesion_id = ?");
        $cntStmt->execute([$sesionId]);
        $orden = (int)$cntStmt->fetchColumn() + 1;

        $this->pdo->prepare(
            "INSERT INTO accesorios_izaje
             (sesion_id, id_accesorio, tipo_id, marca, modelo, serie, capacidad, medidas, estado, orden, qr_codigo, componentes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )->execute([
            $sesionId,
            $idAcc,
            $tipoId,
            textoEstandar($post['marca']    ?? ''),
            textoEstandar($post['modelo']   ?? ''),
            $serie,
            textoEstandar($post['capacidad']?? ''),
            textoEstandar($post['medidas']  ?? ''),
            $estado,
            $orden,
            $qrCodigo ?: null,
            $this->normalizarComponentes($post['componentes'] ?? ''),
        ]);

        $accesorioId = (int)$this->pdo->lastInsertId();
        $this->ocuparQr((string)$qrCodigo);

        // Handle photos (max 6, multipart files['fotos'])
        $fotosArr = $files['fotos'] ?? [];
        if (!empty($fotosArr['tmp_name'])) {
            if (!is_array($fotosArr['tmp_name'])) {
                // Single file — normalize
                $fotosArr = [
                    'tmp_name' => [$fotosArr['tmp_name']],
                    'name'     => [$fotosArr['name']],
                    'error'    => [$fotosArr['error']],
                ];
            }

            $uploadDir = __DIR__ . '/../uploads/accesorios/' . $sesionId . '/';
            if (!is_dir($uploadDir) && !mkdir($uploadDir, 0755, true)) {
                // Photos directory could not be created — skip silently, data is saved
            } else {
                $fotoOrden = 1;
                foreach ($fotosArr['tmp_name'] as $i => $tmpName) {
                    if (($fotosArr['error'][$i] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) continue;
                    if ($fotoOrden > 6) break;

                    $ext = strtolower(pathinfo($fotosArr['name'][$i] ?? '', PATHINFO_EXTENSION));
                    if (!in_array($ext, ['jpg','jpeg','png','webp','heic'])) continue;

                    // Verificar MIME real
                    $finfo = finfo_open(FILEINFO_MIME_TYPE);
                    $mime  = finfo_file($finfo, $tmpName);
                    finfo_close($finfo);
                    $allowedMimes = ['image/jpeg','image/png','image/webp'];
                    if (!in_array($mime, $allowedMimes, true) || !getimagesize($tmpName)) continue;

                    $fname = "acc_{$accesorioId}_{$fotoOrden}.{$ext}";
                    if (move_uploaded_file($tmpName, $uploadDir . $fname)) {
                        $url = "uploads/accesorios/{$sesionId}/{$fname}";
                        $this->pdo->prepare(
                            "INSERT INTO accesorios_fotos (accesorio_id, url, orden) VALUES (?, ?, ?)"
                        )->execute([$accesorioId, $url, $fotoOrden]);
                        $fotoOrden++;
                    }
                }
            }
        }

        // Return tipo nombre for display in the list
        $tipoNombre = '';
        if ($tipoId) {
            $tn = $this->pdo->prepare("SELECT nombre FROM accesorios_tipos WHERE id = ?");
            $tn->execute([$tipoId]);
            $tipoNombre = (string)($tn->fetchColumn() ?: '');
        }

        return [
            'status'      => 'success',
            'message'     => $qrFueraDeFormato
                ? 'Accesorio guardado. El código quedó como etiqueta y serie, pero no como QR: la placa lleva 9 o 10 dígitos.'
                : 'Accesorio guardado.',
            'id'          => $accesorioId,
            'tipo_nombre' => $tipoNombre,
            'qr_codigo'   => $qrCodigo ?: null,
            // Si se agregó a una sesión ya cerrada, los documentos vigentes
            // quedaron incompletos: hay que volver a emitirlos.
            'reemitir'    => !$abierta,
        ];
    }

    // ── Sesión preparada: el inspector la completa y la envía ──

    /** La sesión, si es un borrador de este inspector; null si no. */
    private function borradorDe(int $id, string $usuario): ?array {
        $this->ensureAccSesionesColumns();
        $st = $this->pdo->prepare("SELECT id, cliente, control, estatus, usuario FROM accesorios_sesiones WHERE id = ?");
        $st->execute([$id]);
        $s = $st->fetch();
        if (!$s || (string)$s['estatus'] !== self::BORRADOR) return null;
        if (strcasecmp((string)$s['usuario'], $usuario) !== 0) return null;
        return $s;
    }

    /**
     * Cliente, fecha y lugar de una sesión preparada: lo que la precarga no
     * puede saber y el inspector pone al abrirla.
     */
    public function completarSesionPreparada(array $p, string $usuario): array {
        $id = (int)($p['sesion_id'] ?? 0);
        if (!$this->borradorDe($id, $usuario)) {
            return ['status' => 'error', 'message' => 'La sesión ya no está por enviar o no es tuya.'];
        }
        $cliente = textoEstandar($p['cliente'] ?? '');
        if ($cliente === '') return ['status' => 'error', 'message' => 'El cliente es requerido.'];

        $fecha = $this->fechaIso($p['fecha'] ?? '') ?: date('Y-m-d');
        $this->pdo->prepare(
            "UPDATE accesorios_sesiones SET cliente = ?, fecha = ?, coordenadas = ?, direccion = ? WHERE id = ?"
        )->execute([
            $cliente, $fecha,
            trim((string)($p['coordenadas'] ?? '')),
            formatoDireccion($p['direccion'] ?? ''),
            $id,
        ]);
        $this->guardarEquipoKit($id, $p);
        return ['status' => 'success'];
    }

    /** Campos del equipo al que pertenecen los accesorios (kit), como se capturan. */
    private const CAMPOS_KIT = ['equipo_tipo', 'equipo_marca', 'equipo_modelo', 'equipo_serie', 'equipo_id'];

    /** Guarda el equipo del kit si vienen sus datos; si no viene ninguno, no toca nada. */
    private function guardarEquipoKit(int $sesionId, array $p): void {
        if (!$sesionId || !array_intersect(self::CAMPOS_KIT, array_keys($p))) return;
        $this->ensureAccSesionesColumns();
        $sets = []; $vals = [];
        foreach (self::CAMPOS_KIT as $c) {
            if (!array_key_exists($c, $p)) continue;
            $sets[] = "$c = ?";
            $vals[] = textoEstandar((string)$p[$c]) ?: null;
        }
        $vals[] = $sesionId;
        try {
            $this->pdo->prepare("UPDATE accesorios_sesiones SET " . implode(', ', $sets) . " WHERE id = ?")->execute($vals);
        } catch (\Throwable $e) {
            error_log('[Accesorios] guardarEquipoKit: ' . $e->getMessage());
        }
    }

    /**
     * El equipo del kit en una línea: «GRÚA HIDRÁULICA · ALTEC AC18-70B · No. de
     * serie 0507EP0120 · No. económico 04». Vacío si la sesión no es de un kit.
     */
    public static function textoEquipoKit(array $s): string {
        $tipo   = trim((string)($s['equipo_tipo'] ?? ''));
        $marca  = trim((string)($s['equipo_marca'] ?? '') . ' ' . (string)($s['equipo_modelo'] ?? ''));
        $serie  = trim((string)($s['equipo_serie'] ?? ''));
        $econ   = trim((string)($s['equipo_id'] ?? ''));
        if ($tipo === '' && $marca === '' && $serie === '' && $econ === '') return '';
        $partes = array_filter([$tipo ?: 'EQUIPO', $marca,
                                $serie !== '' ? 'No. de serie ' . $serie : '',
                                $econ  !== '' ? 'No. económico ' . $econ : '']);
        return implode(' · ', $partes);
    }

    /**
     * El inspector manda a Calidad la sesión preparada. Aquí nace su folio: se
     * arma con el cliente, que la precarga no conocía, y armarlo antes habría
     * dado de alta un cliente sin nombre.
     */
    public function enviarSesionPreparada(int $id, string $usuario): array {
        $s = $this->borradorDe($id, $usuario);
        if (!$s) return ['status' => 'error', 'message' => 'La sesión ya no está por enviar o no es tuya.'];
        if (trim((string)$s['cliente']) === '') {
            return ['status' => 'error', 'message' => 'Falta el cliente de la sesión.'];
        }
        $n = $this->pdo->prepare("SELECT COUNT(*) FROM accesorios_izaje WHERE sesion_id = ?");
        $n->execute([$id]);
        if ((int)$n->fetchColumn() === 0) {
            return ['status' => 'error', 'message' => 'La sesión no tiene accesorios.'];
        }

        $control = trim((string)$s['control']) !== '' ? (string)$s['control'] : generarControl($this->pdo, (string)$s['cliente']);
        $this->pdo->prepare(
            "UPDATE accesorios_sesiones SET estatus = 'PENDIENTE', control = ? WHERE id = ? AND estatus = ?"
        )->execute([$control, $id, self::BORRADOR]);
        $this->historial($usuario, $id, self::BORRADOR, 'PENDIENTE');
        return ['status' => 'success', 'control' => $control, 'message' => 'Sesión enviada a Calidad.'];
    }

    // ── Mis sesiones de accesorios (filtradas por inspector) ──
    public function getMisSesiones(string $usuario): array {
        $this->ensureEstatusColumn('accesorios_sesiones');
        $stmt = $this->pdo->prepare(
            "SELECT s.id, s.cliente, s.control, s.estatus,
                    DATE_FORMAT(s.fecha,'%d/%m/%Y') AS fecha,
                    s.coordenadas, s.direccion, s.usuario,
                    s.informe_url, s.qr_codigo,
                    DATE_FORMAT(s.fecha_registro,'%d/%m/%Y %H:%i') AS fecha_registro,
                    COUNT(a.id)                  AS total,
                    SUM(a.estado = 'CUMPLE')     AS cumple,
                    SUM(a.estado = 'NO CUMPLE')  AS no_cumple
             FROM accesorios_sesiones s
             LEFT JOIN accesorios_izaje a ON a.sesion_id = s.id
             WHERE s.usuario = ?
             GROUP BY s.id
             ORDER BY s.fecha_registro DESC"
        );
        $stmt->execute([$usuario]);
        return ['status' => 'success', 'data' => $stmt->fetchAll()];
    }

    // ── Buscar accesorios individuales por cualquier atributo ──
    public function buscarAccesorios(string $q, string $filtroEstatus = '', string $idCliente = ''): array {
        $q = trim($q);
        if (strlen($q) < 2) return ['status' => 'success', 'data' => []];

        $like   = '%' . $q . '%';
        $params = [$like, $like, $like, $like, $like, $like, $like, $like, $like, $like];
        $where  = "(a.id_accesorio LIKE ? OR a.marca LIKE ? OR a.modelo LIKE ?
                    OR a.serie LIKE ? OR a.capacidad LIKE ? OR a.medidas LIKE ?
                    OR a.estado LIKE ? OR a.qr_codigo LIKE ?
                    OR COALESCE(t.nombre,'') LIKE ? OR s.cliente LIKE ?)";

        if ($filtroEstatus === 'APROBADO_CALIDAD') {
            $where .= " AND s.estatus IN ('APROBADO_CALIDAD','EMITIDO')";
        } elseif ($filtroEstatus) {
            $where .= " AND s.estatus = " . $this->pdo->quote($filtroEstatus);
        }
        $where .= " AND s.estatus <> '" . self::BORRADOR . "'";

        if ($idCliente) {
            $where   .= " AND s.control LIKE ?";
            $params[] = $idCliente . '-%';
        }

        // El certificado propio de la pieza, cuando se emitió uno por accesorio.
        // La columna puede no existir todavía: nombrarla a secas dejaría al
        // cliente sin buscador de accesorios hasta que corra la migración.
        // Sólo de piezas que cumplen: una que pasó a NO CUMPLE no puede seguir
        // ofreciendo el certificado de una emisión anterior.
        $colCert = $this->hayColumna('accesorios_izaje', 'cert_url')
            ? "CASE WHEN a.estado = 'CUMPLE' THEN a.cert_url ELSE NULL END AS cert_pieza_url"
            : "'' AS cert_pieza_url";

        $stmt = $this->pdo->prepare(
            "SELECT a.id, a.id_accesorio, COALESCE(t.nombre,'') AS tipo_nombre,
                    a.marca, a.modelo, a.serie, a.capacidad, a.medidas, a.estado, a.qr_codigo,
                    {$colCert},
                    s.id AS sesion_id, s.cliente, s.control, s.estatus,
                    DATE_FORMAT(s.fecha,'%d/%m/%Y') AS fecha,
                    s.cert_url, s.informe_url, s.informe_cumple_url, s.qr_codigo AS sesion_qr
             FROM accesorios_izaje a
             JOIN accesorios_sesiones s ON s.id = a.sesion_id
             LEFT JOIN accesorios_tipos t ON t.id = a.tipo_id
             WHERE {$where}
             ORDER BY s.fecha DESC, a.orden
             LIMIT 100"
        );
        $stmt->execute($params);
        return ['status' => 'success', 'data' => $stmt->fetchAll()];
    }

    // ── Listar sesiones con resumen de accesorios ──────────
    public function listarSesiones(string $soloEstatus = ''): array {
        $this->ensureEstatusColumn('accesorios_sesiones');
        if ($soloEstatus === 'APROBADO_CALIDAD') {
            $where = "WHERE s.estatus IN ('APROBADO_CALIDAD','EMITIDO')";
        } elseif ($soloEstatus) {
            $where = "WHERE s.estatus = " . $this->pdo->quote($soloEstatus);
        } else {
            // Lo que el inspector todavía no envía no le toca a Calidad.
            $where = "WHERE s.estatus <> '" . self::BORRADOR . "'";
        }
        // Cuántos documentos ve el cliente, para no tener que abrir la sesión
        // para descubrir que uno está retirado. Las columnas se nombran sólo si
        // existen: en una base sin migrar la lista debe seguir cargando.
        $cols = [];
        foreach (['cert_url', 'informe_url', 'informe_cumple_url', 'docs_ocultos'] as $c) {
            $cols[] = $this->hayColumna('accesorios_sesiones', $c)
                ? "s.$c" : ($c === 'docs_ocultos' ? "'' AS docs_ocultos" : "NULL AS $c");
        }
        $extra = implode(', ', $cols);
        $rows = $this->pdo->query(
            "SELECT s.id, s.cliente, s.control, s.estatus,
                    DATE_FORMAT(s.fecha,'%d/%m/%Y') AS fecha,
                    s.coordenadas, s.usuario,
                    DATE_FORMAT(s.fecha_registro,'%d/%m/%Y %H:%i') AS fecha_registro,
                    {$extra},
                    COUNT(a.id)                                           AS total,
                    SUM(a.estado = 'CUMPLE')                              AS cumple,
                    SUM(a.estado = 'NO CUMPLE')                           AS no_cumple
             FROM accesorios_sesiones s
             LEFT JOIN accesorios_izaje a ON a.sesion_id = s.id
             {$where}
             GROUP BY s.id
             ORDER BY s.fecha_registro DESC"
        )->fetchAll();

        // Se resume aquí para que la pantalla no repita la regla: un documento
        // cuenta como visible sólo si existe y no está retirado.
        foreach ($rows as &$r) {
            $ocultos = self::normalizarDocs((string)($r['docs_ocultos'] ?? ''));
            $r['portal_total']   = 0;
            $r['portal_visible'] = 0;
            foreach (self::DOC_COLUMNA as $doc => $col) {
                if (trim((string)($r[$col] ?? '')) === '') continue;
                $r['portal_total']++;
                if (!in_array($doc, $ocultos, true)) $r['portal_visible']++;
            }
        }
        unset($r);

        return ['status' => 'success', 'data' => $rows];
    }

    // ── Detalle de una sesión con sus accesorios ───────────
    public function detalleSesion(int $id): array {
        $this->ensureAccSesionesColumns();
        $chk = $this->pdo->prepare(
            "SELECT id, cliente, control, estatus,
                    DATE_FORMAT(fecha,'%d/%m/%Y') AS fecha,
                    DATE_FORMAT(fecha,'%Y-%m-%d')  AS fecha_iso,
                    coordenadas, direccion, usuario, qr_codigo,
                    correo, motivo, inspector_firma, inspector_usuario,
                    informe_url, cert_url, informe_cumple_url,
                    cert_manual_url, informe_manual_url,
                    equipo_tipo, equipo_marca, equipo_modelo, equipo_serie, equipo_id
             FROM accesorios_sesiones WHERE id = ?"
        );
        $chk->execute([$id]);
        $sesion = $chk->fetch();
        if (!$sesion) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        // Como debe imprimirse, aunque se haya guardado antes de corregir las
        // mayúsculas con acento y el formato de la dirección.
        $sesion['cliente'] = textoEstandar($sesion['cliente'] ?? '');
        if (!empty($sesion['direccion'])) $sesion['direccion'] = direccionImprimible($sesion['direccion']);

        // cert_url puede no existir todavía: nombrarla a secas rompería la
        // consulta y dejaría sin abrir el detalle de la sesión.
        $colCert = $this->hayColumna('accesorios_izaje', 'cert_url')
            ? 'a.cert_url' : "'' AS cert_url";
        $stmt = $this->pdo->prepare(
            "SELECT a.id, a.id_accesorio, a.tipo_id, t.nombre AS tipo_nombre,
                    a.marca, a.modelo, a.serie, a.capacidad, a.medidas,
                    a.estado, a.orden, a.qr_codigo, a.componentes, {$colCert},
                    COUNT(f.id) AS total_fotos
             FROM accesorios_izaje a
             LEFT JOIN accesorios_tipos t ON t.id = a.tipo_id
             LEFT JOIN accesorios_fotos f ON f.accesorio_id = a.id
             WHERE a.sesion_id = ?
             GROUP BY a.id
             ORDER BY a.orden"
        );
        $stmt->execute([$id]);
        $accesorios = $stmt->fetchAll();

        // Cargar URLs de fotos por accesorio
        $fotoStmt = $this->pdo->prepare(
            "SELECT accesorio_id, url FROM accesorios_fotos WHERE accesorio_id IN
             (SELECT id FROM accesorios_izaje WHERE sesion_id = ?) ORDER BY orden"
        );
        $fotoStmt->execute([$id]);
        $fotoMap = [];
        foreach ($fotoStmt->fetchAll() as $f) {
            $fotoMap[$f['accesorio_id']][] = $f['url'];
        }
        foreach ($accesorios as &$acc) {
            $acc['fotos'] = $fotoMap[$acc['id']] ?? [];
            // Como se imprime: texto estándar aunque se haya guardado distinto.
            foreach (['tipo_nombre', 'id_accesorio', 'marca', 'modelo', 'serie', 'capacidad', 'medidas', 'componentes'] as $c) {
                if (isset($acc[$c]) && is_string($acc[$c])) $acc[$c] = textoEstandar($acc[$c]);
            }
        }
        unset($acc);

        $sesion['accesorios'] = $accesorios;
        // Qué ve hoy el cliente de esta sesión. Se resuelve aparte y no en el
        // SELECT: si la columna no existe, la pantalla debe seguir abriendo.
        $sesion['portal'] = $this->estadoPortalAcc($id);

        return ['status' => 'success', 'data' => $sesion];
    }

    // ── Editar accesorio inspeccionado ────────────────────
    public function editarAccesorio(array $payload): array {
        $this->ensureAccIzajeQrColumn();
        $id        = (int)($payload['id']           ?? 0);
        $tipoId    = (int)($payload['tipo_id']       ?? 0) ?: null;
        $idAcc     = textoEstandar($payload['id_accesorio']   ?? '');
        $marca     = textoEstandar($payload['marca']          ?? '');
        $modelo    = textoEstandar($payload['modelo']         ?? '');
        $serie     = textoEstandar($payload['serie']          ?? '');
        $capacidad = textoEstandar($payload['capacidad']      ?? '');
        $medidas   = textoEstandar($payload['medidas']        ?? '');
        $estado    = trim($payload['estado']         ?? '');
        $qrCodigo  = trim($payload['qr_codigo']      ?? '');
        $comps     = $this->normalizarComponentes($payload['componentes'] ?? '');

        if ($id <= 0) return ['status' => 'error', 'message' => 'id requerido.'];

        if ($estado && !in_array($estado, ['CUMPLE','NO CUMPLE'], true))
            return ['status' => 'error', 'message' => 'Estado no válido. Use CUMPLE o NO CUMPLE.'];

        // En los tipos de código único —los grilletes— los tres campos son el
        // mismo dato: se unifican aquí también, no sólo en pantalla, para que
        // no lleguen distintos por otra vía.
        $qrFueraDeFormato = false;
        $camposUnicos = $this->tipoCodigoCampos($tipoId);
        if (count($camposUnicos) >= 2) {
            [$idAcc, $serie, $qrCodigo, $qrFueraDeFormato] =
                $this->unificarCodigos($idAcc, $serie, $qrCodigo, $camposUnicos);
        }

        if ($qrCodigo !== '' && !qrFormatoValido($qrCodigo))
            return ['status' => 'error', 'message' => qrMensajeFormato()];

        $chk = $this->pdo->prepare(
            "SELECT a.*, s.estatus AS sesion_estatus
               FROM accesorios_izaje a LEFT JOIN accesorios_sesiones s ON s.id = a.sesion_id
              WHERE a.id = ?"
        );
        $chk->execute([$id]);
        $row = $chk->fetch();
        if (!$row) return ['status' => 'error', 'message' => 'Accesorio no encontrado.'];

        // Sin estado en la petición se conserva el que tenía. Antes se escribía
        // vacío y la columna (lista cerrada CUMPLE / NO CUMPLE) lo rechazaba
        // con un error 500.
        if ($estado === '') $estado = (string)($row['estado'] ?: 'CUMPLE');

        $qrCambia = $qrCodigo !== '' && $row['qr_codigo'] !== $qrCodigo;
        // Igual que en asignarQrAccesorio: un código de la serie de personal no
        // puede acabar en un accesorio (la validación pública lo buscaría como
        // credencial de una persona).
        if ($qrCambia && qrEsDeSerie($qrCodigo, QR_PREFIJO_PERSONAL))
            return ['status' => 'error', 'message' =>
                'Ese código pertenece a la serie de personal (empieza con ' . QR_PREFIJO_PERSONAL . '); no puede asignarse a un accesorio.'];
        if ($qrCambia && !$this->qrDisponible($qrCodigo, $id))
            return ['status' => 'error',
                'message' => avisoQrOcupado($this->pdo, $qrCodigo, ['tabla' => 'accesorios_izaje', 'id' => $id])];

        // Una pieza que deja de cumplir no puede seguir mostrando su certificado
        // individual en el portal del cliente: se retira con el cambio, no
        // hasta que alguien vuelva a emitir.
        $retirarCert = $estado === 'NO CUMPLE' && !empty($row['cert_url']);

        $this->pdo->prepare(
            "UPDATE accesorios_izaje
             SET tipo_id=?, id_accesorio=?, marca=?, modelo=?, serie=?, capacidad=?, medidas=?, estado=?, qr_codigo=?, componentes=?"
             . ($retirarCert ? ", cert_url=NULL" : "") . "
             WHERE id=?"
        )->execute([$tipoId, $idAcc, $marca, $modelo, $serie, $capacidad, $medidas, $estado, $qrCodigo ?: null, $comps, $id]);
        $this->ocuparQr($qrCodigo, $row['qr_codigo'] ?? '');

        $msg = $qrFueraDeFormato
            ? 'Accesorio actualizado. El código quedó como etiqueta y serie, pero no como QR: la placa lleva 9 o 10 dígitos.'
            : 'Accesorio actualizado.';
        if ($retirarCert) {
            $msg .= ' Se retiró su certificado individual del portal del cliente: una pieza que no cumple no se certifica.';
        }
        // El certificado del lote y el informe de aprobados ya emitidos listan
        // las piezas que cumplían: con otro resultado hay que volver a emitir.
        $reemitir = ($row['sesion_estatus'] ?? '') === 'EMITIDO' && $estado !== (string)$row['estado'];
        if ($reemitir) {
            $msg .= ' La sesión ya está emitida: pide a Certificaciones que vuelva a emitir los documentos para que reflejen el cambio.';
        }

        return ['status' => 'success', 'message' => $msg, 'reemitir' => $reemitir, 'cert_retirado' => $retirarCert];
    }

    // ── Aprobar sesión → APROBADO_CALIDAD ────────────────
    public function aprobarSesion(int $id, string $usuario, string $qr, bool $sustituir = false): array {
        $this->ensureAccSesionesColumns();
        $chk = $this->pdo->prepare("SELECT id, cliente, control, qr_codigo, estatus FROM accesorios_sesiones WHERE id = ?");
        $chk->execute([$id]);
        $sesion = $chk->fetch();
        if (!$sesion) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        // RETORNADO entra aquí igual que en arneses y grúas: Certificaciones lo
        // regresó a Calidad, conserva su QR y vuelve a ser aprobable sin
        // recapturarlo. Si no se indica código, se reutiliza el reservado.
        if ($qr === '') $qr = trim((string)($sesion['qr_codigo'] ?? ''));
        if (!in_array((string)$sesion['estatus'], self::ABIERTOS, true)) {
            return ['status' => 'error', 'message' => 'Esta sesión ya fue aprobada.'];
        }

        if (!$qr) return ['status' => 'error', 'message' => 'El código QR es requerido.'];

        // El código lo captura Calidad libremente: puede no existir en el banco
        // de códigos pre-generados. Sólo se impide reutilizar uno ya asignado a
        // OTRO registro (se permite reusar el mismo de esta sesión al retornar).
        $stmtQR = $this->pdo->prepare("SELECT id, usado FROM qr_codigos WHERE identificador = ?");
        $stmtQR->execute([$qr]);
        $qrRow = $stmtQR->fetch();

        $mismoQr = ($sesion['qr_codigo'] === $qr);
        $avisoSustitucion = '';
        if ($qrRow && $qrRow['usado'] && !$mismoQr) {
            $excepto = ['tabla' => 'accesorios_sesiones', 'id' => $id];
            if ($sustituir) {
                $sus = sustituirQrDePersonal($this->pdo, $qr, $usuario);
                if (!$sus['ok']) return ['status' => 'error', 'message' => $sus['message']];
                $avisoSustitucion = ' ' . $sus['message'];
            } else {
                return respuestaQrOcupado($this->pdo, $qr, $excepto);
            }
        }
        // El banco no basta: un equipo antiguo puede traer un código que nunca
        // se registró en él, y los QR adicionales de equipo tampoco se ven ahí.
        // duenoDelQR revisa todas las tablas (como hace Calidad con equipos);
        // sin esto se aprobaba la sesión con una placa ajena y la validación
        // pública respondía «conflicto».
        if ($avisoSustitucion === '') {
            $excepto = ['tabla' => 'accesorios_sesiones', 'id' => $id];
            $dueno   = duenoDelQR($this->pdo, $qr, $excepto);
            if ($dueno !== null) {
                if ($sustituir && ($dueno['modulo'] ?? '') === 'Personal') {
                    $sus = sustituirQrDePersonal($this->pdo, $qr, $usuario);
                    if (!$sus['ok']) return ['status' => 'error', 'message' => $sus['message']];
                    $avisoSustitucion = ' ' . $sus['message'];
                } else {
                    return respuestaQrOcupado($this->pdo, $qr, $excepto);
                }
            }
        }

        // Las placas de las piezas también: una repetida (entre piezas de la
        // sesión o con otro registro) llegaba hasta aprobada.
        $choque = $this->choqueQrPiezas($id);
        if ($choque !== null) return ['status' => 'error', 'message' => $choque];

        // Generar control si la sesión no lo tiene (registros previos a migration_009)
        if (empty($sesion['control'])) {
            $control = generarControl($this->pdo, $sesion['cliente']);
            $this->pdo->prepare("UPDATE accesorios_sesiones SET control = ? WHERE id = ?")
                ->execute([$control, $id]);
        }

        $this->pdo->prepare("UPDATE accesorios_sesiones SET estatus = 'APROBADO_CALIDAD', qr_codigo = ?, motivo = NULL WHERE id = ?")
            ->execute([$qr, $id]);

        // Registrar el código como usado (lo inserta en el banco si no existía)
        qrRegistrarUsado($this->pdo, $qr);
        $this->historial($usuario, $id, (string)$sesion['estatus'], 'APROBADO_CALIDAD');

        // El aviso de la sustitución (a quién se le cambió el código de
        // personal) se perdía: se calculaba y no se devolvía.
        return ['status' => 'success', 'message' => 'Sesión aprobada y enviada a Certificaciones.' . $avisoSustitucion];
    }

    /**
     * La primera placa de pieza que no puede quedar así al aprobar: repetida
     * entre piezas de la sesión o ya puesta en otro registro (equipo, QR
     * adicional de equipo, personal, arneses u otra sesión de accesorios).
     *
     * Se revisa en bloque —una consulta por tabla, no una por pieza— porque
     * una sesión puede traer decenas de piezas.
     *
     * @return string|null El aviso para Calidad, o null si todas están bien.
     */
    private function choqueQrPiezas(int $sesionId): ?string {
        $st = $this->pdo->prepare(
            "SELECT id, id_accesorio, serie, TRIM(qr_codigo) AS qr FROM accesorios_izaje
              WHERE sesion_id = ? AND qr_codigo IS NOT NULL AND TRIM(qr_codigo) <> '' ORDER BY orden, id"
        );
        $st->execute([$sesionId]);
        $piezas = $st->fetchAll(PDO::FETCH_ASSOC);
        if (!$piezas) return null;

        $nombre = function (array $p): string {
            $n = trim((string)$p['id_accesorio']);
            if (trim((string)$p['serie']) !== '') $n .= ($n !== '' ? ' · ' : '') . 's/n ' . trim((string)$p['serie']);
            return $n !== '' ? $n : 'la pieza #' . $p['id'];
        };

        $porQr = [];
        foreach ($piezas as $p) {
            if (isset($porQr[$p['qr']])) {
                return 'La placa ' . $p['qr'] . ' está repetida en dos piezas de esta sesión ('
                     . $nombre($porQr[$p['qr']]) . ' y ' . $nombre($p) . '). Corrige una antes de aprobar.';
            }
            $porQr[$p['qr']] = $p;
        }

        $lista = array_keys($porQr);
        $marcas = implode(',', array_fill(0, count($lista), '?'));
        $consultas = [
            "SELECT qr_codigo FROM equipos WHERE qr_codigo IN ($marcas)",
            "SELECT qr FROM equipos_qr_extra WHERE qr IN ($marcas)",
            "SELECT qr_codigo FROM participantes_cursos WHERE qr_codigo IN ($marcas)",
            "SELECT qr_codigo FROM arneses_sesiones WHERE qr_codigo IN ($marcas)",
            "SELECT qr_codigo FROM arneses_items WHERE qr_codigo IN ($marcas)",
            "SELECT qr_codigo FROM accesorios_sesiones WHERE qr_codigo IN ($marcas) AND id <> " . (int)$sesionId,
            "SELECT qr_codigo FROM accesorios_izaje WHERE qr_codigo IN ($marcas) AND sesion_id <> " . (int)$sesionId,
        ];
        foreach ($consultas as $sql) {
            try {
                $q = $this->pdo->prepare($sql . ' LIMIT 1');
                $q->execute($lista);
                $ocupado = $q->fetchColumn();
            } catch (\Throwable $e) {
                continue;   // tabla de un módulo que aún no existe en esta división
            }
            if ($ocupado === false) continue;
            // La comparación de la base no distingue mayúsculas: se busca igual.
            $clave = trim((string)$ocupado);
            $p = $porQr[$clave] ?? null;
            if ($p === null) {
                foreach ($porQr as $k => $v) { if (strcasecmp((string)$k, $clave) === 0) { $p = $v; break; } }
            }
            if ($p !== null) {
                return 'Placa ' . $p['qr'] . ' de ' . $nombre($p) . ': '
                     . avisoQrOcupado($this->pdo, $p['qr'], ['tabla' => 'accesorios_izaje', 'id' => (int)$p['id']]);
            }
        }
        return null;
    }

    // ── Devolver sesión al inspector → DEVUELTO ─────────
    public function devolverSesion(int $id, string $usuario, string $motivo = ''): array {
        $this->ensureAccSesionesColumns();
        $chk = $this->pdo->prepare("SELECT id, estatus FROM accesorios_sesiones WHERE id = ?");
        $chk->execute([$id]);
        $row = $chk->fetch();
        if (!$row) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        // Sólo lo que está en manos de Calidad vuelve al inspector. Una sesión
        // ya aprobada o emitida pasaba directo a DEVUELTO y salía de la bandeja
        // de Certificaciones sin que nadie la retornara; la del inspector que
        // aún no la envía (BORRADOR) no es de Calidad.
        if (!in_array((string)$row['estatus'], self::DEVOLVIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La sesión está en ' . ($row['estatus'] ?: 'PENDIENTE') . ' y no puede devolverse al inspector. '
              . ($row['estatus'] === self::BORRADOR ? 'Todavía no la envía a Calidad.'
                                                     : 'Si ya está en Certificaciones, primero debe retornarse a Calidad.')];
        }

        // Conservar qr_codigo para que calidad lo vea pre-cargado al re-aprobar
        $this->pdo->prepare(
            "UPDATE accesorios_sesiones SET estatus = 'DEVUELTO', motivo = ? WHERE id = ?"
        )->execute([trim($motivo) ?: null, $id]);
        $this->historial($usuario, $id, (string)$row['estatus'], 'DEVUELTO');
        return ['status' => 'success', 'message' => 'Sesión devuelta al inspector.'];
    }

    // ══════════════════════════════════════════════════════════
    //  FLUJO ENTRE DEPARTAMENTOS  (mismo proceso que arneses)
    // ══════════════════════════════════════════════════════════

    /**
     * Certificaciones regresa el expediente a Calidad para ajustes.
     *
     * Los documentos NO se borran ni se despublica el expediente: el cliente
     * conserva en su portal lo que ya recibió mientras Calidad corrige, y se
     * sustituirán solos cuando Certificaciones vuelva a emitir. El QR reservado
     * también se conserva, de modo que al re-aprobar aparece precargado.
     */
    public function retornarSesion(array $p, string $usuario): array {
        $this->ensureAccSesionesColumns();
        $id     = (int)($p['id'] ?? 0);
        $motivo = trim((string)($p['motivo'] ?? ''));
        if (!$id) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $s = $this->pdo->prepare("SELECT estatus FROM accesorios_sesiones WHERE id = ?");
        $s->execute([$id]);
        $anterior = $s->fetchColumn();
        if ($anterior === false) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        // Sólo se retorna lo que está en Certificaciones (aprobado o emitido).
        // Antes cualquier sesión —incluso una que el inspector no había
        // enviado— quedaba RETORNADA y aprobable por Calidad.
        if (!in_array((string)$anterior, self::EMITIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La sesión está en ' . ($anterior ?: 'PENDIENTE') . ': sólo se retorna a Calidad una sesión aprobada o emitida.'];
        }

        $this->pdo->prepare("UPDATE accesorios_sesiones SET estatus = 'RETORNADO', motivo = ? WHERE id = ?")
            ->execute([$motivo ?: null, $id]);

        $this->historial($usuario, $id, (string)$anterior, 'RETORNADO');
        return ['status' => 'success', 'message' => 'Expediente retornado a Calidad.'];
    }

    /**
     * Calidad corrige el encabezado de la sesión: cliente, fecha, lugar, correo
     * de envío e inspector que firma (mismo criterio que en arneses y grúas).
     */
    public function guardarDatosSesion(array $p, string $usuario): array {
        $this->ensureAccSesionesColumns();
        $id = (int)($p['id'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $mapa = [
            'cliente'           => fn($v) => textoEstandar($v) ?: null,
            'direccion'         => fn($v) => formatoDireccion($v) ?: null,
            'coordenadas'       => fn($v) => trim((string)$v) ?: null,
            'correo'            => fn($v) => trim((string)$v) ?: null,
            'inspector_firma'   => fn($v) => trim((string)$v) ?: null,
            'inspector_usuario' => fn($v) => trim((string)$v) ?: null,
            'fecha'             => fn($v) => $this->fechaIso($v),
            'equipo_tipo'       => fn($v) => textoEstandar((string)$v) ?: null,
            'equipo_marca'      => fn($v) => textoEstandar((string)$v) ?: null,
            'equipo_modelo'     => fn($v) => textoEstandar((string)$v) ?: null,
            'equipo_serie'      => fn($v) => textoEstandar((string)$v) ?: null,
            'equipo_id'         => fn($v) => textoEstandar((string)$v) ?: null,
        ];

        // Con * y no con la lista de columnas: las de documentos pueden faltar
        // en una base a medio migrar y nombrarlas tumbaría el guardado.
        $act = $this->pdo->prepare("SELECT * FROM accesorios_sesiones WHERE id = ?");
        $act->execute([$id]);
        $actual = $act->fetch(PDO::FETCH_ASSOC);
        if (!$actual) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        // Cliente y fecha no admiten vacío en la base: guardarlos así tumbaba
        // todo el guardado con un error 500. Una fecha que no existe se
        // rechaza con su motivo; una vacía se deja como estaba.
        if (array_key_exists('cliente', $p) && textoEstandar($p['cliente'] ?? '') === '') {
            return ['status' => 'error', 'message' => 'El cliente no puede quedar vacío.'];
        }
        if (array_key_exists('fecha', $p)) {
            $fRaw = trim((string)$p['fecha']);
            if ($fRaw === '') unset($p['fecha']);
            elseif ($this->fechaIso($fRaw) === null) {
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

        // Cliente corregido: el folio cambia con él (ver folioConCliente). Sin
        // esto la sesión seguía en el portal del cliente anterior.
        /* Una empresa que no está en el catálogo no se da de alta sin
           preguntar (igual que en equipos, Calidad::actualizarCalidad): casi
           siempre es la misma empresa mal escrita, y darla de alta le cambia
           el número de cliente al folio y saca la sesión —con sus
           certificados— del portal de la empresa. Se contesta 'confirmar' sin
           guardar nada; calidad.html pregunta y reenvía con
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
                $controlNuevo = $this->folioConCliente((string)$actual['control'], $clienteNuevo,
                                                       $altaAutorizada, $faltaAlta);
                if ($faltaAlta) return $this->respuestaConfirmarAlta($actual, $clienteNuevo);
                if ($controlNuevo !== null) { $campos[] = 'control = ?'; $vals[] = $controlNuevo; }
            }
        }

        $vals[] = $id;
        $this->pdo->prepare("UPDATE accesorios_sesiones SET " . implode(', ', $campos) . " WHERE id = ?")
            ->execute($vals);
        $this->historial($usuario, $id, null, 'datos actualizados');

        $msg = 'Datos de la inspección actualizados.';
        $reemitir = false;
        if ($controlNuevo !== null) {
            if (function_exists('registrarHistorial')) {
                try {
                    registrarHistorial($this->pdo, $usuario, null, "accesorio#$id.control",
                                       (string)$actual['control'], $controlNuevo);
                } catch (\Throwable $e) { error_log('[Accesorios] historial folio: ' . $e->getMessage()); }
            }
            $msg .= ' El folio pasó de ' . $actual['control'] . ' a ' . $controlNuevo
                  . ' porque cambió el cliente: la sesión ya aparece en el portal del cliente correcto.';
            // Lo emitido lleva impresos el cliente y el folio anteriores.
            $reemitir = ($actual['estatus'] ?? '') === 'EMITIDO'
                || trim((string)($actual['cert_url'] ?? '')) !== ''
                || trim((string)($actual['informe_url'] ?? '')) !== ''
                || trim((string)($actual['informe_cumple_url'] ?? '')) !== '';
            if ($reemitir) {
                $msg .= ' Los documentos ya emitidos llevan el cliente y el folio anteriores: hay que volver a emitirlos.';
            }
        }
        return ['status' => 'success', 'message' => $msg, 'control' => $controlNuevo ?? $actual['control'],
                'reemitir' => $reemitir];
    }

    /**
     * El folio que corresponde a la sesión con el cliente corregido.
     *
     * El folio es «número de cliente – consecutivo», y el portal de cada
     * cliente lista las sesiones por ese primer número: corregir el nombre sin
     * tocar el folio dejaba la sesión —y sus certificados— en el portal del
     * cliente equivocado. Se conserva el consecutivo y sólo cambia la parte
     * del cliente. Si el cliente no está en el catálogo (ni con el nombre
     * exacto ni con su texto estándar) se da de alta igual que al crear una
     * sesión (el consecutivo que aparta generarControl no se usa y vuelve a
     * quedar libre).
     *
     * No cambia si es el mismo cliente escrito de otra forma: el nombre que
     * tiene en el catálogo el número que ya lleva el folio, pasado a texto
     * estándar, es el cliente nuevo («Grúas & Co» → «GRUAS Y CO»). Mismo
     * criterio que folioConCliente en Calidad.
     *
     * El consecutivo no siempre fue único (antes no se apartaba y dos sesiones
     * creadas a la vez pudieron llevar el mismo): si el folio que resulta ya
     * lo lleva otro registro, las dos sesiones se mezclarían en todo lo que
     * busca por folio —portal, huella, envíos—, así que entonces se da un
     * folio completo nuevo, como al crear una sesión.
     *
     * Con $permitirAlta = false no da de alta al cliente que no está en el
     * catálogo: deja $faltaAlta = true y devuelve null (ver
     * respuestaConfirmarAlta). Lo deja igual cuando la sesión todavía no
     * tiene folio, porque el alta llegaría al aprobarla.
     *
     * @return string|null El folio nuevo, o null si no hay nada que cambiar.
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
        // tendría una sesión nueva de ese cliente (ver prefijoDeCatalogo).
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
     * texto estándar, que es lo que guarda la sesión («GRÚAS & CO» →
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
     * la sesión: el de la empresa que hoy tiene el número del folio.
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
                           . 'al aprobar la sesión se dará de alta como cliente nuevo con su propio número'
                           . ($portal !== '' ? " y la sesión (con sus documentos) no se verá en el portal de «{$portal}»" : '')
                           . '. Si es una empresa del catálogo con el nombre mal escrito, cancela y elígela en el buscador de clientes.'];
        }
        return ['status' => 'confirmar', 'cliente_nuevo' => $nuevo,
            'message' => "No se guardó nada todavía. «{$nuevo}» no está en el catálogo de clientes: si continúas, "
                       . 'se dará de alta como cliente nuevo con otro número, el folio ' . ($control !== '' ? "{$control} " : '')
                       . 'cambiará de número de cliente y la sesión (con sus documentos) dejará de verse en el portal de '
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
     * Duplica un accesorio con todos sus datos. Pensado para lotes de equipo
     * idéntico, donde lo único que cambia es el número de serie: se capturan
     * una vez los datos y después sólo se ajusta lo distinto.
     *
     * No se copian las fotografías ni el QR: la evidencia y el código son de
     * cada unidad, no del modelo.
     */
    public function duplicarAccesorio(
        array $p, bool $permitirCerrada = false, string $usuario = '', bool $soloPropia = false
    ): array {
        $this->ensureAccIzajeQrColumn();
        $accId = (int)($p['id'] ?? $p['accesorio_id'] ?? 0);
        if (!$accId) return ['status' => 'error', 'message' => 'Accesorio no indicado.'];

        $s = $this->pdo->prepare("SELECT * FROM accesorios_izaje WHERE id = ?");
        $s->execute([$accId]);
        $it = $s->fetch();
        if (!$it) return ['status' => 'error', 'message' => 'Accesorio no encontrado.'];

        $sesionId = (int)$it['sesion_id'];
        $e = $this->pdo->prepare("SELECT estatus, usuario FROM accesorios_sesiones WHERE id = ?");
        $e->execute([$sesionId]);
        $ses = $e->fetch() ?: ['estatus' => '', 'usuario' => ''];
        $estatus = (string)$ses['estatus'];
        $abierta = in_array($estatus, self::ABIERTOS, true);
        if (!$abierta && !$permitirCerrada) {
            return ['status' => 'error', 'message' => 'La sesión ya fue aprobada; no admite cambios.'];
        }
        // El inspector clona dentro de su propia sesión; la de otro compañero
        // no le corresponde tocarla.
        if ($soloPropia && trim((string)$ses['usuario']) !== trim($usuario)) {
            return ['status' => 'error', 'message' => 'Esa sesión es de otro inspector.'];
        }

        // Series, códigos internos y placas para las copias: uno por copia, en
        // el orden recibido. Lo que no se indique queda vacío para completarlo
        // después.
        $lista = function ($v): array {
            if (is_string($v)) $v = preg_split('/[\n,;]+/', $v);
            return array_values(array_map(fn($x) => trim((string)$x), (array)$v));
        };
        $series = $lista($p['series'] ?? []);
        $qrs    = $lista($p['qrs']    ?? []);
        $ids    = $lista($p['ids']    ?? []);

        $copias = (int)($p['copias'] ?? 0);
        $copias = max(1, min(50, max($copias, count($qrs), count($series), count($ids))));

        $copiarFotos = !empty($p['copiar_fotos']);
        // Un lote de grilletes es justo el caso: cada copia sólo cambia en su
        // código, y ese código va en los campos que el tipo tenga marcados.
        $campos  = $this->tipoCodigoCampos($it['tipo_id'] ? (int)$it['tipo_id'] : null);
        $unico   = count($campos) >= 2;

        // Primero se arma cada copia con sus códigos DEFINITIVOS y después se
        // revisan las placas de todas. En los tipos de código único el QR puede
        // salir de la serie o de la etiqueta (unificarCodigos), y revisar sólo
        // la lista de QR dejaba pasar placas repetidas entre las copias u
        // ocupadas por otro registro.
        $plan = [];
        for ($i = 0; $i < $copias; $i++) {
            $serie = mb_strtoupper($series[$i] ?? '') ?: null;
            $idAcc = mb_strtoupper($ids[$i] ?? '') ?: (string)$it['id_accesorio'];
            $qr    = $qrs[$i] ?? '';
            if ($unico) {
                // Aquí la etiqueta heredada no cuenta: si contara, todas las
                // copias sin código propio se llamarían igual que el original.
                [$idAcc, $serie, $qr, ] = $this->unificarCodigos(
                    mb_strtoupper($ids[$i] ?? ''), mb_strtoupper($series[$i] ?? ''), $qr, $campos
                );
                $serie = $serie ?: null;
                $idAcc = $idAcc ?: (string)$it['id_accesorio'];
            }
            $plan[] = [$idAcc, $serie, $qr];
        }

        // Las placas se revisan todas antes de crear nada: más vale no dejar la
        // sesión a medio clonar por un código repetido en el renglón 7.
        $vistos = [];
        foreach ($plan as $n => [, , $qr]) {
            if ($qr === '') continue;
            if (!qrFormatoValido($qr))
                return ['status' => 'error', 'message' => 'Copia ' . ($n + 1) . ': ' . qrMensajeFormato()];
            if (qrEsDeSerie($qr, QR_PREFIJO_PERSONAL))
                return ['status' => 'error', 'message' => 'Copia ' . ($n + 1) . ': el código ' . $qr
                    . ' pertenece a la serie de personal (empieza con ' . QR_PREFIJO_PERSONAL . '); no puede asignarse a un accesorio.'];
            if (isset($vistos[$qr]))
                return ['status' => 'error', 'message' => "El código $qr está repetido entre las copias."];
            if (!$this->qrDisponible($qr))
                return ['status' => 'error',
                    'message' => 'Copia ' . ($n + 1) . ': ' . avisoQrOcupado($this->pdo, $qr)];
            $vistos[$qr] = true;
        }

        $orden = (int)$this->pdo->query(
            "SELECT COALESCE(MAX(orden),0) FROM accesorios_izaje WHERE sesion_id = " . $sesionId
        )->fetchColumn();

        $ins = $this->pdo->prepare(
            "INSERT INTO accesorios_izaje
               (sesion_id, id_accesorio, tipo_id, marca, modelo, serie, capacidad, medidas, estado, orden, qr_codigo, componentes)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)"
        );

        $creados = [];
        $this->pdo->beginTransaction();
        try {
            foreach ($plan as [$idAcc, $serie, $qr]) {
                $ins->execute([
                    $sesionId, $idAcc, $it['tipo_id'], $it['marca'], $it['modelo'],
                    $serie, $it['capacidad'], $it['medidas'], $it['estado'], ++$orden,
                    $qr !== '' ? $qr : null, $it['componentes'] ?? null,
                ]);
                $nuevoId = (int)$this->pdo->lastInsertId();
                $creados[] = ['id' => $nuevoId, 'qr' => $qr, 'serie' => $serie ?? '', 'id_accesorio' => $idAcc];
                if ($qr !== '') $this->ocuparQr($qr);
                if ($copiarFotos) $this->clonarFotos($accId, $nuevoId, $sesionId);
            }
            $this->pdo->commit();
        } catch (\Throwable $ex) {
            $this->pdo->rollBack();
            error_log('[Accesorios] duplicar: ' . $ex->getMessage());
            return ['status' => 'error', 'message' => 'No se pudieron crear las copias.'];
        }

        $sinQr = 0; $sinSerie = 0;
        foreach ($creados as $c) {
            if ($c['qr']    === '') $sinQr++;
            if ($c['serie'] === '') $sinSerie++;
        }
        $falta = [];
        if ($sinQr)    $falta[] = "el código QR de $sinQr";
        if ($sinSerie) $falta[] = "el número de serie de $sinSerie";
        $msg = count($creados) . ' copia(s) creada(s)';
        $msg .= $falta ? '. Falta ' . implode(' y ', $falta) . '.' : '.';

        return [
            'status'   => 'success',
            'ids'      => array_column($creados, 'id'),
            'copias'   => $creados,
            'reemitir' => !$abierta,
            'message'  => $msg,
        ];
    }

    /**
     * Lleva la evidencia del accesorio original a la copia. Se usa cuando el
     * inspector clona un lote de piezas idénticas que fotografió juntas: sin
     * esto las copias saldrían sin foto en el informe y ya no puede subirlas
     * desde el celular una vez guardadas.
     */
    private function clonarFotos(int $origenId, int $destinoId, int $sesionId): void {
        try {
            $q = $this->pdo->prepare("SELECT url, orden FROM accesorios_fotos WHERE accesorio_id = ? ORDER BY orden");
            $q->execute([$origenId]);
            $fotos = $q->fetchAll();
            if (!$fotos) return;

            $base = dirname(__DIR__) . '/';
            $dir  = $base . "uploads/accesorios/$sesionId/";
            if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return;

            $ins = $this->pdo->prepare("INSERT INTO accesorios_fotos (accesorio_id, url, orden) VALUES (?,?,?)");
            foreach ($fotos as $n => $f) {
                $src = $base . ltrim((string)$f['url'], '/');
                if (!is_file($src)) continue;
                $ext   = strtolower(pathinfo($src, PATHINFO_EXTENSION)) ?: 'jpg';
                $fname = "acc_{$destinoId}_" . ($n + 1) . ".$ext";
                if (!@copy($src, $dir . $fname)) continue;
                $ins->execute([$destinoId, "uploads/accesorios/$sesionId/$fname", $n + 1]);
            }
        } catch (\Throwable $ex) {
            error_log('[Accesorios] clonar fotos: ' . $ex->getMessage());
        }
    }

    /**
     * Elimina un accesorio de la sesión, con su evidencia fotográfica, y
     * devuelve su QR al banco para que pueda reutilizarse.
     */
    public function eliminarAccesorio(array $p, bool $permitirCerrada = false, string $usuario = ''): array {
        $this->ensureAccIzajeQrColumn();
        $accId = (int)($p['id'] ?? $p['accesorio_id'] ?? 0);
        if (!$accId) return ['status' => 'error', 'message' => 'Accesorio no indicado.'];

        $s = $this->pdo->prepare(
            "SELECT a.id, a.sesion_id, a.serie, a.id_accesorio, a.qr_codigo, a.cert_url, se.estatus, se.control
             FROM accesorios_izaje a JOIN accesorios_sesiones se ON se.id = a.sesion_id
             WHERE a.id = ?"
        );
        $s->execute([$accId]);
        $it = $s->fetch();
        if (!$it) return ['status' => 'error', 'message' => 'Accesorio no encontrado.'];

        $abierta = in_array((string)$it['estatus'], self::ABIERTOS, true);
        if (!$abierta && !$permitirCerrada) {
            return ['status' => 'error', 'message' => 'La sesión ya fue aprobada; no admite cambios.'];
        }

        // Una sesión sin accesorios no puede dictaminarse: en vez de dejarla
        // vacía y con folio asignado, se avisa para que se elimine entera. El
        // aviso lleva `ultima` para que la interfaz ofrezca hacerlo de una vez.
        $quedan = (int)$this->pdo->query(
            "SELECT COUNT(*) FROM accesorios_izaje WHERE sesion_id = " . (int)$it['sesion_id']
        )->fetchColumn();
        if ($quedan <= 1) {
            return [
                'status'    => 'error',
                'ultima'    => true,
                'sesion_id' => (int)$it['sesion_id'],
                'message'   => 'Es el único accesorio de la sesión: al quitarlo no quedaría nada que dictaminar. Elimina la sesión completa.',
            ];
        }

        // El QR vuelve al banco: si no, se perdería al borrar el registro.
        if (!empty($it['qr_codigo'])) {
            try {
                $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?")
                    ->execute([$it['qr_codigo']]);
            } catch (\Throwable $e) { error_log('[Accesorios] liberar QR: ' . $e->getMessage()); }
        }

        // Borrar los archivos de evidencia, no sólo su registro
        try {
            $f = $this->pdo->prepare("SELECT url FROM accesorios_fotos WHERE accesorio_id = ?");
            $f->execute([$accId]);
            foreach ($f->fetchAll(PDO::FETCH_COLUMN) as $url) {
                $abs = __DIR__ . '/../' . ltrim((string)$url, '/');
                if (is_file($abs)) @unlink($abs);
            }
        } catch (\Throwable $e) {}

        $this->pdo->prepare("DELETE FROM accesorios_fotos WHERE accesorio_id = ?")->execute([$accId]);
        $this->pdo->prepare("DELETE FROM accesorios_izaje WHERE id = ?")->execute([$accId]);
        // Su certificado individual (y sus versiones anteriores) tampoco debe
        // seguir abriéndose con la liga.
        $this->borrarPdfsReporte(array_merge([$it['cert_url'] ?? ''], $this->versionesPdf(
            (string)($it['control'] ?? ''), str_pad((string)$accId, 4, '0', STR_PAD_LEFT)
        )));

        if (function_exists('registrarEliminacion')) {
            registrarEliminacion(
                $this->pdo, $usuario ?: 'sistema', 'accesorio#' . (int)$it['sesion_id'] . '.item',
                'Accesorio ' . ($it['serie'] ?: $it['id_accesorio'] ?: "#$accId") . ' de la sesión '
                    . ($it['control'] ?: 's/folio') . ' — estatus ' . ($it['estatus'] ?: 'PENDIENTE'),
                (string)($p['motivo'] ?? '')
            );
        }

        $ident = trim((string)($it['serie'] ?: $it['id_accesorio']));
        return [
            'status'   => 'success',
            'reemitir' => !$abierta,
            'message'  => 'Accesorio eliminado' . ($ident ? " ($ident)" : '') . '.',
        ];
    }

    /**
     * Genera el documento para revisarlo SIN emitir ni publicar nada. Si hay un
     * PDF sustituido a mano se devuelve ese, que es el que verá el cliente.
     */
    public function vistaPreviaAcc(array $p): array {
        $this->ensureAccSesionesColumns();
        $sesionId = (int)($p['id'] ?? $p['sesion_id'] ?? 0);
        if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        $tipo = in_array($p['tipo'] ?? '', ['cert', 'informe', 'cumple'], true) ? $p['tipo'] : 'informe';
        $col  = $tipo === 'cert' ? 'cert_manual_url' : ($tipo === 'informe' ? 'informe_manual_url' : '');

        if ($col !== '') {
            $s = $this->pdo->prepare("SELECT `$col` FROM accesorios_sesiones WHERE id = ?");
            $s->execute([$sesionId]);
            $manual = trim((string)($s->fetchColumn() ?: ''));
            if ($manual !== '') return ['status' => 'success', 'url' => $manual, 'manual' => true];
        }

        $r = match ($tipo) {
            'cert'   => $this->generarCertAcc($sesionId, 'preview'),
            'cumple' => $this->generarInformeCumple($sesionId, 'preview'),
            default  => $this->generarInforme($sesionId, 'preview'),
        };
        return $r + ['manual' => false];
    }

    /** Ruta en disco de un PDF a partir de su URL pública, o '' si no existe. */
    private function rutaLocalAcc(?string $url): string {
        $url = trim((string)$url);
        if ($url === '') return '';
        $rel = ltrim(str_replace(rtrim(SITE_URL, '/'), '', $url), '/');
        $abs = __DIR__ . '/../' . $rel;
        return is_file($abs) ? $abs : '';
    }

    /**
     * Borra del disco los PDF de una pieza o sesión que se da de baja.
     *
     * uploads/reportes se sirve sin sesión: el certificado o el informe de un
     * expediente eliminado seguía abriéndose con su liga. Sólo se borra lo que
     * de verdad está dentro de esa carpeta y es PDF (nunca una plantilla, una
     * foto ni nada fuera de uploads). Al volver a emitir NO se borra la versión
     * anterior: el reenvío de un correo ya mandado adjunta ese mismo archivo.
     *
     * Nunca se borra un archivo que todavía enlaza una sesión o una pieza
     * vigente (ver pdfsEnUso): las piezas que una fusión pasó a otra sesión
     * conservan el certificado con el folio de la de origen, y puede haber
     * datos viejos con el consecutivo repetido.
     */
    private function borrarPdfsReporte(array $urls): void {
        $base = realpath(__DIR__ . '/../uploads/reportes');
        if ($base === false) return;
        $borrar = [];
        foreach (array_unique(array_filter(array_map(fn($u) => trim((string)$u), $urls))) as $url) {
            $abs  = $this->rutaLocalAcc($url);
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
     * De esos nombres de archivo, los que alguna sesión o pieza vigente
     * todavía enlaza (certificado, informe, informe de aprobados, generados o
     * subidos a mano). Se llama cuando el expediente ya soltó esos archivos
     * (sus renglones se borraron o su liga cambió), así que lo que aparezca
     * aquí es de otro. null si la consulta falla: ante la duda, el llamador
     * no borra.
     *
     * @param string[] $nombres Nombres de archivo (sin carpeta).
     * @return array<string,true>|null
     */
    private function pdfsEnUso(array $nombres): ?array {
        $enUso = [];
        if (!$nombres) return $enUso;
        $columnas = [
            ['accesorios_sesiones', 'cert_url'], ['accesorios_sesiones', 'informe_url'],
            ['accesorios_sesiones', 'informe_cumple_url'], ['accesorios_sesiones', 'cert_manual_url'],
            ['accesorios_sesiones', 'informe_manual_url'], ['accesorios_izaje', 'cert_url'],
        ];
        foreach (array_chunk(array_values($nombres), 200) as $lote) {
            $marcas = implode(',', array_fill(0, count($lote), '?'));
            foreach ($columnas as [$tabla, $col]) {
                if (!$this->hayColumna($tabla, $col)) continue;   // aún no existe: no enlaza nada
                try {
                    // Se guardan como URL completa o relativa: se compara el nombre.
                    $st = $this->pdo->prepare(
                        "SELECT DISTINCT SUBSTRING_INDEX(`$col`, '/', -1) FROM `$tabla`
                          WHERE `$col` IS NOT NULL AND SUBSTRING_INDEX(`$col`, '/', -1) IN ($marcas)"
                    );
                    $st->execute($lote);
                    foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $n) $enUso[(string)$n] = true;
                } catch (\Throwable $e) {
                    error_log('[Accesorios] PDF en uso: ' . $e->getMessage());
                    return null;
                }
            }
        }
        return $enUso;
    }

    /**
     * ¿Otra sesión de accesorios lleva ese consecutivo de folio?
     *
     * Debería ser único, pero antes el número no se apartaba (era el máximo
     * más uno, sin reservarlo): dos sesiones creadas al mismo tiempo pudieron
     * quedar con el mismo. En una base con esos datos, borrar por consecutivo
     * al eliminar una sesión se llevaba los documentos de la otra, que sigue
     * vigente. Si la consulta falla se responde que sí: vale más dejar un PDF
     * huérfano que borrar uno vigente.
     */
    private function consecutivoCompartido(string $consecutivo, int $excepto): bool {
        try {
            $st = $this->pdo->prepare(
                "SELECT 1 FROM accesorios_sesiones WHERE id <> ? AND TRIM(control) LIKE ? LIMIT 1"
            );
            $st->execute([$excepto, '%-' . $consecutivo]);
            return $st->fetchColumn() !== false;
        } catch (\Throwable $e) {
            error_log('[Accesorios] consecutivo compartido: ' . $e->getMessage());
            return true;
        }
    }

    /**
     * Las versiones anteriores de los PDF de una sesión (o de una pieza) que se
     * da de baja. Cada emisión escribe un archivo nuevo y deja el anterior para
     * los reenvíos de correo; eliminado el expediente ya no hay reenvío que
     * valga, así que tampoco deben seguir sirviéndose. Se reconocen por el
     * prefijo de este módulo y el consecutivo del folio (el número de cliente
     * pudo cambiar al corregir el cliente). Si el número había sido de un
     * expediente borrado antes, sus PDF también son huérfanos: borrarlos es lo
     * correcto.
     *
     * Los de una sesión completa sólo se buscan si ninguna otra sesión lleva
     * el mismo consecutivo (consecutivoCompartido): con datos viejos repetidos
     * no hay forma de saber de cuál es cada archivo, y entonces sólo se borra
     * lo que la sesión tenía guardado. Los de una pieza llevan además su
     * número, que es único, y se buscan siempre.
     *
     * @param string      $control  Folio de la sesión (00123-004567).
     * @param string|null $pieza    Número de pieza como va en el folio (0198), o
     *                              null para todos los documentos de la sesión.
     * @param int         $sesionId La sesión que se da de baja (para no contarla
     *                              a ella misma al buscar repetidos).
     * @return string[] Rutas relativas (uploads/reportes/…).
     */
    private function versionesPdf(string $control, ?string $pieza = null, int $sesionId = 0): array {
        if (!preg_match('/^\d+-(\d+)$/', trim($control), $m)) return [];
        if ($pieza === null && $this->consecutivoCompartido($m[1], $sesionId)) return [];
        $consec = preg_quote($m[1], '/');
        $re = $pieza === null
            ? '/^(CERT_ACC|INFORME_ACC|CUMPLE_ACC)_(AVBA_AB\.|MANUAL_)\d+-' . $consec . '[-_.]/'
            : '/^CERT_ACC_AVBA_AB\.\d+-' . $consec . '-' . preg_quote($pieza, '/') . '-/';
        $out = [];
        foreach (['CERT_ACC_', 'INFORME_ACC_', 'CUMPLE_ACC_'] as $pre) {
            foreach (glob(__DIR__ . '/../uploads/reportes/' . $pre . '*.pdf') ?: [] as $f) {
                if (preg_match($re, basename($f))) $out[] = 'uploads/reportes/' . basename($f);
            }
        }
        return $out;
    }

    /**
     * Documento que realmente vale para el cliente: el sustituido a mano si lo
     * hay, o el recién generado. Devuelve `url_pub` (para el portal) y `abs`
     * (para adjuntarlo al correo), de modo que quien lo use no tenga que saber
     * si el archivo se generó o se subió.
     *
     * $tipo: 'cert' | 'informe' | 'cumple' (el CUMPLE no admite sustitución
     * manual: es un extracto del informe, no un documento firmado aparte).
     */
    private function docEfectivo(int $sesionId, string $tipo, string $usuario): array {
        $col = $tipo === 'cert' ? 'cert_manual_url' : ($tipo === 'informe' ? 'informe_manual_url' : '');
        if ($col !== '') {
            try {
                $s = $this->pdo->prepare("SELECT `$col` FROM accesorios_sesiones WHERE id = ?");
                $s->execute([$sesionId]);
                $manual = trim((string)($s->fetchColumn() ?: ''));
                $abs    = $this->rutaLocalAcc($manual);
                if ($abs !== '') {
                    // Se anotó al subirlo; sólo si es de antes del control se anota ahora.
                    if (class_exists('Huella')) {
                        Huella::emitido($this->pdo, 'accesorio', $sesionId, $tipo, $usuario, $manual, 'manual', true);
                    }
                    return ['status' => 'success', 'url_pub' => $manual, 'abs' => $abs, 'manual' => true];
                }
            } catch (\Throwable $e) {}
        }

        $r = match ($tipo) {
            'cert'   => $this->generarCertAcc($sesionId, $usuario),
            'cumple' => $this->generarInformeCumple($sesionId, $usuario),
            default  => $this->generarInforme($sesionId, $usuario),
        };
        if (($r['status'] ?? '') !== 'success') return $r;

        $rel            = ltrim((string)$r['url'], '/');
        $r['abs']       = __DIR__ . '/../' . $rel;
        $r['url_pub']   = rtrim(SITE_URL, '/') . '/' . $rel;
        $r['manual']    = false;
        // Con qué datos salió este PDF: es el que se guarda para el portal y el
        // que se adjunta. Si después alguien toca la sesión, el control lo nota.
        if (class_exists('Huella')) {
            Huella::emitido($this->pdo, 'accesorio', $sesionId, $tipo, $usuario, $r['url_pub']);
        }
        return $r;
    }

    /**
     * Reemplaza manualmente el certificado o el informe de la sesión. Igual que
     * en arneses y grúas, el archivo subido sustituye al generado tanto en el
     * portal del cliente como en el correo de envío.
     * $p['tipo']: 'cert' | 'informe'.
     */
    public function subirDocumentoManualAcc(array $p, array $file): array {
        $this->ensureAccSesionesColumns();
        $tipo     = ($p['tipo'] ?? '') === 'cert' ? 'cert' : 'informe';
        $sesionId = (int)($p['id'] ?? $p['sesion_id'] ?? 0);
        if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];

        if (empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return ['status' => 'error', 'message' => 'Selecciona un archivo PDF válido.'];
        }
        if (strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION)) !== 'pdf') {
            return ['status' => 'error', 'message' => 'El documento debe ser un PDF.'];
        }
        if (($file['size'] ?? 0) > 20 * 1024 * 1024) {
            return ['status' => 'error', 'message' => 'El PDF no debe superar 20 MB.'];
        }

        $s = $this->pdo->prepare(
            "SELECT control, cert_url, informe_url, cert_manual_url, informe_manual_url FROM accesorios_sesiones WHERE id = ?"
        );
        $s->execute([$sesionId]);
        $ses = $s->fetch(PDO::FETCH_ASSOC);
        if (!$ses) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        $folio = $ses['control'] ?: ('S' . $sesionId);

        $dir = UPLOAD_DIR . 'reportes/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        $sufijo  = $tipo === 'cert' ? 'CERT_ACC' : 'INFORME_ACC';
        // El nombre lleva fecha y una parte aleatoria: con sólo el folio
        // (CERT_ACC_MANUAL_00123-0456.pdf) cualquiera podía adivinar el de otro
        // cliente en una carpeta que se sirve sin sesión, y el documento lleva
        // el nombre y la firma del inspector.
        $nombre  = $sufijo . '_MANUAL_' . preg_replace('/[^A-Za-z0-9._-]/', '', (string)$folio)
                 . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        if (!move_uploaded_file($file['tmp_name'], $dir . $nombre)) {
            return ['status' => 'error', 'message' => 'No se pudo guardar el PDF.'];
        }

        $abs    = rtrim(SITE_URL, '/') . '/uploads/reportes/' . $nombre;
        $col    = $tipo === 'cert' ? 'cert_manual_url' : 'informe_manual_url';
        $colPub = $tipo === 'cert' ? 'cert_url' : 'informe_url';
        $previo = trim((string)($ses[$col] ?? ''));
        $this->pdo->prepare("UPDATE accesorios_sesiones SET `$col` = ? WHERE id = ?")->execute([$abs, $sesionId]);
        // Antes el archivo nuevo sobrescribía al anterior (mismo nombre) y el
        // portal mostraba el nuevo al instante. Con nombre nuevo, lo publicado
        // con el manual anterior pasa al nuevo, y el anterior se borra.
        if ($previo !== '' && $previo !== $abs) {
            $this->pdo->prepare("UPDATE accesorios_sesiones SET `$colPub` = ? WHERE id = ? AND `$colPub` = ?")
                ->execute([$abs, $sesionId, $previo]);
            $this->borrarPdfsReporte([$previo]);
        }
        if (class_exists('Huella')) {
            Huella::emitido($this->pdo, 'accesorio', $sesionId, $tipo, (string)($p['_usuario'] ?? ''), $abs, 'manual');
        }

        return [
            'status'  => 'success',
            'url'     => $abs,
            'message' => ($tipo === 'cert' ? 'Certificado' : 'Informe') . ' reemplazado correctamente.',
        ];
    }

    /**
     * Anota el cambio en historial_general. `equipo_id` queda en NULL porque esa
     * columna referencia la tabla `equipos` (grúas) y un id de sesión de
     * accesorios apuntaría a un equipo ajeno; la referencia va en el campo.
     */
    private function historial(string $usuario, int $sesionId, ?string $anterior, ?string $nuevo): void {
        if (!function_exists('registrarHistorial')) return;
        try {
            registrarHistorial($this->pdo, $usuario, null, "accesorio#$sesionId.estatus", $anterior ?: null, $nuevo);
        } catch (\Throwable $e) {
            error_log('[Accesorios] historial: ' . $e->getMessage());
        }
    }

    /**
     * Normaliza una fecha a Y-m-d, o null si no es una fecha real.
     *
     * Acepta lo que mandan las pantallas —AAAA-MM-DD y DD/MM/AAAA, también con
     * guiones o puntos— y comprueba que el día exista. Antes lo demás pasaba
     * por strtotime() y un 2026-02-31 o un texto cualquiera acababan en otra
     * fecha, en 1969 o en un error 500 al guardarse.
     */
    private function fechaIso($v): ?string {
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

    // ── Emitir informe → genera PDF + EMITIDO ─────────
    public function emitirInforme(int $sesionId, string $usuario): array {
        if ($err = $this->noEmitible($sesionId)) return $err;
        ensurePublicado($this->pdo);
        $retirados = $this->retirarDocsNoAptos($sesionId);
        $doc = $this->docEfectivo($sesionId, 'informe', $usuario);
        if (($doc['status'] ?? '') !== 'success') return $doc;

        $this->pdo->prepare(
            "UPDATE accesorios_sesiones SET estatus = 'EMITIDO', publicado = 1, informe_url = ?, motivo = NULL WHERE id = ?"
        )->execute([$doc['url_pub'], $sesionId]);
        $this->historial($usuario, $sesionId, null, 'EMITIDO');

        return [
            'status'  => 'success',
            'url'     => $doc['url_pub'],
            'manual'  => $doc['manual'],
            'message' => 'Informe emitido correctamente.' . self::avisoRetirados($retirados),
        ];
    }

    // ── Obtener config de plantilla de fondo ──────────────
    public function obtenerPlantillaAcc(): array {
        $this->ensurePlantillaAccTable();
        $row = $this->pdo->query("SELECT plantilla_pdf, pdf_campos FROM acc_plantilla_informe WHERE id = 1")->fetch();
        return ['status' => 'success', 'data' => [
            'plantilla_pdf' => $row['plantilla_pdf'] ?? null,
            'pdf_campos'    => json_decode($row['pdf_campos'] ?? '[]', true) ?: [],
        ]];
    }

    // ── Subir plantilla PDF de fondo ──────────────────────
    public function subirPlantillaAcc(array $post, array $files): array {
        $this->ensurePlantillaAccTable();

        $file = $files['plantilla'] ?? null;
        if (!$file || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK)
            return ['status' => 'error', 'message' => 'No se recibió archivo o hubo un error al subirlo.'];

        $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
        if ($ext !== 'pdf')
            return ['status' => 'error', 'message' => 'Solo se aceptan archivos .pdf'];

        $dir = __DIR__ . '/../uploads/plantillas/';
        if (!is_dir($dir) && !mkdir($dir, 0755, true))
            return ['status' => 'error', 'message' => 'No se pudo crear el directorio.'];

        $filename = 'acc_informe_fondo.pdf';
        if (!move_uploaded_file($file['tmp_name'], $dir . $filename))
            return ['status' => 'error', 'message' => 'Error al guardar el archivo.'];

        $this->pdo->prepare("INSERT INTO acc_plantilla_informe (id, plantilla_pdf) VALUES (1, ?)
                             ON DUPLICATE KEY UPDATE plantilla_pdf = ?")
            ->execute([$filename, $filename]);

        return ['status' => 'success', 'message' => 'Plantilla guardada.'];
    }

    // ── Eliminar plantilla de fondo ───────────────────────
    public function eliminarPlantillaAcc(): array {
        $this->ensurePlantillaAccTable();
        $this->pdo->exec("UPDATE acc_plantilla_informe SET plantilla_pdf = NULL WHERE id = 1");
        return ['status' => 'success', 'message' => 'Plantilla eliminada.'];
    }

    // ── Previsualizar informe con datos de ejemplo ────────
    public function previsualizarInformeAcc(string $usuario): array {
        if (!class_exists('Dompdf\Dompdf')) {
            return ['status' => 'error', 'message' => 'Motor PDF no disponible en el servidor.'];
        }

        $sesionDemo = [
            'id'         => 0,
            'cliente'    => 'Empresa Ejemplo S.A. de C.V.',
            'fecha'      => date('d/m/Y'),
            'direccion'  => 'Av. Industrial 1200, Col. Parque Norte, Monterrey, N.L.',
            'usuario'    => $usuario ?: 'Inspector Demo',
            'accesorios' => [
                ['id_accesorio'=>'A-001','tipo_nombre'=>'Eslinga de Banda',  'marca'=>'Certex',           'modelo'=>'EW-60',  'serie'=>'CB2024-0112','capacidad'=>'3 Ton', 'medidas'=>'60mm×4m','estado'=>'APTO'],
                ['id_accesorio'=>'A-002','tipo_nombre'=>'Grillete de Arco',  'marca'=>'Columbus McKinnon','modelo'=>'S-209',  'serie'=>'CM2023-8847','capacidad'=>'5 Ton', 'medidas'=>'5/8"',   'estado'=>'APTO'],
                ['id_accesorio'=>'A-003','tipo_nombre'=>'Eslinga de Cable',  'marca'=>'Pfeifer',          'modelo'=>'PC-14',  'serie'=>'PF2022-3341','capacidad'=>'2 Ton', 'medidas'=>'14mm×6m','estado'=>'CONDICIONADO'],
                ['id_accesorio'=>'A-004','tipo_nombre'=>'Gancho con Seguro', 'marca'=>'Crosby',           'modelo'=>'G-4163', 'serie'=>'CR2024-5521','capacidad'=>'10 Ton','medidas'=>'—',      'estado'=>'APTO'],
                ['id_accesorio'=>'A-005','tipo_nombre'=>'Cadena de Izado',   'marca'=>'Pewag',            'modelo'=>'G80 RBG','serie'=>'PW2021-0098','capacidad'=>'4 Ton', 'medidas'=>'13mm×3m','estado'=>'NO APTO'],
            ],
        ];

        $folio = 'PREVIEW-ACC';
        $html  = $this->htmlInforme($sesionDemo, $folio);

        $opts = new \Dompdf\Options();
        $opts->setIsRemoteEnabled(true);
        $opts->setIsHtml5ParserEnabled(true);

        $pdf = new \Dompdf\Dompdf($opts);
        $pdf->loadHtml($html, 'UTF-8');
        $pdf->setPaper('A4', 'portrait');
        $pdf->render();

        $dir = __DIR__ . '/../uploads/reportes/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);

        $nombre = 'PREVIEW_INFORME_ACC.pdf';
        file_put_contents($dir . $nombre, protegerPdf($pdf->output()));

        return ['status' => 'success', 'url' => 'uploads/reportes/' . $nombre];
    }

    // ── Obtener campos de coordenadas del certificado ─────
    public function obtenerCamposPdfAcc(): array {
        $this->ensurePlantillaAccTable();
        $row = $this->pdo->query("SELECT plantilla_pdf, pdf_campos FROM acc_plantilla_informe WHERE id = 1")->fetch();
        $campos = json_decode($row['pdf_campos'] ?? '[]', true) ?: [];
        $pdfUrl = ($row['plantilla_pdf'] ?? null)
            ? rtrim(UPLOAD_URL, '/') . '/plantillas/' . $row['plantilla_pdf']
            : null;
        return ['status' => 'success', 'pdf_campos' => $campos, 'pdf_url' => $pdfUrl];
    }

    // ── Guardar campos de coordenadas del certificado ─────
    public function guardarCamposPdfAcc(array $payload): array {
        $this->ensurePlantillaAccTable();
        $campos  = $payload['campos'] ?? [];
        $decoded = is_string($campos) ? json_decode($campos, true) : $campos;
        if (!is_array($decoded))
            return ['status' => 'error', 'message' => 'campos debe ser un array JSON.'];

        $this->pdo->prepare("UPDATE acc_plantilla_informe SET pdf_campos = ? WHERE id = 1")
            ->execute([json_encode($decoded, JSON_UNESCAPED_UNICODE)]);
        return ['status' => 'success', 'message' => 'Campos guardados.'];
    }

    // ── Previsualizar certificado con FPDI ────────────────
    public function previsualizarCertAcc(array $payload): array {
        $this->ensurePlantillaAccTable();
        $row = $this->pdo->query("SELECT plantilla_pdf, pdf_campos FROM acc_plantilla_informe WHERE id = 1")->fetch();

        $campos = $payload['campos']
            ?? (json_decode($row['pdf_campos'] ?? '[]', true) ?: []);

        $rutaTpl = $row['plantilla_pdf']
            ? __DIR__ . '/../uploads/plantillas/' . $row['plantilla_pdf']
            : null;

        if (!$rutaTpl || !file_exists($rutaTpl)) {
            return ['status' => 'error', 'message' => 'Primero sube una plantilla PDF para el certificado.'];
        }
        if (!$campos) {
            return ['status' => 'error', 'message' => 'Configura al menos un campo antes de previsualizar.'];
        }

        // Cargar FPDI desde lib/ como fallback si Composer no lo tiene
        if (!class_exists('setasign\Fpdi\Fpdi')) {
            $loader = __DIR__ . '/../lib/fpdi_loader.php';
            if (file_exists($loader)) require_once $loader;
        }
        if (!class_exists('setasign\Fpdi\Fpdi')) {
            return ['status' => 'error', 'message' => 'Librería FPDI no disponible en el servidor.'];
        }

        $dummy = [
            'id_accesorio'     => '001',
            'tipo'             => 'Eslinga de Cadena',
            'marca'            => 'CROSBY',
            'modelo'           => 'G-100',
            'serie'            => 'SC2026-0129',
            'capacidad'        => '3.25 Ton',
            'medidas'          => '1" × 3 m',
            'estado'           => 'APTO',
            // Datos ficticios: la muestra queda en una carpeta pública, así que
            // no lleva nombres de clientes ni de inspectores reales.
            'cliente'          => 'EMPRESA DE EJEMPLO S.A. DE C.V.',
            'fecha_inspeccion' => '26/03/2026',
            'inspector'          => 'Ing. Nombre del Inspector',
            'folio'              => 'AB.45180-25656-2026MX',
            'total_accesorios'   => '15 ACCESORIOS INSPECCIONADOS',
            'lugar_inspeccion'   => 'Altamira, Tamaulipas',
        ];

        try {
        $pdf = new \setasign\Fpdi\Fpdi();
        $pdf->setSourceFile($rutaTpl);
        $tplIdx = $pdf->importPage(1);
        $sz = $pdf->getTemplateSize($tplIdx);
        $pdf->AddPage($sz['width'] > $sz['height'] ? 'L' : 'P', [$sz['width'], $sz['height']]);
        $pdf->useTemplate($tplIdx);

        foreach ($campos as $c) {
            $x     = (float)($c['x']     ?? 0);
            $y     = (float)($c['y']     ?? 0);
            $ancho = (float)($c['ancho'] ?? 0);
            if ($c['campo'] === 'firma_inspector') {
                // Vista previa: sólo se marca dónde irá la firma, igual que en
                // la de maquinaria. Antes se estampaba la firma real del primer
                // inspector con firma en un PDF de muestra que queda en
                // uploads/reportes, carpeta que se sirve sin sesión.
                $anchoF = $ancho ?: 40;
                $altoF  = (float)($c['alto'] ?? ($ancho ?: 20));
                $pdf->SetDrawColor(150, 150, 150);
                $pdf->Rect($x, $y, $anchoF, $altoF);
                $pdf->SetTextColor(120, 120, 120);
                $pdf->SetFont('Helvetica', 'I', 7);
                pdfCell($pdf, $x, $y + max(0, $altoF / 2 - 2), $anchoF, 7, fpdfStr('Firma del inspector'));
                continue;
            }
            if ($c['campo'] === 'qr_imagen') {
                // Usar un QR de muestra apuntando a la URL de validación
                $qrTmp = sys_get_temp_dir() . '/avba_qr_prev_acc.png';
                $qrData = qrPngBytes(rtrim(SITE_URL, '/') . '/validar.html?qr=PREVIEW');
                if ($qrData) {
                    file_put_contents($qrTmp, $qrData);
                    $alto = (float)($c['alto'] ?? ($ancho ?: 25));
                    $pdf->Image($qrTmp, $x, $y, $ancho ?: 25, $alto);
                    @unlink($qrTmp);
                }
                continue;
            }
            $val   = $dummy[$c['campo']] ?? '';
            $color = str_pad(ltrim($c['color'] ?? '000000', '#'), 6, '0', STR_PAD_LEFT);
            [$r, $g, $b] = sscanf($color, '%02x%02x%02x');
            $pdf->SetTextColor($r ?? 0, $g ?? 0, $b ?? 0);
            $pdf->SetFont($c['fuente'] ?? 'Helvetica', $c['negrita'] ? 'B' : '', $c['tamano'] ?? 11);
            pdfCell($pdf, $x, $y, $ancho, (int)($c['tamano'] ?? 11), fpdfStr((string)$val));
        }

        $dir = __DIR__ . '/../uploads/reportes/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $nombre = 'PREVIEW_CERT_ACC.pdf';
        file_put_contents($dir . $nombre, protegerPdf($pdf->Output('S')));
        return ['status' => 'success', 'url' => 'uploads/reportes/' . $nombre];

        } catch (\Exception $e) {
            $comp = fpdiMsgCompresion($e);
            return ['status' => 'error', 'message' => $comp ?? ('Error generando vista previa: ' . $e->getMessage())];
        }
    }

    /**
     * Deja la lista de componentes de un juego en una pieza por renglón.
     *
     * Se acepta lo que el inspector teclee —saltos de línea, comas o punto y
     * coma— porque en campo se captura rápido y sin formato; el informe la
     * imprime tal cual queda aquí. Cada renglón se guarda en mayúsculas, como
     * el resto de los datos del accesorio.
     */
    private function normalizarComponentes($raw): ?string {
        $texto = trim((string)$raw);
        if ($texto === '') return null;
        $partes = preg_split('/[\r\n;]+|,(?![^(]*\))/u', $texto);
        $limpias = [];
        foreach ($partes as $p) {
            $p = mb_strtoupper(trim($p));
            if ($p !== '') $limpias[] = $p;
        }
        if (!$limpias) return null;
        // 20 renglones bastan para cualquier aparejo y evitan que un pegado
        // accidental llene el documento.
        return mb_substr(implode("\n", array_slice($limpias, 0, 20)), 0, 2000);
    }

    /**
     * Deja constancia en el banco de que la placa quedó ocupada, y libera la
     * anterior si se sustituyó.
     *
     * El código NO tiene que existir de antemano: Calidad lo captura libre y
     * aquí se da de alta como usado. Sin este paso el banco no se entera de las
     * placas asignadas a un accesorio y el botón de "siguiente disponible"
     * volvería a proponer una que ya está pegada en un equipo.
     */
    private function ocuparQr(string $nuevo, ?string $anterior = null): void {
        $nuevo    = trim($nuevo);
        $anterior = trim((string)$anterior);
        if ($anterior !== '' && $anterior !== $nuevo) {
            try {
                $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?")
                    ->execute([$anterior]);
            } catch (\Throwable $e) { error_log('[Accesorios] liberar QR: ' . $e->getMessage()); }
        }
        if ($nuevo !== '' && function_exists('qrRegistrarUsado')) qrRegistrarUsado($this->pdo, $nuevo);
    }

    /**
     * Tipos en los que la etiqueta interna, el número de serie y el código QR
     * son el mismo dato.
     *
     * Un grillete no trae número de serie de fábrica: lo que lo identifica es la
     * placa que le pegamos, y ese número es a la vez su etiqueta interna y su
     * QR. Capturarlo tres veces sólo abre la puerta a que los tres queden
     * distintos y el certificado no cuadre con la pieza.
     *
     * Es una casilla del catálogo y no una lista de nombres a propósito: hay
     * tipos que llevan "grillete" en el nombre —el juego de poleas, la eslinga
     * con terminación en grillete— y ésos sí tienen serie propia.
     */
    private function ensureTipoCodigoUnico(): bool {
        // Una vez por instancia: se consulta desde varios sitios y no hace falta
        // lanzar el ALTER en cada uno. Va en el objeto y no en una estática
        // porque la respuesta depende de la conexión.
        if ($this->codigoUnicoDisponible !== null) return $this->codigoUnicoDisponible;
        // Con la versión del esquema aplicada la columna ya existe (se marcó
        // sólo después de comprobarla).
        if ($this->esquemaListo) return $this->codigoUnicoDisponible = true;

        try {
            // Se pregunta antes de lanzar el ALTER: aunque la columna exista,
            // el ALTER pide la tabla en exclusiva.
            if (!columnaExiste($this->pdo, 'accesorios_tipos', 'codigo_unico')) {
                $this->pdo->exec(
                    "ALTER TABLE accesorios_tipos ADD COLUMN codigo_unico TINYINT(1) NOT NULL DEFAULT 0"
                );
            }
        } catch (\Throwable $e) { /* se comprueba abajo */ }

        // Se comprueba en lugar de darlo por hecho: si la columna no se pudo
        // crear —permisos, la tabla ocupada por otra conexión— el resto del
        // módulo tiene que seguir funcionando sin ella, no reventar el catálogo
        // de tipos entero.
        try {
            $this->pdo->query("SELECT codigo_unico FROM accesorios_tipos LIMIT 0");
            $this->codigoUnicoDisponible = true;
        } catch (\Throwable $e) {
            error_log('[Accesorios] codigo_unico no disponible: ' . $e->getMessage());
            $this->codigoUnicoDisponible = false;
        }
        return $this->codigoUnicoDisponible;
    }

    /** Los tres campos que pueden compartir código. */
    public const CAMPOS_CODIGO = ['ETIQUETA', 'SERIE', 'QR'];

    /**
     * Deja lista la columna que dice CUÁLES campos comparten código.
     *
     * Antes era un sí/no: o los tres iguales, o los tres distintos. Resultó
     * insuficiente —hay piezas cuya placa y QR son el mismo número pero que sí
     * traen serie de fábrica—, así que ahora se guarda el conjunto.
     *
     * Se pregunta a information_schema en vez de usar IF NOT EXISTS: esa forma
     * es de MariaDB y MySQL 8 la rechaza.
     */
    private function ensureTipoCodigoCampos(): bool {
        // En el objeto y no en una estática: la respuesta depende de la
        // conexión, y cada división tiene su propia base.
        if ($this->codigoCamposDisponible !== null) return $this->codigoCamposDisponible;
        if ($this->esquemaListo) return $this->codigoCamposDisponible = true;
        $ok = false;
        try {
            $q = $this->pdo->prepare(
                "SELECT COUNT(*) FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'accesorios_tipos'
                    AND COLUMN_NAME = 'codigo_unico_campos'"
            );
            $q->execute();
            if ((int)$q->fetchColumn() === 0) {
                $this->pdo->exec(
                    "ALTER TABLE accesorios_tipos
                     ADD COLUMN codigo_unico_campos VARCHAR(40) NOT NULL DEFAULT ''"
                );
                // Lo que ya existía con la casilla puesta compartía los tres.
                if ($this->ensureTipoCodigoUnico()) {
                    $this->pdo->exec(
                        "UPDATE accesorios_tipos SET codigo_unico_campos = 'ETIQUETA,SERIE,QR'
                          WHERE codigo_unico = 1 AND codigo_unico_campos = ''"
                    );
                }
            }
            $ok = true;
        } catch (\Throwable $e) {
            error_log('[Accesorios] codigo_unico_campos no disponible: ' . $e->getMessage());
            $ok = false;
        }
        return $this->codigoCamposDisponible = $ok;
    }

    /** Normaliza lo que llega del navegador a un conjunto válido y ordenado. */
    private static function normalizarCampos($valor): array {
        if (is_string($valor)) $valor = explode(',', $valor);
        if (!is_array($valor)) return [];
        $limpio = [];
        foreach ($valor as $v) {
            $v = strtoupper(trim((string)$v));
            if (in_array($v, self::CAMPOS_CODIGO, true) && !in_array($v, $limpio, true)) {
                $limpio[] = $v;
            }
        }
        // Se guarda siempre en el mismo orden, para que dos tipos con la misma
        // combinación se vean iguales en la base y en la pantalla.
        return array_values(array_filter(self::CAMPOS_CODIGO, fn($c) => in_array($c, $limpio, true)));
    }

    /**
     * Qué campos comparten código en este tipo.
     *
     * Un solo campo no comparte nada con nadie, así que devuelve vacío: exigir
     * dos evita que una casilla suelta active el espejo y sobrescriba un dato
     * que el capturista puso a propósito.
     */
    private function tipoCodigoCampos(?int $tipoId): array {
        if (!$tipoId) return [];
        if ($this->ensureTipoCodigoCampos()) {
            try {
                $st = $this->pdo->prepare("SELECT codigo_unico_campos FROM accesorios_tipos WHERE id = ?");
                $st->execute([$tipoId]);
                $campos = self::normalizarCampos((string)$st->fetchColumn());
                if (count($campos) >= 2) return $campos;
                if ($campos) return [];
            } catch (\Throwable $e) { /* se cae al modo viejo */ }
        }
        // Base que aún no tiene la columna: vale el sí/no de siempre.
        return $this->tipoCodigoUnico($tipoId) ? self::CAMPOS_CODIGO : [];
    }

    /** ¿Este tipo comparte etiqueta, serie y QR? (modo anterior) */
    private function tipoCodigoUnico(?int $tipoId): bool {
        if (!$tipoId || !$this->ensureTipoCodigoUnico()) return false;
        try {
            $st = $this->pdo->prepare("SELECT codigo_unico FROM accesorios_tipos WHERE id = ?");
            $st->execute([$tipoId]);
            return (int)$st->fetchColumn() === 1;
        } catch (\Throwable $e) { return false; }
    }

    /**
     * Iguala el valor SÓLO de los campos que el tipo declara compartidos.
     *
     * Los que no están en el conjunto se devuelven tal como llegaron: en un
     * tipo donde la etiqueta y el QR son el mismo número pero la serie es la
     * de fábrica, tocar la serie sería destruir un dato real.
     *
     * Manda el QR si viene y está compartido, porque es el número impreso en
     * la placa; si no, la serie, y en último término la etiqueta. Un valor que
     * no tenga forma de placa se copia en etiqueta y serie, pero no en el QR:
     * ahí sólo caben 9 o 10 dígitos y meter otra cosa rompería la validación
     * pública.
     *
     * @param array $campos Subconjunto de CAMPOS_CODIGO. Con menos de dos no
     *                      hay nada que unificar y todo se devuelve intacto.
     * @return array{0:string,1:string,2:string,3:bool} etiqueta, serie, qr, ¿el QR quedó fuera?
     */
    private function unificarCodigos(string $idAcc, string $serie, string $qr, array $campos = self::CAMPOS_CODIGO): array {
        $campos = self::normalizarCampos($campos);
        if (count($campos) < 2) return [$idAcc, $serie, $qr, false];

        $comparte = fn(string $c) => in_array($c, $campos, true);

        // El valor sale únicamente de los campos compartidos.
        $valor = '';
        foreach ([['QR', $qr], ['SERIE', $serie], ['ETIQUETA', $idAcc]] as [$campo, $v]) {
            if ($comparte($campo) && $v !== '') { $valor = $v; break; }
        }
        if ($valor === '') return [$idAcc, $serie, $qr, false];

        $sirveDeQr = qrFormatoValido($valor);
        $fuera     = $comparte('QR') && !$sirveDeQr;

        return [
            $comparte('ETIQUETA') ? mb_strtoupper($valor) : $idAcc,
            $comparte('SERIE')    ? mb_strtoupper($valor) : $serie,
            $comparte('QR')       ? ($sirveDeQr ? $valor : '') : $qr,
            $fuera,
        ];
    }

    private function ensureAccIzajeQrColumn(): bool {
        // Ya revisado en esta base (ver ESQUEMA_VERSION): nada que hacer.
        if ($this->esquemaListo) return true;
        $ok = true;
        // Se comprueba information_schema en vez de usar ADD COLUMN IF NOT
        // EXISTS: esa forma sólo existe en MariaDB, en MySQL 8 el ALTER falla
        // entero y la columna nunca llegaría a crearse.
        foreach ([
            'qr_codigo'   => "ALTER TABLE accesorios_izaje ADD COLUMN qr_codigo VARCHAR(20) NULL",
            // Un juego (motón con sus grilletes, aparejo, etc.) se registra como
            // un accesorio más: lleva su propia capacidad y su propio resultado,
            // y aquí se anota de qué piezas se compone.
            'componentes' => "ALTER TABLE accesorios_izaje ADD COLUMN componentes TEXT NULL",
            // Certificado propio de la pieza, cuando se emite uno por accesorio
            // en vez de uno por lote.
            'cert_url'    => "ALTER TABLE accesorios_izaje ADD COLUMN cert_url VARCHAR(500) NULL",
        ] as $col => $ddl) {
            try {
                if (!columnaExiste($this->pdo, 'accesorios_izaje', $col)) $this->pdo->exec($ddl);
            } catch (\Throwable $e) {
                error_log("[Accesorios] columna $col: " . $e->getMessage());
                $ok = false;
            }
        }
        return $ok;
    }

    private function qrDisponible(string $qr, int $excludeAccId = 0): bool {
        /* El banco dice "usada", pero eso sólo pesa si algún registro la trae
           de verdad. Una marca huérfana —de un registro que soltó su código
           sin devolverlo al banco— dejaba bloqueada una placa libre, y el
           aviso no podía nombrar a ningún dueño porque no lo había. */
        $r = $this->pdo->prepare("SELECT id FROM qr_codigos WHERE identificador = ? AND usado = 1");
        $r->execute([$qr]);
        if ($r->fetch()
            && !qrHuerfano($this->pdo, $qr, ['tabla' => 'accesorios_izaje', 'id' => $excludeAccId])) {
            return false;
        }

        // equipos
        $r = $this->pdo->prepare("SELECT id FROM equipos WHERE qr_codigo = ? LIMIT 1");
        $r->execute([$qr]);
        if ($r->fetch()) return false;

        // Los QR adicionales de un equipo también son suyos: la validación
        // pública los resuelve a ese equipo. Sin esta consulta, la placa extra
        // de una grúa podía asignarse a un accesorio y el código quedaba repetido.
        try {
            $r = $this->pdo->prepare("SELECT 1 FROM equipos_qr_extra WHERE qr = ? LIMIT 1");
            $r->execute([$qr]);
            if ($r->fetch()) return false;
        } catch (\Throwable $e) { /* la tabla aún no existe: no hay adicionales */ }

        // participantes_cursos
        $r = $this->pdo->prepare("SELECT id FROM participantes_cursos WHERE qr_codigo = ? LIMIT 1");
        $r->execute([$qr]);
        if ($r->fetch()) return false;

        // accesorios_sesiones
        $r = $this->pdo->prepare("SELECT id FROM accesorios_sesiones WHERE qr_codigo = ? LIMIT 1");
        $r->execute([$qr]);
        if ($r->fetch()) return false;

        // arneses: faltaban aquí, así que un código ya pegado en un arnés podía
        // reasignarse a un accesorio y la validación pública devolvería dos
        // registros para el mismo número.
        foreach (['arneses_sesiones', 'arneses_items'] as $tabla) {
            try {
                $r = $this->pdo->prepare("SELECT id FROM `$tabla` WHERE qr_codigo = ? LIMIT 1");
                $r->execute([$qr]);
                if ($r->fetch()) return false;
            } catch (\Throwable $e) { /* el módulo aún no está instalado */ }
        }

        // accesorios_izaje (excluding self)
        $sql    = "SELECT id FROM accesorios_izaje WHERE qr_codigo = ?";
        $params = [$qr];
        if ($excludeAccId > 0) { $sql .= " AND id != ?"; $params[] = $excludeAccId; }
        $r = $this->pdo->prepare($sql);
        $r->execute($params);
        if ($r->fetch()) return false;

        return true;
    }

    public function getSiguienteQrAcc(): array {
        $this->ensureAccIzajeQrColumn();
        // Se entrega la placa libre más baja del banco, sin inventar números:
        // las placas de accesorios vienen impresas y hay lotes de 9 y de 10
        // dígitos conviviendo.
        $qr = siguienteQrAccesorio($this->pdo);
        if ($qr === '') {
            return ['status' => 'error', 'message' =>
                'No hay placas libres en el banco de códigos. Carga el lote nuevo desde Calidad → Códigos QR, o captura el código a mano.'];
        }
        return ['status' => 'success', 'qr' => $qr];
    }

    /**
     * Varias placas libres de golpe, para clonar un lote de piezas iguales.
     * Si el banco no alcanza se entregan las que haya y se dice cuántas
     * faltan: es preferible a devolver error y dejar al inspector sin nada.
     */
    public function getSiguientesQrAcc(int $n): array {
        $this->ensureAccIzajeQrColumn();
        $n    = max(1, min(50, $n));
        $qrs  = siguientesQrAccesorio($this->pdo, $n);
        if (!$qrs) {
            return ['status' => 'error', 'message' =>
                'No hay placas libres en el banco de códigos. Carga el lote nuevo desde Calidad → Códigos QR, o captura los códigos a mano.'];
        }
        $faltan = $n - count($qrs);
        return [
            'status'  => 'success',
            'qrs'     => $qrs,
            'faltan'  => $faltan,
            'message' => $faltan > 0
                ? "El banco sólo tiene " . count($qrs) . " placa(s) libre(s); faltan $faltan por capturar a mano."
                : '',
        ];
    }

    public function asignarQrAccesorio(int $id, string $qr): array {
        $this->ensureAccIzajeQrColumn();
        if (!qrFormatoValido($qr))
            return ['status' => 'error', 'message' => qrMensajeFormato()];
        // Los accesorios no tienen serie propia definida y conviven placas de 9
        // y de 10 dígitos, así que sólo se rechaza lo que sí está definido: un
        // código de la serie de personal no puede acabar en un accesorio.
        if (qrEsDeSerie($qr, QR_PREFIJO_PERSONAL))
            return ['status' => 'error', 'message' =>
                'Ese código pertenece a la serie de personal (empieza con ' . QR_PREFIJO_PERSONAL . '); no puede asignarse a un accesorio.'];

        $chk = $this->pdo->prepare(
            "SELECT a.id, a.qr_codigo, s.estatus AS sesion_estatus
               FROM accesorios_izaje a LEFT JOIN accesorios_sesiones s ON s.id = a.sesion_id
              WHERE a.id = ?"
        );
        $chk->execute([$id]);
        $row = $chk->fetch();
        if (!$row) return ['status' => 'error', 'message' => 'Accesorio no encontrado.'];
        // La placa de una pieza aprobada o emitida es la que ya valida en
        // público y la que imprimen sus documentos: no se cambia por aquí. La
        // ruta ASIGNAR_QR_ACCESORIO ya lo revisa; se repite aquí para que
        // ningún otro llamador pueda saltárselo.
        if (in_array(strtoupper((string)($row['sesion_estatus'] ?? '')), self::EMITIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La sesión de esta pieza ya fue aprobada o emitida: su placa no se cambia aquí. '
              . 'Devuélvela a revisión y vuelve a emitirla.'];
        }

        if ($row['qr_codigo'] !== $qr && !$this->qrDisponible($qr, $id))
            return ['status' => 'error',
                'message' => avisoQrOcupado($this->pdo, $qr, ['tabla' => 'accesorios_izaje', 'id' => $id])];

        $this->pdo->prepare("UPDATE accesorios_izaje SET qr_codigo = ? WHERE id = ?")
            ->execute([$qr, $id]);
        $this->ocuparQr($qr, $row['qr_codigo'] ?? '');

        return ['status' => 'success', 'message' => 'QR asignado correctamente.', 'qr' => $qr];
    }

    private function ensureAccSesionesColumns(): bool {
        // Ya revisado en esta base (ver ESQUEMA_VERSION): nada que hacer.
        if ($this->esquemaListo) return true;
        $needed = [
            'estatus'    => "ALTER TABLE accesorios_sesiones ADD COLUMN estatus    VARCHAR(30)  NOT NULL DEFAULT 'PENDIENTE'",
            'qr_codigo'  => "ALTER TABLE accesorios_sesiones ADD COLUMN qr_codigo  VARCHAR(20)  NULL",
            'direccion'  => "ALTER TABLE accesorios_sesiones ADD COLUMN direccion  VARCHAR(500) NULL",
            'cert_url'          => "ALTER TABLE accesorios_sesiones ADD COLUMN cert_url          VARCHAR(500) NULL",
            'informe_url'       => "ALTER TABLE accesorios_sesiones ADD COLUMN informe_url       VARCHAR(500) NULL",
            'informe_cumple_url'=> "ALTER TABLE accesorios_sesiones ADD COLUMN informe_cumple_url VARCHAR(500) NULL",
            // Columnas que alinean el flujo con el de arneses y grúas: envío por
            // correo, motivo de devolución/retorno, inspector firmante y
            // sustitución manual de documentos.
            'correo'            => "ALTER TABLE accesorios_sesiones ADD COLUMN correo            VARCHAR(300) NULL",
            'motivo'            => "ALTER TABLE accesorios_sesiones ADD COLUMN motivo            TEXT NULL",
            'inspector_firma'   => "ALTER TABLE accesorios_sesiones ADD COLUMN inspector_firma   VARCHAR(150) NULL",
            // El usuario, además del nombre: la firma se resuelve por cuenta, no
            // emparejando nombres, que cambian y se escriben distinto.
            'inspector_usuario' => "ALTER TABLE accesorios_sesiones ADD COLUMN inspector_usuario VARCHAR(100) NULL",
            'cert_manual_url'   => "ALTER TABLE accesorios_sesiones ADD COLUMN cert_manual_url   VARCHAR(500) NULL",
            'informe_manual_url'=> "ALTER TABLE accesorios_sesiones ADD COLUMN informe_manual_url VARCHAR(500) NULL",
            'fecha_enviado'     => "ALTER TABLE accesorios_sesiones ADD COLUMN fecha_enviado     DATETIME NULL",
            // Qué documentos de la sesión se retiraron del portal del cliente.
            // Se guarda lo OCULTO, no lo visible: así una sesión emitida antes
            // de esta columna llega con la lista vacía y sigue mostrando todo,
            // que es lo que el cliente ya tenía.
            'docs_ocultos'      => "ALTER TABLE accesorios_sesiones ADD COLUMN docs_ocultos      VARCHAR(40) NOT NULL DEFAULT ''",
            // Kit de un equipo: los accesorios se inspeccionan como los que
            // trae una grúa determinada, y el certificado y el informe lo dicen.
            'equipo_tipo'       => "ALTER TABLE accesorios_sesiones ADD COLUMN equipo_tipo       VARCHAR(150) NULL",
            'equipo_marca'      => "ALTER TABLE accesorios_sesiones ADD COLUMN equipo_marca      VARCHAR(150) NULL",
            'equipo_modelo'     => "ALTER TABLE accesorios_sesiones ADD COLUMN equipo_modelo     VARCHAR(150) NULL",
            'equipo_serie'      => "ALTER TABLE accesorios_sesiones ADD COLUMN equipo_serie      VARCHAR(150) NULL",
            'equipo_id'         => "ALTER TABLE accesorios_sesiones ADD COLUMN equipo_id         VARCHAR(150) NULL",
        ];
        // Se atrapa Throwable, no sólo PDOException: esta clase se construye en
        // TODAS las peticiones, incluida la de iniciar sesión, así que un fallo
        // de migración no puede tumbar el sistema entero.
        // Una sola consulta con todas las columnas, en vez de una por columna.
        try {
            $hay = array_flip(array_map('strtolower', $this->pdo->query(
                "SELECT COLUMN_NAME FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'accesorios_sesiones'"
            )->fetchAll(PDO::FETCH_COLUMN)));
        } catch (\Throwable $e) {
            error_log('[Accesorios] columnas de sesiones: ' . $e->getMessage());
            return false;
        }
        $ok = true;
        foreach ($needed as $col => $ddl) {
            if (isset($hay[$col])) continue;
            try {
                $this->pdo->exec($ddl);
            } catch (\Throwable $e) {
                error_log("[Accesorios] columna {$col}: " . $e->getMessage());
                $ok = false;
            }
        }
        return $ok;
    }

    private function ensureEstatusColumn(string $tabla): void {
        // Kept for backward compat; accesorios_sesiones now uses ensureAccSesionesColumns
        if ($tabla === 'accesorios_sesiones') {
            $this->ensureAccSesionesColumns();
            return;
        }
        try {
            $this->pdo->exec("ALTER TABLE `{$tabla}` ADD COLUMN IF NOT EXISTS estatus VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE'");
        } catch (\PDOException $e) {}
    }

    private function ensurePlantillaAccTable(): void {
        // Ya revisada en esta base (ver ESQUEMA_VERSION).
        if ($this->esquemaListo) return;
        $this->pdo->exec("
            CREATE TABLE IF NOT EXISTS acc_plantilla_informe (
              id            TINYINT UNSIGNED NOT NULL DEFAULT 1,
              plantilla_pdf VARCHAR(500)     NULL,
              pdf_campos    JSON             NULL,
              actualizado   TIMESTAMP        DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              PRIMARY KEY (id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
        $this->pdo->exec("INSERT IGNORE INTO acc_plantilla_informe (id) VALUES (1)");
        // pdf_campos llegó después: se agrega sólo si falta (el ALTER pide la
        // tabla en exclusiva aunque la columna ya exista).
        try {
            if (!columnaExiste($this->pdo, 'acc_plantilla_informe', 'pdf_campos')) {
                $this->pdo->exec("ALTER TABLE acc_plantilla_informe ADD COLUMN pdf_campos JSON NULL");
            }
        } catch (\PDOException $e) { error_log('[Accesorios] pdf_campos: ' . $e->getMessage()); }
    }

    // ── Generar informe PDF de una sesión ──────────────────
    public function generarInforme(int $sesionId, string $usuario): array {
        $det = $this->detalleSesion($sesionId);
        if ($det['status'] !== 'success') return $det;
        $sesion = $det['data'];

        // El año del folio es el de la inspección, no el del día en que se
        // emite: un documento reemitido en enero conserva el folio original.
        $folio = $sesion['control']
            ? formatoFolio($sesion['control'], $sesion['fecha_iso'] ?? $sesion['fecha'] ?? null)
            : 'ACC-' . str_pad((string)$sesionId, 5, '0', STR_PAD_LEFT);
        $html = $this->htmlInforme($sesion, $folio);

        try {
            $url = $this->htmlToPdfMpdf($html, $folio, 'INFORME_ACC', $this->pieFirmado($sesion, $folio));
        } catch (\Throwable $e) {
            return ['status' => 'error', 'message' => 'Error generando PDF: ' . $e->getMessage()];
        }
        return ['status' => 'success', 'url' => $url, 'folio' => $folio];
    }

    // ── Generar certificado con mPDF (una página, HTML template) ──
    /**
     * El recuadro de ítems del certificado.
     *
     * Lo arma PHP y no la plantilla porque los dos modos dicen cosas distintas:
     * el de lote resume cuántas piezas de cada tipo ampara, y el individual
     * describe LA pieza. Dejar la plantilla con un rótulo fijo obligaba a meter
     * la descripción de una pieza bajo el título "resumen de ítems".
     */
    /** «Accesorios pertenecientes al equipo …» en el certificado, si la sesión es de un kit. */
    private function bloqueKit(array $sesion): string {
        $kit = self::textoEquipoKit($sesion);
        if ($kit === '') return '';
        $e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        // Separado del resumen con un renglón: mPDF no respeta aquí margen ni relleno de un div
        return '<br><div class="flabel">ACCESORIOS PERTENECIENTES AL EQUIPO - Accessories belonging to equipment</div>'
             . '<div class="fval">' . $e($kit) . '</div>';
    }

    private function bloqueItems(array $aptos, ?array $pieza = null): string {
        $e = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');

        if ($pieza === null) {
            $cuenta = [];
            foreach ($aptos as $a) {
                $t = textoEstandar($a['tipo_nombre'] ?? '') ?: 'ACCESORIO';
                $cuenta[$t] = ($cuenta[$t] ?? 0) + 1;
            }
            arsort($cuenta);
            $items = [];
            foreach ($cuenta as $t => $n) $items[] = str_pad((string)$n, 2, '0', STR_PAD_LEFT) . ' ' . $t;
            return '<div class="flabel">RESUMEN DE ÍTEMS INSPECCIONADOS - Summary of inspected items</div>'
                 . '<div class="fval">' . $e(implode(', ', $items)) . '</div>';
        }

        // Individual: se enumeran los datos que identifican a la pieza, que es
        // lo que el cliente coteja contra la placa.
        $campos = [
            'Tipo'              => textoEstandar($pieza['tipo_nombre'] ?? ''),
            'ID del accesorio'  => textoEstandar($pieza['id_accesorio'] ?? ''),
            'Marca'             => textoEstandar($pieza['marca'] ?? ''),
            'Modelo'            => textoEstandar($pieza['modelo'] ?? ''),
            'No. de serie'      => textoEstandar($pieza['serie'] ?? ''),
            'Capacidad'         => textoEstandar($pieza['capacidad'] ?? ''),
            'Medidas'           => textoEstandar($pieza['medidas'] ?? ''),
        ];
        $filas = '';
        $col   = 0;
        foreach ($campos as $et => $val) {
            $val = trim((string)$val);
            if ($val === '') continue;
            if ($col === 0) $filas .= '<tr>';
            $filas .= '<td style="width:50%;vertical-align:top;padding:0 4mm 3mm 0;">'
                    . '<div class="flabel">' . $e(mb_strtoupper($et, 'UTF-8')) . '</div>'
                    . '<div class="fval">' . $e($val) . '</div></td>';
            $col++;
            if ($col === 2) { $filas .= '</tr>'; $col = 0; }
        }
        if ($col === 1) $filas .= '<td></td></tr>';

        $comps = array_filter(array_map('trim', explode("\n", textoEstandar($pieza['componentes'] ?? ''))));
        $lista = $comps
            ? '<div class="flabel" style="margin-top:2mm">SE COMPONE DE - Components</div>'
            . '<div class="fval">' . $e(implode(' · ', $comps)) . '</div>'
            : '';

        return '<div class="flabel">ACCESORIO CERTIFICADO - Certified item</div>'
             . '<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:2mm">' . $filas . '</table>'
             . $lista;
    }

    /**
     * La redacción del cuerpo, en plural o en singular.
     *
     * El certificado de una sola eslinga decía "los accesorios descritos ... se
     * encuentran aptas". Son las tres frases del cuerpo donde el documento
     * nombra lo que ampara; el resto del texto sirve igual para los dos modos.
     */
    private function textosSujeto(bool $individual): array {
        return $individual ? [
            '{sujeto_descrito}' => 'el accesorio descrito en el presente documento fue inspeccionado',
            '{sujeto_apto}'     => 'El accesorio de izaje inspeccionado se encuentra',
            '{sujeto_danio}'    => 'al accesorio',
        ] : [
            '{sujeto_descrito}' => 'los accesorios descritos en el presente documento fueron inspeccionados',
            '{sujeto_apto}'     => 'Los accesorios de izaje inspeccionados se encuentran',
            '{sujeto_danio}'    => 'a los accesorios',
        ];
    }

    public function generarCertAcc(int $sesionId, string $usuario): array {
        $det = $this->detalleSesion($sesionId);
        if ($det['status'] !== 'success') return $det;
        $sesion = $det['data'];

        $accs = $sesion['accesorios'] ?? [];
        if (!$accs)
            return ['status' => 'error', 'message' => 'Esta sesión no tiene accesorios registrados.'];

        // El certificado ampara lo que PASÓ la inspección. Contaba todos los
        // accesorios de la sesión, así que una sesión de diez eslingas con ocho
        // rechazadas salía certificando diez: el documento decía que estaban
        // aptas piezas que el propio informe declaraba no aptas.
        $aptos = array_values(array_filter($accs, fn($a) => self::esApto($a)));
        if (!$aptos) {
            return ['status' => 'error', 'message' =>
                'Ningún accesorio de esta sesión resultó apto, así que no hay nada que certificar. '
              . 'El informe de la inspección sí se puede emitir.'];
        }

        $qrCodigo = $sesion['qr_codigo'] ?? '';
        if (!$qrCodigo)
            return ['status' => 'error', 'message' => 'La sesión no tiene código QR. Apruébala en Calidad primero.'];

        // QR base64
        $qrB64 = qrDataUri(textoQR($qrCodigo), 300, 4);

        // El año del folio es el de la inspección, no el del día en que se
        // emite: un documento reemitido en enero conserva el folio original.
        $folio = $sesion['control']
            ? formatoFolio($sesion['control'], $sesion['fecha_iso'] ?? $sesion['fecha'] ?? null)
            : 'ACC-' . str_pad((string)$sesionId, 5, '0', STR_PAD_LEFT);

        // Vigencia = 1 año desde la fecha de inspección
        $vigencia = '';
        $fechaStr = $sesion['fecha'] ?? '';
        if ($fechaStr) {
            $fv = \DateTime::createFromFormat('d/m/Y', $fechaStr);
            if ($fv) { $fv->modify('+1 year'); $vigencia = $fv->format('d/m/Y'); }
        }

        $noAcreditacion = numeroAcreditacion();
        $e = fn($s) => htmlspecialchars((string)($s ?? ''), ENT_QUOTES, 'UTF-8');

        $map = [
            '{folio}'            => $e($folio),
            '{cliente}'          => $e(mb_strtoupper(trim($sesion['cliente'] ?? ''), 'UTF-8')),
            '{bloque_items}'     => $this->bloqueItems($aptos) . $this->bloqueKit($sesion),
            '{fecha_inspeccion}' => $e($fechaStr),
            '{vigencia}'         => $e($vigencia),
            '{no_acreditacion}'  => $e($noAcreditacion),
            '{anexo_acreditacion}' => $e(textoAnexoAcreditacion()),
            '{anexo_clausula}'   => $e(textoAnexoClausula()),
            '{qr_imagen}'        => $qrB64 ?: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
        ] + $this->textosSujeto(count($aptos) === 1);

        $templatePath = __DIR__ . '/../certificado_accesorios_preview.html';
        if (!file_exists($templatePath))
            return ['status' => 'error', 'message' => 'Plantilla HTML de certificado no encontrada.'];

        $html = str_replace(array_keys($map), array_values($map), file_get_contents($templatePath));

        try {
            $url = $this->htmlToPdfMpdf($html, $folio, 'CERT_ACC');
        } catch (\Throwable $ex) {
            return ['status' => 'error', 'message' => 'Error generando certificado: ' . $ex->getMessage()];
        }

        return ['status' => 'success', 'url' => $url, 'folio' => $folio];
    }

    /**
     * Certificado de UN accesorio.
     *
     * El de lote ampara la inspección completa en una hoja; éste ampara una
     * pieza y lleva su propio folio, su propio QR y los datos con los que el
     * cliente la coteja contra la placa. Es lo que piden quienes entregan cada
     * eslinga a un frente distinto: el certificado viaja con la pieza.
     *
     * Misma plantilla que el de lote, para que los dos se vean igual.
     *
     * @param bool $persistir Guarda la URL en el accesorio. En falso sólo genera.
     */
    public function generarCertAccesorio(int $accId, string $usuario, bool $persistir = true): array {
        $this->ensureAccIzajeQrColumn();

        // Columnas que pueden no existir en una base sin migrar: nombrarlas a
        // secas dejaría sin emitir ningún certificado.
        $colOcultos   = $this->hayColumna('accesorios_sesiones', 'docs_ocultos')
            ? 's.docs_ocultos' : "'' AS docs_ocultos";
        $colPublicado = columnaExiste($this->pdo, 'accesorios_sesiones', 'publicado')
            ? 's.publicado' : "0 AS publicado";
        // El equipo del kit, como en el certificado de lote: los dos deben
        // decir a qué grúa pertenecen las piezas.
        $colKit = $this->hayColumna('accesorios_sesiones', 'equipo_tipo')
            ? implode(', ', array_map(fn($c) => "s.$c", self::CAMPOS_KIT))
            : implode(', ', array_map(fn($c) => "NULL AS $c", self::CAMPOS_KIT));

        $st = $this->pdo->prepare(
            "SELECT a.*, COALESCE(t.nombre,'') AS tipo_nombre,
                    s.id AS sesion_id, s.cliente, s.control, s.estatus,
                    DATE_FORMAT(s.fecha,'%d/%m/%Y') AS fecha_fmt,
                    {$colOcultos}, {$colPublicado}, {$colKit}
             FROM accesorios_izaje a
             LEFT JOIN accesorios_tipos t ON t.id = a.tipo_id
             LEFT JOIN accesorios_sesiones s ON s.id = a.sesion_id
             WHERE a.id = ?"
        );
        $st->execute([$accId]);
        $a = $st->fetch(PDO::FETCH_ASSOC);
        if (!$a) return ['status' => 'error', 'message' => 'Accesorio no encontrado.'];

        if (!self::esApto($a)) {
            return ['status' => 'error', 'message' =>
                'Este accesorio no resultó apto, así que no se le emite certificado. '
              . 'Debe retirarse de servicio.'];
        }
        if (empty($a['control'])) {
            return ['status' => 'error', 'message' =>
                'La inspección todavía no tiene folio; debe aprobarse en Calidad primero.'];
        }
        // Guardarlo es emitirlo: sólo desde una sesión aprobada por Calidad
        // (una devuelta o retornada tiene datos que alguien está corrigiendo).
        if ($persistir && !in_array((string)($a['estatus'] ?? ''), self::EMITIBLES, true)) {
            return ['status' => 'error', 'message' =>
                'La sesión está en ' . (($a['estatus'] ?? '') ?: 'PENDIENTE')
              . ': sólo se emite el certificado de una sesión aprobada por Calidad.'];
        }
        // El QR es lo que lleva la placa pegada a la pieza: sin él, el
        // certificado no se puede verificar contra el accesorio que ampara.
        if (empty($a['qr_codigo'])) {
            return ['status' => 'error', 'message' =>
                'Este accesorio no tiene código QR asignado. Asígnalo en Calidad antes de certificarlo.'];
        }

        // Mismo formato de siempre (folio de la sesión + número de pieza), pero
        // con el año de la inspección en vez del año en curso.
        $folio = 'AB.' . $a['control'] . '-' . str_pad((string)$accId, 4, '0', STR_PAD_LEFT)
               . '-' . (anioDeFecha($a['fecha_fmt'] ?? null) ?? date('Y')) . 'MX';

        $vigencia = '';
        if (!empty($a['fecha_fmt'])) {
            $fv = \DateTime::createFromFormat('d/m/Y', $a['fecha_fmt']);
            if ($fv) { $fv->modify('+1 year'); $vigencia = $fv->format('d/m/Y'); }
        }

        $qrB64 = qrDataUri(textoQR($a['qr_codigo']), 300, 4);
        $e = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');

        $map = [
            '{folio}'            => $e($folio),
            '{cliente}'          => $e(mb_strtoupper(trim($a['cliente'] ?? ''), 'UTF-8')),
            '{bloque_items}'     => $this->bloqueItems([], $a) . $this->bloqueKit($a),
            '{fecha_inspeccion}' => $e($a['fecha_fmt'] ?? ''),
            '{vigencia}'         => $e($vigencia),
            '{no_acreditacion}'  => $e(numeroAcreditacion()),
            '{anexo_acreditacion}' => $e(textoAnexoAcreditacion()),
            '{anexo_clausula}'   => $e(textoAnexoClausula()),
            '{qr_imagen}'        => $qrB64 ?: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
        ] + $this->textosSujeto(true);

        $plantilla = __DIR__ . '/../certificado_accesorios_preview.html';
        if (!file_exists($plantilla))
            return ['status' => 'error', 'message' => 'Plantilla HTML de certificado no encontrada.'];

        try {
            $url = $this->htmlToPdfMpdf(
                str_replace(array_keys($map), array_values($map), file_get_contents($plantilla)),
                $folio, 'CERT_ACC'
            );
        } catch (\Throwable $ex) {
            return ['status' => 'error', 'message' => 'Error generando certificado: ' . $ex->getMessage()];
        }

        $abs = rtrim(SITE_URL, '/') . '/' . ltrim($url, '/');
        if ($persistir) {
            try {
                $this->pdo->prepare("UPDATE accesorios_izaje SET cert_url = ? WHERE id = ?")
                          ->execute([$abs, $accId]);
            } catch (\Throwable $ex) {
                error_log('[Accesorios] cert_url: ' . $ex->getMessage());
            }
            if (class_exists('Huella')) {
                Huella::emitido($this->pdo, 'accesorio', (int)($a['sesion_id'] ?? 0), 'pieza:' . $accId, $usuario, $abs);
            }
        }
        $sesionVisible = ((string)($a['estatus'] ?? '') === 'EMITIDO') || (int)($a['publicado'] ?? 0) === 1;
        $piezasVisibles = !in_array('piezas',
            array_map('trim', explode(',', (string)($a['docs_ocultos'] ?? ''))), true);
        $enPortal = $sesionVisible && $piezasVisibles;

        return ['status' => 'success', 'url' => $abs, 'folio' => $folio, 'id' => $accId,
                'en_portal' => $enPortal,
                'message'   => 'Certificado ' . $folio . ' emitido. '
                    . ($enPortal
                        ? 'Ya está disponible en el portal del cliente.'
                        : 'Todavía no se ve en el portal: usa "Emitir y publicar" para dejarlo disponible.')];
    }

    /** Segundos que se permite trabajar a una sola petición de emisión en lote. */
    private const LOTE_SEGUNDOS = 20.0;

    /**
     * Emite el certificado de cada accesorio apto de la sesión, por tandas.
     *
     * Veinte piezas son veinte PDF, y cada uno tarda sus segundos. Hacerlos
     * todos en una sola petición se pasaba del tiempo máximo del servidor y la
     * emisión se cortaba a la mitad, sin decir por dónde se había quedado.
     *
     * Así que cada petición trabaja un rato acotado y devuelve cuántas piezas
     * faltan; quien llama vuelve a pedir hasta que no falte ninguna. Como lo ya
     * emitido se salta, cada tanda avanza sobre lo anterior y se puede retomar
     * aunque se caiga la conexión a media emisión.
     *
     * Lo que falle no detiene a los demás: con veinte piezas, que una se quede
     * sin QR no puede dejar sin certificado a las diecinueve restantes.
     *
     * @param bool  $reemitir Rehace también las que ya tienen certificado.
     * @param array $omitir   Ids que ya fallaron antes. Sin esto, una pieza sin
     *                        QR no se emite nunca, sigue contando como
     *                        pendiente y las tandas no terminarían jamás.
     */
    public function generarCertsAccesorios(int $sesionId, string $usuario,
                                           bool $reemitir = false, array $omitir = []): array {
        if ($err = $this->noEmitible($sesionId)) return $err;
        // Una pieza que ya no cumple no conserva el certificado de una emisión
        // anterior: se le retira antes de emitir el de las demás.
        $this->retirarDocsNoAptos($sesionId);
        $det = $this->detalleSesion($sesionId);
        if (($det['status'] ?? '') !== 'success') return $det;

        $aptos = array_values(array_filter($det['data']['accesorios'] ?? [], fn($a) => self::esApto($a)));
        if (!$aptos) {
            return ['status' => 'error', 'message' =>
                'Ningún accesorio de esta sesión resultó apto, así que no hay nada que certificar.'];
        }

        $omitir = array_map('intval', $omitir);
        $cola   = array_values(array_filter($aptos, fn($a) =>
            !in_array((int)$a['id'], $omitir, true)
            && ($reemitir || trim((string)($a['cert_url'] ?? '')) === '')
        ));
        $yaEmitidos = count($aptos) - count($cola) - count(array_intersect(
            array_map(fn($a) => (int)$a['id'], $aptos), $omitir));

        $emitidos = [];
        $fallos   = [];
        $inicio   = microtime(true);
        foreach ($cola as $i => $a) {
            // Se corta por tiempo, pero nunca antes de haber hecho una: si una
            // sola pieza tarda más que la tanda entera, cortar antes de la
            // primera dejaría al cliente pidiendo tandas que no avanzan nada.
            if ($i > 0 && (microtime(true) - $inicio) >= self::LOTE_SEGUNDOS) break;

            // Donde el servidor lo permita, cada pieza arranca con el reloj a
            // cero; donde no, la tanda acotada es la que protege.
            @set_time_limit(60);

            $r = $this->generarCertAccesorio((int)$a['id'], $usuario);
            if (($r['status'] ?? '') === 'success') {
                $emitidos[] = ['id' => (int)$a['id'], 'id_accesorio' => $a['id_accesorio'] ?? '',
                               'folio' => $r['folio'], 'url' => $r['url']];
            } else {
                $fallos[] = ['id' => (int)$a['id'],
                             'id_accesorio' => ($a['id_accesorio'] ?? '') ?: ('#' . $a['id']),
                             'message' => $r['message'] ?? 'No se pudo emitir.'];
            }
        }

        $pendientes = count($cola) - count($emitidos) - count($fallos);
        $completado = $pendientes <= 0;

        if ($completado && !$emitidos && !$fallos) {
            $msg = $yaEmitidos
                ? 'Los ' . $yaEmitidos . ' certificados por accesorio ya estaban emitidos.'
                : 'No había nada que emitir.';
        } else {
            $msg = count($emitidos) . ' certificado(s) emitido(s)';
            if (!$completado) $msg .= ', faltan ' . $pendientes;
            if ($fallos) {
                $msg .= '. Sin emitir: ' . implode('; ', array_map(
                    fn($f) => $f['id_accesorio'] . ' — ' . $f['message'], $fallos));
            } else {
                $msg .= '.';
            }
        }

        return [
            // Una tanda que no emitió nada pero dejó todo hecho no es un error.
            'status'      => ($emitidos || $completado) ? 'success' : 'error',
            'emitidos'    => $emitidos,
            'fallos'      => $fallos,
            'pendientes'  => max(0, $pendientes),
            'completado'  => $completado,
            'total'       => count($aptos),
            'ya_emitidos' => $yaEmitidos,
            'message'     => $msg,
        ];
    }

    /**
     * @param string $pie HTML del pie que se repite en cada hoja. Vacío = sin
     *                    pie, que es como se arma el certificado.
     */
    private function htmlToPdfMpdf(string $html, string $folio, string $sufijo = 'CERT', string $pie = ''): string {
        if (!class_exists('\\Mpdf\\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\Mpdf\\Mpdf'))
            throw new \RuntimeException('mPDF no disponible. Verifica vendor/autoload.php.');

        $rutaDir = UPLOAD_DIR . 'reportes/';
        if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

        // Con pie firmado hay que reservarle espacio en TODAS las hojas: con
        // margen inferior 0 el contenido llegaba al filo del papel —la firma
        // salió a cinco milímetros del borde— y el pie no tenía dónde caber.
        // El certificado no lleva pie: su plantilla trae su propio diseño y
        // márgenes, y se sigue armando exactamente como antes.
        $conPie = $pie !== '';
        $mpdf = new \Mpdf\Mpdf([
            'mode'          => 'utf-8',
            'format'        => 'A4',
            'margin_left'   => 0, 'margin_right'  => 0,
            // mPDF coloca el pie por su borde SUPERIOR a margin_footer del filo
            // y lo escribe hacia abajo: si margin_footer no alcanza para todo el
            // pie, la firma se dibuja fuera de la hoja. 18mm cubren el pie
            // firmado (unos 12mm) y dejan 6mm libres al filo. Medido, no a ojo.
            'margin_top'    => $conPie ?  8 : 0,
            'margin_bottom' => $conPie ? 27 : 0,
            'margin_header' => 0,
            'margin_footer' => $conPie ? 18 : 0,
            'dpi'           => 96,
            'default_font'  => 'dejavusans',
            'tempDir'       => sys_get_temp_dir() . '/mpdf',
        ]);
        $mpdf->SetBasePath(__DIR__ . '/../');
        $mpdf->SetHTMLFooter($pie);

        $prevBacktrack = (int) ini_get('pcre.backtrack_limit');
        ini_set('pcre.backtrack_limit', 10000000);
        $mpdf->WriteHTML($html);
        ini_set('pcre.backtrack_limit', $prevBacktrack);

        // La contraseña de propietario sale de la configuración del servidor
        // (clavePropietarioPdf), no del código publicado en el repositorio.
        $mpdf->SetProtection(['print'], '', clavePropietarioPdf());

        $nombre  = $sufijo . '_AVBA_' . $folio . '_' . date('Ymd_His') . '.pdf';
        $destino = $rutaDir . $nombre;
        $mpdf->Output($destino, 'F');
        return 'uploads/reportes/' . $nombre;
    }

    /* ═══════════════════════════════════════════════════════════
       PUBLICACIÓN EN EL PORTAL DEL CLIENTE
       Publicar y enviar son dos cosas distintas. Hay clientes que piden los
       documentos por su portal y no por correo, y hay documentos que no deben
       salir todavía —un informe con no cumple mientras se negocia el
       reemplazo— aunque el certificado sí.
       Por eso cada uno de los tres documentos de la sesión se publica y se
       retira por separado, y publicar no manda ningún correo.
       ═══════════════════════════════════════════════════════════ */

    /**
     * Lo que el portal del cliente puede mostrar de una sesión.
     *
     * Los tres primeros son documentos de la sesión, cada uno en su columna.
     * 'piezas' no es un documento sino el conjunto de certificados por
     * accesorio: vive en cada pieza, no en la sesión, pero se publica y se
     * retira igual que los demás, que es lo que se espera al manejarlo desde
     * la misma pantalla.
     */
    public const DOCS_PORTAL = ['cert', 'informe', 'cumple', 'piezas'];

    /**
     * ¿Este accesorio pasó la inspección?
     *
     * La regla vive aquí y no repartida por el archivo: de ella depende qué se
     * certifica, y basta que una copia se desvíe para que un documento ampare
     * una pieza que otro declara no apta.
     */
    public static function esApto(array $a): bool {
        return mb_strtoupper(trim((string)($a['estado'] ?? '')), 'UTF-8') === 'CUMPLE';
    }

    private const DOC_COLUMNA = [
        'cert'    => 'cert_url',
        'informe' => 'informe_url',
        'cumple'  => 'informe_cumple_url',
    ];
    private const DOC_NOMBRE = [
        'cert'    => 'certificado',
        'informe' => 'informe completo',
        'cumple'  => 'informe de aprobados',
        'piezas'  => 'certificados por accesorio',
    ];

    /** Estatus desde los que Certificaciones puede emitir, publicar o enviar. */
    private const EMITIBLES = ['APROBADO_CALIDAD', 'EMITIDO'];

    /**
     * null si la sesión puede emitirse; si no, la respuesta de error.
     *
     * Antes cualquier emisión o envío marcaba EMITIDO sin mirar dónde estaba
     * la sesión: una devuelta al inspector o retornada a Calidad podía
     * publicarse en el portal con datos que alguien estaba corrigiendo, y
     * saltarse la aprobación de Calidad.
     */
    private function noEmitible(int $sesionId): ?array {
        if ($sesionId <= 0) return ['status' => 'error', 'message' => 'Sesión no indicada.'];
        $st = $this->pdo->prepare("SELECT estatus FROM accesorios_sesiones WHERE id = ?");
        $st->execute([$sesionId]);
        $est = $st->fetchColumn();
        if ($est === false) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        if (in_array((string)$est, self::EMITIBLES, true)) return null;
        return ['status' => 'error', 'message' =>
            'La sesión está en ' . ((string)$est !== '' ? $est : 'PENDIENTE')
          . ': sólo se emite, publica o envía una sesión aprobada por Calidad.'];
    }

    /**
     * Retira del portal lo que ya no ampara nada tras un cambio de resultados:
     * el certificado individual de cada pieza que ya no cumple y, si ninguna
     * pieza cumple, el certificado del lote (salvo uno sustituido a mano, que
     * es decisión de una persona) y el informe de aprobados. Antes se quedaban
     * publicados los de la emisión anterior, porque la nueva emisión de esos
     * documentos falla —no hay nada que certificar— y no tocaba la columna.
     * El archivo no se borra: queda como constancia de lo que se emitió.
     *
     * @return string[] Nombres de lo retirado, para decirlo en el mensaje.
     */
    private function retirarDocsNoAptos(int $sesionId): array {
        $retirado = [];
        try {
            if ($this->hayColumna('accesorios_izaje', 'cert_url')) {
                $st = $this->pdo->prepare(
                    "UPDATE accesorios_izaje SET cert_url = NULL
                      WHERE sesion_id = ? AND estado <> 'CUMPLE' AND cert_url IS NOT NULL AND cert_url <> ''"
                );
                $st->execute([$sesionId]);
                if ($st->rowCount() > 0) {
                    $retirado[] = $st->rowCount() . ' certificado(s) de piezas que ya no cumplen';
                }
            }
            $n = $this->pdo->prepare("SELECT COUNT(*) FROM accesorios_izaje WHERE sesion_id = ? AND estado = 'CUMPLE'");
            $n->execute([$sesionId]);
            if ((int)$n->fetchColumn() > 0) return $retirado;

            $sql = [
                'cert'   => "UPDATE accesorios_sesiones SET cert_url = NULL
                              WHERE id = ? AND cert_url IS NOT NULL AND cert_url <> ''
                                AND (cert_manual_url IS NULL OR cert_manual_url = '')",
                'cumple' => "UPDATE accesorios_sesiones SET informe_cumple_url = NULL
                              WHERE id = ? AND informe_cumple_url IS NOT NULL AND informe_cumple_url <> ''",
            ];
            foreach ($sql as $doc => $q) {
                $st = $this->pdo->prepare($q);
                $st->execute([$sesionId]);
                if ($st->rowCount() > 0) $retirado[] = self::DOC_NOMBRE[$doc] . ' anterior';
            }
        } catch (\Throwable $e) {
            error_log('[Accesorios] retirarDocsNoAptos: ' . $e->getMessage());
        }
        return $retirado;
    }

    /** Frase para el mensaje, si se retiró algo. */
    private static function avisoRetirados(array $retirados): string {
        return $retirados
            ? ' Se retiró del portal del cliente: ' . implode(', ', $retirados) . '.'
            : '';
    }

    /** Deja la lista en el orden de siempre y descarta lo que no reconozca. */
    private static function normalizarDocs($valor): array {
        if (is_string($valor)) $valor = explode(',', $valor);
        if (!is_array($valor)) return [];
        $limpio = array_map(fn($v) => strtolower(trim((string)$v)), $valor);
        return array_values(array_filter(self::DOCS_PORTAL, fn($d) => in_array($d, $limpio, true)));
    }

    /**
     * Qué documentos de esta sesión están retirados del portal.
     *
     * Si la columna todavía no existe —la migración pudo fallar por permisos—
     * devuelve vacío: nada oculto, que es cómo se comportaba el sistema antes.
     */
    public function docsOcultos(int $sesionId): array {
        if (!$sesionId) return [];
        try {
            $st = $this->pdo->prepare("SELECT docs_ocultos FROM accesorios_sesiones WHERE id = ?");
            $st->execute([$sesionId]);
            return self::normalizarDocs((string)($st->fetchColumn() ?: ''));
        } catch (\Throwable $e) {
            return [];
        }
    }

    private function guardarDocsOcultos(int $sesionId, array $docs): bool {
        try {
            $this->pdo->prepare("UPDATE accesorios_sesiones SET docs_ocultos = ? WHERE id = ?")
                      ->execute([implode(',', self::normalizarDocs($docs)), $sesionId]);
            return true;
        } catch (\Throwable $e) {
            error_log('[Accesorios] docs_ocultos: ' . $e->getMessage());
            return false;
        }
    }

    /** Las URL que hoy tiene guardadas la sesión, por documento. */
    private function urlsDocs(int $sesionId): array {
        $out = ['cert' => '', 'informe' => '', 'cumple' => ''];
        try {
            $st = $this->pdo->prepare(
                "SELECT cert_url, informe_url, informe_cumple_url FROM accesorios_sesiones WHERE id = ?"
            );
            $st->execute([$sesionId]);
            $r = $st->fetch() ?: [];
            foreach (self::DOC_COLUMNA as $doc => $col) $out[$doc] = trim((string)($r[$col] ?? ''));
        } catch (\Throwable $e) { /* sin columnas no hay nada publicado */ }
        return $out;
    }

    /** Cuántas piezas de la sesión tienen ya su certificado individual. */
    private function piezasCertificadas(int $sesionId): int {
        if (!$this->hayColumna('accesorios_izaje', 'cert_url')) return 0;
        try {
            $st = $this->pdo->prepare(
                "SELECT COUNT(*) FROM accesorios_izaje
                 WHERE sesion_id = ? AND cert_url IS NOT NULL AND cert_url <> ''"
            );
            $st->execute([$sesionId]);
            return (int)$st->fetchColumn();
        } catch (\Throwable $e) {
            return 0;
        }
    }

    /**
     * Estado de publicación de los documentos, para pintarlo en pantalla.
     * Un documento sin URL no está publicado aunque no esté en la lista de
     * ocultos: todavía no existe.
     */
    public function estadoPortalAcc(int $sesionId): array {
        $ocultos = $this->docsOcultos($sesionId);
        $urls    = $this->urlsDocs($sesionId);
        $nPiezas = $this->piezasCertificadas($sesionId);
        $out = [];
        foreach (self::DOCS_PORTAL as $doc) {
            // 'piezas' no tiene una URL: existe si alguna pieza ya tiene la suya.
            $hay = $doc === 'piezas' ? $nPiezas > 0 : ($urls[$doc] ?? '') !== '';
            $out[$doc] = [
                'generado'  => $hay,
                'publicado' => $hay && !in_array($doc, $ocultos, true),
                'url'       => $doc === 'piezas' ? '' : ($urls[$doc] ?? ''),
            ];
            if ($doc === 'piezas') $out[$doc]['n'] = $nPiezas;
        }
        return $out;
    }

    /**
     * Genera el documento y lo deja disponible en el portal del cliente, sin
     * enviar correo. $tipo: 'cert' | 'informe' | 'cumple' | 'todo'.
     */
    /**
     * @param array $opts Para 'piezas': 'reemitir' y 'omitir', que se pasan tal
     *                    cual a la emisión por tandas.
     */
    public function publicarPortalAcc(int $sesionId, string $tipo, string $usuario, array $opts = []): array {
        if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];
        if ($err = $this->noEmitible($sesionId)) return $err;
        $this->ensureAccSesionesColumns();
        ensurePublicado($this->pdo);
        // Lo que ya no ampara nada se retira antes de publicar lo nuevo: si el
        // documento no puede volver a generarse (ninguna pieza cumple), el de
        // la emisión anterior no debe quedarse a la vista del cliente.
        $retirados = $this->retirarDocsNoAptos($sesionId);

        $tipo = strtolower(trim($tipo)) ?: 'todo';
        // 'todo' son los TRES documentos de la sesión. Los certificados por
        // accesorio se piden aparte: son un PDF por pieza y el botón de los
        // tres no debe ponerse a emitir veinte documentos sin que nadie lo pida.
        $pedidos = $tipo === 'todo'
            ? array_values(array_keys(self::DOC_COLUMNA))
            : (in_array($tipo, self::DOCS_PORTAL, true) ? [$tipo] : []);
        if (!$pedidos) return ['status' => 'error', 'message' => 'Documento no válido.'];

        $det = $this->detalleSesion($sesionId);
        if (($det['status'] ?? '') !== 'success') return $det;

        $hechos = [];
        $fallos = [];
        foreach ($pedidos as $doc) {
            // Los certificados por accesorio no son un documento de la sesión:
            // se emite uno por pieza apta y se guardan en la pieza.
            if ($doc === 'piezas') {
                $res = $this->generarCertsAccesorios(
                    $sesionId, $usuario,
                    (bool)($opts['reemitir'] ?? false),
                    (array)($opts['omitir'] ?? [])
                );
                if (($res['status'] ?? '') !== 'success') {
                    if (count($pedidos) === 1) return $res;
                    $fallos[] = self::DOC_NOMBRE['piezas'];
                    continue;
                }
                $hechos[] = $doc;
                $detallePiezas = $res;
                continue;
            }
            $res = $this->docEfectivo($sesionId, $doc, $usuario);
            if (($res['status'] ?? '') !== 'success') {
                // Pidiendo uno solo, su error es el resultado. Publicando los
                // tres se omite el que no se pueda: el informe de aprobados no
                // existe cuando ningún accesorio cumple, y eso no es una falla.
                if (count($pedidos) === 1) {
                    return ['status' => 'error',
                            'message' => 'No se pudo generar el ' . self::DOC_NOMBRE[$doc] . '. '
                                       . ($res['message'] ?? '')];
                }
                $fallos[] = self::DOC_NOMBRE[$doc];
                continue;
            }
            $this->pdo->prepare(
                "UPDATE accesorios_sesiones SET `" . self::DOC_COLUMNA[$doc] . "` = ? WHERE id = ?"
            )->execute([$res['url_pub'], $sesionId]);
            $hechos[] = $doc;
        }
        if (!$hechos) {
            return ['status' => 'error', 'message' => 'No se pudo generar ningún documento para publicar.'
                                                   . self::avisoRetirados($retirados)];
        }

        // Publicar es volver visible: lo que se publica sale de los ocultos.
        $this->guardarDocsOcultos($sesionId, array_diff($this->docsOcultos($sesionId), $hechos));

        $anterior = (string)($det['data']['estatus'] ?? '');
        $this->pdo->prepare(
            "UPDATE accesorios_sesiones SET estatus = 'EMITIDO', publicado = 1, motivo = NULL WHERE id = ?"
        )->execute([$sesionId]);
        if ($anterior !== 'EMITIDO') $this->historial($usuario, $sesionId, $anterior ?: null, 'EMITIDO');

        $nombres = array_map(
            fn($d) => $d === 'piezas' && isset($detallePiezas)
                ? count($detallePiezas['emitidos']) . ' ' . self::DOC_NOMBRE['piezas']
                : self::DOC_NOMBRE[$d],
            $hechos
        );
        $msg = 'Ya está en el portal del cliente: ' . implode(' + ', $nombres) . '. No se envió correo.';
        // Si la tanda se quedó a medias, se dice: lo emitido ya está visible y
        // lo que falta sale en cuanto termine, no hay que volver a empezar.
        if (isset($detallePiezas) && !$detallePiezas['completado']) {
            $msg .= ' Faltan ' . $detallePiezas['pendientes'] . ' por emitir.';
        }
        if ($fallos) $msg .= ' Quedó sin generar: ' . implode(', ', $fallos) . '.';
        $msg .= self::avisoRetirados($retirados);
        // Las piezas que se quedaron sin certificado se dicen por su nombre.
        if (isset($detallePiezas) && $detallePiezas['fallos']) {
            $msg .= ' Sin certificado: ' . implode('; ', array_map(
                fn($f) => $f['id_accesorio'] . ' — ' . $f['message'], $detallePiezas['fallos'])) . '.';
        }

        return ['status' => 'success', 'publicados' => $hechos,
                'piezas'     => $detallePiezas ?? null,
                'completado' => $detallePiezas['completado'] ?? true,
                'pendientes' => $detallePiezas['pendientes'] ?? 0,
                'portal' => $this->estadoPortalAcc($sesionId), 'message' => $msg];
    }

    /**
     * Muestra o retira del portal un documento ya generado, sin volver a
     * generarlo y sin tocar los otros dos. Retirar no borra el archivo: si se
     * vuelve a mostrar, el cliente ve el mismo documento que ya tenía.
     */
    public function visibilidadDocAcc(int $sesionId, string $tipo, bool $visible, string $usuario): array {
        if (!$sesionId) return ['status' => 'error', 'message' => 'Sesión no indicada.'];
        $this->ensureAccSesionesColumns();

        $tipo = strtolower(trim($tipo));
        if (!in_array($tipo, self::DOCS_PORTAL, true)) {
            return ['status' => 'error', 'message' => 'Documento no válido.'];
        }

        $chk = $this->pdo->prepare("SELECT id FROM accesorios_sesiones WHERE id = ?");
        $chk->execute([$sesionId]);
        if (!$chk->fetchColumn()) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        // 'piezas' son varios documentos: los mensajes concuerdan en plural.
        $esPlural = $tipo === 'piezas';
        $urls = $this->urlsDocs($sesionId);
        $urls['piezas'] = $this->piezasCertificadas($sesionId) > 0 ? 'sí' : '';
        if ($visible && $urls[$tipo] === '') {
            return ['status' => 'error',
                    'message' => $esPlural
                        ? 'Todavía no se ha emitido ningún certificado por accesorio. '
                        . 'Usa "Emitir y publicar" para emitirlos y mostrarlos.'
                        : 'El ' . self::DOC_NOMBRE[$tipo] . ' todavía no se ha generado. '
                        . 'Usa "Publicar" para generarlo y mostrarlo.'];
        }

        $ocultos = $this->docsOcultos($sesionId);
        $ocultos = $visible
            ? array_diff($ocultos, [$tipo])
            : array_merge($ocultos, [$tipo]);
        if (!$this->guardarDocsOcultos($sesionId, $ocultos)) {
            return ['status' => 'error', 'message' => 'No se pudo guardar la visibilidad.'];
        }

        $this->historial($usuario, $sesionId,
            'portal:' . self::DOC_NOMBRE[$tipo], $visible ? 'visible' : 'oculto');

        return [
            'status'  => 'success',
            'visible' => $visible,
            'portal'  => $this->estadoPortalAcc($sesionId),
            'message' => ucfirst(self::DOC_NOMBRE[$tipo]) . ' '
                       . ($visible ? ($esPlural ? 'visibles' : 'visible') . ' en el portal del cliente.'
                                   : ($esPlural ? 'retirados' : 'retirado') . ' del portal del cliente.'),
        ];
    }

    // ── Emitir certificado FPDI → genera PDF + EMITIDO ──────
    public function emitirCertAcc(int $sesionId, string $usuario): array {
        if ($err = $this->noEmitible($sesionId)) return $err;
        ensurePublicado($this->pdo);
        $retirados = $this->retirarDocsNoAptos($sesionId);
        $doc = $this->docEfectivo($sesionId, 'cert', $usuario);
        if (($doc['status'] ?? '') !== 'success') {
            if ($retirados) $doc['message'] = ($doc['message'] ?? '') . self::avisoRetirados($retirados);
            return $doc;
        }

        $this->pdo->prepare(
            "UPDATE accesorios_sesiones SET estatus = 'EMITIDO', publicado = 1, cert_url = ?, motivo = NULL WHERE id = ?"
        )->execute([$doc['url_pub'], $sesionId]);
        $this->historial($usuario, $sesionId, null, 'EMITIDO');

        return [
            'status'  => 'success',
            'url'     => $doc['url_pub'],
            'manual'  => $doc['manual'],
            'message' => 'Certificado emitido correctamente.' . self::avisoRetirados($retirados),
        ];
    }

    // ── Enviar certificado FPDI por correo ────────────────
    public function enviarCertAcc(int $sesionId, string $correo, string $usuario): array {
        if (!$correo || !filter_var($correo, FILTER_VALIDATE_EMAIL))
            return ['status' => 'error', 'message' => 'Correo de destino inválido.'];
        if ($err = $this->noEmitible($sesionId)) return $err;
        $this->retirarDocsNoAptos($sesionId);

        $doc = $this->docEfectivo($sesionId, 'cert', $usuario);
        if (($doc['status'] ?? '') !== 'success') return $doc;

        if (!class_exists('PHPMailer\PHPMailer\PHPMailer'))
            return ['status' => 'error', 'message' => 'Servicio de correo no disponible en este servidor.'];

        $det     = $this->detalleSesion($sesionId);
        $cliente = $det['data']['cliente'] ?? 'Cliente';
        $rutaArchivo = $doc['abs'];

        try {
            $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            $mail->addAddress($correo);
            $mail->Subject = 'Certificado de Inspección de Accesorios de Izaje — AVBA Inspections';
            $mail->isHTML(true);
            $mail->Body = plantillaCorreoHtml($this->pdo,
                "<p style=\"font-size:14px;color:#5a6072;line-height:1.7\">Estimado/a,<br><br>Adjunto encontrará el <strong>certificado de inspección de accesorios de izaje</strong> para <strong>" . htmlspecialchars($cliente) . "</strong>.</p>"
            );
            $mail->addAttachment($rutaArchivo, basename($rutaArchivo));
            enviarYRegistrar($this->pdo, $mail, ['modulo' => 'accesorio', 'registro_id' => (int)$sesionId, 'usuario' => $usuario, 'cliente' => $cliente]);
            if (class_exists('Huella')) Huella::enviado($this->pdo, 'accesorio', $sesionId, 'cert', $usuario, $correo);

            // Marcar como EMITIDO y guardar URL para el portal del cliente
            $certUrl = $doc['url_pub'];
            $this->pdo->prepare(
                "UPDATE accesorios_sesiones SET estatus = 'EMITIDO', publicado = 1, cert_url = ? WHERE id = ?"
            )->execute([$certUrl, $sesionId]);

            return ['status' => 'success', 'message' => "Certificado enviado a {$correo}."];
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al enviar: ' . $e->getMessage()];
        }
    }

    // ── Generar informe solo con accesorios CUMPLE ─────────
    public function generarInformeCumple(int $sesionId, string $usuario): array {
        $det = $this->detalleSesion($sesionId);
        if ($det['status'] !== 'success') return $det;
        $sesion = $det['data'];

        if (!class_exists('Dompdf\Dompdf'))
            return ['status' => 'error', 'message' => 'Motor PDF no disponible en el servidor.'];

        $sesion['accesorios'] = array_values(array_filter(
            $sesion['accesorios'] ?? [],
            fn($a) => self::esApto($a)
        ));

        if (!$sesion['accesorios'])
            return ['status' => 'error', 'message' => 'Esta sesión no tiene accesorios en estado CUMPLE.'];

        $folio = ($sesion['control']
            ? formatoFolio($sesion['control'], $sesion['fecha_iso'] ?? $sesion['fecha'] ?? null)
            : 'ACC-' . str_pad((string)$sesionId, 5, '0', STR_PAD_LEFT)) . '-APROBADOS';

        $html = $this->htmlInforme($sesion, $folio);

        try {
            $url = $this->htmlToPdfMpdf($html, $folio, 'CUMPLE_ACC', $this->pieFirmado($sesion, $folio));
        } catch (\Throwable $e) {
            return ['status' => 'error', 'message' => 'Error generando PDF: ' . $e->getMessage()];
        }
        return ['status' => 'success', 'url' => $url, 'folio' => $folio];
    }

    // ── Enviar informe completo por correo ───────────────
    public function enviarInformeAcc(int $sesionId, string $correo, string $usuario): array {
        if (!$correo || !filter_var($correo, FILTER_VALIDATE_EMAIL))
            return ['status' => 'error', 'message' => 'Correo de destino inválido.'];
        if ($err = $this->noEmitible($sesionId)) return $err;
        $this->retirarDocsNoAptos($sesionId);

        $doc = $this->docEfectivo($sesionId, 'informe', $usuario);
        if (($doc['status'] ?? '') !== 'success') return $doc;

        if (!class_exists('PHPMailer\PHPMailer\PHPMailer'))
            return ['status' => 'error', 'message' => 'Servicio de correo no disponible en este servidor.'];

        $det     = $this->detalleSesion($sesionId);
        $cliente = $det['data']['cliente'] ?? 'Cliente';
        $rutaArchivo = $doc['abs'];

        try {
            $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            $mail->addAddress($correo);
            $mail->Subject = 'Informe de Integridad Operativa — AVBA Inspections';
            $mail->isHTML(true);
            $mail->Body = plantillaCorreoHtml($this->pdo,
                "<p style=\"font-size:14px;color:#5a6072;line-height:1.7\">Estimado/a,<br><br>Adjunto encontrará el <strong>informe de integridad operativa</strong> de accesorios de izaje para <strong>" . htmlspecialchars($cliente) . "</strong>.</p>"
            );
            $mail->addAttachment($rutaArchivo, basename($rutaArchivo));
            enviarYRegistrar($this->pdo, $mail, ['modulo' => 'accesorio', 'registro_id' => (int)$sesionId, 'usuario' => $usuario, 'cliente' => $cliente]);
            if (class_exists('Huella')) Huella::enviado($this->pdo, 'accesorio', $sesionId, 'informe', $usuario, $correo);

            // Marcar como EMITIDO y guardar URL para el portal del cliente
            $informeUrl = $doc['url_pub'];
            $this->pdo->prepare(
                "UPDATE accesorios_sesiones SET estatus = 'EMITIDO', publicado = 1, informe_url = ? WHERE id = ?"
            )->execute([$informeUrl, $sesionId]);

            return ['status' => 'success', 'message' => "Informe enviado a {$correo}."];
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al enviar: ' . $e->getMessage()];
        }
    }

    // ── Enviar informe solo CUMPLE por correo ─────────────
    public function enviarInformeCumple(int $sesionId, string $correo, string $usuario): array {
        if (!$correo || !filter_var($correo, FILTER_VALIDATE_EMAIL))
            return ['status' => 'error', 'message' => 'Correo de destino inválido.'];
        if ($err = $this->noEmitible($sesionId)) return $err;
        $this->retirarDocsNoAptos($sesionId);

        $doc = $this->docEfectivo($sesionId, 'cumple', $usuario);
        if (($doc['status'] ?? '') !== 'success') return $doc;

        if (!class_exists('PHPMailer\PHPMailer\PHPMailer'))
            return ['status' => 'error', 'message' => 'Servicio de correo no disponible en este servidor.'];

        $det     = $this->detalleSesion($sesionId);
        $cliente = $det['data']['cliente'] ?? 'Cliente';
        $rutaArchivo = $doc['abs'];

        try {
            $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            $mail->addAddress($correo);
            $mail->Subject = 'Informe de Accesorios Aprobados — AVBA Inspections';
            $mail->isHTML(true);
            $mail->Body = plantillaCorreoHtml($this->pdo,
                "<p style=\"font-size:14px;color:#5a6072;line-height:1.7\">Estimado/a,<br><br>Adjunto encontrará el <strong>informe de accesorios aprobados (CUMPLE)</strong> para <strong>" . htmlspecialchars($cliente) . "</strong>.</p>"
            );
            $mail->addAttachment($rutaArchivo, basename($rutaArchivo));
            enviarYRegistrar($this->pdo, $mail, ['modulo' => 'accesorio', 'registro_id' => (int)$sesionId, 'usuario' => $usuario, 'cliente' => $cliente]);
            if (class_exists('Huella')) Huella::enviado($this->pdo, 'accesorio', $sesionId, 'cumple', $usuario, $correo);

            // Marcar como EMITIDO y guardar URL del informe CUMPLE (columna separada)
            $informeUrl = $doc['url_pub'];
            $this->pdo->prepare(
                "UPDATE accesorios_sesiones SET estatus = 'EMITIDO', publicado = 1, informe_cumple_url = ? WHERE id = ?"
            )->execute([$informeUrl, $sesionId]);

            return ['status' => 'success', 'message' => "Informe enviado a {$correo}."];
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al enviar: ' . $e->getMessage()];
        }
    }

    // ── Enviar los 3 documentos en un solo correo ──────────
    public function enviarTodoAcc(int $sesionId, string $correo, string $usuario): array {
        if (!$correo || !filter_var($correo, FILTER_VALIDATE_EMAIL))
            return ['status' => 'error', 'message' => 'Correo de destino inválido.'];
        if ($err = $this->noEmitible($sesionId)) return $err;
        $this->retirarDocsNoAptos($sesionId);

        if (!class_exists('PHPMailer\PHPMailer\PHPMailer'))
            return ['status' => 'error', 'message' => 'Servicio de correo no disponible en este servidor.'];

        // Los 3 documentos, respetando los sustituidos a mano
        $resCert   = $this->docEfectivo($sesionId, 'cert', $usuario);
        if (($resCert['status'] ?? '') !== 'success') return $resCert;

        $resInforme = $this->docEfectivo($sesionId, 'informe', $usuario);
        if (($resInforme['status'] ?? '') !== 'success') return $resInforme;

        $resCumple   = $this->docEfectivo($sesionId, 'cumple', $usuario);
        $tieneCumple = ($resCumple['status'] ?? '') === 'success';

        $det     = $this->detalleSesion($sesionId);
        $cliente = $det['data']['cliente'] ?? 'Cliente';

        try {
            $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            $mail->addAddress($correo);
            $mail->Subject = 'Documentos de Inspección de Accesorios de Izaje — AVBA Inspections';
            $mail->isHTML(true);
            $mail->Body = plantillaCorreoHtml($this->pdo,
                "<p style=\"font-size:14px;color:#5a6072;line-height:1.7\">Estimado/a,<br><br>Adjunto encontrará los documentos de inspección de accesorios de izaje para <strong>" . htmlspecialchars($cliente) . "</strong>:</p>"
                . "<ul style=\"font-size:13px;color:#5a6072;line-height:1.9;margin:0 0 8px 18px\">"
                . "<li><strong>Certificado de Inspección</strong></li>"
                . "<li><strong>Informe de Integridad Operativa</strong></li>"
                . ($tieneCumple ? "<li><strong>Informe de Accesorios Aprobados (CUMPLE)</strong></li>" : "")
                . "</ul>"
            );
            $mail->addAttachment($resCert['abs'],    basename($resCert['abs']));
            $mail->addAttachment($resInforme['abs'], basename($resInforme['abs']));
            if ($tieneCumple) {
                $mail->addAttachment($resCumple['abs'], basename($resCumple['abs']));
            }
            enviarYRegistrar($this->pdo, $mail, ['modulo' => 'accesorio', 'registro_id' => (int)$sesionId, 'usuario' => $usuario, 'cliente' => $cliente]);
            if (class_exists('Huella')) {
                foreach ($tieneCumple ? ['cert', 'informe', 'cumple'] : ['cert', 'informe'] as $t) {
                    Huella::enviado($this->pdo, 'accesorio', $sesionId, $t, $usuario, $correo);
                }
            }

            // Actualizar BD con URLs y marcar EMITIDO
            $this->pdo->prepare(
                "UPDATE accesorios_sesiones
                 SET estatus = 'EMITIDO', publicado = 1, cert_url = ?, informe_url = ?,
                     motivo = NULL, fecha_enviado = NOW()
                 WHERE id = ?"
            )->execute([$resCert['url_pub'], $resInforme['url_pub'], $sesionId]);
            $this->historial($usuario, $sesionId, null, 'EMITIDO');

            if ($tieneCumple) {
                $this->pdo->prepare(
                    "UPDATE accesorios_sesiones SET informe_cumple_url = ? WHERE id = ?"
                )->execute([$resCumple['url_pub'], $sesionId]);
            }

            $docs = $tieneCumple ? 3 : 2;
            return ['status' => 'success', 'message' => "{$docs} documentos enviados a {$correo}."];
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al enviar: ' . $e->getMessage()];
        }
    }

    // ── HTML del Informe de Integridad Operativa ───────────
    /**
     * Quién firma el documento y con qué imagen.
     *
     * Calidad puede designar al inspector firmante (inspector_usuario); si no lo
     * hizo, firma quien capturó la inspección. Se resuelve por cuenta y no
     * emparejando nombres, que cambian y se escriben distinto.
     *
     * @return array{0:string,1:string} [nombre, data URI de la firma o '']
     */
    private function firmanteDe(array $s): array {
        $cuenta = trim((string)($s['inspector_usuario'] ?? '')) ?: (string)($s['usuario'] ?? '');
        $nombre = trim((string)($s['inspector_firma'] ?? ''));
        try {
            if ($nombre === '' && $cuenta !== '') {
                $st = $this->pdo->prepare("SELECT nombre FROM usuarios WHERE usuario = ? LIMIT 1");
                $st->execute([$cuenta]);
                $nombre = (string)($st->fetchColumn() ?: '');
            }
        } catch (\Throwable $ignored) {}
        if ($nombre === '') $nombre = $cuenta;

        // La firma pasa por FirmaInspector: resuelve la transparencia contra
        // blanco antes de incrustarla. Sin ese paso, una firma recortada en PNG
        // se incrusta como imagen negra + máscara y sale como recuadro negro.
        return [$nombre, FirmaInspector::dataUri($this->pdo, $cuenta, $nombre)];
    }

    /**
     * Pie firmado que mPDF repite al final de CADA hoja.
     *
     * Antes la firma y los datos del documento iban al final del flujo, así que
     * caían donde alcanzara: con nueve accesorios se iban solas a una segunda
     * hoja, y con ocho la firma quedaba a cinco milímetros del borde. Peor aún,
     * la hoja de continuación no llevaba folio: una página suelta de un informe
     * no se podía identificar.
     *
     * Repitiéndolo en todas las hojas se arreglan las dos cosas de raíz: ya no
     * queda nada al final del documento que pueda desbordarse, y ninguna hoja
     * viaja sin firma, sin folio y sin su número. Quitar, sustituir o agregar
     * una hoja queda a la vista.
     */
    private function pieFirmado(array $s, string $folio): string {
        $esc = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');
        [$nombre, $firmaB64] = $this->firmanteDe($s);

        // Sin firma en el expediente queda la rúbrica en blanco sobre la línea:
        // el documento no puede dejar de salir por eso.
        // La altura va en mm: en el pie, px depende del dpi y mPDF lo mide mal.
        $firma = $firmaB64
            ? '<img src="' . $firmaB64 . '" style="height:7mm;width:auto">'
            : '';

        // Sin float ni tablas anidadas: mPDF mide mal la altura del pie cuando
        // los lleva y lo dibuja fuera de la hoja. Una tabla de dos celdas y
        // saltos de línea se mide bien.
        return '<table width="100%" style="border-top:1.2pt solid #0C2D6B;border-collapse:collapse">
  <tr>
    <td width="56%" style="padding-top:4pt;font-size:6.8pt;color:#7a8494;vertical-align:top;line-height:1.45">
      AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.<br>
      Folio: <strong style="color:#5a6072">' . $esc($folio) . '</strong><br>
      Generado: ' . $esc(date('d/m/Y H:i')) . '&nbsp;&nbsp;·&nbsp;&nbsp;P&aacute;gina {PAGENO} de {nbpg}
    </td>
    <td width="44%" style="padding-top:2pt;text-align:center;vertical-align:top">
      ' . $firma . '<br>
      <span style="font-size:7.5pt;color:#1a1a2e;font-weight:bold">' . $esc($nombre) . '</span><br>
      <span style="font-size:6.5pt;color:#5a6072">Inspector responsable</span>
    </td>
  </tr>
</table>';
    }

    private function htmlInforme(array $s, string $folio): string {
        $esc = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');

        $cliente = $esc($s['cliente'] ?? '');
        $dir     = $esc($s['direccion'] ?? '');
        $fecha   = $esc($s['fecha'] ?? '');
        // Kit de un equipo: los accesorios son los de esa grúa
        $kit     = self::textoEquipoKit($s);
        $filaKit = $kit === '' ? '' : "\n  <tr>\n    <td style=\"background:#e8eef8;padding:4px 8px;border:1px solid #c8d4e8;font-size:7.5pt;font-weight:bold;color:#0C2D6B\">Accesorios del equipo</td>\n"
                 . "    <td colspan=\"3\" style=\"background:#f7f9fd;padding:4px 8px;border:1px solid #c8d4e8;font-size:9pt;color:#1a1a2e\">" . $esc($kit) . "</td>\n  </tr>";

        [$nombreInspector, ] = $this->firmanteDe($s);
        $usuario = $esc($nombreInspector);

        $accs     = $s['accesorios'] ?? [];
        $total    = count($accs);
        $cumple   = count(array_filter($accs, fn($a) => self::esApto($a)));
        $noCumple = $total - $cumple;

        // Filas de accesorios
        $filas = '';
        foreach ($accs as $i => $a) {
            $bg  = ($i % 2 === 0) ? '#ffffff' : '#f0f4fa';
            $est = strtoupper($a['estado'] ?? '');
            if ($est === 'CUMPLE') {
                $estBg = '#d4edba'; $estColor = '#2d5a0e'; $estLabel = 'CUMPLE';
            } else {
                $estBg = '#fad7d7'; $estColor = '#8b1a1a'; $estLabel = $est ?: 'NO CUMPLE';
            }
            $filas .= '<tr style="background:' . $bg . '">
              <td style="padding:5px 6px;border:1px solid #c8d4e8;text-align:center;font-size:8.5pt;color:#1a1a2e">' . $esc($a['id_accesorio'] ?? '') . '</td>
              <td style="padding:5px 6px;border:1px solid #c8d4e8;font-size:8.5pt;color:#1a1a2e">' . $esc($a['tipo_nombre'] ?? '') . '</td>
              <td style="padding:5px 6px;border:1px solid #c8d4e8;font-size:8.5pt;color:#1a1a2e">' . $esc($a['marca'] ?? '') . '</td>
              <td style="padding:5px 6px;border:1px solid #c8d4e8;font-size:8.5pt;color:#1a1a2e">' . $esc($a['modelo'] ?? '') . '</td>
              <td style="padding:5px 6px;border:1px solid #c8d4e8;font-size:8.5pt;color:#1a1a2e;text-align:center">' . $esc($a['serie'] ?? '') . '</td>
              <td style="padding:5px 6px;border:1px solid #c8d4e8;font-size:8.5pt;color:#1a1a2e;text-align:center">' . $esc($a['capacidad'] ?? '') . '</td>
              <td style="padding:5px 6px;border:1px solid #c8d4e8;font-size:8.5pt;color:#1a1a2e;text-align:center">' . $esc($a['medidas'] ?? '') . '</td>
              <td style="padding:5px 6px;border:1px solid #c8d4e8;text-align:center;background:' . $estBg . ';font-size:8pt;font-weight:bold;color:' . $estColor . '">' . $esc($estLabel) . '</td>
            </tr>';

            // Juegos y aparejos: el renglón de arriba es el conjunto (su
            // capacidad y su dictamen) y debajo se detalla de qué se compone.
            // Sólo aparece en los accesorios que lo tengan capturado, así que
            // el resto del informe se ve exactamente igual que siempre.
            $comps = array_filter(array_map('trim', explode("\n", (string)($a['componentes'] ?? ''))));
            if ($comps) {
                $lista = '';
                foreach ($comps as $c) {
                    $lista .= '<div style="padding:1px 0">• ' . $esc($c) . '</div>';
                }
                $filas .= '<tr style="background:' . $bg . '">
                  <td style="border:1px solid #c8d4e8;border-top:none"></td>
                  <td colspan="7" style="padding:3px 8px 6px;border:1px solid #c8d4e8;border-top:none;font-size:7.5pt;color:#5a6072">
                    <span style="font-weight:bold;color:#0C447C">Componentes del juego:</span>
                    <div style="margin-top:2px">' . $lista . '</div>
                  </td>
                </tr>';
            }
        }
        if (!$filas) {
            $filas = '<tr><td colspan="8" style="padding:18px;text-align:center;color:#9299a8;font-size:9pt;border:1px solid #c8d4e8">Sin accesorios registrados en esta sesión.</td></tr>';
        }

        // Logo
        $logoPath = __DIR__ . '/../icon-192.png';
        $logoTag  = '';
        if (file_exists($logoPath)) {
            $b64     = base64_encode(file_get_contents($logoPath));
            $logoTag = '<img src="data:image/png;base64,' . $b64 . '" style="height:56px;width:auto">';
        }

        $noAcred    = $esc(numeroAcreditacion());
        $noAcredDiv = $noAcred ? '<div style="font-size:8pt;color:#185FA5;margin-top:2pt">Unidad de Inspecci&#243;n acreditada &middot; ' . $noAcred . '</div>' : '';
        $hoy        = $esc(date('d/m/Y'));
        $hoyHi      = $esc(date('d/m/Y H:i'));

        return <<<HTML
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
  /* Un renglón no se parte entre dos hojas: media descripción arriba y media
     abajo hace ilegible el registro. */
  tr { page-break-inside: avoid; }
</style>
</head>
<body style="font-family:DejaVu Sans,Arial,sans-serif;font-size:10pt;color:#1a1a2e;margin:0;padding:0 28px;background:#fff">

<!-- ══════════════════════════════════════════════════
     ENCABEZADO
══════════════════════════════════════════════════ -->
<table style="width:100%;border-collapse:collapse;margin-bottom:0">
  <tr>
    <td style="width:80px;vertical-align:middle;padding-right:12px">{$logoTag}</td>
    <td style="vertical-align:middle">
      <div style="font-size:15pt;font-weight:bold;color:#0C2D6B;letter-spacing:0.02em">Informe de Integridad Operativa</div>
      <div style="font-size:8.5pt;color:#5a6072;margin-top:3px">Evaluación de accesorios de izaje — AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.</div>
      {$noAcredDiv}
    </td>
    <td style="width:148px;vertical-align:top;text-align:right">
      <table style="border-collapse:collapse;width:100%">
        <tr><td style="background:#0C2D6B;color:#fff;padding:6px 10px;font-size:8pt;font-weight:bold;text-align:center">{$folio}</td></tr>
        <tr><td style="background:#e8eef8;color:#5a6072;padding:4px 10px;font-size:7.5pt;text-align:center">Fecha: {$hoy}</td></tr>
      </table>
    </td>
  </tr>
</table>

<!-- Barra azul divisora -->
<table style="width:100%;border-collapse:collapse;margin:10px 0 14px">
  <tr>
    <td style="background:#0C2D6B;height:4px;padding:0;font-size:1pt">&nbsp;</td>
    <td style="background:#C89520;height:4px;width:40px;padding:0;font-size:1pt">&nbsp;</td>
  </tr>
</table>

<!-- ══════════════════════════════════════════════════
     DATOS GENERALES
══════════════════════════════════════════════════ -->
<table style="width:100%;border-collapse:collapse;margin-bottom:14px">
  <tr>
    <td style="background:#0C2D6B;color:#fff;font-size:8pt;font-weight:bold;padding:4px 10px;letter-spacing:0.05em" colspan="4">DATOS GENERALES</td>
  </tr>
  <tr>
    <td style="width:18%;background:#e8eef8;padding:4px 8px;border:1px solid #c8d4e8;font-size:7.5pt;font-weight:bold;color:#0C2D6B">Cliente</td>
    <td style="width:46%;background:#f7f9fd;padding:4px 8px;border:1px solid #c8d4e8;font-size:9pt;color:#1a1a2e">{$cliente}</td>
    <td style="width:14%;background:#e8eef8;padding:4px 8px;border:1px solid #c8d4e8;font-size:7.5pt;font-weight:bold;color:#0C2D6B">Fecha</td>
    <td style="width:22%;background:#f7f9fd;padding:4px 8px;border:1px solid #c8d4e8;font-size:9pt;color:#1a1a2e">{$fecha}</td>
  </tr>
  <tr>
    <td style="background:#e8eef8;padding:4px 8px;border:1px solid #c8d4e8;font-size:7.5pt;font-weight:bold;color:#0C2D6B">Domicilio</td>
    <td style="background:#f7f9fd;padding:4px 8px;border:1px solid #c8d4e8;font-size:9pt;color:#1a1a2e">{$dir}</td>
    <td style="background:#e8eef8;padding:4px 8px;border:1px solid #c8d4e8;font-size:7.5pt;font-weight:bold;color:#0C2D6B">Inspector</td>
    <td style="background:#f7f9fd;padding:4px 8px;border:1px solid #c8d4e8;font-size:9pt;color:#1a1a2e">{$usuario}</td>
  </tr>{$filaKit}
</table>

<!-- ══════════════════════════════════════════════════
     RESUMEN ESTADÍSTICO
══════════════════════════════════════════════════ -->
<table style="width:100%;border-collapse:collapse;margin-bottom:16px">
  <tr>
    <td style="background:#0C2D6B;color:#fff;font-size:8pt;font-weight:bold;padding:4px 10px;letter-spacing:0.05em" colspan="3">RESUMEN</td>
  </tr>
  <tr>
    <td style="width:33%;padding:0 4px 0 0">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="background:#dce9f8;border:2px solid #185FA5;padding:10px 8px;text-align:center">
            <div style="font-size:22pt;font-weight:bold;color:#0C2D6B;line-height:1">{$total}</div>
            <div style="font-size:8pt;color:#185FA5;margin-top:4px;font-weight:bold">TOTAL INSPECCIONADOS</div>
          </td>
        </tr>
      </table>
    </td>
    <td style="width:33%;padding:0 4px">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="background:#d4edba;border:2px solid #3B6D11;padding:10px 8px;text-align:center">
            <div style="font-size:22pt;font-weight:bold;color:#2d5a0e;line-height:1">{$cumple}</div>
            <div style="font-size:8pt;color:#3B6D11;margin-top:4px;font-weight:bold">CUMPLEN</div>
          </td>
        </tr>
      </table>
    </td>
    <td style="width:33%;padding:0 0 0 4px">
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="background:#fad7d7;border:2px solid #A32D2D;padding:10px 8px;text-align:center">
            <div style="font-size:22pt;font-weight:bold;color:#8b1a1a;line-height:1">{$noCumple}</div>
            <div style="font-size:8pt;color:#A32D2D;margin-top:4px;font-weight:bold">NO CUMPLEN</div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>

<!-- ══════════════════════════════════════════════════
     OBSERVACIONES
══════════════════════════════════════════════════ -->
<table style="width:100%;border-collapse:collapse;margin-bottom:14px">
  <tr>
    <td style="background:#f4f7fb;border-left:4px solid #185FA5;padding:9px 14px;font-size:9pt;color:#3a3a50;font-style:italic;line-height:1.65">
      El presente informe integra los resultados de la inspección visual, dimensional y funcional de los accesorios de izaje indicados.
      Los criterios de evaluación se fundamentan en las normas aplicables. Los accesorios clasificados como
      <strong style="color:#2d5a0e">CUMPLE</strong> se encuentran en condiciones seguras de operación;
      los clasificados como <strong style="color:#8b1a1a">NO CUMPLE</strong> presentan deficiencias que impiden su uso y requieren atención inmediata.
    </td>
  </tr>
</table>

<!-- ══════════════════════════════════════════════════
     TABLA DE ACCESORIOS
══════════════════════════════════════════════════ -->
<table style="width:100%;border-collapse:collapse;margin-bottom:4px">
  <tr>
    <td style="background:#0C2D6B;color:#fff;font-size:8pt;font-weight:bold;padding:4px 10px;letter-spacing:0.05em">REGISTRO DE ACCESORIOS INSPECCIONADOS</td>
  </tr>
</table>

<!-- Leyenda. Va ANTES del registro a propósito: así el documento termina donde
     termina la última fila y no queda nada que pueda desbordarse de hoja. Y si
     el registro ocupa varias hojas, se lee antes de la primera fila. -->
<table style="width:100%;border-collapse:collapse;margin-bottom:5px">
  <tr>
    <td style="font-size:7.5pt;color:#5a6072;padding:1px 0 3px">
      <strong>Leyenda:</strong>&nbsp;
      <span style="background:#d4edba;color:#2d5a0e;font-weight:bold;padding:1px 6px;border:1px solid #3B6D11">&nbsp;CUMPLE&nbsp;</span>
      &nbsp;Accesorio en condiciones seguras de operación.&nbsp;&nbsp;&nbsp;
      <span style="background:#fad7d7;color:#8b1a1a;font-weight:bold;padding:1px 6px;border:1px solid #A32D2D">&nbsp;NO CUMPLE&nbsp;</span>
      &nbsp;Deficiencias que impiden su uso seguro.
    </td>
  </tr>
</table>
<table style="width:100%;border-collapse:collapse;margin-bottom:12px">
  <thead>
    <tr style="background:#185FA5">
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:center;width:11%">ID</th>
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:left;width:24%">Tipo</th>
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:left;width:13%">Marca</th>
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:left;width:11%">Modelo</th>
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:center;width:11%">No. Serie</th>
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:center;width:10%">Capacidad</th>
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:center;width:10%">Medidas</th>
      <th style="color:#fff;padding:5px 5px;font-size:8pt;border:1px solid #0C447C;text-align:center;width:10%">Estado</th>
    </tr>
  </thead>
  <tbody>
    {$filas}
  </tbody>
</table>

</body>
</html>
HTML;
    }

    // ── Eliminar sesión de accesorios y liberar QR ─────────
    /**
     * Elimina la sesión completa con sus accesorios, fotos y códigos.
     *
     * Calidad puede eliminar aunque ya esté emitida y publicada —para eso
     * está: quitar duplicados y capturas equivocadas—, pero entonces se exige
     * un motivo y la baja queda anotada, porque el expediente desaparece
     * también del portal del cliente.
     */
    /**
     * Junta varias sesiones de accesorios del mismo cliente en una sola.
     * Mismo criterio y misma implementación que en arneses.
     */
    public function fusionarSesiones(array $p, string $usuario): array {
        $f = new FusionSesiones($this->pdo, [
            'tabla_sesion' => 'accesorios_sesiones',
            'tabla_item'   => 'accesorios_izaje',
            'col_sesion'   => 'sesion_id',
            'etiqueta'     => 'sesión de accesorios',
            'ref'          => 'accesorio',
            'tabla_foto'   => 'accesorios_fotos',
            'col_foto_item'=> 'accesorio_id',
            'dir_fotos'    => 'uploads/accesorios/',
        ]);
        return $f->fusionar(
            (int)($p['destino_id'] ?? 0),
            (array)($p['origenes'] ?? []),
            $usuario,
            (string)($p['motivo'] ?? ''),
            ['fecha' => (string)($p['fecha'] ?? '')]
        );
    }

    public function eliminarSesionAcc(int $id, string $usuario = '', string $motivo = ''): array {
        $row = $this->pdo->prepare("SELECT * FROM accesorios_sesiones WHERE id = ?");
        $row->execute([$id]);
        $sesion = $row->fetch();
        if (!$sesion) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];

        $publicado = in_array((string)$sesion['estatus'], ['EMITIDO', 'RETORNADO'], true);
        $motivo    = trim($motivo);
        if ($publicado && $motivo === '') {
            return ['status' => 'error', 'requiere_motivo' => true, 'message' =>
                'Esta sesión ya fue emitida al cliente. Indica el motivo de la baja para poder eliminarla.'];
        }

        $libera = function (?string $qr): void {
            $qr = trim((string)$qr);
            if ($qr === '') return;
            try {
                $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?")
                    ->execute([$qr]);
            } catch (\Throwable $e) { error_log('[Accesorios] liberar QR: ' . $e->getMessage()); }
        };

        try {
            $libera($sesion['qr_codigo']);

            // Cada accesorio puede llevar su propio QR y su evidencia: los QR
            // vuelven al banco y las fotos se borran del disco.
            $accs = $this->pdo->prepare("SELECT * FROM accesorios_izaje WHERE sesion_id = ?");
            $accs->execute([$id]);
            $filas = $accs->fetchAll(PDO::FETCH_ASSOC);
            foreach ($filas as $a) {
                $libera($a['qr_codigo']);
                try {
                    $f = $this->pdo->prepare("SELECT url FROM accesorios_fotos WHERE accesorio_id = ?");
                    $f->execute([$a['id']]);
                    foreach ($f->fetchAll(PDO::FETCH_COLUMN) as $url) {
                        $abs = __DIR__ . '/../' . ltrim((string)$url, '/');
                        if (is_file($abs)) @unlink($abs);
                    }
                } catch (\Throwable $e) {}
                $this->pdo->prepare("DELETE FROM accesorios_fotos WHERE accesorio_id = ?")->execute([$a['id']]);
            }

            // Eliminar accesorios relacionados primero (FK sin CASCADE)
            $this->pdo->prepare("DELETE FROM accesorios_izaje WHERE sesion_id = ?")->execute([$id]);
            $this->pdo->prepare("DELETE FROM accesorios_sesiones WHERE id = ?")->execute([$id]);

            // Los PDF del expediente (generados y subidos a mano) dejan de
            // servirse: ya no hay registro que los respalde.
            $this->borrarPdfsReporte(array_merge(
                [$sesion['cert_url'] ?? '', $sesion['informe_url'] ?? '', $sesion['informe_cumple_url'] ?? '',
                 $sesion['cert_manual_url'] ?? '', $sesion['informe_manual_url'] ?? ''],
                array_map(fn($a) => $a['cert_url'] ?? '', $filas),
                $this->versionesPdf((string)($sesion['control'] ?? ''), null, $id)
            ));

            if (function_exists('registrarEliminacion')) {
                registrarEliminacion(
                    $this->pdo, $usuario ?: 'sistema', "accesorio#$id",
                    'Sesión de accesorios ' . ($sesion['control'] ?: 's/folio') . ' — ' . $sesion['cliente']
                        . ' — ' . count($filas) . ' accesorio(s) — estatus ' . ($sesion['estatus'] ?: 'PENDIENTE'),
                    $motivo
                );
            }

            return [
                'status'    => 'success',
                'publicado' => $publicado,
                'message'   => 'Sesión eliminada.' . ($publicado ? ' Ya no aparece en el portal del cliente.' : ''),
            ];
        } catch (\Throwable $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        }
    }
}

