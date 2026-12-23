<?php
/**
 * Observaciones de la caseta (botón OBSERVACIÓN de accesos.html). Son INFORMATIVAS y PERMANENTES.
 *
 * El guardia lee la credencial de una persona (o escribe su ID) y anota lo que se le pidió quitarse y guardar —una cadena,
 * una pulsera, un reloj…—, para que todos los guardias sepan quién podría volver a ponérselo dentro de la planta. No es una
 * entrada ni una salida: va aparte, por la misma cola sin señal del teléfono, y no cuenta en ningún lado (ni en «En planta»
 * ni en las cifras del tablero: el tablero sólo las lista, las del periodo). No se «cierra»: cada vez que esa persona pasa su credencial, en cualquier teléfono, se ve. Si no
 * cumple, es otro proceso: el guardia levanta una INCIDENCIA. Sólo se quita si se hizo por error (quien la hizo, en sus
 * primeras horas, o Administración AVBA).
 *
 * Los teléfonos tienen TODAS para avisar aunque no haya señal: llegan con la consulta de cada minuto (ACCESOS_ALERTAS_16H,
 * paraTelefono): sólo las nuevas; la lista completa sólo si se quitó alguna o cambiaron los días omitidos.
 *
 * El ID es la llave: se guarda el nombre de la base. Como en las incidencias, el servidor no cambia el ID que el guardia
 * vio en su ventana y aceptó; lo que leyó la cámara queda como evidencia (accesos_lecturas, clase 'O').
 * Las tablas nacen completas: el hosting no permite ALTER.
 *
 * accesos_revisiones es de la primera versión (se revisaba a la salida si cumplió): ya no se usa, pero un teléfono que
 * aún tenga una revisión en su cola la sube igual (OBSERVACION_REVISAR) y se guarda, para que no se quede atorada.
 */
final class Observaciones {
    private PDO $pdo;

    /** «¿Qué trae?» si la regla no dice otra cosa (la pantalla y el servidor usan la misma lista: observaciones.articulos). */
    public const ARTICULOS = ['CADENA' => 'Cadena o collar', 'PULSERA' => 'Pulsera', 'RELOJ' => 'Reloj', 'ANILLO' => 'Anillo',
                              'ARETES' => 'Aretes o piercing', 'CASQUILLO' => 'Calzado con casquillo metálico', 'OTRO' => 'Otro'];
    public const RESULTADOS = ['C' => 'Cumplió', 'N' => 'No cumplió'];   // sólo la revisión de la primera versión

    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_observaciones (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               fecha          DATE         NOT NULL,
               capturado      DATETIME     NOT NULL,
               recibido       DATETIME     NOT NULL,
               turno_fecha    DATE         NOT NULL,
               turno          CHAR(1)      NOT NULL,
               lugar          VARCHAR(120) NOT NULL DEFAULT '',
               codigo         VARCHAR(32)  NOT NULL,
               clave          VARCHAR(32)  NOT NULL,
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               origen         VARCHAR(12)  NOT NULL DEFAULT 'tarjeta',
               articulos      VARCHAR(255) NOT NULL DEFAULT '',
               comentario     VARCHAR(500) NOT NULL DEFAULT '',
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               KEY idx_clave (clave, capturado),
               KEY idx_turno (turno_fecha, turno),
               KEY idx_capturado (capturado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // La revisión a la salida de la primera versión (ya no se usa; ver arriba): observacion_uid, la observación;
        // registro_uid, la salida en la que se revisó.
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_revisiones (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               uid             VARCHAR(64)  NOT NULL,
               observacion_uid VARCHAR(64)  NOT NULL,
               resultado       CHAR(1)      NOT NULL,
               nota            VARCHAR(500) NOT NULL DEFAULT '',
               capturado       DATETIME     NOT NULL,
               recibido        DATETIME     NOT NULL,
               registro_uid    VARCHAR(64)  NOT NULL DEFAULT '',
               lugar           VARCHAR(120) NOT NULL DEFAULT '',
               usuario         VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre  VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               KEY idx_observacion (observacion_uid, capturado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /** Las reglas (api/accesos-tarjeta.json → observaciones): los artículos de «¿Qué trae?». */
    public static function reglas(): array {
        $r = ControlAccesos::reglasTarjeta()['reglas'] ?? [];
        $o = is_array($r) && is_array($r['observaciones'] ?? null) ? $r['observaciones'] : [];
        $art = [];
        foreach ((array)($o['articulos'] ?? []) as $a) {
            $c = is_array($a) ? strtoupper(trim((string)($a['clave'] ?? ''))) : '';
            if (preg_match('/^[A-Z_]{2,20}$/', $c)) $art[$c] = textoLibre($a['texto'] ?? $c, 60) ?: $c;
        }
        return ['articulos' => $art ?: self::ARTICULOS];
    }

    /** «Cadena o collar · Reloj» (una clave que ya no está en la regla se muestra tal cual). */
    public static function textoArticulos(array $claves, ?array $mapa = null): string {
        $mapa ??= self::reglas()['articulos'];
        return implode(' · ', array_map(fn($c) => $mapa[$c] ?? ucfirst(strtolower(str_replace('_', ' ', $c))), $claves));
    }
    /** Las claves de «¿Qué trae?» de una observación (también la usa el tablero). */
    public static function claves($v): array {
        $r = [];
        foreach (is_array($v) ? $v : explode(',', (string)$v) as $a) {
            $a = strtoupper(trim((string)$a));
            if (preg_match('/^[A-Z_]{2,20}$/', $a) && !in_array($a, $r, true)) $r[] = $a;
        }
        return array_slice($r, 0, 10);
    }
    private static function hora($v): string {
        $c = (string)$v;
        return preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $c) && strtotime($c) !== false ? $c : date('Y-m-d H:i:s', ControlAccesos::ahora());
    }
    private static function uidValido($v): bool { return is_string($v) && preg_match('/^[A-Za-z0-9-]{8,64}$/', $v) === 1; }

    /* ── Registrar (ACCESO_OBSERVACION) ───────────────────────────────── */
    public function registrar(array $p, array $usr): array {
        $uid = (string)($p['uid'] ?? '');
        if (!self::uidValido($uid)) return ['status' => 'error', 'message' => 'Observación sin identificador.'];
        $ya = $this->pdo->prepare("SELECT id FROM accesos_observaciones WHERE uid = ?");
        $ya->execute([$uid]);
        if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];

        $codigo = strtoupper(substr((string)preg_replace('/[^0-9A-Za-z-]/', '', (string)($p['codigo'] ?? '')), 0, 32));
        if ($codigo === '') return ['status' => 'error', 'message' => 'Falta el ID de la credencial: léela con la app o escribe su número.'];
        $arts = self::claves($p['articulos'] ?? '');
        $comentario = textoLibre($p['comentario'] ?? '', 500);
        if (!$arts && $comentario === '') return ['status' => 'error', 'message' => 'Marca qué trae o escribe la observación.'];
        if (in_array('OTRO', $arts, true) && $comentario === '') return ['status' => 'error', 'message' => 'Escribe qué es (marcaste «Otro»).'];
        $origen = (string)($p['origen'] ?? '') === 'manual' ? 'manual' : 'tarjeta';

        // Como en una incidencia: el ID es el que el guardia vio en su ventana y aceptó (no se cambia aquí); el nombre es el
        // de la base y lo que leyó la cámara queda como evidencia, con lo que el servidor habría decidido
        $ca = new ControlAccesos($this->pdo);
        [$sug, $leido] = $ca->validarLeido($p, $codigo, $origen === 'manual');
        $val = Personal::validarLectura($this->pdo, $codigo, '', true);
        if (ControlAccesos::claveId((string)$sug['codigo']) !== ControlAccesos::claveId($codigo)) $val['sugerido'] = Personal::idMostrado((string)$sug['clave']);
        elseif ($origen !== 'manual') { $val['resultado'] = $sug['resultado']; $val['motivo'] = $sug['motivo']; $val['sugerido'] = $sug['sugerido']; }
        if (($cl = Personal::limpiarId($p['codigo_leido'] ?? '')) !== '') $val['codigo_leido'] = $cl;
        $persona = $val['en_base'] ? mb_substr((string)$val['nombre'], 0, 150) : '';

        $cap = self::hora($p['capturado'] ?? '');
        [$tf, $t] = ($tg = ControlAccesos::turnoCuenta($usr)) !== '' ? ControlAccesos::turnoDeGuardia($tg, $cap) : ControlAccesos::turnoReloj($cap);
        $lugar = ControlAccesos::esCaseta($usr) ? ControlAccesos::ACCESO : (textoEstandar($p['lugar'] ?? '') ?: ControlAccesos::ACCESO);
        try {
            $this->pdo->prepare(
                "INSERT INTO accesos_observaciones (uid, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, clave, nombre, origen, articulos, comentario, usuario, usuario_nombre)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$uid, substr($cap, 0, 10), $cap, date('Y-m-d H:i:s', ControlAccesos::ahora()), $tf, $t, mb_substr($lugar, 0, 120),
                        $codigo, ControlAccesos::claveId($codigo), $persona, $origen, implode(',', $arts), $comentario,
                        mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150)]);
        } catch (\PDOException $e) {
            $ya->execute([$uid]);                                   // dos envíos simultáneos del mismo: gana el primero
            if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
            throw $e;
        }
        $id = (int)$this->pdo->lastInsertId();
        Personal::guardarLectura($this->pdo, 'O', $uid, $val, $leido, $cap, (string)($usr['usuario'] ?? ''));
        $que = self::textoArticulos($arts);
        return ['status' => 'success', 'id' => $id, 'codigo' => $codigo, 'persona' => $persona, 'validacion' => $val['resultado'] ?? '',
                'message' => 'Observación guardada' . ($que !== '' ? ': ' . $que : '') . ' · ' . ($persona !== '' ? $persona : 'ID ' . $codigo) . '.'];
    }

    /* ── Revisar a la salida (OBSERVACION_REVISAR): sólo lo que suba un teléfono con la primera versión ── */
    public function revisar(array $p, array $usr): array {
        $uid = (string)($p['uid'] ?? '');
        if (!self::uidValido($uid)) return ['status' => 'error', 'message' => 'Revisión sin identificador.'];
        $ya = $this->pdo->prepare("SELECT id FROM accesos_revisiones WHERE uid = ?");
        $ya->execute([$uid]);
        if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
        $obs = (string)($p['observacion_uid'] ?? '');
        if (!self::uidValido($obs)) return ['status' => 'error', 'message' => 'Falta saber qué observación se revisó.'];
        $res = strtoupper(trim((string)($p['resultado'] ?? '')));
        if (!isset(self::RESULTADOS[$res])) return ['status' => 'error', 'message' => 'Elige si cumplió o no cumplió.'];
        $nota = textoLibre($p['nota'] ?? '', 500);
        $reg = self::uidValido($p['registro_uid'] ?? null) ? (string)$p['registro_uid'] : '';
        $cap = self::hora($p['capturado'] ?? '');
        $lugar = ControlAccesos::esCaseta($usr) ? ControlAccesos::ACCESO : (textoEstandar($p['lugar'] ?? '') ?: ControlAccesos::ACCESO);
        // Puede llegar antes que su observación (las dos esperaban en un teléfono sin señal) o de una que se eliminó: se
        // guarda igual, ligada por el uid de la observación. Nunca se pierde lo que el guardia decidió.
        try {
            $this->pdo->prepare(
                "INSERT INTO accesos_revisiones (uid, observacion_uid, resultado, nota, capturado, recibido, registro_uid, lugar, usuario, usuario_nombre)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$uid, $obs, $res, $nota, $cap, date('Y-m-d H:i:s', ControlAccesos::ahora()), $reg, mb_substr($lugar, 0, 120),
                        mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150)]);
        } catch (\PDOException $e) {
            $ya->execute([$uid]);
            if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
            throw $e;
        }
        return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(), 'message' => 'Revisión guardada: ' . self::RESULTADOS[$res] . '.'];
    }

    /* ── Eliminar (quien la hizo, en sus primeras horas, o Administración AVBA) ─────────────── */
    private static function puedeBorrar(array $f, ?array $usr): bool {
        return ($usr['rol'] ?? '') === 'ADMIN' || ($f['usuario'] === ($usr['usuario'] ?? null) && ControlAccesos::reciente((string)$f['recibido']));
    }
    public function eliminar(int $id, array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'success', 'message' => 'La observación ya no existía.'];
        if (!self::puedeBorrar($f, $usr)) return ['status' => 'error', 'message' => 'Sólo quien la hizo (en las primeras ' . ControlAccesos::HORAS_PARA_BORRAR . ' horas) o Administración puede eliminarla.'];
        $this->pdo->prepare("DELETE FROM accesos_observaciones WHERE id = ?")->execute([$id]);
        $this->pdo->prepare("DELETE FROM accesos_revisiones WHERE observacion_uid = ?")->execute([(string)$f['uid']]);
        Personal::borrarLectura($this->pdo, 'O', (string)$f['uid']);
        return ['status' => 'success', 'message' => 'Observación eliminada.'];
    }
    public function eliminarRevision(int $id, array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_revisiones WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'success', 'message' => 'La revisión ya no existía.'];
        if (!self::puedeBorrar($f, $usr)) return ['status' => 'error', 'message' => 'Sólo quien la hizo (en las primeras ' . ControlAccesos::HORAS_PARA_BORRAR . ' horas) o Administración puede quitarla.'];
        $this->pdo->prepare("DELETE FROM accesos_revisiones WHERE id = ?")->execute([$id]);
        return ['status' => 'success', 'message' => 'Revisión quitada.'];
    }

    /** ¿Ya llegaron? (la cola del teléfono pregunta por sus uids) [uid => id] */
    public function existen(array $uids): array {
        if (!$uids) return [];
        $m = implode(',', array_fill(0, count($uids), '?'));
        $r = [];
        foreach (['accesos_observaciones', 'accesos_revisiones'] as $t) {
            $st = $this->pdo->prepare("SELECT uid, id FROM $t WHERE uid IN ($m)");
            $st->execute(array_values($uids));
            $r += $st->fetchAll(PDO::FETCH_KEY_PAIR);
        }
        return $r;
    }

    /* ── Consultas ─────────────────────────────────────────────────────── */

    /** Una observación como la ven las pantallas. */
    private function fila(array $f, ?array $usr, array $mapa): array {
        $arts = self::claves($f['articulos']);
        return [
            'id' => (int)$f['id'], 'uid' => (string)$f['uid'], 'codigo' => (string)$f['codigo'], 'clave' => (string)$f['clave'],
            'persona' => (string)$f['nombre'], 'en_base' => $f['en_base'] ?? null, 'leido' => !empty($f['nombre_de_lectura']),
            'articulos' => $arts, 'texto' => self::textoArticulos($arts, $mapa), 'comentario' => (string)$f['comentario'],
            'capturado' => (string)$f['capturado'], 'hora' => substr((string)$f['capturado'], 11, 5),
            'turno' => $f['turno_fecha'] . '-' . $f['turno'], 'lugar' => (string)$f['lugar'], 'origen' => (string)$f['origen'],
            'usuario' => (string)$f['usuario'], 'nombre' => (string)($f['usuario_nombre'] ?: $f['usuario']),
            'puede_borrar' => $usr ? self::puedeBorrar($f, $usr) : false,
        ];
    }
    private function filas(array $obs, ?array $usr): array {
        if (!$obs) return [];
        $obs = Personal::conNombresDeBase($this->pdo, $obs);            // el nombre de la base, por ID
        $mapa = self::reglas()['articulos'];
        return array_map(fn($f) => $this->fila($f, $usr, $mapa), $obs);
    }

    /**
     * Para los teléfonos (con la consulta de cada minuto): TODAS, para avisar en cada lectura aunque no haya señal. Sólo lo
     * necesario, y sólo lo que les falta. $tiene: la versión que ya tiene el teléfono («cuántas.última.suma.recibida»);
     * $desde: el id más alto que tiene. Si no cambió nada: obs_sin_cambios. Si sólo hay nuevas (su versión más las nuevas da
     * la de ahora): obs_nuevas. Si no (se quitó alguna, cambiaron los días omitidos o es la primera vez): la lista completa.
     */
    public function paraTelefono(string $tiene, int $desde): array {
        $fuera = Omitidos::fuera($this->pdo);
        $a = $this->pdo->query("SELECT COUNT(*), COALESCE(MAX(id), 0), COALESCE(SUM(id), 0), COALESCE(MAX(recibido), '') FROM accesos_observaciones WHERE $fuera")->fetch(PDO::FETCH_NUM);
        $v = (int)$a[0] . '.' . (int)$a[1] . '.' . (int)$a[2] . '.' . ($a[3] !== '' ? (int)strtotime((string)$a[3]) : 0);
        if ($tiene === $v) return ['obs_v' => $v, 'obs_sin_cambios' => true];
        $p = explode('.', $tiene);
        if (count($p) === 4 && $desde > 0 && (int)$p[1] === $desde) {
            $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE id > ? AND $fuera ORDER BY id");
            $st->execute([$desde]);
            $nuevas = $st->fetchAll(PDO::FETCH_ASSOC);
            $suma = array_sum(array_map('intval', array_column($nuevas, 'id')));
            if ((int)$p[0] + count($nuevas) === (int)$a[0] && (int)$p[2] + $suma === (int)$a[2]) return ['obs_v' => $v, 'obs_nuevas' => $this->paraLista($nuevas)];
        }
        return ['obs_v' => $v, 'observaciones' => $this->paraLista($this->pdo->query("SELECT * FROM accesos_observaciones WHERE $fuera ORDER BY id")->fetchAll(PDO::FETCH_ASSOC))];
    }
    /** Las de UNA persona con el formato de la lista de los teléfonos (la consulta en línea: ControlAccesos::personaEnLinea). */
    public function paraTelefonoDe(string $clave): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE clave = ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY id");
        $st->execute([$clave]);
        return $this->paraLista($st->fetchAll(PDO::FETCH_ASSOC));
    }
    /** Lo que el teléfono necesita de cada una (el nombre de la persona lo pone su copia de la base). */
    private function paraLista(array $obs): array {
        return array_map(fn($x) => array_intersect_key($x, array_flip(['id', 'uid', 'codigo', 'persona', 'en_base', 'articulos', 'comentario', 'capturado', 'nombre'])),
                         $this->filas($obs, null));
    }

    /** Las de los turnos que muestra la pantalla (de todos los guardias: son para que todos estén enterados). */
    public function deTurnos(array $turnos, array $usr): array {
        if (!$turnos) return [];
        $condT = implode(' OR ', array_fill(0, count($turnos), '(turno_fecha = ? AND turno = ?)'));
        $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE ($condT) AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado DESC, id DESC LIMIT 200");
        $st->execute(array_merge(...array_map(fn($t) => [$t[0], $t[1]], $turnos)));
        return $this->filas($st->fetchAll(PDO::FETCH_ASSOC), $usr);
    }

    /** Las hechas desde esa hora (la copia de cada equipo: la tarjeta «Observaciones del turno» se arma en el equipo). */
    public function desde(string $desde, array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE capturado >= ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado DESC, id DESC LIMIT 200");
        $st->execute([$desde]);
        return $this->filas($st->fetchAll(PDO::FETCH_ASSOC), $usr);
    }

    /** Las de un ID (historial por persona de Administración): todas, porque son permanentes. */
    public function dePersona(string $clave, array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE clave = ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado DESC, id DESC LIMIT 200");
        $st->execute([$clave]);
        return $this->filas($st->fetchAll(PDO::FETCH_ASSOC), $usr);
    }
}
