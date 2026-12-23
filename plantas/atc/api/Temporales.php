<?php
/**
 * Ingresos temporales (botones INGRESO TEMPORAL y SALIDA TEMPORAL de accesos.html).
 *
 * Quien todavía no tiene credencial de acceso (una visita, alguien en su inducción) recibe una CREDENCIAL TEMPORAL
 * («ID: ATC-0100» o «ID: ATC-003»: unas traen 4 dígitos y otras 3). La credencial no es de una persona: se presta y se devuelve. Por eso no se lee con los botones de
 * ENTRADA y SALIDA (sería confundir «ATC-0100» con el ID 00100 de un trabajador): al entrar, el guardia lee la credencial
 * temporal y toma la FOTO de la INE de la persona (pedido del cliente: de la INE no se lee ni se guarda ningún dato; la foto
 * se queda en el teléfono del guardia, como las de las credenciales, y nunca llega al servidor: `identificacion` 'foto').
 * Al salir, lee sólo la credencial temporal: la salida se junta con su ingreso (la lectura anterior de esa credencial, de
 * las últimas 16 h, es un ingreso). El nombre es opcional: lo traen los ingresos de la primera versión (se leía de la INE).
 *
 * Va aparte de las entradas y salidas con credencial de acceso (accesos_registros): no entra en la base del personal, ni
 * en los totales de la lista, ni en el cuadre, ni en la asistencia. «En planta» los dice aparte. Va por la misma cola sin
 * señal del teléfono (clase 'temporal', con la llave de subida), con el mismo turno que un registro, y lo de los días
 * omitidos tampoco cuenta. La tabla nace completa: el hosting no permite ALTER.
 */
final class Temporales {
    private PDO $pdo;

    /** Si la regla no dice otra cosa (api/accesos-tarjeta.json → temporal): las letras de la credencial y cuántos dígitos
     *  trae su número, de menos a más (hay credenciales impresas con 3, «ATC-003», y con 4, «ATC-0100»). */
    public const PREFIJOS = ['ATC'];
    public const DIGITOS = [3, 4];
    /** De dónde salió el nombre de quien entra. */
    public const IDENTIFICACIONES = ['foto' => 'Foto de la INE (en el teléfono)', 'ine_frente' => 'INE (frente)', 'ine_reverso' => 'INE (reverso)', 'escrito' => 'Escrito a mano'];

    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_temporales (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               uid            VARCHAR(64)  NOT NULL,
               tipo           CHAR(1)      NOT NULL,
               credencial     VARCHAR(24)  NOT NULL,
               clave          VARCHAR(24)  NOT NULL,
               nombre         VARCHAR(150) NOT NULL DEFAULT '',
               identificacion VARCHAR(12)  NOT NULL DEFAULT '',
               nota           VARCHAR(255) NOT NULL DEFAULT '',
               origen         VARCHAR(12)  NOT NULL DEFAULT 'tarjeta',
               fecha          DATE         NOT NULL,
               capturado      DATETIME     NOT NULL,
               recibido       DATETIME     NOT NULL,
               turno_fecha    DATE         NOT NULL,
               turno          CHAR(1)      NOT NULL,
               lugar          VARCHAR(120) NOT NULL DEFAULT '',
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uk_uid (uid),
               KEY idx_clave (clave, capturado),
               KEY idx_turno (turno_fecha, turno),
               KEY idx_fecha (fecha, capturado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /**
     * Las reglas (api/accesos-tarjeta.json → temporal): las letras con que empieza el número y cuántos dígitos trae:
     * `digitos` es un número (todas traen los mismos) o [menos, más]; aquí: digitos (el menos) y digitosMax.
     */
    public static function reglas(): array {
        $r = ControlAccesos::reglasTarjeta()['reglas'] ?? [];
        $t = is_array($r) && is_array($r['temporal'] ?? null) ? $r['temporal'] : [];
        $pre = [];
        foreach ((array)($t['prefijos'] ?? []) as $x) {
            $x = strtoupper(trim((string)$x));
            if (preg_match('/^[A-Z]{1,6}$/', $x) && !in_array($x, $pre, true)) $pre[] = $x;
        }
        $d = $t['digitos'] ?? null;
        $l = is_array($d) ? array_values($d) : [$d, $d];
        $a = (int)($l[0] ?? 0);
        $b = (int)($l[count($l) - 1] ?? 0);
        [$min, $max] = $a >= 1 && $a <= 8 && $b >= 1 && $b <= 8 ? [min($a, $b), max($a, $b)] : self::DIGITOS;
        return ['prefijos' => $pre ?: self::PREFIJOS, 'digitos' => $min, 'digitosMax' => $max];
    }

    /**
     * El número de una credencial temporal como se muestra y su llave: «atc 100» → ['ATC-100', 'ATC100'], «ATC-0100» →
     * ['ATC-0100', 'ATC100'], «3» → ['ATC-003', 'ATC3']. Se muestra como viene (como está impreso: unas traen 3 dígitos y
     * otras 4); sólo se le ponen ceros si trae menos de los que dice la regla y se le quitan si trae de más. La LLAVE no
     * lleva ceros a la izquierda: «ATC-003» y «ATC-0003» son la misma credencial. Sin letras («0100», escrito a mano)
     * lleva las de la regla. null si no es un número de credencial temporal.
     */
    public static function credencial($v, ?array $reglas = null): ?array {
        $reglas ??= self::reglas();
        $s = strtoupper((string)preg_replace('/[^0-9A-Za-z]/', '', (string)$v));
        if (!preg_match('/^([A-Z]{0,6})(\d{1,8})$/', $s, $m)) return null;
        $pre = $m[1] !== '' ? $m[1] : $reglas['prefijos'][0];
        $sin = ltrim($m[2], '0');
        $num = str_pad($m[2], (int)$reglas['digitos'], '0', STR_PAD_LEFT);
        $max = (int)($reglas['digitosMax'] ?? $reglas['digitos']);
        while (strlen($num) > $max && $num[0] === '0') $num = substr($num, 1);
        return [$pre . '-' . $num, $pre . ($sin === '' ? '0' : $sin)];
    }

    /** El nombre como viene en la INE: mayúsculas, sin acentos, sólo letras y espacios. */
    public static function nombre($v): string {
        $s = (string)preg_replace('/[^A-ZÑ ]/u', ' ', textoEstandar($v));
        return mb_substr(trim((string)preg_replace('/\s+/', ' ', $s)), 0, 150);
    }

    private static function hora($v): string {
        $c = (string)$v;
        return preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $c) && strtotime($c) !== false ? $c : date('Y-m-d H:i:s', ControlAccesos::ahora());
    }

    /* ── Registrar (ACCESO_TEMPORAL) ─────────────────────────────────── */
    public function registrar(array $p, array $usr): array {
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return ['status' => 'error', 'message' => 'Registro sin identificador.'];
        $ya = $this->pdo->prepare("SELECT id FROM accesos_temporales WHERE uid = ?");
        $ya->execute([$uid]);
        if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
        // En la planta donde sólo el guardia registra (CDU), tampoco los ingresos y salidas con credencial temporal
        if (ControlAccesos::soloGuardiaRegistra($usr)) return ['status' => 'error', 'codigo' => 'SOLO_GUARDIA', 'message' => ControlAccesos::SOLO_GUARDIA];

        $tipo = strtolower(trim((string)($p['tipo'] ?? '')));
        if (!in_array($tipo, ['entrada', 'salida'], true)) return ['status' => 'error', 'message' => 'Indica si es un ingreso o una salida.'];
        $cred = self::credencial($p['credencial'] ?? '');
        if (!$cred) return ['status' => 'error', 'message' => 'Falta el número de la credencial temporal (por ejemplo ' . self::reglas()['prefijos'][0] . '-0100).'];
        [$credencial, $clave] = $cred;
        $nombre = self::nombre($p['persona'] ?? '');                // opcional (la primera versión lo leía de la INE)
        $ident = (string)($p['identificacion'] ?? '');
        if (!isset(self::IDENTIFICACIONES[$ident])) $ident = '';
        $cap = self::hora($p['capturado'] ?? '');
        $origen = (string)($p['origen'] ?? '') === 'manual' ? 'manual' : 'tarjeta';

        // La salida va con su ingreso (la lectura anterior de esa credencial, de las últimas 16 h, es un ingreso): lleva su
        // nombre y, sin turno de guardia, su turno
        $ingreso = $tipo === 'salida' ? $this->ingresoAbierto($clave, $cap) : null;
        if ($ingreso && $nombre === '') $nombre = (string)$ingreso['nombre'];
        if ($ingreso) $credencial = (string)$ingreso['credencial'];    // misma llave: se escribe como en su ingreso («100» → «ATC-0100»)
        if (($tg = ControlAccesos::turnoCuenta($usr)) !== '') {
            [$tf, $t] = ControlAccesos::turnoDeGuardia($tg, $cap);
        } else {
            [$tf, $t] = ControlAccesos::turnoDe($tipo, $cap);
            if ($ingreso) { $tf = (string)$ingreso['turno_fecha']; $t = (string)$ingreso['turno']; }
        }
        $lugar = ControlAccesos::esCaseta($usr) ? ControlAccesos::ACCESO : (textoEstandar($p['lugar'] ?? '') ?: ControlAccesos::ACCESO);
        try {
            $this->pdo->prepare(
                "INSERT INTO accesos_temporales (uid, tipo, credencial, clave, nombre, identificacion, nota, origen, fecha, capturado, recibido, turno_fecha, turno, lugar, usuario, usuario_nombre)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$uid, $tipo === 'salida' ? 'S' : 'E', $credencial, $clave, $nombre, $ident, textoLibre($p['nota'] ?? '', 255), $origen,
                        substr($cap, 0, 10), $cap, date('Y-m-d H:i:s', ControlAccesos::ahora()), $tf, $t, mb_substr($lugar, 0, 120),
                        mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['nombre'] ?? ''), 0, 150)]);
        } catch (\PDOException $e) {
            $ya->execute([$uid]);                                   // dos envíos simultáneos del mismo: gana el primero
            if ($idYa = $ya->fetchColumn()) return ['status' => 'success', 'id' => (int)$idYa, 'duplicado' => true];
            throw $e;
        }
        $id = (int)$this->pdo->lastInsertId();
        return ['status' => 'success', 'id' => $id, 'credencial' => $credencial, 'persona' => $nombre, 'turno' => "$tf-$t",
                'ingreso' => $ingreso ? (string)$ingreso['capturado'] : '',
                'message' => ($tipo === 'entrada' ? 'Ingreso temporal registrado' : 'Salida temporal registrada') . ' a las ' . substr($cap, 11, 5)
                             . ' · ' . $credencial . ($nombre !== '' ? ' · ' . $nombre : '') . '.'
                             . ($tipo === 'salida' && !$ingreso ? ' No tenía ingreso registrado.' : '')];
    }

    /** El ingreso sin salida de una credencial a esa hora: su lectura anterior, de las últimas 16 h, es un ingreso. */
    private function ingresoAbierto(string $clave, string $cap): ?array {
        $st = $this->pdo->prepare(
            "SELECT id, tipo, credencial, capturado, nombre, turno_fecha, turno FROM accesos_temporales
              WHERE clave = ? AND capturado <= ? AND capturado >= ? AND " . Omitidos::fuera($this->pdo) . "
              ORDER BY capturado DESC, id DESC LIMIT 1");
        $st->execute([$clave, $cap, date('Y-m-d H:i:s', strtotime($cap) - ControlAccesos::HORAS_JORNADA_MAX * 3600)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        return $f && $f['tipo'] === 'E' ? $f : null;
    }

    /* ── Eliminar (quien lo registró, en sus primeras horas, o Administración AVBA) ─────────── */
    private static function puedeBorrar(array $f, ?array $usr): bool {
        return ($usr['rol'] ?? '') === 'ADMIN' || ($f['usuario'] === ($usr['usuario'] ?? null) && ControlAccesos::reciente((string)$f['recibido']));
    }
    public function eliminar(int $id, array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_temporales WHERE id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'success', 'message' => 'El registro ya no existía.'];
        if (!self::puedeBorrar($f, $usr)) {
            return ['status' => 'error', 'message' => 'Sólo quien lo registró (en las primeras ' . ControlAccesos::HORAS_PARA_BORRAR . ' horas) o Administración puede eliminarlo.'];
        }
        $this->pdo->prepare("DELETE FROM accesos_temporales WHERE id = ?")->execute([$id]);
        return ['status' => 'success', 'message' => $f['tipo'] === 'S' ? 'Salida temporal eliminada.' : 'Ingreso temporal eliminado.'];
    }

    /** ¿Ya llegaron? (la cola del teléfono pregunta por sus uids) [uid => id] */
    public function existen(array $uids): array {
        if (!$uids) return [];
        $st = $this->pdo->prepare("SELECT uid, id FROM accesos_temporales WHERE uid IN (" . implode(',', array_fill(0, count($uids), '?')) . ")");
        $st->execute(array_values($uids));
        return $st->fetchAll(PDO::FETCH_KEY_PAIR);
    }

    /* ── Consultas ─────────────────────────────────────────────────────── */

    /**
     * Junta cada salida con su ingreso (en orden de hora): la lectura anterior de esa credencial, de las últimas 16 h, es un
     * ingreso. A la salida le pone la hora del ingreso ('ingreso'), cuánto estuvo dentro y, si no lo trae, su nombre; al
     * ingreso, la hora de su salida. Un ingreso que se queda sin salida porque la credencial volvió a entrar: 'sin_salida'.
     */
    private static function emparejar(array $filas): array {
        usort($filas, fn($a, $b) => [$a['capturado'], (int)$a['id']] <=> [$b['capturado'], (int)$b['id']]);
        $abierto = [];
        $lim = ControlAccesos::HORAS_JORNADA_MAX * 3600;
        foreach ($filas as $i => &$f) {
            $k = (string)$f['clave'];
            $t = strtotime((string)$f['capturado']);
            $j = $abierto[$k] ?? null;
            if ($j !== null && $t - strtotime((string)$filas[$j]['capturado']) > $lim) $j = null;
            if ($f['tipo'] === 'E') {
                if ($j !== null) $filas[$j]['sin_salida'] = true;          // volvió a entrar sin salida
                $abierto[$k] = $i;
                continue;
            }
            unset($abierto[$k]);
            if ($j === null) { $f['sin_ingreso'] = true; continue; }
            $f['ingreso'] = (string)$filas[$j]['capturado'];
            $f['minutos'] = max(0, (int)floor(($t - strtotime((string)$filas[$j]['capturado'])) / 60));
            if ((string)$f['nombre'] === '') $f['nombre'] = (string)$filas[$j]['nombre'];
            $filas[$j]['salida'] = (string)$f['capturado'];
        }
        unset($f);
        return $filas;
    }

    /** Un movimiento temporal como lo ven las pantallas ('persona': la de la INE; 'nombre': la cuenta que lo registró). */
    private static function fila(array $f, ?array $usr): array {
        return [
            'id' => (int)$f['id'], 'uid' => (string)$f['uid'], 'tipo' => $f['tipo'] === 'S' ? 'salida' : 'entrada',
            'credencial' => (string)$f['credencial'], 'clave' => (string)$f['clave'], 'persona' => (string)$f['nombre'],
            'identificacion' => (string)$f['identificacion'], 'nota' => (string)$f['nota'], 'origen' => (string)$f['origen'],
            'capturado' => (string)$f['capturado'], 'hora' => substr((string)$f['capturado'], 11, 8), 'recibido' => (string)$f['recibido'],
            'turno' => $f['turno_fecha'] . '-' . $f['turno'], 'lugar' => (string)$f['lugar'],
            'usuario' => (string)$f['usuario'], 'nombre' => (string)($f['usuario_nombre'] ?: $f['usuario']),
            'ingreso' => (string)($f['ingreso'] ?? ''), 'salida' => (string)($f['salida'] ?? ''),
            'minutos' => isset($f['minutos']) ? (int)$f['minutos'] : null,
            'sin_ingreso' => !empty($f['sin_ingreso']), 'sin_salida' => !empty($f['sin_salida']),
            'puede_borrar' => $usr ? self::puedeBorrar($f, $usr) : false,
        ];
    }

    /** Los de esos días (con uno antes, para juntar cada salida con su ingreso). */
    private function entre(string $desde, string $hasta): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_temporales WHERE fecha BETWEEN ? AND ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado, id");
        $st->execute([date('Y-m-d', strtotime($desde . ' 12:00:00 -1 day')), $hasta]);
        return self::emparejar($st->fetchAll(PDO::FETCH_ASSOC));
    }

    /** Los de los turnos que muestra la pantalla (de todas las cuentas), los más recientes primero. */
    public function deTurnos(array $turnos, ?array $usr): array {
        if (!$turnos) return [];
        $fechas = array_column($turnos, 0);
        $quiero = array_flip(array_map(fn($t) => $t[0] . '-' . $t[1], $turnos));
        $filas = array_values(array_filter($this->entre(min($fechas), date('Y-m-d', strtotime(max($fechas) . ' 12:00:00 +2 days'))),
                                           fn($f) => isset($quiero[$f['turno_fecha'] . '-' . $f['turno']])));
        usort($filas, fn($a, $b) => [$b['capturado'], (int)$b['id']] <=> [$a['capturado'], (int)$a['id']]);
        return array_map(fn($f) => self::fila($f, $usr), array_slice($filas, 0, 300));
    }

    /** Los capturados desde esa hora (la copia de cada equipo: la tarjeta de temporales se arma en el equipo). */
    public function desde(string $desde, ?array $usr): array {
        $st = $this->pdo->prepare("SELECT * FROM accesos_temporales WHERE fecha >= ? AND capturado >= ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado DESC, id DESC LIMIT 500");
        $st->execute([substr($desde, 0, 10), $desde]);
        return array_map(fn($f) => self::fila($f, $usr), $st->fetchAll(PDO::FETCH_ASSOC));
    }

    /** Cambia si cambió algo de lo capturado desde esa hora (la copia de cada equipo pide la lista sólo entonces). */
    public function version(string $desde): string {
        $st = $this->pdo->prepare("SELECT COUNT(*), COALESCE(MAX(id), 0), COALESCE(SUM(id), 0) FROM accesos_temporales WHERE capturado >= ? AND " . Omitidos::fuera($this->pdo));
        $st->execute([$desde]);
        return implode('.', $st->fetch(PDO::FETCH_NUM));
    }

    /** Para el pulso de la lista del turno: cuántos hay esos días y el último. */
    public function pulso(string $f1, string $f2): string {
        $st = $this->pdo->prepare("SELECT COUNT(*), COALESCE(MAX(id), 0) FROM accesos_temporales WHERE fecha BETWEEN ? AND ?");
        $st->execute([$f1, $f2]);
        return implode(',', $st->fetch(PDO::FETCH_NUM) ?: []);
    }

    /**
     * Quiénes están dentro con credencial temporal (la regla de «En planta»): la última lectura de esa credencial desde el
     * reinicio de las 05:30 es un ingreso. Los más recientes primero.
     */
    public function dentro(): array {
        $ahora = ControlAccesos::ahora();
        $desde = date('Y-m-d H:i:s', ControlAccesos::reinicioAntes($ahora));
        $st = $this->pdo->prepare("SELECT * FROM accesos_temporales WHERE fecha >= ? AND capturado >= ? AND " . Omitidos::fuera($this->pdo) . " ORDER BY capturado, id");
        $st->execute([substr($desde, 0, 10), $desde]);
        $ult = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) $ult[(string)$f['clave']] = $f;
        $out = [];
        foreach ($ult as $f) {
            if ($f['tipo'] !== 'E') continue;
            $out[] = ['credencial' => (string)$f['credencial'], 'persona' => (string)$f['nombre'], 'identificacion' => (string)$f['identificacion'],
                      'entrada' => (string)$f['capturado'], 'minutos' => max(0, (int)floor(($ahora - strtotime((string)$f['capturado'])) / 60)),
                      'lugar' => (string)$f['lugar'], 'caseta' => (string)($f['usuario_nombre'] ?: $f['usuario']), 'registro' => (int)$f['id']];
        }
        usort($out, fn($a, $b) => strcmp($b['entrada'], $a['entrada']));
        return $out;
    }
}
