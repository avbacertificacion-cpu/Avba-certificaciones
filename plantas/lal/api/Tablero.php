<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — Tablero (perfil del cliente)

   Lo que pasó en la planta en un periodo (desde / hasta, hasta 3 meses):
   cuántos entraron y salieron, cuántas personas distintas, cuánta gente
   hubo dentro a lo largo del tiempo, cuánto tiempo se quedan, quiénes
   acumulan más horas, las incidencias y quién está dentro ahora.

     TABLERO        los datos para las gráficas de tablero.html
     TABLERO_EXCEL  el mismo periodo en un Excel (.xlsx) con todo el detalle
     TABLERO_PDF    un reporte en PDF con las gráficas (las manda la pantalla)
     TABLERO_INC_PDF  un PDF sólo de las incidencias del periodo (pdfIncidencias)

   Lo ven el cliente (perfil CLIENTE, sólo esto), el administrador de la
   planta y Administración AVBA. Los archivos se guardan en
   uploads/accesos/reportes/ (protegida) y se bajan con descargar.php.

   El personal de AVBA (perfil AVBA) ve lo mismo, pero SÓLO de la gente de
   AVBA (soloPersonal: Asistencia::clavesPersonal): las lecturas, las
   incidencias y todo lo que sale de ellas se filtran aquí, en el servidor,
   y sus reportes se llaman TABLERO_AVBA_… (descargar.php no le da otros).
   Administración lo puede ver igual con personal=avba.

   Cómo se cuenta:
     · Entradas y salidas: cada lectura del periodo (también las de sólo foto).
     · Personas: IDs distintos (sin ceros a la izquierda: 00287 = 287).
     · Visitas: la entrada de una persona junta con su salida siguiente
       (ControlAccesos::emparejar). Una visita de más de 24 h no cuenta en
       los tiempos (es una salida que no se registró).
     · Personas dentro: cada entrada cuenta hasta su salida; si no hay
       salida, hasta ahora o hasta el reinicio de las 06:30 (como «En planta»).
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/lib/xlsx.php';
require_once __DIR__ . '/Asistencia.php';

class Tablero {
    private PDO $pdo;

    /** Periodo más largo que se puede pedir (unos 3 meses). */
    public const DIAS_MAX = 93;
    /** Una visita más larga que esto no cuenta en los tiempos (salida no registrada). */
    public const MAX_MIN_VISITA = 24 * 60;
    /** Rangos del tiempo dentro por visita, en minutos (los turnos de la planta son de 12 h). */
    public const PERMANENCIA = [
        [0, 480, 'Menos de 8 h'], [480, 660, '8 a 11 h'], [660, 780, '11 a 13 h'],
        [780, 900, '13 a 15 h'], [900, self::MAX_MIN_VISITA, 'Más de 15 h'],
    ];
    /** Hasta cuántos días se muestra la gente dentro hora por hora (más: el máximo de cada día). */
    public const DIAS_POR_HORA = 7;
    /** Movimientos que caben en el PDF; con más, el detalle va sólo en el Excel. */
    public const MOVS_PDF = 400;
    /** Las observaciones que van en la tabla del PDF (las más recientes; todas van en el Excel). */
    public const OBS_PDF = 300;
    /** El PDF de incidencias: cuántas van en su lista (las más recientes; todas van en el Excel) y cuántas fotos de evidencia. */
    public const INC_PDF = 2000;
    public const INC_PDF_FOTOS = 300;
    private const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    /** Cliente, administrador de la planta, Administración AVBA y el personal de AVBA (sólo su gente); el guardia no. */
    public static function puede(?array $usr): bool {
        return in_array((string)($usr['rol'] ?? ''), ['ADMIN', 'PLANTA', 'CLIENTE', 'AVBA'], true);
    }

    /** Los reportes del personal de AVBA (descargar.php sólo le da éstos). */
    public const PREFIJO_PERSONAL = 'TABLERO_AVBA_';
    /** Lo que el personal de AVBA ve en la pantalla, a lo más (con más, todo viene en el Excel). */
    public const MOVS_PANTALLA = 3000;

    /** ¿Sólo la gente de AVBA? Siempre para el perfil AVBA; Administración AVBA, si lo pide (personal=avba). */
    public static function soloPersonal(?array $usr, array $p): bool {
        $rol = (string)($usr['rol'] ?? '');
        return $rol === 'AVBA' || ($rol === 'ADMIN' && strtolower(trim((string)($p['personal'] ?? ''))) === 'avba');
    }

    /**
     * El periodo pedido: desde y hasta (YYYY-MM-DD), por omisión los últimos 7 días.
     * Con horario (turno de día, de noche u otro: ver horario()), las horas se repiten cada día del periodo.
     * @return array{0:string,1:string,2:string,3:string,4:?array}|string  el periodo o el mensaje de error
     */
    public static function periodo(array $p) {
        $hoy = date('Y-m-d', ControlAccesos::ahora());
        // Una sesión trae sus fechas (las del inicio y el fin)
        if (isset($p['sesion_desde']) || isset($p['sesion_hasta'])) {
            $ses = self::sesion($p);
            if (is_string($ses)) return $ses;
            return [date('Y-m-d', $ses['s']), date('Y-m-d', $ses['e'] - 1), '00:00', '23:59', $ses];
        }
        $valida = function ($f): bool {
            return is_string($f) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $f, $m) && checkdate((int)$m[2], (int)$m[3], (int)$m[1]);
        };
        $hasta = $valida($p['hasta'] ?? null) ? (string)$p['hasta'] : $hoy;
        $desde = $valida($p['desde'] ?? null) ? (string)$p['desde'] : self::masDias($hasta, -6);
        if ($desde > $hasta) [$desde, $hasta] = [$hasta, $desde];
        if ($hasta > $hoy) $hasta = $hoy;
        if ($desde > $hasta) $desde = $hasta;
        if (self::diasEntre($desde, $hasta) + 1 > self::DIAS_MAX) {
            return 'El periodo puede ser de hasta ' . self::DIAS_MAX . ' días (unos 3 meses). Para más tiempo, descarga un Excel por cada periodo.';
        }
        // Horario de cada día (turno de día, de noche u otro): el de noche termina al día siguiente
        $horario = self::horario($p);
        if (is_string($horario)) return $horario;
        if ($horario) {
            $v = self::ventanas($desde, $desde, $horario)[0];
            if ($v['s'] > ControlAccesos::ahora()) {                          // sólo pasa si el periodo es hoy
                return ($horario['tipo'] === 'otro' ? 'El horario de hoy empieza' : 'El ' . mb_strtolower(self::nombreHorario($horario)) . ' de hoy empieza')
                     . ' a las ' . self::entran($horario)[0] . ': todavía no hay datos.'
                     . ($horario['tipo'] === 'noche' ? ' La noche pasada es la de «Ayer» (empezó ayer a las ' . self::entran($horario)[0] . ').'
                        : ($horario['tipo'] === 'dia' ? ' Para ver el de ayer, elige «Ayer».' : ''));
            }
            return [$desde, $hasta, '00:00', '23:59', $horario];
        }
        // Horas (opcional): desde las hora_desde del primer día hasta las hora_hasta del último (el corte del
        // turno: de las 06:30 a la hora en que se pide el reporte)
        $hora = fn($h, string $omision): string => is_string($h) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $h) ? $h : $omision;
        $hIni = $hora($p['hora_desde'] ?? null, '00:00');
        $hFin = $hora($p['hora_hasta'] ?? null, '23:59');
        if ($desde === $hasta && $hFin <= $hIni) return 'La hora final debe ser después de la hora inicial.';
        if (strtotime($desde . ' ' . $hIni . ':00') > ControlAccesos::ahora()) return 'El periodo empieza a las ' . $hIni . ': todavía no hay datos.';
        return [$desde, $hasta, $hIni, $hFin, null];
    }

    /**
     * El horario pedido para cada día del periodo (horario = dia | noche | otro; con «otro», horario_de y horario_a):
     * el turno de día (07:00 a 19:00), el de noche (19:00 a 07:00 del día siguiente: la noche cuenta en el día en
     * que empieza) u otro. Sin horario (o «todo»), el día completo: null. Los turnos se cuentan por entrada, y la gente
     * empieza a llegar media hora antes (ControlAccesos::MARGEN_ENTRADA): el de día es de quien entró de 06:30 a 18:30
     * (entra_de y entra_a) y el de noche, de quien entró de 18:30 a 06:30.
     * @return array{tipo:string,de:string,a:string,cruza:bool,entra_de?:string,entra_a?:string}|string|null  el horario, el mensaje de error o null
     */
    public static function horario(array $p) {
        // Sesión: un inicio y un fin con fecha y hora (la elige Administración, p. ej. para compartir el reporte con la planta)
        if (isset($p['sesion_desde']) || isset($p['sesion_hasta'])) return self::sesion($p);
        $tipo = strtolower(trim((string)($p['horario'] ?? '')));
        if ($tipo === '' || $tipo === 'todo') return null;
        $dia = ControlAccesos::hora(ControlAccesos::CAMBIO_DIA);
        $noche = ControlAccesos::hora(ControlAccesos::CAMBIO_NOCHE);
        if ($tipo === 'dia') { $de = $dia; $a = $noche; }
        elseif ($tipo === 'noche') { $de = $noche; $a = $dia; }
        elseif ($tipo === 'otro') {
            $de = trim((string)($p['horario_de'] ?? ''));
            $a = trim((string)($p['horario_a'] ?? ''));
            $hh = fn(string $h): bool => (bool)preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $h);
            if (!$hh($de) || !$hh($a)) return 'Escribe la hora de inicio y la de fin del horario (por ejemplo, de las 22:00 a las 06:00).';
            if ($de === $a) return 'La hora de inicio y la de fin del horario son la misma: elige otra.';
            if ($de === $dia && $a === $noche) $tipo = 'dia';                // son los turnos de la planta
            elseif ($de === $noche && $a === $dia) $tipo = 'noche';
        } else {
            return 'Horario no válido: elige todo el día, el turno de día, el de noche u otro horario.';
        }
        return ['tipo' => $tipo, 'de' => $de, 'a' => $a, 'cruza' => $a < $de] + ($tipo === 'otro' ? [] : self::turnosPlanta()[$tipo]);
    }
    /** De qué hora a qué hora entra la gente de ese horario: [de, a]. En los turnos de la planta, media hora antes. */
    private static function entran(array $h): array { return [$h['entra_de'] ?? $h['de'], $h['entra_a'] ?? $h['a']]; }

    /**
     * Una sesión: de «sesion_desde» a «sesion_hasta» (AAAA-MM-DD HH:MM; también con «T» en medio), un solo tramo. Igual que
     * los turnos, cuenta POR ENTRADA: la gente que entró entre el inicio y el fin, con su salida aunque sea después.
     * @return array{tipo:string,de:string,a:string,cruza:bool,s:int,e:int}|string  la sesión o el mensaje de error
     */
    public static function sesion(array $p) {
        $leer = function ($v): ?int {
            $v = str_replace('T', ' ', trim((string)$v));
            if (!preg_match('/^(\d{4})-(\d{2})-(\d{2}) ([01]\d|2[0-3]):([0-5]\d)$/', $v, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) return null;
            $t = strtotime($v . ':00');
            return $t === false ? null : $t;
        };
        $s = $leer($p['sesion_desde'] ?? '');
        $e = $leer($p['sesion_hasta'] ?? '');
        if ($s === null || $e === null) return 'Escribe la fecha y la hora de inicio y de fin de la sesión (por ejemplo, del 29/11 a las 18:30 al 30/11 a las 06:30).';
        if ($e <= $s) return 'La fecha y la hora de fin deben ser después del inicio de la sesión.';
        if ($s > ControlAccesos::ahora()) return 'La sesión empieza el ' . self::fechaHora(date('Y-m-d H:i:s', $s)) . ': todavía no hay datos.';
        if ($e - $s > self::DIAS_MAX * 86400) return 'La sesión puede ser de hasta ' . self::DIAS_MAX . ' días (unos 3 meses). Para más tiempo, descarga un reporte por cada parte.';
        return ['tipo' => 'sesion', 'de' => date('H:i', $s), 'a' => date('H:i', $e), 'cruza' => date('Y-m-d', $s) !== date('Y-m-d', $e - 1), 's' => $s, 'e' => $e,
                'inicio' => date('Y-m-d H:i', $s), 'fin' => date('Y-m-d H:i', $e)];      // (la pantalla las vuelve a pedir así para las descargas)
    }

    /**
     * El tramo de cada día del periodo con su horario: inicio s y fin e (sin incluir: [s, e)) y la fecha a la que
     * cuenta (la del día en que empieza; si cruza la medianoche, termina al día siguiente).
     * @return array<int,array{fecha:string,s:int,e:int}>
     */
    public static function ventanas(string $desde, string $hasta, array $h): array {
        if ($h['tipo'] === 'sesion') return [['fecha' => date('Y-m-d', $h['s']), 's' => $h['s'], 'e' => $h['e']]];   // un solo tramo
        $out = [];
        [$de, $a] = self::entran($h);
        for ($d = $desde; $d <= $hasta; $d = self::masDias($d, 1)) {
            $out[] = ['fecha' => $d, 's' => strtotime($d . ' ' . $de . ':00'),
                      'e' => strtotime(($h['cruza'] ? self::masDias($d, 1) : $d) . ' ' . $a . ':00')];
        }
        return $out;
    }

    /** Los turnos de la planta (para la pantalla): el de día y el de noche, con sus horas y desde cuándo y hasta cuándo entra su gente. */
    public static function turnosPlanta(): array {
        $dia = ControlAccesos::hora(ControlAccesos::CAMBIO_DIA);
        $noche = ControlAccesos::hora(ControlAccesos::CAMBIO_NOCHE);
        $eDia = ControlAccesos::hora(ControlAccesos::CAMBIO_DIA - ControlAccesos::MARGEN_ENTRADA);
        $eNoche = ControlAccesos::hora(ControlAccesos::CAMBIO_NOCHE - ControlAccesos::MARGEN_ENTRADA);
        return ['dia' => ['de' => $dia, 'a' => $noche, 'entra_de' => $eDia, 'entra_a' => $eNoche],
                'noche' => ['de' => $noche, 'a' => $dia, 'entra_de' => $eNoche, 'entra_a' => $eDia]];
    }
    /** «Turno de día», «Turno de noche» u «Horario de 22:00 a 06:00». */
    public static function nombreHorario(array $h): string {
        if ($h['tipo'] === 'sesion') return 'Sesión';
        if ($h['tipo'] === 'dia') return 'Turno de día';
        if ($h['tipo'] === 'noche') return 'Turno de noche';
        return 'Horario de ' . $h['de'] . ' a ' . $h['a'];
    }
    /** «de las 19:00 a las 07:00 del día siguiente (cuenta a quien entró desde las 18:30)» */
    public static function horasHorario(array $h): string {
        if ($h['tipo'] === 'sesion') return 'del ' . self::fechaHora(date('Y-m-d H:i:s', $h['s'])) . ' al ' . self::fechaHora(date('Y-m-d H:i:s', $h['e']));
        return 'de las ' . $h['de'] . ' a las ' . $h['a'] . ($h['cruza'] ? ' del día siguiente' : '')
             . (self::entran($h)[0] !== $h['de'] ? ' (cuenta a quien entró desde las ' . self::entran($h)[0] . ')' : '');
    }
    public static function masDias(string $f, int $n): string { return date('Y-m-d', strtotime($f . ' 12:00:00 ' . ($n >= 0 ? '+' : '') . $n . ' days')); }
    public static function diasEntre(string $a, string $b): int { return (int)round((strtotime($b . ' 12:00:00') - strtotime($a . ' 12:00:00')) / 86400); }

    /* ── Cálculo ─────────────────────────────────────────────────────────── */

    /**
     * Todo lo del periodo, con el detalle (movimientos y personas) para el Excel y el PDF.
     * El periodo es uno o varios TRAMOS: sin horario, uno solo (de las hIni del primer día a las hFin del último);
     * con horario, uno por día (p. ej. cada noche de 18:30 a 06:30 del día siguiente), y lo de cada tramo cuenta
     * en el día en que empieza. Cada tramo tiene su cuadre; las cifras del periodo son las de todos sus tramos.
     */
    private function calcular(string $desde, string $hasta, array $usr, string $hIni = '00:00', string $hFin = '23:59', ?array $horario = null, bool $soloPersonal = false): array {
        ControlAccesos::asegurarTabla($this->pdo);
        ControlAccesos::asegurarIncidencias($this->pdo);
        $ahora = ControlAccesos::ahora();
        // Sólo el personal de AVBA: sus credenciales (lo que no trae ID no es de nadie)
        $solo = $soloPersonal ? Asistencia::clavesPersonal($this->pdo) : null;
        $deSuGente = fn(string $codigo): bool => $solo === null || ($codigo !== '' && isset($solo[ControlAccesos::claveId($codigo)]));
        // Cada tramo: [s, fin] (los dos incluidos), su corte (el fin, o ahora si todavía no termina) para calcular y
        // la hora que se muestra (con horario, la de fin del turno: 06:30, aunque se calcula al segundo anterior,
        // antes del reinicio de las 06:30) y la fecha a la que cuenta (sin horario, la de cada lectura).
        $tramos = [];
        if ($horario) {
            foreach (self::ventanas($desde, $hasta, $horario) as $v) {
                if ($v['s'] > $ahora) continue;                                // todavía no empieza
                $tramos[] = ['fecha' => $v['fecha'], 's' => $v['s'], 'fin' => $v['e'] - 1, 'corte' => min($v['e'] - 1, $ahora),
                             'muestra' => min($v['e'], $ahora), 'e' => $v['e']];
            }
        }
        if (!$tramos) {
            $s = strtotime($desde . ' ' . $hIni . ':00');
            $f0 = strtotime($hasta . ' ' . $hFin . ($hFin === '23:59' ? ':59' : ':00'));
            if ($horario) { $v = self::ventanas($desde, $desde, $horario)[0]; $s = $v['s']; $f0 = $v['e'] - 1; }   // (periodo() no lo deja pasar)
            $tramos[] = ['fecha' => $horario ? $desde : null, 's' => $s, 'fin' => $f0, 'corte' => max($s, min($f0, $ahora)),
                         'muestra' => max($s, min($horario ? $f0 + 1 : $f0, $ahora)), 'e' => $f0 + 1];
        }
        $ultimo = $tramos[count($tramos) - 1];
        $tIni = $tramos[0]['s'];
        $tFin = $ultimo['fin'];
        $ini = date('Y-m-d H:i:s', $tIni);
        $fin = date('Y-m-d H:i:s', $tFin);
        $corte = $ultimo['corte'];                                         // el momento del reporte: el fin, o ahora
        // Con margen a los lados, para juntar entradas y salidas que cruzan el principio o el fin; hacia atrás,
        // hasta el reinicio de las 06:30 anterior (y 16 h más), para saber quién estaba dentro al empezar
        $margen = ControlAccesos::HORAS_JORNADA_MAX * 3600;
        $atras = max($margen, ControlAccesos::HORAS_EN_PLANTA * 3600);
        $a = date('Y-m-d H:i:s', $tIni - $atras);
        $b = date('Y-m-d H:i:s', $tFin + $margen);
        $cols = ControlAccesos::conTarjeta($this->pdo) ? 'nombre, codigo, origen' : "'' AS nombre, '' AS codigo, 'foto' AS origen";
        $st = $this->pdo->prepare(
            "SELECT id, tipo, capturado, turno, lugar, $cols, (foto <> '') AS con_foto
               FROM accesos_registros
              WHERE fecha BETWEEN ? AND ? AND capturado BETWEEN ? AND ? AND " . Omitidos::fuera($this->pdo) . "
              ORDER BY capturado, id");
        $st->execute([substr($a, 0, 10), substr($b, 0, 10), $a, $b]);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        if ($solo !== null) $filas = array_filter($filas, fn($f) => $deSuGente((string)$f['codigo']));
        $filas = array_values(Personal::conNombresDeBase($this->pdo, array_values($filas)));   // el nombre de la base, por ID (no el que leyó la cámara)
        foreach ($filas as &$f) $f['_t'] = strtotime((string)$f['capturado']);   // la hora de cada lectura, una sola vez
        unset($f);
        // Con horario o sesión se cuenta POR ENTRADA: cada salida va con su entrada, al turno en que entró, aunque sea después
        // del fin. Así el reporte de la noche es de la gente que entró de noche y el del día, de la que entró de día.
        $porEntrada = $horario !== null;
        $ultimaDe = $porEntrada ? self::referencias($filas) : [];

        // ¿En qué tramo cae este momento? (el índice, o null si no cae en ninguno) y a qué fecha cuenta
        $nT = count($tramos);
        $tramoDe = function (int $t) use ($tramos, $nT): ?int {
            $lo = 0; $hi = $nT - 1; $r = -1;
            while ($lo <= $hi) { $m = ($lo + $hi) >> 1; if ($tramos[$m]['s'] <= $t) { $r = $m; $lo = $m + 1; } else $hi = $m - 1; }
            return $r >= 0 && $t <= $tramos[$r]['fin'] ? $r : null;
        };
        $fechaDe = fn(int $t, int $i): string => $tramos[$i]['fecha'] ?? date('Y-m-d', $t);

        // Por día (con horario, por turno: el día en que empieza) y por hora
        $dias = [];
        $fechas = [];
        if ($horario) $fechas = array_column($tramos, 'fecha');
        else for ($d = $desde; $d <= $hasta; $d = self::masDias($d, 1)) $fechas[] = $d;
        foreach ($fechas as $d) {
            $dias[$d] = ['fecha' => $d, 'entradas' => 0, 'salidas' => 0, 'personas' => 0, 'ent_dia' => 0, 'ent_noche' => 0,
                         'max_dentro' => 0, 'incidencias' => 0, 'hh_seg' => 0];
        }
        $idsDia = [];
        $porHora = array_fill(0, 24, ['entradas' => 0, 'salidas' => 0]);
        $k = ['entradas' => 0, 'salidas' => 0, 'ent_dia' => 0, 'ent_noche' => 0, 'sin_id' => 0];
        $ids = [];
        // El cuadre de cada tramo y quién está dentro al corte (con la misma regla que «En planta»); las cifras
        // y las gráficas cuentan sólo lo que entra en el cuadre: entradas − salidas cuadran con quién está dentro
        $cuadres = []; $cuenta = []; $dentro = [];
        $primeraDesde = function (int $t) use ($filas): int {                // la primera lectura desde ese momento
            $lo = 0; $hi = count($filas);
            while ($lo < $hi) { $m = ($lo + $hi) >> 1; if ($filas[$m]['_t'] < $t) $lo = $m + 1; else $hi = $m; }
            return $lo;
        };
        $clase = $porEntrada ? ControlAccesos::clasificar($filas) : [];
        foreach ($tramos as $i => $v) {
            if ($porEntrada) {
                // La gente que entró en el tramo, con su salida (aunque sea después); quién de ella sigue dentro ahora
                [$cq, $lista, $cu] = self::cuadreEntrada($filas, $v, $ahora, $clase, $ultimaDe, $nT > 1 ? $primeraDesde($v['s']) : 0);
                $dentro = array_merge($dentro, $lista);
            } else {
                [$cq, $lista, $cu] = self::cuadre($filas, $v['s'], $v['corte'], $nT > 1 ? $primeraDesde($v['s'] - $atras) : 0);
                $cq['corte'] = date('Y-m-d H:i:s', $v['muestra']);
                $dentro = $lista;                                             // quién está dentro: al corte del último
            }
            $cuadres[$i] = $cq;
            $cuenta += $cu;                                                   // cada lectura es de un tramo (el primero que la cuenta)
            if ($horario) {
                $dias[$v['fecha']]['desde'] = date('Y-m-d H:i:s', $v['s']);
                $dias[$v['fecha']]['hasta'] = $porEntrada ? $cq['hasta'] : $cq['corte'];   // el fin del turno (o ahora, si va en curso)
                $dias[$v['fecha']]['cuadre'] = $cq;
            }
        }
        $cuadre = $nT === 1 ? $cuadres[0] : self::sumaCuadres($cuadres);
        foreach ($filas as $f) {
            $i = $tramoDe($porEntrada ? $f['_tr'] : $f['_t']);             // por entrada: la salida, al tramo de su entrada
            if ($i === null) continue;
            $cap = (string)$f['capturado'];
            $d = $fechaDe($f['_t'], $i);
            $q = $cuenta[(int)$f['id']] ?? '';
            $tipo = $q === 'E' ? 'entradas' : ($q === 'S' ? 'salidas' : '');
            if ($tipo !== '') {
                $k[$tipo]++;
                $dias[$d][$tipo]++;
                $porHora[(int)substr($cap, 11, 2)][$tipo]++;
            }
            if ($tipo === 'entradas' && ($f['turno'] === 'D' || $f['turno'] === 'N')) {
                $t = $f['turno'] === 'D' ? 'ent_dia' : 'ent_noche';
                $k[$t]++;
                $dias[$d][$t]++;
            }
            if ((string)$f['codigo'] === '') { $k['sin_id']++; continue; }
            // Por entrada, las personas son las que ENTRARON en el turno (pedido del usuario: «las personas distintas a veces
            // aparecen más de 10 [de las que entraron], cuando eso es imposible»): no cuentan quien sólo tiene una salida de otro
            // turno, una salida sin entrada (la doble lectura, el regreso de la comida sin registrar) ni una entrada repetida
            if ($porEntrada && $q !== 'E') continue;
            $id = ControlAccesos::claveId((string)$f['codigo']);
            $ids[$id] = true;
            $idsDia[$d][$id] = true;
        }
        foreach ($idsDia as $d => $s) $dias[$d]['personas'] = count($s);

        $idsDentro = [];
        foreach ($dentro as $x) $idsDentro[ControlAccesos::claveId((string)$x['id'])] = true;

        // Visitas: la entrada de cada persona con su salida
        $movs = [];
        $personas = [];
        $perm = array_fill(0, count(self::PERMANENCIA), 0);
        $minTotal = 0; $visitas = 0; $sinSalida = 0; $largas = 0;
        foreach (ControlAccesos::emparejar($filas) as $m) {
            $ref = $m['entrada'] !== '' ? $m['entrada'] : $m['salida'];
            $tRef = strtotime($ref);
            $iRef = $tramoDe($tRef);                                          // la visita es del tramo de su entrada (o de su salida, sin entrada)
            if ($iRef === null) continue;
            $clave = ControlAccesos::claveId((string)$m['codigo']);
            $completa = $m['entrada'] !== '' && $m['salida'] !== '' && $m['minutos'] !== null && $m['minutos'] >= 0;
            $valida = $completa && $m['minutos'] <= self::MAX_MIN_VISITA;
            if ($completa && !$valida) $largas++;
            $obs = '';
            if ($m['entrada'] === '') $obs = 'Sin entrada registrada';
            elseif ($m['salida'] === '') $obs = isset($idsDentro[$clave]) && $this->esUltimaEntrada($filas, $clave, $m['entrada']) ? 'Dentro de la planta' : 'Sin salida registrada';
            elseif (!$valida) $obs = 'Más de 24 h: revisar la salida';
            if ($obs === 'Sin salida registrada') $sinSalida++;            // quien sigue dentro no cuenta
            $movs[] = ['id' => $m['codigo'], 'nombre' => $m['nombre'], 'entrada' => $m['entrada'], 'salida' => $m['salida'],
                       'minutos' => $completa ? (int)$m['minutos'] : null, 'observacion' => $obs];
            // Por entrada, «Por persona» es la gente que entró (como «Personas distintas»): una salida sin entrada se queda sólo
            // en los movimientos, para revisarla
            if ($porEntrada && $m['entrada'] === '') continue;
            if (!isset($personas[$clave])) {
                $personas[$clave] = ['id' => $m['codigo'], 'nombre' => $m['nombre'], 'visitas' => 0, 'dias' => [],
                                     'minutos' => 0, 'completas' => 0, 'ultima' => ''];
            }
            $p = &$personas[$clave];
            if ($m['entrada'] !== '') { $p['visitas']++; $p['dias'][$fechaDe($tRef, $iRef)] = true; }
            $p['ultima'] = max($p['ultima'], $m['salida'] !== '' ? $m['salida'] : $m['entrada']);
            if ($valida) {
                $p['minutos'] += (int)$m['minutos']; $p['completas']++;
                $minTotal += (int)$m['minutos']; $visitas++;
                foreach (self::PERMANENCIA as $i => [$de, $a2]) {
                    if ($m['minutos'] >= $de && ($m['minutos'] < $a2 || $i === count(self::PERMANENCIA) - 1)) { $perm[$i]++; break; }
                }
            }
            unset($p);
        }
        // Horas hombre: el tiempo dentro de cada quien en el periodo, hasta el corte (el fin, o ahora). Es el área bajo
        // «personas dentro»: con su salida; quien sigue dentro, hasta el corte; sin salida registrada, hasta el reinicio
        // de las 06:30 o su siguiente entrada (la misma regla que «En planta»).
        // Los periodos omitidos (días u horas de prueba) no suman horas.
        $intervalos = $this->intervalos($filas, $ahora);
        $omitidos = array_map(fn($o) => [strtotime((string)$o[0]), strtotime((string)$o[1]) + 1], Omitidos::rangos($this->pdo));
        $hh = ['S' => 0, 'D' => 0, 'R' => 0]; $hhN = ['S' => 0, 'D' => 0, 'R' => 0]; $hhPor = [];
        // El primer tramo que termina después de ese momento (para recorrer sólo los tramos de cada intervalo)
        $tramoDesde = function (int $t) use ($tramos, $nT): int {
            $lo = 0; $hi = $nT;
            while ($lo < $hi) { $m = ($lo + $hi) >> 1; if ($tramos[$m]['fin'] < $t) $lo = $m + 1; else $hi = $m; }
            return $lo;
        };
        foreach ($intervalos as [$a1, $b1, $clave, $como, $codigo, $nombre]) {
            // Quien seguía dentro al corte (en un periodo pasado, aunque haya salido después) cuenta como «dentro»
            $grupo = $como === 'D' || $b1 > $corte ? 'D' : $como;
            $suma = 0;
            if ($porEntrada) {
                // Por entrada: todo su tiempo dentro (hasta su salida, aunque sea después del fin; quien sigue dentro, hasta
                // ahora), en el tramo en que entró. Quien entró fuera de los tramos no es de este reporte.
                $j = $tramoDe($a1);
                if ($j === null) continue;
                $grupo = $como;
                foreach (self::sinOmitidos($a1, min($b1, $ahora), $omitidos) as [$x1, $y1]) $suma += $y1 - $x1;
                $dias[$tramos[$j]['fecha']]['hh_seg'] += $suma;
            }
            for ($j = $porEntrada ? $nT : $tramoDesde($a1); $j < $nT && $tramos[$j]['s'] < $b1; $j++) {   // (por entrada ya se sumó)
                $v = $tramos[$j];
                // Sin horario, hasta el corte (como siempre); con horario, hasta el fin del turno (o ahora)
                $hastaV = $v['fecha'] === null ? $v['corte'] : $v['muestra'];
                foreach (self::sinOmitidos(max($a1, $v['s']), min($b1, $hastaV), $omitidos) as [$x1, $y1]) {
                    $suma += $y1 - $x1;
                    if ($v['fecha'] !== null) { $dias[$v['fecha']]['hh_seg'] += $y1 - $x1; continue; }   // con horario: al día del turno
                    for ($t1 = $x1; $t1 < $y1; ) {                         // en cada día
                        $d1 = date('Y-m-d', $t1);
                        $fin1 = min($y1, strtotime($d1 . ' 00:00:00 +1 day'));
                        if (isset($dias[$d1])) $dias[$d1]['hh_seg'] += $fin1 - $t1;
                        $t1 = $fin1;
                    }
                }
            }
            if ($suma <= 0) continue;
            $hh[$grupo] += $suma; $hhN[$grupo]++;
            $hhPor[$clave] = ($hhPor[$clave] ?? 0) + $suma;
            if (!isset($personas[$clave])) {                               // entró antes del periodo
                $personas[$clave] = ['id' => $codigo, 'nombre' => $nombre, 'visitas' => 0, 'dias' => [], 'minutos' => 0, 'completas' => 0, 'ultima' => ''];
            }
        }
        foreach ($personas as $clave => &$p) {
            $p['dias'] = count($p['dias']);
            $p['horas_hombre_min'] = (int)round(($hhPor[$clave] ?? 0) / 60);
        }
        unset($p);
        foreach ($dias as &$d1) { $d1['horas_hombre_min'] = (int)round($d1['hh_seg'] / 60); unset($d1['hh_seg']); }
        unset($d1);
        $personas = array_values($personas);
        usort($personas, fn($x, $y) => [$y['horas_hombre_min'], $y['minutos'], $y['visitas'], $x['nombre']] <=> [$x['horas_hombre_min'], $x['minutos'], $x['visitas'], $y['nombre']]);

        // Gente dentro a lo largo del periodo (con horario, sólo en las horas de cada turno). Cada tramo se ve
        // hasta su fin o hasta ahora.
        $visto = array_map(fn($v) => [$v['s'], min($v['fin'] + 1, $ahora)], $tramos);
        // El máximo de cada día: sin horario, de cada día del calendario (desde el inicio del periodo); con horario, de cada turno
        $porDia = [];
        if ($horario) {
            foreach ($tramos as $j => $v) if ($visto[$j][1] > $visto[$j][0]) $porDia[$v['fecha']] = $visto[$j];
        } else {
            $tHasta = $visto[0][1];
            foreach (array_keys($dias) as $d) {
                $x = max(strtotime($d . ' 00:00:00'), $tIni);
                $y = min(strtotime(self::masDias($d, 1) . ' 00:00:00'), $tHasta);
                if ($y > $x) $porDia[$d] = [$x, $y];
            }
        }
        // Por entrada: sólo la gente del reporte (la que entró en sus tramos; no quien se quedó del turno anterior)
        $deLaGente = $porEntrada ? array_values(array_filter($intervalos, fn($iv) => $tramoDe($iv[0]) !== null)) : $intervalos;
        $maxDia = self::maximos($deLaGente, array_values($porDia));
        $i = 0;
        foreach (array_keys($porDia) as $d) { $dias[$d]['max_dentro'] = $maxDia[$i] ?? 0; $i++; }
        $nDias = count($dias);
        if ($nDias <= self::DIAS_POR_HORA) {
            // Hora por hora (en las horas del reloj: el tramo de las 06:30 a las 07:00 es el de las 06:00)
            $horas = []; $deTramo = [];
            foreach ($visto as $j => [$x, $y]) {
                for ($t = $x; $t < $y; $t = $sig) {
                    $sig = min(strtotime(date('Y-m-d H:00:00', $t)) + 3600, $y);
                    $horas[] = [$t, $sig]; $deTramo[] = $j;
                }
            }
            $max = self::maximos($deLaGente, $horas);
            $ocupacion = ['nivel' => 'hora', 'puntos' => array_map(fn($h, $n, $j) => ['t' => date('Y-m-d H:00', $h[0]), 'n' => $n] + ($horario ? ['v' => $j] : []),
                                                                   $horas, $max, $deTramo)];
        } else {
            $ocupacion = ['nivel' => 'dia', 'puntos' => array_values(array_map(fn($d) => ['t' => $d, 'n' => $dias[$d]['max_dentro']], array_keys($porDia)))];
        }

        // Incidencias del periodo (la fecha guardada es la del día en que se reportó: la noche llega al día siguiente)
        $st = $this->pdo->prepare(
            "SELECT id, tipo, detalle, capturado, codigo, nombre, usuario_nombre, origen, turno, (foto <> '') AS con_foto
               FROM accesos_incidencias
              WHERE fecha BETWEEN ? AND ? AND capturado BETWEEN ? AND ? AND " . Omitidos::fuera($this->pdo) . "
              ORDER BY capturado DESC, id DESC");
        $st->execute([substr($ini, 0, 10), substr($fin, 0, 10), $ini, $fin]);
        $incidencias = [];
        $porTipo = array_fill_keys(array_keys(ControlAccesos::INCIDENCIAS), 0);
        $nombreTipo = array_combine(array_keys(ControlAccesos::INCIDENCIAS), array_values(ControlAccesos::INCIDENCIAS));
        foreach (Personal::conNombresDeBase($this->pdo, array_values(array_filter($st->fetchAll(PDO::FETCH_ASSOC), fn($f) => $deSuGente((string)$f['codigo'])))) as $f) {
            $tI = strtotime((string)$f['capturado']);
            $iI = $tramoDe($tI);
            if ($iI === null) continue;                                       // con horario: fuera de las horas del turno
            // Las del supervisor (CDU; api/IncidenciasSupervisor.php) van con su propio tipo («Mal uso del EPP»…), después de los de
            // la caseta y sólo si hay; un tipo desconocido cuenta como «Otro»
            $sup = (string)($f['origen'] ?? '') === IncidenciasSupervisor::ORIGEN;
            $tipo = isset(ControlAccesos::INCIDENCIAS[$f['tipo']]) || IncidenciasSupervisor::esSuya((string)$f['tipo']) || $f['tipo'] === ControlAccesos::INC_RUTA || $f['tipo'] === ControlAccesos::INC_DENEGADO
                 || $f['tipo'] === Descansos::INC ? (string)$f['tipo'] : 'OTRO';
            if (!isset($nombreTipo[$tipo])) $nombreTipo[$tipo] = ControlAccesos::nombreIncidencia($tipo);
            $porTipo[$tipo] = ($porTipo[$tipo] ?? 0) + 1;
            $d = $fechaDe($tI, $iI);
            if (isset($dias[$d])) $dias[$d]['incidencias']++;
            $incidencias[] = ['capturado' => (string)$f['capturado'], 'tipo' => $tipo, 'nombre_tipo' => $nombreTipo[$tipo],
                              'id' => (string)$f['codigo'], 'nombre' => (string)$f['nombre'], 'detalle' => (string)$f['detalle'],
                              'leido' => !empty($f['nombre_de_lectura']),      // el nombre es sólo lo que leyó la cámara (no lo escribió el guardia)
                              'reporto' => (string)$f['usuario_nombre'] . ($sup ? ' (supervisor)' : ''),
                              // Para el PDF de incidencias (pdfIncidencias): su renglón, de quién es, su turno y si trae la foto de evidencia del supervisor
                              'iid' => (int)$f['id'], 'sup' => $sup, 'turno' => (string)$f['turno'], 'con_foto' => $sup && !empty($f['con_foto'])];
        }

        // Observaciones del periodo (botón OBSERVACIÓN de la caseta, cuidado 16; pedido del usuario: verlas en el tablero): lo que
        // el guardia le pidió quitarse y guardar a alguien (cadena, reloj, calzado con casquillo…). Como las incidencias: por la hora
        // en que se anotaron (con horario, sólo las de las horas de cada turno), sin los días omitidos y, del personal de AVBA, sólo
        // las de su gente. Son informativas: no cuentan en el cuadre ni en las demás cifras.
        $observaciones = []; $porArticulo = [];
        try {
            Observaciones::asegurar($this->pdo);
            $mapaArt = Observaciones::reglas()['articulos'];
            $st = $this->pdo->prepare(
                "SELECT id, uid, capturado, codigo, nombre, articulos, comentario, usuario, usuario_nombre
                   FROM accesos_observaciones
                  WHERE capturado BETWEEN ? AND ? AND " . Omitidos::fuera($this->pdo) . "
                  ORDER BY capturado DESC, id DESC");
            $st->execute([$ini, $fin]);
            foreach (Personal::conNombresDeBase($this->pdo, array_values(array_filter($st->fetchAll(PDO::FETCH_ASSOC), fn($f) => $deSuGente((string)$f['codigo'])))) as $f) {
                if ($tramoDe(strtotime((string)$f['capturado'])) === null) continue;   // con horario: fuera de las horas del turno
                $arts = Observaciones::claves($f['articulos']);
                foreach ($arts as $a) $porArticulo[$a] = ($porArticulo[$a] ?? 0) + 1;
                $observaciones[] = ['capturado' => (string)$f['capturado'], 'id' => (string)$f['codigo'], 'nombre' => (string)$f['nombre'],
                                    'leido' => !empty($f['nombre_de_lectura']), 'articulos' => $arts,
                                    'que' => Observaciones::textoArticulos($arts, $mapaArt), 'comentario' => (string)$f['comentario'],
                                    'anoto' => (string)($f['usuario_nombre'] ?: $f['usuario'])];
            }
            arsort($porArticulo);
            $porArticulo = array_map(fn($a, $nA) => ['clave' => $a, 'texto' => Observaciones::textoArticulos([$a], $mapaArt), 'n' => $nA], array_keys($porArticulo), $porArticulo);
        } catch (\Throwable $e) {
            error_log('[Tablero] observaciones: ' . $e->getMessage());
            $observaciones = []; $porArticulo = [];
        }

        // La empresa de cada quien y si está en la base del personal (si no está, su nombre es el que leyó la cámara)
        $base = Personal::datosDeBase($this->pdo, array_merge(array_column($personas, 'id'), array_column($movs, 'id'),
                                                              array_column($incidencias, 'id'), array_column($dentro, 'id'), array_column($observaciones, 'id')));
        $conBase = function (array $l) use ($base): array {
            foreach ($l as &$x) {
                $b = $base[ControlAccesos::claveId(Personal::limpiarId($x['id'] ?? ''))] ?? null;
                $x['empresa'] = $b ? trim((string)$b['empresa']) : '';
                $x['en_base'] = $b !== null;
            }
            unset($x);
            return $l;
        };
        $personas = $conBase($personas); $movs = $conBase($movs); $incidencias = $conBase($incidencias); $dentro = $conBase($dentro);
        $observaciones = $conBase($observaciones);
        // Quien no está en la base pero su ID está a un dígito del de una persona de la base con el mismo nombre: ID mal leído
        $personas = Personal::identificarMalLeidos($this->pdo, $personas);
        $movs = Personal::identificarMalLeidos($this->pdo, $movs);
        $dentro = Personal::identificarMalLeidos($this->pdo, $dentro);
        $baseVacia = !$base && !Personal::hayBase($this->pdo);
        // Los que no están en la base, por tipo: IDs más altos que los de la base (personas nuevas), IDs que faltan en el Excel
        // (dentro de sus números) e IDs que no existen (la cámara los leyó mal)
        $maxBase = $baseVacia ? 0 : Personal::maxIdBase($this->pdo);
        $tipos = ['nuevos' => 0, 'huecos' => 0, 'mal' => 0];
        foreach ($personas as $q) {
            if ($q['en_base']) continue;
            $num = ctype_digit((string)$q['id']) ? (int)$q['id'] : -1;
            $tipos[$num > $maxBase && $num <= $maxBase + self::MARGEN_NUEVOS && strlen((string)$q['id']) <= 5 ? 'nuevos' : ($num >= 1 && $num <= $maxBase ? 'huecos' : 'mal')]++;
        }
        $fueraBase = array_sum($tipos);
        $corregidos = count(array_filter($personas, fn($q) => !empty($q['corregido'])));
        // Lectura validada: las lecturas del periodo que se corrigieron al registrar (el ID se leyó mal y la base dijo de
        // quién era) y las que quedaron por revisar (el nombre leído es de otra persona y no se supo de cuál)
        $lecturas = [Personal::R_CORREGIDO => 0, Personal::R_OTRO => 0];
        try {
            Personal::asegurarLecturas($this->pdo);
            $st = $this->pdo->prepare("SELECT resultado, capturado, clave FROM accesos_lecturas WHERE clase = 'R' AND capturado BETWEEN ? AND ? AND resultado IN (?, ?) AND "
                                      . Omitidos::fuera($this->pdo));
            $st->execute([$ini, $fin, Personal::R_CORREGIDO, Personal::R_OTRO]);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $x) {                 // con horario, sólo las de las horas de cada turno
                if ($tramoDe(strtotime((string)$x['capturado'])) !== null && $deSuGente((string)$x['clave'])) $lecturas[(string)$x['resultado']]++;
            }
        } catch (\Throwable $e) {
            error_log('[Tablero] lecturas: ' . $e->getMessage());
        }
        // En la base, el mismo nombre con dos IDs (y los dos en el periodo): ¿una persona con dos credenciales?
        $porNombre = [];
        foreach ($personas as $q) if ($q['en_base'] && empty($q['corregido'])) $porNombre[$q['nombre'] . '|' . $q['empresa']][$q['id']] = true;
        $dobles = array_values(array_map(fn($ids) => implode(' y ', array_keys($ids)), array_filter($porNombre, fn($ids) => count($ids) > 1)));

        // Por hora del día: sin horario, de las 00 a las 23; con horario, sólo sus horas y desde la de inicio
        // (el turno de noche: de las 18 a las 23 y de las 00 a las 06)
        $horasDia = range(0, 23);
        if ($horario) {
            [$hDe, $hA] = self::entran($horario);
            $aMin = (int)substr($hA, 0, 2) * 60 + (int)substr($hA, 3, 2);
            $hUlt = intdiv(($aMin + 1439) % 1440, 60);                       // la hora de su último minuto
            $horasDia = [];
            for ($h = (int)substr($hDe, 0, 2); ; $h = ($h + 1) % 24) { $horasDia[] = $h; if ($h === $hUlt || count($horasDia) >= 24) break; }
            // Por entrada, las salidas pueden ser después del fin (la noche sale a las 07:10): también esas horas
            $mas = []; $hastaMas = 0;
            for ($h = ($hUlt + 1) % 24; count($horasDia) + count($mas) < 24 && !in_array($h, $horasDia, true); $h = ($h + 1) % 24) {
                $mas[] = $h;
                if ($porHora[$h]['entradas'] || $porHora[$h]['salidas']) $hastaMas = count($mas);
            }
            $horasDia = array_merge($horasDia, array_slice($mas, 0, $hastaMas));
        }

        return [
            'desde' => $desde, 'hasta' => $hasta, 'hora_desde' => $hIni, 'hora_hasta' => $hFin, 'corte' => date('Y-m-d H:i:s', $ultimo['muestra']),
            // Con horario: cuál, en cuántos turnos (los que ya empezaron) y si el último todavía no termina
            'horario' => $horario ? $horario + ['nombre' => self::nombreHorario($horario), 'horas' => self::horasHorario($horario)] : null,
            'turnos' => self::turnosPlanta(), 'tramos' => $nT, 'en_curso' => $ahora < $ultimo['fin'],
            // Sólo el personal de AVBA: cuántas credenciales tiene (empresa AVBA en la base o ligadas a un colaborador)
            'solo_personal' => $soloPersonal, 'credenciales_personal' => $solo !== null ? count($solo) : null,
            'dias' => $nDias, 'generado' => date('Y-m-d H:i:s', $ahora), 'cuadre' => $cuadre,
            'horas_limite' => ControlAccesos::HORAS_LIMITE, 'horas_aviso' => ControlAccesos::HORAS_AVISO,
            'kpis' => [
                'dentro' => count($dentro), 'dentro_revisar' => count(array_filter($dentro, fn($x) => $x['revisar'])),
                'dentro_aviso' => count(array_filter($dentro, fn($x) => $x['alerta'] === 'aviso')),
                'dentro_limite' => count(array_filter($dentro, fn($x) => $x['alerta'] === 'limite')),
                'entradas' => $k['entradas'], 'salidas' => $k['salidas'], 'personas' => count($ids),
                'entradas_dia' => $k['ent_dia'], 'entradas_noche' => $k['ent_noche'],
                'visitas' => $visitas, 'minutos' => $minTotal, 'promedio_min' => $visitas ? (int)round($minTotal / $visitas) : 0,
                // Horas hombre hasta el corte; de ellas, las de quienes siguen dentro y las de entradas sin salida registrada
                'horas_hombre_min' => (int)round(array_sum($hh) / 60),
                'hh_dentro_min' => (int)round($hh['D'] / 60), 'hh_dentro_n' => $hhN['D'],
                'hh_sin_salida_min' => (int)round($hh['R'] / 60), 'hh_sin_salida_n' => $hhN['R'],
                // Por entrada, las del cuadre (las cerró el reinicio de las 06:30): así las tarjetas, el Excel y el PDF dicen lo mismo
                'sin_salida' => $porEntrada ? (int)$cuadre['sin_salida'] : $sinSalida, 'largas' => $largas, 'sin_id' => $k['sin_id'],
                'incidencias' => count($incidencias),
                // Observaciones anotadas en la caseta (informativas) y de cuántas personas
                'observaciones' => count($observaciones),
                'observaciones_personas' => count(array_unique(array_map(fn($o) => ControlAccesos::claveId($o['id']), $observaciones))),
                // Personas del periodo que no están en la base del personal (su nombre es el que leyó la cámara), por tipo;
                // las identificadas por número y nombre (ID mal leído) y los nombres con dos IDs
                'fuera_base' => $fueraBase, 'base_vacia' => $baseVacia, 'fuera_nuevos' => $tipos['nuevos'], 'fuera_huecos' => $tipos['huecos'],
                'fuera_mal' => $tipos['mal'], 'corregidos' => $corregidos, 'dobles' => $dobles, 'max_id_base' => $maxBase,
                // Lectura validada: lecturas del periodo corregidas al registrar y las que quedaron por revisar
                'lecturas_corregidas' => $lecturas[Personal::R_CORREGIDO], 'lecturas_revisar' => $lecturas[Personal::R_OTRO],
            ],
            'por_dia' => array_values($dias),
            'por_hora' => array_map(fn($h) => ['hora' => $h] + $porHora[$h], $horasDia),
            'ocupacion' => $ocupacion,
            'permanencia' => array_map(fn($r, $n) => ['rango' => $r[2], 'n' => $n], self::PERMANENCIA, $perm),
            'incidencias_tipo' => array_map(fn($t) => ['tipo' => $t, 'nombre' => $nombreTipo[$t] ?? ControlAccesos::nombreIncidencia((string)$t), 'n' => $porTipo[$t]], array_keys($porTipo)),
            'personas' => $personas,
            'movimientos' => $movs,
            'incidencias' => $incidencias,
            'observaciones_articulo' => $porArticulo,                       // [{clave, texto, n}], de la que más se anotó a la que menos
            'observaciones' => $observaciones,
            'en_planta' => $dentro,
        ];
    }

    /**
     * El cuadre del periodo, con la regla de «En planta»: una persona está dentro si su última lectura es una
     * ENTRADA de después del último reinicio (06:30; quien llegó desde las 05:00 también: ControlAccesos::dentroDesde). Así los números siempre cuadran:
     *     dentro al inicio + entradas − salidas − sin salida al reinicio de las 06:30 = dentro al corte
     * Las lecturas que no cambian a cuántos hay dentro se cuentan aparte: una ENTRADA de quien ya estaba dentro
     * (repetida), una SALIDA de quien entró antes del reinicio (cuenta en su turno, p. ej. el de noche) y una
     * SALIDA sin entrada. Las lecturas sin ID no entran en el cuadre.
     * $desde: la primera lectura que hay que ver (las de antes no cambian quién estaba dentro al empezar; con
     * varios turnos, así no se recorre todo el periodo en cada uno).
     * @return array{0:array,1:array,2:array}  [cuadre, quién está dentro al corte, qué cuenta de cada lectura]
     */
    public static function cuadre(array $filas, int $tIni, int $corte, int $desde = 0): array {
        $jornada = ControlAccesos::HORAS_JORNADA_MAX * 3600;
        $c = ['inicio' => 0, 'entradas' => 0, 'entradas_validas' => 0, 'entradas_repetidas' => 0, 'salidas' => 0,
              'salidas_validas' => 0, 'salidas_turno_anterior' => 0, 'salidas_sin_entrada' => 0, 'vencidas' => 0, 'fin' => 0, 'sin_id' => 0,
              'desde' => date('Y-m-d H:i:s', $tIni), 'corte' => date('Y-m-d H:i:s', $corte), 'reinicio' => ControlAccesos::hora(ControlAccesos::REINICIO)];
        $estado = []; $quien = [];                         // clave → hora de su última entrada (sin salida) · [codigos, nombre]
        // Qué cuenta de cada lectura del periodo (para las cifras y las gráficas): id → 'E' | 'S' | motivo.
        // De varias entradas seguidas sin salida cuenta la última (la marca pasa a la nueva).
        $marca = []; $cuenta = [];
        $dentroEn = fn(int $e, int $t): bool => $e >= ControlAccesos::dentroDesde($t);      // (el reinicio no saca a quien llegó desde las 05:00)
        // Quien estaba dentro y lo quitó un reinicio dentro del periodo
        $quitadoEnPeriodo = fn(int $e): bool => ControlAccesos::reinicioDe($e) > $tIni;
        $empezo = false;
        for ($j = $desde, $nf = count($filas); $j < $nf; $j++) {
            $f = $filas[$j];
            $t = $f['_t'] ?? strtotime((string)$f['capturado']);
            if ($t > $corte) break;
            if (!$empezo && $t >= $tIni) {                  // quién estaba dentro al empezar
                $empezo = true;
                foreach ($estado as $e) if ($dentroEn($e, $tIni)) $c['inicio']++;
            }
            if ($empezo && (string)$f['codigo'] === '') { $c['sin_id']++; $c[$f['tipo'] === 'salida' ? 'salidas' : 'entradas']++; $cuenta[(int)$f['id']] = 'sin_id'; continue; }
            if ((string)$f['codigo'] === '') continue;
            $k = ControlAccesos::claveId((string)$f['codigo']);
            $quien[$k] = [array_merge($quien[$k][0] ?? [], [(string)$f['codigo']]), (string)$f['nombre'] !== '' ? (string)$f['nombre'] : ($quien[$k][1] ?? '')];
            $antes = $estado[$k] ?? null;
            $esta = $antes !== null && $dentroEn($antes, $t);
            if ($empezo && $antes !== null && !$esta && $quitadoEnPeriodo($antes)) $c['vencidas']++;   // la quitó el reinicio
            if (!$esta) unset($marca[$k]);
            $rid = (int)$f['id'];
            if ($f['tipo'] === 'salida') {
                if ($empezo) {
                    $c['salidas']++;
                    // Sin entrada desde el reinicio: si entró en las 16 h anteriores (p. ej. de noche), cuenta en su turno
                    $q = $esta ? 'salidas_validas' : ($antes !== null && $t - $antes <= $jornada ? 'salidas_turno_anterior' : 'salidas_sin_entrada');
                    // Entró de noche y sale después del reinicio de las 06:30: si el reinicio fue dentro del periodo
                    // (se contó «sin salida al reinicio»), es una salida normal y ya no cuenta como sin salida
                    if ($q === 'salidas_turno_anterior' && $quitadoEnPeriodo($antes)) { $c['vencidas']--; $q = 'salidas_validas'; }
                    $c[$q]++;
                    $cuenta[$rid] = $q === 'salidas_validas' ? 'S' : $q;
                }
                unset($estado[$k], $marca[$k]);
            } else {
                if ($empezo) {
                    $c['entradas']++;
                    if (!$esta) { $c['entradas_validas']++; $cuenta[$rid] = 'E'; $marca[$k] = $rid; }
                    else {
                        $c['entradas_repetidas']++;
                        // Ya estaba dentro: si su entrada era de este periodo, ahora cuenta esta (la última)
                        if (isset($marca[$k])) { $cuenta[$marca[$k]] = 'entradas_repetidas'; $cuenta[$rid] = 'E'; $marca[$k] = $rid; }
                        else $cuenta[$rid] = 'entradas_repetidas';
                    }
                }
                $estado[$k] = $t;                           // la última entrada (como «En planta»)
            }
        }
        if (!$empezo) foreach ($estado as $e) if ($dentroEn($e, $tIni)) $c['inicio']++;
        $lista = [];
        foreach ($estado as $k => $e) {
            if ($dentroEn($e, $corte)) {
                $min = max(0, (int)floor(($corte - $e) / 60));
                $lista[] = ['id' => ControlAccesos::idMostrado($quien[$k][0]), 'nombre' => $quien[$k][1], 'entrada' => date('Y-m-d H:i:s', $e),
                            'minutos' => $min, 'revisar' => $min > ControlAccesos::MINUTOS_REVISAR] + ControlAccesos::alerta16($e, $corte);
            } elseif ($dentroEn($e, $tIni) || ($e >= $tIni && $quitadoEnPeriodo($e))) $c['vencidas']++;
        }
        $c['fin'] = count($lista);
        $orden = ['limite' => 0, 'aviso' => 1, '' => 2];                    // primero quien ya cumplió 16 h o está por cumplirlas
        usort($lista, fn($x, $y) => [$orden[$x['alerta']], $y['entrada']] <=> [$orden[$y['alerta']], $x['entrada']]);
        return [$c, $lista, $cuenta];
    }

    /** [desde, hasta) sin los periodos omitidos ([inicio, fin) cada uno): los pedazos que quedan. */
    private static function sinOmitidos(int $x, int $y, array $omitidos): array {
        $out = [];
        foreach ($omitidos as [$a, $b]) {
            if ($y <= $x) break;
            if ($b <= $x || $a >= $y) continue;
            if ($a > $x) $out[] = [$x, $a];
            $x = max($x, $b);
        }
        if ($y > $x) $out[] = [$x, $y];
        return $out;
    }

    /** ¿Esa entrada es la última lectura de esa persona? (entonces sigue dentro) */
    private function esUltimaEntrada(array $filas, string $clave, string $entrada): bool {
        for ($i = count($filas) - 1; $i >= 0; $i--) {
            if ((string)$filas[$i]['codigo'] !== '' && ControlAccesos::claveId((string)$filas[$i]['codigo']) === $clave) {
                return $filas[$i]['tipo'] === 'entrada' && (string)$filas[$i]['capturado'] === $entrada;
            }
        }
        return false;
    }

    /**
     * Cuánto tiempo estuvo dentro cada quien: [inicio, fin, clave, cómo terminó, ID, nombre] por cada entrada. Cómo
     * terminó: «S» con su salida (si fue en las 24 h siguientes, como las visitas: quien dobla turno cuenta hasta que
     * sale); «D» sigue dentro (hasta ahora); «R» sin salida registrada: hasta el reinicio de las 06:30 (como «En
     * planta») o hasta su siguiente entrada si es antes. De varias entradas seguidas sin salida cuenta la última.
     * @return array<int,array{0:int,1:int,2:string,3:string,4:string,5:string}>
     */
    private function intervalos(array $filas, int $ahora): array {
        $porId = [];
        foreach ($filas as $f) {
            if ((string)$f['codigo'] === '') continue;
            $porId[ControlAccesos::claveId((string)$f['codigo'])][] = $f;
        }
        $out = [];
        foreach ($porId as $clave => $regs) {
            $n = count($regs);
            for ($i = 0; $i < $n; $i++) {
                if ($regs[$i]['tipo'] !== 'entrada') continue;
                $ini = strtotime((string)$regs[$i]['capturado']);
                // Hasta su salida (si fue en las 24 h siguientes); si no, hasta su siguiente entrada o el reinicio de las 06:30 que la cierra
                $reinicio = ControlAccesos::reinicioDe($ini);
                if ($i + 1 < $n) {
                    $sig = strtotime((string)$regs[$i + 1]['capturado']);
                    if ($regs[$i + 1]['tipo'] === 'entrada' && $sig < $reinicio) continue;   // entró otra vez sin salida: cuenta la última
                    $conSalida = $regs[$i + 1]['tipo'] === 'salida' && $sig - $ini <= self::MAX_MIN_VISITA * 60;
                    $fin = $conSalida ? $sig : min($sig, $reinicio);
                    $como = $conSalida ? 'S' : 'R';
                } else {
                    $fin = min($ahora, $reinicio);
                    $como = $reinicio > $ahora ? 'D' : 'R';
                }
                if ($fin > $ini) $out[] = [$ini, $fin, (string)$clave, $como, (string)$regs[$i]['codigo'], (string)$regs[$i]['nombre']];
            }
        }
        return $out;
    }

    /**
     * El máximo de personas dentro en cada tramo. $tramos: [desde, hasta) de cada uno, en orden y sin encimarse
     * (entre uno y otro puede haber horas que no cuentan, p. ej. el día entre dos turnos de noche).
     * @return int[]
     */
    private static function maximos(array $intervalos, array $tramos): array {
        if (!$tramos) return [];
        $lo = $tramos[0][0]; $hi = $tramos[count($tramos) - 1][1];
        $ev = [];
        foreach ($intervalos as [$a, $b]) {
            $a = max($a, $lo); $b = min($b, $hi);
            if ($a >= $b) continue;
            $ev[] = [$a, 1]; $ev[] = [$b, -1];
        }
        usort($ev, fn($x, $y) => [$x[0], $x[1]] <=> [$y[0], $y[1]]);     // a la misma hora, primero las salidas
        $out = []; $c = 0; $i = 0; $n = count($ev);
        foreach ($tramos as [$desde, $hasta]) {
            while ($i < $n && $ev[$i][0] <= $desde) { $c += $ev[$i][1]; $i++; }
            $max = $c;
            while ($i < $n && $ev[$i][0] < $hasta) { $c += $ev[$i][1]; $i++; if ($c > $max) $max = $c; }
            $out[] = $max;
        }
        return $out;
    }

    /**
     * Por entrada: a cada salida, la hora de su entrada (_tr) y cuál es (_par, su índice), si su lectura anterior es una
     * entrada de las últimas 16 h (la misma regla de ControlAccesos::clasificar); a lo demás, su propia hora.
     * @return array<string,int>  clave del ID → índice de su última lectura (para saber si sigue dentro)
     */
    private static function referencias(array &$filas): array {
        $jornada = ControlAccesos::HORAS_JORNADA_MAX * 3600;
        $ult = [];                                                            // clave → [tipo, hora, índice] de su última lectura
        foreach ($filas as $i => &$f) {
            $f['_tr'] = $f['_t'];
            if ((string)$f['codigo'] === '') continue;
            $k = ControlAccesos::claveId((string)$f['codigo']);
            $a = $ult[$k] ?? null;
            if ($f['tipo'] === 'salida' && $a && $a[0] === 'entrada' && $f['_t'] - $a[1] <= $jornada) { $f['_tr'] = $a[1]; $f['_par'] = $a[2]; }
            $ult[$k] = [$f['tipo'], $f['_t'], $i];
        }
        unset($f);
        return array_map(fn($a) => $a[2], $ult);
    }

    /**
     * El cuadre POR ENTRADA de un tramo (un turno u horario de un día, o una sesión): la gente que ENTRÓ entre el inicio y el
     * fin, con su salida aunque sea después del fin (la noche sale a las 07:10). Siempre cuadra:
     *     entraron = salieron + siguen dentro + sin salida registrada
     * Aparte: las entradas repetidas (varias seguidas sin salida: cuenta la última), las salidas de quien entró antes del inicio
     * (son del turno anterior: en su reporte sí cuentan), las salidas sin entrada y las lecturas sin ID. «Siguen dentro»: su
     * entrada es su última lectura y es de después del último reinicio de las 06:30 (la regla de «En planta», con quien llegó desde las
     * 05:00: ControlAccesos::dentroDesde), vista ahora.
     * Lleva también las claves del otro cuadre (inicio 0, fin = siguen, vencidas = sin salida…) para lo que las lea.
     * @return array{0:array,1:array,2:array}  [cuadre, quién sigue dentro, qué cuenta de cada lectura]
     */
    private static function cuadreEntrada(array $filas, array $v, int $ahora, array $clase, array $ultimaDe, int $desde = 0): array {
        $c = ['modo' => 'entrada', 'entradas' => 0, 'entradas_validas' => 0, 'entradas_repetidas' => 0, 'salidas' => 0,
              'salieron' => 0, 'salieron_despues' => 0, 'siguen' => 0, 'sin_salida' => 0, 'salidas_antes' => 0, 'salidas_sin_entrada' => 0, 'sin_id' => 0,
              'desde' => date('Y-m-d H:i:s', $v['s']), 'hasta' => date('Y-m-d H:i:s', $v['muestra']), 'corte' => date('Y-m-d H:i:s', $ahora),
              'reinicio' => ControlAccesos::hora(ControlAccesos::REINICIO)];
        $jornada = ControlAccesos::HORAS_JORNADA_MAX * 3600;
        $cuenta = []; $abiertas = [];                                         // índice de cada entrada que cuenta → todavía sin su salida
        for ($j = $desde, $nf = count($filas); $j < $nf; $j++) {
            $f = $filas[$j];
            $t = $f['_t'];
            if ($t > $ahora || $t > $v['fin'] + $jornada) break;             // después ya no puede haber una salida de su gente
            $enTramo = $t >= $v['s'] && $t <= $v['fin'];
            $rid = (int)$f['id'];
            if ((string)$f['codigo'] === '') {
                if ($enTramo) { $c['sin_id']++; $c[$f['tipo'] === 'salida' ? 'salidas' : 'entradas']++; $cuenta[$rid] = 'sin_id'; }
                continue;
            }
            if ($f['tipo'] === 'entrada') {
                if (!$enTramo) continue;
                $c['entradas']++;
                if (($clase[$rid] ?? '') === 'repetida') { $c['entradas_repetidas']++; $cuenta[$rid] = 'entradas_repetidas'; continue; }
                $c['entradas_validas']++; $cuenta[$rid] = 'E'; $abiertas[$j] = true;
                continue;
            }
            // Una salida: la de alguien que entró en el tramo cuenta (aunque sea después del fin)
            if (isset($f['_par']) && isset($abiertas[$f['_par']])) {
                unset($abiertas[$f['_par']]);
                $c['salieron']++;
                if ($t > $v['fin']) $c['salieron_despues']++;
                if ($enTramo) $c['salidas']++;
                $cuenta[$rid] = 'S';
                continue;
            }
            if (!$enTramo) continue;
            $c['salidas']++;
            if (isset($f['_par'])) { $c['salidas_antes']++; $cuenta[$rid] = 'salidas_antes'; }          // entró antes del inicio
            else { $c['salidas_sin_entrada']++; $cuenta[$rid] = 'salidas_sin_entrada'; }
        }
        // Las que no tienen su salida: siguen dentro o ya no cuentan (sin salida registrada)
        $lista = [];
        $desdeDentro = ControlAccesos::dentroDesde($ahora);
        foreach (array_keys($abiertas) as $j) {
            $f = $filas[$j]; $e = $f['_t'];
            if ($e >= $desdeDentro && ($ultimaDe[ControlAccesos::claveId((string)$f['codigo'])] ?? -1) === $j) {
                $c['siguen']++;
                $min = max(0, (int)floor(($ahora - $e) / 60));
                $lista[] = ['id' => (string)$f['codigo'], 'nombre' => (string)$f['nombre'], 'entrada' => date('Y-m-d H:i:s', $e),
                            'minutos' => $min, 'revisar' => $min > ControlAccesos::MINUTOS_REVISAR] + ControlAccesos::alerta16($e, $ahora);
            } else $c['sin_salida']++;
        }
        // «Salieron» en las tarjetas, el Excel y el PDF: los que registraron su salida más los que no la registraron y los cerró
        // el reinicio de las 06:30 (la regla de siempre: ya no cuentan como dentro). Así entraron = salieron + siguen dentro y, al
        // cerrar el turno (nadie sigue dentro), entraron = salieron.
        $c['salieron_total'] = $c['salieron'] + $c['sin_salida'];
        // Las claves del cuadre de siempre (para lo que las lea)
        $c['inicio'] = 0; $c['fin'] = $c['siguen']; $c['vencidas'] = $c['sin_salida'];
        $c['salidas_validas'] = $c['salieron']; $c['salidas_turno_anterior'] = $c['salidas_antes'];
        $orden = ['limite' => 0, 'aviso' => 1, '' => 2];
        usort($lista, fn($x, $y) => [$orden[$x['alerta']], $y['entrada']] <=> [$orden[$y['alerta']], $x['entrada']]);
        return [$c, $lista, $cuenta];
    }

    /**
     * El cuadre de varios turnos juntos: las lecturas se suman; «dentro al inicio» es el del primero y «dentro al
     * final» el del último (no cuadran entre sí: entre un turno y otro entra y sale gente; cada turno cuadra solo,
     * en por_dia[].cuadre).
     */
    private static function sumaCuadres(array $cuadres): array {
        $suma = ['entradas', 'entradas_validas', 'entradas_repetidas', 'salidas', 'salidas_validas', 'salidas_turno_anterior',
                 'salidas_sin_entrada', 'vencidas', 'sin_id'];
        if (($cuadres[0]['modo'] ?? '') === 'entrada') {                     // por entrada: todo se suma (cada turno es de su gente)
            $c = $cuadres[0];
            foreach (array_merge($suma, ['salieron', 'salieron_despues', 'salieron_total', 'siguen', 'sin_salida', 'salidas_antes', 'inicio', 'fin']) as $k) $c[$k] = array_sum(array_column($cuadres, $k));
            $c['hasta'] = $cuadres[count($cuadres) - 1]['hasta'];
            $c['por_turno'] = count($cuadres);
            return $c;
        }
        $c = $cuadres[0];
        $ult = $cuadres[count($cuadres) - 1];
        foreach ($suma as $k) $c[$k] = array_sum(array_column($cuadres, $k));
        $c['fin'] = $ult['fin'];
        $c['corte'] = $ult['corte'];
        $c['por_turno'] = count($cuadres);
        return $c;
    }

    /* Por entrada (turno, horario o sesión), lo que dicen las tarjetas «Entraron», «Salieron» y «Personas distintas» debajo de su
       número: entraron = salieron + siguen dentro, y salieron = con su salida registrada + las que cerró el reinicio de las 06:30
       (pedido del usuario: «si me dice que hay 0 personas en planta, me dice que entraron 10, pero las salidas no son 10»). La
       pantalla (tablero.html) dice lo mismo. */
    public static function textoEntraron(array $c): string {
        $q = $c['cuadre']; $hz = $c['horario'];
        $t = $hz && $hz['tipo'] === 'sesion' ? 'En la sesión' : 'De las ' . implode(' a las ', self::entran($hz)) . (!empty($q['por_turno']) ? ', en cada turno' : '');
        $r = (int)$q['entradas_repetidas'];
        return $t . ($r ? ' · ' . number_format($r) . ($r === 1 ? ' entrada repetida no cuenta' : ' entradas repetidas no cuentan') : '');
    }
    public static function textoSalieron(array $q): string {
        if (!$q['salieron'] && !$q['sin_salida']) return 'Nadie ha salido';
        $t = ($q['sin_salida'] ? number_format($q['salieron']) . ' con su salida registrada' : 'Todas con su salida registrada')
           . ($q['salieron_despues'] ? ' (' . number_format($q['salieron_despues']) . ' después del fin)' : '');
        return $t . ($q['sin_salida'] ? ' · ' . number_format($q['sin_salida']) . ' sin salida registrada: las cerró el reinicio de las ' . $q['reinicio'] : '');
    }
    public static function textoPersonas(array $k): string {
        $r = $k['entradas'] - $k['personas'];                               // entradas de más de quien volvió a entrar
        return 'Las que entraron' . ($r > 0 ? ' · ' . number_format($r) . ($r === 1 ? ' entrada es de alguien que volvió a entrar' : ' entradas son de quien volvió a entrar') : ', por su ID');
    }

    /** Lo que dice la caja de «Horas en planta» debajo de las horas hombre (pantalla y PDF dicen lo mismo). */
    public static function textoHorasHombre(array $c): string {
        $k = $c['kpis'];
        $h = fn(int $min): string => number_format($min / 60, $min < 6000 ? 1 : 0);   // menos de 100 h, con un decimal
        // Por entrada, las de quienes entraron hasta su salida (aunque sea después del fin), como dice la pantalla
        $partes = [($c['cuadre']['modo'] ?? '') === 'entrada' ? 'Horas hombre de quienes entraron, hasta su salida' : 'Horas hombre hasta el ' . self::fechaHora($c['corte'])];
        $esAhora = substr($c['corte'], 0, 16) >= substr($c['generado'], 0, 16);
        if ($k['hh_dentro_n']) $partes[] = $h($k['hh_dentro_min']) . ' h de ' . number_format($k['hh_dentro_n']) . ($esAhora ? ' que siguen dentro' : ' dentro al corte');
        if ($k['hh_sin_salida_n']) $partes[] = $h($k['hh_sin_salida_min']) . ' h de ' . number_format($k['hh_sin_salida_n'])
            . ($k['hh_sin_salida_n'] === 1 ? ' entrada' : ' entradas') . ' sin salida registrada (hasta el reinicio de las ' . ControlAccesos::hora(ControlAccesos::REINICIO) . ')';
        if ($k['visitas']) $partes[] = 'Promedio por visita: ' . self::hm($k['promedio_min']);
        return implode(' · ', $partes);
    }

    /* ── Acciones ────────────────────────────────────────────────────────── */

    /** Los datos para las gráficas de la pantalla. */
    public function datos(array $p, array $usr): array {
        $per = self::periodo($p);
        if (is_string($per)) return ['status' => 'error', 'message' => $per];
        $sp = self::soloPersonal($usr, $p);
        $c = $this->calcular($per[0], $per[1], $usr, $per[2], $per[3], $per[4], $sp);
        // El personal de AVBA (unas decenas de personas) ve además, en la pantalla, la asistencia de cada quien y sus entradas
        // y salidas (lo más reciente primero); para toda la planta eso va sólo en el Excel
        $lista = [];
        if ($sp) {
            $movs = $c['movimientos'];
            usort($movs, fn($x, $y) => strcmp(($y['entrada'] ?: $y['salida']), ($x['entrada'] ?: $x['salida'])));
            $pers = $c['personas'];
            usort($pers, fn($x, $y) => strcmp((string)$x['nombre'], (string)$y['nombre']));
            $lista = ['personas' => $pers, 'movimientos' => array_slice($movs, 0, self::MOVS_PANTALLA)];
        }
        return ['status' => 'success',
                'top_personas' => array_slice(array_values(array_filter($c['personas'], fn($q) => $q['horas_hombre_min'] > 0)), 0, 10),
                'incidencias' => array_slice($c['incidencias'], 0, 100),
                'observaciones' => array_slice($c['observaciones'], 0, 100),
                'movimientos_total' => count($c['movimientos']),
                'aviso_base' => self::avisoBase($c),
                'dias_max' => self::DIAS_MAX]
             + $lista
             + array_diff_key($c, ['personas' => 1, 'movimientos' => 1, 'incidencias' => 1, 'observaciones' => 1]);
    }

    /** Excel con todo el detalle del periodo. */
    public function excel(array $p, array $usr): array {
        $per = self::periodo($p);
        if (is_string($per)) return ['status' => 'error', 'message' => $per];
        if (function_exists('set_time_limit')) @set_time_limit(120);
        $c = $this->calcular($per[0], $per[1], $usr, $per[2], $per[3], $per[4], self::soloPersonal($usr, $p));
        $k = $c['kpis'];
        $titulo = [self::tituloReporte($c), 'Periodo: ' . self::periodoTexto($c), self::generadoTexto($c, $usr)];

        $x = new XlsxSimple();
        $q = $c['cuadre'];
        $hor = $c['horario'];
        $porEntrada = ($q['modo'] ?? '') === 'entrada';
        $quien = $hor && $hor['tipo'] === 'sesion' ? 'la sesión' : 'el turno';
        // Con varios turnos, cada uno cuadra solo (en «Por día»); aquí, lo que suman
        // Por entrada: entraron = salieron + siguen dentro (salieron: con su salida registrada + las que cerró el reinicio de las
        // 06:30); las personas, sólo las que entraron. Lo mismo que las tarjetas de la pantalla y del PDF.
        $filasCuadre = $porEntrada ? [
            ['CUADRE POR ENTRADA: entraron entre el inicio y el fin' . (empty($q['por_turno']) ? ' (' . self::fechaHora($q['desde']) . ' a ' . self::fechaHora($q['hasta']) . ')' : ' (los ' . $q['por_turno'] . ' turnos; cada uno, en «Por día»)'),
             $q['entradas_validas'], 'entero'],
            ['   = salieron (ya no están dentro)', $q['salieron_total'], 'entero'],
            ['      con su salida registrada (aunque sea después del fin)', $q['salieron'], 'entero'],
            ['         de ellas, después del fin', $q['salieron_despues'], 'entero'],
            ['      sin salida registrada: las cerró el reinicio de las ' . $q['reinicio'] . ' (ya no cuentan como dentro)', $q['sin_salida'], 'entero'],
            ['   + siguen dentro (al ' . self::fechaHora($q['corte']) . ')', $q['siguen'], 'entero'],
            ['Personas distintas (las que entraron, por su ID)', $k['personas'], 'entero'],
        ] : (empty($q['por_turno']) ? [
            ['CUADRE: dentro al inicio (' . self::fechaHora($q['desde']) . ')', $q['inicio'], 'entero'],
            ['   + entradas (de quien no estaba dentro)', $q['entradas_validas'], 'entero'],
            ['   − salidas (de quien estaba dentro)', $q['salidas_validas'], 'entero'],
            ['   − sin salida al reinicio de las ' . $q['reinicio'] . ' (ya no cuentan)', $q['vencidas'], 'entero'],
            ['   = dentro al corte (' . self::fechaHora($q['corte']) . ')', $q['fin'], 'entero'],
        ] : [
            ['CUADRE: cada turno cuadra solo, en la hoja «Por día» (dentro al inicio + entradas − salidas − sin salida al reinicio = dentro al final). Los ' . $q['por_turno'] . ' turnos suman:', '', 'texto'],
            ['   + entradas (de quien no estaba dentro)', $q['entradas_validas'], 'entero'],
            ['   − salidas (de quien estaba dentro)', $q['salidas_validas'], 'entero'],
            ['   − sin salida al reinicio de las ' . $q['reinicio'] . ' (ya no cuentan)', $q['vencidas'], 'entero'],
        ]);
        $lineas = $titulo;
        if ($c['solo_personal']) $lineas[] = self::textoSoloPersonal($c);
        if ($hor) $lineas[] = ($hor['tipo'] === 'sesion' ? 'Sesión: ' . $hor['horas'] : 'Horario: ' . $hor['nombre'] . ', ' . $hor['horas'])
            . ($c['tramos'] > 1 ? ', cada día del periodo. Cada renglón de «Por día» es un turno y cuenta en el día en que empieza.' : '.');
        if ($porEntrada) $lineas[] = 'Por entrada: cuenta a quien entró entre el inicio y el fin de ' . ($c['tramos'] > 1 ? 'cada turno' : $quien)
            . ', con su salida aunque sea después del fin (las salidas de quien entró antes del inicio son del turno anterior: van aparte).';
        $x->resumen('Resumen', array_merge($lineas, self::avisoBase($c)), array_merge([
            [$porEntrada ? 'Siguen dentro (de quienes entraron; al ' . self::fechaHora($q['corte']) . ')' : 'Dentro de la planta al corte (' . self::fechaHora($c['corte']) . ')', $k['dentro'], 'entero'],
            ['   de ellos, con ' . ControlAccesos::HORAS_LIMITE . ' h o más dentro', $k['dentro_limite'], 'entero'],
            ['   de ellos, cumplen ' . ControlAccesos::HORAS_LIMITE . ' h en menos de ' . ControlAccesos::HORAS_AVISO . ' h', $k['dentro_aviso'], 'entero'],
            ['   de ellos, con más de 13 h dentro (revisar)', $k['dentro_revisar'], 'entero'],
        ], $filasCuadre, [
            ['NO CUENTAN (aparte, para revisar):', '', 'texto'],
            ['   entradas repetidas (varias seguidas sin salida: cuenta la última)', $q['entradas_repetidas'], 'entero'],
            $porEntrada ? ['   salidas de quien entró antes del inicio (son del turno anterior: en su reporte sí cuentan)', $q['salidas_antes'], 'entero']
                        : ['   salidas de quien entró antes del reinicio (cuentan en su turno, p. ej. de noche)', $q['salidas_turno_anterior'], 'entero'],
            ['   salidas sin entrada registrada (no se restan: no se contó su entrada)', $q['salidas_sin_entrada'], 'entero'],
            ['   lecturas sin ID (sólo foto)', $q['sin_id'], 'entero'],
        ], $porEntrada ? [] : [                                              // por entrada ya van arriba, en el cuadre
            ['Entradas', $k['entradas'], 'entero'],
            ['   del turno de día', $k['entradas_dia'], 'entero'],
            ['   del turno de noche', $k['entradas_noche'], 'entero'],
            ['Salidas', $k['salidas'], 'entero'],
            ['Personas distintas (por ID)', $k['personas'], 'entero'],
        ], [
            ['Visitas completas (entrada y salida)', $k['visitas'], 'entero'],
            ['Horas hombre en planta (hasta el ' . self::fechaHora($c['corte']) . ')', round($k['horas_hombre_min'] / 60, 1), 'decimal'],
            ['   de quienes estaban dentro al corte (' . $k['hh_dentro_n'] . ')', round($k['hh_dentro_min'] / 60, 1), 'decimal'],
            ['   de entradas sin salida registrada (' . $k['hh_sin_salida_n'] . '; hasta el reinicio de las ' . ControlAccesos::hora(ControlAccesos::REINICIO) . ' o su siguiente entrada)',
             round($k['hh_sin_salida_min'] / 60, 1), 'decimal'],
            ['Horas de las visitas completas', round($k['minutos'] / 60, 1), 'decimal'],
            ['Tiempo promedio por visita', self::hm($k['promedio_min']), 'texto'],
        ], $porEntrada ? [] : [['Entradas sin salida registrada', $k['sin_salida'], 'entero']], [
            ['Registros sin ID (sólo foto)', $k['sin_id'], 'entero'],
            ['Incidencias', $k['incidencias'], 'entero'],
            ['Observaciones (anotadas en la caseta: lo que se le pidió quitarse y guardar; informativas)', $k['observaciones'], 'entero'],
            ['   personas con observación', $k['observaciones_personas'], 'entero'],
        ]));
        $diaSem = fn(string $f): string => self::DIAS_CORTOS[(int)date('w', strtotime($f . ' 12:00:00'))];
        if ($porEntrada) {
            // Un renglón por turno (o la sesión), con su cuadre por entrada: entraron = salieron + siguen dentro, y salieron = con su
            // salida registrada + sin salida registrada (las cerró el reinicio de las 06:30); las personas, sólo las que entraron
            $x->hoja('Por día', ['Fecha del turno', 'Día', 'Desde', 'Hasta', 'Entraron', 'Salieron', 'Siguen dentro', 'Salieron con su salida registrada',
                                 'Salieron después del fin', 'Sin salida registrada (las cerró el reinicio)', 'Personas distintas',
                                 'Entradas repetidas (no cuentan)', 'Salidas de quien entró antes (otro turno)', 'Salidas sin entrada',
                                 'Máximo de personas dentro', 'Horas hombre', 'Incidencias'],
                array_map(fn($d) => [$d['fecha'], $diaSem($d['fecha']), $d['desde'], $d['hasta'], $d['cuadre']['entradas_validas'], $d['cuadre']['salieron_total'],
                                     $d['cuadre']['siguen'], $d['cuadre']['salieron'], $d['cuadre']['salieron_despues'], $d['cuadre']['sin_salida'], $d['personas'],
                                     $d['cuadre']['entradas_repetidas'], $d['cuadre']['salidas_antes'], $d['cuadre']['salidas_sin_entrada'],
                                     $d['max_dentro'], round($d['horas_hombre_min'] / 60, 1), $d['incidencias']], $c['por_dia']),
                [12, 6, 17, 17, 10, 10, 10, 14, 12, 16, 11, 13, 15, 11, 14, 11, 11],
                ['fecha', 'texto', 'fechahora', 'fechahora', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'decimal', 'entero'], $titulo);
        } elseif ($hor) {
            // Un renglón por turno, con su cuadre: dentro al inicio + entradas − salidas − sin salida al reinicio = dentro al final
            $x->hoja('Por día', ['Fecha del turno', 'Día', 'Desde', 'Hasta', 'Dentro al inicio', 'Entradas', 'Salidas', 'Sin salida al reinicio', 'Dentro al final',
                                 'Personas', 'Entradas turno de día', 'Entradas turno de noche', 'Máximo de personas dentro', 'Horas hombre', 'Incidencias'],
                array_map(fn($d) => [$d['fecha'], $diaSem($d['fecha']), $d['desde'], $d['hasta'], $d['cuadre']['inicio'], $d['entradas'], $d['salidas'],
                                     $d['cuadre']['vencidas'], $d['cuadre']['fin'], $d['personas'], $d['ent_dia'], $d['ent_noche'], $d['max_dentro'],
                                     round($d['horas_hombre_min'] / 60, 1), $d['incidencias']], $c['por_dia']),
                [12, 6, 17, 17, 10, 10, 10, 12, 10, 10, 12, 12, 14, 11, 11],
                ['fecha', 'texto', 'fechahora', 'fechahora', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'decimal', 'entero'], $titulo);
        } else {
            $x->hoja('Por día', ['Fecha', 'Día', 'Entradas', 'Salidas', 'Personas', 'Entradas turno de día', 'Entradas turno de noche', 'Máximo de personas dentro', 'Horas hombre', 'Incidencias'],
                array_map(fn($d) => [$d['fecha'], $diaSem($d['fecha']), $d['entradas'], $d['salidas'], $d['personas'],
                                     $d['ent_dia'], $d['ent_noche'], $d['max_dentro'], round($d['horas_hombre_min'] / 60, 1), $d['incidencias']], $c['por_dia']),
                [12, 6, 10, 10, 10, 12, 12, 14, 11, 11], ['fecha', 'texto', 'entero', 'entero', 'entero', 'entero', 'entero', 'entero', 'decimal', 'entero'], $titulo);
        }
        $x->hoja('Movimientos', ['ID', 'Nombre', 'Empresa', 'Entrada', 'Salida', 'Tiempo dentro', 'Horas', 'Observación'],
            array_map(fn($m) => [$m['id'], self::nombreReporte($m), self::empresaReporte($m), $m['entrada'], $m['salida'],
                                 $m['minutos'] !== null ? self::hm($m['minutos']) : '', $m['minutos'] !== null ? round($m['minutos'] / 60, 2) : '',
                                 $m['observacion']], $c['movimientos']),
            [9, 38, 28, 17, 17, 14, 8, 30], ['texto', 'texto', 'texto', 'fechahora', 'fechahora', 'texto', 'decimal', 'texto'], $titulo);
        $x->hoja('Por persona', ['ID', 'Nombre', 'Empresa', 'Visitas', 'Días con entrada', 'Horas en visitas completas', 'Horas hombre (hasta el corte)', 'Promedio por visita', 'Última lectura'],
            array_map(fn($q) => [$q['id'], self::nombreReporte($q), self::empresaReporte($q), $q['visitas'], $q['dias'],
                                 round($q['minutos'] / 60, 1), round($q['horas_hombre_min'] / 60, 1),
                                 $q['completas'] ? self::hm((int)round($q['minutos'] / $q['completas'])) : '',
                                 $q['ultima']], $c['personas']),
            [9, 38, 28, 9, 10, 12, 13, 13, 17], ['texto', 'texto', 'texto', 'entero', 'entero', 'decimal', 'decimal', 'texto', 'fechahora'], $titulo);
        $x->hoja('Por hora', ['Hora', 'Entradas', 'Salidas'],
            array_map(fn($h) => [sprintf('%02d:00 a %02d:59', $h['hora'], $h['hora']), $h['entradas'], $h['salidas']], $c['por_hora']),
            [16, 10, 10], ['texto', 'entero', 'entero'], $titulo);
        $x->hoja('Tiempo dentro', ['Tiempo dentro por visita', 'Visitas'],
            array_map(fn($r) => [$r['rango'], $r['n']], $c['permanencia']), [24, 10], ['texto', 'entero'], $titulo);
        $x->hoja('Incidencias', ['Fecha y hora', 'Tipo', 'ID', 'Nombre', 'Empresa', 'Qué pasó', 'Reportó'],
            array_map(fn($i) => [$i['capturado'], $i['nombre_tipo'], $i['id'], self::nombreReporte($i), $i['id'] !== '' ? self::empresaReporte($i) : '', $i['detalle'], $i['reporto']], $c['incidencias']),
            [17, 24, 9, 34, 28, 50, 22], ['fechahora', 'texto', 'texto', 'texto', 'texto', 'texto', 'texto'], $titulo);
        $x->hoja('Observaciones', ['Fecha y hora', 'ID', 'Nombre', 'Empresa', 'Qué trae', 'Comentario', 'Anotó'],
            array_map(fn($o) => [$o['capturado'], $o['id'], self::nombreReporte($o), self::empresaReporte($o), $o['que'], $o['comentario'], $o['anoto']], $c['observaciones']),
            [17, 9, 34, 28, 34, 50, 22], ['fechahora', 'texto', 'texto', 'texto', 'texto', 'texto', 'texto'], $titulo);
        $x->hoja($porEntrada ? 'Siguen dentro' : 'En planta al corte', ['ID', 'Nombre', 'Empresa', 'Entrada', 'Tiempo dentro', 'Cumple ' . ControlAccesos::HORAS_LIMITE . ' h', 'Aviso'],
            array_map(fn($d) => [$d['id'], self::nombreReporte($d), self::empresaReporte($d), $d['entrada'], self::hm((int)$d['minutos']), $d['limite'],
                                 $d['alerta'] === 'limite' ? 'Ya cumplió ' . ControlAccesos::HORAS_LIMITE . ' h' : ($d['alerta'] === 'aviso' ? 'Cumple ' . ControlAccesos::HORAS_LIMITE . ' h en menos de ' . ControlAccesos::HORAS_AVISO . ' h'
                                 : ($d['revisar'] ? 'Más de 13 h: ¿salió sin registrar?' : ''))], $c['en_planta']),
            [9, 38, 28, 17, 14, 17, 34], ['texto', 'texto', 'texto', 'fechahora', 'texto', 'fechahora', 'texto'], $titulo);

        $archivo = self::nombreArchivo($c, 'xlsx');
        if (!$x->guardar(self::carpetaReportes() . $archivo)) return ['status' => 'error', 'message' => 'No se pudo guardar el Excel en el servidor.'];
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=reporte&f=' . rawurlencode($archivo),
                'movimientos' => count($c['movimientos']), 'bytes' => (int)@filesize(self::carpetaReportes() . $archivo)];
    }

    /**
     * Reporte en PDF. La pantalla manda las gráficas como imágenes PNG (graficas: [{titulo, imagen}]),
     * dibujadas igual que en el tablero; sin ellas el PDF sale sólo con los datos.
     */
    public function pdf(array $p, array $usr): array {
        $per = self::periodo($p);
        if (is_string($per)) return ['status' => 'error', 'message' => $per];
        if (!class_exists('Mpdf\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (!is_file($autoload)) return ['status' => 'error', 'message' => 'No está instalado el generador de PDF.'];
            require_once $autoload;
        }
        if (function_exists('set_time_limit')) @set_time_limit(120);
        $c = $this->calcular($per[0], $per[1], $usr, $per[2], $per[3], $per[4], self::soloPersonal($usr, $p));
        $dir = self::carpetaReportes();
        $tmp = $dir . 'tmp-' . bin2hex(random_bytes(6)) . '/';
        @mkdir($tmp, 0755, true);
        $graficas = [];
        foreach (array_slice(is_array($p['graficas'] ?? null) ? $p['graficas'] : [], 0, 8) as $i => $g) {
            $png = self::pngValido(is_array($g) ? (string)($g['imagen'] ?? '') : '');
            if ($png === null) continue;
            $ruta = $tmp . 'g' . $i . '.png';
            if (@file_put_contents($ruta, $png) === false) continue;
            $graficas[] = ['titulo' => mb_substr(trim((string)($g['titulo'] ?? '')), 0, 90), 'sub' => mb_substr(trim((string)($g['sub'] ?? '')), 0, 120), 'ruta' => $ruta];
        }
        try {
            $mpdf = new \Mpdf\Mpdf([
                'mode' => 'utf-8', 'format' => 'A4', 'orientation' => 'P',
                'margin_top' => 10, 'margin_bottom' => 14, 'margin_left' => 10, 'margin_right' => 10,
                'margin_header' => 0, 'margin_footer' => 6,
            ]);
            $mpdf->SetTitle(($c['solo_personal'] ? 'Personal de AVBA · ' : 'Control de accesos · ') . self::periodoTexto($c) . Planta::enTitulo());
            $mpdf->SetAuthor('AVBA Control de Accesos');
            $mpdf->SetFooter(($c['solo_personal'] ? 'Personal de AVBA' : 'Control de accesos') . '|' . self::periodoTexto($c, true) . '|Página {PAGENO} de {nbpg}');
            $mpdf->WriteHTML($this->htmlPdf($c, $graficas, $usr));
            $archivo = self::nombreArchivo($c, 'pdf');
            $mpdf->Output($dir . $archivo, 'F');
            $paginas = (int)$mpdf->page;
        } finally {
            self::borrarCarpeta($tmp);
        }
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=reporte&f=' . rawurlencode($archivo),
                'paginas' => $paginas, 'graficas' => count($graficas), 'bytes' => (int)@filesize($dir . $archivo)];
    }

    /**
     * PDF sólo de las incidencias del periodo (TABLERO_INC_PDF; pedido del usuario: «Necesito poder descargar un pdf con las
     * incidencias»). Son las mismas del tablero: el periodo, el horario o la sesión que se ve, sin los días omitidos y, del personal
     * de AVBA, sólo las de su gente. Trae cuántas hubo, de cuántas personas, cuántas de cada tipo, por empresa, quién tiene más de
     * una y la lista, de la más antigua a la más reciente, con quién la reportó. A Administración y al administrador de la planta
     * (los que ven esas fotos en descargar.php) también la foto de evidencia que tomó el supervisor (cuidado 24); la que toma la
     * caseta se queda en el teléfono (cuidado 7).
     */
    public function pdfIncidencias(array $p, array $usr): array {
        $per = self::periodo($p);
        if (is_string($per)) return ['status' => 'error', 'message' => $per];
        if (!class_exists('Mpdf\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (!is_file($autoload)) return ['status' => 'error', 'message' => 'No está instalado el generador de PDF.'];
            require_once $autoload;
        }
        if (function_exists('set_time_limit')) @set_time_limit(120);
        $c = $this->calcular($per[0], $per[1], $usr, $per[2], $per[3], $per[4], self::soloPersonal($usr, $p));
        // Sin las del personal de AVBA (pedido del usuario: «En el reporte omite las incidencias de Avba»; la misma gente que el perfil
        // «Personal de AVBA»: Asistencia::clavesPersonal). El reporte que es sólo del personal de AVBA sí las trae (es lo único que tiene).
        $omitidasAvba = 0;
        if (empty($c['solo_personal'])) {
            $avba = Asistencia::clavesPersonal($this->pdo);
            $antes = count($c['incidencias']);
            $c['incidencias'] = array_values(array_filter($c['incidencias'],
                fn($i) => (string)$i['id'] === '' || !isset($avba[ControlAccesos::claveId(Personal::limpiarId((string)$i['id']))])));
            $omitidasAvba = $antes - count($c['incidencias']);
        }
        if (!$c['incidencias']) return ['status' => 'error', 'message' => $omitidasAvba
            ? 'En este periodo sólo hay incidencias del personal de AVBA, y ésas no van en este PDF.'
            : 'No se reportaron incidencias en este periodo: no hay nada que poner en el PDF.'];
        // Las fotos de evidencia del supervisor, sólo para quien las puede ver (descargar.php: Administración y la planta)
        $fotos = [];
        if (in_array((string)($usr['rol'] ?? ''), ['ADMIN', 'PLANTA'], true)) {
            $ids = [];
            foreach (array_slice($c['incidencias'], 0, self::INC_PDF) as $i) if (!empty($i['con_foto']) && count($ids) < self::INC_PDF_FOTOS) $ids[] = (int)$i['iid'];
            if ($ids) {
                $st = $this->pdo->prepare('SELECT id, foto, foto_mini FROM accesos_incidencias WHERE origen = ? AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')');
                $st->execute(array_merge([IncidenciasSupervisor::ORIGEN], $ids));
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
                    $rel = (string)($f['foto_mini'] !== '' ? $f['foto_mini'] : $f['foto']);
                    if ($rel === '' || strpos($rel, '..') !== false) continue;
                    $abs = ControlAccesos::carpeta() . $rel;
                    if (is_file($abs) && @getimagesize($abs)) $fotos[(int)$f['id']] = $abs;
                }
            }
        }
        $dir = self::carpetaReportes();
        $mpdf = new \Mpdf\Mpdf([
            'mode' => 'utf-8', 'format' => 'A4', 'orientation' => 'L',
            'margin_top' => 10, 'margin_bottom' => 14, 'margin_left' => 10, 'margin_right' => 10,
            'margin_header' => 0, 'margin_footer' => 6,
        ]);
        $quien = $c['solo_personal'] ? 'Personal de AVBA' : 'Control de accesos';
        $mpdf->SetTitle('Incidencias · ' . self::periodoTexto($c) . Planta::enTitulo());
        $mpdf->SetAuthor('AVBA Control de Accesos');
        $mpdf->SetFooter('Incidencias · ' . $quien . '|' . self::periodoTexto($c, true) . '|Página {PAGENO} de {nbpg}');
        $mpdf->WriteHTML($this->htmlPdfIncidencias($c, $fotos, $usr, $omitidasAvba));
        $archivo = self::nombreArchivo($c, 'pdf', 'INCIDENCIAS_');
        $mpdf->Output($dir . $archivo, 'F');
        return ['status' => 'success', 'archivo' => $archivo, 'url' => 'descargar.php?tipo=reporte&f=' . rawurlencode($archivo),
                'paginas' => (int)$mpdf->page, 'incidencias' => count($c['incidencias']), 'omitidas_avba' => $omitidasAvba, 'fotos' => count($fotos),
                'bytes' => (int)@filesize($dir . $archivo)];
    }

    private function htmlPdfIncidencias(array $c, array $fotos, array $usr, int $omitidasAvba = 0): string {
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $n = fn($v) => number_format((float)$v, 0, '.', ',');
        $inc = $c['incidencias'];                                            // de la más reciente a la más antigua
        $total = count($inc);
        $logo = realpath(__DIR__ . '/../assets/logos/avba.png');
        $html = '<style>body{font-family:sans-serif;color:#1a1a2e;font-size:9.5pt}'
              . 'h2{font-size:12pt;color:#0C447C;margin:6mm 0 2mm}'
              . 'table.t{border-collapse:collapse;width:100%;font-size:8.6pt}'
              . 'table.t th{background:#0C447C;color:#fff;font-weight:bold;padding:1.6mm 2mm;text-align:left}'
              . 'table.t td{padding:1.4mm 2mm;border-bottom:0.2mm solid #dfe5ef;vertical-align:top}'
              . 'table.t td.n,table.t th.n{text-align:right}'
              . '.nota{font-size:8.3pt;color:#5a6072}.tipo{color:#8A3B00;font-weight:bold}</style>';
        $html .= '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
               . '<td style="width:42mm;vertical-align:middle">' . ($logo ? '<img src="' . $h($logo) . '" style="width:38mm">' : '') . '</td>'
               . '<td style="vertical-align:middle;padding-left:4mm"><div style="font-size:17pt;font-weight:bold;color:#0C447C">INCIDENCIAS' . mb_strtoupper(Planta::enTitulo(), 'UTF-8') . '</div>'
               . '<div style="font-size:11pt">' . ($c['solo_personal'] ? 'Personal de AVBA · ' : '') . $h(self::periodoTexto($c)) . '</div>'
               . '<div class="nota">' . $h(self::generadoTexto($c, $usr)) . '</div>'
               . ($c['solo_personal'] ? '<div class="nota">' . $h(self::textoSoloPersonal($c)) . '</div>'
                  : '<div class="nota">Sin las incidencias del personal de AVBA' . ($omitidasAvba ? ' (' . $n($omitidasAvba) . ($omitidasAvba === 1 ? ' en el periodo, no se incluye)' : ' en el periodo, no se incluyen)') : '') . '.</div>')
               . '</td></tr></table>';

        // Cuántas, de cuántas personas, quién tiene más de una y quién las reportó
        $porPersona = []; $sinId = 0; $deSup = 0;
        foreach ($inc as $i) {
            if (!empty($i['sup'])) $deSup++;
            if ((string)$i['id'] === '') { $sinId++; continue; }
            $k = ControlAccesos::claveId(Personal::limpiarId((string)$i['id']));
            if (!isset($porPersona[$k])) $porPersona[$k] = ['x' => $i, 'n' => 0, 'tipos' => [], 'ultima' => $i['capturado']];
            $porPersona[$k]['n']++;
            $porPersona[$k]['tipos'][$i['nombre_tipo']] = ($porPersona[$k]['tipos'][$i['nombre_tipo']] ?? 0) + 1;
        }
        $repiten = array_values(array_filter($porPersona, fn($q) => $q['n'] > 1));
        usort($repiten, fn($a, $b) => $b['n'] <=> $a['n'] ?: strcmp((string)$b['ultima'], (string)$a['ultima']));
        $cajas = [['Incidencias', $n($total), 'En el periodo'],
                  ['Personas', $n(count($porPersona)), 'Con su ID de credencial' . ($sinId ? ' · ' . $n($sinId) . ' sin credencial (con su nombre)' : '')],
                  ['Con más de una', $n(count($repiten)), count($repiten) === 1 ? 'Persona con 2 o más' : 'Personas con 2 o más']];
        // El apartado del ingreso de teléfono sin permiso (pedido del usuario): su cifra siempre, aunque sea 0
        $telefonos = array_reverse(array_values(array_filter($inc, fn($i) => $i['tipo'] === 'TELEFONO')));
        $cajas[] = ['Teléfono sin permiso', $n(count($telefonos)), count($telefonos) === 1 ? 'Ingreso registrado' : 'Ingresos registrados'];
        if ($deSup) $cajas[] = ['Del supervisor', $n($deSup), 'Las demás, de la caseta (' . $n($total - $deSup) . ')'];
        $ancho = round(100 / count($cajas), 1);
        $html .= '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:4mm"><tr>';
        foreach ($cajas as [$t, $v, $sub]) {
            $html .= '<td style="width:' . $ancho . '%;background:#eef3f9;padding:2.5mm 3mm;border:1.5mm solid #ffffff;vertical-align:top">'
                   . '<div style="font-size:8.5pt;color:#5a6072">' . $h($t) . '</div><div style="font-size:17pt;font-weight:bold;color:#0B2545">' . $v . '</div>'
                   . '<div style="font-size:8pt;color:#5a6072">' . $h($sub) . '</div></td>';
        }
        $html .= '</tr></table>';

        // Por tipo y por empresa, lado a lado
        $tipos = [];                                                         // de la lista de este PDF (sin las del personal de AVBA)
        foreach ($inc as $i) {
            if (!isset($tipos[$i['tipo']])) $tipos[$i['tipo']] = ['nombre' => $i['nombre_tipo'], 'n' => 0];
            $tipos[$i['tipo']]['n']++;
        }
        $tipos = array_values($tipos);
        usort($tipos, fn($a, $b) => $b['n'] <=> $a['n'] ?: strcmp($a['nombre'], $b['nombre']));
        $tTipos = '<h2>Por tipo</h2><table class="t"><thead><tr><th>Tipo</th><th class="n">Incidencias</th><th class="n">%</th></tr></thead><tbody>';
        foreach ($tipos as $t) $tTipos .= '<tr><td>' . $h($t['nombre']) . '</td><td class="n"><b>' . $n($t['n']) . '</b></td><td class="n">' . number_format($t['n'] * 100 / $total, 1) . '</td></tr>';
        $tTipos .= '</tbody></table>';
        $empresas = [];
        foreach ($inc as $i) {
            $e = (string)$i['id'] === '' ? 'Sin credencial (con su nombre)' : self::empresaReporte($i);
            if (!isset($empresas[$e])) $empresas[$e] = ['n' => 0, 'p' => []];
            $empresas[$e]['n']++;
            if ((string)$i['id'] !== '') $empresas[$e]['p'][ControlAccesos::claveId(Personal::limpiarId((string)$i['id']))] = true;
        }
        uasort($empresas, fn($a, $b) => $b['n'] <=> $a['n']);
        $tEmp = '<h2>Por empresa</h2><table class="t"><thead><tr><th>Empresa</th><th class="n">Incidencias</th><th class="n">Personas</th></tr></thead><tbody>';
        foreach (array_slice($empresas, 0, 30, true) as $e => $x) $tEmp .= '<tr><td>' . $h($e) . '</td><td class="n"><b>' . $n($x['n']) . '</b></td><td class="n">' . ($x['p'] ? $n(count($x['p'])) : '') . '</td></tr>';
        $tEmp .= '</tbody></table>' . (count($empresas) > 30 ? '<p class="nota">Y ' . $n(count($empresas) - 30) . ' empresas más.</p>' : '');
        $html .= '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
               . '<td style="width:49%;vertical-align:top;padding-right:3mm">' . $tTipos . '</td>'
               . '<td style="width:51%;vertical-align:top;padding-left:3mm">' . $tEmp . '</td></tr></table>';

        // Ingreso de teléfono sin permiso: su propio apartado, de la más antigua a la más reciente (también van en la lista completa)
        $html .= '<h2>Ingreso de teléfono sin permiso</h2>';
        if (!$telefonos) {
            $html .= '<p class="nota" style="margin-top:0">No se registraron ingresos de teléfono sin permiso en el periodo. La caseta los registra con INCIDENCIA → «Teléfono sin permiso».</p>';
        } else {
            $html .= '<table class="t" repeat_header="1"><thead><tr><th width="11%">Fecha y hora</th><th width="5%">Turno</th><th width="7%">ID</th><th width="19%">Nombre</th>'
                   . '<th width="15%">Empresa</th><th width="29%">Qué teléfono traía y qué se hizo</th><th width="14%">Reportó</th></tr></thead><tbody>';
            foreach ($telefonos as $i) {
                $html .= '<tr><td>' . $h(self::fechaHora((string)$i['capturado'])) . '</td><td>' . ($i['turno'] === 'N' ? 'Noche' : ($i['turno'] === 'D' ? 'Día' : '')) . '</td>'
                       . '<td><b>' . $h($i['id']) . '</b></td><td>' . $h($i['nombre'] !== '' ? self::nombreReporte($i) : '') . '</td>'
                       . ((string)$i['id'] !== '' ? '<td' . (empty($i['en_base']) ? ' style="color:#8b91a0"' : '') . '>' . $h(self::empresaReporte($i)) . '</td>' : '<td></td>')
                       . '<td>' . $h($i['detalle']) . '</td><td>' . $h($i['reporto']) . '</td></tr>';
            }
            $html .= '</tbody></table>';
        }

        // Quién tiene más de una
        if ($repiten) {
            $html .= '<h2>Personas con más de una incidencia</h2><table class="t" repeat_header="1"><thead><tr><th>ID</th><th>Nombre</th><th>Empresa</th>'
                   . '<th class="n">Incidencias</th><th>De qué tipo</th><th>La última</th></tr></thead><tbody>';
            foreach (array_slice($repiten, 0, 50) as $q) {
                $x = $q['x'];
                arsort($q['tipos']);
                $html .= '<tr><td><b>' . $h($x['id']) . '</b></td><td>' . $h(self::nombreReporte($x)) . '</td><td' . (empty($x['en_base']) ? ' style="color:#8b91a0"' : '') . '>' . $h(self::empresaReporte($x)) . '</td>'
                       . '<td class="n"><b>' . $n($q['n']) . '</b></td><td>' . $h(implode(' · ', array_map(fn($t, $k) => $t . ($k > 1 ? ' ×' . $k : ''), array_keys($q['tipos']), $q['tipos']))) . '</td>'
                       . '<td>' . $h(self::fechaHora((string)$q['ultima'])) . '</td></tr>';
            }
            $html .= '</tbody></table>' . (count($repiten) > 50 ? '<p class="nota">Se muestran las 50 con más incidencias de ' . $n(count($repiten)) . '.</p>' : '');
        }

        // La lista: de la más antigua a la más reciente, numeradas
        $lista = array_reverse(array_slice($inc, 0, self::INC_PDF));
        $desde = $total - count($lista);
        $conFoto = (bool)$fotos;
        $html .= '<h2>Lista de incidencias</h2><p class="nota" style="margin-top:0">De la más antigua a la más reciente.'
               . ($total > count($lista) ? ' Se muestran las ' . $n(count($lista)) . ' más recientes de ' . $n($total) . '; todas vienen en el Excel del tablero.' : '') . '</p>'
               . '<table class="t" repeat_header="1"><thead><tr><th class="n" width="4%">N.º</th><th width="10%">Fecha y hora</th><th width="5%">Turno</th><th width="11%">Tipo</th>'
               . '<th width="6%">ID</th><th width="14%">Nombre</th><th width="11%">Empresa</th><th width="' . ($conFoto ? 18 : 28) . '%">Qué pasó</th><th width="10%">Reportó</th>'
               . ($conFoto ? '<th width="10%">Evidencia</th>' : '') . '</tr></thead><tbody>';
        foreach ($lista as $j => $i) {
            $foto = $fotos[(int)($i['iid'] ?? 0)] ?? null;
            $html .= '<tr><td class="n" style="color:#5a6072">' . ($desde + $j + 1) . '</td><td style="white-space:nowrap">' . $h(self::fechaHora((string)$i['capturado'])) . '</td>'
                   . '<td>' . ($i['turno'] === 'N' ? 'Noche' : ($i['turno'] === 'D' ? 'Día' : '')) . '</td><td class="tipo">' . $h($i['nombre_tipo']) . '</td>'
                   . '<td><b>' . $h($i['id']) . '</b></td><td>' . $h($i['nombre'] !== '' ? self::nombreReporte($i) : '') . '</td>'
                   . ((string)$i['id'] !== '' ? '<td' . (empty($i['en_base']) ? ' style="color:#8b91a0"' : '') . '>' . $h(self::empresaReporte($i)) . '</td>' : '<td></td>')
                   . '<td>' . $h($i['detalle']) . '</td><td>' . $h($i['reporto']) . '</td>'
                   . ($conFoto ? '<td>' . ($foto ? '<img src="' . $h($foto) . '" style="width:22mm">' : '') . '</td>' : '') . '</tr>';
        }
        $html .= '</tbody></table>';
        if ($conFoto) $html .= '<p class="nota">Evidencia: la foto que tomó el supervisor al levantar la incidencia'
                             . (count($fotos) >= self::INC_PDF_FOTOS ? ' (las primeras ' . self::INC_PDF_FOTOS . ')' : '') . '. Las fotos de la caseta se quedan en el teléfono que registró la incidencia.</p>';
        $html .= '<p class="nota">Turno: el de la cuenta de quien la registró; si no tiene turno, el del reloj (día 07:00 a 19:00, noche 19:00 a 07:00). Los días omitidos no cuentan. '
               . 'Nombre y empresa, los de la base del personal; de quien no está en ella, lo que leyó la cámara.</p>';
        return $html;
    }

    /* ── PDF ─────────────────────────────────────────────────────────────── */

    private function htmlPdf(array $c, array $graficas, array $usr): string {
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $n = fn($v) => number_format((float)$v, 0, '.', ',');
        $empresa = fn(array $x) => '<td' . (empty($x['en_base']) ? ' style="color:#8b91a0"' : '') . '>' . $h(self::empresaReporte($x)) . '</td>';
        $k = $c['kpis'];
        $logo = realpath(__DIR__ . '/../assets/logos/avba.png');
        $html = '<style>body{font-family:sans-serif;color:#1a1a2e;font-size:9.5pt}'
              . 'h2{font-size:12pt;color:#0C447C;margin:6mm 0 2mm}'
              . 'table.t{border-collapse:collapse;width:100%;font-size:8.8pt}'
              . 'table.t th{background:#0C447C;color:#fff;font-weight:bold;padding:1.6mm 2mm;text-align:left}'
              . 'table.t td{padding:1.4mm 2mm;border-bottom:0.2mm solid #dfe5ef}'
              . 'table.t td.n,table.t th.n{text-align:right}'
              . '.nota{font-size:8.3pt;color:#5a6072}</style>';
        $html .= '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
               . '<td style="width:42mm;vertical-align:middle">' . ($logo ? '<img src="' . $h($logo) . '" style="width:38mm">' : '') . '</td>'
               . '<td style="vertical-align:middle;padding-left:4mm"><div style="font-size:17pt;font-weight:bold;color:#0C447C">CONTROL DE ACCESOS' . mb_strtoupper(Planta::enTitulo(), 'UTF-8') . '</div>'
               . '<div style="font-size:11pt">' . ($c['solo_personal'] ? 'Personal de AVBA' : 'Tablero') . ' · ' . $h(self::periodoTexto($c)) . '</div>'
               . '<div class="nota">' . $h(self::generadoTexto($c, $usr)) . '</div>'
               . ($c['solo_personal'] ? '<div class="nota">' . $h(self::textoSoloPersonal($c)) . '</div>' : '') . '</td></tr></table>';

        // Cifras principales
        $caja = fn($titulo, $valor, $sub) => '<td style="width:33.3%;background:#eef3f9;padding:2.5mm 3mm;border:1.5mm solid #ffffff;vertical-align:top">'
            . '<div style="font-size:8.5pt;color:#5a6072">' . $h($titulo) . '</div>'
            . '<div style="font-size:17pt;font-weight:bold;color:#0B2545">' . $h($valor) . '</div>'
            . '<div style="font-size:8pt;color:#5a6072">' . $h($sub) . '</div></td>';
        $porEntrada = ($c['cuadre']['modo'] ?? '') === 'entrada';
        $q = $c['cuadre'];
        // Por entrada (turno, horario o sesión), las tarjetas cuadran: entraron = salieron + siguen dentro (salieron: con su salida
        // registrada + las que cerró el reinicio de las 06:30) y las personas son las que entraron. La pantalla dice lo mismo.
        $html .= '<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:4mm"><tr>'
               . $caja($porEntrada ? 'Siguen dentro (al ' . self::fechaHora($c['generado']) . ')' : 'Dentro de la planta al ' . self::fechaHora($c['corte']), $n($k['dentro']),
                       $k['dentro_limite'] || $k['dentro_aviso'] ? trim(($k['dentro_limite'] ? $k['dentro_limite'] . ' con ' . ControlAccesos::HORAS_LIMITE . ' h o más · ' : '')
                           . ($k['dentro_aviso'] ? $k['dentro_aviso'] . ' cumplen ' . ControlAccesos::HORAS_LIMITE . ' h en menos de ' . ControlAccesos::HORAS_AVISO . ' h' : ''), ' ·')
                       : ($k['dentro_revisar'] ? $k['dentro_revisar'] . ' con más de 13 h dentro' : ($porEntrada ? 'De quienes entraron' : 'Al corte del reporte')))
               . ($porEntrada
                  ? $caja('Entraron', $n($q['entradas_validas']), self::textoEntraron($c))
                    . $caja('Salieron', $n($q['salieron_total']), self::textoSalieron($q))
                  : $caja('Entradas', $n($k['entradas']), 'Turno de día ' . $n($k['entradas_dia']) . ' · noche ' . $n($k['entradas_noche']))
                    . $caja('Salidas', $n($k['salidas']), ($q0 = $q['salidas_sin_entrada'] + $q['salidas_turno_anterior'])
                       ? $n($q0) . ' sin entrada en el periodo: van aparte' : ($k['sin_salida'] ? $n($k['sin_salida']) . ($k['sin_salida'] === 1 ? ' entrada' : ' entradas') . ' sin salida registrada' : 'En el periodo')))
               . '</tr><tr>'
               . $caja('Personas distintas', $n($k['personas']), $porEntrada ? self::textoPersonas($k) : 'Con entrada o salida en el periodo, por su ID')
               . $caja('Horas en planta', number_format($k['horas_hombre_min'] / 60, $k['horas_hombre_min'] < 6000 ? 1 : 0), self::textoHorasHombre($c))
               . $caja('Incidencias', $n($k['incidencias']), 'Reportadas en la caseta')
               . '</tr></table>';
        if ($aviso = self::avisoBase($c)) $html .= '<p style="margin:3mm 0 0;padding:2.5mm 3mm;background:#FFF3D6;color:#8A5A00;font-size:8.8pt;line-height:1.45">'
            . implode('<br>', array_map(fn($x, $i) => $i === 0 ? '<b>' . $h($x) . '</b>' : $h($x), $aviso, array_keys($aviso))) . '</p>';

        // El cuadre: dentro al inicio + entradas − salidas − sin salida al reinicio de las 06:30 = dentro al corte
        $paso = fn($v, $t, $fin = false) => '<td style="padding:2mm 3mm;background:' . ($fin ? '#0B2545' : '#eef3f9') . ';text-align:center">'
            . '<div style="font-size:15pt;font-weight:bold;color:' . ($fin ? '#ffffff' : '#0B2545') . '">' . $n($v) . '</div>'
            . '<div style="font-size:7.5pt;color:' . ($fin ? '#ffffff' : '#5a6072') . '">' . $h($t) . '</div></td>';
        $op = fn($s) => '<td style="padding:0 2mm;font-size:14pt;font-weight:bold;color:#5a6072;text-align:center">' . $s . '</td>';
        $deQue = $c['horario'] && $c['horario']['tipo'] === 'sesion' ? 'de la sesión' : 'del turno';
        if ($porEntrada) {
            // Por entrada: la gente que entró entre el inicio y el fin, con su salida aunque sea después
            // entraron = con su salida registrada + sin salida registrada (las cerró el reinicio de las 06:30) + siguen dentro; las dos
            // primeras son «Salieron» en las tarjetas
            $rei = 'Sin salida registrada (las cerró el reinicio de las ' . $q['reinicio'] . ')';
            if (empty($q['por_turno'])) {
                $html .= '<h2>Cuadre ' . $deQue . ' (por entrada)</h2><table cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
                       . $paso($q['entradas_validas'], 'Entraron (' . self::fechaHora($q['desde']) . ' a ' . self::fechaHora($q['hasta']) . ')', true) . $op('=')
                       . $paso($q['salieron'], 'Salieron con su salida registrada' . ($q['salieron_despues'] ? ' (' . $n($q['salieron_despues']) . ' después del fin)' : ''))
                       . $op('+') . $paso($q['sin_salida'], $rei) . $op('+') . $paso($q['siguen'], 'Siguen dentro') . '</tr></table>';
            } else {
                $html .= '<h2>Cuadre de cada turno</h2><table class="t" repeat_header="1"><thead><tr><th>Turno</th><th>Desde</th><th>Hasta</th>'
                       . '<th class="n">Entraron</th><th class="n">= Salieron</th><th class="n">+ Siguen dentro</th><th class="n">Personas</th>'
                       . '<th class="n">Salieron: con su salida</th><th class="n">(después del fin)</th><th class="n">sin salida (reinicio)</th></tr></thead><tbody>';
                foreach ($c['por_dia'] as $d) {
                    $cq = $d['cuadre'];
                    $html .= '<tr><td>' . $h(self::DIAS_CORTOS[(int)date('w', strtotime($d['fecha'] . ' 12:00:00'))] . ' ' . self::fecha($d['fecha'])) . '</td>'
                           . '<td>' . $h(self::fechaHora($d['desde'])) . '</td><td>' . $h(self::fechaHora($d['hasta'])) . '</td>'
                           . '<td class="n"><b>' . $n($cq['entradas_validas']) . '</b></td><td class="n"><b>' . $n($cq['salieron_total']) . '</b></td><td class="n"><b>' . $n($cq['siguen']) . '</b></td>'
                           . '<td class="n">' . $n($d['personas']) . '</td><td class="n">' . $n($cq['salieron']) . '</td><td class="n">' . $n($cq['salieron_despues']) . '</td>'
                           . '<td class="n">' . $n($cq['sin_salida']) . '</td></tr>';
                }
                $html .= '<tr><td colspan="3"><b>Los ' . $n($q['por_turno']) . ' turnos</b></td><td class="n"><b>' . $n($q['entradas_validas']) . '</b></td><td class="n"><b>' . $n($q['salieron_total']) . '</b></td>'
                       . '<td class="n"><b>' . $n($q['siguen']) . '</b></td><td class="n"><b>' . $n($k['personas']) . '</b></td><td class="n"><b>' . $n($q['salieron']) . '</b></td>'
                       . '<td class="n"><b>' . $n($q['salieron_despues']) . '</b></td><td class="n"><b>' . $n($q['sin_salida']) . '</b></td></tr></tbody></table>';
            }
            $html .= '<p class="nota">Por entrada: cuenta a quien entró entre el inicio y el fin, con su salida aunque sea después del fin. Entraron = salieron + siguen dentro (al '
                   . $h(self::fechaHora($q['corte'])) . ').'
                   . ($q['salieron_total'] ? ' Salieron ' . $n($q['salieron_total']) . ($q['sin_salida'] ? ': ' . $n($q['salieron']) . ' con su salida registrada y ' . $n($q['sin_salida'])
                        . ' sin salida registrada (no pasaron su credencial al salir: el reinicio de las ' . $q['reinicio'] . ' las cerró y ya no cuentan como dentro)' : ', todas con su salida registrada') . '.' : '')
                   . ' Personas distintas: ' . $n($k['personas']) . ', las que entraron.'
                   . ($q['entradas_repetidas'] ? ' ' . $n($q['entradas_repetidas']) . ($q['entradas_repetidas'] === 1 ? ' entrada repetida no cuenta' : ' entradas repetidas no cuentan') . ' (a quien se le leyó la entrada varias veces sin salida le cuenta sólo la última).' : '')
                   . ($q['salidas_antes'] ? ' ' . $n($q['salidas_antes']) . ($q['salidas_antes'] === 1 ? ' salida es' : ' salidas son') . ' de quien entró antes del inicio: son del turno anterior (en su reporte sí cuentan).' : '')
                   . ($q['salidas_sin_entrada'] ? ' ' . $n($q['salidas_sin_entrada']) . ($q['salidas_sin_entrada'] === 1 ? ' salida' : ' salidas') . ' sin entrada registrada no cuentan (están en los movimientos para revisarlas).' : '')
                   . ($q['sin_id'] ? ' ' . $n($q['sin_id']) . ' lecturas sin ID (sólo foto) no entran en el cuadre.' : '') . '</p>';
        } elseif (empty($q['por_turno'])) {
            $html .= '<h2>Cuadre ' . ($c['horario'] ? 'del turno' : 'del periodo') . '</h2><table cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr>'
                   . $paso($q['inicio'], 'Dentro al ' . self::fechaHora($q['desde'])) . $op('+') . $paso($q['entradas_validas'], 'Entradas')
                   . $op('−') . $paso($q['salidas_validas'], 'Salidas') . ($q['vencidas'] ? $op('−') . $paso($q['vencidas'], 'Sin salida al reinicio (' . $q['reinicio'] . ')') : '')
                   . $op('=') . $paso($q['fin'], 'Dentro al ' . self::fechaHora($q['corte']), true) . '</tr></table>';
        } else {
            // Varios turnos: cada uno cuadra solo (entre uno y otro entra y sale gente que no es del horario)
            $html .= '<h2>Cuadre de cada turno</h2><table class="t" repeat_header="1"><thead><tr><th>Turno</th><th>Desde</th><th>Hasta</th>'
                   . '<th class="n">Dentro al inicio</th><th class="n">+ Entradas</th><th class="n">− Salidas</th><th class="n">− Sin salida al reinicio</th>'
                   . '<th class="n">= Dentro al final</th></tr></thead><tbody>';
            foreach ($c['por_dia'] as $d) {
                $cq = $d['cuadre'];
                $html .= '<tr><td>' . $h(self::DIAS_CORTOS[(int)date('w', strtotime($d['fecha'] . ' 12:00:00'))] . ' ' . self::fecha($d['fecha'])) . '</td>'
                       . '<td>' . $h(self::fechaHora($d['desde'])) . '</td><td>' . $h(self::fechaHora($d['hasta'])) . '</td>'
                       . '<td class="n">' . $n($cq['inicio']) . '</td><td class="n">' . $n($cq['entradas_validas']) . '</td><td class="n">' . $n($cq['salidas_validas']) . '</td>'
                       . '<td class="n">' . $n($cq['vencidas']) . '</td><td class="n"><b>' . $n($cq['fin']) . '</b></td></tr>';
            }
            $html .= '<tr><td colspan="3"><b>Los ' . $n($q['por_turno']) . ' turnos</b></td><td></td><td class="n"><b>' . $n($q['entradas_validas']) . '</b></td>'
                   . '<td class="n"><b>' . $n($q['salidas_validas']) . '</b></td><td class="n"><b>' . $n($q['vencidas']) . '</b></td><td></td></tr></tbody></table>'
                   . '<p class="nota">Cada turno cuadra solo: dentro al inicio + entradas − salidas − sin salida al reinicio de las ' . $q['reinicio'] . ' = dentro al final.</p>';
        }
        if (!$porEntrada) $html .= '<p class="nota">Entradas leídas: ' . $n($q['entradas']) . ($q['entradas_repetidas'] ? ' (' . $n($q['entradas_repetidas']) . ' repetidas no cuentan: a quien se le leyó la entrada varias veces sin salida le cuenta sólo la última)' : '')
               . '. Salidas leídas: ' . $n($q['salidas'])
               . ($q['salidas_turno_anterior'] ? ' (' . $n($q['salidas_turno_anterior']) . ' de quien entró antes del reinicio de las ' . $q['reinicio'] . ': cuentan en su turno)' : '')
               . ($q['salidas_sin_entrada'] ? ' (' . $n($q['salidas_sin_entrada']) . ' sin entrada registrada: no se restan, porque no se contó su entrada)' : '') . '.'
               . ($q['vencidas'] ? ' ' . $n($q['vencidas']) . ' no registraron su salida antes del reinicio de las ' . $q['reinicio'] . ': ya no cuentan como dentro.' : '')
               . ($q['sin_id'] ? ' ' . $n($q['sin_id']) . ' lecturas sin ID (sólo foto) no entran en el cuadre.' : '') . '</p>';

        // Gráficas, de dos en dos
        if ($graficas) {
            $html .= '<h2>Gráficas</h2><table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">';
            foreach (array_chunk($graficas, 2) as $par) {
                $html .= '<tr>';
                foreach ($par as $g) {
                    $html .= '<td style="width:50%;vertical-align:top;padding:1.5mm 1.5mm 4mm">'
                           . '<div style="font-size:9.5pt;font-weight:bold;color:#0C447C">' . $h($g['titulo']) . '</div>'
                           . ($g['sub'] !== '' ? '<div class="nota">' . $h($g['sub']) . '</div>' : '')
                           . '<img src="' . $h($g['ruta']) . '" style="width:92mm;margin-top:1.5mm"></td>';
                }
                if (count($par) === 1) $html .= '<td style="width:50%"></td>';
                $html .= '</tr>';
            }
            $html .= '</table>';
        }

        // Por día (con horario, por turno: cada renglón es el turno que empieza ese día)
        $esSesion = $c['horario'] && $c['horario']['tipo'] === 'sesion';
        $html .= '<h2>' . ($esSesion ? 'La sesión' : ($c['horario'] ? 'Por turno' : 'Por día')) . '</h2>'
               . ($c['horario'] && !$esSesion ? '<p class="nota" style="margin-top:0">' . $h($c['horario']['nombre'] . ': cada renglón es el que empieza ese día, ' . $c['horario']['horas'] . '.') . '</p>' : '')
               . '<table class="t" repeat_header="1"><thead><tr><th>' . ($c['horario'] ? 'Turno del' : 'Fecha') . '</th>'
               // Por entrada, los mismos números de las tarjetas (entraron = salieron + siguen dentro); sin el turno de la cuenta del
               // guardia, que en el reporte de un turno sólo confunde
               . ($porEntrada ? '<th class="n">Entraron</th><th class="n">Salieron</th><th class="n">Siguen dentro</th><th class="n">Personas</th>'
                              : '<th class="n">Entradas</th><th class="n">Salidas</th><th class="n">Personas</th><th class="n">Turno de día</th><th class="n">Turno de noche</th>')
               . '<th class="n">Máx. dentro</th><th class="n">Horas hombre</th><th class="n">Incidencias</th></tr></thead><tbody>';
        foreach ($c['por_dia'] as $d) {
            $cq = $d['cuadre'] ?? null;
            $html .= '<tr><td>' . $h(self::DIAS_CORTOS[(int)date('w', strtotime($d['fecha'] . ' 12:00:00'))] . ' ' . self::fecha($d['fecha'])) . '</td>'
                   . ($porEntrada && $cq
                      ? '<td class="n">' . $n($cq['entradas_validas']) . '</td><td class="n">' . $n($cq['salieron_total']) . '</td><td class="n">' . $n($cq['siguen']) . '</td><td class="n">' . $n($d['personas']) . '</td>'
                      : '<td class="n">' . $n($d['entradas']) . '</td><td class="n">' . $n($d['salidas']) . '</td><td class="n">' . $n($d['personas']) . '</td>'
                        . '<td class="n">' . $n($d['ent_dia']) . '</td><td class="n">' . $n($d['ent_noche']) . '</td>')
                   . '<td class="n">' . $n($d['max_dentro']) . '</td><td class="n">' . number_format($d['horas_hombre_min'] / 60, 1) . '</td><td class="n">' . $n($d['incidencias']) . '</td></tr>';
        }
        $html .= '</tbody></table><p class="nota">' . ($porEntrada ? 'Salieron: con su salida registrada o sin ella (el reinicio de las ' . ControlAccesos::hora(ControlAccesos::REINICIO) . ' las cerró). Personas: las que entraron. '
                                                    : 'Turno de día y de noche: entradas de cada turno (el de la cuenta del guardia). ') . 'Máx. dentro: el mayor número de personas dentro de la planta a la vez '
               . ($porEntrada ? '(de quienes entraron) ' : '') . ($esSesion ? 'en la sesión' : 'ese ' . ($c['horario'] ? 'turno' : 'día')) . '. Horas hombre: el tiempo dentro de cada persona '
               . ($porEntrada ? 'que entró, hasta su salida (aunque sea después del fin)' : 'ese día')
               . ' (quien sigue dentro, hasta ' . ($porEntrada ? 'ahora' : 'el corte') . '; sin salida registrada, hasta el reinicio de las ' . ControlAccesos::hora(ControlAccesos::REINICIO) . ').</p>';

        // Personas con más horas
        $top = array_slice(array_values(array_filter($c['personas'], fn($q) => $q['horas_hombre_min'] > 0)), 0, 25);
        if ($top) {
            $html .= '<h2>Personas con más horas en planta</h2><table class="t" repeat_header="1"><thead><tr><th>#</th><th>ID</th><th>Nombre</th><th>Empresa</th>'
                   . '<th class="n">Visitas</th><th class="n">Días</th><th class="n">Horas hombre</th><th class="n">Promedio por visita</th></tr></thead><tbody>';
            foreach ($top as $i => $q) {
                $html .= '<tr><td style="color:#5a6072">' . ($i + 1) . '</td><td><b>' . $h($q['id']) . '</b></td><td>' . $h(self::nombreReporte($q)) . '</td>' . $empresa($q)
                       . '<td class="n">' . $n($q['visitas']) . '</td><td class="n">' . $n($q['dias']) . '</td><td class="n">' . number_format($q['horas_hombre_min'] / 60, 1) . '</td>'
                       . '<td class="n">' . $h($q['completas'] ? self::hm((int)round($q['minutos'] / $q['completas'])) : '') . '</td></tr>';
            }
            $html .= '</tbody></table>';
        }

        // Incidencias
        $html .= '<h2>Incidencias</h2>';
        if (!$c['incidencias']) {
            $html .= '<p class="nota">No se reportaron incidencias en el periodo.</p>';
        } else {
            $html .= '<table class="t" repeat_header="1"><thead><tr><th>Fecha</th><th>Tipo</th><th>ID</th><th>Nombre</th><th>Empresa</th><th>Qué pasó</th></tr></thead><tbody>';
            foreach (array_slice($c['incidencias'], 0, 300) as $i) {
                $html .= '<tr><td>' . $h(self::fechaHora($i['capturado'])) . '</td><td>' . $h($i['nombre_tipo']) . '</td><td><b>' . $h($i['id']) . '</b></td>'
                       . '<td>' . $h($i['nombre'] !== '' ? self::nombreReporte($i) : '') . '</td>' . ($i['id'] !== '' ? $empresa($i) : '<td></td>') . '<td>' . $h($i['detalle']) . '</td></tr>';
            }
            $html .= '</tbody></table>';
        }

        // Observaciones (informativas): lo que el guardia le pidió quitarse y guardar a alguien
        $html .= '<h2>Observaciones</h2>';
        if (!$c['observaciones']) {
            $html .= '<p class="nota">No se anotaron observaciones en el periodo.</p>';
        } else {
            $html .= '<p class="nota" style="margin-top:0">' . $h(self::textoObservaciones($c)) . '</p>'
                   . '<table class="t" repeat_header="1"><thead><tr><th>Fecha</th><th>ID</th><th>Nombre</th><th>Empresa</th><th>Qué trae</th><th>Comentario</th></tr></thead><tbody>';
            foreach (array_slice($c['observaciones'], 0, self::OBS_PDF) as $o) {
                $html .= '<tr><td>' . $h(self::fechaHora($o['capturado'])) . '</td><td><b>' . $h($o['id']) . '</b></td><td>' . $h(self::nombreReporte($o)) . '</td>'
                       . $empresa($o) . '<td>' . $h($o['que']) . '</td><td>' . $h($o['comentario']) . '</td></tr>';
            }
            $html .= '</tbody></table>' . (count($c['observaciones']) > self::OBS_PDF ? '<p class="nota">Se muestran las ' . self::OBS_PDF . ' más recientes de '
                   . $n(count($c['observaciones'])) . '; todas vienen en el Excel.</p>' : '');
        }

        // Dentro al corte (por entrada: de quienes entraron, los que siguen dentro al generar el reporte)
        $html .= '<h2>' . ($porEntrada ? 'Siguen dentro (de quienes entraron) al ' . $h(self::fechaHora($c['generado'])) : 'Dentro de la planta al ' . $h(self::fechaHora($c['corte']))) . '</h2>';
        if (!$c['en_planta']) {
            $html .= '<p class="nota">' . ($porEntrada ? 'Todos los que entraron ya salieron (o no registraron su salida).' : 'Nadie aparece dentro de la planta al ' . $h(self::fechaHora($c['corte'])) . '.') . '</p>';
        } else {
            $html .= '<table class="t" repeat_header="1"><thead><tr><th>ID</th><th>Nombre</th><th>Empresa</th><th>Entrada</th><th class="n">Tiempo dentro</th><th>Cumple ' . ControlAccesos::HORAS_LIMITE . ' h</th></tr></thead><tbody>';
            foreach ($c['en_planta'] as $d) {
                $rojo = $d['alerta'] === 'limite' || $d['revisar'];
                $html .= '<tr><td><b>' . $h($d['id']) . '</b></td><td>' . $h(self::nombreReporte($d)) . '</td>' . $empresa($d)
                       . '<td>' . $h(self::fechaHora($d['entrada'])) . '</td><td class="n"' . ($rojo ? ' style="color:#A32D2D;font-weight:bold"' : '') . '>'
                       . $h(self::hm((int)$d['minutos'])) . '</td><td' . ($d['alerta'] !== '' ? ' style="color:' . ($d['alerta'] === 'limite' ? '#A32D2D' : '#8A5300') . ';font-weight:bold"' : '') . '>'
                       . $h(self::fechaHora($d['limite']) . ($d['alerta'] === 'limite' ? ' (ya cumplió)' : ($d['alerta'] === 'aviso' ? ' (en menos de ' . ControlAccesos::HORAS_AVISO . ' h)' : ''))) . '</td></tr>';
            }
            $html .= '</tbody></table>';
        }

        // Movimientos
        $total = count($c['movimientos']);
        $html .= '<h2>Movimientos</h2>';
        if (!$total) {
            $html .= '<p class="nota">No hay entradas ni salidas con ID en el periodo.</p>';
        } elseif ($total > self::MOVS_PDF) {
            $html .= '<p class="nota">El periodo tiene ' . $n($total) . ' movimientos (entrada y salida de cada persona): el detalle completo está en el Excel.</p>';
        } else {
            $html .= '<table class="t" repeat_header="1"><thead><tr><th>ID</th><th>Nombre</th><th>Empresa</th><th>Entrada</th><th>Salida</th><th class="n">Tiempo dentro</th></tr></thead><tbody>';
            foreach ($c['movimientos'] as $m) {
                $html .= '<tr><td><b>' . $h($m['id']) . '</b></td><td>' . $h(self::nombreReporte($m)) . '</td>' . $empresa($m)
                       . '<td>' . ($m['entrada'] !== '' ? $h(self::fechaHora($m['entrada'])) : '<span style="color:#A32D2D">Sin entrada</span>') . '</td>'
                       . '<td>' . ($m['salida'] !== '' ? $h(self::fechaHora($m['salida'])) : '<span style="color:#8A5A00">' . $h($m['observacion'] === 'Dentro de la planta' ? 'Dentro' : 'Sin salida') . '</span>') . '</td>'
                       . '<td class="n">' . ($m['minutos'] !== null ? $h(self::hm($m['minutos'])) : '') . '</td></tr>';
            }
            $html .= '</tbody></table>';
        }
        $html .= '<p class="nota" style="margin-top:4mm">Cada persona se identifica por el número de su QR (LAL-0001); el nombre y la empresa son los de la base del personal para ese número. '
               . 'Una visita es la entrada de una persona junto con su salida. Las visitas de más de 24 h no cuentan en las horas: son salidas que no se registraron.</p>';
        return $html;
    }

    /** La imagen PNG de una gráfica (data:image/png;base64,…), revisada. */
    public static function pngValido(string $s): ?string {
        if (!str_starts_with($s, 'data:image/png;base64,') || strlen($s) > 4_000_000) return null;
        $png = base64_decode(substr($s, 22), true);
        if ($png === false || strlen($png) < 100) return null;
        $info = @getimagesizefromstring($png);
        if (!$info || ($info[2] ?? 0) !== IMAGETYPE_PNG || $info[0] > 4000 || $info[1] > 4000) return null;
        return $png;
    }

    /* ── Archivos ────────────────────────────────────────────────────────── */

    /** uploads/accesos/reportes/ (protegida); se borran los de más de un día. */
    public static function carpetaReportes(): string {
        ControlAccesos::protegerCarpeta();
        $dir = ControlAccesos::carpeta() . 'reportes/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        foreach (array_merge(glob($dir . 'TABLERO_*') ?: [], glob($dir . 'PERSONAL_*') ?: [], glob($dir . 'MEDICO_*') ?: [], glob($dir . 'ASISTENCIA_*') ?: [], glob($dir . 'DOCUMENTOS_*') ?: []) as $f) if (@filemtime($f) < time() - 86400) @unlink($f);
        foreach (glob($dir . 'tmp-*', GLOB_ONLYDIR) ?: [] as $d) if (@filemtime($d) < time() - 3600) self::borrarCarpeta($d . '/');
        return $dir;
    }
    public static function rutaReporte(string $archivo): ?string {
        // MEDICO_: servicio médico; TABLERO_AVBA_: sólo el personal de AVBA; …_INCIDENCIAS_: el PDF de incidencias. Con horario, el nombre lo dice: _DIA, _NOCHE o
        // _2200-0600; una sesión, _SESION_1830-0630
        if (!preg_match('/^(TABLERO(_AVBA)?(_INCIDENCIAS)?|MEDICO)_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}(_(DIA|NOCHE|\d{4}-\d{4}|SESION_\d{4}-\d{4}))?_[a-f0-9]{12}\.(xlsx|pdf)$/', $archivo)) return null;
        $abs = ControlAccesos::carpeta() . 'reportes/' . $archivo;
        return is_file($abs) ? $abs : null;
    }
    private static function nombreArchivo(array $c, string $ext, string $que = ''): string {
        $h = $c['horario'] ?? null;
        $sufijo = !$h ? '' : '_' . ($h['tipo'] === 'dia' ? 'DIA' : ($h['tipo'] === 'noche' ? 'NOCHE'
                : ($h['tipo'] === 'sesion' ? 'SESION_' : '') . str_replace(':', '', $h['de']) . '-' . str_replace(':', '', $h['a'])));
        return (!empty($c['solo_personal']) ? self::PREFIJO_PERSONAL : 'TABLERO_') . $que . $c['desde'] . '_' . $c['hasta'] . $sufijo . '_' . bin2hex(random_bytes(6)) . '.' . $ext;
    }
    /** De quién es el reporte cuando es sólo del personal de AVBA. */
    private static function textoSoloPersonal(array $c): string {
        $n = (int)($c['credenciales_personal'] ?? 0);
        return 'Sólo el personal de AVBA: ' . number_format($n) . ($n === 1 ? ' credencial' : ' credenciales')
             . ' (de una empresa de AVBA en la base del cliente o ligadas a un colaborador del control de asistencia).';
    }
    /** El título de los reportes: el del tablero o, sólo con la gente de AVBA, el suyo. */
    private static function tituloReporte(array $c): string {
        return (!empty($c['solo_personal']) ? 'Control de accesos · Personal de AVBA (sólo su gente)' : 'Control de accesos · Tablero') . Planta::enTitulo();
    }
    public static function borrarCarpeta(string $dir): void {
        if (!is_dir($dir)) return;
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
        foreach ($it as $f) $f->isDir() ? @rmdir($f->getPathname()) : @unlink($f->getPathname());
        @rmdir($dir);
    }

    /* ── Textos ──────────────────────────────────────────────────────────── */
    /** Más arriba del ID más alto de la base, hasta este margen, son personas nuevas; más lejos, un ID mal leído. */
    public const MARGEN_NUEVOS = 300;

    /** Aviso para los reportes (renglones): personas que no están en la base del personal, por tipo, o que la base está vacía. */
    public static function avisoBase(array $c): array {
        if (!empty($c['solo_personal'])) return [];                // es de la base del cliente: no le toca al personal de AVBA
        $k = $c['kpis'];
        $n = fn($v) => number_format((float)$v);
        if (!empty($k['base_vacia']) && $k['personas'])
            return ['⚠ La base del personal está vacía: no hay nombres confirmados ni empresas (lo que aparece es sólo lo que leyó la cámara). Cárgala en «Personal y permisos» (Cargar Excel) y vuelve a generar el reporte.'];
        $l = [];
        if (!empty($k['fuera_base'])) {
            $l[] = '⚠ De las ' . $n($k['personas']) . ' personas del periodo, ' . $n($k['fuera_base']) . ($k['fuera_base'] === 1 ? ' no está' : ' no están')
                 . ' en la base del personal (no hay nombre confirmado: sale lo que leyó la cámara, y su empresa dice «No está en la base»):';
            if (!empty($k['fuera_nuevos'])) $l[] = '· ' . $n($k['fuera_nuevos']) . ($k['fuera_nuevos'] === 1 ? ' tiene un ID más alto' : ' tienen IDs más altos') . ' que los de la base (el más alto es el '
                 . Personal::idMostrado((string)$k['max_id_base']) . '): son personas que falta dar de alta con su nombre y empresa en «Personal y permisos».';
            if (!empty($k['fuera_huecos'])) $l[] = '· ' . $n($k['fuera_huecos']) . ($k['fuera_huecos'] === 1 ? ' tiene un ID que falta' : ' tienen IDs que faltan') . ' en la base: revisa el Excel (renglones sin nombre o con el ID mal escrito).';
            if (!empty($k['fuera_mal'])) $l[] = '· ' . $n($k['fuera_mal']) . ($k['fuera_mal'] === 1 ? ' tiene un ID que no existe' : ' tienen un ID que no existe') . ' (la cámara lo leyó mal): revísalos en la caseta.';
        }
        if (!empty($k['corregidos'])) $l[] = ($l ? 'Además: ' : '⚠ ') . $n($k['corregidos']) . ($k['corregidos'] === 1 ? ' persona se identificó' : ' personas se identificaron')
             . ' por el número y el nombre leído (ID mal leído): se indica en su renglón.';
        if (!empty($k['lecturas_corregidas'])) $l[] = ($l ? '' : '⚠ ') . ($k['lecturas_corregidas'] === 1 ? 'En 1 lectura la cámara leyó mal el ID y se corrigió' : 'En ' . $n($k['lecturas_corregidas']) . ' lecturas la cámara leyó mal el ID y se corrigieron')
             . ' al registrar, con la base del personal (queda anotado en cada registro).';
        if (!empty($k['lecturas_revisar'])) $l[] = ($l ? '' : '⚠ ') . $n($k['lecturas_revisar']) . ($k['lecturas_revisar'] === 1 ? ' lectura queda' : ' lecturas quedan')
             . ' por revisar: el nombre que leyó la cámara es de otra persona y no se supo de cuál (se registró con el ID leído).';
        if (!empty($k['dobles'])) $l[] = ($l ? 'En la base, ' : '⚠ En la base, ') . (count($k['dobles']) === 1 ? 'los IDs ' . $k['dobles'][0] . ' tienen' : 'los IDs ' . implode('; ', array_slice($k['dobles'], 0, 5)) . (count($k['dobles']) > 5 ? '…' : '') . ' tienen, cada par,')
             . ' el mismo nombre y los dos aparecen en el periodo: revisa si es una persona con dos credenciales.';
        return $l;
    }

    /** El nombre para un reporte: el de la base (ya viene puesto) o, si el ID no está en ella, el leído (así se dice). */
    private static function nombreReporte(array $x): string {
        $n = (string)($x['nombre'] ?? '');
        if ($n === '') return 'Sin nombre leído';
        if (array_key_exists('id', $x) && (string)$x['id'] === '') return $n;       // sin credencial: el nombre lo escribió el guardia
        if (array_key_exists('leido', $x)) return $x['leido'] ? $n . ' (leído por la cámara)' : $n;     // incidencias: sólo si viene de una lectura
        return isset($x['en_base']) && !$x['en_base'] ? $n . ' (leído por la cámara)' : $n;
    }
    /** «12 observaciones de 9 personas: Calzado con casquillo metálico 7 · Cadena o collar 3 · …» (PDF; la pantalla dice lo mismo). */
    private static function textoObservaciones(array $c): string {
        $k = $c['kpis'];
        return number_format($k['observaciones']) . ($k['observaciones'] === 1 ? ' observación' : ' observaciones') . ' de ' . number_format($k['observaciones_personas'])
             . ($k['observaciones_personas'] === 1 ? ' persona' : ' personas') . ($c['observaciones_articulo'] ? ': ' . implode(' · ', array_map(fn($a) => $a['texto'] . ' ' . $a['n'], $c['observaciones_articulo'])) : '')
             . '. Lo que el guardia le pidió quitarse y guardar al entrar; son informativas: no cuentan como entrada ni salida.';
    }
    /** La empresa de la base, o el aviso de que el ID no está en ella. */
    private static function empresaReporte(array $x): string {
        if (empty($x['en_base'])) return 'No está en la base';
        return (string)($x['empresa'] ?? '') !== '' ? (string)$x['empresa'] : 'Sin empresa en la base';
    }

    public static function fecha(string $f): string { return substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4); }
    public static function fechaHora(string $f): string { return $f === '' ? '' : self::fecha($f) . ' ' . substr($f, 11, 5); }
    /**
     * El periodo en palabras. Con horario: «Turno de noche del 28/11/2026, de las 19:00 a las 07:00 del día siguiente»
     * (con varios días, «cada día de las…»); $corto, sin las horas (para el pie de página).
     */
    private static function periodoTexto(array $c, bool $corto = false): string {
        if (!empty($c['horario'])) {
            $h = $c['horario'];
            if ($h['tipo'] === 'sesion') {                                 // «Sesión del 29/11/2026 18:30 al 30/11/2026 06:30»
                return 'Sesión ' . self::horasHorario($h) . (!$corto && !empty($c['en_curso']) ? ' (en curso: hasta las ' . substr($c['corte'], 11, 5) . ')' : '');
            }
            $dias = $c['desde'] === $c['hasta'] ? 'del ' . self::fecha($c['desde']) : 'del ' . self::fecha($c['desde']) . ' al ' . self::fecha($c['hasta']);
            if ($corto) return ($h['tipo'] === 'otro' ? 'Horario ' . $h['de'] . ' a ' . $h['a'] : self::nombreHorario($h)) . ' ' . $dias;
            return ($h['tipo'] === 'otro' ? 'Horario' : self::nombreHorario($h)) . ' ' . $dias . ', ' . ($c['desde'] === $c['hasta'] ? '' : 'cada día ') . $h['horas']
                 . (!empty($c['en_curso']) ? ' (en curso: hasta las ' . substr($c['corte'], 11, 5) . ')' : '');
        }
        if (($c['hora_desde'] ?? '00:00') !== '00:00' || ($c['hora_hasta'] ?? '23:59') !== '23:59') {
            return 'del ' . self::fechaHora($c['desde'] . ' ' . $c['hora_desde']) . ' al ' . self::fechaHora($c['corte']);
        }
        return $c['desde'] === $c['hasta'] ? 'del ' . self::fecha($c['desde']) : 'del ' . self::fecha($c['desde']) . ' al ' . self::fecha($c['hasta']);
    }
    private static function generadoTexto(array $c, array $usr): string {
        return 'Generado el ' . self::fechaHora($c['generado']) . ' por ' . ($usr['nombre'] ?? $usr['usuario'] ?? '');
    }
    /** 485 → «8 h 05 min» */
    public static function hm(int $min): string {
        $min = max(0, $min);
        return intdiv($min, 60) . ' h ' . str_pad((string)($min % 60), 2, '0', STR_PAD_LEFT) . ' min';
    }
}
