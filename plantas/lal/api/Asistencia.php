<?php
require_once __DIR__ . '/lib/xlsx_lector.php';
require_once __DIR__ . '/Planta.php';       // la planta del personal de AVBA en esta copia (ATC III Y IV, CDU)
/**
 * Control de asistencia AVBA: plantas, colaboradores y pase de lista diario.
 *
 * Dos perfiles nuevos en el mismo inicio de sesión:
 *   ASISTENCIA  Pasa lista: en sus plantas (las que le asignan; sin ninguna, en todas) marca a cada
 *               colaborador «Asistió» o «No asistió», hoy o ayer. Funciona sin señal: la pantalla
 *               (asistencia.html) guarda las marcas en el teléfono y las manda después; cada una
 *               lleva su uid y no se duplica.
 *   NOMINA      Administra: plantas, colaboradores, las cuentas de quienes pasan lista y el resumen
 *               de la semana (con Excel). También pasa lista, en cualquier fecha.
 * Administración AVBA (ADMIN) hace todo y además crea las cuentas de NOMINA.
 *
 * Cada marca se guarda (asis_marcas, con quién y a qué hora): la que cuenta es la última
 * (por la hora en que se capturó), así se corrige un error sin perder el historial.
 * Los pagos de nómina e Infonavit se agregan con las fórmulas del Excel del cliente.
 */
final class Asistencia {
    private PDO $pdo;
    public const ROL_LISTA = 'ASISTENCIA';
    public const ROL_NOMINA = 'NOMINA';
    public const ESTADOS = ['A' => 'Asistió', 'F' => 'No asistió'];
    /** Día en que empieza la semana del cálculo de las asistencias de la caseta (porSemanas) y del «desde» de las credenciales
     *  ligadas (1 = lunes … 7 = domingo; date('N')). */
    public const INICIO_SEMANA = 1;
    /** Día en que empieza la semana de la NÓMINA (respuesta del usuario: «La nómina es de domingo a sábado»): la pestaña Semana,
     *  la plantilla de la semana y sus bonos y descuentos (cuidado 35). INICIO_SEMANA no se toca: cambiaría cómo se calculan las
     *  asistencias de la caseta y desde cuándo cuentan las credenciales. */
    public const INICIO_NOMINA = 7;
    private const DIAS_LARGOS = [1 => 'lunes', 2 => 'martes', 3 => 'miércoles', 4 => 'jueves', 5 => 'viernes', 6 => 'sábado', 7 => 'domingo'];
    private const DIAS_CORTOS = [1 => 'lun', 2 => 'mar', 3 => 'mié', 4 => 'jue', 5 => 'vie', 6 => 'sáb', 7 => 'dom'];
    private const MAX_MARCAS = 500;               // por envío

    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    /* ── Perfiles ───────────────────────────────────────────────────────── */
    public static function esLista(?array $usr): bool { return ($usr['rol'] ?? '') === self::ROL_LISTA; }
    public static function esNomina(?array $usr): bool { return ($usr['rol'] ?? '') === self::ROL_NOMINA; }
    /** Plantas, colaboradores, cuentas y resumen: NOMINA y Administración AVBA. */
    public static function puedeAdministrar(?array $usr): bool { return in_array((string)($usr['rol'] ?? ''), [self::ROL_NOMINA, 'ADMIN'], true); }
    public static function puedeMarcar(?array $usr): bool { return in_array((string)($usr['rol'] ?? ''), [self::ROL_LISTA, self::ROL_NOMINA, 'ADMIN'], true); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_plantas (
               id          INT AUTO_INCREMENT PRIMARY KEY,
               nombre      VARCHAR(120) NOT NULL,
               activo      TINYINT(1)   NOT NULL DEFAULT 1,
               creado      DATETIME     NOT NULL,
               actualizado DATETIME     NOT NULL,
               UNIQUE KEY uk_nombre (nombre)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_colaboradores (
               id          INT AUTO_INCREMENT PRIMARY KEY,
               numero      VARCHAR(20)  NULL,
               nombre      VARCHAR(150) NOT NULL,
               planta_id   INT          NOT NULL,
               puesto      VARCHAR(100) NOT NULL DEFAULT '',
               activo      TINYINT(1)   NOT NULL DEFAULT 1,
               creado      DATETIME     NOT NULL,
               actualizado DATETIME     NOT NULL,
               UNIQUE KEY uk_numero (numero),
               KEY idx_planta (planta_id, activo)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_marcas (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               fecha          DATE         NOT NULL,
               colaborador_id INT          NOT NULL,
               planta_id      INT          NOT NULL,
               estado         CHAR(1)      NOT NULL,
               capturado      DATETIME     NOT NULL,
               recibido       DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               KEY idx_fecha (fecha, colaborador_id),
               KEY idx_colaborador (colaborador_id, fecha)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_cuenta_plantas (
               usuario_id INT NOT NULL,
               planta_id  INT NOT NULL,
               PRIMARY KEY (usuario_id, planta_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Cada cambio de planta de un colaborador (para saber en qué planta estaba a la hora de una marca sin señal)
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_cambios_planta (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               colaborador_id  INT          NOT NULL,
               planta_anterior INT          NOT NULL,
               planta_nueva    INT          NOT NULL,
               cuando          DATETIME     NOT NULL,
               usuario         VARCHAR(50)  NOT NULL DEFAULT '',
               KEY idx_colaborador (colaborador_id, cuando)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // La credencial de acceso de cada colaborador (el ID que lee la caseta): con ella, lo que le registra el control de
        // accesos cuenta como asistencia. Nace completa (el hosting no deja ALTER) y nada se borra: quitar una liga es
        // cerrarla. «vigente» vale 1 en la liga abierta y NULL en las cerradas: la llave única deja UNA abierta por
        // credencial (una credencial es de un solo colaborador) y todas las de historial que haga falta.
        // Qué tan al día estaba la lista del teléfono cuando se hizo cada marca (la hora del servidor de la última vez
        // que la bajó): con eso se sabe si quien marcó VIO el registro de la caseta. Tabla aparte: el hosting no deja
        // agregar columnas a asis_marcas.
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_marcas_vio (
               uid   VARCHAR(64) NOT NULL PRIMARY KEY,
               visto DATETIME    NOT NULL
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_credenciales (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               clave          VARCHAR(32)  NOT NULL,
               colaborador_id INT          NOT NULL,
               desde          DATETIME     NOT NULL,
               hasta          DATETIME     NULL,
               vigente        TINYINT(1)   NULL DEFAULT 1,
               nombre_base    VARCHAR(150) NOT NULL DEFAULT '',
               empresa_base   VARCHAR(150) NOT NULL DEFAULT '',
               origen         VARCHAR(12)  NOT NULL DEFAULT '',
               creado         DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               quitado        DATETIME     NULL,
               quitado_por    VARCHAR(50)  NOT NULL DEFAULT '',
               nota           VARCHAR(255) NOT NULL DEFAULT '',
               corte          DATETIME     NULL,
               corte_por      VARCHAR(8)   NOT NULL DEFAULT '',
               UNIQUE KEY uk_vigente (clave, vigente),
               KEY idx_colaborador (colaborador_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Las credenciales de la base del cliente que ya se volvieron colaboradores solos (traerDeLaBase): una sola vez cada
        // una, así quien se dio de baja o se cambió no vuelve a aparecer
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_desde_base (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               clave          VARCHAR(32)  NOT NULL,
               colaborador_id INT          NOT NULL,
               creado         DATETIME     NOT NULL,
               UNIQUE KEY uk_clave (clave),
               KEY idx_colaborador (colaborador_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Los bonos y descuentos de cada colaborador en una semana (la plantilla de la semana: ASIS_SEMANA_CARGAR), para la
        // nómina. Nada se borra: cuenta el último renglón de cada semana y colaborador (por id). Nace completa (sin ALTER).
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_montos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               semana         DATE          NOT NULL,
               colaborador_id INT           NOT NULL,
               bonos          DECIMAL(12,2) NOT NULL DEFAULT 0,
               descuentos     DECIMAL(12,2) NOT NULL DEFAULT 0,
               concepto       VARCHAR(300)  NOT NULL DEFAULT '',
               capturado      DATETIME      NOT NULL,
               usuario        VARCHAR(50)   NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150)  NOT NULL DEFAULT '',
               origen         VARCHAR(20)   NOT NULL DEFAULT '',
               archivo        VARCHAR(150)  NOT NULL DEFAULT '',
               KEY idx_semana (semana, colaborador_id),
               KEY idx_colaborador (colaborador_id, semana)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Local o foráneo de cada colaborador (pedido del usuario: «necesito poner si son locales o foráneos, porque ahí aplica
        // diferente el monto de apoyo»; es fijo de cada persona). Cuenta el último renglón de cada colaborador; sin renglón, local.
        // Nada se borra: queda quién lo cambió, cuándo y desde dónde (colaborador, plantilla, registro). Nace completa (sin ALTER).
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_origen (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               colaborador_id INT          NOT NULL,
               foraneo        TINYINT(1)   NOT NULL DEFAULT 0,
               cambiado       DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               origen         VARCHAR(20)  NOT NULL DEFAULT '',
               KEY idx_colaborador (colaborador_id, id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // El apoyo a los foráneos: pesos por día laborado (los locales no reciben), desde la semana de la nómina que empieza en
        // «desde» (su domingo). Cambiarlo no toca las semanas anteriores: cada semana usa el último que valía en su domingo.
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_apoyo (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               desde          DATE          NOT NULL,
               monto          DECIMAL(10,2) NOT NULL DEFAULT 0,
               cambiado       DATETIME      NOT NULL,
               usuario        VARCHAR(50)   NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150)  NOT NULL DEFAULT '',
               KEY idx_desde (desde, id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Infonavit y otro descuento de cada colaborador (pedido del usuario: «en el perfil de colaboradores debe especificarse si
        // cuenta con Infonavit o con algún otro descuento. Si habilitamos la pestaña de Infonavit, nos permita ingresar algún monto.
        // Todavía no lo tengo claro»). Son fijos de cada persona; el monto es opcional (cómo se descuenta se define con el cálculo
        // de la nómina). Cuenta el último renglón de cada colaborador; nada se borra (queda quién lo cambió y cuándo).
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_descuentos (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               colaborador_id  INT           NOT NULL,
               infonavit       TINYINT(1)    NOT NULL DEFAULT 0,
               infonavit_monto DECIMAL(12,2) NULL,
               otro            TINYINT(1)    NOT NULL DEFAULT 0,
               otro_concepto   VARCHAR(150)  NOT NULL DEFAULT '',
               otro_monto      DECIMAL(12,2) NULL,
               cambiado        DATETIME      NOT NULL,
               usuario         VARCHAR(50)   NOT NULL DEFAULT '',
               usuario_nombre  VARCHAR(150)  NOT NULL DEFAULT '',
               origen          VARCHAR(20)   NOT NULL DEFAULT '',
               KEY idx_colaborador (colaborador_id, id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // El turno de día o de noche de cada colaborador de los puestos que lo tienen (regla puestosConTurno; cuidado 37), desde la
        // semana de la nómina que empieza en «desde» (su domingo; el primero que se le pone, desde siempre). Cada semana usa el último
        // que valía en su domingo: cambiarlo no toca las semanas anteriores. Nada se borra. Nace completa (sin ALTER).
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS asis_turnos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               colaborador_id INT          NOT NULL,
               desde          DATE         NOT NULL,
               turno          CHAR(1)      NOT NULL,
               cambiado       DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               origen         VARCHAR(20)  NOT NULL DEFAULT '',
               KEY idx_colaborador (colaborador_id, desde, id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    private static function hoy(): string { return date('Y-m-d', ControlAccesos::ahora()); }
    private static function ahoraTexto(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    private static function fechaValida($f): bool {
        return is_string($f) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $f, $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1]) && $f >= '2020-01-01';
    }
    private static function masDias(string $f, int $n): string { return date('Y-m-d', strtotime($f . ' 12:00:00') + $n * 86400); }
    private static function sinPermiso(): array { return ['status' => 'error', 'message' => 'Sólo quien administra el control de asistencia puede hacer esto.']; }
    private static function sinAcceso(): array { return ['status' => 'error', 'message' => 'Tu cuenta no tiene acceso al control de asistencia.']; }

    /* ── Plantas de cada cuenta ─────────────────────────────────────────── */

    /** Las plantas (ids) asignadas a una cuenta; vacío = todas. */
    private function plantasAsignadas(int $usuarioId): array {
        $st = $this->pdo->prepare("SELECT planta_id FROM asis_cuenta_plantas WHERE usuario_id = ?");
        $st->execute([$usuarioId]);
        return array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
    }
    /** ¿Puede esta cuenta pasar lista (o consultar) en esa planta? */
    private function puedeEnPlanta(array $usr, int $plantaId): bool {
        if (self::puedeAdministrar($usr)) return true;
        if (!self::esLista($usr)) return false;
        $asig = $this->plantasAsignadas((int)$usr['id']);
        return !$asig || in_array($plantaId, $asig, true);
    }
    /** Las plantas activas que ve esta cuenta, con cuántos colaboradores activos tiene cada una. */
    private function plantasDe(array $usr, bool $conInactivas = false): array {
        $filas = $this->pdo->query(
            "SELECT p.id, p.nombre, p.activo, (SELECT COUNT(*) FROM asis_colaboradores c WHERE c.planta_id = p.id AND c.activo = 1) AS colaboradores
               FROM asis_plantas p ORDER BY p.activo DESC, p.nombre")->fetchAll(PDO::FETCH_ASSOC);
        $asig = self::esLista($usr) ? $this->plantasAsignadas((int)$usr['id']) : [];
        $r = [];
        foreach ($filas as $f) {
            if (!$conInactivas && !(int)$f['activo']) continue;
            if ($asig && !in_array((int)$f['id'], $asig, true)) continue;
            $r[] = ['id' => (int)$f['id'], 'nombre' => (string)$f['nombre'], 'activo' => (bool)$f['activo'], 'colaboradores' => (int)$f['colaboradores']];
        }
        return $r;
    }

    /* ── Inicio: plantas y cifras del día ───────────────────────────────── */

    public function inicio(array $p, array $usr): array {
        if (!self::puedeMarcar($usr)) return self::sinAcceso();
        $this->ligarSeguras();                                             // las credenciales seguras se ligan solas
        $hoy = self::hoy();
        $fecha = self::fechaValida($p['fecha'] ?? null) ? (string)$p['fecha'] : $hoy;
        if (!self::puedeAdministrar($usr) && $fecha !== $hoy && $fecha !== self::masDias($hoy, -1)) $fecha = $hoy;
        $plantas = $this->plantasDe($usr, self::puedeAdministrar($usr) && !empty($p['inactivas']));
        // Cuántos van marcados en cada planta ese día (la última marca de cada colaborador)
        $marcas = $this->ultimasMarcas($fecha, $fecha);
        $col = $this->pdo->query("SELECT id, planta_id, activo FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC);
        $cifras = [];
        foreach ($col as $c) {
            $m = $marcas[(int)$c['id']][$fecha] ?? null;
            if (!(int)$c['activo'] && !$m) continue;
            $pid = (int)$c['activo'] ? (int)$c['planta_id'] : $m['planta_id'];   // activo: su planta de ahora; de baja: la de su marca
            $cifras[$pid] ??= ['A' => 0, 'F' => 0, 'total' => 0];
            $cifras[$pid]['total']++;
            if ($m) $cifras[$pid][$m['estado']]++;
        }
        foreach ($plantas as &$pl) {
            $c = $cifras[$pl['id']] ?? ['A' => 0, 'F' => 0, 'total' => 0];
            $pl['asistieron'] = $c['A']; $pl['faltaron'] = $c['F']; $pl['total'] = $c['total'];
            $pl['sin_marcar'] = max(0, $c['total'] - $c['A'] - $c['F']);
        }
        unset($pl);
        return ['status' => 'success', 'hoy' => $hoy, 'fecha' => $fecha, 'plantas' => $plantas,
                'administra' => self::puedeAdministrar($usr), 'crea_nomina' => ($usr['rol'] ?? '') === 'ADMIN',
                'todas' => self::esLista($usr) ? !$this->plantasAsignadas((int)$usr['id']) : true,
                'inicio_semana' => self::INICIO_SEMANA, 'inicio_nomina' => self::INICIO_NOMINA, 'estados' => self::ESTADOS, 'accesos' => $this->accesosLeidos];
    }

    /* ── Las marcas: la última de cada colaborador en cada día ─────────── */

    /**
     * [colaborador_id][fecha] => {estado, hora, por, planta_id, capturado, origen 'lista' | 'accesos', entro, salio, nota, aviso}
     * Lo marcado en el pase de lista y, de quien tiene su credencial ligada, la asistencia que sale de sus registros
     * del control de accesos (marcasDeAccesos). Entre las dos:
     *   · sin marca a mano, cuenta la automática;
     *   · lo marcado a mano gana si quien marcó TENÍA A LA VISTA el registro de la caseta (se vio y se decidió otra
     *     cosa: p. ej. entró y lo regresaron); si no (el registro llegó después —la caseta sin señal, o llegó tarde a
     *     trabajar—, o se marcó sin señal con una lista vieja), cuenta el registro. Se compara la hora en que el
     *     registro LLEGÓ al servidor con la hora (del servidor) de la lista que tenía el teléfono al marcar ('visto',
     *     asis_marcas_vio); una página anterior no la manda y entonces vale la hora de la marca.
     * Cuando hay una falta a mano y un registro de la caseta el mismo día, 'aviso' lo dice: nunca se resuelve en silencio.
     */
    private function ultimasMarcas(string $desde, string $hasta, ?array $soloColaboradores = null, ?array $auto = null): array {
        if ($soloColaboradores !== null && !$soloColaboradores) return [];
        $sql = "SELECT m.colaborador_id, m.fecha, m.estado, m.capturado, m.usuario_nombre, m.planta_id, v.visto
                  FROM asis_marcas m LEFT JOIN asis_marcas_vio v ON v.uid = m.uid WHERE m.fecha BETWEEN ? AND ?";
        $args = [$desde, $hasta];
        if ($soloColaboradores !== null) {
            $sql .= " AND m.colaborador_id IN (" . implode(',', array_fill(0, count($soloColaboradores), '?')) . ")";
            $args = array_merge($args, array_values($soloColaboradores));
        }
        $st = $this->pdo->prepare($sql . " ORDER BY m.capturado, m.id");
        $st->execute($args);
        $r = [];
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {                  // en orden: la última se queda
            $r[(int)$f['colaborador_id']][(string)$f['fecha']] = ['estado' => (string)$f['estado'], 'capturado' => (string)$f['capturado'],
                'hora' => substr((string)$f['capturado'], 11, 5), 'por' => (string)$f['usuario_nombre'], 'planta_id' => (int)$f['planta_id'],
                'origen' => 'lista', 'entro' => '', 'salio' => '', 'nota' => '', 'aviso' => '',
                // lo que sabía quien marcó: la hora de su lista si el teléfono la mandó (si no, la de la marca)
                'sabia' => $f['visto'] !== null ? min((string)$f['visto'], (string)$f['capturado']) : (string)$f['capturado']];
        }
        // Con un día antes: para avisar del turno de noche que ya contó ayer (abajo)
        if ($auto === null) {
            $auto = $this->marcasDeAccesos(self::masDias($desde, -1), $hasta);
            if ($soloColaboradores !== null) $auto = array_intersect_key($auto, array_flip(array_map('intval', $soloColaboradores)));
        }
        foreach ($auto as $cid => $dias) {
            foreach ($dias as $fecha => $a) {
                if ($fecha < $desde) continue;
                $m = $r[$cid][$fecha] ?? null;
                $que = $a['entro'] !== '' ? 'entrada a las ' . $a['entro'] : 'salida a las ' . $a['salio'];
                if (!$m) $r[$cid][$fecha] = $a;
                elseif ($m['sabia'] >= $a['capturado']) {            // se marcó a mano viendo el registro de la caseta: gana lo marcado
                    $r[$cid][$fecha]['entro'] = $a['entro'];
                    $r[$cid][$fecha]['salio'] = $a['salio'];
                    if ($m['estado'] === 'F') $r[$cid][$fecha]['aviso'] = "Se le marcó «No asistió» y la caseta registró su {$que}.";
                } else {                                             // quien marcó no tenía el registro a la vista: cuenta el registro
                    if ($m['estado'] === 'F') $a['aviso'] = $m['capturado'] < $a['capturado']
                        ? "{$m['por']} le había marcado «No asistió» a las {$m['hora']}, antes de que llegara su {$que}."
                        : "{$m['por']} le marcó «No asistió» a las {$m['hora']} sin tener a la vista su {$que} (sin señal o con la lista sin actualizar): cuenta lo que registró la caseta.";
                    $r[$cid][$fecha] = $a;
                }
            }
        }
        // Turno de noche: quien entró ayer por la tarde sigue trabajando pasada la medianoche. Si entonces se le marca
        // «Asistió» en la lista de «hoy», ese turno ya contó ayer por la caseta: se avisa para que no cuente doble.
        foreach ($r as $cid => $dias) {
            foreach ($dias as $fecha => $m) {
                if ($m['origen'] !== 'lista' || $m['estado'] !== 'A' || $m['entro'] !== '' || $m['salio'] !== '' || $m['aviso'] !== '') continue;
                $entro = self::entradaDeNoche($auto[$cid] ?? [], $fecha, (string)$m['capturado']);
                if ($entro !== '') $r[$cid][$fecha]['aviso'] = "Se le marcó «Asistió» a las {$m['hora']} y la caseta ya contó ese turno el día anterior (entró a las {$entro}): revisa que no cuente doble.";
            }
        }
        return $r;
    }

    /**
     * La hora a la que entró AYER por la tarde quien a la hora $cuando (de la lista de $fecha) sigue en ese turno: su
     * asistencia de la caseta del día anterior es una entrada de SALIDA_SOLA_DESDE en adelante, de hace menos de JORNADA_H horas.
     */
    private static function entradaDeNoche(array $autoDelColaborador, string $fecha, string $cuando): string {
        $ayer = self::masDias($fecha, -1);
        $a = $autoDelColaborador[$ayer] ?? null;
        if (!$a || $a['entro'] === '' || $a['entro'] . ':00' < self::SALIDA_SOLA_DESDE) return '';
        $e = strtotime($ayer . ' ' . $a['entro'] . ':00'); $t = strtotime($cuando);
        return $e !== false && $t !== false && $t >= $e && $t - $e < self::JORNADA_H * 3600 ? (string)$a['entro'] : '';
    }

    /* ── Asistencia automática: los registros del control de accesos ────────
       Quien tiene ligada su credencial de acceso (asis_credenciales) no necesita pase de lista: lo que la caseta le
       registra cuenta como «Asistió». No se copia nada: se calcula al consultar, así un registro borrado o un día
       omitido (Omitidos) se reflejan solos. Las reglas (asistenciasDe, una función sin base de datos, con sus pruebas
       en tests/referencia/php/asistencia_jornadas.php):
         · Cuenta la ENTRADA que empieza una jornada, para el día de calendario de esa entrada. Empieza jornada si no
           hay lecturas antes, si han pasado JORNADA_H horas o más desde la última entrada que contó (el personal
           trabaja turnos de 12 h, de día o de noche: la entrada del día siguiente llega ~24 h después), o si su
           lectura anterior es una SALIDA de hace SALIO_Y_VOLVIO_H horas o más (se fue y volvió a otro turno).
           Mientras no haya contado ninguna entrada, sólo no cuenta la que sigue de cerca a una salida.
           Cada día se calcula siempre con las lecturas de su semana y de la anterior (porSemanas): la lista de un
           día, la semana y el Excel dicen lo mismo de ese día.
           Así el turno de noche que vuelve a entrar de madrugada, o cuya salida se leyó en el carril de entrada, no
           gana el día siguiente; y quien llega antes de las 06:30 a su turno de día sí cuenta ese día.
         · Una SALIDA sin entrada (no se leyó su credencial al entrar, o dobló turno sin salir) cuenta para su día si
           es de SALIDA_SOLA_DESDE en adelante (antes puede ser la del turno de noche de ayer) y ese día no tiene nada.
         · A lo más una asistencia por día: la primera. Las demás lecturas del día no la mueven.
         · No cuentan: una lectura que la validación dejó como de otra persona (OTRO_NOMBRE, cuidado 13), la salida
           que da Administración, ni un registro cuya hora (la del teléfono de la caseta) no es creíble frente a la
           hora en que llegó al servidor: más de TOPE_ADELANTO_MIN adelantada o más de TOPE_ATRASO_DIAS atrasada
           (los mismos topes de las marcas a mano). Tampoco un día que todavía no llega.
         · La planta: la que tenía el colaborador a esa hora. De un dado de baja no cuenta lo posterior a su baja.
           De cada credencial, sólo dentro de su liga (desde/hasta).
         · Quien no pasa su credencial queda sin marca: nunca se pone una falta sola.
       El pase de lista a mano sigue igual para todos y corrige lo automático (ultimasMarcas).
       Lo que estas reglas no ven (se corrige a mano): quien dobla turno sin salir cuenta un solo día salvo que su
       salida sea de tarde; una visita corta en su descanso cuenta como asistencia; quien entró por la tarde sin
       registrar salida y vuelve antes de JORNADA_H horas. */

    /** Lo que dice «quién marcó» cuando la asistencia sale de un registro de la caseta. */
    public const POR_ACCESOS = 'la caseta';
    public const SALIO_Y_VOLVIO_H = 3;
    public const JORNADA_H = ControlAccesos::HORAS_LIMITE;      // 16
    public const SALIDA_SOLA_DESDE = '12:00:00';
    public const TOPE_ADELANTO_MIN = 15;
    public const TOPE_ATRASO_DIAS = 7;
    /** Si no se pudo leer el control de accesos (se avisa en la pantalla: sólo se ven las marcas a mano). */
    private bool $accesosLeidos = true;

    /**
     * Las asistencias que salen de las lecturas de UNA persona, en orden de hora:
     * cada lectura {tipo 'entrada'|'salida', capturado, recibido, origen, resultado, …}.
     * Regresa las lecturas que cuentan, con 'fecha' (el día al que cuentan) y 'notas' (lo que conviene saber).
     * A lo más una por día: la primera.
     */
    public static function asistenciasDe(array $lecturas): array {
        $r = [];
        $prev = null;                    // la lectura anterior de esta persona: [tipo, hora]
        $ancla = null;                   // la hora de la última ENTRADA que contó: de ahí se mide la jornada
        $ultSalida = null;               // la hora de su última salida
        foreach ($lecturas as $l) {
            if (!self::lecturaCreible($l)) continue;                                    // de otra persona, o con una hora no creíble
            $tipo = (string)($l['tipo'] ?? '');
            if ($tipo === 'salida' && ($l['origen'] ?? '') === 'admin') continue;       // la salida que da Administración no es una lectura
            $t = strtotime((string)$l['capturado']);
            $fecha = substr((string)$l['capturado'], 0, 10);
            $volvio = $prev !== null && $prev[0] === 'salida' && $t - $prev[1] >= self::SALIO_Y_VOLVIO_H * 3600;
            $manual = ($l['origen'] ?? '') === 'manual' ? ['ID escrito a mano'] : [];
            if ($tipo === 'entrada') {
                // Mientras ninguna entrada haya contado (lo primero que se le leyó fue una salida), sólo no cuenta la
                // entrada que sigue de cerca a una salida (salió y volvió a entrar)
                $empieza = $prev === null || $volvio
                        || ($ancla !== null ? $t - $ancla >= self::JORNADA_H * 3600 : ($ultSalida === null || $t - $ultSalida >= self::SALIO_Y_VOLVIO_H * 3600));
                if ($empieza && !isset($r[$fecha])) {
                    $r[$fecha] = $l + ['fecha' => $fecha, 'notas' => array_merge($manual, substr((string)$l['capturado'], 11, 8) < '04:00:00' ? ['entró de madrugada'] : [])];
                    $ancla = $t;
                }
                $prev = ['entrada', $t];
            } elseif ($tipo === 'salida') {
                $sinEntrada = $prev === null || $prev[0] === 'salida' || $ancla === null || $t - $ancla >= self::JORNADA_H * 3600;
                if ($sinEntrada && !isset($r[$fecha]) && substr((string)$l['capturado'], 11, 8) >= self::SALIDA_SOLA_DESDE) {
                    $r[$fecha] = $l + ['fecha' => $fecha, 'notas' => array_merge(['sin entrada registrada'], $manual)];
                }
                $prev = ['salida', $t];
                $ultSalida = $t;
            }
        }
        return array_values($r);
    }

    /**
     * ¿Esta lectura dice algo de la persona? No, si la validación la dejó como de otra persona (OTRO_NOMBRE, cuidado 13)
     * o si su hora (la del teléfono de la caseta) no es creíble frente a la hora en que llegó al servidor: más de
     * TOPE_ADELANTO_MIN adelantada o más de TOPE_ATRASO_DIAS atrasada.
     */
    private static function lecturaCreible(array $l): bool {
        if (($l['resultado'] ?? '') === 'OTRO_NOMBRE') return false;
        $t = strtotime((string)$l['capturado']); $llego = strtotime((string)($l['recibido'] ?? $l['capturado']));
        return $t !== false && $llego !== false && $t <= $llego + self::TOPE_ADELANTO_MIN * 60 && $t >= $llego - self::TOPE_ATRASO_DIAS * 86400;
    }

    private const CAMPOS_LIGA = 'id, clave, colaborador_id, desde, hasta, vigente, nombre_base, empresa_base, origen, corte, corte_por';

    /** Las ligas de credenciales: [[id, clave, colaborador_id, desde, hasta, vigente, nombre_base, empresa_base, origen, corte, corte_por]…]. */
    private function ligas(?array $soloColaboradores = null, bool $soloVigentes = false): array {
        $sql = "SELECT " . self::CAMPOS_LIGA . " FROM asis_credenciales";
        $cond = []; $args = [];
        if ($soloColaboradores !== null) {
            if (!$soloColaboradores) return [];
            $cond[] = "colaborador_id IN (" . implode(',', array_fill(0, count($soloColaboradores), '?')) . ")";
            $args = array_values($soloColaboradores);
        }
        if ($soloVigentes) $cond[] = "vigente = 1";
        $st = $this->pdo->prepare($sql . ($cond ? ' WHERE ' . implode(' AND ', $cond) : '') . ' ORDER BY id');
        $st->execute($args);
        return $st->fetchAll(PDO::FETCH_ASSOC);
    }

    /** Todas las ligas con su estado, una sola vez por petición: [ligas, estado]. Se olvida al ligar o quitar. */
    private function ligasConEstado(): array {
        if ($this->memoLigas === null) { $l = $this->ligas(); $this->memoLigas = [$l, $this->estadoDeLigas($l)]; }
        return $this->memoLigas;
    }
    private ?array $memoLigas = null;

    /** Las credenciales ligadas hoy: [clave (ID sin ceros) => colaborador_id]. */
    private function credenciales(?array $soloColaboradores = null): array {
        $r = [];
        foreach ($this->ligas($soloColaboradores, true) as $l) $r[(string)$l['clave']] = (int)$l['colaborador_id'];
        return $r;
    }

    /** ¿Los dos nombres son de la misma persona? Iguales (con los apellidos antes o después) o parecidos (mismoNombre). */
    private static function esLaMisma(string $a, string $b): bool { return self::nombreIgual($a, $b) || self::mismoNombre($a, $b); }

    /**
     * Cómo está cada liga. La base de credenciales del cliente cambia sin que la asistencia se entere, y el nombre del
     * colaborador también se puede cambiar:
     *   'ok'      la credencial sigue siendo de la misma persona
     *   'fuera'   ya no está en la base (sigue contando; se avisa)
     *   'otra'    en la base ahora es de OTRA persona (su nombre ya no es el que tenía al ligarla ni el del colaborador):
     *             deja de contar desde que cambió ('corte'), y se avisa
     *   'nombre'  al colaborador le cambiaron el nombre y ya no es el de esa credencial: deja de contar desde ese cambio
     * Una liga que Administración AVBA hizo a propósito con otro nombre ('forzada') no se revisa por el nombre del colaborador.
     * **El corte se guarda la primera vez que se ve** (asis_credenciales.corte, corte_por) y ya no se mueve: lo que dejó
     * de contar no vuelve a contar porque después alguien edite a esa persona o el cliente la quite de su base. Se
     * quita solo si el nombre vuelve a coincidir. $cambio: la hora del cambio que se está haciendo ahora (cuando avisa
     * quien cambió la base o el nombre); si no, se toma la de la última edición.
     * Sólo las ligas abiertas se revisan contra la base; de una cerrada vale lo que quedó anotado.
     * [id de la liga => {estado, corte}]
     */
    private function estadoDeLigas(array $ligas, ?string $cambio = null): array {
        $r = [];
        if (!$ligas) return $r;
        $abiertas = array_values(array_filter($ligas, fn($l) => $l['vigente'] !== null));
        $base = []; $col = []; $baseLeida = true;
        if ($abiertas) {
            try {
                Personal::asegurarTablas($this->pdo);
                $claves = array_values(array_unique(array_map(fn($l) => (string)$l['clave'], $abiertas)));
                foreach (array_chunk($claves, 500) as $lote) {
                    $st = $this->pdo->prepare("SELECT clave, nombre, actualizado FROM personal WHERE clave IN (" . implode(',', array_fill(0, count($lote), '?')) . ")");
                    $st->execute($lote);
                    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) $base[(string)$f['clave']] = $f;
                }
            } catch (\Throwable $e) { $baseLeida = false; error_log('[asistencia] estadoDeLigas: ' . $e->getMessage()); }
            $ids = array_values(array_unique(array_map(fn($l) => (int)$l['colaborador_id'], $abiertas)));
            foreach (array_chunk($ids, 500) as $lote) {
                $st = $this->pdo->prepare("SELECT id, nombre, actualizado FROM asis_colaboradores WHERE id IN (" . implode(',', array_fill(0, count($lote), '?')) . ")");
                $st->execute($lote);
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) $col[(int)$c['id']] = $c;
            }
        }
        foreach ($ligas as $l) {
            $id = (int)$l['id'];
            $guardado = (string)($l['corte_por'] ?? '');
            $corte = ($l['corte'] ?? null) !== null ? (string)$l['corte'] : null;
            if ($guardado === '' || $corte === null) { $guardado = ''; $corte = null; }
            if ($l['vigente'] === null || !$baseLeida) { $r[$id] = ['estado' => $guardado !== '' ? $guardado : 'ok', 'corte' => $corte]; continue; }
            $c = $col[(int)$l['colaborador_id']] ?? ['nombre' => '', 'actualizado' => null];
            $b = $base[(string)$l['clave']] ?? null;
            $suyo = (string)$c['nombre'];
            // Con qué se compara la base: con el nombre que esa credencial tenía al ligarla (si no estaba en la base, con el del colaborador)
            $antes = (string)$l['nombre_base'] !== '' ? (string)$l['nombre_base'] : $suyo;
            if ($b && !self::esLaMisma($antes, (string)$b['nombre']) && !self::esLaMisma($suyo, (string)$b['nombre'])) $ahora = ['otra', (string)($b['actualizado'] ?? '')];
            elseif (!in_array((string)$l['origen'], ['forzada', self::ORIGEN_PROPIA], true) && (string)$l['nombre_base'] !== '' && !self::esLaMisma($suyo, (string)$l['nombre_base'])
                    && !($b && self::esLaMisma($suyo, (string)$b['nombre']))) $ahora = ['nombre', (string)($c['actualizado'] ?? '')];
            else $ahora = [$b ? 'ok' : 'fuera', ''];
            // Lo anotado manda: una liga cortada por 'otra' sigue cortada aunque la persona ya no esté en la base; un corte
            // se quita sólo si el nombre vuelve a coincidir
            if ($guardado === 'otra' && ($ahora[0] === 'otra' || $ahora[0] === 'fuera')) { $r[$id] = ['estado' => 'otra', 'corte' => $corte]; continue; }
            if ($guardado === 'nombre' && $ahora[0] === 'nombre') { $r[$id] = ['estado' => 'nombre', 'corte' => $corte]; continue; }
            if ($ahora[0] === 'ok' || $ahora[0] === 'fuera') {
                if ($guardado !== '') $this->anotarCorte($id, null, '');
                $r[$id] = ['estado' => $ahora[0], 'corte' => null];
                continue;
            }
            // Un corte nuevo (o uno que cambia de motivo: conserva la hora más antigua)
            $nuevo = $ahora[1] !== '' ? $ahora[1] : self::ahoraTexto();
            if ($cambio !== null && $cambio < $nuevo) $nuevo = $cambio;
            if ($corte !== null && $corte < $nuevo) $nuevo = $corte;
            $this->anotarCorte($id, $nuevo, $ahora[0]);
            $r[$id] = ['estado' => $ahora[0], 'corte' => $nuevo];
        }
        return $r;
    }
    private function anotarCorte(int $id, ?string $corte, string $por): void {
        try { $this->pdo->prepare("UPDATE asis_credenciales SET corte = ?, corte_por = ? WHERE id = ?")->execute([$corte, $por, $id]); }
        catch (\Throwable $e) { error_log('[asistencia] anotarCorte: ' . $e->getMessage()); }
    }

    /**
     * La base de credenciales del cliente acaba de cambiar (Personal::guardar, importar): se anota ahora mismo qué ligas
     * dejaron de ser de su persona, con la hora del cambio.
     */
    public static function alCambiarBase(PDO $pdo): void {
        try { $a = new self($pdo); $a->estadoDeLigas($a->ligas(null, true), self::ahoraTexto()); }
        catch (\Throwable $e) { error_log('[asistencia] alCambiarBase: ' . $e->getMessage()); }
    }

    /**
     * Hasta cuándo cuenta una liga: lo primero entre que se quitó ('hasta') y que dejó de ser de esa persona ('corte'
     * de estadoDeLigas); null si sigue contando.
     */
    private static function finDeLiga(array $liga, array $estado): ?string {
        $fin = $liga['hasta'] !== null ? (string)$liga['hasta'] : null;
        $corte = $estado[(int)$liga['id']]['corte'] ?? null;
        return $corte !== null && ($fin === null || $corte < $fin) ? (string)$corte : $fin;
    }

    /**
     * En qué días tenía cada colaborador una credencial ligada que cuenta: [colaborador_id => [[desde, hasta | null]…]]
     * (días; 'hasta' ya no). Con las ligas de antes también: un día pasado sin nada de quien tenía su credencial es
     * «sin entrada» (no la pasó), no «sin marcar» (nadie le pasó lista), aunque después le hayan cambiado la credencial.
     */
    private function diasConCredencial(): array {
        [$ligas, $estado] = $this->ligasConEstado();
        $r = [];
        foreach ($ligas as $l) {
            $fin = self::finDeLiga($l, $estado);
            if ($fin !== null && $fin <= (string)$l['desde']) continue;                 // anulada: nunca contó
            $r[(int)$l['colaborador_id']][] = [substr((string)$l['desde'], 0, 10), $fin !== null ? substr($fin, 0, 10) : null];
        }
        return $r;
    }
    private static function conCredencialEl(array $ventanas, string $fecha): bool {
        foreach ($ventanas as [$desde, $hasta]) if ($desde <= $fecha && ($hasta === null || $fecha < $hasta)) return true;
        return false;
    }

    /**
     * Las asistencias que salen del control de accesos entre dos días de lista, en orden de hora:
     * [[colaborador_id, fecha, tipo, capturado, recibido, planta_id, clave, usuario_nombre, resultado, origen, notas]…]
     * Nunca lanza: si no se puede leer el control de accesos, regresa [] y lo anota (accesosLeidos).
     */
    private function asistenciasDeAccesos(string $desde, string $hasta): array {
        try {
            $x = $this->lecturasDeLigas($desde, $hasta);
            if ($x === null) return [];
            $hoy = self::hoy();
            $r = [];
            foreach ($x['lecturas'] as $cid => $lista) {
                if (!isset($x['col'][$cid])) continue;
                foreach ($this->porSemanas($lista, $desde, $hasta) as $a) {
                    if ($a['fecha'] > $hoy) continue;
                    $pid = self::plantaDeAsistencia($cid, $a, $x);
                    if ($pid !== null) $r[] = ['colaborador_id' => $cid, 'planta_id' => $pid] + $a;
                }
            }
            usort($r, fn($p, $q) => [$p['capturado'], $p['colaborador_id']] <=> [$q['capturado'], $q['colaborador_id']]);
            return $r;
        } catch (\Throwable $e) {
            error_log('[asistencia] control de accesos: ' . $e->getMessage());
            $this->accesosLeidos = false;
            return [];
        }
    }

    /**
     * Las lecturas de la caseta de las credenciales ligadas, por colaborador y en orden de hora, de la semana anterior a
     * la de $desde hasta $hasta (asistenciasDe necesita saber qué hizo la persona antes). Cada lectura dice si era SUYA
     * ('suya': se leyó mientras esa credencial era de ese colaborador); las demás son de antes de que su credencial
     * empezara a contar y sólo sirven para saber de dónde venía. Lo leído mientras la credencial fue de OTRA persona, o
     * después de que se le quitó, no está. null: no hay ligas, o no se pudo leer el control de accesos (accesosLeidos).
     * Puede lanzar: quien la llama lo atrapa.
     * {lecturas: [cid => [lectura…]], deClave: [clave => [{cid, desde, hasta}…]], col: [cid => colaborador], cambios: [cid => [[cuando, planta_anterior]…]]}
     */
    private function lecturasDeLigas(string $desde, string $hasta): ?array {
        // Siempre con TODAS las ligas: de quién era cada lectura depende de las ligas de los demás (quien pida sólo
        // a unos colaboradores filtra el resultado)
        [$ligas, $estado] = $this->ligasConEstado();
        if (!$ligas) return null;
        if (!ControlAccesos::conTarjeta($this->pdo)) { $this->accesosLeidos = false; return null; }
        Personal::asegurarLecturas($this->pdo);
        $deClave = [];                                   // clave => sus ligas (cada una con su colaborador y sus fechas)
        foreach ($ligas as $l) {
            $fin = self::finDeLiga($l, $estado);
            if ($fin !== null && $fin <= (string)$l['desde']) continue;              // anulada: nunca contó
            $deClave[(string)$l['clave']][] = ['cid' => (int)$l['colaborador_id'], 'desde' => (string)$l['desde'], 'hasta' => $fin];
        }
        if (!$deClave) return null;
        $ids = array_values(array_unique(array_map(fn($l) => (int)$l['colaborador_id'], $ligas)));
        $marca = implode(',', array_fill(0, count($ids), '?'));
        $st = $this->pdo->prepare("SELECT id, planta_id, activo, actualizado FROM asis_colaboradores WHERE id IN ($marca)");
        $st->execute($ids);
        $col = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) $col[(int)$c['id']] = $c;
        $st = $this->pdo->prepare("SELECT colaborador_id, planta_anterior, cuando FROM asis_cambios_planta WHERE colaborador_id IN ($marca) ORDER BY cuando, id");
        $st->execute($ids);
        $cambios = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) $cambios[(int)$c['colaborador_id']][] = [(string)$c['cuando'], (int)$c['planta_anterior']];

        // Entradas Y salidas de esas credenciales. Qué cuenta depende de lo que la persona hizo antes (asistenciasDe),
        // así que cada día se calcula SIEMPRE con las mismas lecturas: las de su semana y la semana anterior. Así la
        // lista de un día, la semana y el Excel dicen lo mismo de ese día, se pida como se pida.
        // «fecha» es el día de calendario del registro y tiene índice. Los textos se comparan en PHP.
        $claves = array_map('strval', array_keys($deClave));
        $st = $this->pdo->prepare(
            "SELECT r.tipo, r.codigo, r.capturado, r.recibido, r.origen, r.usuario_nombre, l.resultado
               FROM accesos_registros r LEFT JOIN accesos_lecturas l ON l.clase = 'R' AND l.uid = r.uid
              WHERE r.fecha BETWEEN ? AND ? AND r.codigo <> ''
                AND TRIM(LEADING '0' FROM r.codigo) IN (" . implode(',', array_fill(0, count($claves), '?')) . ")
                AND " . Omitidos::fuera($this->pdo, 'r.capturado') . "
              ORDER BY r.capturado, r.id");
        $st->execute(array_merge([self::masDias(self::inicioDeSemana($desde), -7), $hasta], $claves));
        $lecturas = [];                                  // por colaborador, en orden
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
            $clave = ControlAccesos::claveId((string)$f['codigo']);
            // De quién era la credencial a esa hora. Lo leído fuera de toda liga (antes de que empezara a contar)
            // sirve a quien la tenga para saber de dónde venía; lo leído mientras fue de OTRA persona, no.
            $cap = (string)$f['capturado'];
            $dueno = null;
            foreach ($deClave[$clave] ?? [] as $lg) if ($cap >= $lg['desde'] && ($lg['hasta'] === null || $cap < $lg['hasta'])) { $dueno = $lg['cid']; break; }
            $vistos = [];
            foreach ($deClave[$clave] ?? [] as $lg) {
                if (isset($vistos[$lg['cid']]) || ($dueno !== null && $dueno !== $lg['cid'])) continue;
                // Sin dueño y de después de que empezó esta liga: es de cuando ya se le había quitado (o cortado).
                // Ya no es suya: no entra en sus jornadas (otra liga posterior del mismo colaborador sí la toma)
                if ($dueno === null && $cap >= $lg['desde']) continue;
                $vistos[$lg['cid']] = true;
                $lecturas[$lg['cid']][] = ['tipo' => (string)$f['tipo'], 'capturado' => (string)$f['capturado'], 'recibido' => (string)$f['recibido'],
                                           'origen' => (string)$f['origen'], 'resultado' => (string)($f['resultado'] ?? ''),
                                           'usuario_nombre' => (string)$f['usuario_nombre'], 'clave' => $clave, 'suya' => $dueno !== null];
            }
        }
        return ['lecturas' => $lecturas, 'deClave' => $deClave, 'col' => $col, 'cambios' => $cambios];
    }

    /**
     * La planta en que cuenta esa asistencia (la que tenía el colaborador a esa hora), o null si no cuenta: fuera de la
     * liga de esa credencial con ese colaborador, o de cuando ya estaba dado de baja. $x: lo de lecturasDeLigas.
     */
    private static function plantaDeAsistencia(int $cid, array $a, array $x): ?int {
        $cap = (string)$a['capturado'];
        $dentro = false;                                 // sólo dentro de la liga de esa credencial con este colaborador
        foreach ($x['deClave'][$a['clave']] ?? [] as $lg) if ($lg['cid'] === $cid && $cap >= $lg['desde'] && ($lg['hasta'] === null || $cap < $lg['hasta'])) { $dentro = true; break; }
        $c = $x['col'][$cid] ?? null;
        if (!$dentro || !$c || (!(int)$c['activo'] && $cap > (string)$c['actualizado'])) return null;     // …y no si ya estaba dado de baja
        $pid = (int)$c['planta_id'];
        foreach ($x['cambios'][$cid] ?? [] as [$cuando, $anterior]) if ($cuando > $cap) { $pid = $anterior; break; }   // la planta de esa hora
        return $pid;
    }

    /**
     * Las asistencias de una persona entre dos días, calculando cada semana (según INICIO_SEMANA) con sus lecturas y
     * las de la semana anterior: el resultado de un día no depende de qué periodo se pidió.
     */
    private function porSemanas(array $lecturas, string $desde, string $hasta): array {
        $r = [];
        for ($sem = self::inicioDeSemana($desde); $sem <= $hasta; $sem = self::masDias($sem, 7)) {
            $ini = self::masDias($sem, -7); $fin = min($hasta, self::masDias($sem, 6));
            $parte = array_values(array_filter($lecturas, fn($l) => ($f = substr((string)$l['capturado'], 0, 10)) >= $ini && $f <= $fin));
            foreach (self::asistenciasDe($parte) as $a) if ($a['fecha'] >= max($desde, $sem) && $a['fecha'] <= $fin) $r[] = $a;
        }
        return $r;
    }

    /**
     * Esas asistencias con la forma de ultimasMarcas: [colaborador_id][fecha] => marca. 'hora' es la de la entrada (o la
     * salida) y 'capturado' la hora en que el registro LLEGÓ al servidor: con ésa se compara contra lo marcado a mano.
     */
    private function marcasDeAccesos(string $desde, string $hasta): array {
        $r = [];
        foreach ($this->asistenciasDeAccesos($desde, $hasta) as $a) $r[$a['colaborador_id']][$a['fecha']] = self::marcaDeAsistencia($a);
        return $r;
    }
    /** Una asistencia de la caseta (con su planta) con la forma de las marcas de ultimasMarcas. */
    private static function marcaDeAsistencia(array $a): array {
        $hora = substr((string)$a['capturado'], 11, 5);
        return ['estado' => 'A', 'capturado' => (string)$a['recibido'], 'hora' => $hora, 'por' => self::POR_ACCESOS . ' (' . $a['tipo'] . ')',
                'planta_id' => $a['planta_id'], 'origen' => 'accesos', 'entro' => $a['tipo'] === 'entrada' ? $hora : '', 'salio' => $a['tipo'] === 'salida' ? $hora : '',
                'nota' => implode(' · ', $a['notas']), 'aviso' => ''];
    }

    /** Ordena por número (como números si lo son) y luego por nombre. */
    private static function ordenar(array &$filas): void {
        usort($filas, function ($a, $b) {
            $na = (string)($a['numero'] ?? ''); $nb = (string)($b['numero'] ?? '');
            if ($na !== '' && $nb !== '' && ($c = strnatcasecmp($na, $nb)) !== 0) return $c;
            if (($na === '') !== ($nb === '')) return $na === '' ? 1 : -1;      // los que tienen número, primero
            return strcmp((string)$a['nombre'], (string)$b['nombre']);
        });
    }

    /** La lista de una planta en un día: cada colaborador con su marca (o sin marcar). */
    public function lista(array $p, array $usr): array {
        if (!self::puedeMarcar($usr)) return self::sinAcceso();
        $this->ligarSeguras();
        $pid = (int)($p['planta_id'] ?? 0);
        $st = $this->pdo->prepare("SELECT id, nombre, activo FROM asis_plantas WHERE id = ?");
        $st->execute([$pid]);
        $planta = $st->fetch(PDO::FETCH_ASSOC);
        if (!$planta) return ['status' => 'error', 'message' => 'Esa planta no existe.'];
        if (!$this->puedeEnPlanta($usr, $pid)) return ['status' => 'error', 'message' => 'Tu cuenta no pasa lista en esa planta.'];
        if (!(int)$planta['activo'] && !self::puedeAdministrar($usr)) return ['status' => 'error', 'message' => 'Esa planta está cerrada.'];
        $hoy = self::hoy();
        $fecha = self::fechaValida($p['fecha'] ?? null) ? (string)$p['fecha'] : $hoy;
        if ($fecha > $hoy) return ['status' => 'error', 'message' => 'Todavía no llega ese día.'];
        if (!self::puedeAdministrar($usr) && $fecha !== $hoy && $fecha !== self::masDias($hoy, -1))
            return ['status' => 'error', 'message' => 'Sólo puedes pasar lista de hoy o de ayer.'];

        // Los activos de la planta, quien ya no está pero tiene marca ese día en esta planta y, para quien administra,
        // quien se dio de baja después de ese día (para corregir sus días sin marcar)
        $admin = self::puedeAdministrar($usr);
        $sig = self::masDias($fecha, 1) . ' 00:00:00';
        // …y quien tiene asistencia de la caseta ese día estando en esta planta (asistencia automática), aunque ya esté de baja
        $auto = $this->marcasDeAccesos(self::masDias($fecha, -1), $fecha);       // con ayer: el turno de noche que sigue (entro_ayer)
        $entraron = [];
        foreach ($auto as $cid => $dias) if (($dias[$fecha]['planta_id'] ?? 0) === $pid) $entraron[] = (int)$cid;
        $st = $this->pdo->prepare("SELECT c.* FROM asis_colaboradores c WHERE (c.planta_id = ? AND c.activo = 1)
                                      OR c.id IN (SELECT m.colaborador_id FROM asis_marcas m WHERE m.fecha = ? AND m.planta_id = ?)"
                                  . ($entraron ? " OR c.id IN (" . implode(',', $entraron) . ")" : '')
                                  . ($admin ? " OR (c.planta_id = ? AND c.activo = 0 AND c.creado < ? AND c.actualizado >= ?)" : ''));
        $st->execute($admin ? [$pid, $fecha, $pid, $pid, $sig, $sig] : [$pid, $fecha, $pid]);
        $col = $st->fetchAll(PDO::FETCH_ASSOC);
        $ids = array_map(fn($c) => (int)$c['id'], $col);
        $marcas = $this->ultimasMarcas($fecha, $fecha, $ids, array_intersect_key($auto, array_flip($ids)));
        $conCredencial = $this->diasConCredencial();                               // quién no necesita pase de lista (su credencial cuenta ese día)
        $tur = $this->turnosDe(self::inicioDeNomina($fecha));                      // (cuidado 37) el turno de día o de noche de esa semana
        $filas = [];
        foreach ($col as $c) {
            $m = $marcas[(int)$c['id']][$fecha] ?? null;
            // Cada quien sale en una sola lista (la misma regla que el inicio y la semana): el activo, en su planta de
            // ahora; el de baja, en la planta de su marca de ese día
            if ((int)$c['activo'] ? (int)$c['planta_id'] !== $pid : ($m && $m['planta_id'] !== $pid)) continue;
            $filas[] = ['id' => (int)$c['id'], 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                        'activo' => (bool)$c['activo'], 'estado' => $m['estado'] ?? '', 'hora' => $m['hora'] ?? '', 'por' => $m['por'] ?? '',
                        'capturado' => $m['capturado'] ?? '',
                        // 'accesos': la asistencia salió de la caseta; 'entro' / 'salio': a qué hora (aunque después se haya marcado
                        // a mano); 'nota': lo que conviene saber de ese registro; 'aviso': una falta a mano con registro de la caseta
                        'origen' => $m['origen'] ?? '', 'entro' => $m['entro'] ?? '', 'salio' => $m['salio'] ?? '', 'nota' => $m['nota'] ?? '', 'aviso' => $m['aviso'] ?? '',
                        // sin marca hoy, pero entró ayer por la tarde y sigue en ese turno (de noche): ese turno ya contó ayer
                        'entro_ayer' => !$m && $fecha === $hoy ? self::entradaDeNoche($auto[(int)$c['id']] ?? [], $fecha, self::ahoraTexto()) : '',
                        // si no se pudo leer el control de accesos no se dice «sin entrada» de nadie
                        'credencial' => $this->accesosLeidos && self::conCredencialEl($conCredencial[(int)$c['id']] ?? [], $fecha)]
                      + self::turnoDeFila((string)$c['puesto'], $tur[(int)$c['id']] ?? null);
        }
        self::ordenarPorPlantaYTurno($filas);                                      // (cuidado 37) día, noche, sin turno, un solo turno
        $resp = ['status' => 'success', 'planta' => ['id' => $pid, 'nombre' => (string)$planta['nombre']], 'fecha' => $fecha, 'hoy' => $hoy, 'colaboradores' => $filas,
                 'accesos' => $this->accesosLeidos,          // false: no se pudo leer el control de accesos (sólo se ven las marcas a mano)
                 'turnos' => self::reglaTurnos()];
        $resp['firma'] = substr(md5(json_encode($resp)), 0, 16);          // sin cambios: sólo se dice (pocos datos)
        // 'ahora': la hora del servidor de esta lista. El teléfono la manda con cada marca ('visto') para que se sepa
        // si quien marcó tenía a la vista el registro de la caseta. No entra en la firma.
        $ahora = self::ahoraTexto();
        if ((string)($p['firma'] ?? '') === $resp['firma']) return ['status' => 'success', 'sin_cambios' => true, 'fecha' => $fecha, 'firma' => $resp['firma'], 'ahora' => $ahora];
        return $resp + ['ahora' => $ahora];
    }

    /** La hora de la marca que manda el teléfono (sin señal puede llegar después); si no es creíble, la del servidor.
     *  Nunca después de que llegó: un reloj adelantado no gana a una corrección hecha después. */
    private static function horaDeMarca(string $c): string {
        $ahora = ControlAccesos::ahora();
        if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $c) && ($t = strtotime($c)) !== false
            && $t <= $ahora + 15 * 60 && $t >= $ahora - 7 * 86400) return date('Y-m-d H:i:s', min($t, $ahora));
        return date('Y-m-d H:i:s', $ahora);
    }

    /**
     * Guarda las marcas que manda el teléfono (varias a la vez, también las de la cola sin señal).
     * Cada una: {uid, colaborador_id, fecha, estado 'A'|'F', capturado, planta_id (donde se pasó la lista)}.
     * Una que ya llegó no se repite. Responde por uid: {ok: true} o {error: '…'} (las que fallan se quedan
     * marcadas en el teléfono).
     * Quien pasa lista, y cualquier marca que llega con la llave de subida (sin sesión), sólo marca el día de la
     * captura o el anterior; la captura se acepta hasta 7 días atrás (la cola sin señal), así que con una llave o
     * una cuenta de pase de lista se alcanza a lo más esa semana: el Excel dice cuándo llegó cada marca.
     * La planta de la marca es la que tenía el colaborador a la hora de la captura (asis_cambios_planta).
     */
    public function marcar(array $p, array $usr): array {
        if (!self::puedeMarcar($usr)) return self::sinAcceso();
        $lista = $p['marcas'] ?? null;
        if (!is_array($lista) || !$lista) return ['status' => 'error', 'message' => 'No llegó ninguna marca.'];
        if (count($lista) > self::MAX_MARCAS) return ['status' => 'error', 'message' => 'Son demasiadas marcas en un solo envío.'];
        $hoy = self::hoy();
        $admin = self::puedeAdministrar($usr);
        $ventana = !$admin || !empty($usr['por_llave']);           // sólo hoy o ayer (respecto a la captura)
        $asig = self::esLista($usr) ? $this->plantasAsignadas((int)$usr['id']) : [];
        $res = [];
        $guardadas = 0;
        $ya = $this->pdo->prepare("SELECT 1 FROM asis_marcas WHERE uid = ?");
        $buscar = $this->pdo->prepare("SELECT id, planta_id, nombre, activo, actualizado FROM asis_colaboradores WHERE id = ?");
        // La planta a una hora: la «anterior» del primer cambio después de esa hora; sin cambios después, la de ahora
        $plantaEn = $this->pdo->prepare("SELECT planta_anterior FROM asis_cambios_planta WHERE colaborador_id = ? AND cuando > ? ORDER BY cuando, id LIMIT 1");
        $insertar = $this->pdo->prepare("INSERT INTO asis_marcas (uid, fecha, colaborador_id, planta_id, estado, capturado, recibido, usuario, usuario_nombre)
                                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $vio = $this->pdo->prepare("INSERT IGNORE INTO asis_marcas_vio (uid, visto) VALUES (?, ?)");
        foreach ($lista as $m) {
            if (!is_array($m)) continue;
            $uid = (string)($m['uid'] ?? '');
            if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) continue;
            $ya->execute([$uid]);
            if ($ya->fetchColumn()) { $res[$uid] = ['ok' => true, 'repetida' => true]; continue; }   // ya había llegado (la cola la reenvió)
            $estado = strtoupper((string)($m['estado'] ?? ''));
            $fecha = (string)($m['fecha'] ?? '');
            $cap = self::horaDeMarca((string)($m['capturado'] ?? ''));
            if (!isset(self::ESTADOS[$estado])) { $res[$uid] = ['error' => 'Marca no válida.']; continue; }
            if (!self::fechaValida($fecha) || $fecha > $hoy) { $res[$uid] = ['error' => 'La fecha de la lista no es válida.']; continue; }
            // Quien pasa lista: el día de la lista es el de la captura o el anterior (la marca de ayer que se olvidó)
            $diaCap = substr($cap, 0, 10);
            if ($ventana && $fecha !== $diaCap && $fecha !== self::masDias($diaCap, -1)) { $res[$uid] = ['error' => 'Sólo se pasa lista de hoy o de ayer.']; continue; }
            $buscar->execute([(int)($m['colaborador_id'] ?? 0)]);
            $c = $buscar->fetch(PDO::FETCH_ASSOC);
            if (!$c) { $res[$uid] = ['error' => 'Ese colaborador ya no existe.']; continue; }
            // La planta donde estaba a la hora de la marca: si lo cambiaron de planta después (la marca llegó tarde,
            // sin señal), la de antes del cambio; si no, la de ahora. No se cree la que diga el teléfono.
            $pid = (int)$c['planta_id'];
            $plantaEn->execute([(int)$c['id'], $cap]);
            if (($antes = $plantaEn->fetchColumn()) !== false) $pid = (int)$antes;
            if ($asig && !in_array($pid, $asig, true)) { $res[$uid] = ['error' => 'Tu cuenta no pasa lista en la planta de esa persona.']; continue; }
            // Dado de baja: sólo lo que se marcó antes de la baja (la cola sin señal); Administración, siempre
            if (!(int)$c['activo'] && !$admin && $cap > (string)$c['actualizado']) { $res[$uid] = ['error' => 'Esa persona ya está dada de baja.']; continue; }
            try {
                $insertar->execute([$uid, $fecha, (int)$c['id'], $pid, $estado, $cap, self::ahoraTexto(), (string)$usr['usuario'], (string)($usr['nombre'] ?? '')]);
                // Qué tan al día estaba su lista (hora del servidor; nunca posterior a ahora). Una página anterior no lo manda.
                $visto = (string)($m['visto'] ?? '');
                if (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $visto) && strtotime($visto) !== false)
                    $vio->execute([$uid, min($visto, self::ahoraTexto())]);
                $guardadas++;
                $res[$uid] = ['ok' => true];
            } catch (\PDOException $e) {
                if ($e->getCode() !== '23000') throw $e;
                $res[$uid] = ['ok' => true, 'repetida' => true];             // ya había llegado (la cola la reenvió)
            }
        }
        return ['status' => 'success', 'resultados' => $res ?: (object)[], 'guardadas' => $guardadas];
    }

    /* ── Plantas (administración) ───────────────────────────────────────── */

    public function plantaGuardar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $id = (int)($p['id'] ?? 0);
        $ahora = self::ahoraTexto();
        if ($id) {
            $st = $this->pdo->prepare("SELECT * FROM asis_plantas WHERE id = ?");
            $st->execute([$id]);
            $pl = $st->fetch(PDO::FETCH_ASSOC);
            if (!$pl) return ['status' => 'error', 'message' => 'Esa planta no existe.'];
        }
        $nombre = array_key_exists('nombre', $p) ? mb_substr(textoEstandar($p['nombre']), 0, 120) : (string)($pl['nombre'] ?? '');
        if ($nombre === '') return ['status' => 'error', 'message' => 'Escribe el nombre de la planta.'];
        $activo = array_key_exists('activo', $p) ? (!empty($p['activo']) ? 1 : 0) : (int)($pl['activo'] ?? 1);
        $st = $this->pdo->prepare("SELECT id FROM asis_plantas WHERE nombre = ? AND id <> ?");
        $st->execute([$nombre, $id]);
        if ($st->fetchColumn()) return ['status' => 'error', 'message' => "Ya hay una planta «{$nombre}»."];
        if (!$id) {
            $this->pdo->prepare("INSERT INTO asis_plantas (nombre, activo, creado, actualizado) VALUES (?, 1, ?, ?)")->execute([$nombre, $ahora, $ahora]);
            return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(), 'message' => "Planta «{$nombre}» agregada."];
        }
        if (!$activo && (int)$pl['activo']) {
            $st = $this->pdo->prepare("SELECT COUNT(*) FROM asis_colaboradores WHERE planta_id = ? AND activo = 1");
            $st->execute([$id]);
            if ($n = (int)$st->fetchColumn())
                return ['status' => 'error', 'message' => "La planta tiene {$n} colaborador" . ($n === 1 ? '' : 'es') . ' activo' . ($n === 1 ? '' : 's') . ': cámbialos de planta o dalos de baja antes de cerrarla.'];
        }
        $this->pdo->prepare("UPDATE asis_plantas SET nombre = ?, activo = ?, actualizado = ? WHERE id = ?")->execute([$nombre, $activo, $ahora, $id]);
        return ['status' => 'success', 'id' => $id, 'message' => "Planta «{$nombre}» " . ($activo ? 'guardada.' : 'cerrada (ya no aparece para pasar lista).')];
    }

    public function plantas(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        return ['status' => 'success', 'plantas' => $this->plantasDe($usr, true)];
    }

    /* ── Colaboradores (administración) ─────────────────────────────────── */

    public function colaboradores(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $this->ligarSeguras();
        $filas = $this->pdo->query("SELECT c.*, p.nombre AS planta FROM asis_colaboradores c LEFT JOIN asis_plantas p ON p.id = c.planta_id")->fetchAll(PDO::FETCH_ASSOC);
        $cred = $this->credencialesConEstado();
        // (CDU, ids.propios) su QR propio va aparte de las credenciales (los carnets del cliente)
        $propios = self::conPropios();
        $qrP = [];
        if ($propios) foreach ($cred as $cid => $l) {
            foreach ($l as $x) if (Planta::idPropio((string)$x['clave'])) $qrP[(int)$cid] = (string)$x['id'];
            $cred[$cid] = array_values(array_filter($l, fn($x) => !Planta::idPropio((string)$x['clave'])));
        }
        // 'credencial_mal': 'otra' la credencial ahora es de otra persona en la base (ya no cuenta) | 'fuera' ya no está en la base
        $mal = function (array $l): string { foreach (['otra', 'nombre', 'fuera'] as $e) foreach ($l as $x) if ($x['estado'] === $e) return $e; return ''; };
        $for = $this->foraneos();                          // local o foráneo (el apoyo por día laborado es sólo de los foráneos)
        $des = $this->descuentosFijos();                   // Infonavit y otro descuento (con quién y cuándo los cambió)
        $tur = $this->turnosDe(self::inicioDeNomina(self::hoy()));   // (cuidado 37) el turno de día o de noche de esta semana
        $r = array_map(fn($c) => ['id' => (int)$c['id'], 'foraneo' => isset($for[(int)$c['id']]), 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                                  'planta_id' => (int)$c['planta_id'], 'planta' => (string)($c['planta'] ?? ''), 'activo' => (bool)$c['activo'],
                                  'credenciales' => array_column($cred[(int)$c['id']] ?? [], 'id'), 'credencial_mal' => $mal($cred[(int)$c['id']] ?? [])]
                                 + self::descuentosDeFila($des[(int)$c['id']] ?? null)
                                 + self::turnoDeFila((string)$c['puesto'], $tur[(int)$c['id']] ?? null)
                                 + (isset($tur[(int)$c['id']]) ? ['turno_cambio' => ['desde' => $tur[(int)$c['id']]['desde'] > self::DESDE_SIEMPRE ? $tur[(int)$c['id']]['desde'] : '',
                                                                                    'cuando' => $tur[(int)$c['id']]['cambiado'], 'por' => $tur[(int)$c['id']]['por']]] : [])
                                 + (isset($des[(int)$c['id']]) ? ['descuentos_cambio' => ['cuando' => $des[(int)$c['id']]['cuando'], 'por' => $des[(int)$c['id']]['por']]] : [])
                                 + ($propios ? ['qr_propio' => $qrP[(int)$c['id']] ?? ''] : []), $filas);
        self::ordenar($r);
        // (CDU) quién ya mandó sus datos con el enlace del registro y se le aprobaron (api/RegistroAvba.php)
        $unQr = Planta::avbaDeLaBase();                   // (TMZ, cuidado 60) un solo QR: el de «Personal por empresa»
        if ($propios || $unQr) { $cr = $this->conRegistro(); foreach ($r as &$x) $x['con_registro'] = isset($cr[$x['id']]); unset($x); }
        $sin = count(array_filter($r, fn($c) => $c['activo'] && !$c['credenciales'] && ($c['qr_propio'] ?? '') === ''));
        $revisar = count(array_filter($r, fn($c) => $c['activo'] && $c['credencial_mal'] !== ''));
        // Cuántos de los activos se agregaron solos de la base del cliente (el personal de AVBA: traerDeLaBase)
        $deBase = array_flip(array_map('intval', $this->pdo->query("SELECT DISTINCT colaborador_id FROM asis_desde_base")->fetchAll(PDO::FETCH_COLUMN)));
        $nBase = count(array_filter($r, fn($c) => $c['activo'] && isset($deBase[$c['id']])));
        return ['status' => 'success', 'colaboradores' => $r, 'sin_credencial' => $sin, 'por_revisar' => $revisar, 'base_credenciales' => count($this->baseDeCredenciales()),
                'de_la_base' => $nBase, 'aviso_planta' => $this->avisoPlanta(), 'turnos' => self::reglaTurnos(),
                // La planta que pone sus IDs y lee QR (CDU): a quien no tiene credencial se le da una («Darles credencial») y se imprime su QR
                'ids_automaticos' => Planta::ids()['automaticos'], 'qr' => Planta::lector() === 'qr']
             // (CDU) el QR propio del personal de AVBA: quién no lo tiene y si los carnets del cliente ya se apagaron
             + ($propios ? ['propios' => true, 'propios_desde' => (int)(Planta::ids()['propios']['desde'] ?? 90001), 'sin_qr_propio' => count(array_filter($r, fn($c) => $c['activo'] && $c['qr_propio'] === '')),
                            'apagados' => self::apagadosInfo($this->pdo), 'carnets_cliente' => count(array_filter($r, fn($c) => $c['activo'] && $c['qr_propio'] !== '' && $c['credenciales'])),
                            // los puestos de la planta (regla puestosAvba): el campo «Puesto» de la ficha los sugiere
                            'puestos' => Planta::puestosAvba()] : [])
             + ($unQr ? ['un_solo_qr' => true, 'puestos' => Planta::puestosAvba()] : []);
    }

    /* ── La credencial de acceso de cada colaborador ─────────────────────────
       Con su credencial ligada, lo que le registra la caseta cuenta como asistencia (marcasDeAccesos).
       La liga es por el ID de la credencial (el número del recuadro azul, sin ceros). El Excel de altas no lo trae:
       se busca por el NOMBRE en la base de credenciales del cliente (la tabla «personal» del control de accesos).
       Sólo lo SEGURO se liga solo (ligarSeguras, una vez por colaborador y nunca otra vez lo que quien administra quitó);
       lo demás, «revisar» lo propone y quien administra confirma.
         seguro   una sola credencial con ese mismo nombre (las mismas palabras, en cualquier orden: «PEREZ LOPEZ, JUAN»
                  = «JUAN PEREZ LOPEZ»), que nadie más tiene, de la empresa de la mayoría: se liga sola (o se propone ya marcada)
         elegir   varias credenciales con ese nombre (homónimos, o la misma persona con dos credenciales), un nombre
                  parecido (más corto, o una letra distinta), otra empresa, o dos colaboradores que se llaman igual:
                  se enseñan para elegir a mano (con cuánto se ha usado cada una en la caseta)
         sin      nadie con ese nombre en la base
       De la base del cliente sólo se enseña lo de quien se llama como el colaborador (su ID y su empresa).
       Cada liga guarda desde cuándo cuenta ('desde': las entradas anteriores no cuentan) y cómo se llamaba esa
       credencial en la base ('nombre_base'): si el cliente cambia su base y ese ID pasa a ser de otra persona, la liga
       deja de contar sola (estadoDeLigas). Quitar una liga no la borra: queda cerrada, con quién y cuándo
       (sin «conservar», como si nunca hubiera sido suya: sus registros dejan de contar también hacia atrás). */

    /**
     * El nombre para saber si dos son IGUALES: sus palabras en el mismo orden, empezando por donde sea. Así «VILLARREAL
     * DUARTE, RAMIRO ESTEBAN» (como viene en la base del cliente) y «RAMIRO ESTEBAN VILLARREAL DUARTE» dan lo mismo, pero
     * «JUAN PEREZ LOPEZ» y «JUAN LOPEZ PEREZ» (los apellidos al revés: otra persona) no. Es la más chica de sus rotaciones.
     */
    private static function claveDeRotacion(string $n): string {
        $w = array_values(array_filter(explode(' ', str_replace('Ñ', 'N', self::claveNombre($n))), fn($x) => $x !== ''));
        if (!$w) return '';
        $mejor = null;
        for ($i = 0, $c = count($w); $i < $c; $i++) {
            $r = implode(' ', array_merge(array_slice($w, $i), array_slice($w, 0, $i)));
            if ($mejor === null || strcmp($r, $mejor) < 0) $mejor = $r;
        }
        return $mejor;
    }
    /** ¿Es el mismo nombre (las mismas palabras en el mismo orden, con los apellidos antes o después)? */
    private static function nombreIgual(string $a, string $b): bool {
        $ka = self::claveDeRotacion($a);
        return $ka !== '' && $ka === self::claveDeRotacion($b);
    }

    /** La base de credenciales del cliente: [clave => {clave, id (como se muestra), nombre, empresa}]. */
    private function baseDeCredenciales(): array {
        if ($this->base === null) {
            $this->base = [];
            try {
                Personal::asegurarTablas($this->pdo);
                foreach ($this->pdo->query("SELECT clave, nombre, empresa FROM personal")->fetchAll(PDO::FETCH_ASSOC) as $f) {
                    if (trim((string)$f['nombre']) === '') continue;
                    if (Planta::idPropio((string)$f['clave'])) continue;      // (CDU) un QR propio de AVBA no es de la base del cliente
                    $this->base[(string)$f['clave']] = ['clave' => (string)$f['clave'], 'id' => Personal::idMostrado((string)$f['clave']),
                                                        'nombre' => (string)$f['nombre'], 'empresa' => (string)$f['empresa']];
                }
            } catch (\Throwable $e) { error_log('[asistencia] base de credenciales: ' . $e->getMessage()); }
        }
        return $this->base;
    }
    private ?array $base = null;

    /** Los días (de los últimos 60) en que la caseta leyó cada credencial: [clave => [fecha => true]]. Para elegir entre dos con el mismo nombre. */
    private function diasDeUso(array $claves): array {
        $claves = array_values(array_unique(array_map('strval', $claves)));
        try {
            if (!$claves || !ControlAccesos::conTarjeta($this->pdo)) return [];
            $st = $this->pdo->prepare(
                "SELECT codigo, fecha FROM accesos_registros
                  WHERE fecha >= ? AND codigo <> '' AND TRIM(LEADING '0' FROM codigo) IN (" . implode(',', array_fill(0, count($claves), '?')) . ")
                    AND " . Omitidos::fuera($this->pdo, 'capturado'));
            $st->execute(array_merge([self::masDias(self::hoy(), -60)], $claves));
            $r = [];
            while ($f = $st->fetch(PDO::FETCH_ASSOC)) $r[ControlAccesos::claveId((string)$f['codigo'])][(string)$f['fecha']] = true;
            return $r;
        } catch (\Throwable $e) { error_log('[asistencia] uso de credenciales: ' . $e->getMessage()); return []; }
    }

    /** Las credenciales ligadas hoy a cada colaborador, con su estado: [colaborador_id => [{clave, id, estado, desde}…]]. */
    private function credencialesConEstado(?array $soloColaboradores = null): array {
        [$ligas, $estado] = $this->ligasConEstado();
        $solo = $soloColaboradores !== null ? array_flip(array_map('intval', $soloColaboradores)) : null;
        $r = [];
        foreach ($ligas as $l) {
            if ($l['vigente'] === null || ($solo !== null && !isset($solo[(int)$l['colaborador_id']]))) continue;
            $r[(int)$l['colaborador_id']][] = ['clave' => (string)$l['clave'], 'id' => Personal::idMostrado((string)$l['clave']),
                                               'estado' => $estado[(int)$l['id']]['estado'] ?? 'ok', 'desde' => substr((string)$l['desde'], 0, 10),
                                               'origen' => (string)$l['origen']];      // 'auto': se ligó sola (ligarSeguras)
        }
        return $r;
    }

    private const MAX_PARECIDOS = 5;

    /** Lo que se propone ligar (antes liga sola lo seguro: ligarSeguras). */
    public function credencialesRevisar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $this->ligarSeguras();
        $r = $this->propuestas(true);
        $hoy = self::hoy();
        return ['status' => 'success', 'base' => count($r['base']), 'empresa' => $r['empresa'], 'cuenta' => $r['cuenta'], 'colaboradores' => $r['filas'],
                'hoy' => $hoy, 'desde' => self::inicioDeSemana($hoy)];
    }

    /**
     * «Darles credencial»: la planta que pone sus IDs (CDU; Planta::ids). Pedido del usuario: la asistencia de AVBA se va a
     * llevar en CDU, donde AVBA pone los IDs y sus QR. Cada colaborador activo sin credencial ligada, y sin nadie con su nombre
     * en la base del personal, entra a esa base (Personal y permisos) con el siguiente ID, su nombre, la empresa de AVBA
     * (empresaParaNuevas) y su puesto, y su credencial queda ligada (origen «nueva»): desde que pase su QR por la caseta, su
     * asistencia se marca sola. Quien se llama igual o parecido a alguien de la base (como en «Ligar credenciales») puede ser
     * esa misma persona: no se le da otra salvo que se confirme que es otra persona (otra_persona). Después se imprimen sus QR.
     *   {ids: [colaborador_id…] (sin ids: todos los que no tienen), modo: revisar | aplicar, otra_persona: [colaborador_id…]}
     * Responde nuevas [{id, nombre, planta, puesto, codigo}] (al revisar, el ID que le tocaría; al aplicar, el que quedó),
     * en_base [{id, nombre, planta, puesto, nota, candidatos}] (a quién se parece: ID, nombre y empresa), omitidos
     * [{id, nombre, motivo}] y, al aplicar, qr (sus IDs para qr.html: «10006-10013»).
     */
    public const MAX_NUEVAS = 300;
    /** La empresa del personal de AVBA al que se le da credencial cuando la base no tiene a nadie de AVBA (ver empresaParaNuevas). */
    public const EMPRESA_NUEVAS = 'AVBA INSPECTIONS';
    public function credencialesNuevas(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        if (!Planta::ids()['automaticos']) {
            return ['status' => 'error', 'message' => 'En esta planta el ID es el de la credencial que da el cliente: búscala con «Ligar credenciales» o escribe su número en la ficha del colaborador.'];
        }
        $aplicar = ($p['modo'] ?? '') === 'aplicar';
        $pedidos = array_values(array_unique(array_filter(array_map('intval', (array)($p['ids'] ?? [])), fn($x) => $x > 0)));
        if (count($pedidos) > self::MAX_NUEVAS) return ['status' => 'error', 'message' => 'Hasta ' . self::MAX_NUEVAS . ' colaboradores a la vez.'];
        $otra = array_flip(array_map('intval', (array)($p['otra_persona'] ?? [])));
        // Dos personas que tocan «Darles credencial» a la vez: la segunda espera y ya ve ligados a los que la primera les dio
        // la suya (si no, alguien quedaría con dos credenciales y dos veces en la base)
        $candado = '';
        if ($aplicar) {
            $candado = (string)$this->pdo->query("SELECT CONCAT(DATABASE(), '.asis_credencial_nueva')")->fetchColumn();
            if ((int)$this->pdo->query("SELECT GET_LOCK(" . $this->pdo->quote($candado) . ", 15)")->fetchColumn() !== 1) {
                return ['status' => 'error', 'message' => 'En este momento alguien más está dando credenciales: inténtalo de nuevo en un momento.'];
            }
        }
        try {
            // (CDU, ids.propios) el QR propio del personal de AVBA, aparte de la base del cliente
            return self::conPropios() ? $this->qrPropiosDar($p, $usr) : $this->credencialesNuevasCon($p, $usr, $aplicar, $pedidos, $otra);
        } finally {
            if ($candado !== '') { try { $this->pdo->query("SELECT RELEASE_LOCK(" . $this->pdo->quote($candado) . ")"); } catch (\Throwable $e) { } }
        }
    }
    private function credencialesNuevasCon(array $p, array $usr, bool $aplicar, array $pedidos, array $otra): array {
        $this->ligarSeguras();                         // lo seguro primero: quien ya está en la base con su mismo nombre queda ligado
        $r = $this->propuestas(false);
        $filas = [];
        foreach ($r['filas'] as $f) $filas[(int)$f['id']] = $f;
        $todos = [];
        foreach ($this->pdo->query("SELECT id, nombre, activo FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC) as $c) $todos[(int)$c['id']] = $c;
        if (!$pedidos) foreach ($filas as $cid => $f) if ($f['estado'] !== 'ligado') $pedidos[] = $cid;
        $nuevas = []; $enBase = []; $omitidos = [];
        foreach ($pedidos as $cid) {
            $c = $todos[$cid] ?? null;
            $f = $filas[$cid] ?? null;                 // sólo los activos
            if (!$c) { $omitidos[] = ['id' => $cid, 'nombre' => '', 'motivo' => 'Ese colaborador ya no existe.']; continue; }
            if (!$f) { $omitidos[] = ['id' => $cid, 'nombre' => (string)$c['nombre'], 'motivo' => 'Está dado de baja.']; continue; }
            if ($f['estado'] === 'ligado') {
                $omitidos[] = ['id' => $cid, 'nombre' => $f['nombre'], 'motivo' => 'Ya tiene su credencial (' . implode(', ', array_column($f['ligadas'], 'id')) . ').'];
                continue;
            }
            if (($f['candidatos'] || $f['muchos']) && !isset($otra[$cid])) {
                $enBase[] = ['id' => $cid, 'nombre' => $f['nombre'], 'planta' => $f['planta'], 'puesto' => $f['puesto'],
                             'nota' => $f['muchos'] ? 'Hay varias personas en la base con un nombre parecido.' : '',
                             'candidatos' => array_map(fn($x) => ['id' => $x['id'], 'nombre' => $x['nombre'], 'empresa' => $x['empresa'], 'igual' => $x['igual'],
                                                                  'de_otro' => $x['de_otro']], $f['candidatos'])];
                continue;
            }
            $nuevas[] = ['id' => $cid, 'nombre' => $f['nombre'], 'planta' => $f['planta'], 'puesto' => $f['puesto'], 'codigo' => ''];
        }
        // Los IDs van en el orden de sus nombres (como la lista de colaboradores): la hoja de sus QR sale en ese orden. Los que se
        // confirmaron como otra persona van al final: así los de la revisión reciben justo el ID que se les enseñó
        usort($nuevas, fn($a, $b) => (isset($otra[$a['id']]) <=> isset($otra[$b['id']])) ?: strcmp(self::claveNombre($a['nombre']), self::claveNombre($b['nombre'])) ?: $a['id'] <=> $b['id']);
        $empresa = $this->empresaParaNuevas();
        $per = new Personal($this->pdo);
        $res = ['status' => 'success', 'modo' => $aplicar ? 'aplicar' : 'revisar', 'empresa' => $empresa, 'en_base' => $enBase, 'omitidos' => $omitidos];
        if (!$aplicar || !$nuevas) {
            $sig = $per->siguienteId();
            foreach ($nuevas as $i => &$x) $x['codigo'] = Personal::idMostrado((string)($sig + $i));
            unset($x);
            return $res + ['nuevas' => $nuevas, 'message' => $aplicar ? 'No hay a quién darle credencial.' : ''];
        }
        // A cada uno su ID (en el orden de la lista) y, en cuanto queda en la base, su credencial ligada
        $desde = self::desdeDeLiga(null);
        $quien = (string)($usr['nombre'] ?? $usr['usuario'] ?? '');
        $sinLigar = [];                                // quedó en la base con su ID, pero su liga no se pudo guardar (se dice)
        if (Planta::avbaDeLaBase()) {                  // (TMZ, cuidado 60) entran también a «Personal por empresa»: un solo QR y una sola lista
            $hechas = ['codigos' => []];
            foreach ($nuevas as $i => $x) {
                $h = $this->qrDeLaBase((int)$x['id'], $x['nombre'], $usr);
                if (empty($h['codigo'])) { $hechas['error'] = 'No se pudo con ' . $x['nombre'] . ': ' . ($h['error'] ?? 'inténtalo de nuevo') . '.'; break; }
                $hechas['codigos'][$i] = $h['codigo'];
            }
        } else $hechas = $per->agregarConIdsNuevos(array_map(fn($x) => ['nombre' => $x['nombre'], 'empresa' => $empresa, 'cargo' => $x['puesto']], $nuevas), $quien,
            function (int $i, string $clave) use ($nuevas, $desde, $empresa, $usr, &$sinLigar) {
                $this->baseDeCredenciales();
                $this->base[$clave] = ['clave' => $clave, 'id' => Personal::idMostrado($clave), 'nombre' => mb_substr(textoEstandar($nuevas[$i]['nombre']), 0, 150), 'empresa' => $empresa];
                try {
                    if (!$this->ligar((int)$nuevas[$i]['id'], $clave, $desde, 'nueva', $usr)) $sinLigar[$i] = true;
                } catch (\Throwable $e) { error_log('[asistencia] credencial nueva sin ligar: ' . $e->getMessage()); $sinLigar[$i] = true; }
            });
        $quedaron = [];
        foreach ($hechas['codigos'] as $i => $codigo) $quedaron[] = ['codigo' => $codigo, 'ligada' => !isset($sinLigar[$i])] + $nuevas[$i];
        if ($sinLigar) {
            $hechas['error'] = trim(($hechas['error'] ?? '') . ' ' . (count($sinLigar) === 1 ? 'A 1 no se le pudo ligar su credencial' : 'A ' . count($sinLigar) . ' no se les pudo ligar su credencial')
                                  . ' (ya está en la base con su ID): hazlo en «Ligar credenciales».');
        }
        $nums = array_map(fn($x) => (int)$x['codigo'], $quedaron);
        $seguidos = $nums && max($nums) - min($nums) + 1 === count($nums);
        $qr = !$nums ? '' : ($seguidos && count($nums) > 2 ? min($nums) . '-' . max($nums) : implode(',', $nums));
        $n = count($quedaron);
        $cuales = $n > 2 && $seguidos ? 'de la ' . $quedaron[0]['codigo'] . ' a la ' . $quedaron[$n - 1]['codigo']
                : ($n > 1 ? 'la ' . implode(', la ', array_column(array_slice($quedaron, 0, -1), 'codigo')) . ' y la ' . $quedaron[$n - 1]['codigo'] : '');
        $msg = !$n ? '' : ($n === 1 ? 'Listo: ' . $quedaron[0]['nombre'] . ' ya tiene su credencial, la ' . $quedaron[0]['codigo'] . '. Imprime su QR y pégalo en su credencial: desde que lo pase por la caseta, su asistencia se marca sola.'
                                    : 'Listo: ' . $n . ' credenciales nuevas, ' . $cuales . '. Imprime sus QR y pégalos en sus credenciales: desde que los pasen por la caseta, su asistencia se marca sola.');
        if (!empty($hechas['error'])) {
            return ['status' => $n ? 'success' : 'error', 'nuevas' => $quedaron, 'qr' => $qr, 'message' => trim($msg . ' ' . $hechas['error'])] + $res;
        }
        return ['nuevas' => $quedaron, 'qr' => $qr, 'message' => $msg] + $res;
    }

    /* ── El QR PROPIO del personal de AVBA (regla ids.propios de la planta: CDU) ─────────────────────────────────────────────
       Pedido del usuario: «que se pueda dar de alta al personal únicamente de AVBA. Se le asigne un QR automáticamente y funcione
       para ingresos y egresos, que sea independiente a lo de la base, porque de hecho ya no vamos a utilizar el QR de la base para
       AVBA, solo vamos a utilizar el propio para tener un control total de nuestro personal». Respuestas: se da de alta aquí
       (Colaboradores); los carnets del cliente siguen sirviendo hasta que se apaguen con un botón; el QR nuevo empieza de cero (sin
       fotografía ni permisos). Cada colaborador activo recibe al darlo de alta su ID (del 90001 en adelante: Personal::agregarPropio)
       ligado con origen «propia»; con su nombre y su puesto (al cambiarlos aquí, cambian en la base) y, al darlo de baja, sale de la
       base (al reactivarlo vuelve con el MISMO QR). Ya no se agrega solo el personal de AVBA de la base del cliente (traerDeLaBase). */
    public const ORIGEN_PROPIA = 'propia';
    public static function conPropios(): bool { return Planta::ids()['propios'] !== null; }
    /** El QR propio de cada colaborador (los vigentes): [colaborador_id => clave]. */
    private function qrPropios(?array $soloColaboradores = null): array {
        $r = [];
        $unQr = Planta::avbaDeLaBase();                   // (TMZ, cuidado 60) el suyo es el que tiene ligado, el de la base por empresa
        foreach ($this->ligas($soloColaboradores, true) as $l) if ($unQr ? !isset($r[(int)$l['colaborador_id']]) : Planta::idPropio((string)$l['clave'])) $r[(int)$l['colaborador_id']] = (string)$l['clave'];
        return $r;
    }
    /**
     * (TMZ, cuidado 60) El QR de un colaborador es el que ya tiene en «Personal por empresa» (la empresa AVBA): se busca por su nombre y se
     * liga; si no está, se agrega ahí, apto, y se liga el que reciba. Nunca se le da un segundo QR. ['codigo', 'nuevo'?] o ['error' => …].
     */
    private const QR_DE_SIEMPRE = '2020-01-01 00:00:00';     // el QR de alguien nunca pasa a otra persona: sus lecturas de antes de abrir la nómina también son sus días
    private function qrDeLaBase(int $cid, string $nombre, array $usr): array {
        $ya = $this->qrPropios([$cid])[$cid] ?? '';
        if ($ya !== '') return ['codigo' => Personal::idMostrado($ya), 'ya' => true];
        $base = new BaseEmpresas($this->pdo);
        $de = array_map('strval', $this->pdo->query("SELECT clave FROM asis_credenciales WHERE vigente = 1")->fetchAll(PDO::FETCH_COLUMN));
        $suyas = array_values(array_filter(array_map('strval', array_keys(array_filter($base->deAvba(), fn($n) => self::nombreIgual($n, $nombre)))), fn($c) => !in_array($c, $de, true)));
        if (count($suyas) > 1) return ['error' => 'en «Personal por empresa» hay dos personas de AVBA con ese nombre: elige la suya en «Ligar credenciales»'];
        $clave = $suyas[0] ?? ''; $nuevo = $clave === '';
        if ($nuevo) {
            $h = $base->agregarAvba($nombre, $usr);
            if (($h['status'] ?? '') !== 'success') return ['error' => (string)($h['message'] ?? 'no se pudo agregar a «Personal por empresa»')];
            $clave = (string)$h['id'];
        }
        $this->base = null;
        // La primera vez cuenta todo lo que ya pasó con él; si se le dio de baja y regresa, desde esta semana (lo de en medio no se le paga)
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM asis_credenciales WHERE colaborador_id = ?"); $st->execute([$cid]);
        if (!$this->ligar($cid, $clave, (int)$st->fetchColumn() ? self::desdeDeLiga(null) : self::QR_DE_SIEMPRE, $nuevo ? 'nueva' : 'igual', $usr)) return ['error' => 'su QR ' . Personal::idMostrado($clave) . ' se acaba de ligar a otra persona: vuelve a intentarlo'];
        return ['codigo' => Personal::idMostrado($clave)] + ($nuevo ? ['nuevo' => true] : []);
    }
    /**
     * Le da su QR propio a un colaborador activo (si no lo tiene ya): entra a la base con su nombre, la empresa de AVBA y su puesto,
     * y su QR queda ligado desde hoy. Si ya tuvo uno (se le dio de baja), vuelve con ése. ['codigo' => '90001'] o ['error' => …].
     */
    /** (El registro por enlace: api/RegistroAvba.php) el QR que se le apartó al registrarse: darQrPropio lo usa si no tuvo otro */
    private string $qrPreferido = '';
    private function darQrPropio(int $cid, string $nombre, string $puesto, array $usr): array {
        $ya = $this->qrPropios([$cid])[$cid] ?? '';
        if ($ya !== '') return ['codigo' => Personal::idMostrado($ya), 'ya' => true];
        // ¿Ya tuvo uno? (se le dio de baja y se reactivó): el mismo, si sigue libre; si no, el que se le apartó al registrarse
        $antes = '';
        $st = $this->pdo->prepare("SELECT clave FROM asis_credenciales WHERE colaborador_id = ? ORDER BY id DESC");
        $st->execute([$cid]);
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $cl) if (Planta::idPropio((string)$cl)) { $antes = (string)$cl; break; }
        if ($antes === '' && $this->qrPreferido !== '' && Planta::idPropio($this->qrPreferido)) $antes = $this->qrPreferido;
        if ($antes !== '') {
            $st = $this->pdo->prepare("SELECT (SELECT COUNT(*) FROM personal WHERE clave = ?) + (SELECT COUNT(*) FROM asis_credenciales WHERE clave = ? AND vigente = 1)");
            $st->execute([$antes, $antes]);
            if ((int)$st->fetchColumn() > 0) $antes = '';
        }
        $quien = (string)($usr['nombre'] ?? $usr['usuario'] ?? '');
        $hecho = (new Personal($this->pdo))->agregarPropio($nombre, $this->empresaParaNuevas(), $puesto, $quien, $antes);
        if (empty($hecho['codigo'])) return ['error' => $hecho['error'] ?? 'No se pudo poner su QR.'];
        $this->base = null;
        if (!$this->ligar($cid, (string)$hecho['clave'], self::hoy() . ' 00:00:00', self::ORIGEN_PROPIA, $usr)) return ['error' => 'Su QR ' . $hecho['codigo'] . ' se acaba de ligar a otra persona: vuelve a intentarlo.'];
        if (self::apagadosInfo($this->pdo)) Personal::tocarPropios($this->pdo);   // sus carnets del cliente ya no sirven
        return ['codigo' => (string)$hecho['codigo'], 'nuevo' => true];
    }
    /**
     * «Darles su QR de AVBA»: a los colaboradores activos que no lo tienen (los de antes de la regla). Con `ids`, sólo a ésos.
     * {ids?, modo: revisar | aplicar}. Responde como credencialesNuevas: nuevas [{id, nombre, planta, puesto, codigo}], en_base [],
     * omitidos [{id, nombre, motivo}] y, al aplicar, qr (sus IDs para qr.html).
     */
    private function qrPropiosDar(array $p, array $usr): array {
        $aplicar = ($p['modo'] ?? '') === 'aplicar';
        $pedidos = array_values(array_unique(array_filter(array_map('intval', (array)($p['ids'] ?? [])), fn($x) => $x > 0)));
        if (count($pedidos) > self::MAX_NUEVAS) return ['status' => 'error', 'message' => 'Hasta ' . self::MAX_NUEVAS . ' colaboradores a la vez.'];
        $todos = [];
        foreach ($this->pdo->query("SELECT c.id, c.nombre, c.puesto, c.activo, p.nombre AS planta FROM asis_colaboradores c LEFT JOIN asis_plantas p ON p.id = c.planta_id")->fetchAll(PDO::FETCH_ASSOC) as $c) $todos[(int)$c['id']] = $c;
        $tienen = $this->qrPropios();
        if (!$pedidos) foreach ($todos as $cid => $c) if ((int)$c['activo'] && !isset($tienen[$cid])) $pedidos[] = $cid;
        $nuevas = []; $omitidos = [];
        foreach ($pedidos as $cid) {
            $c = $todos[$cid] ?? null;
            if (!$c) { $omitidos[] = ['id' => $cid, 'nombre' => '', 'motivo' => 'Ese colaborador ya no existe.']; continue; }
            if (!(int)$c['activo']) { $omitidos[] = ['id' => $cid, 'nombre' => (string)$c['nombre'], 'motivo' => 'Está dado de baja.']; continue; }
            if (isset($tienen[$cid])) { $omitidos[] = ['id' => $cid, 'nombre' => (string)$c['nombre'], 'motivo' => 'Ya tiene su QR de AVBA (' . Personal::idMostrado($tienen[$cid]) . ').']; continue; }
            $nuevas[] = ['id' => $cid, 'nombre' => (string)$c['nombre'], 'planta' => (string)($c['planta'] ?? ''), 'puesto' => (string)$c['puesto'], 'codigo' => ''];
        }
        usort($nuevas, fn($a, $b) => strcmp(self::claveNombre($a['nombre']), self::claveNombre($b['nombre'])) ?: $a['id'] <=> $b['id']);
        $res = ['status' => 'success', 'modo' => $aplicar ? 'aplicar' : 'revisar', 'propios' => true, 'empresa' => $this->empresaParaNuevas(), 'en_base' => [], 'omitidos' => $omitidos];
        if (!$aplicar || !$nuevas) {
            $sig = (new Personal($this->pdo))->siguientePropio();
            foreach ($nuevas as $i => &$x) $x['codigo'] = Personal::idMostrado((string)($sig + $i));
            unset($x);
            return $res + ['nuevas' => $nuevas, 'message' => $aplicar ? 'Todos ya tienen su QR de AVBA.' : ''];
        }
        $quedaron = []; $errores = [];
        foreach ($nuevas as $x) {
            $h = $this->darQrPropio((int)$x['id'], $x['nombre'], $x['puesto'], $usr);
            if (!empty($h['codigo'])) $quedaron[] = ['codigo' => $h['codigo'], 'ligada' => true] + $x;
            else { $errores[] = $x['nombre'] . ': ' . ($h['error'] ?? 'no se pudo'); break; }   // (lo demás, al volver a intentarlo)
        }
        $nums = array_map(fn($x) => (int)$x['codigo'], $quedaron);
        $seguidos = $nums && max($nums) - min($nums) + 1 === count($nums);
        $qr = !$nums ? '' : ($seguidos && count($nums) > 2 ? min($nums) . '-' . max($nums) : implode(',', $nums));
        $n = count($quedaron);
        $cuales = $seguidos ? 'del ' . Personal::idMostrado((string)min($nums)) . ' al ' . Personal::idMostrado((string)max($nums)) : implode(', ', array_column($quedaron, 'codigo'));
        $msg = !$n ? '' : ($n === 1 ? 'Listo: ' . $quedaron[0]['nombre'] . ' ya tiene su QR de AVBA, el ' . $quedaron[0]['codigo'] . '. Imprímelo: sirve en la caseta para sus entradas y salidas y su asistencia se marca sola.'
                                    : 'Listo: ' . $n . ' QR de AVBA nuevos (' . $cuales . '). Imprímelos: sirven en la caseta para sus entradas y salidas y su asistencia se marca sola.');
        if ($errores) return ['status' => $n ? 'success' : 'error', 'nuevas' => $quedaron, 'qr' => $qr, 'message' => trim($msg . ' No se pudo con ' . implode('; ', $errores) . ' (vuelve a intentarlo).')] + $res;
        return ['nuevas' => $quedaron, 'qr' => $qr, 'message' => $msg] + $res;
    }

    /* ── El carnet del personal de AVBA para enmicar (carnet-avba.html; cuidado 38) ──────────────────────────────────────────
       Pedido del usuario (con el PDF de los carnets de ingreso): «Este es el diseño que manejamos para los QRs. Necesito que me lo
       mejores para el personal de AVBA y que se pueda generar desde la propia plataforma». Sólo en la planta con el QR propio (CDU):
       el carnet lleva SU QR de AVBA (90001…), nombre, puesto, su tipo de sangre (de su registro aprobado) y, si se pide, su turno.
       SIN FOTO (pedido del usuario, 14/12/2026: «El carnet de AVBA sin foto»; la primera versión llevaba la que tomó la caseta). La
       página dibuja las hojas (12 por hoja, frente y reverso) y las imprime. */
    public const CARNET_LOTE = 40;                              // de 40 en 40
    public function carnets(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return ['status' => 'error', 'message' => 'Sólo Nómina y Administración AVBA imprimen los carnets del personal de AVBA.'];
        if (!self::conPropios()) {
            return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' el personal de AVBA usa la credencial del cliente: el carnet de AVBA es de la planta que da su QR propio.'];
        }
        $quien = (string)($p['quien'] ?? 'todos');
        if (!in_array($quien, ['todos', 'planta', 'ids'], true)) $quien = 'todos';
        $plantaId = $quien === 'planta' ? (int)($p['planta_id'] ?? 0) : 0;
        if ($quien === 'planta' && $plantaId <= 0) return ['status' => 'error', 'message' => 'Elige la planta.'];
        $pedidos = [];                                          // clave del QR => como se escribió
        if ($quien === 'ids') {
            foreach (preg_split('/[\s,;]+/', (string)($p['ids'] ?? ''), -1, PREG_SPLIT_NO_EMPTY) as $x) {
                if (preg_match('/^(\d{1,9})-(\d{1,9})$/', $x, $m) && (int)$m[2] >= (int)$m[1]) {
                    if ((int)$m[2] - (int)$m[1] >= self::MAX_NUEVAS) return ['status' => 'error', 'message' => 'Hasta ' . self::MAX_NUEVAS . ' carnets a la vez.'];
                    for ($n = (int)$m[1]; $n <= (int)$m[2]; $n++) $pedidos[(string)$n] = (string)$n;
                    continue;
                }
                $k = ControlAccesos::claveId(Personal::limpiarId($x));
                if ($k !== '') $pedidos[$k] = mb_substr($x, 0, 20);
            }
            if (!$pedidos) return ['status' => 'error', 'message' => 'Escribe los números de su QR de AVBA (separados por coma o espacio).'];
            if (count($pedidos) > self::MAX_NUEVAS) return ['status' => 'error', 'message' => 'Hasta ' . self::MAX_NUEVAS . ' carnets a la vez.'];
        }
        $st = $this->pdo->prepare("SELECT c.id, c.nombre, c.puesto, c.planta_id, p.nombre AS planta FROM asis_colaboradores c
                                     LEFT JOIN asis_plantas p ON p.id = c.planta_id WHERE c.activo = 1" . ($plantaId > 0 ? " AND c.planta_id = ?" : ''));
        $st->execute($plantaId > 0 ? [$plantaId] : []);
        $activos = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) $activos[(int)$c['id']] = $c;
        $qr = $this->qrPropios(array_keys($activos));
        $lista = []; $sinQr = []; $vistos = [];
        foreach ($activos as $cid => $c) {
            $clave = $qr[$cid] ?? '';
            if ($clave === '') { if (!$pedidos) $sinQr[] = (string)$c['nombre']; continue; }
            if ($pedidos && !isset($pedidos[$clave])) continue;
            $vistos[$clave] = 1;
            $lista[] = ['cid' => $cid, 'clave' => $clave, 'qr' => Personal::idMostrado($clave), 'nombre' => (string)$c['nombre'],
                        'puesto' => (string)$c['puesto'], 'planta' => (string)($c['planta'] ?? '')];
        }
        if (isset($p['buscar'])) {                              // «Unos QR»: buscar por nombre mientras se escribe (Personal::coincidencias)
            return ['status' => 'success'] + Personal::coincidencias(array_map(function ($e) {
                $det = $e['puesto'];
                if ($e['planta'] !== '') $det = $det !== '' ? $det . ' · ' . $e['planta'] : $e['planta'];
                return ['codigo' => $e['qr'], 'nombre' => $e['nombre'], 'empresa' => $det];
            }, $lista), $p['buscar']);
        }
        if (!empty($p['cuantos'])) {                            // para elegir: cuántos hay en cada planta, sin armar nada
            $porPlanta = [];
            foreach ($lista as $e) { $k = (string)$activos[$e['cid']]['planta_id']; $porPlanta[$k] = ['id' => (int)$k, 'nombre' => $e['planta'], 'n' => ($porPlanta[$k]['n'] ?? 0) + 1]; }
            usort($porPlanta, fn($a, $b) => strcmp($a['nombre'], $b['nombre']));
            return ['status' => 'success', 'total' => count($lista), 'plantas' => array_values($porPlanta), 'sin_qr_total' => count($sinQr),
                    'qr_desde' => (int)(Planta::ids()['propios']['desde'] ?? 90001),
                    'turnos' => self::conTurnos(), 'planta' => Planta::nombre()];
        }
        $noSon = [];                                            // pedidos que no son el QR de AVBA de un colaborador activo
        foreach ($pedidos as $k => $x) if (!isset($vistos[$k])) $noSon[] = $x;
        // Por planta y por nombre (así se reparten); con unos números, en el orden de sus QR
        usort($lista, $pedidos ? fn($a, $b) => (int)$a['clave'] <=> (int)$b['clave']
                               : fn($a, $b) => strcmp($a['planta'], $b['planta']) ?: strcmp(self::claveNombre($a['nombre']), self::claveNombre($b['nombre'])) ?: (int)$a['clave'] <=> (int)$b['clave']);
        $total = count($lista);
        $desdeN = max(0, (int)($p['desde_n'] ?? 0));
        $lote = array_slice($lista, $desdeN, self::CARNET_LOTE);
        if ($lote) {
            $cids = array_column($lote, 'cid');
            $turnos = self::conTurnos() ? $this->turnosDe(self::inicioDeNomina(self::hoy())) : [];
            $sangre = [];                                       // su último registro aprobado (cuidado 32): «No lo sé» no se imprime
            try {
                $sq = $this->pdo->prepare("SELECT colaborador_id, sangre FROM asis_registros WHERE estado = 'A' AND colaborador_id IN ("
                                          . implode(',', array_fill(0, count($cids), '?')) . ") ORDER BY id");
                $sq->execute($cids);
                while ($f = $sq->fetch(PDO::FETCH_ASSOC)) { $s = (string)$f['sangre']; $sangre[(int)$f['colaborador_id']] = in_array($s, RegistroAvba::SANGRE, true) && $s !== 'NS' ? $s : ''; }
            } catch (\Throwable $e) {}                          // todavía no hay registros por enlace
            foreach ($lote as &$e) {
                $t = self::turnoDeFila($e['puesto'], $turnos[$e['cid']] ?? null);
                $e['turno'] = (string)($t['turno'] ?? '');
                $e['sangre'] = $sangre[$e['cid']] ?? '';
                $e += Personal::caminoQr($e['qr']);
                unset($e['cid'], $e['clave']);
            }
            unset($e);
        }
        return ['status' => 'success', 'carnets' => $lote, 'total' => $total, 'desde_n' => $desdeN,
                'siguiente' => $desdeN + count($lote) < $total ? $desdeN + count($lote) : null,
                'turnos' => self::conTurnos(),
                'sin_qr' => array_slice($sinQr, 0, 50), 'sin_qr_total' => count($sinQr), 'no_son' => array_slice($noSon, 0, 200),
                'planta' => Planta::nombre(), 'empresa' => $this->empresaParaNuevas()];
    }

    /* ── El registro del personal de AVBA por enlace (api/RegistroAvba.php; cuidado 32) ───────────────────────────────────── */
    /** ¿Dos nombres son de la misma persona? (iguales, o con la regla de mismoNombre): para avisar que la cuenta está a nombre de otro */
    public static function mismaPersona(string $a, string $b): bool { return self::esLaMisma($a, $b); }
    /** Un colaborador, para enseñarlo: {id, nombre, planta, puesto, activo, qr} o null */
    public function colaboradorBreve(int $cid): ?array {
        $st = $this->pdo->prepare("SELECT c.id, c.nombre, c.puesto, c.activo, p.nombre AS planta FROM asis_colaboradores c LEFT JOIN asis_plantas p ON p.id = c.planta_id WHERE c.id = ?");
        $st->execute([$cid]);
        $c = $st->fetch(PDO::FETCH_ASSOC);
        if (!$c) return null;
        $qr = $this->qrPropios([$cid])[$cid] ?? '';
        return ['id' => (int)$c['id'], 'nombre' => (string)$c['nombre'], 'planta' => (string)($c['planta'] ?? ''), 'puesto' => (string)$c['puesto'],
                'activo' => (bool)$c['activo'], 'qr' => $qr !== '' ? Personal::idMostrado($qr) : ''];
    }
    /**
     * Quién de Colaboradores puede ser la persona que se registró: los que se llaman igual o parecido y el dueño del QR que dijo
     * tener. [{id, nombre, planta, puesto, activo, qr, por: nombre | qr | ambos}], los del nombre igual primero.
     */
    public function candidatosRegistro(string $nombre, string $qrPedido): array {
        $qrs = $this->qrPropios();
        $for = $this->foraneos();
        $tur = $this->turnosDe(self::inicioDeNomina(self::hoy()));
        $deQr = $qrPedido !== '' ? (array_search(ControlAccesos::claveId($qrPedido), array_map('strval', $qrs), true) ?: 0) : 0;
        $r = [];
        $filas = $this->pdo->query("SELECT c.id, c.nombre, c.puesto, c.activo, p.nombre AS planta FROM asis_colaboradores c LEFT JOIN asis_plantas p ON p.id = c.planta_id")->fetchAll(PDO::FETCH_ASSOC);
        foreach ($filas as $c) {
            $cid = (int)$c['id'];
            $igual = self::nombreIgual($nombre, (string)$c['nombre']);
            $parece = $igual || self::mismoNombre($nombre, (string)$c['nombre']);
            if (!$parece && $cid !== (int)$deQr) continue;
            if (!$parece && !(int)$c['activo']) continue;
            $r[] = ['id' => $cid, 'nombre' => (string)$c['nombre'], 'planta' => (string)($c['planta'] ?? ''), 'puesto' => (string)$c['puesto'], 'activo' => (bool)$c['activo'],
                    'qr' => isset($qrs[$cid]) ? Personal::idMostrado($qrs[$cid]) : '', 'igual' => $igual, 'foraneo' => isset($for[$cid]),
                    'turno' => (string)($tur[$cid]['turno'] ?? ''),
                    'por' => $parece && $cid === (int)$deQr ? 'ambos' : ($parece ? 'nombre' : 'qr')];
        }
        usort($r, fn($a, $b) => [($b['por'] === 'ambos'), $b['igual'], $b['activo']] <=> [($a['por'] === 'ambos'), $a['igual'], $a['activo']] ?: strcmp($a['nombre'], $b['nombre']));
        return array_slice($r, 0, 8);
    }
    /**
     * Aprueba un registro: con $cid, el colaborador que ya existe (activo) conserva su QR (si no tenía, recibe $qrReservado) y, con
     * $cambiarNombre, toma el nombre del registro; sin $cid, se da de alta en $plantaId con su puesto y $qrReservado.
     * ['id', 'nombre', 'qr' (como se muestra), 'aviso'?] o ['error' => …].
     */
    public function aprobarRegistro(int $cid, string $nombre, int $plantaId, string $puesto, string $qrReservado, bool $cambiarNombre, array $usr, ?bool $foraneo = null, ?string $turno = null): array {
        if (!self::conPropios() && !Planta::avbaDeLaBase()) return ['error' => 'En esta planta no hay QR propio del personal de AVBA.'];
        $this->qrPreferido = $qrReservado;
        try {
            if ($cid) {
                $c = $this->colaboradorBreve($cid);
                if (!$c) return ['error' => 'Ese colaborador ya no existe: vuelve a cargar la lista.'];
                if (!$c['activo']) return ['error' => $c['nombre'] . ' está dado de baja: reactívalo primero en Colaboradores (vuelve con su QR) y después apruebas su registro.'];
                if ($cambiarNombre && self::claveNombre($c['nombre']) !== self::claveNombre($nombre)) {
                    $g = $this->colaboradorGuardar(['id' => $cid, 'nombre' => $nombre], $usr);
                    if (($g['status'] ?? '') !== 'success') return ['error' => $g['message'] ?? 'No se pudo cambiar su nombre.'];
                    $c['nombre'] = mb_substr(textoEstandar($nombre), 0, 150);
                }
                // (CDU) el puesto que se eligió de la lista al aprobar (regla puestosAvba)
                if ($puesto !== '' && textoEstandar($puesto) !== textoEstandar((string)$c['puesto'])) {
                    $g = $this->colaboradorGuardar(['id' => $cid, 'puesto' => $puesto], $usr);
                    if (($g['status'] ?? '') !== 'success') return ['error' => $g['message'] ?? 'No se pudo cambiar su puesto.'];
                    $c['puesto'] = mb_substr(textoEstandar($puesto), 0, 100);
                }
                // Local o foráneo, si se eligió al aprobar
                if ($foraneo !== null) $this->ponerForaneo($cid, $foraneo, $usr, 'registro');
                // (cuidado 37) su turno de día o de noche, si su puesto lo tiene: desde esta semana
                if ($turno !== null && self::tieneTurno((string)$c['puesto'])) $this->ponerTurno($cid, $turno, self::inicioDeNomina(self::hoy()), $usr, 'registro');
                $qr = $c['qr'];
                $aviso = '';
                if ($qr === '') {
                    $h = Planta::avbaDeLaBase() ? $this->qrDeLaBase($cid, $c['nombre'], $usr) : $this->darQrPropio($cid, $c['nombre'], $c['puesto'], $usr);
                    if (empty($h['codigo'])) return ['error' => 'No se pudo poner su QR de AVBA: ' . ($h['error'] ?? 'inténtalo de nuevo.')];
                    $qr = (string)$h['codigo'];
                }
                return ['id' => $cid, 'nombre' => $c['nombre'], 'qr' => $qr, 'aviso' => $aviso, 'puesto' => (string)$c['puesto']];
            }
            if (!$plantaId) return ['error' => 'Elige la planta donde trabaja.'];
            $g = $this->colaboradorGuardar(['nombre' => $nombre, 'planta_id' => $plantaId, 'puesto' => $puesto, '_origen' => 'registro']
                                           + ($foraneo !== null ? ['foraneo' => $foraneo ? 1 : 0] : []) + ($turno !== null ? ['turno' => $turno] : []), $usr);
            if (($g['status'] ?? '') !== 'success') return ['error' => $g['message'] ?? 'No se pudo dar de alta.'];
            $nuevo = (int)$g['id'];
            $qr = (string)($g['qr_propio'] ?? '');
            return ['id' => $nuevo, 'nombre' => mb_substr(textoEstandar($nombre), 0, 150), 'qr' => $qr, 'puesto' => mb_substr(textoEstandar($puesto), 0, 100),
                    'aviso' => $qr === '' ? 'No se pudo poner su QR de AVBA: en Colaboradores toca «Darle su QR».' : ''];
        } finally {
            $this->qrPreferido = '';
        }
    }
    /** Los colaboradores con un registro aprobado (para marcarlos en la lista). [] si todavía no hay registros. */
    private function conRegistro(): array {
        try { return array_flip(array_map('intval', $this->pdo->query("SELECT DISTINCT colaborador_id FROM asis_registros WHERE estado = 'A' AND colaborador_id IS NOT NULL")->fetchAll(PDO::FETCH_COLUMN))); }
        catch (\Throwable $e) { return []; }
    }

    /* ── Apagar los carnets del cliente del personal de AVBA (cuando ya tienen su QR propio) ──────────────────────────────────
       Respuesta del usuario: «Siguen sirviendo por ahora» (los dos sirven mientras se reparten los QR nuevos; después se apagan con un
       botón). Apagados (ca_ajustes.asis_carnets_apagados = «fecha|quién»): el carnet del cliente ligado HOY a un colaborador activo que
       ya tiene su QR propio no deja entrar en la caseta (rojo, «usa tu QR de AVBA»; su salida sí se registra). Lo saben las tabletas con
       la copia de la base (PADRON_CAJA: sustituidos), sin internet. Se vuelven a encender con el mismo botón. */
    public static function apagadosInfo(PDO $pdo): ?array {
        try {
            $v = $pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'asis_carnets_apagados'")->fetchColumn();
            if ($v === false || (string)$v === '') return null;
            [$fecha, $por] = array_pad(explode('|', (string)$v, 2), 2, '');
            return ['fecha' => $fecha, 'por' => $por];
        } catch (\Throwable $e) { return null; }
    }
    /** Los carnets del cliente que ya no sirven (apagados): [clave del carnet => su QR propio, como se muestra]. [] si siguen sirviendo. */
    public static function sustituidos(PDO $pdo): array {
        if (!self::conPropios() || !self::apagadosInfo($pdo)) return [];
        try {
            $a = new self($pdo);
            $activos = array_flip(array_map('intval', $pdo->query("SELECT id FROM asis_colaboradores WHERE activo = 1")->fetchAll(PDO::FETCH_COLUMN)));
            $r = [];
            foreach ($a->credencialesConEstado() as $cid => $l) {
                if (!isset($activos[(int)$cid])) continue;
                $propia = '';
                foreach ($l as $x) if (Planta::idPropio((string)$x['clave'])) $propia = (string)$x['id'];
                if ($propia === '') continue;
                foreach ($l as $x) if (!Planta::idPropio((string)$x['clave']) && $x['estado'] !== 'otra') $r[(string)$x['clave']] = $propia;
            }
            return $r;
        } catch (\Throwable $e) { error_log('[asistencia] sustituidos: ' . $e->getMessage()); return []; }
    }
    /** ASIS_CARNETS_APAGAR {apagar: 1 | 0}: apaga o vuelve a encender los carnets del cliente del personal de AVBA con QR propio. */
    public function carnetsApagar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        if (!self::conPropios()) return ['status' => 'error', 'message' => 'En esta planta no hay QR propio del personal de AVBA.'];
        $apagar = !empty($p['apagar']);
        Personal::asegurarTablas($this->pdo);                        // ca_ajustes (en una planta recién instalada todavía no existe)
        if ($apagar) {
            $quien = mb_substr(str_replace('|', ' ', (string)($usr['nombre'] ?? $usr['usuario'] ?? '')), 0, 120);
            $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('asis_carnets_apagados', ?, NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")
                      ->execute([self::ahoraTexto() . '|' . $quien]);
        } else {
            $this->pdo->exec("DELETE FROM ca_ajustes WHERE clave = 'asis_carnets_apagados'");
        }
        Personal::tocarPropios($this->pdo);                          // las tabletas lo saben en menos de un minuto
        $n = count(self::sustituidos($this->pdo));
        return ['status' => 'success', 'apagados' => self::apagadosInfo($this->pdo), 'cuantos' => $n,
                'message' => $apagar ? 'Listo: ' . ($n === 1 ? '1 carnet del cliente ya no sirve' : $n . ' carnets del cliente ya no sirven') . ' en la caseta (las tabletas lo saben en menos de un minuto). Quien lo pase verá que debe usar su QR de AVBA.'
                                     : 'Listo: los carnets del cliente del personal de AVBA vuelven a servir en la caseta.'];
    }

    /** La empresa con la que entra a la base el personal de AVBA al que se le da credencial: la de AVBA que más se repite en la
     *  base, como la escribe el cliente («AVBA INSPECTIONS»), o EMPRESA_NUEVAS si todavía no hay nadie de AVBA. Con ella el
     *  perfil «Personal de AVBA» y la asistencia los reconocen (esEmpresaPropia). */
    private function empresaParaNuevas(): string {
        $c = [];
        foreach ($this->baseDeCredenciales() as $b) { $e = trim((string)$b['empresa']); if ($e !== '' && self::esEmpresaPropia($e)) $c[$e] = ($c[$e] ?? 0) + 1; }
        arsort($c);
        return $c ? (string)array_key_first($c) : self::EMPRESA_NUEVAS;
    }

    /**
     * Las credenciales de acceso del personal de AVBA: las ligadas hoy a un colaborador activo (de la planta que se diga),
     * sin las que la base del cliente ya dio a otra persona. [clave => nombre del colaborador]. Para imprimir sus QR desde el
     * control de asistencia (Personal::etiquetasQr con quien=asistencia; Nómina sólo imprime éstas).
     */
    public static function clavesDeColaboradores(PDO $pdo, int $plantaId = 0): array {
        try {
            $a = new self($pdo);
            $activos = [];
            $st = $pdo->prepare("SELECT id, nombre FROM asis_colaboradores WHERE activo = 1" . ($plantaId > 0 ? " AND planta_id = ?" : ''));
            $st->execute($plantaId > 0 ? [$plantaId] : []);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) $activos[(int)$c['id']] = (string)$c['nombre'];
            $r = [];
            $propios = self::conPropios();                   // (CDU) sólo su QR propio: el carnet del cliente ya no se imprime aquí
            foreach ($a->credencialesConEstado() as $cid => $l) {
                if (!isset($activos[(int)$cid])) continue;
                foreach ($l as $x) if ($x['estado'] !== 'otra' && (!$propios || Planta::idPropio((string)$x['clave']))) $r[(string)$x['clave']] = $activos[(int)$cid];
            }
            return $r;
        } catch (\Throwable $e) { error_log('[asistencia] credenciales del personal: ' . $e->getMessage()); return []; }
    }

    /**
     * La revisión por nombre de cada colaborador activo contra la base del cliente (seguro | elegir | sin | ligado, con sus
     * candidatos). $conUso: además, entre dos credenciales con el mismo nombre, cuál se ha usado en la caseta (sólo para
     * enseñarlo; la liga automática no lo usa). Sólo lee.
     * @return array{base:array, empresa:string, cuenta:array, filas:array}
     */
    private function propuestas(bool $conUso): array {
        $base = $this->baseDeCredenciales();
        $col = $this->pdo->query("SELECT c.id, c.numero, c.nombre, c.puesto, c.planta_id, p.nombre AS planta FROM asis_colaboradores c
                                    LEFT JOIN asis_plantas p ON p.id = c.planta_id WHERE c.activo = 1")->fetchAll(PDO::FETCH_ASSOC);
        $mias = $this->credencialesConEstado();
        // clave => colaborador que la tiene. La que la base del cliente ya dio a otra persona (liga cortada) está libre:
        // al ligarla a su dueño de ahora, la liga anterior se cierra sola
        $ligadas = [];
        foreach ($mias as $cidLiga => $suyasLiga) foreach ($suyasLiga as $x) if ($x['estado'] !== 'otra') $ligadas[(string)$x['clave']] = (int)$cidLiga;
        $nombreCol = [];
        foreach ($this->pdo->query("SELECT id, nombre FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC) as $c) $nombreCol[(int)$c['id']] = (string)$c['nombre'];

        // La base por las palabras de su nombre (y por cada palabra, para no comparar con todos), y cuántos colaboradores se llaman igual
        $porNombre = []; $porPalabra = [];
        foreach ($base as $b) {
            $pal = self::claveDeRotacion($b['nombre']);
            $porNombre[$pal][] = $b['clave'];
            foreach (array_unique(explode(' ', $pal)) as $w) if (strlen($w) >= 3) $porPalabra[$w][] = $b['clave'];
        }
        $tocayos = [];
        foreach ($col as $c) { $k = self::claveDeRotacion((string)$c['nombre']); $tocayos[$k] = ($tocayos[$k] ?? 0) + 1; }
        // La empresa de la mayoría de quienes tienen UNA sola credencial con su mismo nombre: sirve para distinguir homónimos
        $emp = [];
        foreach ($col as $c) {
            $ig = $porNombre[self::claveDeRotacion((string)$c['nombre'])] ?? [];
            if (count($ig) === 1 && ($e = trim($base[$ig[0]]['empresa'])) !== '') $emp[$e] = ($emp[$e] ?? 0) + 1;
        }
        arsort($emp);
        $empresa = $emp && reset($emp) >= 3 && reset($emp) * 2 > array_sum($emp) ? (string)array_key_first($emp) : '';

        $filas = [];
        $n = ['ligados' => 0, 'seguros' => 0, 'elegir' => 0, 'sin' => 0, 'por_revisar' => 0];
        foreach ($col as $c) {
            $cid = (int)$c['id'];
            $nombre = (string)$c['nombre'];
            $k = self::claveDeRotacion($nombre);
            $suyas = $mias[$cid] ?? [];
            $clavesSuyas = array_column($suyas, 'clave');
            $iguales = $porNombre[$k] ?? [];
            $parecidos = [];
            $muchos = false;
            if (!$iguales) {
                $cerca = [];                                            // sólo quien comparte alguna palabra del nombre
                foreach (array_unique(explode(' ', $k)) as $w) foreach ($porPalabra[$w] ?? [] as $clave) $cerca[$clave] = true;
                foreach (array_keys($cerca) as $clave) if (self::mismoNombre($nombre, $base[$clave]['nombre'])) $parecidos[] = (string)$clave;
                // Un nombre corto se parece a muchos: no se enseña media base (no es la suya); que escriban el número
                if (count($parecidos) > self::MAX_PARECIDOS) { $parecidos = []; $muchos = true; }
            }
            $cand = [];
            foreach (array_merge($iguales, $parecidos) as $clave) {
                if (in_array($clave, $clavesSuyas, true)) continue;
                $b = $base[$clave];
                $otro = isset($ligadas[$clave]) ? (int)$ligadas[$clave] : 0;
                $cand[] = ['clave' => $clave, 'id' => $b['id'], 'nombre' => $b['nombre'], 'empresa' => $b['empresa'],
                           'igual' => in_array($clave, $iguales, true), 'de_otro' => $otro ? ($nombreCol[$otro] ?? 'otro colaborador') : '', 'marcar' => false];
            }
            $libres = array_values(array_filter($cand, fn($x) => $x['de_otro'] === ''));
            $nota = '';
            if ($suyas) {
                $estado = 'ligado'; $n['ligados']++;
                $mal = array_values(array_filter($suyas, fn($x) => $x['estado'] !== 'ok'));
                if ($mal) {
                    $n['por_revisar']++;
                    $nota = ['otra' => "La credencial {$mal[0]['id']} ahora está a nombre de otra persona en la base de credenciales: sus registros ya no cuentan. Quítala de su ficha" . ($libres ? ' y marca aquí la nueva.' : '.'),
                             'nombre' => "El nombre del colaborador ya no es el de su credencial {$mal[0]['id']}: sus registros ya no cuentan. Corrige el nombre o quita la credencial de su ficha."][$mal[0]['estado']]
                            ?? "La credencial {$mal[0]['id']} ya no está en la base de credenciales" . ($libres ? ': si le dieron otra, márcala aquí.' : '.');
                }
            }
            elseif (!$libres) {
                $estado = 'sin'; $n['sin']++;
                if ($cand) $nota = 'La credencial con ese nombre ya está ligada a otro colaborador.';
                elseif ($muchos) $nota = 'Hay varias personas con un nombre parecido: escribe en su ficha el número de su credencial.';
            }
            else {
                $unica = count($libres) === 1 && count($cand) === 1 && $libres[0]['igual'] && ($tocayos[$k] ?? 0) === 1;
                $deLaEmpresa = array_values(array_filter($libres, fn($x) => $empresa !== '' && trim($x['empresa']) === $empresa));
                if ($unica && ($empresa === '' || $deLaEmpresa)) {
                    $estado = 'seguro'; $n['seguros']++;
                    foreach ($cand as &$x) $x['marcar'] = true;
                    unset($x);
                } else {
                    $estado = 'elegir'; $n['elegir']++;
                    if (($tocayos[$k] ?? 0) > 1) $nota = 'Hay ' . $tocayos[$k] . ' colaboradores con este nombre: elige la credencial de cada uno.';
                    elseif (count($libres) > 1 && count($deLaEmpresa) === 1 && $deLaEmpresa[0]['igual']) {
                        $nota = 'Hay ' . count($libres) . ' credenciales con este nombre; se sugiere la de ' . $empresa . '.';
                        foreach ($cand as &$x) if ($x['clave'] === $deLaEmpresa[0]['clave']) $x['marcar'] = true;
                        unset($x);
                    }
                    elseif (count($libres) > 1) $nota = 'Hay ' . count($libres) . ' credenciales con este nombre.';      // se completa abajo, con el uso de cada una
                    elseif (!$libres[0]['igual']) $nota = 'El nombre no es exactamente igual: revisa que sea la misma persona.';
                    elseif ($empresa !== '') $nota = 'La credencial con este nombre es de otra empresa (' . (trim($libres[0]['empresa']) ?: 'sin empresa') . '): revisa que sea la misma persona.';
                }
            }
            $filas[] = ['id' => $cid, 'numero' => (string)($c['numero'] ?? ''), 'nombre' => $nombre, 'puesto' => (string)$c['puesto'], 'planta' => (string)($c['planta'] ?? ''),
                        'estado' => $estado, 'nota' => $nota, 'ligadas' => $suyas, 'candidatos' => $cand, 'muchos' => $muchos];
        }
        // El uso de cada credencial en la caseta decide entre dos con el mismo nombre: si las dos entran los mismos días son
        // dos personas; si una no se usa, la suya es la otra. Sólo se dice «usada» o no (sin fechas: no es su base).
        if ($conUso) {
            $todas = [];
            foreach ($filas as $f) foreach ($f['candidatos'] as $x) $todas[] = $x['clave'];
            $uso = $this->diasDeUso($todas);
            foreach ($filas as &$f) {
                foreach ($f['candidatos'] as &$x) $x['usada'] = !empty($uso[$x['clave']]);
                unset($x);
                $libres = array_values(array_filter($f['candidatos'], fn($x) => $x['de_otro'] === '' && $x['igual']));
                // Con dos colaboradores que se llaman igual no se sugiere nada: no se sabe de cuál de los dos es cada credencial
                if ($f['estado'] !== 'elegir' || count($libres) < 2 || array_filter($f['candidatos'], fn($x) => $x['marcar'])
                    || ($tocayos[self::claveDeRotacion((string)$f['nombre'])] ?? 0) > 1) continue;
                $juntas = 0;                                        // días en que se leyeron dos de ellas: no puede ser una sola persona
                foreach ($libres as $i => $x) foreach (array_slice($libres, $i + 1) as $y) $juntas = max($juntas, count(array_intersect_key($uso[$x['clave']] ?? [], $uso[$y['clave']] ?? [])));
                $usadas = array_values(array_filter($libres, fn($x) => $x['usada']));
                $f['una_sola'] = $juntas >= 2;
                if ($juntas >= 2) $f['nota'] .= ' Las dos se usan los mismos días: son dos personas que se llaman igual. Marca sólo la suya; si no sabes cuál es, pídele su credencial y escribe el número en su ficha.';
                elseif (count($usadas) === 1) {
                    $f['nota'] .= ' Sólo la ' . $usadas[0]['id'] . ' se ha usado en la caseta en los últimos 60 días: se sugiere ésa.';
                    foreach ($f['candidatos'] as &$x) if ($x['clave'] === $usadas[0]['clave']) $x['marcar'] = true;
                    unset($x);
                }
                else $f['nota'] .= ' Pueden ser dos personas: marca sólo la suya (si no sabes cuál es, pídele su credencial y escribe el número en su ficha).';
            }
            unset($f);
        }
        self::ordenar($filas);
        return ['base' => $base, 'empresa' => $empresa, 'cuenta' => $n + ['total' => count($filas)], 'filas' => $filas];
    }

    /** Quién aparece como autor de las ligas que hace el sistema solo (ligarSeguras). */
    public const USUARIO_AUTO = 'automatica';

    /**
     * Liga sola la credencial SEGURA de cada colaborador (pedido del cliente: «valida y filtra todos esos ID para que funcione
     * como asistencia»): la ÚNICA de la base del cliente con su mismo nombre (nombreIgual), de la empresa de la mayoría de sus
     * colaboradores (la de AVBA), sin otro colaborador que se llame igual. Sólo a quien nunca ha tenido una credencial ligada y
     * con una credencial que nunca se ha ligado a nadie: lo que quien administra ya ligó, quitó o anuló no se vuelve a tocar.
     * Cuenta desde el inicio de la semana de su alta (como «Contar sus entradas desde» por omisión). Los dudosos (elegir) y
     * los que no están en la base siguen en «Ligar credenciales». Corre al consultar la asistencia, sólo si cambió algo (la
     * base del cliente, los colaboradores o las ligas: firmaLigas). Nunca impide la consulta.
     * @return int cuántas ligó
     */
    public function ligarSeguras(): int {
        try {
            Personal::asegurarTablas($this->pdo);
            $antes = $this->pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'asis_liga_auto'")->fetchColumn();
            if ((string)$antes === $this->firmaLigas()) return 0;
            $this->traerDeLaBase();                                       // el personal de AVBA de la base, ya ligado
            $guardarFirma = $this->sinPlantaBase === 0 && !$this->reintentarBase;   // sin su planta, o si no se pudo, se vuelve a intentar en la siguiente consulta
            $hechas = 0;
            $r = $this->propuestas(false);
            if ($r['empresa'] !== '') {
                $conHistoria = array_flip(array_map('intval', $this->pdo->query("SELECT DISTINCT colaborador_id FROM asis_credenciales")->fetchAll(PDO::FETCH_COLUMN)));
                $yaLigadas = array_flip(array_map('strval', $this->pdo->query("SELECT DISTINCT clave FROM asis_credenciales")->fetchAll(PDO::FETCH_COLUMN)));
                $altas = $this->pdo->query("SELECT id, creado FROM asis_colaboradores")->fetchAll(PDO::FETCH_KEY_PAIR);
                $hoy = self::hoy();
                foreach ($r['filas'] as $f) {
                    if ($f['estado'] !== 'seguro' || isset($conHistoria[(int)$f['id']]) || count($f['candidatos']) !== 1) continue;
                    $x = $f['candidatos'][0];
                    $clave = (string)$x['clave'];
                    if (!$x['marcar'] || !$x['igual'] || $x['de_otro'] !== '' || isset($yaLigadas[$clave]) || trim((string)$x['empresa']) !== $r['empresa']) continue;
                    $alta = substr((string)($altas[(int)$f['id']] ?? $hoy), 0, 10);
                    $desde = self::inicioDeSemana(self::fechaValida($alta) && $alta <= $hoy ? $alta : $hoy);
                    if ($this->ligar((int)$f['id'], $clave, Planta::avbaDeLaBase() ? self::QR_DE_SIEMPRE : $desde . ' 00:00:00', 'auto', ['usuario' => self::USUARIO_AUTO])) { $hechas++; $yaLigadas[$clave] = 0; }
                }
            }
            if ($guardarFirma) $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('asis_liga_auto', ?, NOW())
                                 ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")->execute([$this->firmaLigas()]);
            return $hechas;
        } catch (\Throwable $e) { error_log('[asistencia] ligarSeguras: ' . $e->getMessage()); return 0; }
    }

    /** La planta donde trabaja el personal de AVBA de este acceso (el usuario: «el listado… del personal de AVBA es de la planta
     *  ATC III Y IV»). Se crea sola si no hay ninguna planta; después vale la que quedó (aunque se le cambie el nombre). */
    public const PLANTA_DEL_PERSONAL = 'ATC III Y IV';
    /** La de esta copia del sistema: en otra planta (CDU), la de su archivo de reglas (Planta::plantaDelPersonal). */
    public static function plantaDelPersonalNombre(): string { return Planta::plantaDelPersonal(self::PLANTA_DEL_PERSONAL); }

    /** Cuántas personas de AVBA de la base no se pudieron agregar en esta consulta porque no se sabe su planta (varias plantas
     *  abiertas y ninguna es la del personal): la pantalla lo avisa (avisoPlanta) en vez de quedarse vacía. */
    private int $sinPlantaBase = 0;
    /** traerDeLaBase no pudo terminar (otra consulta lo estaba haciendo, o un error): la firma no se guarda y se reintenta. */
    private bool $reintentarBase = false;
    public function avisoPlanta(): string {
        if (!$this->sinPlantaBase) return '';
        return 'Hay ' . $this->sinPlantaBase . ($this->sinPlantaBase === 1 ? ' persona' : ' personas') . ' de AVBA en ' . (Planta::avbaDeLaBase() ? '«Personal por empresa»' : 'la base del cliente') . ' que no se '
             . ($this->sinPlantaBase === 1 ? 'pudo' : 'pudieron') . ' agregar: hay varias plantas y ninguna se llama «' . self::plantaDelPersonalNombre()
             . '». En «Plantas», ponle ese nombre a la planta donde trabaja el personal de AVBA (o cierra las que no se usan) y vuelve a abrir esta pantalla.';
    }

    /**
     * El personal de AVBA sale SOLO de la base del cliente (pedido del usuario: «tengo la información arriba, pero no me está
     * haciendo el filtrado… Todo este control es únicamente de AVBA. Vamos a separarlo de lo general»): cada persona de la base
     * con una empresa de AVBA (esEmpresaPropia, la misma regla del perfil «Personal de AVBA») es colaborador de la planta del
     * personal (plantaDelPersonal), con su puesto (el cargo de la base) y su credencial ligada desde el lunes de esta semana
     * (origen «auto»: «Contar desde antes…» la mueve hacia atrás). Sin Excel.
     *   - Una sola vez por credencial (asis_desde_base): a quien se dio de baja, se le cambió el nombre o se le quitó la
     *     credencial no se le vuelve a agregar. Tampoco una credencial que ya se ligó alguna vez (a quien sea).
     *   - Si ya hay un colaborador con un nombre igual o parecido (mismoNombre: el del Excel de altas, o uno agregado a mano),
     *     no se agrega otro: su credencial se liga como siempre (ligarSeguras o «Ligar credenciales»).
     *   - Dos credenciales de AVBA con el mismo nombre (la misma persona con dos, o dos personas): un solo colaborador, sin
     *     ligar; se elige en «Ligar credenciales».
     * Corre desde ligarSeguras (al consultar la asistencia, sólo si cambió la base, los colaboradores o las ligas) y nunca
     * impide la consulta. @return int cuántos colaboradores agregó
     */
    public function traerDeLaBase(): int {
        // (CDU, ids.propios) El personal de AVBA se da de alta aquí con su QR propio: ya no se agrega solo de la base del cliente
        // (pedido del usuario: «que sea independiente a lo de la base»). Quien ya se agregó, se queda
        if (self::conPropios()) return 0;
        $lock = '';
        try {
            // Dos consultas a la vez (dos tabletas) no deben agregar dos veces a la misma persona
            $lock = (string)$this->pdo->query("SELECT CONCAT(DATABASE(), '.asis_desde_base')")->fetchColumn();
            if ((int)$this->pdo->query("SELECT GET_LOCK(" . $this->pdo->quote($lock) . ", 5)")->fetchColumn() !== 1) { $lock = ''; $this->reintentarBase = true; return 0; }
            $hechas = array_flip(array_map('strval', $this->pdo->query("SELECT clave FROM asis_desde_base")->fetchAll(PDO::FETCH_COLUMN)));
            $conHistoria = array_flip(array_map('strval', $this->pdo->query("SELECT DISTINCT clave FROM asis_credenciales")->fetchAll(PDO::FETCH_COLUMN)));
            $grupos = [];                                            // el mismo nombre → sus credenciales
            // (TMZ, cuidado 60) los de «Personal por empresa» que siguen en ella; el «cargo» de ahí es su área, no su puesto
            $unQr = Planta::avbaDeLaBase(); $deEmpresa = $unQr ? (new BaseEmpresas($this->pdo))->deAvba() : [];
            foreach ($this->pdo->query("SELECT clave, nombre, empresa, cargo FROM personal WHERE empresa <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) {
                $clave = (string)$f['clave'];
                $nombre = trim((string)preg_replace('/\s+/u', ' ', (string)$f['nombre']));
                if ($nombre === '' || !ctype_digit($clave) || !self::esEmpresaPropia((string)$f['empresa'])) continue;
                if (isset($hechas[$clave]) || isset($conHistoria[$clave]) || ($unQr && !isset($deEmpresa[$clave]))) continue;
                $k = self::claveDeRotacion($nombre);
                if ($k === '') continue;
                $grupos[$k][] = ['clave' => $clave, 'nombre' => $nombre, 'cargo' => $unQr ? '' : trim((string)$f['cargo'])];
            }
            if (!$grupos) return 0;
            $colabs = array_column($this->pdo->query("SELECT id, nombre FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC), 'nombre', 'id');
            $planta = 0;
            $agregados = 0;
            $ahora = self::ahoraTexto();
            $desde = $unQr ? self::QR_DE_SIEMPRE : self::inicioDeSemana(self::hoy()) . ' 00:00:00';
            $ins = $this->pdo->prepare("INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES (NULL, ?, ?, ?, 1, ?, ?)");
            $anota = $this->pdo->prepare("INSERT IGNORE INTO asis_desde_base (clave, colaborador_id, creado) VALUES (?, ?, ?)");
            foreach ($grupos as $g) {
                $nombre = $g[0]['nombre'];
                $yaEsta = false;                                       // ya es colaborador (con su nombre o uno parecido)
                foreach ($colabs as $n) if (self::mismoNombre((string)$n, $nombre)) { $yaEsta = true; break; }
                if ($yaEsta) continue;
                if (!$planta && !($planta = $this->plantaDelPersonal())) {     // varias plantas y ninguna es la suya: no se adivina (se avisa)
                    foreach ($grupos as $g2) {                                // los que faltan (aún no son colaboradores)
                        $ya = false;
                        foreach ($colabs as $n) if (self::mismoNombre((string)$n, $g2[0]['nombre'])) { $ya = true; break; }
                        if (!$ya) $this->sinPlantaBase++;
                    }
                    return $agregados;
                }
                $cargo = '';
                foreach ($g as $x) if ($x['cargo'] !== '') { $cargo = $x['cargo']; break; }
                $ins->execute([mb_substr($nombre, 0, 150), $planta, mb_substr($cargo, 0, 100), $ahora, $ahora]);
                $cid = (int)$this->pdo->lastInsertId();
                $colabs[$cid] = $nombre;
                $agregados++;
                foreach ($g as $x) $anota->execute([$x['clave'], $cid, $ahora]);
                if (count($g) === 1) $this->ligar($cid, $g[0]['clave'], $desde, 'auto', ['usuario' => self::USUARIO_AUTO]);
            }
            return $agregados;
        } catch (\Throwable $e) {
            error_log('[asistencia] traerDeLaBase: ' . $e->getMessage());
            $this->reintentarBase = true;
            return 0;
        } finally {
            if ($lock !== '') { try { $this->pdo->query("SELECT RELEASE_LOCK(" . $this->pdo->quote($lock) . ")"); } catch (\Throwable $e) { } }
        }
    }

    /**
     * La planta del personal de AVBA de la base: la que quedó la primera vez (ca_ajustes «asis_planta_base»), si sigue abierta;
     * si no, la que se llama PLANTA_DEL_PERSONAL o la única abierta; sin ninguna, se crea. Con varias y ninguna de ésas, 0 (no se
     * adivina: hay que elegirla).
     */
    private function plantaDelPersonal(): int {
        $abiertas = array_map('strval', $this->pdo->query("SELECT id, nombre FROM asis_plantas WHERE activo = 1")->fetchAll(PDO::FETCH_KEY_PAIR));
        $id = (int)($this->pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'asis_planta_base'")->fetchColumn() ?: 0);
        if (!isset($abiertas[$id])) {
            $id = 0;
            foreach ($abiertas as $pid => $n) if (self::clavePlanta($n) === self::clavePlanta(self::plantaDelPersonalNombre())) $id = (int)$pid;
            if (!$id && count($abiertas) === 1) $id = (int)array_key_first($abiertas);
            if (!$id && !$abiertas) {
                try {
                    $ahora = self::ahoraTexto();
                    $this->pdo->prepare("INSERT INTO asis_plantas (nombre, activo, creado, actualizado) VALUES (?, 1, ?, ?)")->execute([self::plantaDelPersonalNombre(), $ahora, $ahora]);
                    $id = (int)$this->pdo->lastInsertId();
                } catch (\PDOException $e) {
                    if ($e->getCode() !== '23000') throw $e;
                    return 0;                                          // existe pero está cerrada: quien administra la cerró
                }
            }
            if (!$id) return 0;
            $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('asis_planta_base', ?, NOW())
                                 ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")->execute([(string)$id]);
        }
        return $id;
    }

    /** ¿Es una empresa de AVBA? La palabra EMPRESA_PROPIA en su nombre, sin acentos ni puntos («AVBA INSPECTIONS», «AVBA ICM»; «AVBAR» no). */
    public static function esEmpresaPropia(string $empresa): bool {
        return (bool)preg_match('/(^|[^A-Z0-9])' . self::EMPRESA_PROPIA . '([^A-Z0-9]|$)/', Personal::claveEmpresa($empresa));
    }

    /**
     * La versión de las reglas de lo que se liga o se agrega solo (ligarSeguras, traerDeLaBase). Va en la firma: al publicar
     * reglas nuevas, la firma que guardó la versión anterior ya no coincide y la siguiente consulta las corre, aunque la base,
     * los colaboradores y las ligas no hayan cambiado. Subirla cada vez que cambien esas reglas. (En producción, el personal de
     * AVBA nunca se agregó: la asistencia se había consultado antes de publicar traerDeLaBase y nada cambió después.)
     */
    private const REGLAS_LIGAS = 2;

    /** Lo que, si cambia, puede dar otra liga segura: las reglas, la base del cliente, los colaboradores y las ligas. */
    private function firmaLigas(): string {
        $fila = fn(string $sql): string => implode('|', array_map('strval', $this->pdo->query($sql)->fetch(PDO::FETCH_NUM) ?: []));
        return sha1('reglas' . self::REGLAS_LIGAS . '#' . Personal::versionActual($this->pdo) . '#' . $fila("SELECT COUNT(*), MAX(actualizado) FROM personal")
                    . '#' . $fila("SELECT COUNT(*), MAX(id), MAX(actualizado), SUM(activo) FROM asis_colaboradores")
                    . '#' . $fila("SELECT COUNT(*), MAX(id), COUNT(vigente) FROM asis_credenciales"));
    }

    /** La palabra que distingue a las empresas de AVBA en la base del cliente («AVBA INSPECTIONS», «AVBA ICM»). */
    public const EMPRESA_PROPIA = 'AVBA';

    /**
     * Las credenciales del personal de AVBA (para el perfil que sólo ve sus entradas y salidas): [clave (ID sin ceros) => true].
     * Las de la base del cliente con una empresa de AVBA (la palabra EMPRESA_PROPIA en su nombre, sin acentos ni puntos) y
     * las que están ligadas hoy a un colaborador del control de asistencia (aunque en la base digan otra empresa).
     */
    public static function clavesPersonal(PDO $pdo): array {
        $r = [];
        try {
            Personal::asegurarTablas($pdo);
            foreach ($pdo->query("SELECT clave, empresa FROM personal WHERE empresa <> ''")->fetchAll(PDO::FETCH_NUM) as [$clave, $empresa]) {
                if (self::esEmpresaPropia((string)$empresa)) $r[(string)$clave] = true;
            }
        } catch (\Throwable $e) { error_log('[asistencia] personal de la empresa: ' . $e->getMessage()); }
        try {
            self::asegurar($pdo);
            foreach ($pdo->query("SELECT clave FROM asis_credenciales WHERE vigente = 1")->fetchAll(PDO::FETCH_COLUMN) as $clave) $r[(string)$clave] = true;
        } catch (\Throwable $e) { error_log('[asistencia] credenciales ligadas: ' . $e->getMessage()); }
        return $r;
    }

    /**
     * ¿Se puede ligar esa credencial a ese colaborador? Regresa ['como' => …] si sí, o el porqué en ['message' => …].
     *   igual     el nombre de esa credencial en la base es el del colaborador (nombreIgual): sin preguntar
     *   elegida   sólo se parece (más corto, o una letra distinta: MARIA / MARIO): hay que confirmarlo viendo los dos nombres
     *   forzada   es de alguien que se llama distinto, o el ID no está en la base: sólo Administración AVBA, confirmándolo
     * Quien administra la asistencia (NOMINA) no ve de quién es una credencial que no se llama como su colaborador: no es su base.
     */
    private function sePuedeLigar(array $col, string $clave, array $usr, bool $forzar): array {
        if ($clave === '' || !ctype_digit($clave) || strlen($clave) > 8) return ['message' => 'El número de la credencial lleva sólo números (el de su QR).'];
        $id = Personal::idMostrado($clave);
        $st = $this->pdo->prepare("SELECT " . self::CAMPOS_LIGA . " FROM asis_credenciales WHERE clave = ? AND vigente = 1");
        $st->execute([$clave]);
        $liga = $st->fetch(PDO::FETCH_ASSOC);
        if ($liga && (int)$liga['colaborador_id'] === (int)$col['id']) return ['como' => ''];           // ya era suya: no cambia nada
        // La tiene otro colaborador… salvo que la base del cliente ya se la haya dado a otra persona (liga cortada): está libre
        if ($liga && ($this->estadoDeLigas([$liga])[(int)$liga['id']]['estado'] ?? '') !== 'otra') {
            $st = $this->pdo->prepare("SELECT nombre FROM asis_colaboradores WHERE id = ?");
            $st->execute([(int)$liga['colaborador_id']]);
            return ['message' => "La credencial {$id} ya está ligada a " . ((string)$st->fetchColumn() ?: 'otro colaborador') . '.'];
        }
        // (CDU) El QR propio del personal de AVBA lo pone el sistema al dar de alta (o «Darles su QR»): no se escribe
        if (Planta::idPropio($clave)) return ['message' => "El {$id} es un QR de AVBA: esos los pone el sistema al dar de alta a cada colaborador, no se escriben aquí."];
        $admin = ($usr['rol'] ?? '') === 'ADMIN';
        $b = $this->baseDeCredenciales()[$clave] ?? null;
        if ($b && self::nombreIgual((string)$col['nombre'], $b['nombre'])) return ['como' => 'igual'];
        $duda = ['codigo' => 'CREDENCIAL_DUDA', 'clave' => $id];
        $deQuien = $b ? "«{$b['nombre']}»" . (trim($b['empresa']) !== '' ? " ({$b['empresa']})" : '') : '';
        if ($b && self::mismoNombre((string)$col['nombre'], $b['nombre'])) {
            // Un nombre corto se parece a muchos: a quien no es Administración AVBA no se le enseña media base de uno en uno
            if (!$admin) {
                $n = 0;
                foreach ($this->baseDeCredenciales() as $x) if (self::mismoNombre((string)$col['nombre'], $x['nombre']) && ++$n > self::MAX_PARECIDOS) break;
                if ($n > self::MAX_PARECIDOS) return $duda + ['puede_forzar' => false,
                    'message' => "En la base de credenciales hay varias personas con un nombre parecido a «{$col['nombre']}»: pide a Administración AVBA que ligue la credencial {$id}."];
            }
            return $forzar ? ['como' => 'elegida']
                           : $duda + ['puede_forzar' => true,
                              'message' => "La credencial {$id} está a nombre de {$deQuien}. Tu colaborador es «{$col['nombre']}». Los nombres no son iguales. ¿Es la misma persona?"];
        }
        if ($admin && $forzar) return ['como' => 'forzada'];
        if (!$b) return $duda + ['puede_forzar' => $admin,
                         'message' => "El número {$id} no está en la base de credenciales." . ($admin ? ' ¿Ligarlo de todos modos?' : ' Revisa el número (no es su número de empleado) o pide a Administración AVBA que lo ligue.')];
        return $duda + ['puede_forzar' => $admin,
                'message' => $admin ? "La credencial {$id} está a nombre de {$deQuien}, no de «{$col['nombre']}». ¿Ligarla de todos modos?"
                                    : "La credencial {$id} es de otra persona en la base de credenciales (el nombre no coincide con {$col['nombre']}). Revisa el número (no es su número de empleado) o pide a Administración AVBA que la ligue."];
    }

    /** Los IDs que escribieron («287, 01045») como claves sin ceros; null si alguno no es un número. */
    private static function clavesEscritas($v): ?array {
        $lista = is_array($v) ? $v : preg_split('/[\s,;.\/-]+/', trim((string)$v), -1, PREG_SPLIT_NO_EMPTY);
        $r = [];
        foreach ($lista as $x) {
            $x = trim((string)$x);
            if ($x === '') continue;
            if (!ctype_digit($x) || strlen($x) > 8) return null;
            $r[] = ControlAccesos::claveId($x);
        }
        sort($r);
        return array_values(array_unique($r));
    }

    /** Desde qué día cuenta una liga: el que se eligió (nunca futuro) o, si no se dijo, el inicio de la semana en curso. */
    private static function desdeDeLiga($v): string {
        $hoy = self::hoy();
        return (self::fechaValida($v) && (string)$v <= $hoy ? (string)$v : (Planta::avbaDeLaBase() ? self::inicioDeNomina($hoy) : self::inicioDeSemana($hoy))) . ' 00:00:00';
    }

    /** Lo que hay que decir de las ligas que se acaban de hacer (ligar). */
    private array $avisosDeLiga = [];

    /** Liga una credencial (ya revisada con sePuedeLigar; $origen: igual | elegida | forzada | base). false si ya estaba ligada. */
    private function ligar(int $cid, string $clave, string $desde, string $origen, array $usr): bool {
        $b = $this->baseDeCredenciales()[$clave] ?? null;
        // Las ligas de esa credencial con OTROS colaboradores
        $st = $this->pdo->prepare("SELECT " . self::CAMPOS_LIGA . " FROM asis_credenciales WHERE clave = ? AND colaborador_id <> ?");
        $st->execute([$clave, $cid]);
        $otras = $st->fetchAll(PDO::FETCH_ASSOC);
        $estado = $this->estadoDeLigas($otras);
        $tope = '';
        foreach ($otras as $o) {
            // Sigue «ligada» a otro colaborador, pero la base del cliente ya la dio a otra persona: esa liga se cierra sola
            if ($o['vigente'] !== null && ($estado[(int)$o['id']]['estado'] ?? '') === 'otra') $this->desligar((int)$o['colaborador_id'], $clave, true, $usr);
            // Lo que ya contó para otro colaborador no se cuenta dos veces: para éste empieza cuando DEJÓ DE CONTAR para el
            // otro (cuando se le quitó o, si fue antes, cuando la base del cliente la dio a otra persona)
            $fin = self::finDeLiga($o, $estado);
            if ($fin !== null && $fin > (string)$o['desde'] && $fin > $tope) $tope = $fin;
        }
        if ($tope !== '' && $tope > $desde) {
            $desde = $tope;
            $this->avisosDeLiga[] = 'La credencial ' . Personal::idMostrado($clave) . ' contó para otra persona hasta el ' . substr($tope, 8, 2) . '/' . substr($tope, 5, 2) . '/' . substr($tope, 0, 4)
                                  . ' a las ' . substr($tope, 11, 5) . ': para ésta cuenta desde entonces.';
        }
        $this->memoLigas = null;
        try {
            $this->pdo->prepare("INSERT INTO asis_credenciales (clave, colaborador_id, desde, vigente, nombre_base, empresa_base, origen, creado, usuario) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)")
                      ->execute([$clave, $cid, $desde, mb_substr((string)($b['nombre'] ?? ''), 0, 150), mb_substr((string)($b['empresa'] ?? ''), 0, 150), $origen,
                                 self::ahoraTexto(), mb_substr((string)($usr['usuario'] ?? ''), 0, 50)]);
            $this->siApagados();
            return true;
        } catch (\PDOException $e) {
            if ($e->getCode() !== '23000') throw $e;          // ya hay una liga abierta de esa credencial (otra sesión la ligó un instante antes)
            return false;
        }
    }
    private const LIGA_TOMADA = 'se acaba de ligar a otra persona: vuelve a revisar.';

    /**
     * Quita una liga: no se borra, queda cerrada con quién y cuándo. Con $conservar (ya no usa esa credencial) siguen
     * contando sus registros anteriores a hoy; sin él es «nunca fue su credencial»: dejan de contar también hacia atrás.
     */
    private function desligar(int $cid, string $clave, bool $conservar, array $usr): int {
        $this->memoLigas = null;
        $ahora = self::ahoraTexto();
        $st = $this->pdo->prepare("UPDATE asis_credenciales SET vigente = NULL, hasta = " . ($conservar ? '?' : 'desde') . ", quitado = ?, quitado_por = ?, nota = ?
                                    WHERE clave = ? AND colaborador_id = ? AND vigente = 1");
        $st->execute(array_merge($conservar ? [$ahora] : [], [$ahora, mb_substr((string)($usr['usuario'] ?? ''), 0, 50), $conservar ? 'cerrada' : 'anulada', $clave, $cid]));
        if ($st->rowCount()) $this->siApagados();
        return $st->rowCount();
    }
    /** (CDU) Con los carnets del cliente apagados, una liga que cambia cambia cuáles no sirven: las tabletas bajan la copia otra vez. */
    private function siApagados(): void {
        if (self::conPropios() && self::apagadosInfo($this->pdo)) Personal::tocarPropios($this->pdo);
    }

    /**
     * Guarda las ligas que se confirmaron en la revisión: {ligas: [{colaborador_id, clave}…], desde: 'AAAA-MM-DD',
     * quitar: [{colaborador_id, clave, anular}…]}. Las que no se pueden ligar dicen por qué. Quitar conserva la asistencia
     * que ya contó (ya no usa esa credencial); con «anular», nunca fue suya: deja de contar también hacia atrás.
     */
    public function credencialesGuardar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $ligas = is_array($p['ligas'] ?? null) ? $p['ligas'] : [];
        $quitar = is_array($p['quitar'] ?? null) ? $p['quitar'] : [];
        $adelantar = !empty($p['desde_auto']);                  // también las que se ligaron solas: que cuenten desde ese día
        if (!$ligas && !$quitar && !$adelantar) return ['status' => 'error', 'message' => 'No hay nada que ligar.'];
        if (count($ligas) + count($quitar) > self::MAX_IMPORTAR) return ['status' => 'error', 'message' => 'Son demasiadas a la vez.'];
        if (isset($p['desde']) && $p['desde'] !== '' && (!self::fechaValida($p['desde']) || (string)$p['desde'] > self::hoy()))
            return ['status' => 'error', 'message' => 'El día desde el que cuentan sus entradas no puede ser futuro.'];
        if ($adelantar && !self::fechaValida($p['desde'] ?? null)) return ['status' => 'error', 'message' => 'Di desde qué día cuentan sus entradas.'];
        $desde = self::desdeDeLiga($p['desde'] ?? null);
        $adelantadas = $adelantar ? $this->adelantarAutomaticas($desde, $usr) : 0;
        $buscar = $this->pdo->prepare("SELECT id, nombre, activo FROM asis_colaboradores WHERE id = ?");
        $hechas = 0; $quitadas = 0; $errores = [];
        foreach ($quitar as $q) {
            if (is_array($q)) $quitadas += $this->desligar((int)($q['colaborador_id'] ?? 0), ControlAccesos::claveId((string)($q['clave'] ?? '')), empty($q['anular']), $usr);
        }
        foreach ($ligas as $l) {
            if (!is_array($l)) continue;
            $buscar->execute([(int)($l['colaborador_id'] ?? 0)]);
            $c = $buscar->fetch(PDO::FETCH_ASSOC);
            if (!$c) { $errores[] = 'Un colaborador ya no existe.'; continue; }
            if (!(int)$c['activo']) { $errores[] = "{$c['nombre']}: está dado de baja; reactívalo primero."; continue; }
            $clave = ControlAccesos::claveId(trim((string)($l['clave'] ?? '')));
            // En la revisión cada liga marcada ya se vio con los dos nombres: un nombre parecido queda confirmado ('elegida').
            // Una credencial de alguien que se llama distinto sólo la liga Administración AVBA, con «forzar».
            $v = $this->sePuedeLigar($c, $clave, $usr, true);
            if (($v['como'] ?? '') === 'forzada' && empty($p['forzar'])) $v = $this->sePuedeLigar($c, $clave, $usr, false);
            if (!isset($v['como'])) { $errores[] = "{$c['nombre']}: {$v['message']}"; continue; }
            if ($v['como'] === '') continue;                                   // ya era suya
            if ($this->ligar((int)$c['id'], $clave, $desde, $v['como'], $usr)) $hechas++;
            else $errores[] = "{$c['nombre']}: la credencial " . Personal::idMostrado($clave) . ' ' . self::LIGA_TOMADA;
        }
        $dia = substr($desde, 8, 2) . '/' . substr($desde, 5, 2) . '/' . substr($desde, 0, 4);
        if (!$hechas && !$quitadas && !$adelantar && $errores) return ['status' => 'error', 'ligadas' => 0, 'quitadas' => 0, 'errores' => $errores, 'avisos' => [], 'message' => $errores[0]];
        $msg = $ligas || $quitar ? ($hechas === 1 ? '1 credencial ligada' : "{$hechas} credenciales ligadas") . ($quitadas ? ($quitadas === 1 ? ' y 1 quitada' : " y {$quitadas} quitadas") : '') . '.'
             . ($hechas ? " Sus registros de la caseta cuentan como asistencia desde el {$dia}." : '') : '';
        if ($adelantar) $msg = trim($msg . ' ' . ($adelantadas ? ($adelantadas === 1 ? '1 credencial que se ligó sola cuenta' : "{$adelantadas} credenciales que se ligaron solas cuentan") . " ahora desde el {$dia}: lo que la caseta les registró desde ese día ya es su asistencia."
                                              : "Las credenciales que se ligaron solas ya contaban desde el {$dia} o antes: no cambió nada."));
        $bien = $hechas || $quitadas || $adelantar || !$errores;
        return ['status' => $bien ? 'success' : 'error', 'ligadas' => $hechas, 'quitadas' => $quitadas, 'adelantadas' => $adelantadas, 'errores' => $errores,
                'avisos' => $this->avisosDeLiga,
                'message' => $errores && !$bien ? $errores[0] : $msg . ($this->avisosDeLiga ? ' ' . implode(' ', $this->avisosDeLiga) : '')];
    }

    /**
     * Las credenciales que se ligaron solas (origen «auto», vigentes) cuentan desde el lunes de la semana en que se cargó al
     * colaborador. Si la caseta ya llevaba días registrando antes de cargar la lista, quien administra puede pedir que
     * cuenten desde antes: aquí se mueve su «desde» a ese día. Sólo hacia atrás (lo que ya contó nunca se quita por aquí),
     * nunca a un día futuro (ya revisado) y nunca antes de lo que esa credencial contó para OTRA persona (como en ligar).
     * Regresa cuántas se movieron; en «nota» queda desde dónde venía y quién lo pidió.
     */
    private function adelantarAutomaticas(string $desde, array $usr): int {
        $st = $this->pdo->prepare("SELECT id, clave, colaborador_id, desde FROM asis_credenciales WHERE vigente = 1 AND origen = 'auto' AND desde > ?");
        $st->execute([$desde]);
        $ligas = $st->fetchAll(PDO::FETCH_ASSOC);
        if (!$ligas) return 0;
        $otras = $this->pdo->prepare("SELECT " . self::CAMPOS_LIGA . " FROM asis_credenciales WHERE clave = ? AND colaborador_id <> ?");
        $upd = $this->pdo->prepare("UPDATE asis_credenciales SET desde = ?, nota = ? WHERE id = ? AND vigente = 1 AND desde > ?");
        $n = 0;
        foreach ($ligas as $l) {
            $otras->execute([(string)$l['clave'], (int)$l['colaborador_id']]);
            $o = $otras->fetchAll(PDO::FETCH_ASSOC);
            $estado = $this->estadoDeLigas($o);
            $d = $desde;
            foreach ($o as $x) {
                $fin = self::finDeLiga($x, $estado);
                if ($fin !== null && $fin > (string)$x['desde'] && $fin > $d) $d = $fin;      // contó para otra persona hasta entonces
            }
            if ($d >= (string)$l['desde']) continue;
            $nota = 'contaba desde el ' . substr((string)$l['desde'], 0, 10) . '; desde el ' . substr($d, 0, 10) . ' por ' . mb_substr((string)($usr['usuario'] ?? ''), 0, 50);
            $upd->execute([$d, mb_substr($nota, 0, 190), (int)$l['id'], $d]);
            $n += $upd->rowCount();
        }
        if ($n) $this->memoLigas = null;
        return $n;
    }

    /**
     * El cliente cambió el ID de una persona en su base (Personal::guardar): si la credencial anterior estaba ligada a
     * un colaborador y seguía siendo de esa persona, la liga pasa a la nueva. La anterior queda cerrada (sus registros
     * de antes siguen contando) y la nueva cuenta desde hoy. Si esa credencial ya era de otra persona en la base (la
     * liga estaba cortada), quien cambia de ID es la otra: no se mueve nada.
     */
    public static function alCambiarId(PDO $pdo, string $claveAntes, string $claveNueva, array $usr): void {
        try {
            if ($claveAntes === $claveNueva || !ctype_digit($claveNueva)) return;
            $a = new self($pdo);
            $l = null;
            foreach ($a->ligas(null, true) as $x) if ((string)$x['clave'] === $claveAntes) { $l = $x; break; }
            if (!$l || (string)$l['corte_por'] === 'otra') return;
            $cid = (int)$l['colaborador_id'];
            $st = $pdo->prepare("SELECT nombre FROM asis_colaboradores WHERE id = ?");
            $st->execute([$cid]);
            $suNombre = (string)$l['nombre_base'] !== '' ? (string)$l['nombre_base'] : (string)$st->fetchColumn();
            $persona = (string)($a->baseDeCredenciales()[$claveNueva]['nombre'] ?? '');
            if ($persona === '' || !self::esLaMisma($suNombre, $persona)) return;
            $a->desligar($cid, $claveAntes, true, $usr);
            // Lo que Administración ligó a propósito con otro nombre sigue siendo «a propósito»
            if (!isset($a->credenciales()[$claveNueva])) $a->ligar($cid, $claveNueva, self::hoy() . ' 00:00:00', (string)$l['origen'] === 'forzada' ? 'forzada' : 'base', $usr);
        } catch (\Throwable $e) { error_log('[asistencia] alCambiarId: ' . $e->getMessage()); }
    }

    /** «foraneo» de la página: 1, true, «1», «F», «FORANEO» → foráneo; lo demás, local. */
    private static function esForaneo($v): bool {
        if (is_bool($v)) return $v;
        $t = textoEstandar((string)$v);
        return $t === '1' || $t === 'F' || str_starts_with($t, 'FOR') || $t === 'TRUE';
    }
    public function colaboradorGuardar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $id = (int)($p['id'] ?? 0);
        $c = null;
        if ($id) {
            $st = $this->pdo->prepare("SELECT * FROM asis_colaboradores WHERE id = ?");
            $st->execute([$id]);
            $c = $st->fetch(PDO::FETCH_ASSOC);
            if (!$c) return ['status' => 'error', 'message' => 'Ese colaborador no existe.'];
        }
        $val = fn(string $k, $def) => array_key_exists($k, $p) ? $p[$k] : $def;
        $nombre = mb_substr(textoEstandar($val('nombre', $c['nombre'] ?? '')), 0, 150);
        $numero = mb_substr(strtoupper(trim((string)preg_replace('/\s+/', '', (string)$val('numero', $c['numero'] ?? '')))), 0, 20);
        $puesto = mb_substr(textoEstandar($val('puesto', $c['puesto'] ?? '')), 0, 100);
        $pid = (int)$val('planta_id', $c['planta_id'] ?? 0);
        $activo = !empty($val('activo', $c ? (int)$c['activo'] : 1)) ? 1 : 0;
        if ($nombre === '') return ['status' => 'error', 'message' => 'Escribe el nombre del colaborador.'];
        if ($numero !== '' && !preg_match('/^[0-9A-Z._-]+$/', $numero)) return ['status' => 'error', 'message' => 'El número de empleado lleva sólo números y letras.'];
        $st = $this->pdo->prepare("SELECT nombre, activo FROM asis_plantas WHERE id = ?");
        $st->execute([$pid]);
        $pl = $st->fetch(PDO::FETCH_ASSOC);
        if (!$pl) return ['status' => 'error', 'message' => 'Elige la planta donde trabaja.'];
        if (!(int)$pl['activo'] && $activo && (!$c || !(int)$c['activo'] || (int)$c['planta_id'] !== $pid))
            return ['status' => 'error', 'message' => "La planta «{$pl['nombre']}» está cerrada: elige una planta abierta" . ($c && !(int)$c['activo'] ? ' para reactivarlo.' : '.')];
        if ($numero !== '') {
            $st = $this->pdo->prepare("SELECT nombre FROM asis_colaboradores WHERE numero = ? AND id <> ?");
            $st->execute([$numero, $id]);
            if (($otro = $st->fetchColumn()) !== false) return ['status' => 'error', 'message' => "El número {$numero} ya es de {$otro}."];
        }
        // Su credencial de acceso (si viene el campo): las que escribieron quedan ligadas y las que ya no están se quitan.
        // Se revisa antes de guardar nada. Cada credencial dudosa se confirma por separado (forzar_credencial: los IDs
        // ya confirmados viendo los dos nombres), y esa pregunta, que enseña un nombre de la base del cliente, sólo se
        // hace con el nombre YA guardado del colaborador (así no se consulta la base con un nombre de prueba sin dejar rastro).
        $claves = null; $como = []; $sinLigar = ''; $pendientes = [];
        if (array_key_exists('credenciales', $p)) {
            $claves = self::clavesEscritas($p['credenciales']);
            if ($claves === null) return ['status' => 'error', 'message' => 'El ID de la credencial lleva sólo números (el de su QR); si son dos, sepáralos con una coma.'];
            if ($claves && !$activo) return ['status' => 'error', 'message' => 'Está dado de baja: reactívalo primero para ligarle una credencial.'];
            // Lo que la pantalla tenía cuando abrió la ficha: si ya cambió (se ligó en otro lado), no se pisa
            if ($id && array_key_exists('credenciales_antes', $p)) {
                $ahoraTiene = array_values(array_filter(array_map('strval', array_keys($this->credenciales([$id]))), fn($x) => !Planta::idPropio($x)));   // (su QR propio va aparte)
                sort($ahoraTiene);
                if (self::clavesEscritas($p['credenciales_antes']) !== $ahoraTiene)
                    return ['status' => 'error', 'message' => 'Las credenciales de esta persona cambiaron mientras tenías abierta su ficha: ciérrala y vuelve a abrirla.'];
            }
            $confirmadas = self::clavesEscritas($p['forzar_credencial'] ?? []) ?? [];
            $nombreNuevo = !$c || self::claveNombre((string)$c['nombre']) !== self::claveNombre($nombre);
            foreach ($claves as $cl) {
                $v = $this->sePuedeLigar(['id' => $id, 'nombre' => $nombre], $cl, $usr, in_array((string)$cl, $confirmadas, true));
                if (isset($v['como'])) { $como[$cl] = $v['como']; continue; }
                if (($v['codigo'] ?? '') !== 'CREDENCIAL_DUDA' || !$nombreNuevo) return ['status' => 'error'] + $v;
                if ($c) return ['status' => 'error', 'message' => 'Guarda primero el cambio de nombre y después agrega su credencial.'];
                $sinLigar = ' Su credencial ' . Personal::idMostrado($cl) . ' todavía no se ligó: revísala en su ficha.';
                $pendientes[] = Personal::idMostrado($cl);
            }
        }
        // Infonavit y otro descuento (si viene alguno de sus campos): se revisan antes de guardar nada
        $desc = null;
        if (array_intersect(self::CAMPOS_DESCUENTOS, array_keys($p))) {
            $desc = self::leerDescuentos($p, $id ? ($this->descuentosFijos($id)[$id] ?? self::SIN_DESCUENTOS) : self::SIN_DESCUENTOS);
            if (is_string($desc)) return ['status' => 'error', 'message' => $desc];
        }
        // (cuidado 37) Su turno de día o de noche, si su puesto lo tiene (en blanco: se queda como estaba); vale desde esta semana
        $turno = null;
        if (array_key_exists('turno', $p) && self::conTurnos() && self::tieneTurno($puesto)) {
            $turno = self::turnoDeTexto($p['turno']);
            if ($turno === null) return ['status' => 'error', 'message' => 'El turno es de día o de noche.'];
            if ($turno === '') $turno = null;
        }
        $ahora = self::ahoraTexto();
        // Antes de la transacción: en MariaDB un CREATE TABLE (aunque la tabla ya exista) confirma la transacción abierta
        // y el commit de después falla. Lo que sigue lee la base de credenciales: sus tablas se aseguran aquí.
        try { Personal::asegurarTablas($this->pdo); } catch (\Throwable $e) { error_log('[asistencia] colaboradorGuardar: ' . $e->getMessage()); }
        $propios = self::conPropios();
        $tocar = false;                                // (CDU) cambió lo de su QR propio en la base: las tabletas bajan la copia
        $this->pdo->beginTransaction();
        try {
            if (!$id) {
                $this->pdo->prepare("INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES (?, ?, ?, ?, 1, ?, ?)")
                          ->execute([$numero !== '' ? $numero : null, $nombre, $pid, $puesto, $ahora, $ahora]);
                $id = (int)$this->pdo->lastInsertId();
                if ($claves !== null) $this->ponerCredenciales($id, $como, $usr, true, $p['credenciales_desde'] ?? null);
                if (array_key_exists('foraneo', $p)) $this->ponerForaneo($id, self::esForaneo($p['foraneo']), $usr, (string)($p['_origen'] ?? 'colaborador'));
                if ($desc !== null) $this->ponerDescuentos($id, $desc, $usr, 'colaborador');
                if ($turno !== null) $this->ponerTurno($id, $turno, self::inicioDeNomina(self::hoy()), $usr, (string)($p['_origen'] ?? 'colaborador'));
                $this->pdo->commit();
                // (CDU) al darlo de alta recibe su QR propio, automáticamente
                $qr = $propios ? $this->darQrPropio($id, $nombre, $puesto, $usr) : [];
                // (TMZ, cuidado 60) su QR es el de «Personal por empresa»; si no estaba, entra ahí
                if (Planta::avbaDeLaBase()) {
                    $qr = $this->qrDeLaBase($id, $nombre, $usr);
                    $txtQr = empty($qr['codigo']) ? ' No se le puso su QR: ' . ($qr['error'] ?? '') . '.'
                           : (!empty($qr['nuevo']) ? ' Su QR es el ' . $qr['codigo'] . ' y ya puede entrar: imprímelo o mándalo desde «Personal por empresa».' : ' Su QR es el ' . $qr['codigo'] . ', el que ya tiene: su asistencia se marca sola.');
                } else
                $txtQr = !$propios ? '' : (!empty($qr['codigo']) ? ' Su QR de AVBA es el ' . $qr['codigo'] . ': imprímelo y ya sirve en la caseta.'
                                                                 : ' No se pudo poner su QR de AVBA (' . ($qr['error'] ?? '') . '): toca «Darle su QR».');
                return ['status' => 'success', 'id' => $id, 'message' => "{$nombre} agregado a {$pl['nombre']}." . $txtQr . $sinLigar . ($this->avisosDeLiga ? ' ' . implode(' ', $this->avisosDeLiga) : ''),
                        'credencial_pendiente' => implode(', ', $pendientes)] + ($propios || Planta::avbaDeLaBase() ? ['qr_propio' => (string)($qr['codigo'] ?? '')] : []);
            }
            // De quien sigue de baja no se mueve «actualizado»: es la fecha de su baja (la semana y las marcas sin señal la usan)
            $act = !(int)$c['activo'] && !$activo ? (string)$c['actualizado'] : $ahora;
            $this->pdo->prepare("UPDATE asis_colaboradores SET numero = ?, nombre = ?, planta_id = ?, puesto = ?, activo = ?, actualizado = ? WHERE id = ?")
                      ->execute([$numero !== '' ? $numero : null, $nombre, $pid, $puesto, $activo, $act, $id]);
            if ((int)$c['planta_id'] !== $pid)
                $this->pdo->prepare("INSERT INTO asis_cambios_planta (colaborador_id, planta_anterior, planta_nueva, cuando, usuario) VALUES (?, ?, ?, ?, ?)")
                          ->execute([$id, (int)$c['planta_id'], $pid, $ahora, (string)($usr['usuario'] ?? '')]);
            if ($claves !== null) $this->ponerCredenciales($id, $como, $usr, empty($p['anular_credencial']), $p['credenciales_desde'] ?? null);
            if (array_key_exists('foraneo', $p)) $this->ponerForaneo($id, self::esForaneo($p['foraneo']), $usr, (string)($p['_origen'] ?? 'colaborador'));
            if ($desc !== null) $this->ponerDescuentos($id, $desc, $usr, 'colaborador');
            if ($turno !== null) $this->ponerTurno($id, $turno, self::inicioDeNomina(self::hoy()), $usr, (string)($p['_origen'] ?? 'colaborador'));
            // (CDU) su QR propio en la base lleva su nombre y su puesto; de baja, sale de la base (al reactivarlo vuelve con el mismo)
            $suQr = $propios ? ($this->qrPropios([$id])[$id] ?? '') : '';
            if ($suQr !== '' && $activo && Personal::actualizarPropio($this->pdo, $suQr, $nombre, $puesto)) $tocar = true;
            // Quien queda de baja no tiene credenciales ligadas (lo que ya contó se conserva)
            if (!$activo) foreach (array_keys($this->credenciales([$id])) as $cl) $this->desligar($id, (string)$cl, true, $usr);
            if ($suQr !== '' && !$activo && Personal::quitarPropio($this->pdo, $suQr)) $tocar = true;
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            if ($e instanceof \RuntimeException && str_starts_with($e->getMessage(), 'LIGA:')) return ['status' => 'error', 'message' => substr($e->getMessage(), 5)];
            throw $e;
        }
        if ($tocar) Personal::tocarPropios($this->pdo);
        // (CDU) Al reactivarlo (o si todavía no tenía), su QR propio: el mismo que tenía si sigue libre
        $txtQr = '';
        if ($propios && $activo && ($this->qrPropios([$id])[$id] ?? '') === '') {
            $qr = $this->darQrPropio($id, $nombre, $puesto, $usr);
            $txtQr = !empty($qr['codigo']) ? ' Su QR de AVBA es el ' . $qr['codigo'] . '.' : ' No se pudo poner su QR de AVBA (' . ($qr['error'] ?? '') . ').';
        }
        if (Planta::avbaDeLaBase() && $activo && !(int)$c['activo']) {      // (TMZ, cuidado 60) regresa con su mismo QR
            $qr = $this->qrDeLaBase($id, $nombre, $usr);
            $txtQr = !empty($qr['codigo']) ? ' Su QR es el ' . $qr['codigo'] . '.' : ' No se le puso su QR: ' . ($qr['error'] ?? '') . '.';
        }
        // Si cambió su nombre y ya no es el de su credencial, esa liga deja de contar desde ahora (se anota la hora). Ya guardado: fuera de la transacción.
        if ($activo && (string)$c['nombre'] !== $nombre) {
            try { $this->estadoDeLigas($this->ligas([$id], true), $ahora); } catch (\Throwable $e) { error_log('[asistencia] colaboradorGuardar, ligas: ' . $e->getMessage()); }
        }
        return ['status' => 'success', 'id' => $id, 'message' => ($activo ? "{$nombre} guardado." : "{$nombre} dado de baja (ya no aparece en la lista; su historial se queda)."
                                                                             . ($propios ? ' Su QR de AVBA ya no sirve en la caseta.' : ''))
                                                                 . $txtQr . ($this->avisosDeLiga ? ' ' . implode(' ', $this->avisosDeLiga) : '')];
    }

    /** Deja ligadas a ese colaborador exactamente esas credenciales ([clave => cómo], ya revisadas con sePuedeLigar). */
    private function ponerCredenciales(int $id, array $como, array $usr, bool $conservar, $desde = null): void {
        $claves = array_map('strval', array_keys($como));
        // (CDU) su QR propio no se quita desde aquí: es suyo mientras esté activo (la pantalla no lo pone en este campo)
        $antes = array_values(array_filter(array_map('strval', array_keys($this->credenciales([$id]))), fn($x) => !Planta::idPropio($x)));
        foreach (array_diff($antes, $claves) as $cl) $this->desligar($id, (string)$cl, $conservar, $usr);
        foreach (array_diff($claves, $antes) as $cl) {
            if (!$this->ligar($id, (string)$cl, self::desdeDeLiga($desde), (string)($como[$cl] ?: 'igual'), $usr))
                throw new \RuntimeException('LIGA:La credencial ' . Personal::idMostrado((string)$cl) . ' ' . self::LIGA_TOMADA);
        }
    }

    /* ── Cargar colaboradores desde Excel (la «base de altas») ────────────────
       El Excel de altas trae una hoja por planta y, dentro de cada hoja, un bloque por puesto: el renglón de títulos
       de cada bloque dice el puesto en la columna de los nombres («CONTROL DE ACCESOS | NSS | N-ALTA | CURP | …») y
       abajo vienen las personas. También sirve una lista sencilla con columnas NOMBRE, N.º DE EMPLEADO, PLANTA y PUESTO.
       De cada persona se toman el nombre, el número de empleado (N-ALTA / N EMPLEADO), la planta (la columna PLANTA o,
       si no hay, la hoja) y el puesto (la columna PUESTO o el título del bloque). El NSS, el CURP y las demás columnas
       NO se guardan: sólo sirven para reconocer los renglones de títulos.
       modo=revisar dice qué va a pasar; modo=aplicar lo guarda. «plantas» ({hoja o planta del Excel: id | 'nueva' | 0})
       dice a qué planta va cada una. No da de baja ni reactiva a nadie; a quien ya está sólo le actualiza el nombre, el
       número que le falte, el puesto y la planta. */

    public const MAX_IMPORTAR = 5000;

    /** Una etiqueta de columna para compararla: mayúsculas, sin acentos ni signos («N-ALTA», «N.ALTA» → «N ALTA»). */
    private static function etiqueta(string $s): string {
        return trim((string)preg_replace('/[^A-Z0-9Ñ]+/u', ' ', textoEstandar($s)));
    }
    /** Qué columna es cada cosa en un renglón de títulos: nombre, numero, nss, curp, puesto, planta (las que traiga). */
    private static function titulosDe(array $r): array {
        $m = [];
        foreach ($r as $i => $v) {
            $e = self::etiqueta((string)$v);
            if ($e === '' || mb_strlen($e) > 40) continue;
            $k = null;
            if (preg_match('/^(NSS|N S S|IMSS|AFILIACION|(NUMERO|NUM|NO|N) (DE )?(NSS|IMSS|AFILIACION)|((NUMERO|NUM|NO|N) (DE )?)?(SEGURO|SEGURIDAD) SOCIAL)$/', $e)) $k = 'nss';
            elseif ($e === 'CURP') $k = 'curp';
            // «N-ALTA», «N.ALTA», «N EMPLEADO», «N.º de empleado», «No. de alta»… («NO ALTA» a secas no: puede ser el dato de alguien sin alta)
            elseif (preg_match('/^((N|NUM|NUMERO|NRO|CLAVE|ID|CODIGO)( DE| DEL)? ALTA|NO (DE|DEL) ALTA|(N|NO|NUM|NUMERO|NRO|CLAVE|ID|CODIGO)( DE| DEL)? (EMPLEADO|EMP|NOMINA|TRABAJADOR|COLABORADOR))$/', $e)) $k = 'numero';
            elseif (preg_match('/^(NOMBRE|NOMBRES|NOMBRE COMPLETO|NOMBRE Y APELLIDOS|NOMBRE (DEL|DE LA|DE) (COLABORADOR|EMPLEADO|TRABAJADOR))$/', $e)) $k = 'nombre';
            elseif (preg_match('/^(PUESTO|CARGO|AREA|DEPARTAMENTO|CATEGORIA)$/', $e)) $k = 'puesto';
            elseif (preg_match('/^(PLANTA|SITIO|CENTRO DE TRABAJO)$/', $e)) $k = 'planta';
            if ($k !== null && !isset($m[$k])) $m[$k] = (int)$i;
        }
        return $m;
    }
    /** Cuántos otros títulos de una base de altas trae el renglón (no se guardan: sólo dicen que es un renglón de títulos). */
    private static function otrosTitulos(array $r): int {
        $n = 0;
        foreach ($r as $v) {
            $e = self::etiqueta((string)$v);
            if ($e === '' || strlen($e) > 30) continue;
            if (preg_match('/^(ZAPATOS?|CALZADO|PLAYERAS?|CAMISAS?|PANTALON|TALLAS?|SEGURO|RFC|TELEFONO|DOMICILIO|DIRECCION|EDAD|SEXO|FIRMA|FECHA DE (INGRESO|ALTA|NACIMIENTO))$/', $e)
                || levenshtein($e, 'OBSERVACIONES') <= 3) $n++;
        }
        return $n;
    }
    /**
     * ¿Ese renglón es el de títulos de un bloque? Sí, si trae el NSS, el número o «NOMBRE» y además otro título (de los que
     * se usan o de los demás de una base de altas: «LIMPIEZA | NSS | | | | | ZAPATO | PLAYERA»); «NOMBRE» solo también (una
     * lista sencilla). Con un solo título y nada más, sólo si está en la misma columna que en el bloque anterior de la hoja
     * ($cols) y el renglón no trae números. Así una persona con «NSS» en sus observaciones, o con «NO ALTA» donde va su
     * número, no se toma por un renglón de títulos.
     */
    private static function esTitulos(array $m, array $r, ?array $cols = null): bool {
        if (!isset($m['nss']) && !isset($m['numero']) && !isset($m['nombre'])) return false;
        if (count($m) + self::otrosTitulos($r) >= 2 || isset($m['nombre'])) return true;
        if (!$cols) return false;
        $k = array_key_first($m);
        if (!isset($cols[$k]) || $cols[$k] !== $m[$k]) return false;
        foreach ($r as $v) if (preg_match('/\d{4,}/', (string)$v)) return false;
        return true;
    }
    /**
     * Dónde van los nombres en un bloque: la columna NOMBRE o, si no hay, la que está justo antes del NSS, el número o el
     * CURP (ahí el Excel de altas pone el puesto del bloque). Si el bloque repite esos títulos en las mismas columnas que el
     * anterior ($cols), o esa columna viene vacía en el renglón de títulos (el bloque no repitió el título del NSS), los
     * nombres siguen donde estaban: nunca se toma la columna del NSS por la de los nombres. -1 si no se puede saber.
     */
    private static function columnaDelNombre(array $m, array $r = [], ?array $cols = null): int {
        if (isset($m['nombre'])) return $m['nombre'];
        $anclas = array_intersect_key($m, ['nss' => 1, 'numero' => 1, 'curp' => 1]);
        if (!$anclas) return $cols['nombre'] ?? -1;
        if ($cols && !array_diff_assoc($anclas, $cols)) return $cols['nombre'];
        // El puesto del bloque es el primer texto del renglón de títulos, a la izquierda del NSS, el número o el CURP (un
        // «No.» de consecutivo no cuenta). Así, si el título del NSS falta o viene escrito de otra forma, no se toma su
        // columna por la de los nombres
        $primero = min($anclas);
        for ($i = 0; $i < $primero; $i++) {
            $e = self::etiqueta((string)($r[$i] ?? ''));
            if ($e !== '' && !preg_match('/^(\d+|N|NO|NUM|NUMERO|NRO|CONS|CONSECUTIVO|ITEM)$/', $e)) return $i;
        }
        if ($cols) return $cols['nombre'];
        return $primero - 1;
    }
    /** El nombre de una planta para compararlo como lo compara la base (su llave única no distingue Ñ de N). */
    private static function clavePlanta(string $n): string {
        return str_replace('Ñ', 'N', trim((string)preg_replace('/\s+/', ' ', textoEstandar($n))));
    }
    /** El nombre para compararlo: sólo letras y espacios (textoEstandar ya quitó los acentos). */
    private static function claveNombre(string $n): string {
        return trim((string)preg_replace('/\s+/', ' ', (string)preg_replace('/[^A-ZÑ ]+/u', ' ', textoEstandar($n))));
    }
    /**
     * ¿Dos nombres son de la misma persona? Iguales; o todas las palabras del más corto están en el otro («JUAN PEREZ» y
     * «JUAN CARLOS PEREZ LOPEZ»); o sólo una palabra es distinta y se parece (una letra mal escrita: SOLIS / SOLIZ).
     * Compartir dos palabras no basta: «JOSE ANTONIO HERNANDEZ LOPEZ» y «JOSE MANUEL HERNANDEZ RUIZ» son dos personas.
     */
    private static function mismoNombre(string $a, string $b): bool {
        $ka = self::claveNombre($a); $kb = self::claveNombre($b);
        if ($ka === '' || $kb === '') return false;
        if ($ka === $kb) return true;
        $pal = fn(string $k): array => array_values(array_unique(array_filter(explode(' ', str_replace('Ñ', 'N', $k)), fn($w) => strlen($w) >= 3)));
        $pa = $pal($ka); $pb = $pal($kb);
        [$corto, $largo] = count($pa) <= count($pb) ? [$pa, $pb] : [$pb, $pa];
        if (count($corto) < 2) return false;
        $faltan = array_values(array_diff($corto, $largo));
        if (!$faltan) return true;
        if (count($faltan) > 1) return false;
        $w = $faltan[0]; $tol = strlen($w) >= 6 ? 2 : 1;
        foreach (array_diff($largo, $corto) as $o) if (abs(strlen($o) - strlen($w)) <= $tol && levenshtein($w, $o) <= $tol) return true;
        return false;
    }

    /**
     * Lee las hojas del Excel de altas. Regresa ['personas' => [[hoja, grupo, oculta, renglon, nombre, numero, puesto]…],
     * 'problemas' => renglones que no se pueden cargar, 'avisos' => se cargan pero con algo que revisar,
     * 'sin_leer' => hojas (o renglones) que no se leyeron]. «grupo» es la planta del Excel: la columna PLANTA o la hoja.
     */
    private static function leerAltas(array $hojas): array {
        // Los puestos (títulos de bloque) de todo el archivo: un título suelto entre las personas no es una persona
        $titulos = [];
        foreach ($hojas as $h) {
            foreach ($h['renglones'] as $r) {
                $m = self::titulosDe($r);
                if (isset($m['nombre']) || !self::esTitulos($m, $r)) continue;
                $nc = self::columnaDelNombre($m, $r);
                $t = $nc >= 0 ? mb_substr(textoEstandar((string)($r[$nc] ?? '')), 0, 100) : '';
                if ($t !== '') $titulos[$t] = true;
            }
        }
        $personas = []; $problemas = []; $avisos = []; $sinLeer = [];
        foreach ($hojas as $h) {
            $hoja = (string)$h['nombre'];
            // El primer renglón de títulos completo de la hoja: un bloque anterior que no los repite usa sus columnas
            $ref = null;
            foreach ($h['renglones'] as $r0) {
                $m0 = self::titulosDe($r0);
                if (count($m0) >= 2 && self::esTitulos($m0, $r0) && ($n0 = self::columnaDelNombre($m0, $r0)) >= 0) { $ref = $m0; $ref['nombre'] = $n0; break; }
            }
            $cols = null; $puesto = ''; $antes = count($personas) + count($problemas); $sinTitulos = [];
            foreach ($h['renglones'] as $num => $r) {
                if (implode('', $r) === '') continue;
                $m = self::titulosDe($r);
                if (self::esTitulos($m, $r, $cols)) {
                    $nc = self::columnaDelNombre($m, $r, $cols);
                    if ($nc < 0) continue;                                  // sin lugar para los nombres (y sin bloque anterior)
                    $titulo = isset($m['nombre']) ? '' : mb_substr(textoEstandar((string)($r[$nc] ?? '')), 0, 100);
                    // Un bloque que no repite todos los títulos sigue con las columnas del anterior (la misma disposición),
                    // salvo las que este renglón ya ocupa con otra cosa (el CURP donde antes iba el número)
                    $base = $cols ?? $ref;
                    if ($base && $base['nombre'] === $nc) {
                        foreach ($base as $k => $c) if (!isset($m[$k]) && !in_array($c, $m, true)) $m[$k] = $c;
                    }
                    $m['nombre'] = $nc;
                    $cols = $m; $puesto = $titulo;
                    continue;
                }
                if (!$cols) {                                               // antes del primer renglón de títulos
                    foreach ($r as $v) if (preg_match('/^\s*[^\W\d_]{3,}(\s+[^\W\d_]{2,})+\s*$/u', (string)$v)) { $sinTitulos[] = (int)$num; break; }
                    continue;
                }
                $celda = fn(string $k): string => isset($cols[$k]) ? trim((string)($r[$cols[$k]] ?? '')) : '';
                $nombre = mb_substr(trim((string)preg_replace('/\s+/', ' ', textoEstandar($celda('nombre')))), 0, 150);
                if ($nombre === '') {
                    // Vacío donde van los nombres, pero con un nombre en otra celda de la izquierda: los títulos del bloque
                    // están recorridos. No se salta callado (y no se repite el dato: no se sabe qué es)
                    for ($i = 0; $i < $cols['nombre']; $i++) {
                        $v = textoEstandar((string)($r[$i] ?? ''));
                        if (preg_match('/^[A-ZÑ]{2,}( [A-ZÑ]{2,})+$/u', trim((string)preg_replace('/\s+/', ' ', $v)))) {
                            $problemas[] = ['hoja' => $hoja, 'renglon' => (int)$num, 'motivo' => 'No hay nombre donde van los nombres (¿los títulos de esa hoja están en otra columna?)', 'texto' => ''];
                            break;
                        }
                    }
                    continue;
                }
                $numCrudo = $celda('numero');
                if ($numCrudo === '' && $celda('nss') === '' && $celda('curp') === '' && isset($titulos[$nombre])) { $puesto = $nombre; continue; }
                $donde = ['hoja' => $hoja, 'renglon' => (int)$num];
                if (preg_match('/\d{5,}/', $nombre)) {                       // un NSS o un CURP donde van los nombres: no se repite el dato
                    $problemas[] = $donde + ['motivo' => 'Donde van los nombres hay un número (¿los títulos de esa hoja están en otra columna?)', 'texto' => ''];
                    continue;
                }
                if (count(explode(' ', $nombre)) < 2 || !preg_match('/[A-ZÑ]{2}/u', $nombre) || preg_match('/\d/', $nombre)) {
                    $problemas[] = $donde + ['motivo' => 'No parece el nombre de una persona', 'texto' => $nombre];
                    continue;
                }
                $numero = strtoupper((string)preg_replace('/\s+/', '', $numCrudo));
                if ($numero !== '' && (preg_match('/^[A-Z]{4}\d{6}[A-Z0-9]{6,9}$/', $numero) || preg_match('/^\d{9,}$/', $numero))) {
                    $avisos[] = $donde + ['motivo' => 'Donde va el número de empleado viene un dato que parece un CURP o un NSS: se carga sin número', 'texto' => $nombre];
                    $numero = '';
                } elseif ($numero !== '' && (!preg_match('/^[0-9A-Z._-]+$/', $numero) || !preg_match('/\d/', $numero) || mb_strlen($numero) > 20)) {
                    $avisos[] = $donde + ['motivo' => 'El número «' . mb_substr($numCrudo, 0, 30) . '» no es un solo número de empleado: se carga sin número (escríbelo después en Colaboradores)', 'texto' => $nombre];
                    $numero = '';
                }
                $planta = mb_substr(trim((string)preg_replace('/\s+/', ' ', textoEstandar($celda('planta')))), 0, 120);
                $pto = mb_substr(trim((string)preg_replace('/\s+/', ' ', textoEstandar($celda('puesto')))), 0, 100);
                $personas[] = $donde + ['grupo' => $planta !== '' ? $planta : mb_substr(trim((string)preg_replace('/\s+/', ' ', textoEstandar($hoja))), 0, 120),
                                        'por_columna' => $planta !== '', 'oculta' => !empty($h['oculta']),
                                        'nombre' => $nombre, 'numero' => $numero, 'puesto' => $pto !== '' ? $pto : $puesto];
            }
            if (count($personas) + count($problemas) === $antes) {
                $sinLeer[] = ['hoja' => $hoja, 'motivo' => $cols ? 'No tiene personas debajo de los títulos.'
                    : 'No se encontró un renglón de títulos con «NSS», «N-ALTA» o «N.º de empleado» (o «NOMBRE»): no se carga.'];
            } elseif ($sinTitulos) {
                $sinLeer[] = ['hoja' => $hoja, 'motivo' => (count($sinTitulos) === 1 ? 'El renglón ' . $sinTitulos[0] . ' está' : 'Los renglones ' . min($sinTitulos) . ' a ' . max($sinTitulos) . ' están')
                    . ' antes del primer renglón de títulos y no se ' . (count($sinTitulos) === 1 ? 'leyó' : 'leyeron') . ': pon los títulos arriba de ellos.'];
            }
        }
        return ['personas' => $personas, 'problemas' => $problemas, 'avisos' => $avisos, 'sin_leer' => $sinLeer];
    }

    public function importar(array $p, array $archivo, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        if (empty($archivo['tmp_name']) || (int)($archivo['error'] ?? 1) !== UPLOAD_ERR_OK) return ['status' => 'error', 'message' => 'Elige el archivo de Excel.'];
        if (function_exists('set_time_limit')) @set_time_limit(120);
        $l = LectorTabla::leerHojas((string)$archivo['tmp_name'], (string)($archivo['name'] ?? ''));
        if (!$l['ok']) return ['status' => 'error', 'message' => $l['message']];
        $leido = self::leerAltas($l['hojas']);
        $personas = $leido['personas']; $problemas = $leido['problemas']; $avisos = $leido['avisos'];
        if (!$personas && !$problemas) {
            return ['status' => 'error', 'message' => 'No encontré colaboradores en el archivo. Cada hoja debe traer un renglón de títulos con «NSS», «N-ALTA» o «N.º de empleado» '
                . '(o «NOMBRE») y, debajo, una persona por renglón.', 'sin_leer' => array_values(array_filter($leido['sin_leer'], fn($x) => $x['hoja'] !== ''))];
        }
        if (count($personas) > self::MAX_IMPORTAR) return ['status' => 'error', 'message' => 'El archivo trae más de ' . self::MAX_IMPORTAR . ' personas.'];

        // ── A qué planta va cada «grupo» (la hoja, o lo que diga la columna PLANTA) ──
        $plantas = $this->pdo->query("SELECT id, nombre, activo FROM asis_plantas ORDER BY activo DESC, nombre")->fetchAll(PDO::FETCH_ASSOC);
        $porId = []; $porNombre = [];
        foreach ($plantas as $pl) { $porId[(int)$pl['id']] = $pl; $porNombre[self::clavePlanta((string)$pl['nombre'])] = $pl; }
        $pedido = is_array($p['plantas'] ?? null) ? $p['plantas'] : (is_string($p['plantas'] ?? null) ? json_decode((string)$p['plantas'], true) : null);
        if (!is_array($pedido)) $pedido = [];
        $grupos = [];
        foreach ($personas as $x) {
            $g = $x['grupo'];
            if (!isset($grupos[$g])) $grupos[$g] = ['clave' => $g, 'hoja' => $x['hoja'], 'por_columna' => $x['por_columna'], 'oculta' => $x['oculta'], 'personas' => 0];
            $grupos[$g]['personas']++;
        }
        foreach ($grupos as $g => &$gr) {
            $mismo = $g !== '' ? ($porNombre[self::clavePlanta($g)] ?? null) : null;       // ya hay una planta con ese nombre
            $elige = array_key_exists($g, $pedido) ? $pedido[$g] : null;
            $d = ['tipo' => 'omitida', 'planta_id' => 0, 'planta' => '', 'motivo' => ''];
            $a = function (array $pl) use (&$d) {
                $d = (int)$pl['activo'] ? ['tipo' => 'existente', 'planta_id' => (int)$pl['id'], 'planta' => (string)$pl['nombre'], 'motivo' => '']
                    : ['tipo' => 'cerrada', 'planta_id' => (int)$pl['id'], 'planta' => (string)$pl['nombre'],
                       'motivo' => 'La planta «' . $pl['nombre'] . '» está cerrada: ábrela en Plantas o elige otra.'];
            };
            if ($elige === null) {                                       // lo que se propone
                if ($gr['oculta']) $d['motivo'] = 'Es una hoja oculta del Excel: no se carga, salvo que elijas su planta.';
                elseif ($mismo) $a($mismo);
                elseif ($g !== '') $d = ['tipo' => 'nueva', 'planta_id' => 0, 'planta' => $g, 'motivo' => ''];
                else $d = ['tipo' => 'falta', 'planta_id' => 0, 'planta' => '', 'motivo' => 'El archivo no dice la planta: elígela.'];
            } elseif ($elige === 'nueva') {
                if ($mismo) $a($mismo);
                elseif ($g !== '') $d = ['tipo' => 'nueva', 'planta_id' => 0, 'planta' => $g, 'motivo' => ''];
                else $d = ['tipo' => 'falta', 'planta_id' => 0, 'planta' => '', 'motivo' => 'El archivo no dice la planta: elígela.'];
            } elseif (is_numeric($elige) && (int)$elige > 0) {
                if (isset($porId[(int)$elige])) $a($porId[(int)$elige]);
                else $d = ['tipo' => 'falta', 'planta_id' => 0, 'planta' => '', 'motivo' => 'Esa planta ya no existe: elige otra.'];
            }
            $gr['destino'] = $d;
            $gr['puede_nueva'] = $g !== '' && !$mismo;
        }
        unset($gr);
        $seCarga = fn(string $g): bool => in_array($grupos[$g]['destino']['tipo'], ['existente', 'nueva'], true);
        $aCargar = array_values(array_filter($personas, fn($x) => $seCarga($x['grupo'])));
        $dondeEsta = fn(array $x): string => 'renglón ' . $x['renglon'] . ($x['hoja'] !== '' ? ' de «' . $x['hoja'] . '»' : '');

        // ── Repetidos dentro del archivo ──
        $repetidos = 0; $fuera = [];                                    // índices de $aCargar que no se cargan
        $porNum = [];
        foreach ($aCargar as $i => $x) {
            if ($x['numero'] === '') continue;
            $k = $x['numero'];
            if (!isset($porNum[$k])) { $porNum[$k] = [$i]; continue; }
            $porNum[$k][] = $i;
        }
        foreach ($porNum as $k => $idx) {
            if (count($idx) < 2) continue;
            $misma = true;
            foreach ($idx as $i) if (!self::mismoNombre($aCargar[$idx[0]]['nombre'], $aCargar[$i]['nombre'])) $misma = false;
            if ($misma) {                                               // la misma persona varias veces: queda el último renglón
                foreach (array_slice($idx, 0, -1) as $i) { $fuera[$i] = true; $repetidos++; }
                continue;
            }
            foreach ($idx as $i) {
                $otros = implode(', ', array_map(fn($j) => $dondeEsta($aCargar[$j]), array_filter($idx, fn($j) => $j !== $i)));
                $problemas[] = ['hoja' => $aCargar[$i]['hoja'], 'renglon' => $aCargar[$i]['renglon'], 'motivo' => 'El número ' . $k . ' está repetido con otra persona (' . $otros . ')', 'texto' => $aCargar[$i]['nombre']];
                $fuera[$i] = true;
            }
        }
        $sinCeros = fn(string $n): string => ctype_digit($n) ? (ltrim($n, '0') !== '' ? ltrim($n, '0') : '0') : $n;
        $porNombreArch = [];
        foreach ($aCargar as $i => $x) if (!isset($fuera[$i])) $porNombreArch[self::claveNombre($x['nombre'])][] = $i;
        foreach ($porNombreArch as $idx) {
            if (count($idx) < 2) continue;
            // El mismo nombre con el mismo número escrito con otros ceros («007» en una hoja y «7» en otra): la misma persona
            $porSC = [];
            foreach ($idx as $i) if ($aCargar[$i]['numero'] !== '') $porSC[$sinCeros($aCargar[$i]['numero'])][] = $i;
            foreach ($porSC as $g) foreach (array_slice($g, 0, -1) as $i) { $fuera[$i] = true; $repetidos++; }
            $idx = array_values(array_filter($idx, fn($i) => !isset($fuera[$i])));
            if (count($idx) < 2) continue;
            foreach ($idx as $i) {
                if ($aCargar[$i]['numero'] !== '') continue;            // con números distintos son dos personas que se llaman igual
                $otros = implode(', ', array_map(fn($j) => $dondeEsta($aCargar[$j]), array_filter($idx, fn($j) => $j !== $i)));
                $problemas[] = ['hoja' => $aCargar[$i]['hoja'], 'renglon' => $aCargar[$i]['renglon'], 'motivo' => 'Aparece más de una vez en el archivo (' . $otros . ') y no trae número para distinguirla', 'texto' => $aCargar[$i]['nombre']];
                $fuera[$i] = true;
            }
        }

        // ── Contra los colaboradores que ya están ──
        $existen = $this->pdo->query("SELECT id, numero, nombre, planta_id, puesto, activo FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC);
        $eNum = []; $eNumSC = []; $eNombre = [];
        $idsDeLaBase = array_flip(array_map('intval', $this->pdo->query("SELECT DISTINCT colaborador_id FROM asis_desde_base")->fetchAll(PDO::FETCH_COLUMN)));
        $deLaBase = [];                                                 // los que se agregaron solos de la base y aún no tienen número
        foreach ($existen as $j => $e) {
            $ne = strtoupper((string)($e['numero'] ?? ''));
            if ($ne !== '') { $eNum[$ne] = $j; $eNumSC[$sinCeros($ne)][] = $j; }
            $eNombre[self::claveNombre((string)$e['nombre'])][] = $j;
            if ($ne === '' && isset($idsDeLaBase[(int)$e['id']])) $deLaBase[] = $j;
        }
        $usados = [];                                                   // colaborador ya emparejado con un renglón
        $nuevos = []; $cambian = []; $iguales = 0; $deBaja = []; $sinNumero = 0;
        foreach ($aCargar as $i => $x) {
            if (isset($fuera[$i])) continue;
            $j = null;
            // El mismo número escrito con otros ceros («7» y «007», si Excel guardó la celda como número) y el mismo
            // nombre: es la misma persona, y se queda con el número que ya tiene
            $casi = $x['numero'] !== '' && !isset($eNum[$x['numero']]) ? ($eNumSC[$sinCeros($x['numero'])] ?? []) : [];
            if ($x['numero'] !== '' && isset($eNum[$x['numero']])) {
                $j = $eNum[$x['numero']];
                if (!self::mismoNombre((string)$existen[$j]['nombre'], $x['nombre'])) {
                    $problemas[] = ['hoja' => $x['hoja'], 'renglon' => $x['renglon'], 'motivo' => 'El número ' . $x['numero'] . ' ya es de ' . $existen[$j]['nombre'] . ' en la plataforma', 'texto' => $x['nombre']];
                    continue;
                }
            } elseif (count($casi) === 1 && self::mismoNombre((string)$existen[$casi[0]]['nombre'], $x['nombre'])) {
                $j = $casi[0];
            } else {
                $c = $eNombre[self::claveNombre($x['nombre'])] ?? [];
                if (count($c) > 1) {
                    $problemas[] = ['hoja' => $x['hoja'], 'renglon' => $x['renglon'], 'motivo' => 'Ya hay ' . count($c) . ' colaboradores con ese nombre y no se sabe cuál es: corrígelo a mano en Colaboradores', 'texto' => $x['nombre']];
                    continue;
                }
                if ($c) {
                    $j = $c[0]; $ne = (string)($existen[$j]['numero'] ?? '');
                    if ($x['numero'] !== '' && $ne !== '') {              // mismo nombre con otro número: ¿la misma persona u otra?
                        $problemas[] = ['hoja' => $x['hoja'], 'renglon' => $x['renglon'], 'motivo' => 'Ya hay alguien con ese nombre y el número ' . $ne . ': si es la misma persona, cambia su número en Colaboradores; si es otra, agrégala a mano', 'texto' => $x['nombre'] . ' · N.º ' . $x['numero']];
                        continue;
                    }
                } else {
                    // Alguien que se agregó solo de la base del cliente (traerDeLaBase, todavía sin número) con un nombre igual o
                    // parecido (la base puede escribirlo distinto: «ROSA E. GALVAN» / «ROSA ELENA GALVAN», o los apellidos primero): es
                    // la misma persona si es el único que se parece. Toma el nombre y el número del Excel; su credencial sigue
                    // contando (esLaMisma con el de la base)
                    $parecidos = array_values(array_filter($deLaBase, fn($jb) => !isset($usados[$jb]) && self::esLaMisma((string)$existen[$jb]['nombre'], $x['nombre'])));
                    if (count($parecidos) === 1) $j = $parecidos[0];
                }
            }
            if ($j !== null && isset($usados[$j])) {
                $problemas[] = ['hoja' => $x['hoja'], 'renglon' => $x['renglon'], 'motivo' => 'Es la misma persona que el ' . $dondeEsta($aCargar[$usados[$j]]), 'texto' => $x['nombre']];
                continue;
            }
            $d = $grupos[$x['grupo']]['destino'];
            if ($j === null) { $nuevos[] = $x; if ($x['numero'] === '') $sinNumero++; continue; }
            $usados[$j] = $i;
            $e = $existen[$j];
            if (!(int)$e['activo']) { $deBaja[] = (string)$e['nombre']; continue; }
            $que = [];
            $pon = ['id' => (int)$e['id'], 'nombre' => (string)$e['nombre'], 'numero' => (string)($e['numero'] ?? ''), 'puesto' => (string)$e['puesto'],
                    'planta_id' => (int)$e['planta_id'], 'planta_antes' => (int)$e['planta_id'], 'grupo' => $x['grupo']];
            if ($e['nombre'] !== $x['nombre']) { $que[] = 'Nombre: ' . $e['nombre'] . ' → ' . $x['nombre']; $pon['nombre'] = $x['nombre']; }
            if ($pon['numero'] === '' && $x['numero'] !== '') { $que[] = 'N.º: ' . $x['numero']; $pon['numero'] = $x['numero']; }
            if ($pon['numero'] === '') $sinNumero++;
            if ($x['puesto'] !== '' && $e['puesto'] !== $x['puesto']) { $que[] = 'Puesto: ' . ($e['puesto'] !== '' ? $e['puesto'] : '(vacío)') . ' → ' . $x['puesto']; $pon['puesto'] = $x['puesto']; }
            if ($d['tipo'] === 'nueva' || $d['planta_id'] !== (int)$e['planta_id']) {
                $que[] = 'Planta: ' . ($porId[(int)$e['planta_id']]['nombre'] ?? '(sin planta)') . ' → ' . $d['planta'];
                $pon['planta_id'] = $d['planta_id'];                    // 0 = la planta nueva de su grupo (se sabe al guardar)
                $pon['cambia_planta'] = true;
            }
            if (!$que) { $iguales++; continue; }
            $cambian[] = $pon + ['que' => implode(' · ', $que), 'nombre_nuevo' => $x['nombre']];
        }
        // Los activos de esas plantas que no vienen en el Excel: se quedan como están (sólo se avisa)
        $idsDestino = array_values(array_unique(array_filter(array_map(fn($g) => $g['destino']['tipo'] === 'existente' ? $g['destino']['planta_id'] : 0, $grupos))));
        // (quien viene en un renglón con problema sí viene: no cuenta aquí)
        $numsArch = []; $nombresArch = [];
        foreach ($aCargar as $x) { if ($x['numero'] !== '') $numsArch[$x['numero']] = true; $nombresArch[self::claveNombre($x['nombre'])] = true; }
        $faltan = [];
        foreach ($existen as $j => $e) {
            if (!(int)$e['activo'] || isset($usados[$j]) || !in_array((int)$e['planta_id'], $idsDestino, true)) continue;
            if (isset($numsArch[strtoupper((string)($e['numero'] ?? ''))]) || isset($nombresArch[self::claveNombre((string)$e['nombre'])])) continue;
            $faltan[] = (string)$e['nombre'];
        }
        sort($faltan);
        usort($problemas, fn($a, $b) => [$a['hoja'], $a['renglon']] <=> [$b['hoja'], $b['renglon']]);
        $cuenta = ['nuevos' => count($nuevos), 'cambian' => count($cambian), 'iguales' => $iguales, 'de_baja' => count($deBaja), 'sin_numero' => $sinNumero];
        $info = ['status' => 'success', 'archivo' => mb_substr((string)($archivo['name'] ?? ''), 0, 150),
                 'grupos' => array_values($grupos), 'sin_leer' => $leido['sin_leer'],
                 'plantas' => array_map(fn($pl) => ['id' => (int)$pl['id'], 'nombre' => (string)$pl['nombre'], 'activo' => (bool)$pl['activo']], $plantas),
                 'cuenta' => $cuenta, 'repetidos' => $repetidos,
                 'nuevos' => array_slice(array_map(fn($x) => ['nombre' => $x['nombre'], 'numero' => $x['numero'], 'puesto' => $x['puesto'], 'planta' => $grupos[$x['grupo']]['destino']['planta']], $nuevos), 0, 300),
                 'cambios' => array_slice(array_map(fn($c) => ['nombre' => $c['nombre_nuevo'], 'numero' => $c['numero'], 'que' => $c['que']], $cambian), 0, 60),
                 'problemas' => array_slice($problemas, 0, 80), 'total_problemas' => count($problemas),
                 'avisos' => array_slice($avisos, 0, 40), 'total_avisos' => count($avisos),
                 'de_baja' => array_slice($deBaja, 0, 30), 'faltan' => array_slice($faltan, 0, 30), 'total_faltan' => count($faltan)];
        if (($p['modo'] ?? 'revisar') !== 'aplicar') return $info + ['aplicado' => false];
        foreach ($grupos as $gr) {
            if (in_array($gr['destino']['tipo'], ['falta', 'cerrada'], true))
                return ['status' => 'error', 'message' => ($gr['clave'] !== '' ? '«' . $gr['clave'] . '»: ' : '') . $gr['destino']['motivo']] + $info + ['aplicado' => false];
        }
        if (!$nuevos && !$cambian) return ['status' => 'error', 'message' => 'No hay nada que guardar: nadie nuevo ni con cambios.'] + $info + ['aplicado' => false];

        $ahora = self::ahoraTexto();
        $quien = (string)($usr['usuario'] ?? '');
        $this->pdo->beginTransaction();
        try {
            $idDe = [];                                                 // grupo → id de su planta
            foreach ($grupos as $g => $gr) {
                $d = $gr['destino'];
                if ($d['tipo'] === 'existente') $idDe[$g] = $d['planta_id'];
                elseif ($d['tipo'] === 'nueva') {
                    $this->pdo->prepare("INSERT INTO asis_plantas (nombre, activo, creado, actualizado) VALUES (?, 1, ?, ?)")->execute([$d['planta'], $ahora, $ahora]);
                    $idDe[$g] = (int)$this->pdo->lastInsertId();
                }
            }
            $ins = $this->pdo->prepare("INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES (?, ?, ?, ?, 1, ?, ?)");
            foreach ($nuevos as $x) $ins->execute([$x['numero'] !== '' ? $x['numero'] : null, $x['nombre'], $idDe[$x['grupo']], $x['puesto'], $ahora, $ahora]);
            $upd = $this->pdo->prepare("UPDATE asis_colaboradores SET numero = ?, nombre = ?, planta_id = ?, puesto = ?, actualizado = ? WHERE id = ?");
            $mov = $this->pdo->prepare("INSERT INTO asis_cambios_planta (colaborador_id, planta_anterior, planta_nueva, cuando, usuario) VALUES (?, ?, ?, ?, ?)");
            foreach ($cambian as $c) {
                $pid = !empty($c['cambia_planta']) ? $idDe[$c['grupo']] : $c['planta_id'];
                $upd->execute([$c['numero'] !== '' ? $c['numero'] : null, $c['nombre'], $pid, $c['puesto'], $ahora, $c['id']]);
                if ($pid !== $c['planta_antes']) $mov->execute([$c['id'], $c['planta_antes'], $pid, $ahora, $quien]);
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            if ($e instanceof \PDOException && (string)$e->getCode() === '23000')
                return ['status' => 'error', 'message' => 'Los colaboradores o las plantas cambiaron mientras se cargaba el Excel: vuelve a elegir el archivo para revisarlo de nuevo.'] + $info + ['aplicado' => false];
            throw $e;
        }
        $np = count($problemas);
        // Si a alguien le cambió el nombre y ya no es el de su credencial ligada, esa liga deja de contar desde ahora
        try { $this->estadoDeLigas($this->ligas(null, true), self::ahoraTexto()); } catch (\Throwable $e) { error_log('[asistencia] importar, ligas: ' . $e->getMessage()); }
        return ['aplicado' => true, 'message' => 'Colaboradores cargados: ' . $cuenta['nuevos'] . ($cuenta['nuevos'] === 1 ? ' nuevo, ' : ' nuevos, ') . $cuenta['cambian'] . ' con cambios y '
                . $cuenta['iguales'] . ' sin cambios.' . ($np ? ' ' . $np . ($np === 1 ? ' renglón no se cargó.' : ' renglones no se cargaron.') : '')] + $info;
    }

    /* ── Cuentas de quienes pasan lista ─────────────────────────────────── */

    /** Los perfiles que esta cuenta maneja aquí: NOMINA, sólo los de pase de lista; ADMIN, también NOMINA. */
    private static function rolesQueManeja(array $usr): array {
        return ($usr['rol'] ?? '') === 'ADMIN' ? [self::ROL_LISTA, self::ROL_NOMINA] : (self::esNomina($usr) ? [self::ROL_LISTA] : []);
    }

    /**
     * Vista previa (pedido del usuario: «En control de asistencia necesito que haya una manera de ver exactamente cómo lo
     * vería la persona que ve todos los temas de asistencia por planta»): quien administra la asistencia ve la pantalla como
     * una de las cuentas que maneja (rolesQueManeja: ADMIN las de pase de lista y las de Nómina; NOMINA las de pase de lista).
     * La página manda «como» (el id de esa cuenta) y el enrutador responde como si fuera ella: sus plantas, sus días y lo que
     * su perfil deja ver, también lo que le rechaza. Sólo consultas (VISTA_PREVIA): no se marca ni se guarda nada, ni se le da
     * su llave de subida. Sirve igual en todas las plantas (es el mismo código).
     * @return array ['usr' => la cuenta, como la usa el enrutador] o ['error' => '…']
     */
    public const VISTA_PREVIA = ['SESION', 'ASIS_INICIO', 'ASIS_LISTA', 'ASIS_TURNOS', 'ASIS_SEMANA', 'ASIS_PLANTAS', 'ASIS_COLABORADORES', 'ASIS_CREDENCIALES', 'ASIS_CUENTAS',
                                 'REG_ENLACE', 'REG_LISTAR', 'REG_VER',      // (CDU) los registros por enlace: sólo verlos
                                 'ASIS_PAGOS'];                              // los pagos de nómina: sólo verlos (api/Pagos.php)
    public static function vistaPrevia(PDO $pdo, array $usr, int $id, string $accion): array {
        $roles = self::rolesQueManeja($usr);
        if (!$roles || !empty($usr['por_llave'])) return ['error' => 'Sólo quien administra la asistencia puede ver la pantalla como otra cuenta.'];
        if (!in_array($accion, self::VISTA_PREVIA, true)) return ['error' => 'Vista previa: aquí sólo se ve cómo lo ve esa cuenta; no se marca ni se cambia nada.'];
        $st = $pdo->prepare("SELECT id, usuario, rol, nombre FROM usuarios WHERE id = ? AND activo = 1");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f || !in_array((string)$f['rol'], $roles, true)) return ['error' => 'Esa cuenta no existe, está desactivada o no es de las que manejas.'];
        return ['usr' => ['id' => (int)$f['id'], 'usuario' => (string)$f['usuario'], 'rol' => (string)$f['rol'], 'nombre' => (string)$f['nombre'],
                          'turno' => null, 'modo' => null, 'token' => '', 'vista_previa' => (string)($usr['usuario'] ?? '')]];
    }

    public function cuentas(array $usr): array {
        $roles = self::rolesQueManeja($usr);
        if (!$roles) return self::sinPermiso();
        $st = $this->pdo->prepare("SELECT id, usuario, rol, nombre, activo, ultimo_acceso FROM usuarios WHERE rol IN (" . implode(',', array_fill(0, count($roles), '?')) . ")
                                    ORDER BY activo DESC, FIELD(rol, 'NOMINA', 'ASISTENCIA'), nombre");
        $st->execute($roles);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        $asig = [];
        foreach ($this->pdo->query("SELECT usuario_id, planta_id FROM asis_cuenta_plantas")->fetchAll(PDO::FETCH_ASSOC) as $f) $asig[(int)$f['usuario_id']][] = (int)$f['planta_id'];
        return ['status' => 'success', 'roles' => array_intersect_key(Auth::NOMBRES_ROL, array_flip($roles)), 'cuentas' => array_map(fn($f) => [
            'id' => (int)$f['id'], 'usuario' => (string)$f['usuario'], 'rol' => (string)$f['rol'], 'nombre' => (string)$f['nombre'], 'activo' => (bool)$f['activo'],
            'ultimo_acceso' => $f['ultimo_acceso'], 'plantas' => $f['rol'] === self::ROL_LISTA ? ($asig[(int)$f['id']] ?? []) : [],
        ], $filas)];
    }

    /** Ids de planta de lo que manda la pantalla; null si alguna ya no existe (no se guarda «todas» por error). */
    private function idsPlantas($v): ?array {
        if (!is_array($v)) return [];
        $ids = array_values(array_unique(array_map('intval', array_filter($v, fn($x) => $x !== null && $x !== ''))));
        if (!$ids) return [];
        if (min($ids) <= 0) return null;
        $st = $this->pdo->prepare("SELECT id FROM asis_plantas WHERE id IN (" . implode(',', array_fill(0, count($ids), '?')) . ")");
        $st->execute($ids);
        $ok = array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
        return count($ok) === count($ids) ? $ok : null;
    }
    private const PLANTAS_MAL = ['status' => 'error', 'message' => 'Una de las plantas elegidas ya no existe: vuelve a abrir la cuenta y elige otra vez.'];
    /** Cambia las plantas de una cuenta de una sola vez (si algo falla, se queda como estaba). */
    private function ponerPlantas(int $usuarioId, array $ids): void {
        $propia = !$this->pdo->inTransaction();
        if ($propia) $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare("DELETE FROM asis_cuenta_plantas WHERE usuario_id = ?")->execute([$usuarioId]);
            $ins = $this->pdo->prepare("INSERT INTO asis_cuenta_plantas (usuario_id, planta_id) VALUES (?, ?)");
            foreach ($ids as $pid) $ins->execute([$usuarioId, $pid]);
            if ($propia) $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($propia && $this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $e;
        }
    }

    public function cuentaCrear(array $p, array $usr, Auth $auth): array {
        $roles = self::rolesQueManeja($usr);
        if (!$roles) return self::sinPermiso();
        $rol = strtoupper(trim((string)($p['rol'] ?? self::ROL_LISTA)));
        if (!in_array($rol, $roles, true)) return ['status' => 'error', 'message' => 'Desde aquí sólo se crean cuentas de control de asistencia.'];
        $plantas = $rol === self::ROL_LISTA ? $this->idsPlantas($p['plantas'] ?? []) : [];
        if ($plantas === null) return self::PLANTAS_MAL;
        // La cuenta y sus plantas juntas: nunca queda una cuenta nueva con «todas» porque algo falló a la mitad
        $this->pdo->beginTransaction();
        try {
            $r = $auth->crear(['usuario' => $p['usuario'] ?? '', 'nombre' => $p['nombre'] ?? '', 'password' => $p['password'] ?? '', 'rol' => $rol]);
            if ($r['status'] === 'success' && $plantas) $this->ponerPlantas((int)$r['id'], $plantas);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $e;
        }
        if ($r['status'] === 'success' && $rol === self::ROL_LISTA)
            $r['message'] .= $plantas ? ' Pasa lista en ' . count($plantas) . (count($plantas) === 1 ? ' planta.' : ' plantas.') : ' Pasa lista en todas las plantas.';
        return $r;
    }

    public function cuentaEditar(array $p, array $usr, Auth $auth): array {
        $roles = self::rolesQueManeja($usr);
        if (!$roles) return self::sinPermiso();
        $id = (int)($p['id'] ?? 0);
        $st = $this->pdo->prepare("SELECT id, usuario, rol FROM usuarios WHERE id = ?");
        $st->execute([$id]);
        $c = $st->fetch(PDO::FETCH_ASSOC);
        if (!$c || !in_array((string)$c['rol'], $roles, true)) return ['status' => 'error', 'message' => 'Esa cuenta no es de control de asistencia.'];
        $cambios = array_intersect_key($p, array_flip(['id', 'nombre', 'password', 'activo']));
        if (array_key_exists('rol', $p)) {
            $rol = strtoupper(trim((string)$p['rol']));
            if (!in_array($rol, $roles, true)) return ['status' => 'error', 'message' => 'Desde aquí sólo se manejan cuentas de control de asistencia.'];
            $cambios['rol'] = $rol;
        }
        $rolFinal = $cambios['rol'] ?? (string)$c['rol'];
        $nuevas = $rolFinal === self::ROL_LISTA && array_key_exists('plantas', $p) ? $this->idsPlantas($p['plantas']) : [];
        if ($nuevas === null) return self::PLANTAS_MAL;
        $r = $auth->editar($cambios, $usr);
        if ($r['status'] !== 'success') return $r;
        if ($rolFinal !== self::ROL_LISTA) { $this->ponerPlantas($id, []); return $r; }
        if (array_key_exists('plantas', $p)) {
            $antes = $this->plantasAsignadas($id);
            sort($nuevas); sort($antes);
            if ($nuevas !== $antes) {
                $this->ponerPlantas($id, $nuevas);
                if (($r['message'] ?? '') === 'Sin cambios.') $r['message'] = "Cuenta «{$c['usuario']}» actualizada.";
                $r['message'] .= $nuevas ? ' Pasa lista en ' . count($nuevas) . (count($nuevas) === 1 ? ' planta.' : ' plantas.') : ' Pasa lista en todas las plantas.';
            }
        }
        return $r;
    }

    /* ── Llegadas por turno ─────────────────────────────────────────────
       Pedido del usuario: «lo que yo quiero ver en esa pantalla es a qué hora llegaron quienes llegaron en el turno de
       la mañana, en el turno de la noche… sólo del personal de AVBA. Todos checan en el mismo ingreso». De un día y una
       planta (o todas): cada colaborador cuya asistencia de ese día salió de la caseta —la MISMA regla de la lista, la
       semana y el Excel (asistenciasDe): la entrada que empieza su jornada— va en el turno al que llegó, con la hora de
       su llegada y la de su salida (la de esa jornada, aunque sea al día siguiente).
         · El turno sale de la hora de la entrada (turnoDeLlegada): quien llega hasta LLEGA_ANTES_MIN (2 h) antes del
           cambio de turno de la planta (07:00 y 19:00) llega a ese turno: de 05:00 a 16:59 es el de día y lo demás, el
           de noche (lo de 00:00 a 04:59 cuenta en el día de calendario de la entrada, como la asistencia: «entró de
           madrugada»). La asistencia que salió de una salida sin entrada va en el turno de esa salida (turnoDe).
         · La jornada (jornadaDe): desde esa lectura, las suyas que siguen hasta que se va y vuelve a otro turno (una
           entrada SALIO_Y_VOLVIO_H horas o más después de su última salida), hasta su siguiente asistencia o 24 h.
           «Salió» es su última salida si después no volvió a entrar; si no salió, «sigue dentro» hasta el reinicio de
           las 06:30 que sigue al inicio de su turno (la regla de En planta, salvo que a quien llega temprano a su turno
           de día, de 05:00 a 06:29, el reinicio de esa mañana no lo saca) y después, «sin salida registrada».
         · Aparte: quien tenía su credencial ligada ese día y no la pasó («sin entrada»: descanso, falta o, hoy, que
           todavía no llega; con su última llegada de las dos semanas anteriores) y quien no tiene credencial (se le
           pasa lista a mano). De cada quien, lo marcado a mano ese día y el aviso si contradice a la caseta.
       Cada quien en una sola planta, la regla de la lista: el activo en la suya de ahora; el de baja, en la de ese día. */
    public const LLEGA_ANTES_MIN = 120;

    /** El turno al que llegó con esa asistencia: 'D' (día) o 'N' (noche). */
    public static function turnoDeLlegada(array $a): string {
        $cap = (string)$a['capturado'];
        if (($a['tipo'] ?? '') === 'salida') return ControlAccesos::turnoDe('salida', $cap)[1];
        $m = (int)substr($cap, 11, 2) * 60 + (int)substr($cap, 14, 2);
        return $m >= ControlAccesos::CAMBIO_DIA - self::LLEGA_ANTES_MIN && $m < ControlAccesos::CAMBIO_NOCHE - self::LLEGA_ANTES_MIN ? 'D' : 'N';
    }

    /**
     * La jornada que empieza con la asistencia $a (una entrada, o la salida sin entrada que contó), en las lecturas de
     * esa persona (lecturasDeLigas): las SUYAS que siguen, hasta que se va y vuelve a otro turno, hasta $hasta (su
     * siguiente asistencia) o 24 h. {salio: la lectura de su salida | null, movs: [[E|S, capturado(, 'admin')]…], dentro}
     */
    public static function jornadaDe(array $lecturas, array $a, ?string $hasta, int $ahora): array {
        $ini = (string)$a['capturado'];
        $fin = date('Y-m-d H:i:s', strtotime($ini) + 86400);
        if ($hasta !== null && $hasta < $fin) $fin = $hasta;
        $esSalida = ($a['tipo'] ?? '') === 'salida';
        $salio = $esSalida ? $a : null;
        $movs = [[$esSalida ? 'S' : 'E', $ini]];
        $ultEntrada = $esSalida ? null : $ini;
        $siguio = false;                                   // tiene lecturas después de esta jornada
        foreach ($lecturas as $l) {
            $cap = (string)$l['capturado'];
            if ($cap <= $ini || empty($l['suya']) || !self::lecturaCreible($l)) continue;
            if ($cap >= $fin) { $siguio = true; break; }
            if ($l['tipo'] === 'entrada') {
                // Se fue y volvió a otro turno: su jornada terminó con esa salida
                if ($salio !== null && strtotime($cap) - strtotime((string)$salio['capturado']) >= self::SALIO_Y_VOLVIO_H * 3600) { $siguio = true; break; }
                $salio = null; $ultEntrada = $cap;          // volvió a entrar (comida, regresó por algo): la jornada sigue
                $movs[] = ['E', $cap];
            } elseif ($l['tipo'] === 'salida') {
                $salio = $l;
                $movs[] = ($l['origen'] ?? '') === 'admin' ? ['S', $cap, 'admin'] : ['S', $cap];
            }
        }
        // Sigue dentro: su última lectura es una entrada y no ha pasado el reinicio de las 06:30 que sigue al inicio de su
        // turno (la regla de En planta; a quien llegó temprano a su turno de día, antes de las 06:30, ese reinicio no lo saca)
        $dentro = $salio === null && !$siguio && $ultEntrada !== null && $ahora < ControlAccesos::reinicioDespues(strtotime($ini) + self::LLEGA_ANTES_MIN * 60);
        return ['salio' => $salio, 'movs' => $movs, 'dentro' => $dentro];
    }

    /** Lo que dicen las llegadas por turno de una jornada (horas completas: la pantalla dice si la salida fue otro día). */
    private static function datosDeJornada(array $a, array $j): array {
        $esEntrada = ($a['tipo'] ?? '') === 'entrada';
        $s = $j['salio'];
        $admin = $s !== null && ($s['origen'] ?? '') === 'admin';      // la salida que dio Administración no es la hora en que salió
        return ['llego' => $esEntrada ? (string)$a['capturado'] : '', 'salio' => $s !== null ? (string)$s['capturado'] : '', 'salio_admin' => $admin,
                'dentro' => $j['dentro'],
                // de su llegada a su salida (con lo que haya salido en medio); de quien sigue dentro lo cuenta la pantalla
                'minutos' => $esEntrada && $s !== null && !$admin ? intdiv(strtotime((string)$s['capturado']) - strtotime((string)$a['capturado']), 60) : null,
                'notas' => array_values($a['notas'] ?? []),
                'movs' => count($j['movs']) > 2 ? $j['movs'] : []];        // sólo si salió y volvió a entrar
    }

    public function turnos(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $this->ligarSeguras();
        $hoy = self::hoy();
        $fecha = self::fechaValida($p['fecha'] ?? null) ? (string)$p['fecha'] : $hoy;
        if ($fecha > $hoy) return ['status' => 'error', 'message' => 'Todavía no llega ese día.'];
        $plantas = [];
        foreach ($this->plantasDe($usr, true) as $pl) $plantas[$pl['id']] = $pl['nombre'];
        $pid = (int)($p['planta_id'] ?? 0);
        if ($pid && !isset($plantas[$pid])) return ['status' => 'error', 'message' => 'Esa planta no existe.'];
        $ahora = ControlAccesos::ahora();
        $sig = self::masDias($fecha, 1);

        // Las asistencias de la caseta de cada quien, de la semana anterior a la de ese día hasta el día siguiente: la de
        // ese día, la anterior («su última llegada») y la siguiente (donde termina, a más tardar, su jornada)
        $desde = self::masDias(self::inicioDeSemana($fecha), -7);
        $asis = []; $lect = [];
        try {
            $x = $this->lecturasDeLigas($desde, $sig);
            if ($x !== null) foreach ($x['lecturas'] as $cid => $lista) {
                if (!isset($x['col'][$cid])) continue;
                $lect[$cid] = $lista;
                foreach ($this->porSemanas($lista, $desde, $sig) as $a) {
                    if ($a['fecha'] > $hoy) continue;
                    $pl = self::plantaDeAsistencia($cid, $a, $x);
                    if ($pl !== null) $asis[$cid][] = ['colaborador_id' => $cid, 'planta_id' => $pl] + $a;
                }
            }
        } catch (\Throwable $e) {
            error_log('[asistencia] llegadas por turno: ' . $e->getMessage());
            $this->accesosLeidos = false; $asis = []; $lect = [];
        }
        // Lo marcado a mano ese día, con el aviso si contradice a la caseta (la regla de siempre: ultimasMarcas)
        $auto = [];
        $ayer = self::masDias($fecha, -1);
        foreach ($asis as $cid => $lista) foreach ($lista as $a) if ($a['fecha'] === $fecha || $a['fecha'] === $ayer) $auto[$cid][$a['fecha']] = self::marcaDeAsistencia($a);
        $marcas = $this->ultimasMarcas($fecha, $fecha, null, $auto);
        $conCredencial = $this->diasConCredencial();

        $grupos = ['D' => [], 'N' => []]; $sinEntrada = ['D' => [], 'N' => [], '' => []]; $sinCredencial = []; $dentro = 0;
        $finDelDia = $sig . ' 00:00:00';
        foreach ($this->pdo->query("SELECT id, numero, nombre, puesto, planta_id, activo, creado, actualizado FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC) as $c) {
            $cid = (int)$c['id'];
            $activo = (int)$c['activo'] === 1;
            $m = $marcas[$cid][$fecha] ?? null;
            $a = $antes = $despues = null;
            foreach ($asis[$cid] ?? [] as $s) {
                if ($s['fecha'] < $fecha) $antes = $s;
                elseif ($s['fecha'] === $fecha) $a = $s;
                elseif ($despues === null) $despues = $s;
            }
            // Quién sale ese día: el activo que ya se había dado de alta; el de baja, si tiene algo ese día o si se dio de
            // baja después (ese día todavía estaba). Cada quien en una sola planta (la regla de la lista)
            $hay = $a !== null || $m !== null;
            $yaEstaba = (string)$c['creado'] < $finDelDia;
            if ($activo ? !$yaEstaba && !$hay : !$hay && !($yaEstaba && (string)$c['actualizado'] >= $finDelDia)) continue;
            $planta = $activo ? (int)$c['planta_id'] : ($a ? $a['planta_id'] : ($m ? (int)$m['planta_id'] : (int)$c['planta_id']));
            if ($pid ? $planta !== $pid : !isset($plantas[$planta])) continue;
            $fila = ['id' => $cid, 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                     'planta' => $plantas[$planta] ?? '', 'activo' => $activo,
                     'marca' => $m && $m['origen'] === 'lista' ? ['estado' => $m['estado'], 'hora' => $m['hora'], 'por' => $m['por']] : null,
                     'aviso' => (string)($m['aviso'] ?? '')];
            if ($a !== null) {
                $j = self::jornadaDe($lect[$cid] ?? [], $a, $despues ? (string)$despues['capturado'] : null, $ahora);
                if ($j['dentro']) $dentro++;
                $grupos[self::turnoDeLlegada($a)][] = $fila + self::datosDeJornada($a, $j);
            } elseif ($this->accesosLeidos && self::conCredencialEl($conCredencial[$cid] ?? [], $fecha)) {
                // Su última llegada (de las dos semanas anteriores): a qué turno y, si fue anoche, si sigue dentro
                $ult = null;
                if ($antes !== null) {
                    $j = self::jornadaDe($lect[$cid] ?? [], $antes, $despues ? (string)$despues['capturado'] : null, $ahora);
                    if ($j['dentro']) $dentro++;
                    $ult = ['fecha' => $antes['fecha'], 'turno' => self::turnoDeLlegada($antes)] + self::datosDeJornada($antes, $j);
                }
                $sinEntrada[$ult['turno'] ?? ''][] = $fila + ['ultima' => $ult];
            } else $sinCredencial[] = $fila;
        }
        // Cada turno por hora de llegada (o de salida, si no se registró su entrada); sin entrada: primero quien la última
        // vez llegó al turno de día, luego al de noche y al final quien no ha llegado en dos semanas
        foreach ($grupos as &$g) usort($g, fn($u, $v) => [$u['llego'] ?: $u['salio'], $u['nombre']] <=> [$v['llego'] ?: $v['salio'], $v['nombre']]);
        unset($g);
        foreach ($sinEntrada as &$g) self::ordenar($g);
        unset($g);
        self::ordenar($sinCredencial);
        $turno = fn(string $clave, string $nombre, int $cambio) => ['clave' => $clave, 'nombre' => $nombre, 'cambio' => ControlAccesos::hora($cambio),
            'desde' => ControlAccesos::hora($cambio - self::LLEGA_ANTES_MIN), 'personas' => $grupos[$clave]];
        $resp = ['status' => 'success', 'fecha' => $fecha, 'hoy' => $hoy, 'planta_id' => $pid, 'planta' => $pid ? $plantas[$pid] : 'Todas las plantas',
                 'turnos' => [$turno('D', 'Turno de día', ControlAccesos::CAMBIO_DIA), $turno('N', 'Turno de noche', ControlAccesos::CAMBIO_NOCHE)],
                 'sin_entrada' => array_merge($sinEntrada['D'], $sinEntrada['N'], $sinEntrada['']), 'sin_credencial' => $sinCredencial,
                 'cifras' => ['dia' => count($grupos['D']), 'noche' => count($grupos['N']), 'sin_entrada' => count($sinEntrada['D']) + count($sinEntrada['N']) + count($sinEntrada['']),
                              'sin_credencial' => count($sinCredencial), 'dentro' => $dentro],
                 // false: no se pudo leer el control de accesos (nadie queda «sin entrada»)
                 'accesos' => $this->accesosLeidos,
                 // el personal de AVBA de la base que no se pudo agregar (no se sabe su planta): la pantalla lo dice
                 'aviso_planta' => $this->avisoPlanta()];
        $resp['firma'] = substr(md5(json_encode($resp)), 0, 16);          // sin cambios: sólo se dice (pocos datos)
        $ahoraTx = self::ahoraTexto();                                     // con ésta la pantalla cuenta cuánto lleva dentro quien sigue
        if ((string)($p['firma'] ?? '') === $resp['firma']) return ['status' => 'success', 'sin_cambios' => true, 'fecha' => $fecha, 'firma' => $resp['firma'], 'ahora' => $ahoraTx];
        return $resp + ['ahora' => $ahoraTx];
    }

    /* ── Resumen de la semana ───────────────────────────────────────────── */

    /** El primer día de la semana que contiene a $f (según INICIO_SEMANA). */
    /** El primer día de la semana de la nómina que contiene a $f (domingo: INICIO_NOMINA). */
    public static function inicioDeNomina(string $f): string {
        $n = (int)date('N', strtotime($f . ' 12:00:00'));
        return self::masDias($f, -((($n - self::INICIO_NOMINA) % 7 + 7) % 7));
    }
    /** «domingo 06/12/2026» */
    private static function diaYFecha(string $f): string { return self::DIAS_LARGOS[(int)date('N', strtotime($f . ' 12:00:00'))] . ' ' . self::fechaTexto($f); }
    public static function inicioDeSemana(string $f): string {
        $n = (int)date('N', strtotime($f . ' 12:00:00'));
        return self::masDias($f, -((($n - self::INICIO_SEMANA) % 7 + 7) % 7));
    }

    private function calcularSemana(array $p, array $usr): array {
        $hoy = self::hoy();
        $desde = self::fechaValida($p['desde'] ?? null) ? (string)$p['desde'] : self::inicioDeNomina($hoy);   // la semana de la nómina: de domingo a sábado
        $hasta = self::masDias($desde, 6);
        $pid = (int)($p['planta_id'] ?? 0);
        $plantas = [];
        foreach ($this->plantasDe($usr, true) as $pl) $plantas[$pl['id']] = $pl['nombre'];
        if ($pid && !isset($plantas[$pid])) return ['status' => 'error', 'message' => 'Esa planta no existe.'];

        $marcas = $this->ultimasMarcas($desde, $hasta);
        // Los bonos y descuentos de la semana (de la plantilla): sólo con la semana desde su domingo (así se guardan)
        $conMontos = $desde === self::inicioDeNomina($desde);
        $montos = $conMontos ? $this->montosDe($desde) : [];
        // Local o foráneo de cada quien y el apoyo por día laborado a los foráneos (también sólo con la semana desde su domingo)
        $foraneos = $this->foraneos();
        $descFijos = $this->descuentosFijos();                       // Infonavit y otro descuento (de su ficha: valen cada semana)
        $turnos = $this->turnosDe(self::inicioDeNomina($desde));     // (cuidado 37) el turno de día o de noche de esa semana
        $apoyo = $conMontos ? $this->apoyoDe($desde) : null;
        $porDia = $apoyo ? $apoyo['monto'] : 0.0;
        $col = $this->pdo->query("SELECT * FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC);
        // Los días en que cada quien tenía su credencial ligada: un día pasado sin nada es «sin entrada» (no pasó su
        // credencial), no «sin marcar» (nadie le pasó lista)
        $conCredencial = $this->diasConCredencial();
        $dias = [];
        for ($i = 0, $d = $desde; $i < 7; $i++, $d = self::masDias($d, 1)) {
            $dias[] = ['fecha' => $d, 'nombre' => self::DIAS_CORTOS[(int)date('N', strtotime($d . ' 12:00:00'))] . ' ' . (int)substr($d, 8, 2),
                       'futuro' => $d > $hoy, 'asistieron' => 0, 'faltaron' => 0, 'sin_marcar' => 0, 'sin_entrada' => 0];
        }
        $filas = [];
        $tot = ['asistencias' => 0, 'faltas' => 0, 'sin_marcar' => 0, 'sin_entrada' => 0, 'bonos' => 0.0, 'descuentos' => 0.0, 'apoyo' => 0.0, 'foraneos' => 0,
                'infonavit' => 0, 'otro_descuento' => 0]
             + (self::conTurnos() ? ['turno_dia' => 0, 'turno_noche' => 0, 'sin_turno' => 0, 'un_turno' => 0] : []);
        foreach ($col as $c) {
            $cid = (int)$c['id'];
            $m = $marcas[$cid] ?? [];
            ksort($m);
            $activo = (int)$c['activo'] === 1;
            $alta = substr((string)$c['creado'], 0, 10);              // antes de darse de alta no se le cuenta «sin marcar»
            $baja = $activo ? '' : substr((string)$c['actualizado'], 0, 10);   // ni desde el día en que se dio de baja
            $mo = $montos[$cid] ?? null;
            if ($alta > $hasta && !$m && !$mo) continue;               // todavía no estaba (sí, si la plantilla le cargó algo)
            if (!$activo && !$m && !$mo && $baja <= $desde) continue;  // ya se había ido antes de la semana
            $plantaFila = (int)$c['planta_id'];
            if ($m && !$activo) { $u = end($m); $plantaFila = $u['planta_id']; }   // de baja: la planta de su última marca (por fecha)
            if ($pid && $plantaFila !== $pid) continue;
            if (!isset($plantas[$plantaFila])) continue;
            $fila = ['id' => $cid, 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                     'planta' => $plantas[$plantaFila], 'activo' => $activo, 'alta' => $alta, 'baja' => $baja, 'marcas' => [],
                     // 'caseta': los días en que la asistencia salió del control de accesos, con lo que pasó («entró 06:05»);
                     // 'sin_entrada_dias': días ya pasados en que tenía su credencial ligada y no la pasó; 'avisos': lo que hay que revisar
                     'caseta' => [], 'sin_entrada_dias' => [], 'avisos' => [],
                     'asistencias' => 0, 'faltas' => 0, 'sin_marcar' => 0, 'sin_entrada' => 0,
                     // (la plantilla de la semana) sus bonos y descuentos en pesos, para la nómina; null: no se le cargaron
                     'bonos' => $mo ? $mo['bonos'] : null, 'descuentos' => $mo ? $mo['descuentos'] : null, 'concepto' => $mo ? $mo['concepto'] : '',
                     'foraneo' => isset($foraneos[$cid]), 'apoyo' => null] + self::descuentosDeFila($descFijos[$cid] ?? null)
                   + self::turnoDeFila((string)$c['puesto'], $turnos[$cid] ?? null);
            if ($mo) { $tot['bonos'] += $mo['bonos']; $tot['descuentos'] += $mo['descuentos']; }
            if (($g = self::grupoTurno($fila)) > 0) $tot[[1 => 'turno_dia', 2 => 'turno_noche', 3 => 'sin_turno', 4 => 'un_turno'][$g]]++;
            if ($fila['infonavit']) $tot['infonavit']++;
            if ($fila['otro_descuento']) $tot['otro_descuento']++;
            foreach ($dias as $k => $d) {
                $f = $d['fecha'];
                $e = $m[$f]['estado'] ?? '';
                $fila['marcas'][$f] = $e;
                if ($e === 'A' && ($m[$f]['origen'] ?? '') === 'accesos') {
                    $fila['caseta'][$f] = ($m[$f]['entro'] !== '' ? 'entró a las ' . $m[$f]['entro'] : 'salió a las ' . $m[$f]['salio']) . ($m[$f]['nota'] !== '' ? ' · ' . $m[$f]['nota'] : '');
                }
                if (($m[$f]['aviso'] ?? '') !== '') $fila['avisos'][$f] = $m[$f]['aviso'];
                elseif ($e === 'A' && ($m[$f]['origen'] ?? '') === 'accesos' && $m[$f]['nota'] !== '') $fila['avisos'][$f] = 'Asistencia por la caseta: ' . $fila['caseta'][$f] . '.';
                if ($e === 'A') { $fila['asistencias']++; $dias[$k]['asistieron']++; }
                elseif ($e === 'F') { $fila['faltas']++; $dias[$k]['faltaron']++; }
                elseif (!$d['futuro'] && $f >= $alta && ($activo || $f < $baja)) {
                    if ($f < $hoy && $this->accesosLeidos && self::conCredencialEl($conCredencial[$cid] ?? [], $f)) { $fila['sin_entrada']++; $dias[$k]['sin_entrada']++; $fila['sin_entrada_dias'][] = $f; }
                    else { $fila['sin_marcar']++; $dias[$k]['sin_marcar']++; }
                }
            }
            foreach (['asistencias', 'faltas', 'sin_marcar', 'sin_entrada'] as $t) $tot[$t] += $fila[$t];
            // El apoyo: días laborados × el monto por día, sólo a los foráneos
            if ($fila['foraneo']) { $tot['foraneos']++; if ($porDia > 0) { $fila['apoyo'] = round($fila['asistencias'] * $porDia, 2); $tot['apoyo'] += $fila['apoyo']; } }
            $filas[] = $fila;
        }
        self::ordenarPorPlantaYTurno($filas);                        // por planta y (cuidado 37) por turno: día, noche, sin turno, un solo turno
        foreach ($filas as &$f) foreach (['caseta', 'avisos'] as $k) if (!$f[$k]) $f[$k] = (object)[];       // en JSON, siempre un objeto {fecha: texto}
        unset($f);
        return ['status' => 'success', 'desde' => $desde, 'hasta' => $hasta, 'hoy' => $hoy, 'planta_id' => $pid,
                'planta' => $pid ? $plantas[$pid] : 'Todas las plantas', 'dias' => $dias, 'colaboradores' => $filas, 'totales' => $tot + ['personas' => count($filas)],
                'accesos' => $this->accesosLeidos, 'con_montos' => $conMontos, 'hay_montos' => (bool)$montos, 'apoyo' => $apoyo, 'turnos' => self::reglaTurnos()];
    }

    /* ── Local o foráneo y el apoyo (cuidado 35) ── */
    public const MAX_APOYO = 100000;                              // pesos por día: más que eso es un error de dedo
    /** Los colaboradores foráneos: [colaborador_id => true] (el último renglón de cada uno; sin renglón, local). */
    private function foraneos(): array {
        $r = [];
        foreach ($this->pdo->query("SELECT colaborador_id, foraneo FROM asis_origen ORDER BY id")->fetchAll(PDO::FETCH_ASSOC) as $f) {
            if ((int)$f['foraneo']) $r[(int)$f['colaborador_id']] = true; else unset($r[(int)$f['colaborador_id']]);
        }
        return $r;
    }
    /** Le pone local o foráneo a un colaborador (sólo si cambia). true si cambió. */
    private function ponerForaneo(int $cid, bool $foraneo, array $usr, string $origen): bool {
        $st = $this->pdo->prepare("SELECT foraneo FROM asis_origen WHERE colaborador_id = ? ORDER BY id DESC LIMIT 1");
        $st->execute([$cid]);
        $ya = $st->fetchColumn();
        if ((bool)(int)($ya === false ? 0 : $ya) === $foraneo) return false;
        $this->pdo->prepare("INSERT INTO asis_origen (colaborador_id, foraneo, cambiado, usuario, usuario_nombre, origen) VALUES (?, ?, ?, ?, ?, ?)")
                  ->execute([$cid, $foraneo ? 1 : 0, self::ahoraTexto(), (string)($usr['usuario'] ?? ''), (string)($usr['nombre'] ?? ''), $origen]);
        return true;
    }
    /* ── Turno de día y de noche (cuidado 37) ──
       Pedido del usuario: «vamos a hacer la separación entre turno de día y turno de noche. Solo aplica para control de acceso y para
       médicos. Para hidratación es solo un turno». Sólo los puestos de la regla puestosConTurno de la planta (CDU) tienen turno; los
       demás, un solo turno. Cada colaborador de esos puestos tiene el suyo (D | N) desde una semana de la nómina (su domingo) en
       adelante; el primero que se le pone vale desde siempre. Sólo separa a la gente (la semana, la plantilla, los pagos): el sueldo
       por día es el mismo en los dos turnos (respuesta del usuario). */
    public const TURNOS = ['D' => 'Día', 'N' => 'Noche'];
    private const DESDE_SIEMPRE = '2000-01-02';                 // un domingo antes de todo: el primer turno de cada quien vale para todas las semanas
    /** ¿La planta separa a su gente en turno de día y de noche? (regla puestosConTurno) */
    public static function conTurnos(): bool { return (bool)Planta::puestosConTurno(); }
    /** El nombre de un puesto para compararlo, sin la «s» ni la vocal del final: «Paramédicos» → «PARAMEDIC». */
    private static function raizPuesto(string $p): string {
        $k = trim((string)preg_replace('/\s+/', ' ', textoEstandar($p)));
        $k = (string)preg_replace('/S$/', '', $k);
        return (string)preg_replace('/[AEO]$/', '', $k);
    }
    /** ¿Ese puesto trabaja en turno de día o de noche? («CONTROL DE ACCESOS», «PARAMÉDICA»… sí; «PUNTO DE HIDRATACIÓN», no) */
    public static function tieneTurno(string $puesto): bool {
        $k = trim((string)preg_replace('/\s+/', ' ', textoEstandar($puesto)));
        if ($k === '') return false;
        foreach (Planta::puestosConTurno() as $x) { $r = self::raizPuesto($x); if (mb_strlen($r) >= 4 && str_contains($k, $r)) return true; }
        return false;
    }
    /** Los puestos con turno, en palabras: «Control de acceso, Paramédicos y Médicos». */
    public static function textoPuestosConTurno(): string {
        $l = Planta::puestosConTurno();
        return count($l) > 1 ? implode(', ', array_slice($l, 0, -1)) . ' y ' . end($l) : (string)($l[0] ?? '');
    }
    /** Lo que se escribió como turno: 'D' | 'N' | '' (en blanco) | null (no se entiende). */
    public static function turnoDeTexto($v): ?string {
        $t = trim((string)preg_replace('/[\s.]+/', ' ', textoEstandar((string)$v)));
        $t = (string)preg_replace('/^(TURNO )?(DE )?/', '', $t);
        if ($t === '' || in_array($t, ['-', '—', '–'], true)) return '';
        if ($t === 'D' || str_starts_with($t, 'DIA') || $t === 'DIURNO' || $t === 'MATUTINO') return 'D';
        if ($t === 'N' || str_starts_with($t, 'NOCHE') || $t === 'NOCTURNO') return 'N';
        return null;
    }
    /** [colaborador_id => {turno, desde, cambiado, por}]: el turno que vale en la semana de la nómina que empieza en $semana. */
    private function turnosDe(string $semana, ?int $soloDe = null): array {
        if (!self::conTurnos()) return [];
        $st = $this->pdo->prepare("SELECT colaborador_id, desde, turno, cambiado, usuario_nombre FROM asis_turnos WHERE desde <= ?"
                                  . ($soloDe !== null ? " AND colaborador_id = ?" : "") . " ORDER BY desde, id");
        $st->execute($soloDe !== null ? [$semana, $soloDe] : [$semana]);
        $r = [];
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
            $r[(int)$f['colaborador_id']] = ['turno' => (string)$f['turno'], 'desde' => (string)$f['desde'], 'cambiado' => (string)$f['cambiado'], 'por' => (string)$f['usuario_nombre']];
        }
        return $r;
    }
    /** El turno de una fila (con su puesto): {turno: 'D' | 'N' | '', con_turno: bool}. Sin turno en su puesto: un solo turno. */
    private static function turnoDeFila(string $puesto, ?array $t): array {
        if (!self::conTurnos()) return [];
        $con = self::tieneTurno($puesto);
        return ['turno' => $con ? (string)($t['turno'] ?? '') : '', 'con_turno' => $con];
    }
    /** El grupo de una fila para separarlas: 1 día, 2 noche, 3 sin turno todavía, 4 un solo turno (sin la regla, todos 0). */
    private static function grupoTurno(array $f): int {
        if (!array_key_exists('con_turno', $f)) return 0;
        if (!$f['con_turno']) return 4;
        return ['D' => 1, 'N' => 2][$f['turno']] ?? 3;
    }
    /** El turno de una fila en palabras, para los Excel: «DÍA», «NOCHE», «SIN TURNO» o «UN SOLO TURNO». */
    private static function textoTurno(array $f): string {
        return [1 => 'DÍA', 2 => 'NOCHE', 3 => 'SIN TURNO', 4 => 'UN SOLO TURNO'][self::grupoTurno($f)] ?? '';
    }
    /** Ordena por planta, por turno (día, noche, sin turno, un solo turno) y por número y nombre. */
    private static function ordenarPorPlantaYTurno(array &$filas): void {
        usort($filas, fn($a, $b) => strcmp((string)($a['planta'] ?? ''), (string)($b['planta'] ?? '')));
        $grupos = [];
        foreach ($filas as $f) $grupos[($f['planta'] ?? '') . "\x00" . self::grupoTurno($f)][] = $f;
        ksort($grupos, SORT_STRING);
        $filas = [];
        foreach ($grupos as $g) { self::ordenar($g); array_push($filas, ...$g); }
    }
    /**
     * Le pone su turno (D | N) a un colaborador desde la semana de la nómina que empieza en $semana (sólo si cambia). El primero que
     * se le pone vale desde siempre. true si cambió.
     */
    private function ponerTurno(int $cid, string $turno, string $semana, array $usr, string $origen): bool {
        if (!isset(self::TURNOS[$turno])) return false;
        $ya = $this->turnosDe($semana, $cid)[$cid] ?? null;
        if ($ya && $ya['turno'] === $turno) return false;
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM asis_turnos WHERE colaborador_id = ?");
        $st->execute([$cid]);
        $desde = (int)$st->fetchColumn() === 0 ? self::DESDE_SIEMPRE : $semana;
        $this->pdo->prepare("INSERT INTO asis_turnos (colaborador_id, desde, turno, cambiado, usuario, usuario_nombre, origen) VALUES (?, ?, ?, ?, ?, ?, ?)")
                  ->execute([$cid, $desde, $turno, self::ahoraTexto(), (string)($usr['usuario'] ?? ''), (string)($usr['nombre'] ?? ''), $origen]);
        return true;
    }
    /** La regla para las pantallas: {puestos, texto} o null (sin turnos en la planta). */
    private static function reglaTurnos(): ?array {
        return self::conTurnos() ? ['puestos' => Planta::puestosConTurno(), 'texto' => self::textoPuestosConTurno()] : null;
    }

    /* ── Infonavit y otro descuento de cada colaborador (cuidado 35) ──
       Pedido del usuario: «en el perfil de colaboradores debe especificarse si cuenta con Infonavit o con algún otro descuento. Si
       habilitamos la pestaña de Infonavit, nos permita ingresar algún monto. Todavía no lo tengo claro, pero que sí exista el botón».
       Son fijos de cada persona (en su ficha); el monto es opcional y por ahora sólo se anota: cómo se descuenta cada semana se
       define con el cálculo de la nómina. Salen en Colaboradores, en la semana y en su Excel. */
    private const SIN_DESCUENTOS = ['infonavit' => false, 'infonavit_monto' => null, 'otro' => false, 'otro_concepto' => '', 'otro_monto' => null];
    private const CAMPOS_DESCUENTOS = ['infonavit', 'infonavit_monto', 'otro_descuento', 'otro_concepto', 'otro_monto'];
    /** [colaborador_id => {infonavit, infonavit_monto, otro, otro_concepto, otro_monto, cuando, por}]: el último renglón de cada uno. */
    private function descuentosFijos(?int $soloDe = null): array {
        $st = $this->pdo->prepare("SELECT * FROM asis_descuentos" . ($soloDe !== null ? " WHERE colaborador_id = ?" : "") . " ORDER BY id");
        $st->execute($soloDe !== null ? [$soloDe] : []);
        $r = [];
        $m = fn($v) => $v === null ? null : round((float)$v, 2);
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
            $r[(int)$f['colaborador_id']] = ['infonavit' => (bool)(int)$f['infonavit'], 'infonavit_monto' => $m($f['infonavit_monto']),
                                             'otro' => (bool)(int)$f['otro'], 'otro_concepto' => (string)$f['otro_concepto'], 'otro_monto' => $m($f['otro_monto']),
                                             'cuando' => (string)$f['cambiado'], 'por' => (string)$f['usuario_nombre']];
        }
        return $r;
    }
    /** Lo de Infonavit y otro descuento como lo leen las pantallas (Colaboradores y la semana). */
    private static function descuentosDeFila(?array $d): array {
        $d = $d ?? self::SIN_DESCUENTOS;
        return ['infonavit' => $d['infonavit'], 'infonavit_monto' => $d['infonavit_monto'], 'otro_descuento' => $d['otro'],
                'otro_concepto' => $d['otro_concepto'], 'otro_monto' => $d['otro_monto']];
    }
    /**
     * Lo que llegó de la ficha ({infonavit, infonavit_monto, otro_descuento, otro_concepto, otro_monto}; lo que no viene se queda
     * como estaba) encima de lo que tenía: el arreglo, o el texto del error. Apagado, su monto (y su concepto) no se guarda.
     */
    private static function leerDescuentos(array $p, array $ya): array|string {
        $si = fn($v) => !in_array(strtolower(trim((string)$v)), ['', '0', 'false', 'no'], true);
        $d = array_intersect_key($ya, self::SIN_DESCUENTOS) + self::SIN_DESCUENTOS;
        if (array_key_exists('infonavit', $p)) $d['infonavit'] = $si($p['infonavit']);
        if (array_key_exists('otro_descuento', $p)) $d['otro'] = $si($p['otro_descuento']);
        if (array_key_exists('otro_concepto', $p)) $d['otro_concepto'] = textoLibre($p['otro_concepto'], 150);
        foreach (['infonavit_monto' => ['infonavit', 'de Infonavit'], 'otro_monto' => ['otro', 'del otro descuento']] as $k => [$flag, $de]) {
            if (!array_key_exists($k, $p) || !$d[$flag]) continue;
            $v = self::valorMonto((string)$p[$k]);
            if ($v === null || ($v !== '' && ($v < 0 || $v > self::MAX_MONTO)))
                return "El monto {$de} va en pesos, sólo con números (por ejemplo 850.50); si todavía no lo sabes, déjalo en blanco.";
            $d[$k] = $v === '' ? null : $v;
        }
        if (!$d['infonavit']) $d['infonavit_monto'] = null;
        if (!$d['otro']) { $d['otro_concepto'] = ''; $d['otro_monto'] = null; }
        elseif ($d['otro_concepto'] === '') return 'Escribe de qué es el otro descuento (por ejemplo: préstamo o uniforme).';
        return $d;
    }
    /** Le pone Infonavit y otro descuento a un colaborador (sólo si cambia). true si cambió. */
    private function ponerDescuentos(int $cid, array $d, array $usr, string $origen): bool {
        $ya = $this->descuentosFijos($cid)[$cid] ?? self::SIN_DESCUENTOS;
        $igual = fn($a, $b) => $a === null || $b === null ? $a === $b : abs((float)$a - (float)$b) < 0.004;
        if ($ya['infonavit'] === $d['infonavit'] && $ya['otro'] === $d['otro'] && $ya['otro_concepto'] === $d['otro_concepto']
            && $igual($ya['infonavit_monto'], $d['infonavit_monto']) && $igual($ya['otro_monto'], $d['otro_monto'])) return false;
        $this->pdo->prepare("INSERT INTO asis_descuentos (colaborador_id, infonavit, infonavit_monto, otro, otro_concepto, otro_monto, cambiado, usuario, usuario_nombre, origen)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                  ->execute([$cid, $d['infonavit'] ? 1 : 0, $d['infonavit_monto'], $d['otro'] ? 1 : 0, $d['otro_concepto'], $d['otro_monto'],
                             self::ahoraTexto(), (string)($usr['usuario'] ?? ''), (string)($usr['nombre'] ?? ''), $origen]);
        return true;
    }
    /** El apoyo a los foráneos que vale en la semana de la nómina que empieza en $semana: {monto, desde, cambiado, por} o null. */
    private function apoyoDe(string $semana): ?array {
        $st = $this->pdo->prepare("SELECT desde, monto, cambiado, usuario_nombre FROM asis_apoyo WHERE desde <= ? ORDER BY desde DESC, id DESC LIMIT 1");
        $st->execute([$semana]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        return $f ? ['monto' => round((float)$f['monto'], 2), 'desde' => (string)$f['desde'], 'cambiado' => (string)$f['cambiado'], 'por' => (string)$f['usuario_nombre']] : null;
    }
    /** ASIS_APOYO_GUARDAR {monto, desde}: el apoyo por día laborado a los foráneos desde la semana de la nómina de «desde» en adelante. */
    public function apoyoGuardar(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $t = trim(str_replace(['$', ',', ' '], '', (string)($p['monto'] ?? '')));
        if ($t === '' || !is_numeric($t) || (float)$t < 0 || (float)$t > self::MAX_APOYO) return ['status' => 'error', 'message' => 'Escribe el apoyo por día en pesos (por ejemplo 350).'];
        $monto = round((float)$t, 2);
        $desde = self::inicioDeNomina(self::fechaValida($p['desde'] ?? null) ? (string)$p['desde'] : self::hoy());
        $this->pdo->prepare("INSERT INTO asis_apoyo (desde, monto, cambiado, usuario, usuario_nombre) VALUES (?, ?, ?, ?, ?)")
                  ->execute([$desde, $monto, self::ahoraTexto(), (string)($usr['usuario'] ?? ''), (string)($usr['nombre'] ?? '')]);
        return ['status' => 'success', 'apoyo' => $this->apoyoDe($desde),
                'message' => 'Desde la semana del ' . self::diaYFecha($desde) . ', el apoyo a foráneos es de $' . number_format($monto, 2) . ' por día laborado'
                             . ($monto > 0 ? '.' : ' (sin apoyo).') . ' Las semanas anteriores se quedan con el que tenían.'];
    }

    /** [colaborador_id => {bonos, descuentos, concepto, capturado, por}]: lo último que se cargó de cada quien para la semana que empieza en $semana. */
    private function montosDe(string $semana): array {
        $st = $this->pdo->prepare("SELECT colaborador_id, bonos, descuentos, concepto, capturado, usuario_nombre FROM asis_montos WHERE semana = ? ORDER BY id");
        $st->execute([$semana]);
        $r = [];
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {
            $r[(int)$f['colaborador_id']] = ['bonos' => round((float)$f['bonos'], 2), 'descuentos' => round((float)$f['descuentos'], 2),
                                              'concepto' => (string)$f['concepto'], 'capturado' => (string)$f['capturado'], 'por' => (string)$f['usuario_nombre']];
        }
        return $r;
    }

    public function semana(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $this->ligarSeguras();
        return $this->calcularSemana($p, $usr);
    }

    public function semanaExcel(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $this->ligarSeguras();
        $s = $this->calcularSemana($p, $usr);
        if ($s['status'] !== 'success') return $s;
        $fmt = fn(string $f) => substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4);
        $titulo = ['Control de asistencia AVBA · Semana del ' . $fmt($s['desde']) . ' al ' . $fmt($s['hasta']),
                   $s['planta'] . ' · A = asistió · F = no asistió · SE = sin entrada (tiene su credencial ligada y no la pasó por la caseta ese día) · en blanco: sin marcar',
                   'Generado el ' . date('d/m/Y H:i', ControlAccesos::ahora()) . ' por ' . ($usr['nombre'] ?? $usr['usuario'] ?? '')
                   . ($s['accesos'] ? '' : ' · ATENCIÓN: no se pudo leer el control de accesos; sólo aparecen las marcas hechas a mano')];
        $x = new XlsxSimple();
        // Los bonos y descuentos que se cargaron con la plantilla de la semana (sólo si hay)
        $montos = !empty($s['hay_montos']);
        // Local o foráneo y el apoyo (días laborados × el monto por día, sólo a los foráneos): si hay foráneos o un monto
        $conApoyo = !empty($s['apoyo']) && $s['apoyo']['monto'] > 0;
        $conOrigen = $conApoyo || $s['totales']['foraneos'] > 0;
        if ($conApoyo) $titulo[1] .= ' · Apoyo a foráneos: $' . number_format($s['apoyo']['monto'], 2) . ' por día laborado (los locales no reciben)';
        // Infonavit y otro descuento de la ficha de cada quien (sólo si alguien de la hoja tiene): lo anotado, tal cual
        $conInf = $s['totales']['infonavit'] > 0;
        $conOtro = $s['totales']['otro_descuento'] > 0;
        if ($conInf || $conOtro) $titulo[1] .= ' · ' . ($conInf ? 'Infonavit' . ($conOtro ? ' y otro descuento' : '') : 'Otro descuento') . ': lo anotado en la ficha de cada colaborador';
        // (cuidado 37) el turno de día o de noche, después del puesto (sólo en la planta que los separa)
        $conTurno = !empty($s['turnos']);
        if ($conTurno) $titulo[1] .= ' · Turno: DÍA o NOCHE (' . $s['turnos']['texto'] . '); los demás puestos, UN SOLO TURNO';
        $cab = array_merge(['N.º', 'Nombre', 'Planta', 'Puesto'], $conTurno ? ['Turno'] : [], array_map(fn($d) => $d['nombre'], $s['dias']), ['Asistencias', 'Faltas', 'Sin entrada', 'Sin marcar'],
                           $conOrigen ? ['Local o foráneo'] : [], $conApoyo ? ['Apoyo ($)'] : [], $montos ? ['Bonos ($)', 'Descuentos ($)', 'Concepto'] : [],
                           $conInf ? ['Infonavit', 'Infonavit ($)'] : [], $conOtro ? ['Otro descuento', 'Otro descuento ($)'] : []);
        $ren = array_map(function ($f) use ($montos, $conOrigen, $conApoyo, $conInf, $conOtro, $conTurno) {
            $dias = [];
            foreach ($f['marcas'] as $fecha => $e) $dias[] = $e !== '' ? $e : (in_array($fecha, $f['sin_entrada_dias'], true) ? 'SE' : '');
            return array_merge([$f['numero'], $f['nombre'] . ($f['activo'] ? '' : ' (BAJA)'), $f['planta'], $f['puesto']], $conTurno ? [self::textoTurno($f)] : [],
                               $dias, [$f['asistencias'], $f['faltas'], $f['sin_entrada'], $f['sin_marcar']],
                               $conOrigen ? [$f['foraneo'] ? 'FORÁNEO' : 'LOCAL'] : [], $conApoyo ? [$f['apoyo'] ?? 0] : [],
                               $montos ? [$f['bonos'], $f['descuentos'], $f['concepto']] : [],
                               $conInf ? [$f['infonavit'] ? 'SÍ' : '', $f['infonavit'] ? $f['infonavit_monto'] : null] : [],
                               $conOtro ? [$f['otro_concepto'], $f['otro_descuento'] ? $f['otro_monto'] : null] : []);
        }, $s['colaboradores']);
        $x->hoja('Semana', $cab, $ren, array_merge([9, 36, 22, 18], $conTurno ? [15] : [], array_fill(0, 7, 8), [12, 9, 12, 11], $conOrigen ? [15] : [], $conApoyo ? [12] : [], $montos ? [12, 14, 40] : [],
                                                   $conInf ? [11, 14] : [], $conOtro ? [30, 18] : []),
                 array_merge(['texto', 'texto', 'texto', 'texto'], $conTurno ? ['texto'] : [], array_fill(0, 7, 'texto'), ['entero', 'entero', 'entero', 'entero'], $conOrigen ? ['texto'] : [], $conApoyo ? ['pesos'] : [],
                             $montos ? ['pesos', 'pesos', 'texto'] : [], $conInf ? ['texto', 'pesos'] : [], $conOtro ? ['texto', 'pesos'] : []), $titulo);
        // El historial: cada marca con quién y a qué hora (también las que se corrigieron después), de las mismas
        // personas que la hoja Semana
        $ids = array_column($s['colaboradores'], 'id');
        $marcas = [];
        if ($ids) {
            $st = $this->pdo->prepare("SELECT m.fecha, m.capturado, m.recibido, m.estado, m.usuario_nombre, c.numero, c.nombre, p.nombre AS planta
                                         FROM asis_marcas m JOIN asis_colaboradores c ON c.id = m.colaborador_id LEFT JOIN asis_plantas p ON p.id = m.planta_id
                                        WHERE m.fecha BETWEEN ? AND ? AND m.colaborador_id IN (" . implode(',', array_fill(0, count($ids), '?')) . ")
                                        ORDER BY m.fecha, m.capturado, m.id");
            $st->execute(array_merge([$s['desde'], $s['hasta']], $ids));
            $marcas = array_map(fn($m) => $m + ['detalle' => 'Pase de lista'], $st->fetchAll(PDO::FETCH_ASSOC));
            // …y los registros de la caseta que cuentan como asistencia (de quien tiene su credencial ligada): con la
            // credencial, quién lo registró, cuándo llegó al servidor y qué tan firme es la lectura
            $datos = [];
            foreach ($s['colaboradores'] as $f) $datos[$f['id']] = $f;
            $nombrePlanta = [];
            foreach ($this->pdo->query("SELECT id, nombre FROM asis_plantas")->fetchAll(PDO::FETCH_ASSOC) as $pl) $nombrePlanta[(int)$pl['id']] = (string)$pl['nombre'];
            $evidencia = ['CONFIRMADO' => 'nombre confirmado con la base', 'CORREGIDO' => 'ID corregido con el número y el nombre', 'SOLO_ID' => 'sólo se leyó el ID',
                          'DUDA' => 'sólo el ID (el nombre leído no ayudó)', 'FUERA' => 'ID fuera de la base', 'MANUAL' => 'ID escrito a mano'];
            foreach ($this->asistenciasDeAccesos($s['desde'], $s['hasta']) as $e) {
                if (!isset($datos[$e['colaborador_id']])) continue;           // sólo los de esta hoja
                $f = $datos[$e['colaborador_id']];
                $marcas[] = ['fecha' => $e['fecha'], 'capturado' => $e['capturado'], 'recibido' => $e['recibido'], 'estado' => 'A',
                             'usuario_nombre' => 'Control de accesos · registró ' . ($e['usuario_nombre'] !== '' ? $e['usuario_nombre'] : 'la caseta'),
                             'numero' => $f['numero'], 'nombre' => $f['nombre'], 'planta' => $nombrePlanta[$e['planta_id']] ?? '',
                             'detalle' => ucfirst($e['tipo']) . ' con la credencial ' . Personal::idMostrado($e['clave'])
                                          . (isset($evidencia[$e['resultado']]) ? ' · ' . $evidencia[$e['resultado']] : '') . ($e['notas'] ? ' · ' . implode(' · ', $e['notas']) : '')];
            }
            usort($marcas, fn($a, $b) => [$a['fecha'], $a['capturado']] <=> [$b['fecha'], $b['capturado']]);
        }
        // «Llegó»: cuándo la recibió el servidor (una marca que llega días después de su hora se nota aquí)
        $x->hoja('Marcas', ['Fecha de la lista', 'Hora de la marca', 'Llegó', 'N.º', 'Nombre', 'Planta donde se marcó', 'Marca', 'Marcó', 'De dónde salió'],
                 array_map(fn($m) => [$m['fecha'], $m['capturado'], $m['recibido'], (string)($m['numero'] ?? ''), $m['nombre'], (string)($m['planta'] ?? ''), self::ESTADOS[$m['estado']] ?? $m['estado'], $m['usuario_nombre'], $m['detalle']],
                           $marcas),
                 [13, 17, 17, 9, 36, 22, 12, 34, 60], ['fecha', 'fechahora', 'fechahora', 'texto', 'texto', 'texto', 'texto', 'texto', 'texto'], $titulo);
        // Lo que conviene revisar antes de pagar: una falta a mano con registro de la caseta, una salida sin entrada, un ID escrito a mano…
        $revisar = [];
        foreach ($s['colaboradores'] as $f) foreach ((array)$f['avisos'] as $fecha => $t) $revisar[] = [$fecha, $f['numero'], $f['nombre'], $f['planta'], self::ESTADOS[$f['marcas'][$fecha]] ?? 'Sin marcar', $t];
        usort($revisar, fn($a, $b) => [$a[0], $a[2]] <=> [$b[0], $b[2]]);
        if ($revisar) $x->hoja('Revisar', ['Fecha', 'N.º', 'Nombre', 'Planta', 'Quedó como', 'Qué revisar'], $revisar, [13, 9, 36, 22, 14, 90], ['fecha', 'texto', 'texto', 'texto', 'texto', 'texto'], $titulo);
        $archivo = 'ASISTENCIA_' . $s['desde'] . '_' . bin2hex(random_bytes(6)) . '.xlsx';
        if (!$x->guardar(Tablero::carpetaReportes() . $archivo)) return ['status' => 'error', 'message' => 'No se pudo guardar el Excel en el servidor.'];
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=asistencia&f=' . rawurlencode($archivo)];
    }

    /* ── La plantilla de la semana ──
       Pedido del usuario: «Esta semana que pasó ya la contabilicé, pero no se hizo con control de acceso… Mándame alguna manera
       de que yo pueda descargar un Excel y ponga los días laborados y tú me ayudes cargando esto de la semana que ya pasó.
       También las faltas y todo lo que concierne… me vas a ayudar a generar la nómina» (semana corrida de 7 días: sólo «asistió» o
       «falta» por día; y por semana, bonos o descuentos; «La nómina es de domingo a sábado»).
       ASIS_PLANTILLA arma el Excel de una semana de la nómina (domingo a sábado: INICIO_NOMINA) con cada colaborador, lo que el sistema ya sabe de cada día
       (A o F: del pase de lista o de la caseta) y sus bonos y descuentos; se llena y ASIS_SEMANA_CARGAR lo carga: primero lo
       revisa (qué cambia, de quién, lo que no se entiende) y, al aplicarlo, cada día que cambia queda como una marca a mano —la
       última cuenta, como en el pase de lista, y gana a lo que registró la caseta: quien llenó la plantilla lo tenía a la vista—
       y los montos en asis_montos. Lo que va en blanco no cambia nada. */
    private const DIAS_PLANTILLA = [1 => 'LUN', 2 => 'MAR', 3 => 'MIE', 4 => 'JUE', 5 => 'VIE', 6 => 'SAB', 7 => 'DOM'];
    private const MAX_MONTO = 1000000;                          // pesos: más que eso es un error de dedo
    private const COL_DIA0 = 6;                                 // la columna del primer día (el domingo) en la plantilla (G)

    private static function fechaTexto(string $f): string { return substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4); }

    /** Los colaboradores de la plantilla: los activos (de la planta elegida) y quien se dio de baja durante la semana o tiene algo en ella. */
    private function filasPlantilla(string $desde, int $pid, array $usr): array {
        $hasta = self::masDias($desde, 6);
        $plantas = [];
        foreach ($this->plantasDe($usr, true) as $pl) $plantas[$pl['id']] = $pl['nombre'];
        $marcas = $this->ultimasMarcas($desde, $hasta);
        $montos = $this->montosDe($desde);
        $for = $this->foraneos();
        $tur = $this->turnosDe($desde);                  // (cuidado 37) el turno de día o de noche de esa semana
        $qr = self::conPropios() ? $this->qrPropios() : [];
        $cred = [];
        foreach ($this->credenciales() as $clave => $cid) $cred[$cid][] = Personal::idMostrado((string)$clave);
        $filas = [];
        foreach ($this->pdo->query("SELECT * FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC) as $c) {
            $cid = (int)$c['id'];
            $m = $marcas[$cid] ?? [];
            ksort($m);
            $activo = (int)$c['activo'] === 1;
            $baja = $activo ? '' : substr((string)$c['actualizado'], 0, 10);
            if (!$activo && !$m && !isset($montos[$cid]) && $baja <= $desde) continue;     // ya se había ido antes de la semana
            $pl = (int)$c['planta_id'];
            if ($m && !$activo) { $u = end($m); $pl = $u['planta_id']; }
            if (!isset($plantas[$pl]) || ($pid && $pl !== $pid)) continue;
            $dias = [];
            for ($i = 0, $d = $desde; $i < 7; $i++, $d = self::masDias($d, 1)) $dias[$d] = $m[$d]['estado'] ?? '';
            $filas[] = ['id' => $cid, 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                        'planta' => $plantas[$pl] . ($activo ? '' : ' (de baja)'), 'activo' => $activo,
                        'qr' => isset($qr[$cid]) ? 'QR AVBA ' . Personal::idMostrado($qr[$cid]) : implode(', ', $cred[$cid] ?? []),
                        'dias' => $dias, 'montos' => $montos[$cid] ?? null, 'foraneo' => isset($for[$cid])]
                     + self::turnoDeFila((string)$c['puesto'], $tur[$cid] ?? null);
        }
        self::ordenarPorPlantaYTurno($filas);
        return ['filas' => $filas, 'planta' => $pid ? ($plantas[$pid] ?? '') : 'Todas las plantas', 'existe' => !$pid || isset($plantas[$pid])];
    }

    public function plantilla(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $hoy = self::hoy();
        $desde = self::inicioDeNomina(self::fechaValida($p['desde'] ?? null) ? (string)$p['desde'] : $hoy);   // siempre de domingo a sábado
        if ($desde > $hoy) return ['status' => 'error', 'message' => 'Esa semana todavía no empieza.'];
        $hasta = self::masDias($desde, 6);
        $pid = (int)($p['planta_id'] ?? 0);
        $this->ligarSeguras();
        $r = $this->filasPlantilla($desde, $pid, $usr);
        if (!$r['existe']) return ['status' => 'error', 'message' => 'Esa planta no existe.'];
        $fechas = [];
        for ($i = 0, $d = $desde; $i < 7; $i++, $d = self::masDias($d, 1)) $fechas[] = $d;
        // El apoyo a los foráneos de esa semana (por día laborado; los locales no reciben): con un monto, la columna «Apoyo ($)» lo calcula
        $apoyo = $this->apoyoDe($desde);
        $porDia = $apoyo ? $apoyo['monto'] : 0.0;
        // (cuidado 37) el turno, después del puesto: DÍA o NOCHE para llenar (de los puestos que lo tienen); los demás, UN SOLO TURNO
        $conTurno = self::conTurnos();
        $c0 = self::COL_DIA0 + ($conTurno ? 1 : 0);                 // la columna del domingo
        $cab = array_merge(['Clave (no la cambies)', 'N.º', 'Nombre', 'Puesto'], $conTurno ? ['Turno'] : [], ['Planta', 'QR o credencial'],
                           array_map(fn($f) => self::DIAS_PLANTILLA[(int)date('N', strtotime($f . ' 12:00:00'))] . ' ' . self::fechaTexto($f), $fechas),
                           ['Días laborados', 'Faltas', 'Local o foráneo'], $porDia > 0 ? ['Apoyo ($)'] : [], ['Bonos ($)', 'Descuentos ($)', 'Concepto (bonos o descuentos)']);
        $colA = XlsxSimple::columna($c0); $colZ = XlsxSimple::columna($c0 + 6);
        $colDias = XlsxSimple::columna($c0 + 7); $colOrigen = XlsxSimple::columna($c0 + 9);
        $monto = rtrim(rtrim(sprintf('%.2F', $porDia), '0'), '.');
        $ren = array_map(function ($f) use ($colA, $colZ, $colDias, $colOrigen, $porDia, $monto, $conTurno) {
            $mo = $f['montos'];
            $turno = !$conTurno ? [] : [$f['con_turno'] ? (['D' => 'DÍA', 'N' => 'NOCHE'][$f['turno']] ?? '') : ['v' => 'UN SOLO TURNO', 'tipo' => 'texto']];
            return array_merge([(string)$f['id'], $f['numero'], $f['nombre'], $f['puesto']], $turno, [$f['planta'], $f['qr']], array_values($f['dias']),
                               ["COUNTIF({$colA}{r}:{$colZ}{r},\"A\")", "COUNTIF({$colA}{r}:{$colZ}{r},\"F\")", $f['foraneo'] ? 'FORÁNEO' : 'LOCAL'],
                               $porDia > 0 ? ["IF(LEFT(UPPER({$colOrigen}{r}),1)=\"F\",{$colDias}{r}*{$monto},0)"] : [],
                               [$mo ? $mo['bonos'] : '', $mo ? $mo['descuentos'] : '', $mo ? $mo['concepto'] : '']);
        }, $r['filas']);
        $arriba = ['Plantilla de asistencia AVBA · Semana de la nómina del ' . self::diaYFecha($desde) . ' al ' . self::diaYFecha($hasta) . ' · ' . $r['planta'],
                   'Escribe en cada día A (asistió) o F (falta); también se puede elegir de la lista. En blanco: ese día no se cambia. Lo que el sistema ya sabía viene escrito.',
                   'Bonos y Descuentos en pesos, sin el signo $ (en blanco: no se cambia; 0 lo quita). En «Concepto», de qué son. No cambies la columna Clave ni los títulos.',
                   'Local o foráneo: es de cada persona (si lo cambias aquí, cambia en Colaboradores). ' . ($porDia > 0
                       ? 'Apoyo a foráneos: $' . number_format($porDia, 2) . ' por día laborado (los locales no reciben); la columna «Apoyo» lo calcula.'
                       : 'El apoyo a foráneos se calcula cuando Nómina ponga su monto por día en la pestaña Semana.'),
                   ...($conTurno ? ['Turno: DÍA o NOCHE, sólo ' . self::textoPuestosConTurno() . ' (los demás puestos, un solo turno). Si lo cambias aquí, cambia desde esta semana (en Colaboradores también).'] : []),
                   'Al terminar, guárdalo y cárgalo en Control de asistencia → Semana → «Cargar la semana llena»: antes de guardar te dice qué cambia.',
                   'Generada el ' . date('d/m/Y H:i', ControlAccesos::ahora()) . ' por ' . ($usr['nombre'] ?? $usr['usuario'] ?? '') . ' · control de accesos de la planta ' . Planta::nombre()];
        $x = new XlsxSimple();
        $x->hoja('Semana', $cab, $ren, array_merge([19, 9, 36, 20], $conTurno ? [16] : [], [18, 16], array_fill(0, 7, 15), [14, 8, 15], $porDia > 0 ? [12] : [], [12, 14, 36]),
                 array_merge(['texto', 'texto', 'texto', 'texto'], $conTurno ? ['llenar'] : [], ['texto', 'texto'], array_fill(0, 7, 'llenar'), ['formula', 'formula', 'llenar'], $porDia > 0 ? ['formula_pesos'] : [],
                             ['llenar_pesos', 'llenar_pesos', 'llenar']),
                 $arriba, ['listas' => array_fill_keys(range($c0, $c0 + 6), 'A,F') + [$c0 + 9 => 'LOCAL,FORÁNEO'] + ($conTurno ? [4 => 'DÍA,NOCHE'] : []),
                           'columnas_fijas' => 3]);   // la Clave, el N.º y el Nombre, fijos
        $archivo = 'ASISTENCIA_PLANTILLA_' . $desde . '_' . bin2hex(random_bytes(6)) . '.xlsx';
        if (!$x->guardar(Tablero::carpetaReportes() . $archivo)) return ['status' => 'error', 'message' => 'No se pudo guardar el Excel en el servidor.'];
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=asistencia&f=' . rawurlencode($archivo),
                'desde' => $desde, 'hasta' => $hasta, 'personas' => count($ren)];
    }

    /** 'A' | 'F' | '' (en blanco: no cambia) | null (no se entiende) */
    private static function valorDia(string $v): ?string {
        $t = trim((string)preg_replace('/[\s.]+/', ' ', textoEstandar($v)));
        if ($t === '' || in_array($t, ['-', '—', '–'], true)) return '';
        if (in_array($t, ['A', 'ASISTIO', 'ASISTENCIA', 'SI', '1', '✓', '✔'], true)) return 'A';
        if (in_array($t, ['F', 'FALTA', 'FALTO', 'NO', '0', '✗', '✘'], true)) return 'F';
        return null;
    }
    /** Un monto en pesos: float, '' (en blanco) o null (no se entiende). */
    private static function valorMonto(string $v): float|string|null {
        $t = trim(str_replace(['$', ',', ' ', 'MXN', 'mxn'], '', $v));
        if ($t === '' || $t === '-') return '';
        if (!is_numeric($t)) return null;
        return round((float)$t, 2);
    }
    /** La fecha de un título de la plantilla («LUN 30/11/2026»), o de una celda de fecha de Excel; null si no es un día. */
    private static function fechaDeTitulo(string $v): ?string {
        if (preg_match('/(\d{1,2})\/(\d{1,2})\/(\d{4})/', $v, $m) && checkdate((int)$m[2], (int)$m[1], (int)$m[3])) return sprintf('%04d-%02d-%02d', $m[3], $m[2], $m[1]);
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $v, $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1])) return sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]);
        if (preg_match('/^\d{5}(\.0+)?$/', trim($v)) && (int)$v > 40000 && (int)$v < 60000) return gmdate('Y-m-d', ((int)$v - 25569) * 86400);   // número de serie de Excel
        return null;
    }

    /**
     * Carga la plantilla de la semana llena: modo «revisar» (no cambia nada) o «aplicar».
     * Cada renglón es de un colaborador por su Clave (y su nombre tiene que ser el suyo); sin Clave, por su número o su nombre.
     */
    public function semanaCargar(array $p, array $archivo, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        if (empty($archivo['tmp_name']) || (int)($archivo['error'] ?? 1) !== UPLOAD_ERR_OK) return ['status' => 'error', 'message' => 'Elige el archivo de Excel.'];
        $aplicar = ($p['modo'] ?? 'revisar') === 'aplicar';
        $l = LectorTabla::leerHojas((string)$archivo['tmp_name'], (string)($archivo['name'] ?? ''));
        if (!$l['ok']) return ['status' => 'error', 'message' => $l['message']];
        // La hoja con la tabla: un renglón de títulos con «Nombre» y los días de la semana
        $hoja = null; $tit = 0; $cols = null;
        foreach ($l['hojas'] as $h) {
            foreach (array_slice($h['renglones'], 0, 30, true) as $n => $r) {
                $c = ['clave' => -1, 'numero' => -1, 'nombre' => -1, 'bonos' => -1, 'descuentos' => -1, 'concepto' => -1, 'origen' => -1, 'turno' => -1, 'dias' => []];
                foreach ($r as $i => $v) {
                    $t = textoEstandar($v);
                    if ($t === '') continue;
                    if (($f = self::fechaDeTitulo($v)) !== null) { $c['dias'][$i] = $f; continue; }
                    if (str_starts_with($t, 'CLAVE') && $c['clave'] < 0) $c['clave'] = $i;
                    elseif (str_starts_with($t, 'NOMBRE') && $c['nombre'] < 0) $c['nombre'] = $i;
                    elseif (preg_match('/^(N\.?\s*º|N\.?\s*°|NO\.|NUM|N\.?$)/u', $t) && $c['numero'] < 0) $c['numero'] = $i;
                    elseif (str_starts_with($t, 'BONO') && $c['bonos'] < 0) $c['bonos'] = $i;
                    elseif (str_starts_with($t, 'DESCUENTO') && $c['descuentos'] < 0) $c['descuentos'] = $i;
                    elseif ((str_starts_with($t, 'CONCEPTO') || str_starts_with($t, 'OBSERVACION')) && $c['concepto'] < 0) $c['concepto'] = $i;
                    elseif ((str_starts_with($t, 'LOCAL') || str_starts_with($t, 'FORANEO')) && $c['origen'] < 0) $c['origen'] = $i;
                    elseif (str_starts_with($t, 'TURNO') && $c['turno'] < 0 && self::conTurnos()) $c['turno'] = $i;     // (cuidado 37)
                }
                if ($c['nombre'] >= 0 && $c['dias']) { $hoja = $h; $tit = $n; $cols = $c; break 2; }
            }
        }
        if (!$hoja) return ['status' => 'error', 'message' => 'No encontré la tabla de la plantilla: un renglón de títulos con «Nombre» y los días («LUN 30/11/2026»…). Descarga la plantilla y llénala sin cambiar los títulos.'];
        // ¿Es de esta planta? (la plantilla lo dice arriba de la tabla)
        foreach ($hoja['renglones'] as $n => $r) {
            if ($n >= $tit) break;
            if (preg_match('/DE LA PLANTA ([A-Z0-9-]+)/', textoEstandar(implode(' ', $r)), $m) && $m[1] !== textoEstandar(Planta::nombre())) {
                return ['status' => 'error', 'message' => 'Esta plantilla es del control de accesos de la planta ' . $m[1] . ' y aquí es la planta ' . Planta::nombre() . ': cárgala allá.'];
            }
        }
        $fechas = array_values(array_unique($cols['dias']));
        sort($fechas);
        $desde = self::inicioDeNomina($fechas[0]);
        $hasta = self::masDias($desde, 6);
        if (end($fechas) > $hasta || count($fechas) !== count($cols['dias'])) {
            return ['status' => 'error', 'message' => 'Los días de los títulos no son de una sola semana de la nómina (de domingo a sábado) o hay uno repetido. Descarga la plantilla de esa semana otra vez.'];
        }
        $hoy = self::hoy();
        $hayMontos = $cols['bonos'] >= 0 || $cols['descuentos'] >= 0;

        // Los colaboradores (todos: también los de baja) y lo que ya sabe el sistema de esa semana
        $col = [];
        foreach ($this->pdo->query("SELECT id, numero, nombre, puesto, planta_id, activo, creado FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC) as $c) $col[(int)$c['id']] = $c;
        $porNumero = []; $porNombre = [];
        foreach ($col as $cid => $c) {
            if ((string)$c['numero'] !== '') $porNumero[textoEstandar($c['numero'])][] = $cid;
            $porNombre[self::claveNombre((string)$c['nombre'])][] = $cid;
        }
        $marcas = $this->ultimasMarcas($desde, $hasta);
        $montos = $this->montosDe($desde);
        $foraneos = $this->foraneos();
        $turnos = $this->turnosDe($desde);
        $apoyo = $this->apoyoDe($desde);
        $porDia = $apoyo ? $apoyo['monto'] : 0.0;

        $problemas = []; $cambios = []; $vistos = []; $marcasNuevas = []; $montosNuevos = []; $origenNuevos = []; $turnosNuevos = [];
        $cuenta = ['personas' => 0, 'marcas' => 0, 'asistencias' => 0, 'faltas' => 0, 'iguales' => 0, 'en_blanco' => 0, 'montos' => 0, 'origen' => 0, 'turno' => 0];
        $txtDia = fn(string $f) => self::DIAS_PLANTILLA[(int)date('N', strtotime($f . ' 12:00:00'))] . ' ' . substr($f, 8, 2) . '/' . substr($f, 5, 2);
        foreach ($hoja['renglones'] as $n => $r) {
            if ($n <= $tit) continue;
            $nombre = trim((string)($r[$cols['nombre']] ?? ''));
            $clave = $cols['clave'] >= 0 ? trim((string)($r[$cols['clave']] ?? '')) : '';
            $numero = $cols['numero'] >= 0 ? trim((string)($r[$cols['numero']] ?? '')) : '';
            $algo = false;
            foreach ($cols['dias'] as $i => $f) if (trim((string)($r[$i] ?? '')) !== '') $algo = true;
            foreach (['bonos', 'descuentos', 'concepto', 'origen', 'turno'] as $k) if ($cols[$k] >= 0 && trim((string)($r[$cols[$k]] ?? '')) !== '') $algo = true;
            if ($nombre === '' && $clave === '') { if ($algo) $problemas[] = ['renglon' => $n, 'texto' => '', 'motivo' => 'El renglón no dice de quién es (sin Clave ni Nombre): no se carga.']; continue; }
            if (in_array(textoEstandar($nombre), ['TOTAL', 'TOTALES'], true)) continue;
            // ¿De quién es?
            $cid = 0;
            if ($clave !== '') {
                if (!ctype_digit($clave) || !isset($col[(int)$clave])) { $problemas[] = ['renglon' => $n, 'texto' => $nombre, 'motivo' => 'La Clave «' . $clave . '» no es de ningún colaborador: descarga la plantilla otra vez (o borra la Clave y deja su nombre como está en Colaboradores).']; continue; }
                $cid = (int)$clave;
                if ($nombre !== '' && !self::esLaMisma($nombre, (string)$col[$cid]['nombre'])) {
                    $problemas[] = ['renglon' => $n, 'texto' => $nombre, 'motivo' => 'La Clave ' . $clave . ' es de ' . $col[$cid]['nombre'] . ', no de ' . textoEstandar($nombre) . ': no se carga. Revisa que no se hayan movido los renglones.'];
                    continue;
                }
            } else {
                $c1 = $numero !== '' ? ($porNumero[textoEstandar($numero)] ?? []) : [];
                $c2 = $porNombre[self::claveNombre($nombre)] ?? [];
                $cand = $c1 ? array_values(array_filter($c1, fn($x) => $nombre === '' || self::esLaMisma($nombre, (string)$col[$x]['nombre']))) : $c2;
                if (count($cand) !== 1) {
                    $problemas[] = ['renglon' => $n, 'texto' => $nombre, 'motivo' => count($cand) > 1
                        ? 'Hay ' . count($cand) . ' colaboradores que se llaman así: escribe su Clave (descarga la plantilla otra vez).'
                        : 'No está en Colaboradores: agrégalo primero en la pestaña Colaboradores y descarga la plantilla otra vez.'];
                    continue;
                }
                $cid = $cand[0];
            }
            if (isset($vistos[$cid])) { $problemas[] = ['renglon' => $n, 'texto' => $nombre, 'motivo' => (string)$col[$cid]['nombre'] . ' ya viene en el renglón ' . $vistos[$cid] . ': no se carga dos veces.']; continue; }
            $vistos[$cid] = $n;
            $cuenta['personas']++;
            $persona = ['id' => $cid, 'nombre' => (string)$col[$cid]['nombre'], 'numero' => (string)($col[$cid]['numero'] ?? ''), 'renglon' => $n, 'dias' => [], 'montos' => null, 'origen' => null, 'turno' => null, 'avisos' => []];
            $antes = $marcas[$cid] ?? [];
            $quedan = ['A' => 0, 'F' => 0];
            foreach ($cols['dias'] as $i => $f) {
                $crudo = trim((string)($r[$i] ?? ''));
                $v = self::valorDia($crudo);
                $ya = (string)($antes[$f]['estado'] ?? '');
                if ($v === null) { $problemas[] = ['renglon' => $n, 'texto' => (string)$col[$cid]['nombre'], 'motivo' => 'El ' . $txtDia($f) . ' dice «' . $crudo . '»: escribe A (asistió) o F (falta). Ese día no se carga.']; $v = ''; }
                elseif ($v !== '' && $f > $hoy) { $problemas[] = ['renglon' => $n, 'texto' => (string)$col[$cid]['nombre'], 'motivo' => 'El ' . $txtDia($f) . ' todavía no llega: ese día no se carga.']; $v = ''; }
                $queda = $v !== '' ? $v : $ya;
                if (isset($quedan[$queda])) $quedan[$queda]++;
                if ($v === '') { $cuenta['en_blanco']++; continue; }
                if ($v === $ya) { $cuenta['iguales']++; continue; }
                $persona['dias'][] = ['fecha' => $f, 'antes' => $ya, 'ahora' => $v, 'caseta' => ($antes[$f]['origen'] ?? '') === 'accesos'];
                if ($v === 'F' && ($antes[$f]['origen'] ?? '') === 'accesos') {
                    $persona['avisos'][] = 'El ' . $txtDia($f) . ' la caseta registró su ' . ($antes[$f]['entro'] !== '' ? 'entrada a las ' . $antes[$f]['entro'] : 'salida a las ' . $antes[$f]['salio']) . ': con la F cuenta la falta (la semana lo marca para revisar).';
                }
                $marcasNuevas[] = ['cid' => $cid, 'fecha' => $f, 'estado' => $v];
                $cuenta['marcas']++;
                $cuenta[$v === 'A' ? 'asistencias' : 'faltas']++;
            }
            $persona['quedan'] = $quedan;
            // Bonos y descuentos: en blanco no cambia; lo demás, sobre lo que ya tenía
            if ($hayMontos) {
                $ya = $montos[$cid] ?? ['bonos' => 0.0, 'descuentos' => 0.0, 'concepto' => ''];
                $nuevo = ['bonos' => $ya['bonos'], 'descuentos' => $ya['descuentos'], 'concepto' => $ya['concepto']];
                $bien = true;
                foreach (['bonos', 'descuentos'] as $k) {
                    if ($cols[$k] < 0) continue;
                    $crudo = trim((string)($r[$cols[$k]] ?? ''));
                    $v = self::valorMonto($crudo);
                    if ($v === null || (is_float($v) && ($v < 0 || $v > self::MAX_MONTO))) {
                        $problemas[] = ['renglon' => $n, 'texto' => (string)$col[$cid]['nombre'], 'motivo' => ucfirst($k) . ': «' . $crudo . '» no es una cantidad en pesos (sin signo menos). Sus bonos y descuentos no se cargan.'];
                        $bien = false;
                    } elseif ($v !== '') $nuevo[$k] = $v;
                }
                if ($cols['concepto'] >= 0 && ($t = textoLibre($r[$cols['concepto']] ?? '', 300)) !== '') $nuevo['concepto'] = $t;
                $cambia = $bien && (abs($nuevo['bonos'] - $ya['bonos']) > 0.004 || abs($nuevo['descuentos'] - $ya['descuentos']) > 0.004 || $nuevo['concepto'] !== $ya['concepto']);
                if ($cambia) {
                    $persona['montos'] = ['antes' => isset($montos[$cid]) ? $ya : null, 'ahora' => $nuevo];
                    $montosNuevos[] = ['cid' => $cid] + $nuevo;
                    $cuenta['montos']++;
                }
            }
            // Local o foráneo (de la persona: si cambia, cambia en Colaboradores); en blanco no cambia
            if ($cols['origen'] >= 0) {
                $crudo = trim((string)($r[$cols['origen']] ?? ''));
                $t = textoEstandar($crudo);
                $v = $t === '' ? null : (($t === 'F' || str_starts_with($t, 'FOR')) ? true : (($t === 'L' || str_starts_with($t, 'LOC')) ? false : 'mal'));
                if ($v === 'mal') $problemas[] = ['renglon' => $n, 'texto' => (string)$col[$cid]['nombre'], 'motivo' => 'Local o foráneo: «' . $crudo . '» no se entiende: escribe LOCAL o FORÁNEO.'];
                elseif ($v !== null && $v !== isset($foraneos[$cid])) {
                    $persona['origen'] = ['antes' => isset($foraneos[$cid]), 'ahora' => $v];
                    $origenNuevos[] = ['cid' => $cid, 'foraneo' => $v];
                    $cuenta['origen']++;
                }
            }
            // (cuidado 37) Su turno de día o de noche, sólo si su puesto lo tiene (de la persona: si cambia, cambia desde esta semana); en blanco no cambia
            if ($cols['turno'] >= 0) {
                $crudo = trim((string)($r[$cols['turno']] ?? ''));
                $v = self::turnoDeTexto($crudo);
                $ya = (string)($turnos[$cid]['turno'] ?? '');
                if (!self::tieneTurno((string)$col[$cid]['puesto'])) {
                    if ($v === 'D' || $v === 'N') $problemas[] = ['renglon' => $n, 'texto' => (string)$col[$cid]['nombre'], 'motivo' => 'Su puesto (' . ((string)$col[$cid]['puesto'] !== '' ? (string)$col[$cid]['puesto'] : 'sin puesto') . ') es de un solo turno: el turno «' . $crudo . '» no se carga. Sólo ' . self::textoPuestosConTurno() . ' trabajan de día o de noche.'];
                } elseif ($v === null) $problemas[] = ['renglon' => $n, 'texto' => (string)$col[$cid]['nombre'], 'motivo' => 'Turno: «' . $crudo . '» no se entiende: escribe DÍA o NOCHE.'];
                elseif ($v !== '' && $v !== $ya) {
                    $persona['turno'] = ['antes' => $ya, 'ahora' => $v];
                    $turnosNuevos[] = ['cid' => $cid, 'turno' => $v];
                    $cuenta['turno']++;
                }
            }
            // Cómo queda: foráneo o local y su apoyo de la semana (días laborados × el monto por día)
            $persona['foraneo'] = $persona['origen'] ? $persona['origen']['ahora'] : isset($foraneos[$cid]);
            $persona['apoyo'] = $persona['foraneo'] && $porDia > 0 ? round($quedan['A'] * $porDia, 2) : null;
            if ($persona['dias'] || $persona['montos'] || $persona['origen'] || $persona['turno']) $cambios[] = $persona;
        }
        $res = ['status' => 'success', 'desde' => $desde, 'hasta' => $hasta, 'archivo' => (string)($archivo['name'] ?? ''), 'cuenta' => $cuenta,
                'con_montos' => $hayMontos, 'con_origen' => $cols['origen'] >= 0, 'con_turno' => $cols['turno'] >= 0, 'apoyo' => $apoyo, 'cambios' => array_slice($cambios, 0, 400), 'total_cambios' => count($cambios),
                'problemas' => array_slice($problemas, 0, 200), 'total_problemas' => count($problemas)];
        if (!$aplicar) return $res;
        if (!$marcasNuevas && !$montosNuevos && !$origenNuevos && !$turnosNuevos) return ['status' => 'error', 'message' => 'No hay nada que cargar: la plantilla dice lo mismo que el sistema (o va en blanco).'] + $res;

        // Al guardar: una marca a mano por día que cambia (con la planta que tenía ese día) y los montos de quien cambian
        $plantaEn = $this->pdo->prepare("SELECT planta_anterior FROM asis_cambios_planta WHERE colaborador_id = ? AND cuando > ? ORDER BY cuando, id LIMIT 1");
        $insertar = $this->pdo->prepare("INSERT INTO asis_marcas (uid, fecha, colaborador_id, planta_id, estado, capturado, recibido, usuario, usuario_nombre)
                                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $vio = $this->pdo->prepare("INSERT INTO asis_marcas_vio (uid, visto) VALUES (?, ?)");
        $monto = $this->pdo->prepare("INSERT INTO asis_montos (semana, colaborador_id, bonos, descuentos, concepto, capturado, usuario, usuario_nombre, origen, archivo)
                                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'plantilla', ?)");
        $ahora = self::ahoraTexto();
        $quien = (string)($usr['nombre'] ?? '') !== '' ? (string)$usr['nombre'] : (string)$usr['usuario'];
        $nombreArchivo = mb_substr(basename((string)($archivo['name'] ?? '')), 0, 150);
        $this->pdo->beginTransaction();
        try {
            foreach ($marcasNuevas as $m) {
                $pid = (int)$col[$m['cid']]['planta_id'];
                $plantaEn->execute([$m['cid'], $m['fecha'] . ' 23:59:59']);
                if (($a = $plantaEn->fetchColumn()) !== false) $pid = (int)$a;
                $uid = 'xls-' . bin2hex(random_bytes(12));
                $insertar->execute([$uid, $m['fecha'], $m['cid'], $pid, $m['estado'], $ahora, $ahora, (string)$usr['usuario'], $quien . ' (plantilla de la semana)']);
                $vio->execute([$uid, $ahora]);                           // quien la llenó tenía a la vista lo de la caseta: gana lo de la plantilla
            }
            foreach ($montosNuevos as $m) $monto->execute([$desde, $m['cid'], $m['bonos'], $m['descuentos'], $m['concepto'], $ahora, (string)$usr['usuario'], $quien, $nombreArchivo]);
            foreach ($origenNuevos as $m) $this->ponerForaneo($m['cid'], $m['foraneo'], $usr, 'plantilla');
            foreach ($turnosNuevos as $m) $this->ponerTurno($m['cid'], $m['turno'], $desde, $usr, 'plantilla');
            $this->pdo->commit();
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
        $txt = 'Se cargó la semana del ' . self::diaYFecha($desde) . ' al ' . self::diaYFecha($hasta) . ': ';
        $partes = [];
        if ($cuenta['marcas']) $partes[] = $cuenta['marcas'] . ($cuenta['marcas'] === 1 ? ' día' : ' días') . ' (' . $cuenta['asistencias'] . ($cuenta['asistencias'] === 1 ? ' asistencia' : ' asistencias') . ' y ' . $cuenta['faltas'] . ($cuenta['faltas'] === 1 ? ' falta)' : ' faltas)');
        if ($cuenta['montos']) $partes[] = 'los bonos o descuentos de ' . $cuenta['montos'] . ($cuenta['montos'] === 1 ? ' colaborador' : ' colaboradores');
        if ($cuenta['origen']) $partes[] = 'si es local o foráneo de ' . $cuenta['origen'] . ($cuenta['origen'] === 1 ? ' colaborador' : ' colaboradores');
        if ($cuenta['turno']) $partes[] = 'el turno de ' . $cuenta['turno'] . ($cuenta['turno'] === 1 ? ' colaborador' : ' colaboradores') . ' (desde esta semana)';
        return ['status' => 'success', 'aplicado' => true, 'message' => $txt . implode(' y ', $partes) . '.'] + $res;
    }

    public static function rutaExcel(string $archivo): ?string {
        if (!preg_match('/^ASISTENCIA_(PLANTILLA_|PAGOS_)?\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.xlsx$/', $archivo)) return null;
        $abs = ControlAccesos::carpeta() . 'reportes/' . $archivo;
        return is_file($abs) ? $abs : null;
    }
}
