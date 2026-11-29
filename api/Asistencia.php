<?php
require_once __DIR__ . '/lib/xlsx_lector.php';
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
    /** Día en que empieza la semana del resumen (1 = lunes … 7 = domingo; date('N')). */
    public const INICIO_SEMANA = 1;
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
                'inicio_semana' => self::INICIO_SEMANA, 'estados' => self::ESTADOS];
    }

    /* ── Las marcas: la última de cada colaborador en cada día ─────────── */

    /** [colaborador_id][fecha] => {estado, hora, por, planta_id, capturado} */
    private function ultimasMarcas(string $desde, string $hasta, ?array $soloColaboradores = null): array {
        $sql = "SELECT colaborador_id, fecha, estado, capturado, usuario_nombre, planta_id FROM asis_marcas WHERE fecha BETWEEN ? AND ?";
        $args = [$desde, $hasta];
        if ($soloColaboradores !== null) {
            if (!$soloColaboradores) return [];
            $sql .= " AND colaborador_id IN (" . implode(',', array_fill(0, count($soloColaboradores), '?')) . ")";
            $args = array_merge($args, array_values($soloColaboradores));
        }
        $st = $this->pdo->prepare($sql . " ORDER BY capturado, id");
        $st->execute($args);
        $r = [];
        while ($f = $st->fetch(PDO::FETCH_ASSOC)) {                  // en orden: la última se queda
            $r[(int)$f['colaborador_id']][(string)$f['fecha']] = ['estado' => (string)$f['estado'], 'capturado' => (string)$f['capturado'],
                'hora' => substr((string)$f['capturado'], 11, 5), 'por' => (string)$f['usuario_nombre'], 'planta_id' => (int)$f['planta_id']];
        }
        return $r;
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
        $st = $this->pdo->prepare("SELECT c.* FROM asis_colaboradores c WHERE (c.planta_id = ? AND c.activo = 1)
                                      OR c.id IN (SELECT m.colaborador_id FROM asis_marcas m WHERE m.fecha = ? AND m.planta_id = ?)"
                                  . ($admin ? " OR (c.planta_id = ? AND c.activo = 0 AND c.creado < ? AND c.actualizado >= ?)" : ''));
        $st->execute($admin ? [$pid, $fecha, $pid, $pid, $sig, $sig] : [$pid, $fecha, $pid]);
        $col = $st->fetchAll(PDO::FETCH_ASSOC);
        $marcas = $this->ultimasMarcas($fecha, $fecha, array_map(fn($c) => (int)$c['id'], $col));
        $filas = [];
        foreach ($col as $c) {
            $m = $marcas[(int)$c['id']][$fecha] ?? null;
            // Cada quien sale en una sola lista (la misma regla que el inicio y la semana): el activo, en su planta de
            // ahora; el de baja, en la planta de su marca de ese día
            if ((int)$c['activo'] ? (int)$c['planta_id'] !== $pid : ($m && $m['planta_id'] !== $pid)) continue;
            $filas[] = ['id' => (int)$c['id'], 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                        'activo' => (bool)$c['activo'], 'estado' => $m['estado'] ?? '', 'hora' => $m['hora'] ?? '', 'por' => $m['por'] ?? '',
                        'capturado' => $m['capturado'] ?? ''];
        }
        self::ordenar($filas);
        $resp = ['status' => 'success', 'planta' => ['id' => $pid, 'nombre' => (string)$planta['nombre']], 'fecha' => $fecha, 'hoy' => $hoy, 'colaboradores' => $filas];
        $resp['firma'] = substr(md5(json_encode($resp)), 0, 16);          // sin cambios: sólo se dice (pocos datos)
        if ((string)($p['firma'] ?? '') === $resp['firma']) return ['status' => 'success', 'sin_cambios' => true, 'fecha' => $fecha, 'firma' => $resp['firma']];
        return $resp;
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
        $filas = $this->pdo->query("SELECT c.*, p.nombre AS planta FROM asis_colaboradores c LEFT JOIN asis_plantas p ON p.id = c.planta_id")->fetchAll(PDO::FETCH_ASSOC);
        $r = array_map(fn($c) => ['id' => (int)$c['id'], 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                                  'planta_id' => (int)$c['planta_id'], 'planta' => (string)($c['planta'] ?? ''), 'activo' => (bool)$c['activo']], $filas);
        self::ordenar($r);
        return ['status' => 'success', 'colaboradores' => $r];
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
        $ahora = self::ahoraTexto();
        if (!$id) {
            $this->pdo->prepare("INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES (?, ?, ?, ?, 1, ?, ?)")
                      ->execute([$numero !== '' ? $numero : null, $nombre, $pid, $puesto, $ahora, $ahora]);
            return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(), 'message' => "{$nombre} agregado a {$pl['nombre']}."];
        }
        // De quien sigue de baja no se mueve «actualizado»: es la fecha de su baja (la semana y las marcas sin señal la usan)
        $act = !(int)$c['activo'] && !$activo ? (string)$c['actualizado'] : $ahora;
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare("UPDATE asis_colaboradores SET numero = ?, nombre = ?, planta_id = ?, puesto = ?, activo = ?, actualizado = ? WHERE id = ?")
                      ->execute([$numero !== '' ? $numero : null, $nombre, $pid, $puesto, $activo, $act, $id]);
            if ((int)$c['planta_id'] !== $pid)
                $this->pdo->prepare("INSERT INTO asis_cambios_planta (colaborador_id, planta_anterior, planta_nueva, cuando, usuario) VALUES (?, ?, ?, ?, ?)")
                          ->execute([$id, (int)$c['planta_id'], $pid, $ahora, (string)($usr['usuario'] ?? '')]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $e;
        }
        return ['status' => 'success', 'id' => $id, 'message' => $activo ? "{$nombre} guardado." : "{$nombre} dado de baja (ya no aparece en la lista; su historial se queda)."];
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
        foreach ($existen as $j => $e) {
            $ne = strtoupper((string)($e['numero'] ?? ''));
            if ($ne !== '') { $eNum[$ne] = $j; $eNumSC[$sinCeros($ne)][] = $j; }
            $eNombre[self::claveNombre((string)$e['nombre'])][] = $j;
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
        return ['aplicado' => true, 'message' => 'Colaboradores cargados: ' . $cuenta['nuevos'] . ($cuenta['nuevos'] === 1 ? ' nuevo, ' : ' nuevos, ') . $cuenta['cambian'] . ' con cambios y '
                . $cuenta['iguales'] . ' sin cambios.' . ($np ? ' ' . $np . ($np === 1 ? ' renglón no se cargó.' : ' renglones no se cargaron.') : '')] + $info;
    }

    /* ── Cuentas de quienes pasan lista ─────────────────────────────────── */

    /** Los perfiles que esta cuenta maneja aquí: NOMINA, sólo los de pase de lista; ADMIN, también NOMINA. */
    private static function rolesQueManeja(array $usr): array {
        return ($usr['rol'] ?? '') === 'ADMIN' ? [self::ROL_LISTA, self::ROL_NOMINA] : (self::esNomina($usr) ? [self::ROL_LISTA] : []);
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

    /* ── Resumen de la semana ───────────────────────────────────────────── */

    /** El primer día de la semana que contiene a $f (según INICIO_SEMANA). */
    public static function inicioDeSemana(string $f): string {
        $n = (int)date('N', strtotime($f . ' 12:00:00'));
        return self::masDias($f, -((($n - self::INICIO_SEMANA) % 7 + 7) % 7));
    }

    private function calcularSemana(array $p, array $usr): array {
        $hoy = self::hoy();
        $desde = self::fechaValida($p['desde'] ?? null) ? (string)$p['desde'] : self::inicioDeSemana($hoy);
        $hasta = self::masDias($desde, 6);
        $pid = (int)($p['planta_id'] ?? 0);
        $plantas = [];
        foreach ($this->plantasDe($usr, true) as $pl) $plantas[$pl['id']] = $pl['nombre'];
        if ($pid && !isset($plantas[$pid])) return ['status' => 'error', 'message' => 'Esa planta no existe.'];

        $marcas = $this->ultimasMarcas($desde, $hasta);
        $col = $this->pdo->query("SELECT * FROM asis_colaboradores")->fetchAll(PDO::FETCH_ASSOC);
        $dias = [];
        for ($i = 0, $d = $desde; $i < 7; $i++, $d = self::masDias($d, 1)) {
            $dias[] = ['fecha' => $d, 'nombre' => self::DIAS_CORTOS[(int)date('N', strtotime($d . ' 12:00:00'))] . ' ' . (int)substr($d, 8, 2),
                       'futuro' => $d > $hoy, 'asistieron' => 0, 'faltaron' => 0, 'sin_marcar' => 0];
        }
        $filas = [];
        $tot = ['asistencias' => 0, 'faltas' => 0, 'sin_marcar' => 0];
        foreach ($col as $c) {
            $cid = (int)$c['id'];
            $m = $marcas[$cid] ?? [];
            ksort($m);
            $activo = (int)$c['activo'] === 1;
            $alta = substr((string)$c['creado'], 0, 10);              // antes de darse de alta no se le cuenta «sin marcar»
            $baja = $activo ? '' : substr((string)$c['actualizado'], 0, 10);   // ni desde el día en que se dio de baja
            if ($alta > $hasta && !$m) continue;                       // todavía no estaba
            if (!$activo && !$m && $baja <= $desde) continue;          // ya se había ido antes de la semana
            $plantaFila = (int)$c['planta_id'];
            if ($m && !$activo) { $u = end($m); $plantaFila = $u['planta_id']; }   // de baja: la planta de su última marca (por fecha)
            if ($pid && $plantaFila !== $pid) continue;
            if (!isset($plantas[$plantaFila])) continue;
            $fila = ['id' => $cid, 'numero' => (string)($c['numero'] ?? ''), 'nombre' => (string)$c['nombre'], 'puesto' => (string)$c['puesto'],
                     'planta' => $plantas[$plantaFila], 'activo' => $activo, 'alta' => $alta, 'baja' => $baja, 'marcas' => [], 'asistencias' => 0, 'faltas' => 0, 'sin_marcar' => 0];
            foreach ($dias as $k => $d) {
                $e = $m[$d['fecha']]['estado'] ?? '';
                $fila['marcas'][$d['fecha']] = $e;
                if ($e === 'A') { $fila['asistencias']++; $dias[$k]['asistieron']++; }
                elseif ($e === 'F') { $fila['faltas']++; $dias[$k]['faltaron']++; }
                elseif (!$d['futuro'] && $d['fecha'] >= $alta && ($activo || $d['fecha'] < $baja)) { $fila['sin_marcar']++; $dias[$k]['sin_marcar']++; }
            }
            $tot['asistencias'] += $fila['asistencias']; $tot['faltas'] += $fila['faltas']; $tot['sin_marcar'] += $fila['sin_marcar'];
            $filas[] = $fila;
        }
        usort($filas, fn($a, $b) => strcmp($a['planta'], $b['planta']) ?: 0);
        $porPlanta = [];
        foreach ($filas as $f) $porPlanta[$f['planta']][] = $f;
        $filas = [];
        foreach ($porPlanta as $grupo) { self::ordenar($grupo); array_push($filas, ...$grupo); }
        return ['status' => 'success', 'desde' => $desde, 'hasta' => $hasta, 'hoy' => $hoy, 'planta_id' => $pid,
                'planta' => $pid ? $plantas[$pid] : 'Todas las plantas', 'dias' => $dias, 'colaboradores' => $filas, 'totales' => $tot + ['personas' => count($filas)]];
    }

    public function semana(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        return $this->calcularSemana($p, $usr);
    }

    public function semanaExcel(array $p, array $usr): array {
        if (!self::puedeAdministrar($usr)) return self::sinPermiso();
        $s = $this->calcularSemana($p, $usr);
        if ($s['status'] !== 'success') return $s;
        $fmt = fn(string $f) => substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4);
        $titulo = ['Control de asistencia AVBA · Semana del ' . $fmt($s['desde']) . ' al ' . $fmt($s['hasta']),
                   $s['planta'] . ' · A = asistió · F = no asistió · en blanco: sin marcar',
                   'Generado el ' . date('d/m/Y H:i', ControlAccesos::ahora()) . ' por ' . ($usr['nombre'] ?? $usr['usuario'] ?? '')];
        $x = new XlsxSimple();
        $cab = array_merge(['N.º', 'Nombre', 'Planta', 'Puesto'], array_map(fn($d) => $d['nombre'], $s['dias']), ['Asistencias', 'Faltas', 'Sin marcar']);
        $ren = array_map(fn($f) => array_merge([$f['numero'], $f['nombre'] . ($f['activo'] ? '' : ' (BAJA)'), $f['planta'], $f['puesto']],
                                               array_values($f['marcas']), [$f['asistencias'], $f['faltas'], $f['sin_marcar']]), $s['colaboradores']);
        $x->hoja('Semana', $cab, $ren, array_merge([9, 36, 22, 18], array_fill(0, 7, 8), [12, 9, 11]),
                 array_merge(['texto', 'texto', 'texto', 'texto'], array_fill(0, 7, 'texto'), ['entero', 'entero', 'entero']), $titulo);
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
            $marcas = $st->fetchAll(PDO::FETCH_ASSOC);
        }
        // «Llegó»: cuándo la recibió el servidor (una marca que llega días después de su hora se nota aquí)
        $x->hoja('Marcas', ['Fecha de la lista', 'Hora de la marca', 'Llegó', 'N.º', 'Nombre', 'Planta donde se marcó', 'Marca', 'Marcó'],
                 array_map(fn($m) => [$m['fecha'], $m['capturado'], $m['recibido'], (string)($m['numero'] ?? ''), $m['nombre'], (string)($m['planta'] ?? ''), self::ESTADOS[$m['estado']] ?? $m['estado'], $m['usuario_nombre']],
                           $marcas),
                 [13, 17, 17, 9, 36, 22, 12, 28], ['fecha', 'fechahora', 'fechahora', 'texto', 'texto', 'texto', 'texto', 'texto'], $titulo);
        $archivo = 'ASISTENCIA_' . $s['desde'] . '_' . bin2hex(random_bytes(6)) . '.xlsx';
        if (!$x->guardar(Tablero::carpetaReportes() . $archivo)) return ['status' => 'error', 'message' => 'No se pudo guardar el Excel en el servidor.'];
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=asistencia&f=' . rawurlencode($archivo)];
    }

    public static function rutaExcel(string $archivo): ?string {
        if (!preg_match('/^ASISTENCIA_\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.xlsx$/', $archivo)) return null;
        $abs = ControlAccesos::carpeta() . 'reportes/' . $archivo;
        return is_file($abs) ? $abs : null;
    }
}
