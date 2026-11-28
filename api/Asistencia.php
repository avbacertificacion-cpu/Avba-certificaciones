<?php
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
