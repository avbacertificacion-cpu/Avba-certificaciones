<?php
/**
 * Observaciones de la caseta (botón OBSERVACIÓN de accesos.html).
 *
 * El guardia lee la credencial de una persona (o escribe su ID) y anota algo que hay que revisar a su SALIDA: trae algo
 * prohibido —una cadena, una pulsera, un reloj…— y se le pidió quitárselo y guardarlo. No es una entrada ni una salida:
 * va aparte, por la misma cola sin señal del teléfono, y no cuenta en ningún lado (ni en «En planta» ni en el tablero).
 *
 * A la salida de esa persona, en cualquier teléfono de la caseta, aparece la observación y el guardia dice si CUMPLIÓ
 * (ya no lo trae puesto) o NO CUMPLIÓ (se lo volvió a poner): esa es la «revisión» (tabla aparte: cada una con su uid,
 * puede haber más de una y cuenta la última). Una observación está ABIERTA —se avisa en cada salida— mientras no tenga
 * revisión, durante «horas» horas (regla observaciones.horas de api/accesos-tarjeta.json; 16 por omisión: una jornada).
 *
 * Los teléfonos tienen la lista de las abiertas para avisar aunque no haya señal: llega con la consulta de cada minuto
 * (ACCESOS_ALERTAS_16H), sólo cuando cambió («obs_firma»).
 *
 * El ID es la llave: se guarda el nombre de la base. Como en las incidencias, el servidor no cambia el ID que el guardia
 * vio en su ventana y aceptó; lo que leyó la cámara queda como evidencia (accesos_lecturas, clase 'O').
 * Las tablas nacen completas: el hosting no permite ALTER.
 */
final class Observaciones {
    private PDO $pdo;

    public const HORAS = 16;
    /** «¿Qué trae?» si la regla no dice otra cosa (la pantalla y el servidor usan la misma lista: observaciones.articulos). */
    public const ARTICULOS = ['CADENA' => 'Cadena o collar', 'PULSERA' => 'Pulsera', 'RELOJ' => 'Reloj', 'ANILLO' => 'Anillo',
                              'ARETES' => 'Aretes o piercing', 'OTRO' => 'Otro'];
    public const RESULTADOS = ['C' => 'Cumplió', 'N' => 'No cumplió'];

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
        // La revisión a la salida. observacion_uid: la observación (por su uid: el teléfono que revisa puede conocerla
        // sólo por la lista que bajó, o porque él mismo la hizo sin señal). registro_uid: la salida en la que se revisó.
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

    /** Las reglas (api/accesos-tarjeta.json → observaciones): los artículos de «¿Qué trae?» y cuántas horas sigue abierta. */
    public static function reglas(): array {
        $r = ControlAccesos::reglasTarjeta()['reglas'] ?? [];
        $o = is_array($r) && is_array($r['observaciones'] ?? null) ? $r['observaciones'] : [];
        $art = [];
        foreach ((array)($o['articulos'] ?? []) as $a) {
            $c = is_array($a) ? strtoupper(trim((string)($a['clave'] ?? ''))) : '';
            if (preg_match('/^[A-Z_]{2,20}$/', $c)) $art[$c] = textoLibre($a['texto'] ?? $c, 60) ?: $c;
        }
        $h = (int)($o['horas'] ?? 0);
        return ['articulos' => $art ?: self::ARTICULOS, 'horas' => $h >= 1 && $h <= 72 ? $h : self::HORAS];
    }

    /** «Cadena o collar · Reloj» (una clave que ya no está en la regla se muestra tal cual). */
    public static function textoArticulos(array $claves, ?array $mapa = null): string {
        $mapa ??= self::reglas()['articulos'];
        return implode(' · ', array_map(fn($c) => $mapa[$c] ?? ucfirst(strtolower(str_replace('_', ' ', $c))), $claves));
    }
    private static function claves($v): array {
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

    /* ── Revisar a la salida (OBSERVACION_REVISAR) ───────────────────── */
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
        return ['status' => 'success', 'message' => 'Revisión quitada: la observación vuelve a quedar pendiente.'];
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

    /** La última revisión de cada observación y cuántas tiene: [obs_uid => [revisión, cuántas]]. */
    private function revisionesDe(array $uids): array {
        $r = [];
        foreach (array_chunk(array_values(array_unique($uids)), 500) as $lote) {
            $st = $this->pdo->prepare("SELECT * FROM accesos_revisiones WHERE observacion_uid IN (" . implode(',', array_fill(0, count($lote), '?')) . ") ORDER BY capturado, id");
            $st->execute($lote);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $v) {                 // en orden: la última se queda
                $n = ($r[$v['observacion_uid']][1] ?? 0) + 1;
                $r[$v['observacion_uid']] = [$v, $n];
            }
        }
        return $r;
    }
    /** La primera SALIDA de cada observación después de hacerla (si la persona ya salió): [obs_uid => capturado]. */
    private function salidasDespues(array $obs): array {
        if (!$obs || !ControlAccesos::conTarjeta($this->pdo)) return [];
        $min = min(array_column($obs, 'capturado'));
        $claves = array_values(array_unique(array_map(fn($o) => (string)$o['clave'], $obs)));
        $st = $this->pdo->prepare("SELECT codigo, capturado FROM accesos_registros
                                    WHERE tipo = 'salida' AND fecha >= ? AND capturado > ? AND codigo <> ''
                                      AND TRIM(LEADING '0' FROM codigo) IN (" . implode(',', array_fill(0, count($claves), '?')) . ")
                                      AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado, id");
        $st->execute(array_merge([substr($min, 0, 10), $min], $claves));
        $sal = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $s) $sal[ControlAccesos::claveId((string)$s['codigo'])][] = (string)$s['capturado'];
        $r = [];
        foreach ($obs as $o) foreach ($sal[(string)$o['clave']] ?? [] as $c) if ($c > (string)$o['capturado']) { $r[(string)$o['uid']] = $c; break; }
        return $r;
    }

    /** Una observación como la ven las pantallas. */
    private function fila(array $f, ?array $rev, int $nRev, string $salio, ?array $usr, array $mapa): array {
        $arts = self::claves($f['articulos']);
        return [
            'id' => (int)$f['id'], 'uid' => (string)$f['uid'], 'codigo' => (string)$f['codigo'], 'clave' => (string)$f['clave'],
            'persona' => (string)$f['nombre'], 'en_base' => $f['en_base'] ?? null, 'leido' => !empty($f['nombre_de_lectura']),
            'articulos' => $arts, 'texto' => self::textoArticulos($arts, $mapa), 'comentario' => (string)$f['comentario'],
            'capturado' => (string)$f['capturado'], 'hora' => substr((string)$f['capturado'], 11, 5),
            'turno' => $f['turno_fecha'] . '-' . $f['turno'], 'lugar' => (string)$f['lugar'], 'origen' => (string)$f['origen'],
            'usuario' => (string)$f['usuario'], 'nombre' => (string)($f['usuario_nombre'] ?: $f['usuario']),
            'salio' => $salio,
            'revision' => $rev ? ['id' => (int)$rev['id'], 'uid' => (string)$rev['uid'], 'resultado' => (string)$rev['resultado'],
                                  'texto' => self::RESULTADOS[$rev['resultado']] ?? '', 'nota' => (string)$rev['nota'],
                                  'capturado' => (string)$rev['capturado'], 'nombre' => (string)($rev['usuario_nombre'] ?: $rev['usuario']),
                                  'puede_borrar' => $usr ? self::puedeBorrar($rev, $usr) : false] : null,
            'revisiones' => $nRev,
            'puede_borrar' => $usr ? self::puedeBorrar($f, $usr) : false,
        ];
    }
    private function filas(array $obs, ?array $usr): array {
        if (!$obs) return [];
        $obs = Personal::conNombresDeBase($this->pdo, $obs);            // el nombre de la base, por ID
        $rev = $this->revisionesDe(array_column($obs, 'uid'));
        $sal = $this->salidasDespues($obs);
        $mapa = self::reglas()['articulos'];
        return array_map(fn($f) => $this->fila($f, $rev[$f['uid']][0] ?? null, $rev[$f['uid']][1] ?? 0, $sal[$f['uid']] ?? '', $usr, $mapa), $obs);
    }

    /**
     * Las ABIERTAS (sin revisión, de las últimas «horas» horas): para que cada teléfono avise a la salida aunque no haya
     * señal. Sólo lo necesario. 'firma': si el teléfono ya tiene esto mismo, no se le vuelve a mandar.
     */
    public function abiertas(): array {
        $h = self::reglas()['horas'];
        $desde = date('Y-m-d H:i:s', ControlAccesos::ahora() - $h * 3600);
        $st = $this->pdo->prepare(
            "SELECT o.* FROM accesos_observaciones o
              WHERE o.capturado >= ? AND " . Omitidos::fuera($this->pdo, 'o.capturado') . "
                AND NOT EXISTS (SELECT 1 FROM accesos_revisiones r WHERE r.observacion_uid = o.uid)
              ORDER BY o.capturado, o.id LIMIT 500");
        $st->execute([$desde]);
        $l = array_map(fn($x) => array_intersect_key($x, array_flip(['uid', 'codigo', 'clave', 'persona', 'en_base', 'articulos', 'texto', 'comentario',
                                                                     'capturado', 'nombre', 'salio'])),
                       $this->filas($st->fetchAll(PDO::FETCH_ASSOC), null));
        return ['lista' => $l, 'horas' => $h, 'firma' => substr(md5(json_encode($l)), 0, 12)];
    }

    /** Las de los turnos que muestra la pantalla (de todos los guardias: la observación es para quien revisa la salida). */
    public function deTurnos(array $turnos, array $usr): array {
        if (!$turnos) return [];
        $condT = implode(' OR ', array_fill(0, count($turnos), '(turno_fecha = ? AND turno = ?)'));
        $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE ($condT) AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado DESC, id DESC LIMIT 200");
        $st->execute(array_merge(...array_map(fn($t) => [$t[0], $t[1]], $turnos)));
        return $this->filas($st->fetchAll(PDO::FETCH_ASSOC), $usr);
    }

    /** Las de un ID (historial por persona de Administración), de los últimos $dias días. */
    public function dePersona(string $clave, int $dias, array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_observaciones WHERE clave = ? AND fecha >= ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado DESC, id DESC LIMIT 100");
        $st->execute([$clave, date('Y-m-d', ControlAccesos::ahora() - $dias * 86400)]);
        return $this->filas($st->fetchAll(PDO::FETCH_ASSOC), $usr);
    }
}
