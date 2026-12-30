<?php
/* ══════════════════════════════════════════════════════════════
   AVBA — Control de accesos

   Bitácora de entradas y salidas de un sitio con la fotografía de la
   identificación de cada persona (cualquier identificación, no sólo la INE)
   o con la TARJETA de identificación leída en el teléfono de la caseta.

     · Con la app AVBA Caseta (mobile/caseta) el guardia lee la tarjeta: el
       teléfono reconoce el nombre y el código sin internet y el registro
       llega sin foto, sólo con nombre, código, tipo, hora y punto de control.
     · El PDF de datos junta la entrada y la salida de cada persona por su
       código: nombre, código, hora de entrada y hora de salida.

     · Registrar: tipo (entrada / salida), foto, punto de control y una
       nota opcional. La hora es la del dispositivo al tomar la foto: en la
       app se puede registrar sin señal y el envío llega después.
     · Cada registro lleva un identificador del dispositivo (uid): si la app
       reenvía uno que el servidor ya tenía (se cortó la señal a medio
       envío), no se duplica.
     · El control por TURNO (día 07:00–19:00, noche 19:00–07:00): lista con
       hora, foto y quién registró, y los totales de entradas y salidas.
     · El PDF del turno: las fotos de ENTRADAS y de SALIDAS, cada una con su
       etiqueta (ENTRADA 001 · 24/11 06:15:32), pensado para subirlo a Claude y
       que extraiga los números de identificación y cruce entradas y
       salidas.

   Las fotos de identificaciones son datos personales: se guardan en
   uploads/accesos/, cerrada al acceso directo, y sólo se entregan con sesión
   a través de descargar.php.
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/Personal.php';      // la base del personal: el nombre correcto de cada ID
require_once __DIR__ . '/Omitidos.php';      // días omitidos (pruebas): no cuentan en ningún lado
require_once __DIR__ . '/Medico.php';        // servicio médico: toma de tensión arterial
require_once __DIR__ . '/Observaciones.php'; // botón OBSERVACIÓN: lo que se le pidió quitarse a alguien (cadena, pulsera, reloj…)
require_once __DIR__ . '/Temporales.php';    // INGRESO TEMPORAL / SALIDA TEMPORAL: credencial temporal y nombre de la INE
require_once __DIR__ . '/Planta.php';        // de qué planta es esta copia (ATC, CDU) y sus reglas propias
require_once __DIR__ . '/Personas.php';      // la fotografía de cada persona, los vetos y las incidencias para los teléfonos
require_once __DIR__ . '/Requisitos.php';    // requisitos de ingreso: inducción, examen médico, antidoping y cursos DC-3
require_once __DIR__ . '/IncidenciasSupervisor.php';   // las incidencias que levanta el supervisor (CDU): misma tabla, tipos «S_…»
require_once __DIR__ . '/Descansos.php';     // (ATC) los descansos programados por el cliente: ese día la caseta no deja entrar
require_once __DIR__ . '/DocumentoOficial.php';   // (TMZ) entrar con la INE, la licencia o el pasaporte

class ControlAccesos {
    private PDO $pdo;

    /** Los perfiles de la plataforma (ver Auth.php): Administración AVBA, administrador de
     *  accesos de la planta, guardia de caseta y el cliente (sólo el tablero: el enrutador
     *  le rechaza todo lo demás y descargar.php sólo le da sus reportes) y el servicio médico
     *  (sólo la toma de tensión arterial: Medico.php) y el control de asistencia AVBA (NOMINA
     *  administra y ASISTENCIA pasa lista: Asistencia.php; el enrutador les rechaza todo lo demás) y el personal de AVBA
     *  (AVBA: el tablero sólo con la gente de AVBA, Tablero::soloPersonal; como el cliente, sólo consulta) y el supervisor
     *  (SUPERVISOR, sólo en la planta que lo tiene: escanea el QR del carnet y ve los cursos DC-3 vigentes de la persona) y el
     *  auxiliar (AUXILIAR, sólo en la planta que lo tiene: sólo sube el Excel de la base del personal, cargar-base.html) y el de
     *  permisos de dispositivos electrónicos (DISPOSITIVOS, en las dos plantas: sólo da y quita esos permisos, dispositivos.html) y
     *  el encargado de las inducciones (INDUCCION, en las dos plantas: sólo manda su reporte, inducciones.html) y, en la planta con el
     *  control documental (TMZ), la revisión documental de AVBA (REVISOR, documental.html) y la cuenta de cada empresa (PROVEEDOR,
     *  proveedor.html): api/Documental.php. */
    public const ROLES = ['ADMIN', 'PLANTA', 'ACCESOS', 'CLIENTE', 'MEDICO', 'NOMINA', 'ASISTENCIA', 'AVBA', 'SUPERVISOR', 'AUXILIAR', 'DISPOSITIVOS', 'INDUCCION', 'REVISOR', 'PROVEEDOR', 'MEDICOQUANTUM'];

    private const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    private const MESES = ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
                           'septiembre', 'octubre', 'noviembre', 'diciembre'];

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    public static function permitido(?array $usr): bool {
        return $usr && in_array((string)$usr['rol'], self::ROLES, true);
    }

    /** Administración AVBA o administrador de accesos de la planta: ven todo,
     *  dan salida y liberan equipos. Sólo ADMIN asigna puntos y crea cuentas. */
    public static function esGestor(?array $usr): bool {
        return in_array((string)($usr['rol'] ?? ''), ['ADMIN', 'PLANTA'], true);
    }

    /** La planta tiene UN solo acceso: todo se registra ahí, desde varios teléfonos a la vez,
     *  cada uno con su cuenta de guardia. (Los registros de antes conservan su «PUNTO DE CONTROL n».) */
    public const ACCESO = 'ACCESO';
    public const PUNTOS = [self::ACCESO];

    public static function nombrePunto(string $p): string {
        if ($p === self::ACCESO) return 'Acceso';
        return preg_match('/^PUNTO DE CONTROL (\d+)$/', $p, $m) ? 'Punto de control ' . $m[1] : $p;
    }

    /**
     * Cuenta de caseta (rol ACCESOS): sólo registra. Ve únicamente sus
     * propios registros de hoy (para corregir un error) y no genera el PDF.
     */
    public static function esCaseta(?array $usr): bool {
        return ($usr['rol'] ?? '') === 'ACCESOS';
    }

    /* Reglas de la planta sobre quién hace qué (api/plantas/<clave>.json → tarjeta; ATC no las tiene: todo como siempre). Pedido
       del usuario (CDU): «los guardias no podrán asignar permisos de celular. Eso lo podrá asignar solo el administrador de
       planta… Solo las entradas y salidas las registra el perfil del guardia». */
    public const SOLO_GUARDIA = 'En esta planta, las entradas y salidas las registran la cuenta del guardia (la caseta) y Administración AVBA.';
    /** ¿Esta cuenta NO puede registrar entradas ni salidas? (registraSoloGuardia: sólo la cuenta del guardia las registra) */
    public static function soloGuardiaRegistra(?array $usr): bool {
        $r = self::reglasTarjeta()['reglas'] ?? [];
        return !empty($r['registraSoloGuardia']) && !self::operaCaseta($usr);
    }
    /** ¿Esta cuenta registra como la caseta? El guardia y, con la regla registraAdministracion (TMZ, cuidado 56), Administración AVBA. Pedido del
        usuario: «Desde la cuenta de administrador de AVBA también debo poder registrar entradas y salidas, tal cual como lo haría un control de accesos». */
    public static function operaCaseta(?array $usr): bool {
        if (($usr['rol'] ?? '') === 'PLANTA') return ($usr['caseta'] ?? false) === true;       // (TMZ, cuidado 58) la que también es la caseta (api/index.php lo pone)
        return self::esCaseta($usr) || (($usr['rol'] ?? '') === 'ADMIN' && (self::reglasTarjeta()['reglas']['registraAdministracion'] ?? false) === true);
    }
    /** Los tipos de permiso que el guardia no da (permisosAdministracion: sólo Administración AVBA y el administrador de la planta). */
    public static function permisosDeAdministracion(): array {
        $r = self::reglasTarjeta()['reglas'] ?? [];
        $l = is_array($r['permisosAdministracion'] ?? null) ? $r['permisosAdministracion'] : [];
        return array_values(array_filter(array_map(fn($x) => strtoupper(trim((string)$x)), $l), fn($x) => $x !== ''));
    }

    /** ¿El guardia quita cualquier permiso y se cambia la vigencia de un permiso? (regla permisosEditables: true en
     *  api/accesos-tarjeta.json —ATC y CDU; una planta la apaga con false en su tarjeta—; Personal::filaPermiso, permisoVigencia). Se lee una vez por petición. */
    private static $editables = null;
    public static function permisosEditables(): bool {
        if (self::$editables === null) self::$editables = (self::reglasTarjeta()['reglas']['permisosEditables'] ?? false) === true;
        return self::$editables;
    }

    /** ¿El guardia y el administrador de la planta quitan cualquier incidencia? (regla tarjeta.incidenciasEliminables: CDU; pedido
     *  del usuario: «El guardia deberá poder eliminar incidencias»). Sin ella (ATC), como siempre: quien la registró, en sus primeras
     *  horas, o Administración AVBA. Con ella, cada incidencia que se quita queda anotada (accesos_incidencias_quitadas). */
    private static $incEliminables = null;
    public static function incidenciasEliminables(): bool {
        if (self::$incEliminables === null) self::$incEliminables = (self::reglasTarjeta()['reglas']['incidenciasEliminables'] ?? false) === true;
        return self::$incEliminables;
    }

    /** El cliente: sólo consulta el tablero y descarga sus reportes (Excel y PDF). */
    public static function esCliente(?array $usr): bool {
        return ($usr['rol'] ?? '') === 'CLIENTE';
    }

    /** El personal de AVBA: sólo el tablero (y sus reportes) con las entradas y salidas de la gente de AVBA. */
    public static function esPersonalAvba(?array $usr): bool {
        return ($usr['rol'] ?? '') === 'AVBA';
    }

    /** El supervisor (perfil de la planta que lo tiene: CDU): sólo consulta los cursos DC-3 de cada persona (supervisor.html). */
    public static function esSupervisor(?array $usr): bool {
        return ($usr['rol'] ?? '') === 'SUPERVISOR';
    }

    /** El auxiliar (perfil de la planta que lo tiene: CDU): sólo sube el Excel de la base del personal (cargar-base.html). */
    public static function esAuxiliar(?array $usr): bool {
        return ($usr['rol'] ?? '') === 'AUXILIAR';
    }

    /** Permisos de dispositivos electrónicos (en las dos plantas): sólo busca a una persona y le da o le quita permisos de celular,
     *  computadora o tablet, radio u otro dispositivo electrónico (dispositivos.html; Personal::dispositivosPermisos). */
    public static function esDispositivos(?array $usr): bool {
        return ($usr['rol'] ?? '') === 'DISPOSITIVOS';
    }

    /* ── Tabla y carpeta ────────────────────────────────────────────────── */
    public static function asegurarTabla(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_registros (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               tipo           VARCHAR(10)  NOT NULL,
               fecha          DATE         NOT NULL,
               capturado      DATETIME     NOT NULL,
               recibido       DATETIME     NOT NULL,
               lugar          VARCHAR(120) NOT NULL DEFAULT '',
               nota           VARCHAR(255) NOT NULL DEFAULT '',
               foto           VARCHAR(255) NOT NULL DEFAULT '',
               foto_mini      VARCHAR(255) NOT NULL DEFAULT '',
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               turno_fecha    DATE         NULL,
               turno          CHAR(1)      NULL,
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               codigo         VARCHAR(32)  NOT NULL DEFAULT '',
               origen         VARCHAR(12)  NOT NULL DEFAULT 'foto',
               UNIQUE KEY uk_uid (uid),
               KEY idx_fecha (fecha),
               KEY idx_turno (turno_fecha, turno),
               KEY idx_codigo (codigo)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Tablas creadas antes de los turnos: se agregan las columnas y se
        // calcula el turno de lo que ya estaba registrado (una sola vez).
        try {
            $pdo->query("SELECT turno, turno_fecha FROM accesos_registros LIMIT 1");
        } catch (\Throwable $e) {
            try { $pdo->exec("ALTER TABLE accesos_registros ADD COLUMN turno_fecha DATE NULL"); } catch (\Throwable $e2) {}
            try { $pdo->exec("ALTER TABLE accesos_registros ADD COLUMN turno CHAR(1) NULL"); } catch (\Throwable $e2) {}
            try { $pdo->exec("CREATE INDEX idx_turno ON accesos_registros (turno_fecha, turno)"); } catch (\Throwable $e2) {}
            try {
                $up = $pdo->prepare("UPDATE accesos_registros SET turno_fecha = ?, turno = ? WHERE id = ?");
                foreach ($pdo->query("SELECT id, tipo, capturado FROM accesos_registros WHERE turno IS NULL")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    [$tf, $t] = self::turnoDe((string)$r['tipo'], (string)$r['capturado']);
                    $up->execute([$tf, $t, (int)$r['id']]);
                }
            } catch (\Throwable $e2) {
                error_log('[ControlAccesos] turnos: ' . $e2->getMessage());
            }
        }
        // Tablas creadas antes de la lectura de tarjetas: nombre, código y origen
        // (foto | tarjeta | manual). Lo ya registrado queda como «foto».
        try {
            $pdo->query("SELECT codigo, nombre, origen FROM accesos_registros LIMIT 1");
        } catch (\Throwable $e) {
            try { $pdo->exec("ALTER TABLE accesos_registros ADD COLUMN nombre VARCHAR(150) NOT NULL DEFAULT ''"); } catch (\Throwable $e2) {}
            try { $pdo->exec("ALTER TABLE accesos_registros ADD COLUMN codigo VARCHAR(32) NOT NULL DEFAULT ''"); } catch (\Throwable $e2) {}
            try { $pdo->exec("ALTER TABLE accesos_registros ADD COLUMN origen VARCHAR(12) NOT NULL DEFAULT 'foto'"); } catch (\Throwable $e2) {}
            try { $pdo->exec("CREATE INDEX idx_codigo ON accesos_registros (codigo)"); } catch (\Throwable $e2) {}
        }
        $hecho[$k] = true;
    }

    /* ── Guardias: turno por cuenta, varios teléfonos a la vez ──────────────────
       Cada guardia (perfil ACCESOS) tiene su turno, día o noche (usuarios.turno), y
       lo que registra va a ese turno a cualquier hora. Ya no hay puntos que asignar
       ni teléfono ligado: cualquier cuenta de guardia registra desde cualquier
       teléfono, varias a la vez, y cada registro guarda qué cuenta lo capturó. */
    public const TURNOS = ['D' => 'turno de día', 'N' => 'turno de noche'];

    /** usuarios.turno (D | N): el turno de cada cuenta de guardia. Se agrega si falta. */
    public static function asegurarTurnoCuentas(PDO $pdo): bool {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return $hecho[$k];
        try { $pdo->query("SELECT turno FROM usuarios LIMIT 1"); return $hecho[$k] = true; }
        catch (\Throwable $e) {
            try { $pdo->exec("ALTER TABLE usuarios ADD COLUMN turno CHAR(1) NULL"); return $hecho[$k] = true; }
            catch (\Throwable $e2) { error_log('[ControlAccesos] usuarios.turno: ' . $e2->getMessage()); return $hecho[$k] = false; }
        }
    }

    /* ── Equipos fijos: cuentas de guardia que sólo registran entradas o sólo salidas ──
       Un teléfono o tableta fijo en el carril de entrada (o de salida) lee las credenciales
       sin que nadie toque la pantalla. Su cuenta tiene modo E (sólo entradas) o S (sólo
       salidas) y no tiene turno: trabaja día y noche, así que su turno es el del reloj. */
    public const MODOS = ['E' => 'entrada', 'S' => 'salida'];

    /** usuarios.modo (E | S | NULL): el modo de las cuentas de equipos fijos. Se agrega si falta. */
    public static function asegurarModoCuentas(PDO $pdo): bool {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return $hecho[$k];
        try { $pdo->query("SELECT modo FROM usuarios LIMIT 1"); return $hecho[$k] = true; }
        catch (\Throwable $e) {
            try { $pdo->exec("ALTER TABLE usuarios ADD COLUMN modo CHAR(1) NULL"); return $hecho[$k] = true; }
            catch (\Throwable $e2) { error_log('[ControlAccesos] usuarios.modo: ' . $e2->getMessage()); return $hecho[$k] = false; }
        }
    }

    /** El modo de una cuenta de guardia: 'E' (sólo entradas), 'S' (sólo salidas) o '' (con botones). */
    public static function modoCuenta(?array $usr): string {
        $m = strtoupper((string)($usr['modo'] ?? ''));
        return self::esCaseta($usr) && isset(self::MODOS[$m]) ? $m : '';
    }

    /** El turno de una cuenta de guardia ('D' | 'N'), o '' si no es guardia o no lo tiene. */
    public static function turnoCuenta(?array $usr): string {
        $t = strtoupper((string)($usr['turno'] ?? ''));
        if (self::modoCuenta($usr) !== '') return '';                    // equipo fijo: turno del reloj
        return self::esCaseta($usr) && isset(self::TURNOS[$t]) ? $t : '';
    }

    /**
     * El turno de lo que registra un guardia: el SUYO, a cualquier hora. El de día, con la
     * fecha del día; el de noche, con la fecha en que empezó su noche (lo de la madrugada,
     * antes del mediodía, es de la noche del día anterior).
     * @return array{0:string,1:string}
     */
    public static function turnoDeGuardia(string $t, string $capturado): array {
        $d = substr($capturado, 0, 10);
        if ($t === 'N' && (int)substr($capturado, 11, 2) < 12) $d = date('Y-m-d', strtotime($d . ' 12:00:00 -1 day'));
        return [$d, $t === 'N' ? 'N' : 'D'];
    }

    /** El punto donde registra una cuenta de caseta: el único acceso de la planta. */
    private function equipoDeCaseta(array $p, array $usr): array {
        return ['ok' => true, 'punto' => self::esCaseta($usr) ? self::ACCESO : ''];
    }

    /** La cuenta de caseta pregunta al entrar dónde registra y cuál es su turno */
    public function miPunto(array $p, array $usr): array {
        if (!self::esCaseta($usr)) return ['status' => 'success', 'punto' => ''];
        $t = self::turnoCuenta($usr);
        return ['status' => 'success', 'punto' => self::ACCESO, 'nombre_punto' => self::nombrePunto(self::ACCESO),
                'turno_cuenta' => $t, 'modo' => self::modoCuenta($usr), 'turno_actual' => $t !== '' ? implode('-', self::turnoDeGuardia($t, date('Y-m-d H:i:s', self::ahora()))) : ''];
    }

    /** ¿La tabla ya tiene nombre, código y origen? Si la migración no se pudo
     *  aplicar, el módulo sigue trabajando como antes (sólo con fotos). */
    private static array $conTarjeta = [];
    public static function conTarjeta(PDO $pdo): bool {
        self::asegurarTabla($pdo);
        $k = spl_object_id($pdo);
        if (!isset(self::$conTarjeta[$k])) {
            try { $pdo->query("SELECT codigo, nombre, origen FROM accesos_registros LIMIT 1"); self::$conTarjeta[$k] = true; }
            catch (\Throwable $e) { self::$conTarjeta[$k] = false; error_log('[ControlAccesos] sin columnas de tarjeta: ' . $e->getMessage()); }
        }
        return self::$conTarjeta[$k];
    }

    /* ── Turnos ─────────────────────────────────────────────────────────────
       Día: 07:00 a 19:00. Noche: 19:00 a 07:00 del día siguiente (la fecha de
       un turno de noche es la del día en que empieza). Son los de TMZ (pedido del
       usuario, 23/12/2026: «aquí el corte es a las 7 pero las personas ingresan
       desde las 6:30»); en las otras plantas, 05:30 y 17:30.

       En el cambio de turno salen unos y entran otros por la misma caseta, a
       la misma hora. Por eso el turno no se decide sólo por el reloj:
         · una ENTRADA cuenta para el turno que empieza desde media hora antes
           (MARGEN_ENTRADA: de 06:30 a 18:30 es el de día);
         · una SALIDA cuenta para el turno que termina: hasta 2 horas después
           de su fin (de 09:00 a 21:00 es el de día).
       Además, la SALIDA de quien tiene su ENTRADA abierta (últimas 16 h) va al
       turno de esa entrada (turnoDeEntradaAbierta): el reloj sólo decide cuando
       no hay entrada con qué juntarla. Así quien entró en la noche y sale a las
       07:15 cuenta en su noche.

       Reinicio diario a las 06:30 (REINICIO, cuando empieza a llegar el turno de día: a
       las 07:00 sacaría de «En planta» a quien ya llegó): quien no registró su salida deja de
       contar como dentro de la planta (En planta, el cuadre del tablero, el aviso de
       16 h). Su salida después del reinicio sigue contando en su turno. (LAL) Menos quien
       llegó temprano al turno de día, desde las 05:00: sigue dentro (LLEGA_ANTES). */
    public const CAMBIO_DIA     = 420;    // 07:00, en minutos (cambio de turno de la planta)
    public const CAMBIO_NOCHE   = 1140;   // 19:00
    public const MARGEN_ENTRADA = 30;     // la entrada cuenta para el turno que empieza desde media hora antes (06:30 y 18:30)
    public const MARGEN         = 120;    // la salida, hasta 2 horas después del fin
    public const REINICIO       = 390;    // 06:30: se reinicia quién está dentro (CAMBIO_DIA - MARGEN_ENTRADA)
    public const LLEGA_ANTES    = 90;     // (LAL) el reinicio no saca a quien entró de las 05:00 a las 06:30: ya llegó al turno de día

    /**
     * La hora del servidor. Sólo en la configuración de pruebas (MODO_PRUEBAS, nunca en el servidor real) se puede
     * fijar con el encabezado «X-Prueba-Ahora: AAAA-MM-DD HH:MM:SS», para probar el reinicio y los avisos a
     * cualquier hora.
     */
    public static function ahora(): int {
        static $t = null;
        if ($t === null) {
            $t = time();
            if (defined('MODO_PRUEBAS') && MODO_PRUEBAS === true) {
                $h = (string)($_SERVER['HTTP_X_PRUEBA_AHORA'] ?? '');
                if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $h) && ($x = strtotime($h)) !== false) $t = $x;
            }
        }
        return $t;
    }

    /** El último reinicio (06:30) hasta el momento $t (timestamp). */
    public static function reinicioAntes(int $t): int {
        $r = strtotime(date('Y-m-d', $t) . ' ' . self::hora(self::REINICIO) . ':00');
        return $r <= $t ? $r : strtotime(date('Y-m-d', $t - 86400) . ' ' . self::hora(self::REINICIO) . ':00');
    }
    /** El siguiente reinicio después de $t. */
    public static function reinicioDespues(int $t): int {
        $r = strtotime(date('Y-m-d', $t) . ' ' . self::hora(self::REINICIO) . ':00');
        return $r > $t ? $r : strtotime(date('Y-m-d', $t + 86400) . ' ' . self::hora(self::REINICIO) . ':00');
    }
    /**
     * (LAL, cuidado 4) El reinicio de las 06:30 saca a la noche, no a quien llegó temprano al turno de día. La fila empieza antes de las 06:30 y quien pasó su QR a las 06:20 desaparecía de
     * «En planta» a los diez minutos: en una evacuación faltaba en la lista. Por eso una entrada de los últimos LLEGA_ANTES minutos (desde las 05:00) sigue abierta hasta el reinicio del día
     * siguiente. A qué turno pertenece esa entrada NO cambia (turnoDe: antes de las 06:30, la noche). Las dos dicen lo mismo, una con la hora de ahora y otra con la de la entrada:
     * dentroDesde($ahora) <= $entrada, si y sólo si reinicioDe($entrada) > $ahora.
     */
    public static function dentroDesde(int $ahora): int { return self::reinicioAntes($ahora) - self::LLEGA_ANTES * 60; }
    /** El reinicio que cierra una entrada: el de la que se hizo hoy a las 05:50 es el de mañana. */
    public static function reinicioDe(int $entrada): int { return self::reinicioDespues($entrada + self::LLEGA_ANTES * 60); }
    /** 420 → «07:00» */
    public static function hora(int $min): string { return sprintf('%02d:%02d', intdiv($min, 60), $min % 60); }

    /** @return array{0:string,1:string} [fecha del turno, 'D' | 'N'] */
    public static function turnoDe(string $tipo, string $capturado): array {
        $d = substr($capturado, 0, 10);
        $m = (int)substr($capturado, 11, 2) * 60 + (int)substr($capturado, 14, 2);
        if ($tipo === 'salida') { $ini = self::CAMBIO_DIA + self::MARGEN; $fin = self::CAMBIO_NOCHE + self::MARGEN; }
        else                    { $ini = self::CAMBIO_DIA - self::MARGEN_ENTRADA; $fin = self::CAMBIO_NOCHE - self::MARGEN_ENTRADA; }
        if ($m >= $ini && $m < $fin) return [$d, 'D'];
        if ($m >= $fin) return [$d, 'N'];
        return [date('Y-m-d', strtotime($d . ' 12:00:00 -1 day')), 'N'];
    }

    /** '2026-11-24-D' → ['2026-11-24', 'D'], o null si no es una clave de turno */
    private static function claveTurno($v): ?array {
        return preg_match('/^(\d{4}-\d{2}-\d{2})-([DN])$/', (string)$v, $m) ? [$m[1], $m[2]] : null;
    }

    public static function nombreTurno(string $fecha, string $t): string {
        $di = self::hora(self::CAMBIO_DIA); $no = self::hora(self::CAMBIO_NOCHE);
        if ($t === 'D') return 'Turno de día · ' . self::fechaLarga($fecha) . ' (' . $di . ' a ' . $no . ')';
        $sig = date('Y-m-d', strtotime($fecha . ' 12:00:00 +1 day'));
        return 'Turno de noche · ' . self::fechaLarga($fecha) . ' ' . $no . ' al ' . self::fechaLarga($sig) . ' ' . $di;
    }

    /** uploads/accesos/ de la plataforma. Una ruta relativa en config.php (p. ej. 'uploads/') se toma
     *  desde la carpeta de la plataforma: así el registro (api/) y descargar.php (raíz) usan la misma. */
    public static function carpeta(): string {
        $base = rtrim((string)UPLOAD_DIR, '/\\');
        if ($base === '' || !preg_match('#^(/|[A-Za-z]:[/\\\\])#', $base)) $base = dirname(__DIR__) . '/' . ($base !== '' ? preg_replace('#^\./#', '', $base) : 'uploads');
        return $base . '/accesos/';
    }

    /** La carpeta no se sirve directo: sólo por descargar.php, con sesión. */
    public static function protegerCarpeta(): void {
        $base = self::carpeta();
        if (!is_dir($base)) @mkdir($base, 0755, true);
        $ht = $base . '.htaccess';
        if (!is_file($ht)) {
            @file_put_contents($ht,
                "# Fotos de identificaciones: datos personales. Sólo por descargar.php, con sesión.\n" .
                "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n" .
                "<IfModule !mod_authz_core.c>\n  Order Allow,Deny\n  Deny from all\n</IfModule>\n");
        }
        if (!is_file($base . 'index.html')) @file_put_contents($base . 'index.html', '');
    }

    /* ── Registrar ──────────────────────────────────────────────────────── */
    /** $darSalida: la salida que da Administración desde «En planta» o «Buscar persona» (darSalida): una corrección, no una lectura;
        en la planta donde sólo el guardia registra (CDU) se sigue pudiendo. */
    public function registrar(array $p, array $archivo, array $usr, bool $darSalida = false): array {
        self::asegurarTabla($this->pdo);
        $tipo = strtolower(trim((string)($p['tipo'] ?? '')));
        if (!in_array($tipo, ['entrada', 'salida'], true)) return ['status' => 'error', 'message' => 'Indica si es entrada o salida.'];
        // Equipo fijo: sólo registra lo suyo (el carril de entrada no registra salidas)
        if (($m = self::modoCuenta($usr)) !== '' && self::MODOS[$m] !== $tipo) {
            return ['status' => 'error', 'codigo' => 'MODO_FIJO', 'message' => 'Esta cuenta es de un equipo fijo de ' . self::MODOS[$m] . 's: no registra ' . $tipo . 's.'];
        }
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return ['status' => 'error', 'message' => 'Registro sin identificador.'];

        // Reenvío de algo que ya llegó: se responde con lo que ya existe.
        $ya = $this->pdo->prepare("SELECT id FROM accesos_registros WHERE uid = ?");
        $ya->execute([$uid]);
        if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
        // En la planta donde sólo el guardia registra (aquí, también Administración AVBA), el administrador de la planta no registra entradas ni salidas («Dar salida» es aparte)
        if (!$darSalida && self::soloGuardiaRegistra($usr)) return ['status' => 'error', 'codigo' => 'SOLO_GUARDIA', 'message' => self::SOLO_GUARDIA];

        // Tarjeta leída en el teléfono: el ID (la llave) y, sólo como evidencia, el nombre que leyó la cámara
        $codigo = strtoupper(substr((string)preg_replace('/[^0-9A-Za-z-]/', '', (string)($p['codigo'] ?? '')), 0, 32));
        $origenPedido = (string)($p['origen'] ?? '');
        $origen = $codigo === '' ? 'foto'
                : ($origenPedido === 'manual' ? 'manual'
                : ($origenPedido === 'admin' && self::esGestor($usr) ? 'admin' : 'tarjeta'));
        // Lectura validada: el nombre leído valida el ID contra la base y lo que se guarda es el nombre de la base
        // (o nada, si el ID no está en ella). Lo leído queda aparte, en accesos_lecturas.
        [$val, $leido] = $codigo !== '' ? $this->validarLeido($p, $codigo, $origen !== 'tarjeta') : [null, ''];
        $persona = '';
        if ($val) { $codigo = $val['codigo']; $persona = mb_substr((string)$val['nombre'], 0, 150); }
        // Las fotos de las credenciales NUNCA se guardan en el servidor: se quedan en el teléfono. Si llega una foto (una
        // página anterior) se ignora; el registro es el ID. Sin ID no hay registro: la foto ya no puede hacer de registro.
        if ($codigo === '') {
            return ['status' => 'error', 'codigo' => 'SIN_ID', 'message' => 'Falta el ID de la credencial: léela con la app o escribe su número. Las fotos de las credenciales no se guardan en el servidor (se quedan en el teléfono).'];
        }
        // La cuenta de caseta registra en SU punto de control y desde SU equipo
        $eq = $this->equipoDeCaseta($p, $usr);
        if (!$eq['ok']) return $eq['error'];
        $tarjeta = self::conTarjeta($this->pdo);
        if (!$tarjeta) return ['status' => 'error', 'message' => 'El servidor todavía no puede guardar tarjetas: avisa a AVBA.'];

        // La hora es la del dispositivo al tomar la foto o leer la tarjeta (puede llegar después, sin señal)
        $cap = self::horaCapturada($p['capturado'] ?? '');
        $fecha = substr($cap, 0, 10);

        $foto = ''; $mini = '';                       // sin foto en el servidor (columnas de los registros de antes)

        try {
            // El turno lo decide la cuenta del guardia que registra (día o noche), a cualquier hora.
            // Sólo sin turno de guardia (Administración, o una cuenta sin turno) decide el reloj, y
            // la SALIDA de quien tiene su ENTRADA abierta va al turno de esa entrada.
            if (($tg = self::turnoCuenta($usr)) !== '') {
                [$turnoFecha, $turno] = self::turnoDeGuardia($tg, $cap);
            } else {
                [$turnoFecha, $turno] = self::turnoDe($tipo, $cap);
                if ($tipo === 'salida' && $codigo !== '' && $tarjeta && ($ab = $this->turnoDeEntradaAbierta($codigo, $cap))) {
                    [$turnoFecha, $turno] = $ab;
                }
            }
            // ID escrito a mano: la nota dice qué leía la cámara y se guarda tal cual (las rayas se leen «|», «¢»…:
            // justo eso sirve para saber qué credenciales no se leen)
            $nota = (string)($p['nota'] ?? '');
            $nota = $origen === 'manual' && strncmp($nota, 'ID escrito a mano', 17) === 0 ? textoLibre($nota, 255)
                  : mb_substr(textoEstandar($nota), 0, 255);
            if ($val && ($aviso = self::notaDeLectura($val)) !== '') $nota = mb_substr(trim($nota . ' ' . $aviso), 0, 255);
            $valores = [
                $uid, $tipo, $fecha, $cap, date('Y-m-d H:i:s'),
                // (Administración, donde registra como la caseta: el acceso; «Dar salida» conserva el suyo, ADMINISTRACION)
                mb_substr($eq['punto'] ?: (!$darSalida && self::operaCaseta($usr) ? self::ACCESO : (textoEstandar($p['lugar'] ?? '') ?: 'SIN PUNTO DE CONTROL')), 0, 120),
                $nota,
                $foto, $mini,
                mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150),
                $turnoFecha, $turno,
            ];
            if ($tarjeta) {
                $this->pdo->prepare(
                    "INSERT INTO accesos_registros (uid, tipo, fecha, capturado, recibido, lugar, nota, foto, foto_mini, usuario, usuario_nombre, turno_fecha, turno, nombre, codigo, origen)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                )->execute(array_merge($valores, [$persona, $codigo, $origen]));
            } else {
                $this->pdo->prepare(
                    "INSERT INTO accesos_registros (uid, tipo, fecha, capturado, recibido, lugar, nota, foto, foto_mini, usuario, usuario_nombre, turno_fecha, turno)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                )->execute($valores);
            }
        } catch (\PDOException $e) {
            // Dos envíos simultáneos del mismo registro: gana el primero
            $ya->execute([$uid]);
            if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
            throw $e;
        }
        $id = (int)$this->pdo->lastInsertId();
        if ($val && $tarjeta && $origen !== 'admin') Personal::guardarLectura($this->pdo, 'R', $uid, $val, $leido, $cap, (string)($usr['usuario'] ?? ''));
        // Una entrada de alguien vetado sólo llega de un teléfono que no tenía el veto (sin señal): se registra (ya entró) y se avisa.
        // Sólo en la planta con la ficha de la persona (Planta::fichaPersona: CDU); ATC no tiene vetos
        $vetado = Planta::fichaPersona() && $tipo === 'entrada' && $codigo !== '' ? Personas::vetoDe($this->pdo, self::claveId($codigo)) : null;
        // Lo mismo con la RUTA CRÍTICA (CDU: sin IMSS o sin SUA no entra; api/Requisitos.php): si la entrada llegó de un teléfono que
        // no lo sabía (sin señal y con la base de antes), se registra (ya entró) y se avisa
        $ruta = $tipo === 'entrada' && $codigo !== '' && !$darSalida ? Requisitos::criticosDe($this->pdo, self::claveId($codigo), $fecha) : [];
        // Y con un DESCANSO PROGRAMADO (ATC: api/Descansos.php): el día de la lectura, de las 00:00 a las 23:59
        $desc = $tipo === 'entrada' && $codigo !== '' && !$darSalida ? Descansos::deHoy($this->pdo, self::claveId($codigo), $fecha) : null;
        // Y con «ACCESO DENEGADO: <motivo>» en la base de ingreso (CDU: Requisitos::accesoDenegado; también el personal de AVBA)
        $den = $tipo === 'entrada' && $codigo !== '' && !$darSalida ? Requisitos::denegadoDe($this->pdo, self::claveId($codigo)) : null;
        // (LAL) …y queda escrito: el aviso de la tableta se va solo y nadie más se enteraba de que esa persona está adentro
        if ($vetado || $ruta || $den !== null) $this->entroSinPoder($uid, $vetado, $den, $ruta, $codigo, $cap, $origen, $p, $usr);
        return ($vetado ? ['vetado' => $vetado['motivo']] : []) + ($ruta ? ['ruta_critica' => implode(' · ', $ruta)] : [])
             + ($den !== null ? ['denegado' => Requisitos::textoDenegado($den)] : [])
             + ($desc ? ['descanso' => Descansos::textoFecha($desc['fecha'])] : []) + ['status' => 'success', 'id' => $id, 'turno' => "$turnoFecha-$turno",
                'codigo' => $codigo, 'persona' => $persona, 'validacion' => $val['resultado'] ?? '', 'sugerido' => $val['sugerido'] ?? '',
                'message' => ($tipo === 'entrada' ? 'Entrada' : 'Salida') . ' registrada a las ' . substr($cap, 11, 5) . '.'
                             . ($persona !== '' ? ' ' . $persona . '.' : '')];
    }

    /** (LAL) Cuánto puede ir adelantado el reloj de una tableta (minutos). Más que eso, está mal puesto. */
    public const RELOJ_ADELANTADO = 10;
    /** Y cuánto puede tardar en llegar lo que se guardó sin internet (días). Más que eso es la fecha de fábrica de una tableta que se quedó sin batería (2015, 1970…): ese registro no aparecía en ningún día */
    public const RELOJ_ATRASADO = 30;
    /**
     * La hora de lo que manda una tableta. Sin hora, o con una que todavía no llega (el reloj o la zona horaria mal puestos), la del servidor: con la de la tableta, esa entrada quedaba
     * «después» de todo lo que registran las demás y la persona seguía en planta aunque ya hubiera salido. Una hora atrasada sí se acepta (hasta RELOJ_ATRASADO días): así llega lo que se guardó sin internet.
     */
    public static function horaCapturada($v): string {
        $cap = is_string($v) ? $v : '';
        $t = preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $cap) ? strtotime($cap) : false;
        return $t === false || $t > self::ahora() + self::RELOJ_ADELANTADO * 60 || $t < self::ahora() - self::RELOJ_ATRASADO * 86400 ? date('Y-m-d H:i:s', self::ahora()) : $cap;
    }

    /** (LAL) Con esto empieza el detalle de la incidencia de quien sí entró cuando ya no podía: no es un intento negado (accesos.html: esIntento) */
    public const ENTRO_SIN_PODER = 'Entró sin internet cuando ya no podía: ';
    /**
     * La entrada de alguien vetado, negado, dado de baja o sin sus documentos: la dejó pasar una tableta sin internet, con su copia de antes. La entrada se queda (ya está adentro) y se anota
     * una incidencia del mismo tipo que la de un intento negado. Su uid sale del uid del registro: si la tableta lo vuelve a mandar no se repite. Si el veto, el NO APTO, la baja o el documento
     * regresado son de DESPUÉS de que entró, entró cuando podía: no se anota.
     */
    private function entroSinPoder(string $uid, ?array $veto, ?string $den, array $ruta, string $codigo, string $cap, string $origen, array $p, array $usr): void {
        try {
            if ($veto && (string)$veto['creado'] > $cap) $veto = null;
            if (!$veto && $den !== null && BaseEmpresas::disponible() && $den !== BaseEmpresas::NO_ESTA) {
                BaseEmpresas::asegurar($this->pdo);
                $st = $this->pdo->prepare("SELECT revisado FROM base_personas WHERE clave = ? AND apto = 'NO'");
                $st->execute([self::claveId($codigo)]);
                if ((string)$st->fetchColumn() > $cap) $den = null;
            }
            if (!$veto && $den === null && $ruta && Planta::documental()) $ruta = $this->yaLeFaltaba($ruta, $codigo, $cap);
            if (!$veto && $den === null && !$ruta) return;
            [$tipo, $que] = $veto ? ['VETADO', 'Veto: ' . $veto['motivo']] : ($den !== null ? [self::INC_DENEGADO, Requisitos::textoDenegado($den)] : [self::INC_RUTA, implode(' · ', $ruta)]);
            $this->registrarIncidencia(['uid' => 'sinred-' . substr(hash('sha256', $uid), 0, 40), 'incidencia' => $tipo, 'detalle' => self::ENTRO_SIN_PODER . $que, 'codigo' => $codigo,
                                        'capturado' => $cap, 'origen' => $origen, 'lugar' => $p['lugar'] ?? ''], [], $usr);
        } catch (\Throwable $e) { error_log('[ControlAccesos] entró sin poder: ' . $e->getMessage()); }      // (la entrada ya está guardada: esto nunca la detiene)
    }
    /** De lo que hoy le impide entrar a un contratista, lo que ya se lo impedía a esa hora: no cuenta su baja (o la de su empresa) ni el documento que AVBA regresó después de que entró */
    private function yaLeFaltaba(array $ruta, string $codigo, string $cap): array {
        $k = self::claveId($codigo); $q = Requisitos::de($this->pdo, [$k])[$k] ?? [];
        $st = $this->pdo->prepare("SELECT p.id, p.empresa_id, p.activo, p.baja, e.activo AS de_empresa, e.cambiado FROM doc_personas p INNER JOIN doc_empresas e ON e.id = p.empresa_id
                                    WHERE p.codigo = ? ORDER BY p.activo DESC, p.id DESC LIMIT 1");
        $st->execute([$codigo]);
        if (!($x = $st->fetch(PDO::FETCH_ASSOC))) return $ruta;
        if ((string)(!(int)$x['de_empresa'] ? $x['cambiado'] : (!(int)$x['activo'] ? $x['baja'] : '')) > $cap) unset($q['db']);
        $st = $this->pdo->prepare("SELECT DISTINCT t.nombre FROM doc_documentos d INNER JOIN doc_tipos t ON t.id = d.tipo_id
                                    WHERE d.empresa_id = ? AND d.persona_id IN (0, ?) AND d.estado IN ('O', 'R') AND d.revisado > ?");
        $st->execute([(int)$x['empresa_id'], (int)$x['id'], $cap]);
        $despues = $st->fetchAll(PDO::FETCH_COLUMN);
        // …y un documento que se empezó a pedir (o cambió cómo se pide) después de que entró: ese día no se le pedía
        $st = $this->pdo->prepare("SELECT nombre, activo FROM doc_tipos WHERE creado > ? OR cambiado > ?"); $st->execute([$cap, $cap]); $quito = false;
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $t) if ((int)$t['activo']) $despues[] = $t['nombre']; else $quito = true;
        if ($quito) $q['dc'] = array_values(array_filter((array)($q['dc'] ?? []), fn($d) => !str_ends_with((string)($d[0] ?? ''), Documental::SIN_PEDIR)));      // ese día sí se pedía la póliza que Administración quitó después (cuidado 74)
        // …y si después de que entró se le puso o se le quitó la marca de extranjero, lo que eso cambió (cuidado 74)
        Extranjeros::asegurar($this->pdo); $st = $this->pdo->prepare("SELECT 1 FROM doc_extranjeros WHERE persona_id = ? AND cuando > ?"); $st->execute([(int)$x['id'], $cap]);
        if ($st->fetchColumn()) foreach ($this->pdo->query("SELECT t.nombre, t.ambito, q.quien FROM doc_tipos t LEFT JOIN doc_tipos_quien q ON q.tipo_id = t.id WHERE t.activo = 1")->fetchAll(PDO::FETCH_ASSOC) as $t) if (Extranjeros::quien($t) !== '') $despues[] = $t['nombre'];
        foreach ($despues as $n) $q['dc'] = array_values(array_filter((array)($q['dc'] ?? []), fn($d) => !str_starts_with((string)($d[0] ?? ''), (string)$n) && !str_starts_with((string)($d[0] ?? ''), Documental::SU_NOMBRE . $n)));
        return array_values(array_intersect($ruta, Requisitos::criticos($q, substr($cap, 0, 10))));
    }

    /**
     * La lectura de una credencial, validada contra la base (Personal::validarLectura). Regresa [validación, lo leído].
     * 'nombre_leido' es el nombre que leyó la cámara y 'codigo_leido' el ID que leyó antes de que el teléfono lo corrigiera
     * con su copia de la base. Una página anterior no manda 'nombre_leido': lo leído viene en 'persona', salvo cuando ya es
     * el nombre de la base (entonces no hay evidencia: vale el ID).
     */
    public function validarLeido(array $p, string $codigo, bool $manual): array {
        $persona = mb_substr(textoEstandar($p['persona'] ?? ''), 0, 150);
        if (array_key_exists('nombre_leido', $p)) $leido = textoLibre($p['nombre_leido'], 150);
        else $leido = $persona !== '' && $persona === textoEstandar(Personal::nombreDe($this->pdo, $codigo)) ? '' : $persona;
        // 'nombre_fiable': la página nueva responde de que el nombre es de esta credencial (no el de la anterior del equipo)
        $fiable = !empty($p['nombre_fiable']);
        $codigoLeido = Personal::limpiarId($p['codigo_leido'] ?? '');
        if ($manual || $codigoLeido === '' || self::claveId($codigoLeido) === self::claveId($codigo)) {
            return [Personal::validarLectura($this->pdo, $codigo, $leido, $manual, $fiable), $leido];
        }
        // El teléfono ya había corregido el ID con su copia de la base. Decide el servidor, con la base de ahora: si con
        // el ID que leyó la cámara llega a alguien de la base (porque ese ID existe o porque lo corrige él), vale eso;
        // si no, la corrección del teléfono, que queda anotada.
        $val = Personal::validarLectura($this->pdo, $codigoLeido, $leido, false, $fiable);
        if (!$val['en_base']) {
            $val = Personal::validarLectura($this->pdo, $codigo, $leido, false, $fiable);
            if ($val['en_base'] && in_array($val['resultado'], [Personal::R_CONFIRMADO, Personal::R_SOLO_ID, Personal::R_DUDA], true)) {
                $val['resultado'] = Personal::R_CORREGIDO; $val['motivo'] = 'telefono';
            }
            $val['codigo_leido'] = $codigoLeido;
        }
        return [$val, $leido];
    }
    /** Lo que se anota en el registro cuando la lectura no fue limpia: queda a la vista en la lista del turno y en los PDF. */
    private static function notaDeLectura(array $val): string {
        if ($val['resultado'] === Personal::R_CORREGIDO) {
            $es = Personal::idMostrado((string)$val['clave']);
            $porque = ['vecino' => 'por el número y el nombre es el ' . $es,
                       'anterior' => 'es el ' . $es . ', como en sus lecturas anteriores'][$val['motivo'] ?? ''] ?? 'con la base, es el ' . $es;
            return 'La cámara leyó el ID ' . Personal::idMostrado((string)$val['codigo_leido']) . ': ' . $porque . '.';
        }
        if ($val['resultado'] === Personal::R_OTRO) return 'Revisar: el nombre que leyó la cámara es de otra persona' . ($val['sugerido'] !== '' ? ' (ID ' . $val['sugerido'] . ')' : '') . '.';
        return '';
    }

    /** Mensaje si el archivo subido no es una foto aceptable, o '' si sí lo es. */
    public static function fotoInvalida(array $archivo): string {
        if ((int)($archivo['size'] ?? 0) > 15 * 1048576) return 'La foto pesa demasiado (máximo 15 MB).';
        $info = @getimagesize($archivo['tmp_name']);
        if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) return 'El archivo no es una foto válida (JPG, PNG o WEBP).';
        return '';
    }

    /**
     * Guarda la foto (y su miniatura) en uploads/accesos/fotos/AAAA/MM/ (o en otra subcarpeta:
     * los permisos van en permisos/AAAA/MM/).
     * Regresa [ruta de la foto, ruta de la miniatura] dentro de la carpeta, o null.
     * Miles de fotos al día: 1400 px es de sobra para leer el número de una
     * credencial que llena la foto, y cada una queda en ~150 KB.
     */
    public static function guardarFoto(array $archivo, string $uid, string $fecha, string $carpeta = 'fotos'): ?array {
        self::protegerCarpeta();
        $sub = $carpeta . '/' . substr($fecha, 0, 4) . '/' . substr($fecha, 5, 2) . '/';
        $dir = self::carpeta() . $sub;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return null;
        $foto = comprimirImagen($archivo['tmp_name'], $dir . $uid . '.jpg', 1400, 1400, 76);
        $mini = comprimirImagen($archivo['tmp_name'], $dir . $uid . '_m.jpg', 300, 300, 68);
        if (!$foto) {
            // Sin GD: se guarda tal cual llegó
            $info = @getimagesize($archivo['tmp_name']);
            $ext = ($info[2] ?? 0) === IMAGETYPE_PNG ? 'png' : (($info[2] ?? 0) === IMAGETYPE_WEBP ? 'webp' : 'jpg');
            if (!@move_uploaded_file($archivo['tmp_name'], $dir . $uid . '.' . $ext)
                && !@copy($archivo['tmp_name'], $dir . $uid . '.' . $ext)) return null;
            $foto = $uid . '.' . $ext;
        }
        return [$sub . $foto, $mini ? $sub . $mini : ''];
    }

    /** Horas hacia atrás en que una ENTRADA sin salida todavía «arrastra» a su turno la salida de esa persona. */
    public const HORAS_JORNADA_MAX = 16;

    /**
     * El turno de la entrada abierta de un ID (su última lectura antes de esta salida, de las
     * últimas HORAS_JORNADA_MAX horas, es una ENTRADA), o null si no tiene una.
     * Se compara sin ceros a la izquierda: «00287» = «287».
     */
    private function turnoDeEntradaAbierta(string $codigo, string $cap): ?array {
        $clave = self::claveId($codigo);
        $desde = date('Y-m-d H:i:s', strtotime($cap) - self::HORAS_JORNADA_MAX * 3600);
        $st = $this->pdo->prepare(
            "SELECT tipo, codigo, turno_fecha, turno FROM accesos_registros
              WHERE codigo <> '' AND (codigo = ? OR TRIM(LEADING '0' FROM codigo) = ?) AND capturado <= ? AND capturado >= ?
                AND " . Omitidos::fuera($this->pdo) . "
              ORDER BY capturado DESC, id DESC LIMIT 10"
        );
        $st->execute([$codigo, $clave, $cap, $desde]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
            if (self::claveId((string)$f['codigo']) !== $clave) continue;
            return $f['tipo'] === 'entrada' && $f['turno_fecha'] ? [(string)$f['turno_fecha'], (string)$f['turno']] : null;
        }
        return null;
    }

    /* ── Control del día ────────────────────────────────────────────────── */
    private function registrosDelTurno(string $fecha, string $t, string $lugar = ''): array {
        self::asegurarTabla($this->pdo);
        $cols = self::conTarjeta($this->pdo) ? 'nombre, codigo, origen' : "'' AS nombre, '' AS codigo, 'foto' AS origen";
        $sql = "SELECT id, uid, tipo, capturado, lugar, nota, foto, foto_mini, usuario, usuario_nombre, $cols
                  FROM accesos_registros WHERE turno_fecha = ? AND turno = ? AND " . Omitidos::fuera($this->pdo);
        $args = [$fecha, $t];
        if ($lugar !== '') { $sql .= " AND lugar = ?"; $args[] = $lugar; }
        $st = $this->pdo->prepare($sql . " ORDER BY capturado, id");
        $st->execute($args);
        $filas = Personal::conNombresDeBase($this->pdo, $st->fetchAll(PDO::FETCH_ASSOC));   // el nombre de la base, por ID
        // Numeración por tipo en orden de hora: la misma del PDF
        $num = ['entrada' => 0, 'salida' => 0];
        foreach ($filas as &$f) { $f['num'] = ++$num[$f['tipo']]; }
        return $filas;
    }

    /** Un registro propio se puede borrar durante 18 horas (sin depender de zonas horarias) */
    public const HORAS_PARA_BORRAR = 18;
    public static function reciente(string $recibido): bool {
        $t = strtotime($recibido);
        return $t !== false && $t >= time() - self::HORAS_PARA_BORRAR * 3600;
    }

    /**
     * La lista del turno: la MISMA para todos (guardias, la planta y Administración): todo lo que se registró en el
     * acceso en los turnos que se piden, desde cualquier teléfono y con cualquier cuenta; cada renglón dice qué cuenta lo
     * registró. Totales y los registros más recientes (de N en N).
     * La pantalla pide los turnos en curso por la hora (uno, o dos en el cambio de turno); Administración y la planta
     * también uno anterior (historial); el guardia, sólo los de estos días.
     * Lo que se registró desde que empezaron esos turnos pero cuenta en otro (un guardia que llegó antes o se quedó más
     * tarde: lo suyo va a su turno) también sale en la lista, con su turno y sin entrar en los totales: así todos ven en
     * su tableta lo que se acaba de registrar.
     * Filtros (cambian la lista y los totales; «totales_todas» trae los de todo para comparar): por empresa (la de la
     * base del personal de cada ID) y por cuenta (quién registró).
     * El número de cada registro (ENTRADA 015) es su lugar entre los de su tipo en su turno, igual que en el PDF.
     * Pulso: la pantalla pregunta cada pocos segundos; si nada cambió desde su última respuesta, no se calcula nada.
     */
    public function listar(array $p, array $usr): array {
        self::asegurarTabla($this->pdo);
        $caseta = self::esCaseta($usr);
        $lugar = $caseta ? '' : textoEstandar($p['lugar'] ?? '');
        $limite = max(10, min(200, (int)($p['limite'] ?? 60)));
        $eq = $this->equipoDeCaseta($p, $usr);
        if (!$eq['ok']) return $eq['error'];

        $turnos = [];
        foreach (array_slice(explode(',', (string)($p['turnos'] ?? '')), 0, 2) as $c) {
            if (($t = self::claveTurno(trim($c))) && !in_array($t, $turnos)) $turnos[] = $t;
        }
        if ($caseta) {
            // El guardia ve los turnos de ahora (con un día de margen por la zona horaria): no ve el historial
            $hoy = strtotime(date('Y-m-d', self::ahora()) . ' 12:00:00');
            $turnos = array_values(array_filter($turnos, fn($t) => abs(strtotime($t[0] . ' 12:00:00') - $hoy) <= 2 * 86400));
        }
        if (!$turnos) $turnos = self::turnosEnCurso();                 // sin turnos: los que están en curso según el servidor
        $tg = self::turnoCuenta($usr);
        $claves = array_map(fn($t) => $t[0] . '-' . $t[1], $turnos);
        $fechas = array_column($turnos, 0);
        $f1 = date('Y-m-d', strtotime(min($fechas) . ' 12:00:00 -1 day'));
        $f2 = date('Y-m-d', strtotime(max($fechas) . ' 12:00:00 +2 days'));
        $emp = Personal::filtroEmpresa($p);
        $filUsr = self::filtroUsuario($p);
        $hayFiltro = $emp !== '' || $filUsr !== '';

        // Página: lo anterior al último que ya tiene la pantalla
        $antesCap = (string)($p['antes_cap'] ?? '');
        $antesId = (int)($p['antes_id'] ?? 0);
        $pagina = $antesId > 0 && preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $antesCap);

        // Pulso: si nada cambió desde la última respuesta que tiene esta pantalla (con lo mismo pedido), no se calcula nada
        $pulso = substr(md5($this->pulso($f1, $f2) . '|' . json_encode([$claves, $lugar, $emp, $filUsr, $limite, (string)($usr['usuario'] ?? ''), $tg])), 0, 16);
        if (!$pagina && (string)($p['pulso'] ?? '') === $pulso) {
            return ['status' => 'success', 'sin_cambios' => true, 'pulso' => $pulso, 'turnos' => $claves];
        }

        $condT = implode(' OR ', array_fill(0, count($turnos), '(turno_fecha = ? AND turno = ?)'));
        $argsT = array_merge(...array_map(fn($t) => [$t[0], $t[1]], $turnos));
        $args = $argsT;
        $donde = "($condT)";
        if ($lugar !== '') { $donde .= " AND lugar = ?"; $args[] = $lugar; }
        $donde .= " AND " . Omitidos::fuera($this->pdo);       // lo de los días omitidos (pruebas) no cuenta

        // Por empresa: la de la base del personal para cada ID
        [$empDeId, $empresas] = Personal::empresas($this->pdo);
        $nombreEmp = array_column($empresas, 'nombre', 'clave');
        $pasa = fn(array $r): bool => ($filUsr === '' || (string)$r['usuario'] === $filUsr) && ($emp === '' || Personal::deEmpresa($empDeId, (string)$r['codigo'], $emp));

        // Totales y numeración con la regla de qué cuenta (clasificar): se revisan las lecturas de todas las
        // casetas de esos días (y uno antes y dos después), y se cuentan las de esta vista
        $tot = [];
        foreach ($claves as $k) $tot[$k] = ['entrada' => 0, 'salida' => 0, 'repetidas' => 0, 'sin_entrada' => 0];
        $totFil = $tot;
        $cod = self::conTarjeta($this->pdo) ? 'codigo' : "'' AS codigo";
        $st = $this->pdo->prepare("SELECT id, tipo, capturado, $cod, turno_fecha, turno, lugar, usuario, usuario_nombre FROM accesos_registros
                                    WHERE fecha BETWEEN ? AND ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado, id");
        $st->execute([$f1, $f2]);
        $contexto = $st->fetchAll(PDO::FETCH_ASSOC);
        $clase = self::clasificar($contexto);
        $numDe = []; $porCuenta = [];
        foreach ($contexto as $r) {
            $kt = $r['turno_fecha'] . '-' . $r['turno'];
            if (!isset($tot[$kt]) || ($lugar !== '' && $r['lugar'] !== $lugar)) continue;
            $c = $clase[(int)$r['id']] ?? '';
            $k = $c === '' ? $r['tipo'] : ($c === 'repetida' ? 'repetidas' : 'sin_entrada');
            // Las cuentas que registraron en estos turnos (para filtrar por quién registró), con lo que cuenta de cada una
            $u = (string)$r['usuario'];
            if (!isset($porCuenta[$u])) $porCuenta[$u] = ['usuario' => $u, 'nombre' => (string)$r['usuario_nombre'] !== '' ? (string)$r['usuario_nombre'] : $u, 'entrada' => 0, 'salida' => 0];
            if ($c === '') $porCuenta[$u][$r['tipo']]++;
            if ($hayFiltro && $pasa($r)) $totFil[$kt][$k]++;
            if ($c === '') { $numDe[(int)$r['id']] = ++$tot[$kt][$r['tipo']]; continue; }
            $tot[$kt][$k]++;
        }
        $cuentas = array_values($porCuenta);
        usort($cuentas, fn($a, $b) => strcmp($a['nombre'], $b['nombre']));

        $lugares = [];
        if (!$caseta) {
            $st = $this->pdo->prepare("SELECT DISTINCT lugar FROM accesos_registros WHERE ($condT) AND " . Omitidos::fuera($this->pdo) . " ORDER BY lugar");
            $st->execute($argsT);
            $lugares = $st->fetchAll(PDO::FETCH_COLUMN);
        }

        $pag = '';
        $argsPag = $args;
        if ($pagina) {
            $pag = " AND (a.capturado < ? OR (a.capturado = ? AND a.id < ?))";
            array_push($argsPag, $antesCap, $antesCap, $antesId);
        }
        $dondeA = preg_replace('/\b(turno_fecha|turno|lugar|usuario|capturado)\b/', 'a.$1', $donde);
        $cols = "a.id, a.uid, a.tipo, a.capturado, a.recibido, a.lugar, a.nota, a.usuario, a.usuario_nombre, a.turno_fecha, a.turno, "
              . (self::conTarjeta($this->pdo) ? "a.nombre AS persona, a.codigo, a.origen" : "'' AS persona, '' AS codigo, 'foto' AS origen") . ", (a.foto <> '') AS con_foto";
        // Con un filtro se revisan todos los registros de los turnos (son pocos: cientos) y se queda la página de lo filtrado
        $st = $this->pdo->prepare("SELECT $cols FROM accesos_registros a WHERE $dondeA$pag ORDER BY a.capturado DESC, a.id DESC"
                                  . ($hayFiltro ? '' : " LIMIT " . ($limite + 1)));
        $st->execute($argsPag);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        // Lo que cuenta en otro turno pero se registró en las horas de éstos (antes o después del horario de su turno)
        $desdeVista = min(array_map(fn($t) => self::inicioTurno($t[0], $t[1]), $turnos));
        $hastaVista = max(array_map(fn($t) => self::cierreTurno($t[0], $t[1]), $turnos));
        $hh = fn(int $min): string => self::hora($min) . ':00';
        $st = $this->pdo->prepare(
            "SELECT $cols FROM accesos_registros a
              WHERE a.fecha >= ? AND a.capturado >= ? AND a.capturado <= ? AND NOT (" . preg_replace('/\b(turno_fecha|turno)\b/', 'a.$1', $condT) . ")
                AND ((a.turno = 'D' AND (a.capturado < TIMESTAMP(a.turno_fecha, ?) OR a.capturado > TIMESTAMP(a.turno_fecha, ?)))
                  OR (a.turno = 'N' AND (a.capturado < TIMESTAMP(a.turno_fecha, ?) OR a.capturado > TIMESTAMP(DATE_ADD(a.turno_fecha, INTERVAL 1 DAY), ?))))"
            . ($lugar !== '' ? " AND a.lugar = ?" : '') . " AND " . Omitidos::fuera($this->pdo, 'a.capturado') . $pag
            . " ORDER BY a.capturado DESC, a.id DESC LIMIT 500");
        $st->execute(array_merge([date('Y-m-d', $desdeVista), date('Y-m-d H:i:s', $desdeVista), date('Y-m-d H:i:s', $hastaVista)], $argsT,
            [$hh(self::CAMBIO_DIA - self::MARGEN_ENTRADA), $hh(self::CAMBIO_NOCHE + self::MARGEN), $hh(self::CAMBIO_NOCHE - self::MARGEN_ENTRADA), $hh(self::CAMBIO_DIA + self::MARGEN)],
            $lugar !== '' ? [$lugar] : [], $pagina ? [$antesCap, $antesCap, $antesId] : []));
        $fuera = $st->fetchAll(PDO::FETCH_ASSOC);
        if ($fuera) {
            $filas = array_merge($filas, $fuera);
            usort($filas, fn($a, $b) => [$b['capturado'], (int)$b['id']] <=> [$a['capturado'], (int)$a['id']]);
        }
        if ($hayFiltro) $filas = array_values(array_filter($filas, $pasa));
        $filas = Personal::conNombresDeBase($this->pdo, array_slice($filas, 0, $limite + 1), 'codigo', 'persona');   // el nombre de la base, por ID
        $hayMas = count($filas) > $limite;
        $filas = array_slice($filas, 0, $limite);

        $esAdmin = ($usr['rol'] ?? '') === 'ADMIN';
        $out = [];
        foreach ($filas as $f) {
            $kt = $f['turno_fecha'] . '-' . $f['turno'];
            $out[] = [
                'id' => (int)$f['id'], 'uid' => $f['uid'], 'tipo' => $f['tipo'], 'num' => $numDe[(int)$f['id']] ?? 0,
                'no_cuenta' => $clase[(int)$f['id']] ?? '',
                'turno' => $kt, 'otro_turno' => !isset($tot[$kt]),          // cuenta en otro turno (se registró antes o después de su horario)
                'capturado' => $f['capturado'], 'hora' => substr((string)$f['capturado'], 11, 8),
                'lugar' => $f['lugar'], 'nota' => $f['nota'],
                'usuario' => $f['usuario'], 'nombre' => $f['usuario_nombre'] ?: $f['usuario'],    // la cuenta que lo registró
                'persona' => (string)$f['persona'], 'codigo' => (string)$f['codigo'], 'origen' => (string)$f['origen'],
                'en_base' => $f['en_base'] ?? null,         // false: no está en la base y 'persona' es sólo lo que leyó la cámara
                'empresa' => $nombreEmp[Personal::empresaDeId($empDeId, (string)$f['codigo'])] ?? '',   // la de la base
                'con_foto' => (bool)$f['con_foto'],
                'puede_borrar' => $esAdmin || ($f['usuario'] === ($usr['usuario'] ?? null) && self::reciente((string)$f['recibido'])),
            ];
        }
        // Con un filtro: sus totales, y los de todo para comparar
        $resp = ['status' => 'success', 'turnos' => $claves, 'registros' => $out, 'totales' => $hayFiltro ? $totFil : $tot,
                 'empresa' => $emp, 'usuario' => $filUsr] + ($hayFiltro ? ['totales_todas' => $tot] : []) + [
                 'empresas' => $empresas, 'cuentas' => $cuentas,
                 'lugares' => $lugares, 'mas' => $hayMas, 'punto' => $eq['punto'], 'turno_cuenta' => $tg,
                 'incidencias' => $this->incidenciasDeTurnos($turnos, $lugar, $usr),
                 // las observaciones hechas en esos turnos, de todos los guardias (son para que todos estén enterados)
                 'observaciones' => (new Observaciones($this->pdo))->deTurnos($turnos, $usr),
                 // los ingresos y salidas con credencial temporal de esos turnos (van aparte: no entran en los totales)
                 'temporales' => (new Temporales($this->pdo))->deTurnos($turnos, $usr)];
        // Para ahorrar datos: si la pantalla ya tiene esto mismo (su «firma»), sólo se le dice que no cambió
        $resp['firma'] = substr(md5(json_encode($resp)), 0, 16);
        $resp['pulso'] = $pulso;
        if (!$pagina && (string)($p['firma'] ?? '') === $resp['firma']) {
            return ['status' => 'success', 'sin_cambios' => true, 'firma' => $resp['firma'], 'pulso' => $pulso, 'turnos' => $claves];
        }
        return $resp;
    }

    /** Los turnos en curso según la hora del servidor: uno, o dos en el cambio de turno (el que sale y el que entra). */
    public static function turnosEnCurso(): array {
        $ahora = date('Y-m-d H:i:s', self::ahora());
        $l = [];
        foreach (['entrada', 'salida'] as $tp) { $t = self::turnoDe($tp, $ahora); if (!in_array($t, $l)) $l[] = $t; }
        usort($l, fn($a, $b) => strcmp($a[0] . $a[1], $b[0] . $b[1]));
        return $l;
    }
    /** Cuándo empieza un turno (timestamp): con quien llega media hora antes: el de día a las 06:30 y el de noche a las 18:30 de su fecha. */
    public static function inicioTurno(string $fecha, string $t): int {
        return strtotime($fecha . ' ' . self::hora(($t === 'D' ? self::CAMBIO_DIA : self::CAMBIO_NOCHE) - self::MARGEN_ENTRADA) . ':00');
    }
    /** Hasta cuándo recibe registros un turno (sus últimas salidas, 2 h después): el de día a las 21:00, el de noche a las 09:00. */
    public static function cierreTurno(string $fecha, string $t): int {
        return $t === 'D' ? strtotime($fecha . ' ' . self::hora(self::CAMBIO_NOCHE + self::MARGEN) . ':00')
                          : strtotime(date('Y-m-d', strtotime($fecha . ' 12:00:00 +1 day')) . ' ' . self::hora(self::CAMBIO_DIA + self::MARGEN) . ':00');
    }
    /** La cuenta por la que se pidió filtrar (quién registró): '' si ninguna. */
    public static function filtroUsuario(array $p): string {
        $u = strtolower(trim((string)($p['usuario'] ?? '')));
        return preg_match('/^[a-z0-9][a-z0-9._-]{0,49}$/', $u) ? $u : '';
    }
    /**
     * Cambia si cambia algo de lo que sale en la lista: los registros, incidencias y observaciones de esos días, la base
     * del personal (nombres y empresas) y los periodos omitidos. Son consultas pequeñas: se puede preguntar seguido.
     */
    private function pulso(string $f1, string $f2): string {
        $uno = function (string $sql, array $a = []): string {
            try { $st = $this->pdo->prepare($sql); $st->execute($a); return implode(',', $st->fetch(PDO::FETCH_NUM) ?: []); }
            catch (\Throwable $e) { return '-'; }
        };
        self::asegurarIncidencias($this->pdo);
        return implode('|', [
            $uno("SELECT COUNT(*), COALESCE(MAX(id), 0) FROM accesos_registros WHERE fecha BETWEEN ? AND ?", [$f1, $f2]),
            $uno("SELECT COUNT(*), COALESCE(MAX(id), 0) FROM accesos_incidencias WHERE fecha BETWEEN ? AND ?", [$f1, $f2]),
            $uno("SELECT COUNT(*), COALESCE(MAX(id), 0) FROM accesos_observaciones"),
            (new Temporales($this->pdo))->pulso($f1, $f2),
            Personal::versionActual($this->pdo),
            md5(json_encode(Omitidos::rangos($this->pdo))),
        ]);
    }

    /* ── La copia de los registros en cada equipo ─────────────────────────── */
    /** Horas hacia atrás que guarda cada equipo: alcanzan para los turnos en curso y para las 16 h de antes que deciden qué cuenta. */
    public const HORAS_COPIA = 36;
    /** Registros por respuesta (si hay más, el equipo pide el resto enseguida). */
    private const COPIA_MAX = 4000;

    /**
     * La copia de los registros para cada tableta o teléfono: la lista del turno (la misma en todos los equipos) se arma en
     * el equipo, sin preguntarle al servidor cada vez, y sin señal se sigue viendo. Manda los registros de las últimas 36 h
     * («desde_cap») que el equipo todavía no tiene (id > «desde_id»), de todas las cuentas, cada uno con el nombre y la
     * empresa de la base. Con «n» y «suma» (cuántos son hasta el último que manda y la suma de sus id) el equipo sabe si
     * se borró algo o se omitió un periodo: entonces pide todo otra vez; si cambió la base del personal («base»), el
     * servidor manda todo otra vez. Las incidencias y las observaciones de esas horas van sólo si cambiaron (inc_v, obs_v).
     * Cada registro pesa ~0.1 KB: preguntar cada 30 s cuesta poco.
     */
    public function copia(array $p, array $usr): array {
        self::asegurarTabla($this->pdo);
        self::asegurarIncidencias($this->pdo);
        $ahora = self::ahora();
        $dc = (string)($p['desde_cap'] ?? '');
        $t = preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $dc) ? strtotime($dc) : false;
        $desde = date('Y-m-d H:i:s', $t === false ? $ahora - self::HORAS_COPIA * 3600 : max($ahora - (self::HORAS_COPIA + 12) * 3600, min($t, $ahora)));
        $desdeId = max(0, (int)($p['desde_id'] ?? 0));
        $base = Personal::versionActual($this->pdo);
        if ((string)($p['base'] ?? '') !== $base) $desdeId = 0;                // otra base (nombres, empresas): todo otra vez
        $fuera = Omitidos::fuera($this->pdo);
        $cols = self::conTarjeta($this->pdo) ? 'nombre, codigo, origen' : "'' AS nombre, '' AS codigo, 'foto' AS origen";
        $st = $this->pdo->prepare("SELECT id, uid, tipo, capturado, recibido, lugar, nota, usuario, usuario_nombre, turno_fecha, turno, $cols, (foto <> '') AS con_foto
                                     FROM accesos_registros WHERE fecha >= ? AND capturado >= ? AND id > ? AND $fuera ORDER BY id LIMIT " . (self::COPIA_MAX + 1));
        $st->execute([substr($desde, 0, 10), $desde, $desdeId]);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        $mas = count($filas) > self::COPIA_MAX;
        $filas = array_slice($filas, 0, self::COPIA_MAX);
        $tope = $filas ? (int)$filas[count($filas) - 1]['id'] : $desdeId;
        // Cuántos hay hasta el último que se manda, y la suma de sus id: si al equipo no le da lo mismo, pide todo otra vez
        $st = $this->pdo->prepare("SELECT COUNT(*), COALESCE(SUM(id), 0) FROM accesos_registros WHERE fecha >= ? AND capturado >= ? AND id <= ? AND $fuera");
        $st->execute([substr($desde, 0, 10), $desde, $tope]);
        [$n, $suma] = $st->fetch(PDO::FETCH_NUM);
        // El nombre de la base (o lo leído por la cámara, si el ID no está en ella) y la empresa de cada quien
        $filas = Personal::conNombresDeBase($this->pdo, $filas);
        [$empDeId, $empresas] = Personal::empresas($this->pdo);
        $nombreEmp = array_column($empresas, 'nombre', 'clave');
        $cuentas = []; $out = [];
        foreach ($filas as $f) {
            $u = (string)$f['usuario'];
            $cuentas[$u] = (string)$f['usuario_nombre'] !== '' ? (string)$f['usuario_nombre'] : $u;
            // [id, uid, E|S, capturado, ID, cuenta, turno, lugar, nota, nombre, en la base (1|0|null), empresa, recibido, con foto, origen, nombre leído]
            $out[] = [(int)$f['id'], (string)$f['uid'], $f['tipo'] === 'salida' ? 'S' : 'E', (string)$f['capturado'], (string)$f['codigo'], $u,
                      $f['turno_fecha'] . '-' . $f['turno'], (string)$f['lugar'], (string)$f['nota'], (string)$f['nombre'],
                      array_key_exists('en_base', $f) ? ($f['en_base'] ? 1 : 0) : null,
                      $nombreEmp[Personal::empresaDeId($empDeId, (string)$f['codigo'])] ?? '', (string)$f['recibido'],
                      $f['con_foto'] ? 1 : 0, (string)$f['origen'], !empty($f['nombre_de_lectura']) ? 1 : 0];
        }
        $resp = ['status' => 'success', 'desde_cap' => $desde, 'desde_id' => $desdeId, 'tope' => $tope, 'n' => (int)$n, 'suma' => (int)$suma,
                 'mas' => $mas, 'base' => $base, 'filas' => $out, 'cuentas' => $cuentas ?: new \stdClass(), 'ahora' => date('Y-m-d H:i:s', $ahora),
                 'turno_cuenta' => self::turnoCuenta($usr)];               // el guardia sigue el turno que le ponga Administración
        // La planta que omite también lo que viene (CDU): los periodos omitidos de esas horas, para que la tableta deje de enseñar
        // lo que ella misma registró en ellos (lo recién enviado, lo que espera en su cola, «¿tiene entrada?»): ya no cuenta
        if (($om = Omitidos::paraTabletas($this->pdo, $desde)) !== null) $resp['omitidos'] = $om;
        // Las incidencias y observaciones de esas horas (de todas las cuentas), sólo si cambiaron (o cambió la base: sus nombres)
        $version = function (string $tabla) use ($desde, $fuera, $base): string {
            try {
                $st = $this->pdo->prepare("SELECT COUNT(*), COALESCE(MAX(id), 0), COALESCE(SUM(id), 0) FROM $tabla WHERE capturado >= ? AND $fuera");
                $st->execute([$desde]);
                return implode('.', $st->fetch(PDO::FETCH_NUM)) . '|' . $base;
            } catch (\Throwable $e) { return '-'; }
        };
        $incV = $version('accesos_incidencias');
        $resp['inc_v'] = $incV;
        if ((string)($p['inc_v'] ?? '') !== $incV) {
            $st = $this->pdo->prepare("SELECT * FROM accesos_incidencias WHERE fecha >= ? AND capturado >= ? AND $fuera ORDER BY capturado DESC, id DESC LIMIT 300");
            $st->execute([substr($desde, 0, 10), $desde]);
            $resp['incidencias'] = array_map(fn($f) => $this->filaIncidencia($f, $usr), Personal::conNombresDeBase($this->pdo, $st->fetchAll(PDO::FETCH_ASSOC)));
        }
        $obsV = $version('accesos_observaciones');
        $resp['obs_v'] = $obsV;
        if ((string)($p['obs_v'] ?? '') !== $obsV) {
            try { $resp['observaciones'] = (new Observaciones($this->pdo))->desde($desde, $usr); } catch (\Throwable $e) { $resp['observaciones'] = []; }
        }
        // Los ingresos y salidas con credencial temporal de esas horas, también sólo si cambiaron
        $tmp = new Temporales($this->pdo);
        $tmpV = $tmp->version($desde);
        $resp['tmp_v'] = $tmpV;
        if ((string)($p['tmp_v'] ?? '') !== $tmpV) $resp['temporales'] = $tmp->desde($desde, $usr);
        return $resp;
    }

    /** ¿Ya llegaron al servidor? (la pantalla pregunta por lo que tiene en cola) */
    public function existen(array $uids): array {
        self::asegurarTabla($this->pdo);
        $uids = array_values(array_filter(array_slice($uids, 0, 500), fn($u) => is_string($u) && preg_match('/^[A-Za-z0-9-]{8,64}$/', $u)));
        if (!$uids) return ['status' => 'success', 'existen' => []];
        $marcas = implode(',', array_fill(0, count($uids), '?'));
        $st = $this->pdo->prepare("SELECT uid, id FROM accesos_registros WHERE uid IN ($marcas)");
        $st->execute($uids);
        $r = $st->fetchAll(PDO::FETCH_KEY_PAIR);
        // Las incidencias van por la misma cola del teléfono
        self::asegurarIncidencias($this->pdo);
        $st = $this->pdo->prepare("SELECT uid, id FROM accesos_incidencias WHERE uid IN ($marcas)");
        $st->execute($uids);
        $r += $st->fetchAll(PDO::FETCH_KEY_PAIR);
        // Y los permisos que agrega el guardia (resguardo de herramienta, celular…)
        Personal::asegurarTablas($this->pdo);
        $st = $this->pdo->prepare("SELECT uid, id FROM personal_permisos WHERE uid IN ($marcas)");
        $st->execute($uids);
        $r += $st->fetchAll(PDO::FETCH_KEY_PAIR);
        // Y las observaciones (botón OBSERVACIÓN) con sus revisiones a la salida
        $r += (new Observaciones($this->pdo))->existen($uids);
        // Y los ingresos y salidas con credencial temporal
        $r += (new Temporales($this->pdo))->existen($uids);
        // Y las fotografías de las personas (la primera vez que pasan su credencial)
        Personas::asegurar($this->pdo);
        $st = $this->pdo->prepare("SELECT uid, id FROM personal_fotos WHERE uid IN ($marcas)");
        $st->execute($uids);
        $r += $st->fetchAll(PDO::FETCH_KEY_PAIR);
        return ['status' => 'success', 'existen' => $r ?: (object)[]];
    }

    /** Puntos de control usados en los últimos 60 días (para elegir rápido) */
    public function lugares(): array {
        self::asegurarTabla($this->pdo);
        $st = $this->pdo->prepare(
            "SELECT lugar FROM accesos_registros WHERE fecha >= ? GROUP BY lugar ORDER BY MAX(capturado) DESC LIMIT 20"
        );
        $st->execute([date('Y-m-d', strtotime('-60 days'))]);
        return ['status' => 'success', 'lugares' => array_values(array_unique(array_merge(self::PUNTOS, $st->fetchAll(PDO::FETCH_COLUMN))))];
    }

    public function eliminar(int $id, array $usr): array {
        self::asegurarTabla($this->pdo);
        $st = $this->pdo->prepare("SELECT * FROM accesos_registros WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'success', 'message' => 'El registro ya no existía.'];
        $esAdmin = ($usr['rol'] ?? '') === 'ADMIN';
        if (!$esAdmin && !($f['usuario'] === ($usr['usuario'] ?? null) && self::reciente((string)$f['recibido']))) {
            return ['status' => 'error', 'message' => 'Sólo quien lo registró (en las primeras ' . self::HORAS_PARA_BORRAR . ' horas) o Administración puede eliminarlo.'];
        }
        foreach (['foto', 'foto_mini'] as $c) {
            if ($f[$c] !== '' && strpos($f[$c], '..') === false) @unlink(self::carpeta() . $f[$c]);
        }
        $this->pdo->prepare("DELETE FROM accesos_registros WHERE id = ?")->execute([$id]);
        Personal::borrarLectura($this->pdo, 'R', (string)$f['uid']);
        return ['status' => 'success', 'message' => 'Registro eliminado.'];
    }

    /* ── Fotos de credenciales de antes ──────────────────────────────────
       Las fotos de las credenciales ya sólo se guardan en los teléfonos. Lo que se subió antes de esa regla (fotos de
       registros e incidencias, y los PDF de fotos que se generaron con ellas) sigue en el servidor hasta que
       Administración lo borre de aquí. Los registros no se tocan: sólo se quitan sus fotos. Los pases de los permisos no
       son fotos de credenciales y se quedan. */
    private static function pdfsDeFotos(): array {
        return array_values(array_filter(glob(self::carpeta() . 'pdf/ACCESOS_*.pdf') ?: [], fn($f) => (bool)preg_match('/_(ambos|entrada|salida)_p\d+_\d+\.pdf$/', $f)));
    }
    public function fotosEnServidor(array $usr): array {
        if (!self::esGestor($usr)) return ['status' => 'error', 'message' => 'Sólo Administración consulta las fotos guardadas.'];
        self::asegurarTabla($this->pdo); self::asegurarIncidencias($this->pdo);
        $reg = (int)$this->pdo->query("SELECT COUNT(*) FROM accesos_registros WHERE foto <> '' OR foto_mini <> ''")->fetchColumn();
        // (la foto de una incidencia del supervisor es la evidencia que tomó él, no la de una credencial: no cuenta aquí ni se borra)
        $inc = (int)$this->pdo->query("SELECT COUNT(*) FROM accesos_incidencias WHERE (foto <> '' OR foto_mini <> '') AND origen <> '" . IncidenciasSupervisor::ORIGEN . "'")->fetchColumn();
        $pdf = count(self::pdfsDeFotos());
        // Los registros de antes que eran sólo la foto (sin ID): al borrarla ya no se sabrá de quién eran (se avisa)
        $sinId = self::conTarjeta($this->pdo) ? (int)$this->pdo->query("SELECT COUNT(*) FROM accesos_registros WHERE (foto <> '' OR foto_mini <> '') AND codigo = ''")->fetchColumn() : $reg;
        $sueltas = $reg + $inc === 0 ? self::archivosEn(self::carpeta() . 'fotos') : 0;     // archivos sin registro
        return ['status' => 'success', 'registros' => $reg, 'incidencias' => $inc, 'pdf' => $pdf, 'sin_id' => $sinId, 'sueltas' => $sueltas,
                'total' => $reg + $inc + $pdf + $sueltas, 'puede_borrar' => ($usr['rol'] ?? '') === 'ADMIN'];
    }
    private static function archivosEn(string $dir): int {
        if (!is_dir($dir)) return 0;
        $n = 0;
        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS)) as $f) if ($f->isFile()) $n++;
        return $n;
    }
    public function borrarFotosDelServidor(array $p, array $usr): array {
        if (($usr['rol'] ?? '') !== 'ADMIN') return ['status' => 'error', 'message' => 'Sólo Administración AVBA borra las fotos del servidor.'];
        if (empty($p['confirmar'])) return ['status' => 'error', 'message' => 'Falta confirmar que se borran las fotos.'];
        self::asegurarTabla($this->pdo); self::asegurarIncidencias($this->pdo);
        if (function_exists('set_time_limit')) @set_time_limit(300);          // pueden ser miles de fotos
        $base = self::carpeta(); $borradas = 0;
        foreach (['accesos_registros', 'accesos_incidencias'] as $tabla) {
            // (las fotos de las incidencias del supervisor son la evidencia que tomó él, no fotos de credenciales: se quedan)
            $cond = "(foto <> '' OR foto_mini <> '')" . ($tabla === 'accesos_incidencias' ? " AND origen <> '" . IncidenciasSupervisor::ORIGEN . "'" : '');
            $st = $this->pdo->query("SELECT foto, foto_mini FROM $tabla WHERE $cond");
            while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
                foreach (['foto', 'foto_mini'] as $c) {
                    $r = (string)$f[$c];
                    // sólo dentro de la carpeta de fotos de credenciales (nunca los pases de los permisos ni otra ruta)
                    if ($r !== '' && strpos($r, '..') === false && strncmp($r, 'fotos/', 6) === 0 && is_file($base . $r)) @unlink($base . $r);
                }
                $borradas++;
            }
            $st->closeCursor();
            $this->pdo->exec("UPDATE $tabla SET foto = '', foto_mini = '' WHERE $cond");
        }
        // Lo que haya quedado suelto en la carpeta de fotos de credenciales, las copias temporales que usan los PDF de fotos
        // (tmp/) y los PDF de fotos ya generados
        $sueltas = 0;
        foreach (['fotos', 'tmp'] as $sub) {
            if (!is_dir($base . $sub)) continue;
            $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($base . $sub, \FilesystemIterator::SKIP_DOTS), \RecursiveIteratorIterator::CHILD_FIRST);
            foreach ($it as $f) { if ($f->isFile()) { if (@unlink($f->getPathname())) $sueltas++; } else @rmdir($f->getPathname()); }
        }
        $pdf = 0;
        foreach (self::pdfsDeFotos() as $f) if (@unlink($f)) $pdf++;
        error_log('[ControlAccesos] ' . ($usr['usuario'] ?? '?') . " borró del servidor las fotos de credenciales: $borradas registros, $pdf PDF");
        return ['status' => 'success', 'registros' => $borradas, 'pdf' => $pdf,
                'message' => 'Se borraron del servidor las fotos de credenciales de ' . $borradas . ($borradas === 1 ? ' registro' : ' registros')
                             . ($pdf ? ' y ' . $pdf . ' PDF de fotos' : '') . '. Los registros (ID, nombre y hora) siguen igual.'];
    }

    /** Ruta en disco de la foto de un registro (para descargar.php) */
    public function rutaFoto(int $id, bool $mini, ?array $usr = null): ?string {
        self::asegurarTabla($this->pdo);
        $st = $this->pdo->prepare("SELECT foto, foto_mini, usuario FROM accesos_registros WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return null;
        if (self::esCaseta($usr) && $f['usuario'] !== ($usr['usuario'] ?? null)) return null;   // sólo las suyas
        $rel = ($mini && $f['foto_mini'] !== '') ? $f['foto_mini'] : $f['foto'];
        if ($rel === '' || strpos($rel, '..') !== false) return null;
        $abs = self::carpeta() . $rel;
        return is_file($abs) ? $abs : null;
    }

    /* ── Incidencias ─────────────────────────────────────────────────────────
       El botón INCIDENCIA de la caseta: el guardia lee la credencial (como en
       una entrada) y reporta qué pasó con esa persona. Van en su propia tabla
       para no mover los contadores, «En planta» ni los PDF de entradas y
       salidas. Llegan por la misma cola del teléfono (también sin señal) y con
       la foto de la credencial como evidencia. */
    public const INCIDENCIAS = [
        'ALCOHOLIMETRO' => 'Alcoholímetro positivo',
        'CONDUCTA'      => 'Mala conducta',
        'PERSONA'       => 'Problema con la persona',
        // Pedido del usuario: «un apartado de ingreso de teléfono sin permiso» (un tipo de incidencia; el PDF de incidencias lo trae aparte)
        'TELEFONO'      => 'Ingreso de teléfono sin permiso',
        'OTRO'          => 'Otro',
        'VETADO'        => 'Intentó entrar estando vetado',   // lo anota la caseta sola (Personas: vetos), no es un botón
    ];
    /**
     * El intento de entrar de quien no tiene el IMSS o el SUA (la RUTA CRÍTICA, sólo la planta con la regla: CDU; api/Requisitos.php).
     * Lo anota la caseta sola, como el de un vetado; no es un botón. Va aparte de INCIDENCIAS para que en ATC nada cambie (el tablero
     * enseña cada tipo de INCIDENCIAS aunque no haya ninguna). No pinta a la persona en amarillo (Personas: listaInc): cuando el
     * cliente le ponga su IMSS, el intento de antes no debe seguir avisando.
     */
    public const INC_RUTA = 'RUTA_CRITICA';
    public const NOMBRE_INC_RUTA = 'Intentó entrar sin IMSS o SUA (ruta crítica)';
    /** (CDU) El intento de entrar de quien trae «ACCESO DENEGADO: <motivo>» en la base de ingreso (Requisitos::accesoDenegado). Como el de
     *  la ruta crítica: lo anota la caseta sola, va aparte de INCIDENCIAS (ATC no cambia) y no pinta a la persona en amarillo ni en morado. */
    public const INC_DENEGADO = 'DENEGADO';
    public const NOMBRE_INC_DENEGADO = 'Intentó entrar con acceso denegado en la base';
    /** El nombre de un tipo de incidencia: los de la caseta y los del supervisor («S_EPP» → «Mal uso del EPP»: su regla) */
    public static function nombreIncidencia(string $tipo): string {
        // (TMZ) con el control documental, el intento también es por sus documentos (lo que faltaba viene en el detalle)
        if ($tipo === self::INC_RUTA) return Planta::documental() ? 'Intentó entrar sin sus documentos al día' : self::NOMBRE_INC_RUTA;
        if ($tipo === self::INC_DENEGADO) return self::NOMBRE_INC_DENEGADO;
        if ($tipo === Descansos::INC) return Descansos::NOMBRE_INC;          // (ATC) el intento de entrar en su día de descanso
        return self::INCIDENCIAS[$tipo] ?? (IncidenciasSupervisor::nombre($tipo) ?: $tipo);
    }

    public static function asegurarIncidencias(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_incidencias (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               tipo           VARCHAR(20)  NOT NULL,
               detalle        VARCHAR(500) NOT NULL DEFAULT '',
               fecha          DATE         NOT NULL,
               capturado      DATETIME     NOT NULL,
               recibido       DATETIME     NOT NULL,
               turno_fecha    DATE         NOT NULL,
               turno          CHAR(1)      NOT NULL,
               lugar          VARCHAR(120) NOT NULL DEFAULT '',
               codigo         VARCHAR(32)  NOT NULL DEFAULT '',
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               origen         VARCHAR(12)  NOT NULL DEFAULT 'tarjeta',
               foto           VARCHAR(255) NOT NULL DEFAULT '',
               foto_mini      VARCHAR(255) NOT NULL DEFAULT '',
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               KEY idx_turno (turno_fecha, turno),
               KEY idx_codigo (codigo),
               KEY idx_fecha (fecha)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /** El turno del reloj (día 07:00–19:00, noche 19:00–07:00), sin margen: el de una incidencia de quien no tiene turno en su cuenta. */
    public static function turnoReloj(string $capturado): array {
        $d = substr($capturado, 0, 10);
        $m = (int)substr($capturado, 11, 2) * 60 + (int)substr($capturado, 14, 2);
        if ($m >= self::CAMBIO_DIA && $m < self::CAMBIO_NOCHE) return [$d, 'D'];
        if ($m >= self::CAMBIO_NOCHE) return [$d, 'N'];
        return [date('Y-m-d', strtotime($d . ' 12:00:00 -1 day')), 'N'];
    }

    public function registrarIncidencia(array $p, array $archivo, array $usr): array {
        self::asegurarIncidencias($this->pdo);
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return ['status' => 'error', 'message' => 'Incidencia sin identificador.'];
        $ya = $this->pdo->prepare("SELECT id FROM accesos_incidencias WHERE uid = ?");
        $ya->execute([$uid]);
        if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];

        $tipo = strtoupper(trim((string)($p['incidencia'] ?? '')));
        if (!isset(self::INCIDENCIAS[$tipo]) && !($tipo === self::INC_RUTA && (Requisitos::rutaCritica() || Planta::documental())) && !($tipo === Descansos::INC && Descansos::disponible())
            && !($tipo === self::INC_DENEGADO && Requisitos::accesoDenegado())) {
            return ['status' => 'error', 'message' => 'Elige qué tipo de incidencia es.'];
        }
        $detalle = mb_substr(trim((string)preg_replace('/[\x00-\x09\x0B-\x1F\x7F]/u', ' ', (string)($p['detalle'] ?? ''))), 0, 500);
        if ($tipo === 'OTRO' && $detalle === '') return ['status' => 'error', 'message' => 'Describe qué pasó.'];
        $codigo = strtoupper(substr((string)preg_replace('/[^0-9A-Za-z-]/', '', (string)($p['codigo'] ?? '')), 0, 32));
        $persona = mb_substr(textoEstandar($p['persona'] ?? ''), 0, 150);
        $origen = $codigo === '' ? 'sin_id' : ((string)($p['origen'] ?? '') === 'manual' ? 'manual' : 'tarjeta');
        // Con ID: el nombre es el de la base; si el ID no está en ella, se queda el que el guardia dejó escrito en la ventana.
        // El ID NO se cambia aquí: el guardia lo vio en la ventana (ya validado por su teléfono) y lo aceptó; una incidencia
        // no puede acabar a nombre de alguien que él no vio. Lo que leyó la cámara queda como evidencia, con la sugerencia.
        $val = null; $leido = '';
        if ($codigo !== '') {
            [$sug, $leido] = $this->validarLeido($p, $codigo, $origen === 'manual');
            $val = Personal::validarLectura($this->pdo, $codigo, '', true);                 // el ID tal como llegó
            if (self::claveId((string)$sug['codigo']) !== self::claveId($codigo)) $val['sugerido'] = Personal::idMostrado((string)$sug['clave']);
            elseif ($origen !== 'manual') { $val['resultado'] = $sug['resultado']; $val['motivo'] = $sug['motivo']; $val['sugerido'] = $sug['sugerido']; }
            if (($cl = Personal::limpiarId($p['codigo_leido'] ?? '')) !== '') $val['codigo_leido'] = $cl;
            if ($val['en_base']) $persona = mb_substr((string)$val['nombre'], 0, 150);
        }
        // La foto de la credencial tampoco se guarda en el servidor (se queda en el teléfono): hace falta su ID o su nombre
        if ($codigo === '' && $persona === '') {
            return ['status' => 'error', 'message' => 'Falta saber quién es: lee su credencial, escribe su ID o su nombre.'];
        }
        $eq = $this->equipoDeCaseta($p, $usr);
        if (!$eq['ok']) return $eq['error'];

        $cap = self::horaCapturada($p['capturado'] ?? '');
        $fecha = substr($cap, 0, 10);
        $foto = ''; $mini = '';                       // sin foto en el servidor
        [$tf, $t] = ($tg = self::turnoCuenta($usr)) !== '' ? self::turnoDeGuardia($tg, $cap) : self::turnoReloj($cap);
        try {
            $this->pdo->prepare(
                "INSERT INTO accesos_incidencias (uid, tipo, detalle, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, nombre, origen, foto, foto_mini, usuario, usuario_nombre)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$uid, $tipo, $detalle, $fecha, $cap, date('Y-m-d H:i:s'), $tf, $t,
                        mb_substr($eq['punto'] ?: (textoEstandar($p['lugar'] ?? '') ?: 'SIN PUNTO DE CONTROL'), 0, 120),
                        $codigo, $persona, $origen, $foto, $mini,
                        mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150)]);
        } catch (\PDOException $e) {
            $ya->execute([$uid]);
            if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
            throw $e;
        }
        $id = (int)$this->pdo->lastInsertId();
        if ($val) Personal::guardarLectura($this->pdo, 'I', $uid, $val, $leido, $cap, (string)($usr['usuario'] ?? ''));
        return ['status' => 'success', 'id' => $id, 'codigo' => $codigo, 'persona' => $persona, 'validacion' => $val['resultado'] ?? '',
                'message' => 'Incidencia registrada: ' . self::nombreIncidencia($tipo) . ($persona !== '' ? ' · ' . $persona : ($codigo !== '' ? ' · ID ' . $codigo : '')) . '.'];
    }

    /** Una incidencia como la ve la pantalla */
    private function filaIncidencia(array $f, ?array $usr): array {
        $esAdmin = ($usr['rol'] ?? '') === 'ADMIN';
        return [
            'id' => (int)$f['id'], 'uid' => $f['uid'], 'tipo' => $f['tipo'],
            // (LAL) la de quien sí entró (entroSinPoder) es del tipo de un intento, pero «Intentó entrar…» diría lo contrario
            'tipo_nombre' => str_starts_with((string)$f['detalle'], self::ENTRO_SIN_PODER) ? 'Entró cuando ya no podía' : self::nombreIncidencia((string)$f['tipo']),
            'supervisor' => (string)($f['origen'] ?? '') === IncidenciasSupervisor::ORIGEN,   // la levantó el supervisor (CDU)
            'detalle' => (string)$f['detalle'], 'capturado' => $f['capturado'], 'hora' => substr((string)$f['capturado'], 11, 8),
            'recibido' => (string)$f['recibido'],                // cuándo llegó al sistema (una de un turno anterior se anotó después)
            'turno' => $f['turno_fecha'] . '-' . $f['turno'], 'lugar' => $f['lugar'], 'codigo' => (string)$f['codigo'],
            'persona' => (string)$f['nombre'], 'en_base' => $f['en_base'] ?? null, 'origen' => (string)$f['origen'], 'con_foto' => (string)$f['foto'] !== '',
            'leido' => !empty($f['nombre_de_lectura']),          // el nombre es sólo lo que leyó la cámara (no lo escribió el guardia)
            'usuario' => $f['usuario'], 'nombre' => $f['usuario_nombre'] ?: $f['usuario'],
            'puede_borrar' => $esAdmin || self::quitaCualquierIncidencia($usr)
                              || ($f['usuario'] === ($usr['usuario'] ?? null) && self::reciente((string)$f['recibido'])),
        ];
    }

    /** Con la regla incidenciasEliminables (CDU): el guardia y el administrador de la planta quitan cualquier incidencia, de
     *  cualquier cuenta y de cualquier día (también las del supervisor). Administración AVBA, en todas las plantas. */
    private static function quitaCualquierIncidencia(?array $usr): bool {
        return self::incidenciasEliminables() && in_array($usr['rol'] ?? '', ['ACCESOS', 'PLANTA'], true);
    }

    /** Cada incidencia que se quita (con la regla incidenciasEliminables: CDU), con quién la quitó y cuándo: así Administración ve
     *  en «Buscar persona» lo que se quitó (nace completa; en ATC no se crea). */
    public static function asegurarIncQuitadas(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_incidencias_quitadas (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               inc_id         INT          NOT NULL,
               uid            VARCHAR(64)  NOT NULL DEFAULT '',
               tipo           VARCHAR(20)  NOT NULL DEFAULT '',
               detalle        VARCHAR(500) NOT NULL DEFAULT '',
               capturado      DATETIME     NULL,
               recibido       DATETIME     NULL,
               lugar          VARCHAR(120) NOT NULL DEFAULT '',
               codigo         VARCHAR(32)  NOT NULL DEFAULT '',
               clave          VARCHAR(32)  NOT NULL DEFAULT '',
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               origen         VARCHAR(12)  NOT NULL DEFAULT '',
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               con_foto       TINYINT      NOT NULL DEFAULT 0,
               quitado        DATETIME     NOT NULL,
               quitado_por    VARCHAR(50)  NOT NULL DEFAULT '',
               quitado_nombre VARCHAR(150) NOT NULL DEFAULT '',
               quitado_rol    VARCHAR(20)  NOT NULL DEFAULT '',
               KEY idx_clave (clave),
               KEY idx_quitado (quitado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /** Las incidencias que se le quitaron a una persona (ACCESOS_PERSONA, sólo para Administración AVBA y la planta, con la regla) */
    public function incidenciasQuitadas(string $clave, int $dias): array {
        self::asegurarIncQuitadas($this->pdo);
        $st = $this->pdo->prepare("SELECT * FROM accesos_incidencias_quitadas WHERE clave = ? AND quitado >= ? ORDER BY quitado DESC, id DESC LIMIT 50");
        $st->execute([$clave, date('Y-m-d H:i:s', self::ahora() - $dias * 86400)]);
        return array_map(fn($f) => [
            'tipo' => (string)$f['tipo'], 'tipo_nombre' => self::nombreIncidencia((string)$f['tipo']),
            'supervisor' => (string)$f['origen'] === IncidenciasSupervisor::ORIGEN,
            'detalle' => (string)$f['detalle'], 'capturado' => (string)$f['capturado'], 'lugar' => (string)$f['lugar'],
            'nombre' => (string)($f['usuario_nombre'] ?: $f['usuario']),
            'quitado' => (string)$f['quitado'], 'quitado_por' => (string)($f['quitado_nombre'] ?: $f['quitado_por']), 'quitado_rol' => (string)$f['quitado_rol'],
        ], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    /** Incidencias de los turnos que muestra la pantalla (de todas las cuentas) */
    private function incidenciasDeTurnos(array $turnos, string $lugar, array $usr): array {
        self::asegurarIncidencias($this->pdo);
        $condT = implode(' OR ', array_fill(0, count($turnos), '(turno_fecha = ? AND turno = ?)'));
        $args = array_merge(...array_map(fn($t) => [$t[0], $t[1]], $turnos));
        // Las de todos (también en la caseta: todos los guardias ven lo mismo); cada una dice quién la reportó
        $sql = "SELECT * FROM accesos_incidencias WHERE ($condT) AND " . Omitidos::fuera($this->pdo);
        if ($lugar !== '') { $sql .= " AND lugar = ?"; $args[] = $lugar; }
        $st = $this->pdo->prepare($sql . " ORDER BY capturado DESC, id DESC LIMIT 200");
        $st->execute($args);
        return array_map(fn($f) => $this->filaIncidencia($f, $usr), Personal::conNombresDeBase($this->pdo, $st->fetchAll(PDO::FETCH_ASSOC)));
    }

    /**
     * Unas incidencias por su id, como las ve la pantalla y con la empresa de la base (para mandarlas por correo: api/Correo.php):
     * de la más reciente a la más antigua, sin las de un periodo omitido y, con $desde, sólo las capturadas desde esa hora.
     */
    public function incidenciasPorIds(array $ids, array $usr, ?string $desde = null): array {
        self::asegurarIncidencias($this->pdo);
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids))));
        if (!$ids) return [];
        $sql = "SELECT * FROM accesos_incidencias WHERE id IN (" . implode(',', array_fill(0, count($ids), '?')) . ") AND " . Omitidos::fuera($this->pdo);
        $args = $ids;
        if ($desde !== null) { $sql .= " AND capturado >= ?"; $args[] = $desde; }
        $st = $this->pdo->prepare($sql . " ORDER BY capturado DESC, id DESC");
        $st->execute($args);
        return array_map(fn($f) => $this->filaIncidencia($f, $usr) + ['empresa' => (string)($f['empresa'] ?? '')],
                         Personal::conNombresDeBase($this->pdo, $st->fetchAll(PDO::FETCH_ASSOC), 'codigo', 'nombre', ['empresa' => 'empresa']));
    }

    public function eliminarIncidencia(int $id, array $usr): array {
        self::asegurarIncidencias($this->pdo);
        $st = $this->pdo->prepare("SELECT * FROM accesos_incidencias WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'success', 'message' => 'La incidencia ya no existía.'];
        if (!$this->filaIncidencia($f, $usr)['puede_borrar']) {
            return ['status' => 'error', 'message' => self::incidenciasEliminables()
                ? 'Sólo la caseta, el administrador de la planta o Administración AVBA pueden quitarla.'
                : 'Sólo quien la registró (en las primeras ' . self::HORAS_PARA_BORRAR . ' horas) o Administración puede eliminarla.'];
        }
        // CDU (regla incidenciasEliminables): queda anotado qué se quitó y quién lo quitó (la foto sí se borra)
        if (self::incidenciasEliminables()) {
            self::asegurarIncQuitadas($this->pdo);
            $this->pdo->prepare(
                "INSERT INTO accesos_incidencias_quitadas (inc_id, uid, tipo, detalle, capturado, recibido, lugar, codigo, clave, nombre, origen,
                                                           usuario, usuario_nombre, con_foto, quitado, quitado_por, quitado_nombre, quitado_rol)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([(int)$f['id'], (string)$f['uid'], (string)$f['tipo'], (string)$f['detalle'], $f['capturado'], $f['recibido'],
                        (string)$f['lugar'], (string)$f['codigo'], (string)$f['codigo'] !== '' ? self::claveId((string)$f['codigo']) : '',
                        (string)$f['nombre'], (string)$f['origen'], (string)$f['usuario'], (string)$f['usuario_nombre'],
                        (string)$f['foto'] !== '' ? 1 : 0, date('Y-m-d H:i:s', self::ahora()),
                        mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150),
                        mb_substr((string)($usr['rol'] ?? ''), 0, 20)]);
        }
        foreach (['foto', 'foto_mini'] as $c) {
            if ($f[$c] !== '' && strpos($f[$c], '..') === false) @unlink(self::carpeta() . $f[$c]);
        }
        $this->pdo->prepare("DELETE FROM accesos_incidencias WHERE id = ?")->execute([$id]);
        Personal::borrarLectura($this->pdo, 'I', (string)$f['uid']);
        return ['status' => 'success', 'message' => 'Incidencia eliminada.'];
    }

    /** Ruta en disco de la foto de una incidencia (para descargar.php) */
    public function rutaFotoIncidencia(int $id, bool $mini, ?array $usr = null): ?string {
        self::asegurarIncidencias($this->pdo);
        $st = $this->pdo->prepare("SELECT foto, foto_mini, usuario, origen FROM accesos_incidencias WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return null;
        // La caseta: sólo las suyas y la evidencia que tomó un supervisor (no es la foto de una credencial)
        if (self::esCaseta($usr) && $f['usuario'] !== ($usr['usuario'] ?? null) && $f['origen'] !== IncidenciasSupervisor::ORIGEN) return null;
        $rel = ($mini && $f['foto_mini'] !== '') ? $f['foto_mini'] : $f['foto'];
        if ($rel === '' || strpos($rel, '..') !== false) return null;
        $abs = self::carpeta() . $rel;
        return is_file($abs) ? $abs : null;
    }

    /* ── PDF del turno ────────────────────────────────────────────────────── */
    public static function rutaPdf(string $archivo): ?string {
        if (!preg_match('/^ACCESOS_\d{4}-\d{2}-\d{2}(-[DN])?_[A-Z0-9-]+_(ambos|entrada|salida|datos)(_p\d+)?_\d+\.pdf$/', $archivo)) return null;
        $abs = self::carpeta() . 'pdf/' . $archivo;
        return is_file($abs) ? $abs : null;
    }

    private static function fechaLarga(string $f): string {
        $t = strtotime($f);
        return self::DIAS[(int)date('w', $t)] . ' ' . (int)date('j', $t) . ' de ' . self::MESES[(int)date('n', $t)] . ' de ' . date('Y', $t);
    }
    private static function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

    /**
     * Fotos por PDF. Con 150 (unas 38 hojas y 12 a 15 MB) cada parte queda
     * dentro de lo que Claude analiza de un archivo (100 hojas, 30 MB) y el
     * servidor la arma sin pasar su tiempo límite. Un día de planta con miles
     * de registros sale en varias partes.
     */
    public const FOTOS_POR_PDF = 150;

    public function generarPdf(array $p, array $usr): array {
        if (self::esCaseta($usr)) return ['status' => 'error', 'message' => 'Esta cuenta sólo registra entradas y salidas.'];
        $tk = self::claveTurno($p['turno'] ?? '');
        if (!$tk) return ['status' => 'error', 'message' => 'Elige el turno.'];
        [$fecha, $t] = $tk;
        $lugar = textoEstandar($p['lugar'] ?? '');
        $incluir = in_array($p['incluir'] ?? '', ['entrada', 'salida'], true) ? $p['incluir'] : 'ambos';
        // Las tarjetas leídas en el teléfono no traen foto: van en el PDF de datos
        $filas = array_values(array_filter($this->registrosDelTurno($fecha, $t, $lugar), fn($f) => $f['foto'] !== ''));
        $totEnt = count(array_filter($filas, fn($f) => $f['tipo'] === 'entrada'));
        $totSal = count($filas) - $totEnt;
        if ($incluir !== 'ambos') $filas = array_values(array_filter($filas, fn($f) => $f['tipo'] === $incluir));
        if (!$filas) return ['status' => 'error', 'message' => 'No hay fotos de ese turno para incluir en el PDF. Los registros con tarjeta están en el PDF de datos.'];

        // Primero todas las entradas y luego las salidas, en partes de FOTOS_POR_PDF
        usort($filas, fn($a, $b) => [$a['tipo'] === 'salida', $a['capturado'], $a['id']] <=> [$b['tipo'] === 'salida', $b['capturado'], $b['id']]);
        $partes = (int)ceil(count($filas) / self::FOTOS_POR_PDF);
        $parte = max(1, min($partes, (int)($p['parte'] ?? 1)));
        $trozo = array_slice($filas, ($parte - 1) * self::FOTOS_POR_PDF, self::FOTOS_POR_PDF);

        if (!class_exists('Mpdf\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (!is_file($autoload)) return ['status' => 'error', 'message' => 'No está instalado el generador de PDF.'];
            require_once $autoload;
        }
        if (function_exists('set_time_limit')) @set_time_limit(240);
        self::protegerCarpeta();
        $tmp = self::carpeta() . 'tmp/' . bin2hex(random_bytes(6)) . '/';
        @mkdir($tmp, 0755, true);
        @mkdir(self::carpeta() . 'pdf', 0755, true);

        try {
            $ent = array_values(array_filter($trozo, fn($f) => $f['tipo'] === 'entrada'));
            $sal = array_values(array_filter($trozo, fn($f) => $f['tipo'] === 'salida'));
            $info = ['parte' => $parte, 'partes' => $partes, 'tot_ent' => $totEnt, 'tot_sal' => $totSal, 'turno' => $t];
            $html = $this->htmlPdf($fecha, $lugar, $incluir, $ent, $sal, $usr, $tmp, $info);

            $mpdf = new \Mpdf\Mpdf([
                'mode' => 'utf-8', 'format' => 'A4', 'orientation' => 'P',
                'margin_top' => 10, 'margin_bottom' => 14, 'margin_left' => 10, 'margin_right' => 10,
                'margin_header' => 0, 'margin_footer' => 6,
                // Una pareja de fotos que no cabe pasa completa a la hoja
                // siguiente, en vez de encogerse.
                'shrink_tables_to_fit' => 0,
            ]);
            $nomT = ($t === 'D' ? 'turno de día' : 'turno de noche') . ' ' . date('d/m/Y', strtotime($fecha));
            $mpdf->SetTitle('Control de accesos ' . $nomT . ($lugar !== '' ? ' - ' . $lugar : '') . ($partes > 1 ? " - parte $parte de $partes" : ''));
            $mpdf->SetAuthor('AVBA Control de Accesos');
            $mpdf->SetFooter('Control de accesos · ' . $nomT . ($partes > 1 ? " · parte $parte de $partes" : '') . '||Página {PAGENO} de {nbpg}');
            $mpdf->WriteHTML($html);

            $slug = $lugar === '' ? 'TODOS' : trim(preg_replace('/[^A-Z0-9]+/', '-', $lugar), '-');
            $slug = substr($slug !== '' ? $slug : 'PUNTO', 0, 40);
            $archivo = "ACCESOS_{$fecha}-{$t}_{$slug}_{$incluir}_p{$parte}_" . time() . '.pdf';
            $mpdf->Output(self::carpeta() . 'pdf/' . $archivo, 'F');
            $paginas = (int)$mpdf->page;
        } finally {
            foreach (glob($tmp . '*') ?: [] as $f) @unlink($f);
            @rmdir($tmp);
        }
        $bytes = (int)@filesize(self::carpeta() . 'pdf/' . $archivo);
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=accesos_pdf&f=' . rawurlencode($archivo),
                'paginas' => $paginas, 'bytes' => $bytes, 'entradas' => count($ent), 'salidas' => count($sal),
                'parte' => $parte, 'partes' => $partes, 'total' => count($filas)];
    }

    /* ── PDF de datos: nombre, código, hora de entrada y de salida ─────────
       Junta cada ENTRADA con la siguiente SALIDA del mismo código, en orden de
       hora. Una entrada sin salida (o una salida sin entrada) queda en su
       propio renglón, marcada. Los registros con foto y sin código no se
       pueden juntar: sólo se cuentan (están en el PDF con fotos). */
    /* ── El ID de la credencial: la llave de cada persona ─────────────────────
       El número de su QR es único para cada persona. Se compara sin los
       ceros de la izquierda: «00287» (leído de la credencial) y «287» (escrito a
       mano) son la misma persona. */
    public static function claveId(string $c): string {
        $c = strtoupper(trim($c));
        if ($c !== '' && ctype_digit($c)) { $c = ltrim($c, '0'); return $c === '' ? '0' : $c; }
        return $c;
    }

    /** El nombre más leído. Una lectura parcial («JUAN CARLOS», sin el segundo renglón) cuenta a favor del
     *  nombre completo que empieza igual («JUAN CARLOS PEREZ LOPEZ»); en empate gana el más completo y luego
     *  el primero leído. */
    public static function nombreMasLeido(array $nombres): string {
        $cuenta = []; $primero = [];
        foreach (array_values($nombres) as $i => $n) {
            $n = trim((string)$n);
            if ($n === '') continue;
            $cuenta[$n] = ($cuenta[$n] ?? 0) + 1;
            if (!isset($primero[$n])) $primero[$n] = $i;
        }
        $mejor = ''; $veces = 0; $orden = PHP_INT_MAX;
        foreach ($cuenta as $n => $c) {
            $n = (string)$n;
            foreach ($cuenta as $m => $cm) if (str_starts_with($n, (string)$m . ' ')) $c += $cm;
            if ($c > $veces || ($c === $veces && (strlen($n) > strlen($mejor) || (strlen($n) === strlen($mejor) && $primero[$n] < $orden)))) {
                $mejor = $n; $veces = $c; $orden = $primero[$n];
            }
        }
        return $mejor;
    }

    /** Cómo se muestra el ID: la forma más leída (con sus ceros, «00287»); en empate, la más larga. */
    public static function idMostrado(array $codigos): string {
        $cuenta = [];
        foreach ($codigos as $c) { $c = (string)$c; if ($c !== '') $cuenta[$c] = ($cuenta[$c] ?? 0) + 1; }
        $mejor = ''; $v = 0;
        foreach ($cuenta as $c => $n) { $c = (string)$c; if ($n > $v || ($n === $v && strlen($c) > strlen($mejor))) { $mejor = $c; $v = $n; } }
        return $mejor;
    }

    /** Junta la entrada y la salida de cada persona (por su ID), en orden. */
    /**
     * Qué lecturas cuentan (la misma regla en la lista del turno, el tablero y sus reportes), por ID y en
     * orden de hora, con las lecturas de todas las casetas:
     *  - Varias ENTRADAS seguidas sin salida (lo regresaron sin pasar su salida): sólo cuenta la última;
     *    las anteriores son «repetida». Si entre una y otra pasó el reinicio de las 06:30 que cierra la primera (reinicioDe), las dos cuentan.
     *  - Una SALIDA cuenta si su lectura anterior es una entrada de las últimas HORAS_JORNADA_MAX horas;
     *    si no, es «sin_entrada» y va aparte (no descuadra las cifras).
     * Las lecturas sin ID (sólo foto) cuentan como están. @return array<int,string> id → '' (cuenta) | motivo
     */
    public static function clasificar(array $filas): array {
        $porId = []; $out = [];
        foreach ($filas as $f) {
            $out[(int)$f['id']] = '';
            if ((string)($f['codigo'] ?? '') !== '') $porId[self::claveId((string)$f['codigo'])][] = $f;
        }
        foreach ($porId as $regs) {
            usort($regs, fn($a, $b) => [$a['capturado'], (int)$a['id']] <=> [$b['capturado'], (int)$b['id']]);
            $n = count($regs);
            for ($i = 0; $i < $n; $i++) {
                $t = strtotime((string)$regs[$i]['capturado']);
                if ($regs[$i]['tipo'] === 'entrada') {
                    $sig = $regs[$i + 1] ?? null;
                    if ($sig && $sig['tipo'] === 'entrada' && strtotime((string)$sig['capturado']) < self::reinicioDe($t)
                        && strtotime((string)$sig['capturado']) - $t <= self::HORAS_JORNADA_MAX * 3600) $out[(int)$regs[$i]['id']] = 'repetida';      // (más de una jornada después es otro día: llegó a las 05:50 y se le olvidó su salida)
                } else {
                    $ant = $regs[$i - 1] ?? null;
                    if (!$ant || $ant['tipo'] !== 'entrada' || $t - strtotime((string)$ant['capturado']) > self::HORAS_JORNADA_MAX * 3600) $out[(int)$regs[$i]['id']] = 'sin_entrada';
                }
            }
        }
        return $out;
    }

    public static function emparejar(array $filas): array {
        $porId = [];
        foreach ($filas as $f) {
            if (($f['codigo'] ?? '') === '') continue;
            $porId[self::claveId((string)$f['codigo'])][] = $f;
        }
        $out = [];
        foreach ($porId as $regs) {
            usort($regs, fn($a, $b) => [$a['capturado'], (int)$a['id']] <=> [$b['capturado'], (int)$b['id']]);
            $nombre = self::nombreMasLeido(array_column($regs, 'nombre'));
            $id = self::idMostrado(array_column($regs, 'codigo'));
            $conFoto = fn(?array $r): bool => $r !== null && (!empty($r['con_foto']) || (string)($r['foto'] ?? '') !== '');
            $renglon = function (?array $e, ?array $s) use ($nombre, $id, $conFoto): array {
                $min = ($e && $s) ? (int)round((strtotime($s['capturado']) - strtotime($e['capturado'])) / 60) : null;
                return ['codigo' => $id, 'nombre' => $nombre,
                        'entrada' => $e ? (string)$e['capturado'] : '', 'salida' => $s ? (string)$s['capturado'] : '',
                        'minutos' => $min, 'lugar' => (string)($e['lugar'] ?? $s['lugar'] ?? ''),
                        'lugar_salida' => (string)($s['lugar'] ?? ''),
                        'origen_salida' => (string)($s['origen'] ?? ''),
                        // Foto de la credencial (evidencia) de cada lado
                        'id_entrada' => $e ? (int)$e['id'] : null, 'foto_entrada' => $conFoto($e),
                        'id_salida' => $s ? (int)$s['id'] : null, 'foto_salida' => $conFoto($s)];
            };
            $abierta = null;
            foreach ($regs as $r) {
                if ($r['tipo'] === 'entrada') {
                    // Entró otra vez sin salida: queda la última entrada; la anterior sólo queda (sin salida)
                    // si entre las dos pasó el reinicio de las 06:30 que la cierra (reinicioDe)
                    if ($abierta && strtotime((string)$r['capturado']) >= self::reinicioDe(strtotime((string)$abierta['capturado']))) $out[] = $renglon($abierta, null);
                    $abierta = $r;
                } else {
                    $out[] = $renglon($abierta, $r);                          // con o sin entrada
                    $abierta = null;
                }
            }
            if ($abierta) $out[] = $renglon($abierta, null);
        }
        usort($out, fn($a, $b) => [($a['entrada'] ?: $a['salida']), $a['codigo']] <=> [($b['entrada'] ?: $b['salida']), $b['codigo']]);
        return $out;
    }

    /* ── Administración: quién está en planta y los movimientos de cada ID ──── */

    /** Horas hacia atrás que bajan los teléfonos para saber a qué hora entró cada quien (¿tiene entrada?). */
    public const HORAS_EN_PLANTA = 48;
    /** Más de esto dentro: probablemente salió sin pasar su credencial. */
    public const MINUTOS_REVISAR = 13 * 60;
    /** Lo más que una persona puede estar en planta (horas) y con cuánto tiempo antes se avisa. */
    public const HORAS_LIMITE = 16;
    public const HORAS_AVISO = 2;

    /**
     * El aviso de las 16 h de quien entró a la hora $entrada (timestamp), visto a la hora $ahora:
     * limite (cuándo cumple 16 h), alerta ('' | 'aviso': le faltan 2 h o menos | 'limite': ya las cumplió)
     * y minutos_limite (los que le faltan; negativo si ya pasó).
     */
    public static function alerta16(int $entrada, int $ahora): array {
        $limite = $entrada + self::HORAS_LIMITE * 3600;
        $faltan = (int)floor(($limite - $ahora) / 60);
        $alerta = $faltan <= 0 ? 'limite' : ($faltan <= self::HORAS_AVISO * 60 ? 'aviso' : '');
        return ['limite' => date('Y-m-d H:i:s', $limite), 'alerta' => $alerta, 'minutos_limite' => $faltan];
    }

    /**
     * Para la caseta y Administración: quiénes cumplen 16 h en planta en las próximas 2 h o ya las cumplieron
     * (sólo ID, nombre, entrada y la hora en que cumplen; la caseta no ve el resto de «En planta»).
     */
    public function alertas16(array $p, array $usr): array {
        self::asegurarTabla($this->pdo);
        $l = array_values(array_filter($this->dentroAhora(''), fn($x) => $x['alerta'] !== ''));
        usort($l, fn($a, $b) => strcmp($a['limite'], $b['limite']));
        // También la versión de la base del personal y de los permisos: el teléfono baja la copia sólo si cambió
        Personal::asegurarTablas($this->pdo);
        $extra = isset($p['movs_desde']) && is_numeric($p['movs_desde']) ? ['movs' => $this->movimientos((int)$p['movs_desde'])] : [];
        // Las observaciones (botón OBSERVACIÓN): cada teléfono las tiene todas para avisar en cada lectura aunque no tenga
        // señal; sólo viaja lo que le falta. Una página de la primera versión (manda obs_firma) se queda sin ninguna: ya no
        // pregunta «¿cumplió?» a la salida.
        try {
            if (isset($p['obs_v'])) $extra += (new Observaciones($this->pdo))->paraTelefono((string)$p['obs_v'], (int)($p['obs_desde'] ?? 0));
            elseif (isset($p['obs_firma'])) $extra += (string)$p['obs_firma'] === 'informativas' ? ['obs_firma' => 'informativas', 'obs_sin_cambios' => true]
                                                    : ['obs_firma' => 'informativas', 'observaciones' => [], 'obs_horas' => 16];
        } catch (\Throwable $e) { error_log('[ControlAccesos] observaciones: ' . $e->getMessage()); }
        // Quién tiene fotografía, los vetos y las incidencias: se ven en cada lectura, también sin señal (api/Personas.php). Sólo
        // en la planta con la ficha de la persona (CDU): ATC no la tiene
        if (Planta::fichaPersona()) try { $extra += (new Personas($this->pdo))->paraTelefono($p); }
        catch (\Throwable $e) { error_log('[ControlAccesos] personas: ' . $e->getMessage()); }
        // (ATC) Los descansos programados por el cliente: ese día la caseta no le deja entrar, también sin señal (api/Descansos.php)
        if (isset($p['desc_v']) && Descansos::disponible()) try { $extra += Descansos::paraTelefono($this->pdo, (string)$p['desc_v']); }
        catch (\Throwable $e) { error_log('[ControlAccesos] descansos: ' . $e->getMessage()); }
        // (TMZ) De quién es cada documento oficial (sólo su huella), para reconocerlo también sin señal (api/DocumentoOficial.php)
        if (isset($p['docof_v']) && DocumentoOficial::disponible()) try { $extra += DocumentoOficial::paraTelefono($this->pdo, (string)$p['docof_v']); }
        catch (\Throwable $e) { error_log('[ControlAccesos] documentos oficiales: ' . $e->getMessage()); }
        return $extra + ['status' => 'success', 'ahora' => date('Y-m-d H:i:s', self::ahora()), 'horas_limite' => self::HORAS_LIMITE, 'horas_aviso' => self::HORAS_AVISO,
                'padron_version' => Personal::versionActual($this->pdo),
                'personas' => array_map(fn($x) => array_intersect_key($x, array_flip(['id', 'nombre', 'en_base', 'entrada', 'limite', 'alerta', 'minutos_limite', 'minutos'])), $l)];
    }

    /**
     * Quiénes están en planta: cada ID cuya última lectura desde el reinicio de las 06:30 (en cualquier
     * punto) es una ENTRADA. Quien no registró su salida antes de las 06:30 ya no cuenta, salvo quien llegó desde las 05:00 (dentroDesde). Si ya registró su salida, aunque sea por
     * otro punto, no aparece.
     * Con «lugar», sólo los que entraron por ese punto.
     */
    public function enPlanta(array $p, array $usr): array {
        if (self::esCaseta($usr)) return ['status' => 'error', 'message' => 'Esta cuenta sólo registra entradas y salidas.'];
        self::asegurarTabla($this->pdo);
        $out = $this->dentroAhora(textoEstandar($p['lugar'] ?? ''));
        // La empresa de cada quien (de la base) y, si se eligió una, sólo su gente (total_todas: todos los que están dentro)
        [$empDeId, $empresas] = Personal::empresas($this->pdo);
        $nombreEmp = array_column($empresas, 'nombre', 'clave');
        foreach ($out as &$x) $x['empresa'] = $nombreEmp[Personal::empresaDeId($empDeId, (string)$x['id'])] ?? '';
        unset($x);
        $todas = count($out);
        $emp = Personal::filtroEmpresa($p);
        if ($emp !== '') $out = array_values(array_filter($out, fn($x) => Personal::deEmpresa($empDeId, (string)$x['id'], $emp)));
        return ['status' => 'success', 'personas' => $out, 'total' => count($out), 'empresa' => $emp, 'empresas' => $empresas]
             + ($emp !== '' ? ['total_todas' => $todas] : []) + [
                // quienes están dentro con credencial temporal (aparte: no son de ninguna empresa de la base)
                'temporales' => (new Temporales($this->pdo))->dentro(),
                'reinicio' => date('Y-m-d H:i:s', self::reinicioAntes(self::ahora())),
                'ahora' => date('Y-m-d H:i:s', self::ahora()), 'horas_limite' => self::HORAS_LIMITE, 'horas_aviso' => self::HORAS_AVISO,
                'aviso' => count(array_filter($out, fn($x) => $x['alerta'] === 'aviso')), 'limite' => count(array_filter($out, fn($x) => $x['alerta'] === 'limite'))];
    }

    /** Más que esto de lecturas nuevas: mejor la foto completa (lo último de cada quien). */
    private const MOVS_MAX = 3000;

    /**
     * Para que cada teléfono sepa si una persona tiene entrada (y a qué hora) gastando pocos datos: las
     * lecturas con ID nuevas desde la «desde» (el último id que ya tiene), como [clave, 'E'|'S', 'AAAA-MM-DD HH:MM'].
     * Con desde 0, o si hay demasiadas, la foto completa: la última lectura de cada quien de las últimas 48 h.
     */
    private function movimientos(int $desde): array {
        $max = (int)$this->pdo->query("SELECT COALESCE(MAX(id), 0) FROM accesos_registros")->fetchColumn();
        $fuera = Omitidos::fuera($this->pdo);
        $fila = fn(array $f) => [self::claveId((string)$f['codigo']), $f['tipo'] === 'salida' ? 'S' : 'E', substr((string)$f['capturado'], 0, 16)];
        if ($desde > 0 && $desde <= $max && $max - $desde <= self::MOVS_MAX) {
            $st = $this->pdo->prepare("SELECT codigo, tipo, capturado FROM accesos_registros WHERE id > ? AND codigo <> '' AND $fuera ORDER BY id");
            $st->execute([$desde]);
            return ['ultimo' => $max, 'reinicio' => false, 'ev' => array_map($fila, $st->fetchAll(PDO::FETCH_ASSOC))];
        }
        $t = date('Y-m-d H:i:s', self::ahora() - self::HORAS_EN_PLANTA * 3600);
        $st = $this->pdo->prepare("SELECT codigo, tipo, capturado FROM accesos_registros WHERE codigo <> '' AND fecha >= ? AND capturado >= ? AND $fuera ORDER BY capturado, id");
        $st->execute([substr($t, 0, 10), $t]);
        $ult = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) { $x = $fila($f); $ult[$x[0]] = $x; }
        return ['ultimo' => $max, 'reinicio' => true, 'ev' => array_values($ult)];
    }

    /** Quiénes están dentro ahora (la regla de «En planta»), con su aviso de las 16 h. */
    private function dentroAhora(string $lugar): array {
        $ahora = self::ahora();
        if (!self::conTarjeta($this->pdo)) return [];
        $desde = date('Y-m-d H:i:s', self::dentroDesde($ahora));       // desde el reinicio de las 06:30 (y quien llegó poco antes)
        $st = $this->pdo->prepare(
            "SELECT id, tipo, capturado, lugar, nombre, codigo, origen, usuario_nombre, (foto <> '') AS con_foto
               FROM accesos_registros
              WHERE codigo <> '' AND fecha >= ? AND capturado >= ? AND " . Omitidos::fuera($this->pdo) . "
              ORDER BY capturado, id"
        );
        $st->execute([substr($desde, 0, 10), $desde]);
        $porId = [];
        foreach (Personal::conNombresDeBase($this->pdo, $st->fetchAll(PDO::FETCH_ASSOC)) as $f) $porId[self::claveId((string)$f['codigo'])][] = $f;
        $out = [];
        foreach ($porId as $regs) {
            $ult = $regs[count($regs) - 1];
            if ($ult['tipo'] !== 'entrada') continue;                     // ya salió
            if ($lugar !== '' && $ult['lugar'] !== $lugar) continue;       // entró por otro punto
            $min = max(0, (int)floor(($ahora - strtotime((string)$ult['capturado'])) / 60));
            $out[] = [
                'id' => self::idMostrado(array_column($regs, 'codigo')),
                'nombre' => self::nombreMasLeido(array_column($regs, 'nombre')), 'en_base' => $ult['en_base'] ?? null,
                'entrada' => (string)$ult['capturado'], 'lugar' => (string)$ult['lugar'],
                'minutos' => $min, 'revisar' => $min > self::MINUTOS_REVISAR,
                'caseta' => (string)$ult['usuario_nombre'], 'origen' => (string)$ult['origen'],
                'registro' => (int)$ult['id'], 'con_foto' => (bool)$ult['con_foto'],
            ] + self::alerta16(strtotime((string)$ult['capturado']), $ahora);
        }
        usort($out, fn($a, $b) => strcmp($b['entrada'], $a['entrada']));    // las entradas más recientes primero
        return $out;
    }

    /**
     * Todo lo de una persona por su ID (ACCESOS_PERSONA; botón «Buscar persona» de la caseta, también para el guardia): sus
     * entradas y salidas de los últimos días (por omisión 30; cada entrada con su salida), cómo está ahora —dentro, fuera o
     * sin salida— y desde cuándo, un resumen del periodo, sus incidencias y sus observaciones.
     */
    public function persona(array $p, array $usr): array {
        self::asegurarTabla($this->pdo);
        $raw = strtoupper(substr((string)preg_replace('/[^0-9A-Za-z-]/', '', (string)($p['id'] ?? '')), 0, 32));
        if ($raw === '') return ['status' => 'error', 'message' => 'Escribe el número del ID.'];
        $dias = max(1, min(180, (int)($p['dias'] ?? 30)));
        $clave = self::claveId($raw);
        // Sus incidencias (mismo ID, con o sin ceros a la izquierda). En la planta con la ficha de la persona (CDU) las del último
        // año: las mismas que pintan la pantalla de la caseta en amarillo (Personas::DIAS_INC), así Administración ve y puede quitar
        // cualquiera que se haya anotado por error o como prueba. ATC, como siempre (las de los días que se consultan).
        $diasInc = Planta::fichaPersona() ? max($dias, Personas::DIAS_INC) : $dias;
        self::asegurarIncidencias($this->pdo);
        $st = $this->pdo->prepare(
            "SELECT * FROM accesos_incidencias WHERE fecha >= ? AND codigo <> '' AND (codigo = ? OR TRIM(LEADING '0' FROM codigo) = ?)
                AND " . Omitidos::fuera($this->pdo) . "
              ORDER BY capturado DESC, id DESC LIMIT 100");
        $st->execute([date('Y-m-d', self::ahora() - $diasInc * 86400), $raw, $clave]);
        $incidencias = array_values(array_map(fn($f) => $this->filaIncidencia($f, $usr),
            array_filter(Personal::conNombresDeBase($this->pdo, $st->fetchAll(PDO::FETCH_ASSOC)), fn($f) => self::claveId((string)$f['codigo']) === $clave)));
        $ahora = self::ahora();
        // CDU (regla incidenciasEliminables): a Administración AVBA y a la planta, las que se le quitaron y quién las quitó
        $quitadas = self::incidenciasEliminables() && in_array($usr['rol'] ?? '', ['ADMIN', 'PLANTA'], true)
            ? $this->incidenciasQuitadas($clave, $diasInc) : null;
        $base = ['status' => 'success', 'id' => $raw, 'nombre' => '', 'movimientos' => [], 'en_planta' => false,
                 'dias' => $dias, 'registros' => 0, 'incidencias' => $incidencias, 'dias_inc' => $diasInc,
                 'incidencias_quitadas' => $quitadas,
                 'observaciones' => (new Observaciones($this->pdo))->dePersona($clave, $usr),
                 'ficha' => Planta::fichaPersona() ? (new Personas($this->pdo))->dePersona($clave, $usr) : null,   // su fotografía y sus vetos (CDU)
                 'requisitos' => Requisitos::dePersona($this->pdo, $clave),              // inducción, examen médico, antidoping y cursos
                 'descansos' => Descansos::disponible() ? Descansos::dePersona($this->pdo, $clave) : null,   // (ATC) sus descansos programados de hoy en adelante
                 'documentos_oficiales' => DocumentoOficial::dePersona($this->pdo, $clave),   // (TMZ) la INE, la licencia… con las que entra
                 'ahora' => date('Y-m-d H:i:s', $ahora), 'estado' => ['tipo' => 'sin_registros', 'desde' => '', 'lugar' => '', 'minutos' => null],
                 'resumen' => ['entradas' => 0, 'salidas' => 0, 'visitas' => 0, 'minutos_dentro' => 0, 'dias_con_entrada' => 0]];
        if (!self::conTarjeta($this->pdo)) return $base;
        $st = $this->pdo->prepare(
            "SELECT id, uid, tipo, capturado, lugar, nombre, codigo, origen, usuario_nombre, (foto <> '') AS con_foto
               FROM accesos_registros
              WHERE fecha >= ? AND codigo <> '' AND (codigo = ? OR TRIM(LEADING '0' FROM codigo) = ?)
                AND " . Omitidos::fuera($this->pdo) . "
              ORDER BY capturado, id"
        );
        $st->execute([date('Y-m-d', self::ahora() - $dias * 86400), $raw, $clave]);
        $filas = array_values(array_filter(Personal::conNombresDeBase($this->pdo, $st->fetchAll(PDO::FETCH_ASSOC)), fn($f) => self::claveId((string)$f['codigo']) === $clave));
        if (!$filas) return ['nombre' => Personal::nombreDe($this->pdo, $raw) ?: (string)($incidencias[0]['persona'] ?? '')] + $base;   // sólo incidencias
        $movs = self::emparejar($filas);
        usort($movs, fn($a, $b) => strcmp(($b['entrada'] ?: $b['salida']), ($a['entrada'] ?: $a['salida'])));   // lo más reciente primero
        $ult = $filas[count($filas) - 1];
        // Cómo está ahora y desde cuándo (la regla de «En planta»): dentro, si su última lectura es una entrada de después del
        // reinicio de las 06:30 (o de poco antes: dentroDesde; con varias entradas seguidas cuenta la última); fuera, si es una salida; sin
        // salida, si entró antes del último reinicio y no registró su salida (ya no cuenta como dentro y no se sabe a qué hora salió)
        $t = strtotime((string)$ult['capturado']);
        $dentro = $ult['tipo'] === 'entrada' && $t >= self::dentroDesde($ahora);
        $estado = ['tipo' => $dentro ? 'dentro' : ($ult['tipo'] === 'entrada' ? 'sin_salida' : 'fuera'),
                   'desde' => (string)$ult['capturado'], 'lugar' => (string)$ult['lugar'], 'minutos' => max(0, (int)floor(($ahora - $t) / 60))];
        // En el periodo: sus lecturas, las visitas completas (entrada con su salida, de hasta 24 h: como el tablero) con el
        // tiempo dentro, y los días en que entró
        $visitas = 0; $minutos = 0; $diasE = [];
        foreach ($movs as $m) {
            if ($m['entrada'] === '' || $m['salida'] === '' || $m['minutos'] === null || $m['minutos'] < 0 || $m['minutos'] > 24 * 60) continue;
            $visitas++; $minutos += $m['minutos'];
        }
        foreach ($filas as $f) if ($f['tipo'] === 'entrada') $diasE[substr((string)$f['capturado'], 0, 10)] = 1;
        $tipos = array_count_values(array_column($filas, 'tipo'));
        return ['id' => self::idMostrado(array_column($filas, 'codigo')), 'nombre' => self::nombreMasLeido(array_column($filas, 'nombre')),
                'en_base' => $ult['en_base'] ?? null,
                'movimientos' => $movs, 'registros' => count($filas), 'en_planta' => $dentro, 'estado' => $estado,
                'resumen' => ['entradas' => (int)($tipos['entrada'] ?? 0), 'salidas' => (int)($tipos['salida'] ?? 0), 'visitas' => $visitas,
                              'minutos_dentro' => $minutos, 'dias_con_entrada' => count($diasE)]] + $base;
    }

    /**
     * PERSONA_EN_LINEA: la CONSULTA EN LÍNEA (cuidado 25; sólo la planta con la regla consultaEnLinea: CDU). Pedido del usuario: «Si el
     * equipo está conectado al internet, las consultas deben de ser a la base de datos. Si el equipo no tiene internet, las
     * consultas deben de ser locales». Al leer una credencial (y en «Buscar persona») la tableta con internet pide aquí lo de ESA
     * persona, al momento, con el MISMO formato de su copia (la base local, cuidado 22): así enseña lo de la base de datos sin
     * esperar la consulta de cada minuto, y sin internet —o si esto no contesta a tiempo— sigue con su copia.
     *   persona   [codigo, nombre, empresa, requisitos] de la base (PADRON_CAJA), o null si no está en ella
     *   permisos  los vigentes (como PADRON_CAJA)
     *   obs       sus observaciones (como ACCESOS_ALERTAS_16H)
     *   mov       lo último que registró (de las últimas 48 h): ['E'|'S', 'AAAA-MM-DD HH:MM:SS'] o null
     *   foto, veto, inc   su fotografía, su veto vigente y sus incidencias del último año (con la ficha de la persona: CDU)
     *   padron_version    si la tableta tiene otra, baja su copia
     * El servicio médico sólo recibe el nombre y la compañía (persona sin requisitos): no ve lo demás. Con q (texto) en lugar de id:
     * la búsqueda por nombre de «Buscar persona» (personas: [[codigo, nombre, empresa]]).
     *   ms        lo que tardó el PHP en contestar (msPhp): la medición en la planta («QR más rápido») separa así el tiempo del
     *             servidor del de la red
     */
    public function personaEnLinea(array $p, array $usr): array {
        if (!Planta::consultaEnLinea()) return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' las consultas se hacen con la copia del equipo.'];
        Personal::asegurarTablas($this->pdo);
        $per = new Personal($this->pdo);
        $ahora = date('Y-m-d H:i:s', self::ahora());
        if (!isset($p['id']) && isset($p['q'])) {                       // «Buscar persona» por su nombre
            if (Medico::esMedico($usr)) return ['status' => 'error', 'message' => 'Busca a la persona por su ID.'];
            $q = trim((string)$p['q']);
            if (mb_strlen($q) < 2) return ['status' => 'error', 'message' => 'Escribe al menos dos letras del nombre.'];
            return ['status' => 'success', 'personas' => $per->buscarNombre($q), 'ahora' => $ahora, 'ms' => self::msPhp()];
        }
        $raw = Personal::limpiarId($p['id'] ?? '');
        $clave = self::claveId($raw);
        if ($clave === '') return ['status' => 'error', 'message' => 'Escribe el número del ID.'];
        $base = $per->cajaDe($clave, $usr);
        $out = ['status' => 'success', 'id' => $raw, 'clave' => $clave, 'persona' => $base['persona'],
                'padron_version' => Personal::versionActual($this->pdo), 'ahora' => $ahora];
        if (Medico::esMedico($usr)) {                                   // el servicio médico: sólo quién es (nombre y compañía)
            $out['persona'] = $base['persona'] ? array_slice($base['persona'], 0, 3) : null;
            $out['ms'] = self::msPhp();
            return $out;
        }
        self::asegurarTabla($this->pdo);
        $out['permisos'] = $base['permisos'];
        $out['obs'] = (new Observaciones($this->pdo))->paraTelefonoDe($clave);
        $out['mov'] = $this->movDe($raw, $clave);
        if (Planta::fichaPersona()) $out += (new Personas($this->pdo))->paraTelefonoDe($raw, $clave);
        $out['ms'] = self::msPhp();
        return $out;
    }

    /** Cuánto lleva el PHP con esta petición, en ms (desde que llegó: REQUEST_TIME_FLOAT, con la sesión y la conexión a la base).
        Lo responden PERSONA_EN_LINEA y CURSOS_PERSONA para la medición en la planta: el tiempo del servidor contra el de la red. */
    public static function msPhp(): float {
        static $t0 = null;
        if ($t0 === null) $t0 = (float)($_SERVER['REQUEST_TIME_FLOAT'] ?? microtime(true));
        return round(max(0, microtime(true) - $t0) * 1000, 1);
    }

    /** Lo último que se registró de una persona en las últimas HORAS_EN_PLANTA (sin lo omitido): ['E'|'S', 'AAAA-MM-DD HH:MM:SS'] o null. (LAL) Con segundos: de ellos depende la pausa
        del mismo QR (regla entradaSalidaSeg); sin ellos, a los 3 segundos otra tableta le marcaba la salida a quien acababa de entrar. */
    private function movDe(string $raw, string $clave): ?array {
        if (!self::conTarjeta($this->pdo)) return null;
        $t = date('Y-m-d H:i:s', self::ahora() - self::HORAS_EN_PLANTA * 3600);
        $st = $this->pdo->prepare("SELECT codigo, tipo, capturado FROM accesos_registros
                                    WHERE fecha >= ? AND capturado >= ? AND codigo <> '' AND (codigo = ? OR TRIM(LEADING '0' FROM codigo) = ?)
                                      AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado DESC, id DESC LIMIT 20");
        $st->execute([substr($t, 0, 10), $t, $raw, $clave]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
            if (self::claveId((string)$f['codigo']) === $clave) return [$f['tipo'] === 'salida' ? 'S' : 'E', substr((string)$f['capturado'], 0, 19)];
        }
        return null;
    }

    /** Administración registra la salida de alguien que salió sin pasar su credencial (queda marcada). */
    public function darSalida(array $p, array $usr): array {
        if (!self::esGestor($usr)) return ['status' => 'error', 'message' => 'Sólo el administrador de accesos registra salidas desde aquí.'];
        $per = $this->persona(['id' => $p['id'] ?? '', 'dias' => 3], $usr);
        if (($per['status'] ?? '') !== 'success') return $per;
        if (empty($per['en_planta'])) return ['status' => 'error', 'message' => 'Ese ID ya no aparece en planta.'];
        $r = $this->registrar([
            'uid' => 'adm-' . bin2hex(random_bytes(12)), 'tipo' => 'salida', 'capturado' => date('Y-m-d H:i:s', self::ahora()),
            'lugar' => 'ADMINISTRACION', 'nota' => 'Salida registrada por ' . (($usr['rol'] ?? '') === 'ADMIN' ? 'Administración' : 'el administrador de accesos'),
            'codigo' => $per['id'], 'origen' => 'admin',
        ], [], $usr, true);
        if (($r['status'] ?? '') === 'success') {
            $r['message'] = 'Salida registrada: ' . ($per['nombre'] !== '' ? $per['nombre'] : 'ID ' . $per['id']) . ' ya no aparece en planta.';
        }
        return $r;
    }

    /** Reglas para leer la credencial: la app las pide al abrir y se ajustan aquí sin reinstalarla. */
    public static function reglasTarjeta(): array {
        $j = @file_get_contents(__DIR__ . '/accesos-tarjeta.json');
        $r = is_string($j) ? json_decode($j, true) : null;
        if (is_array($r)) unset($r['subirFotos']);        // ya no existe: las fotos de las credenciales nunca se suben
        // Las de esta planta encima (api/plantas/<clave>.json; ATC no tiene: todo igual) y cuál es (planta: clave, nombre, lector)
        $r = Planta::conReglas(is_array($r) ? $r : []);
        return ['status' => 'success', 'reglas' => $r];
    }

    public function generarPdfDatos(array $p, array $usr): array {
        if (self::esCaseta($usr)) return ['status' => 'error', 'message' => 'Esta cuenta sólo registra entradas y salidas.'];
        $tk = self::claveTurno($p['turno'] ?? '');
        if (!$tk) return ['status' => 'error', 'message' => 'Elige el turno.'];
        [$fecha, $t] = $tk;
        $lugar = textoEstandar($p['lugar'] ?? '');
        $filas = $this->registrosDelTurno($fecha, $t, $lugar);
        $renglones = self::emparejar($filas);
        $sinCodigo = count(array_filter($filas, fn($f) => ($f['codigo'] ?? '') === ''));
        // Los ingresos con credencial temporal van en su propia tabla, al final
        $temporales = self::renglonesTemporales((new Temporales($this->pdo))->deTurnos([[$fecha, $t]], $usr), $lugar);
        if (!$renglones && !$temporales) {
            return ['status' => 'error', 'message' => $filas
                ? 'Ese turno sólo tiene registros con foto (sin código de tarjeta): usa el PDF con fotos.'
                : 'No hay registros de ese turno.'];
        }

        if (!class_exists('Mpdf\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (!is_file($autoload)) return ['status' => 'error', 'message' => 'No está instalado el generador de PDF.'];
            require_once $autoload;
        }
        if (function_exists('set_time_limit')) @set_time_limit(120);
        self::protegerCarpeta();
        @mkdir(self::carpeta() . 'pdf', 0755, true);

        $conFotoSinCodigo = $sinCodigo;
        // La empresa de la base y si el ID está en ella (si no, el nombre es el que leyó la cámara); quien tiene el ID a un
        // dígito del de una persona de la base con el mismo nombre leído, es ella (ID mal leído)
        $base = Personal::datosDeBase($this->pdo, array_column($renglones, 'codigo'));
        foreach ($renglones as &$r) {
            $b = $base[self::claveId(Personal::limpiarId($r['codigo']))] ?? null;
            $r['en_base'] = $b !== null; $r['empresa'] = $b ? trim((string)$b['empresa']) : '';
        }
        unset($r);
        $renglones = Personal::identificarMalLeidos($this->pdo, $renglones, 'codigo');
        $personas = count(array_unique(array_map(fn($r) => $r['codigo'], $renglones)));
        $info = [
            'turno' => $t, 'personas' => $personas,
            'entradas' => count(array_filter($renglones, fn($r) => $r['entrada'] !== '')),
            // Salidas que cuentan: las que cierran una entrada (las que no tienen entrada van aparte; así
            // entradas − salidas = entradas sin salida)
            'salidas' => count(array_filter($renglones, fn($r) => $r['entrada'] !== '' && $r['salida'] !== '')),
            'sin_salida' => count(array_filter($renglones, fn($r) => $r['entrada'] !== '' && $r['salida'] === '')),
            'sin_entrada' => count(array_filter($renglones, fn($r) => $r['entrada'] === '')),
            'sin_codigo' => $conFotoSinCodigo,
            'fuera_base' => count(array_unique(array_map(fn($r) => self::claveId($r['codigo']), array_filter($renglones, fn($r) => !$r['en_base'])))),
            'base_vacia' => !$base && !Personal::hayBase($this->pdo),
            'corregidos' => count(array_filter($renglones, fn($r) => !empty($r['corregido']))),
            'temporales' => $temporales,
        ];
        $mpdf = new \Mpdf\Mpdf([
            'mode' => 'utf-8', 'format' => 'A4', 'orientation' => 'P',
            'margin_top' => 10, 'margin_bottom' => 14, 'margin_left' => 10, 'margin_right' => 10,
            'margin_header' => 0, 'margin_footer' => 6,
        ]);
        $nomT = ($t === 'D' ? 'turno de día' : 'turno de noche') . ' ' . date('d/m/Y', strtotime($fecha));
        $mpdf->SetTitle('Entradas y salidas ' . $nomT . ($lugar !== '' ? ' - ' . $lugar : ''));
        $mpdf->SetAuthor('AVBA Control de Accesos');
        $mpdf->SetFooter('Control de accesos · entradas y salidas · ' . $nomT . '||Página {PAGENO} de {nbpg}');
        $mpdf->WriteHTML($this->htmlPdfDatos($fecha, $lugar, $renglones, $usr, $info));

        $slug = $lugar === '' ? 'TODOS' : trim(preg_replace('/[^A-Z0-9]+/', '-', $lugar), '-');
        $slug = substr($slug !== '' ? $slug : 'PUNTO', 0, 40);
        $archivo = "ACCESOS_{$fecha}-{$t}_{$slug}_datos_" . time() . '.pdf';
        $mpdf->Output(self::carpeta() . 'pdf/' . $archivo, 'F');
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=accesos_pdf&f=' . rawurlencode($archivo),
                'paginas' => (int)$mpdf->page, 'bytes' => (int)@filesize(self::carpeta() . 'pdf/' . $archivo),
                'renglones' => count($renglones)] + $info;
    }

    private static function horaCorta(string $cap, string $fechaTurno): string {
        if ($cap === '') return '';
        $dia = substr($cap, 0, 10) !== $fechaTurno ? substr($cap, 8, 2) . '/' . substr($cap, 5, 2) . ' ' : '';
        return $dia . substr($cap, 11, 5);
    }

    private function htmlPdfDatos(string $fecha, string $lugar, array $renglones, array $usr, array $info): string {
        $logo = realpath(__DIR__ . '/../assets/logos/avba.png');
        $conLugar = $lugar === '';
        $h = '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
           . '<td style="width:42mm;vertical-align:middle">' . ($logo ? '<img src="' . self::h($logo) . '" style="width:38mm">' : '') . '</td>'
           . '<td style="vertical-align:middle;padding-left:4mm"><div style="font-size:17pt;font-weight:bold;color:#0C447C">CONTROL DE ACCESOS' . mb_strtoupper(Planta::enTitulo(), 'UTF-8') . '</div>'
           . '<div style="font-size:11pt;color:#1a1a2e">Entradas y salidas · ' . self::h(self::nombreTurno($fecha, $info['turno'])) . '</div></td></tr></table>'
           . '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:3mm;font-size:9.5pt">'
           . '<tr><td style="background:#f3f6fa;padding:2mm 3mm;width:36%"><b>Punto de control:</b> ' . self::h($lugar !== '' ? $lugar : 'Todos') . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm"><b>Personas:</b> ' . number_format($info['personas']) . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm"><b>Entradas:</b> ' . number_format($info['entradas']) . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm"><b>Salidas:</b> ' . number_format($info['salidas']) . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm"><b>Sin salida:</b> ' . number_format($info['sin_salida']) . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm"><b>Generado:</b> ' . date('d/m/Y H:i') . '</td></tr>'
           . '<tr><td colspan="6" style="padding:2mm 3mm;color:#5a6072;font-size:8.5pt">El ID se leyó de la credencial de acceso en el teléfono de la caseta; el nombre es el de la base del personal para ese ID (si el ID no está en la base no hay nombre confirmado: sale lo que leyó la cámara, con su nota). '
           . 'La entrada y la salida de cada persona se juntan por su ID (el número de su QR). Entradas − salidas = sin salida. '
           . 'Si a alguien se le leyó la entrada varias veces sin salida, cuenta sólo la última; las salidas sin entrada se listan pero no se cuentan. '
           . 'Generado por ' . self::h($usr['nombre'] ?? $usr['usuario'] ?? '') . '.</td></tr></table>';
        if (!empty($info['base_vacia']))
            $h .= '<p style="margin:3mm 0 0;padding:2.5mm 3mm;background:#FFF3D6;color:#8A5A00;font-size:9pt">⚠ La base del personal está vacía: no hay nombres confirmados ni empresas (lo que aparece es sólo lo que leyó la cámara). Los contratistas llegan solos al registrarse en «Control documental»; el personal de AVBA y de la planta se agrega en «Personal por empresa». Después, vuelve a generar el PDF.</p>';
        elseif (!empty($info['fuera_base']))
            $h .= '<p style="margin:3mm 0 0;padding:2.5mm 3mm;background:#FFF3D6;color:#8A5A00;font-size:9pt">⚠ ' . $info['fuera_base'] . ' de ' . $info['personas'] . ' personas del turno no están en la base del personal: no hay nombre confirmado, sale lo que leyó la cámara («No está en la base»). Los contratistas se registran en «Control documental» y el personal de AVBA y de la planta, en «Personal por empresa»; o revisa si su ID se leyó mal.'
                . (!empty($info['corregidos']) ? ' ' . $info['corregidos'] . ' se identificaron por el número y el nombre leído (ID mal leído): se indica en su renglón.' : '') . '</p>';
        $th = 'background:#0C447C;color:#fff;font-weight:bold;padding:2mm 2mm;text-align:left;font-size:9pt';
        $h .= '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:4mm;font-size:9.5pt" repeat_header="1">'
            . '<thead><tr><th style="' . $th . ';width:7mm">#</th><th style="' . $th . '">Nombre</th><th style="' . $th . '">ID</th><th style="' . $th . '">Empresa</th>'
            . '<th style="' . $th . '">Entrada</th><th style="' . $th . '">Salida</th><th style="' . $th . '">Tiempo dentro</th>'
            . ($conLugar ? '<th style="' . $th . '">Punto de control</th>' : '') . '</tr></thead><tbody>';
        foreach ($renglones as $i => $r) {
            $fondo = $i % 2 ? '#ffffff' : '#f6f8fb';
            $td = 'padding:1.8mm 2mm;border-bottom:0.2mm solid #dfe5ef;background:' . $fondo;
            $tiempo = $r['minutos'] !== null ? intdiv(max(0, $r['minutos']), 60) . ' h ' . str_pad((string)(max(0, $r['minutos']) % 60), 2, '0', STR_PAD_LEFT) . ' min' : '';
            $h .= '<tr><td style="' . $td . ';color:#5a6072">' . ($i + 1) . '</td>'
                . '<td style="' . $td . '">' . ($r['nombre'] !== '' ? self::h($r['nombre'] . ($r['en_base'] ? '' : ' (leído por la cámara)')) : '<span style="color:#8b91a0">Sin nombre leído</span>') . '</td>'
                . '<td style="' . $td . ';font-weight:bold">' . self::h($r['codigo']) . '</td>'
                . '<td style="' . $td . ($r['en_base'] ? '' : ';color:#8b91a0') . '">' . self::h($r['en_base'] ? ($r['empresa'] !== '' ? $r['empresa'] : 'Sin empresa en la base') : 'No está en la base') . '</td>'
                . '<td style="' . $td . '">' . ($r['entrada'] !== '' ? self::horaCorta($r['entrada'], $fecha) : '<span style="color:#A32D2D">Sin entrada</span>') . '</td>'
                . '<td style="' . $td . '">' . ($r['salida'] !== '' ? self::horaCorta($r['salida'], $fecha) : '<span style="color:#8A5A00">Sin salida</span>') . '</td>'
                . '<td style="' . $td . '">' . $tiempo . '</td>'
                . ($conLugar ? '<td style="' . $td . ';font-size:8.5pt">' . self::h($r['lugar']) . '</td>' : '') . '</tr>';
        }
        $h .= '</tbody></table>';
        $notas = [];
        if ($info['sin_salida']) $notas[] = number_format($info['sin_salida']) . ' entrada' . ($info['sin_salida'] === 1 ? '' : 's') . ' sin salida registrada en este turno';
        if ($info['sin_entrada']) $notas[] = number_format($info['sin_entrada']) . ' salida' . ($info['sin_entrada'] === 1 ? '' : 's') . ' sin entrada registrada en este turno (no se cuentan en «Salidas»)';
        if ($info['sin_codigo']) $notas[] = number_format($info['sin_codigo']) . ' registro' . ($info['sin_codigo'] === 1 ? '' : 's') . ' con foto y sin código (están en el PDF con fotos)';
        if ($notas) $h .= '<p style="font-size:8.5pt;color:#5a6072;margin-top:3mm">' . self::h(implode(' · ', $notas)) . '.</p>';
        if (!empty($info['temporales'])) $h .= self::htmlTemporales($fecha, $info['temporales'], $conLugar, $th);
        return $h;
    }

    /**
     * Los ingresos con credencial temporal del turno, un renglón por visita: cada ingreso con su salida (aunque sea de otro
     * turno) y cada salida cuyo ingreso no es de este turno (o no lo tiene).
     */
    private static function renglonesTemporales(array $movs, string $lugar): array {
        if ($lugar !== '') $movs = array_filter($movs, fn($m) => $m['lugar'] === $lugar);
        $out = []; $ingresos = [];
        foreach ($movs as $m) if ($m['tipo'] === 'entrada') $ingresos[$m['clave'] . '|' . $m['capturado']] = true;
        foreach ($movs as $m) {
            if ($m['tipo'] === 'entrada') {
                $min = $m['salida'] !== '' ? max(0, (int)floor((strtotime($m['salida']) - strtotime($m['capturado'])) / 60)) : null;
                $out[] = ['credencial' => $m['credencial'], 'persona' => $m['persona'], 'identificacion' => $m['identificacion'],
                          'entrada' => $m['capturado'], 'salida' => $m['salida'], 'minutos' => $min, 'lugar' => $m['lugar'], 'cuenta' => $m['nombre']];
            } elseif ($m['ingreso'] === '' || !isset($ingresos[$m['clave'] . '|' . $m['ingreso']])) {
                $out[] = ['credencial' => $m['credencial'], 'persona' => $m['persona'], 'identificacion' => '',
                          'entrada' => $m['ingreso'], 'salida' => $m['capturado'], 'minutos' => $m['minutos'], 'lugar' => $m['lugar'], 'cuenta' => $m['nombre']];
            }
        }
        usort($out, fn($a, $b) => strcmp($a['entrada'] !== '' ? $a['entrada'] : $a['salida'], $b['entrada'] !== '' ? $b['entrada'] : $b['salida']));
        return $out;
    }

    private static function htmlTemporales(string $fecha, array $tmp, bool $conLugar, string $th): string {
        $dentro = count(array_filter($tmp, fn($r) => $r['entrada'] !== '' && $r['salida'] === ''));
        $h = '<div style="margin-top:6mm;font-size:12pt;font-weight:bold;color:#0C447C">Credenciales temporales · ' . count($tmp) . ' ingreso' . (count($tmp) === 1 ? '' : 's')
           . ($dentro ? ' · ' . $dentro . ' sin salida' : '') . '</div>'
           . '<div style="font-size:8.5pt;color:#5a6072;margin:1mm 0 0">Quien entró con credencial temporal (visitas, inducción). La salida se junta con su ingreso por el '
           . 'número de la credencial temporal. La foto de la INE de cada ingreso se queda en el teléfono de quien lo registró (no se guarda en el servidor). '
           . 'No están en las cifras de arriba.</div>'
           . '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:2mm;font-size:9.5pt" repeat_header="1">'
           . '<thead><tr><th style="' . $th . ';width:7mm">#</th><th style="' . $th . '">Credencial</th>'
           . '<th style="' . $th . '">Ingreso</th><th style="' . $th . '">Salida</th><th style="' . $th . '">Tiempo dentro</th><th style="' . $th . '">Registró</th>'
           . ($conLugar ? '<th style="' . $th . '">Punto de control</th>' : '') . '</tr></thead><tbody>';
        foreach ($tmp as $i => $r) {
            $td = 'padding:1.8mm 2mm;border-bottom:0.2mm solid #dfe5ef;background:' . ($i % 2 ? '#ffffff' : '#f6f8fb');
            $tiempo = $r['minutos'] !== null ? intdiv($r['minutos'], 60) . ' h ' . str_pad((string)($r['minutos'] % 60), 2, '0', STR_PAD_LEFT) . ' min' : '';
            $h .= '<tr><td style="' . $td . ';color:#5a6072">' . ($i + 1) . '</td>'
                . '<td style="' . $td . '"><b>' . self::h($r['credencial']) . '</b>'
                . ($r['persona'] !== '' ? '<br><span style="font-size:8.5pt">' . self::h($r['persona']) . '</span>' : '') . '</td>'
                . '<td style="' . $td . '">' . ($r['entrada'] !== '' ? self::horaCorta($r['entrada'], $fecha) : '<span style="color:#A32D2D">Sin ingreso</span>') . '</td>'
                . '<td style="' . $td . '">' . ($r['salida'] !== '' ? self::horaCorta($r['salida'], $fecha) : '<span style="color:#8A5A00">Sin salida</span>') . '</td>'
                . '<td style="' . $td . '">' . $tiempo . '</td>'
                . '<td style="' . $td . ';font-size:8.5pt">' . self::h($r['cuenta']) . '</td>'
                . ($conLugar ? '<td style="' . $td . ';font-size:8.5pt">' . self::h($r['lugar']) . '</td>' : '') . '</tr>';
        }
        return $h . '</tbody></table>';
    }

    /** Copia ligera de la foto para el PDF y su tamaño para caber en la celda */
    private function fotoParaPdf(array $f, string $tmp, float $anchoMm, float $altoMm): array {
        $src = self::carpeta() . $f['foto'];
        if ($f['foto'] === '' || !is_file($src)) return ['', 0, 0];
        $dest = comprimirImagen($src, $tmp . $f['uid'] . '.jpg', 1300, 1300, 72);
        $ruta = $dest ? $tmp . $dest : $src;
        $info = @getimagesize($ruta);
        if (!$info) return ['', 0, 0];
        $k = min($anchoMm / max(1, $info[0]), $altoMm / max(1, $info[1]));
        return [$ruta, round($info[0] * $k, 1), round($info[1] * $k, 1)];
    }

    private function seccionPdf(string $titulo, string $color, string $etiqueta, array $filas, string $tmp, bool $conLugar, int $totalTipo = 0): string {
        $rango = count($filas) . ' registro' . (count($filas) === 1 ? '' : 's');
        if ($filas && $totalTipo > count($filas)) {
            $rango = 'del ' . $filas[0]['num'] . ' al ' . $filas[count($filas) - 1]['num'] . ' de ' . number_format($totalTipo);
        }
        $h = '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:4mm"><tr>'
           . '<td style="background:' . $color . ';color:#fff;font-weight:bold;font-size:13pt;padding:3mm 4mm">' . self::h($titulo)
           . ' &nbsp;·&nbsp; ' . $rango . '</td></tr></table>';
        if (!$filas) return $h . '<p style="font-size:10pt;color:#5a6072">Sin registros.</p>';
        foreach (array_chunk($filas, 2) as $par) {
            $h .= '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;page-break-inside:avoid;margin-top:3mm"><tr>';
            foreach ([0, 1] as $i) {
                $f = $par[$i] ?? null;
                if (!$f) { $h .= '<td width="50%"></td>'; continue; }
                $lbl = '<b style="color:' . $color . '">' . $etiqueta . ' ' . str_pad((string)$f['num'], 3, '0', STR_PAD_LEFT) . '</b>'
                     . ' &nbsp;·&nbsp; ' . substr((string)$f['capturado'], 8, 2) . '/' . substr((string)$f['capturado'], 5, 2) . ' ' . substr((string)$f['capturado'], 11, 8)
                     . ($conLugar ? ' &nbsp;·&nbsp; ' . self::h($f['lugar']) : '');
                $cred = (string)($f['codigo'] ?? '') !== ''
                      ? '<br><span style="font-size:9.5pt"><b>ID ' . self::h($f['codigo']) . '</b>'
                        . ((string)($f['nombre'] ?? '') !== '' ? ' &nbsp;·&nbsp; ' . self::h($f['nombre']) : '') . '</span>'
                      : '';
                $h .= '<td width="50%" style="padding:0 2mm;vertical-align:top;font-size:10pt">' . $lbl . $cred
                    . ($f['nota'] !== '' ? '<br><span style="font-size:8.5pt;color:#5a6072">' . self::h($f['nota']) . '</span>' : '') . '</td>';
            }
            // El alto del renglón es el de su foto más alta: las credenciales
            // (horizontales) ocupan la mitad y caben más por página.
            $fotos = array_map(fn($f) => $f ? $this->fotoParaPdf($f, $tmp, 88, 104) : ['', 0, 0], [$par[0] ?? null, $par[1] ?? null]);
            $alto = max(20, max($fotos[0][2], $fotos[1][2]) + 2);
            $h .= '</tr><tr>';
            foreach ([0, 1] as $i) {
                if (!isset($par[$i])) { $h .= '<td width="50%"></td>'; continue; }
                [$ruta, $w, $alt] = $fotos[$i];
                $h .= '<td width="50%" style="padding:1mm 2mm 0;vertical-align:top;height:' . $alto . 'mm;text-align:center">'
                    . ($ruta !== '' ? '<img src="' . self::h($ruta) . '" style="width:' . $w . 'mm;height:' . $alt . 'mm;border:0.3mm solid #c9d2de">'
                                    : '<span style="color:#A32D2D;font-size:9pt">Foto no disponible</span>') . '</td>';
            }
            $h .= '</tr></table>';
        }
        return $h;
    }

    private function htmlPdf(string $fecha, string $lugar, string $incluir, array $ent, array $sal, array $usr, string $tmp, array $info): string {
        $logo = realpath(__DIR__ . '/../assets/logos/avba.png');
        $conLugar = $lugar === '';
        $h = '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
           . '<td style="width:42mm;vertical-align:middle">' . ($logo ? '<img src="' . self::h($logo) . '" style="width:38mm">' : '') . '</td>'
           . '<td style="vertical-align:middle;padding-left:4mm"><div style="font-size:17pt;font-weight:bold;color:#0C447C">CONTROL DE ACCESOS' . mb_strtoupper(Planta::enTitulo(), 'UTF-8') . '</div>'
           . '<div style="font-size:11pt;color:#1a1a2e">' . self::h(self::nombreTurno($fecha, $info['turno'])) . '</div></td></tr></table>'
           . '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:3mm;font-size:9.5pt">'
           . '<tr><td style="background:#f3f6fa;padding:2mm 3mm;width:44%"><b>Punto de control:</b> ' . self::h($lugar !== '' ? $lugar : 'Todos') . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm;width:15%"><b>Entradas:</b> ' . number_format($info['tot_ent']) . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm;width:15%"><b>Salidas:</b> ' . number_format($info['tot_sal']) . '</td>'
           . '<td style="background:#f3f6fa;padding:2mm 3mm"><b>Generado:</b> ' . date('d/m/Y H:i') . '</td></tr>'
           . '<tr><td colspan="4" style="padding:2mm 3mm;color:#5a6072;font-size:8.5pt">Cada fotografía lleva su etiqueta: tipo (ENTRADA o SALIDA), número consecutivo, fecha y hora de registro'
           . ($conLugar ? ' y punto de control' : '') . '. Generado por ' . self::h($usr['nombre'] ?? $usr['usuario'] ?? '') . '.'
           . ($info['partes'] > 1 ? ' <b style="color:#0C447C">Parte ' . $info['parte'] . ' de ' . $info['partes'] . '.</b>' : '')
           . '</td></tr></table>';
        if ($ent) $h .= $this->seccionPdf('ENTRADAS', '#2F6B1E', 'ENTRADA', $ent, $tmp, $conLugar, $info['tot_ent']);
        if ($ent && $sal) $h .= '<pagebreak />';
        if ($sal) $h .= $this->seccionPdf('SALIDAS', '#A32D2D', 'SALIDA', $sal, $tmp, $conLugar, $info['tot_sal']);
        return $h;
    }
}
