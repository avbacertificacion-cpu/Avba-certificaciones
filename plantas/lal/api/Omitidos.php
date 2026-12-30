<?php
/**
 * Días omitidos: lo que se registró en pruebas no se mezcla con lo real.
 *
 * No se borra nada. Un periodo omitido (un día completo o unas horas, por la hora en que se
 * leyó la credencial) se deja fuera de todo lo que se cuenta: el tablero y sus descargas, los
 * registros por turno y su PDF, «En planta», los movimientos por ID, las incidencias y la lista
 * de IDs leídos que no están en la base. Se puede volver a contar (queda el historial).
 *
 * Lo que NO se filtra: ver si un registro ya llegó (por su uid, para la cola sin señal) y abrir
 * un registro por su número (fotos).
 *
 * La FOTOGRAFÍA DE CADA PERSONA (api/Personas.php, sólo la planta con la ficha: CDU) tomada en un periodo
 * omitido tampoco cuenta (pedido del usuario: «al omitir el día también se omitan todas las fotografías que
 * se tomaron… personas que no corresponden con el ID ingresaron y se tomaron fotos»): no se enseña, no viaja
 * a las tabletas y la caseta se la vuelve a pedir; al tomarle otra, la omitida queda en el historial. Volver
 * a contar el periodo la vuelve a enseñar (si no se le tomó otra).
 *
 * «Todo el día y su turno de noche» (noche; sólo en la planta con la regla omitirTurnoNoche: CDU): hasta las
 * 06:30 del día siguiente, también de hoy hacia adelante (pedido del usuario: «omitir toda la información del
 * día de hoy tanto el turno de la noche como el turno de día, para retomar en el turno de mañana con todo
 * limpio»): lo que se registre hasta esa hora tampoco cuenta. Sin esa opción (y en ATC, que es otro sistema y
 * sigue como siempre), de hoy sólo se omite hasta ahora.
 *
 * Sólo Administración AVBA (acciones OMITIDOS_LISTAR, OMITIR, OMITIDO_QUITAR).
 */
final class Omitidos {
    private PDO $pdo;
    private static array $rangos = [];          // periodos vigentes por conexión (se leen una vez por petición)
    private const DIAS_LISTA = 60;              // días con registros que se muestran para elegir

    public function __construct(PDO $pdo) { $this->pdo = $pdo; }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_omitidos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               desde          DATETIME     NOT NULL,
               hasta          DATETIME     NOT NULL,
               motivo         VARCHAR(150) NOT NULL DEFAULT '',
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               creado         DATETIME     NOT NULL,
               activo         TINYINT(1)   NOT NULL DEFAULT 1,
               quitado_por    VARCHAR(150) NOT NULL DEFAULT '',
               quitado        DATETIME     NULL,
               KEY idx_activo (activo, desde)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /** Los periodos omitidos vigentes: [[desde, hasta], …]. Si algo falla, ninguno (lo demás sigue funcionando). */
    public static function rangos(PDO $pdo): array {
        $k = spl_object_id($pdo);
        if (!isset(self::$rangos[$k])) {
            try {
                self::asegurar($pdo);
                self::$rangos[$k] = $pdo->query("SELECT desde, hasta FROM accesos_omitidos WHERE activo = 1 ORDER BY desde")->fetchAll(PDO::FETCH_NUM);
            } catch (\Throwable $e) {
                error_log('[omitidos] ' . $e->getMessage());
                self::$rangos[$k] = [];
            }
        }
        return self::$rangos[$k];
    }

    /**
     * Condición SQL «no cae en un periodo omitido» para la columna con la hora de la lectura
     * (p. ej. «capturado» o «a.capturado»). Sin periodos omitidos: «1=1».
     */
    public static function fuera(PDO $pdo, string $col = 'capturado'): string {
        $r = self::rangos($pdo);
        return $r ? 'NOT (' . self::dentro($pdo, $col, $r) . ')' : '1=1';
    }
    private static function dentro(PDO $pdo, string $col, array $r): string {
        if (!$r) return '0';
        return '(' . implode(' OR ', array_map(fn($x) => "$col BETWEEN " . $pdo->quote((string)$x[0]) . ' AND ' . $pdo->quote((string)$x[1]), $r)) . ')';
    }
    /** Lo contrario de fuera(): «cae en un periodo omitido» («0» si no hay ninguno). */
    public static function en(PDO $pdo, string $col = 'capturado'): string {
        return self::dentro($pdo, $col, self::rangos($pdo));
    }
    /** ¿El momento «AAAA-MM-DD HH:MM:SS» cae en un periodo omitido? */
    public static function omitido(PDO $pdo, string $momento): bool {
        foreach (self::rangos($pdo) as [$a, $b]) if ((string)$a <= $momento && $momento <= (string)$b) return true;
        return false;
    }
    /**
     * Los periodos omitidos que tocan la copia de las tabletas (los que terminan de $desde en adelante, también lo que todavía
     * no llega: «Todo el día y su turno de noche»), para ACCESOS_COPIA. Sólo en la planta que omite también lo que viene (CDU,
     * regla omitirTurnoNoche): ahí una tableta puede registrar DENTRO de un periodo ya omitido (esta noche) y, sin esto, lo
     * seguiría enseñando en su propia lista con la foto de la lectura (lo recién enviado espera a que la copia lo traiga, y la
     * copia ya no lo trae) y en «¿tiene entrada?». En las demás plantas, null: su copia no cambia.
     */
    public static function paraTabletas(PDO $pdo, string $desde): ?array {
        if (!self::conTurnoNoche()) return null;
        $out = [];
        foreach (self::rangos($pdo) as [$a, $b]) if ((string)$b >= $desde) $out[] = [(string)$a, (string)$b];
        return $out;
    }
    /** ¿Esta planta tiene la fotografía de cada persona? (la ficha: CDU; en ATC no se enseña ninguna) */
    private static function conFotos(): bool {
        return class_exists('Planta') && class_exists('Personas') && Planta::fichaPersona();
    }
    /** ¿Esta planta omite «Todo el día y su turno de noche»? (la regla omitirTurnoNoche: CDU; ATC sigue como siempre) */
    private static function conTurnoNoche(): bool {
        return class_exists('Planta') && Planta::omitirTurnoNoche();
    }
    /** El fin del turno de noche que empieza el día $fecha: las 06:29:59 del día siguiente (a las 06:30 empieza a entrar el de día). */
    private static function finDeSuNoche(string $fecha): string {
        return date('Y-m-d', strtotime($fecha . ' 12:00:00 +1 day')) . ' ' . ControlAccesos::hora(ControlAccesos::CAMBIO_DIA - ControlAccesos::MARGEN_ENTRADA - 1) . ':59';
    }

    private static function soloAdmin(array $usr): ?array {
        return ($usr['rol'] ?? '') === 'ADMIN' ? null
            : ['status' => 'error', 'message' => 'Sólo Administración AVBA omite días.'];
    }

    /** Lo que hay en un periodo: entradas, salidas, incidencias, personas y con qué cuentas se registró. */
    private function contar(string $desde, string $hasta): array {
        ControlAccesos::asegurarTabla($this->pdo);
        ControlAccesos::asegurarIncidencias($this->pdo);
        $dia = [substr($desde, 0, 10), substr($hasta, 0, 10)];
        $cod = ControlAccesos::conTarjeta($this->pdo) ? "COUNT(DISTINCT NULLIF(TRIM(LEADING '0' FROM codigo), ''))" : '0';
        $st = $this->pdo->prepare(
            "SELECT SUM(tipo = 'entrada') AS e, SUM(tipo = 'salida') AS s, $cod AS p,
                    GROUP_CONCAT(DISTINCT NULLIF(usuario_nombre, '') ORDER BY usuario_nombre SEPARATOR ', ') AS cuentas
               FROM accesos_registros WHERE fecha BETWEEN ? AND ? AND capturado BETWEEN ? AND ?");
        $st->execute([$dia[0], $dia[1], $desde, $hasta]);
        $r = $st->fetch(PDO::FETCH_ASSOC) ?: [];
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM accesos_incidencias WHERE fecha BETWEEN ? AND ? AND capturado BETWEEN ? AND ?");
        $st->execute([$dia[0], $dia[1], $desde, $hasta]);
        $inc = (int)$st->fetchColumn();
        // Los ingresos y salidas con credencial temporal (van aparte de los registros)
        Temporales::asegurar($this->pdo);
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM accesos_temporales WHERE fecha BETWEEN ? AND ? AND capturado BETWEEN ? AND ?");
        $st->execute([$dia[0], $dia[1], $desde, $hasta]);
        $out = ['entradas' => (int)($r['e'] ?? 0), 'salidas' => (int)($r['s'] ?? 0), 'personas' => (int)($r['p'] ?? 0),
                'incidencias' => $inc, 'temporales' => (int)$st->fetchColumn(), 'cuentas' => (string)($r['cuentas'] ?? '')];
        return $out + $this->contarFichas($desde, $hasta);
    }

    /**
     * La planta con la ficha de cada persona (CDU): las fotografías de personas que se tomaron en el periodo (dejan de
     * enseñarse y se vuelven a pedir) y, sólo para avisar, los permisos y los vetos que se dieron en él: ésos NO se omiten
     * (son autorizaciones, no lecturas); si alguno fue de prueba, se quita a mano.
     */
    private function contarFichas(string $desde, string $hasta): array {
        if (!self::conFotos()) return [];
        Personas::asegurar($this->pdo);
        $n = function (string $sql) use ($desde, $hasta): int {
            try { $st = $this->pdo->prepare($sql); $st->execute([$desde, $hasta]); return (int)$st->fetchColumn(); }
            catch (\Throwable $e) { return 0; }                     // (una base sin la tabla de permisos: no se dice nada)
        };
        return ['fotos'    => $n("SELECT COUNT(*) FROM personal_fotos WHERE vigente = 1 AND tomada BETWEEN ? AND ?"),
                'permisos' => $n("SELECT COUNT(*) FROM personal_permisos WHERE activo = 1 AND creado BETWEEN ? AND ?"),
                'vetos'    => $n("SELECT COUNT(*) FROM personal_vetos WHERE vigente = 1 AND creado BETWEEN ? AND ?")];
    }

    /** Los días con registros (para elegir cuáles fueron de prueba), lo omitido vigente y lo que se volvió a contar. */
    public function listar(array $usr): array {
        if ($e = self::soloAdmin($usr)) return $e;
        self::asegurar($this->pdo);
        ControlAccesos::asegurarTabla($this->pdo);
        ControlAccesos::asegurarIncidencias($this->pdo);
        $r = self::rangos($this->pdo);
        $desde = date('Y-m-d', strtotime('-' . self::DIAS_LISTA . ' days'));
        $om = self::dentro($this->pdo, 'capturado', $r);
        $st = $this->pdo->prepare(
            "SELECT fecha, SUM(tipo = 'entrada') AS e, SUM(tipo = 'salida') AS s, SUM($om) AS om,
                    MIN(capturado) AS primero, MAX(capturado) AS ultimo,
                    GROUP_CONCAT(DISTINCT NULLIF(usuario_nombre, '') ORDER BY usuario_nombre SEPARATOR ', ') AS cuentas
               FROM accesos_registros WHERE fecha >= ? GROUP BY fecha ORDER BY fecha DESC");
        $st->execute([$desde]);
        $dias = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $dias[$f['fecha']] = ['fecha' => $f['fecha'], 'entradas' => (int)$f['e'], 'salidas' => (int)$f['s'], 'incidencias' => 0,
                                  'omitidos' => (int)$f['om'], 'inc_omitidas' => 0, 'primero' => substr((string)$f['primero'], 11, 5),
                                  'ultimo' => substr((string)$f['ultimo'], 11, 5), 'cuentas' => (string)$f['cuentas']];
        }
        $st = $this->pdo->prepare("SELECT fecha, COUNT(*) AS n, SUM($om) AS om FROM accesos_incidencias WHERE fecha >= ? GROUP BY fecha");
        $st->execute([$desde]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
            if (!isset($dias[$f['fecha']])) $dias[$f['fecha']] = ['fecha' => $f['fecha'], 'entradas' => 0, 'salidas' => 0, 'omitidos' => 0,
                                                                  'primero' => '', 'ultimo' => '', 'cuentas' => ''];
            $dias[$f['fecha']]['incidencias'] = (int)$f['n'];
            $dias[$f['fecha']]['inc_omitidas'] = (int)$f['om'];
        }
        // Las fotografías de personas que se tomaron cada día (la ficha: CDU), para reconocer los días de prueba
        if (self::conFotos()) {
            Personas::asegurar($this->pdo);
            $omf = self::dentro($this->pdo, 'tomada', $r);
            $st = $this->pdo->prepare("SELECT DATE(tomada) AS d, COUNT(*) AS n, SUM($omf) AS om FROM personal_fotos WHERE vigente = 1 AND tomada >= ? GROUP BY d");
            $st->execute([$desde]);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
                if (!isset($dias[$f['d']])) continue;
                $dias[$f['d']]['fotos'] = (int)$f['n'];
                $dias[$f['d']]['fotos_omitidas'] = (int)$f['om'];
            }
        }
        krsort($dias);

        $omitidos = [];
        foreach ($this->pdo->query("SELECT * FROM accesos_omitidos WHERE activo = 1 ORDER BY desde DESC")->fetchAll(PDO::FETCH_ASSOC) as $o)
            $omitidos[] = self::fila($o) + $this->contar((string)$o['desde'], (string)$o['hasta']);
        $historial = array_map([self::class, 'fila'],
            $this->pdo->query("SELECT * FROM accesos_omitidos WHERE activo = 0 ORDER BY quitado DESC LIMIT 20")->fetchAll(PDO::FETCH_ASSOC));
        return ['status' => 'success', 'dias' => array_values($dias), 'omitidos' => $omitidos, 'historial' => $historial,
                'hoy' => date('Y-m-d', ControlAccesos::ahora()), 'ahora' => date('H:i', ControlAccesos::ahora()),
                'fin_noche' => ControlAccesos::hora(ControlAccesos::CAMBIO_DIA - ControlAccesos::MARGEN_ENTRADA), 'con_fotos' => self::conFotos() && Planta::fotografias(), 'turno_noche' => self::conTurnoNoche()];
    }

    private static function fila(array $o): array {
        $desde = (string)$o['desde'];
        $hasta = (string)$o['hasta'];
        return ['id' => (int)$o['id'], 'desde' => $desde, 'hasta' => $hasta,
                'dia_completo' => substr($desde, 11) === '00:00:00' && substr($hasta, 11) === '23:59:59'
                                  && substr($desde, 0, 10) === substr($hasta, 0, 10),
                // «Todo el día y su turno de noche»: de las 00:00 a las 06:29:59 del día siguiente
                'noche' => substr($desde, 11) === '00:00:00' && $hasta === self::finDeSuNoche(substr($desde, 0, 10)),
                // todavía no termina: lo que se registre hasta «hasta» tampoco cuenta
                'en_curso' => $hasta > date('Y-m-d H:i:s', ControlAccesos::ahora()),
                'motivo' => (string)$o['motivo'], 'por' => (string)$o['usuario_nombre'], 'creado' => (string)$o['creado'],
                'quitado_por' => (string)$o['quitado_por'], 'quitado' => (string)($o['quitado'] ?? '')];
    }

    /**
     * Omitir un día (o unas horas de ese día). Con «aplicar» falso sólo dice cuánto se dejaría de
     * contar. Hoy se omite hasta ahora: lo que se registre después sí cuenta. Días que no han
     * pasado no se omiten. Con «noche» (sólo el día completo y sólo en la planta con la regla
     * omitirTurnoNoche: CDU) se omite hasta que termina su turno de noche, las 06:29:59 del día siguiente,
     * aunque esa hora no haya llegado: lo que se registre hasta entonces tampoco cuenta (así el turno del
     * día siguiente empieza limpio).
     */
    public function omitir(array $p, array $usr): array {
        if ($e = self::soloAdmin($usr)) return $e;
        self::asegurar($this->pdo);
        $fecha = (string)($p['fecha'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha) || !checkdate((int)substr($fecha, 5, 2), (int)substr($fecha, 8, 2), (int)substr($fecha, 0, 4)))
            return ['status' => 'error', 'message' => 'Elige el día.'];
        $hoy = date('Y-m-d', ControlAccesos::ahora());
        if ($fecha > $hoy) return ['status' => 'error', 'message' => 'Ese día todavía no pasa: sólo se omiten días con registros.'];
        $hd = (string)($p['desde'] ?? '');
        $hh = (string)($p['hasta'] ?? '');
        $noche = !empty($p['noche']);
        if ($noche && !self::conTurnoNoche())
            return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' se omite el día completo (de hoy, hasta ahora) o unas horas.'];
        if ($noche && ($hd !== '' || $hh !== '')) return ['status' => 'error', 'message' => 'El turno de noche se omite con el día completo, no con unas horas.'];
        $hora = fn($h) => preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $h);
        if (($hd !== '' && !$hora($hd)) || ($hh !== '' && !$hora($hh))) return ['status' => 'error', 'message' => 'Revisa las horas (por ejemplo 08:00).'];
        $desde = $fecha . ' ' . ($hd !== '' ? $hd . ':00' : '00:00:00');
        $hasta = $noche ? self::finDeSuNoche($fecha) : $fecha . ' ' . ($hh !== '' ? $hh . ':59' : '23:59:59');
        $hastaAhora = false;
        $ya = date('Y-m-d H:i:s', ControlAccesos::ahora());
        if (!$noche && $fecha === $hoy && $hasta > $ya) { $hasta = $ya; $hastaAhora = true; }   // sólo lo que ya pasó
        if ($desde >= $hasta) return ['status' => 'error', 'message' => 'La hora de inicio debe ser antes que la de fin.'];
        foreach (self::rangos($this->pdo) as [$a, $b])
            if ($a <= $desde && $b >= $hasta) return ['status' => 'error', 'message' => 'Ese periodo ya está omitido.'];

        $cuenta = $this->contar($desde, $hasta);
        $base = ['desde' => $desde, 'hasta' => $hasta, 'hasta_ahora' => $hastaAhora, 'noche' => $noche, 'en_curso' => $hasta > $ya] + $cuenta;
        if ($cuenta['entradas'] + $cuenta['salidas'] + $cuenta['incidencias'] + $cuenta['temporales'] + ($cuenta['fotos'] ?? 0) === 0)
            return ['status' => 'error', 'message' => 'En ese periodo no hay registros: no hay nada que omitir.'] + $base;
        if (empty($p['aplicar'])) return ['status' => 'success', 'revision' => true] + $base;

        $motivo = trim((string)preg_replace('/\s+/u', ' ', (string)($p['motivo'] ?? '')));
        $motivo = mb_substr($motivo !== '' ? $motivo : 'Pruebas', 0, 150);
        $this->pdo->prepare("INSERT INTO accesos_omitidos (desde, hasta, motivo, usuario, usuario_nombre, creado) VALUES (?, ?, ?, ?, ?, ?)")
            ->execute([$desde, $hasta, $motivo, (string)$usr['usuario'], (string)($usr['nombre'] ?? ''), date('Y-m-d H:i:s')]);
        unset(self::$rangos[spl_object_id($this->pdo)]);
        $n = $cuenta['entradas'] + $cuenta['salidas'];
        $partes = [];
        if ($n || !$cuenta['incidencias'] && !$cuenta['temporales']) $partes[] = $n . ' registro' . ($n === 1 ? '' : 's');
        if ($cuenta['incidencias']) $partes[] = $cuenta['incidencias'] . ' incidencia' . ($cuenta['incidencias'] === 1 ? '' : 's');
        if ($cuenta['temporales']) $partes[] = $cuenta['temporales'] . ' movimiento' . ($cuenta['temporales'] === 1 ? '' : 's') . ' con credencial temporal';
        $ult = array_pop($partes);
        $total = $n + $cuenta['incidencias'] + $cuenta['temporales'];
        $msg = 'Listo: ' . ($partes ? implode(', ', $partes) . ' y ' : '') . $ult
             . ' ya no cuenta' . ($total === 1 ? '' : 'n') . ' en el tablero, los turnos, el PDF ni En planta.'
             . ($n ? ' Tampoco como día trabajado del personal de AVBA (Asistencia y Pagos): si sí trabajaron, márcalos en Pase de lista.' : '');
        if ($f = (int)($cuenta['fotos'] ?? 0))
            $msg .= $f === 1 ? ' La fotografía de la persona que se tomó en ese periodo ya no se enseña: la caseta le tomará otra la próxima vez que pase.'
                             : ' Las ' . $f . ' fotografías de personas que se tomaron en ese periodo ya no se enseñan: la caseta les tomará otra la próxima vez que pasen.';
        if ($hasta > $ya) $msg .= ' Lo que se registre hasta el ' . self::cuandoTxt($hasta) . ' tampoco contará.';
        return ['status' => 'success', 'id' => (int)$this->pdo->lastInsertId(), 'message' => $msg] + $base;
    }

    /** «2026-12-06 06:29:59» → «06/12 a las 06:30» (el fin de un periodo, para los mensajes) */
    private static function cuandoTxt(string $t): string {
        $x = strtotime($t) + (substr($t, 17, 2) === '59' ? 1 : 0);
        return date('d/m', $x) . ' a las ' . date('H:i', $x);
    }

    /** Volver a contar un periodo omitido (queda en el historial). */
    public function quitar(array $p, array $usr): array {
        if ($e = self::soloAdmin($usr)) return $e;
        self::asegurar($this->pdo);
        $st = $this->pdo->prepare("UPDATE accesos_omitidos SET activo = 0, quitado_por = ?, quitado = ? WHERE id = ? AND activo = 1");
        $st->execute([(string)($usr['nombre'] ?? $usr['usuario']), date('Y-m-d H:i:s'), (int)($p['id'] ?? 0)]);
        if (!$st->rowCount()) return ['status' => 'error', 'message' => 'Ese periodo ya no está omitido.'];
        unset(self::$rangos[spl_object_id($this->pdo)]);
        $msg = 'Listo: esos registros vuelven a contar.';
        // Las fotografías de ese periodo que vuelven a enseñarse: las que siguen vigentes (a quien ya se le tomó otra, se
        // queda la nueva) y que no cubre otro periodo omitido
        if (self::conFotos()) {
            Personas::asegurar($this->pdo);
            $st = $this->pdo->prepare(
                "SELECT COUNT(*) FROM personal_fotos f JOIN accesos_omitidos o ON o.id = ?
                  WHERE f.vigente = 1 AND f.tomada BETWEEN o.desde AND o.hasta AND " . self::fuera($this->pdo, 'f.tomada'));
            $st->execute([(int)($p['id'] ?? 0)]);
            if ($f = (int)$st->fetchColumn())
                $msg .= $f === 1 ? ' La fotografía de la persona que se tomó en ese periodo se vuelve a enseñar.'
                                 : ' Las ' . $f . ' fotografías de personas que se tomaron en ese periodo se vuelven a enseñar.';
        }
        return ['status' => 'success', 'message' => $msg];
    }
}
