<?php
/**
 * Prueba hidrostática de recipientes sujetos a presión.
 *
 * Es la base de la certificación de estos equipos: el recipiente se llena de
 * agua, se lleva a la presión de prueba, se sostiene un tiempo y se revisa que
 * no haya fugas ni deformación permanente. No tiene nada que ver con la prueba
 * de carga de las grúas (radio, pluma, peso), así que va en su propia columna
 * (equipos.prueba_hidrostatica, JSON) y con sus propias reglas, que usan por
 * igual el guardado del inspector, la revisión de Calidad y los documentos.
 *
 * Referencias que se citan (no se imponen: Calidad decide con los avisos):
 *   · ASME BPVC Sección VIII Div. 1, UG-99: presión de prueba de al menos
 *     1.3 veces la presión máxima de trabajo permitida (MAWP).
 *   · ASME BPVC Sección VIII Div. 1, UG-102: manómetro de prueba con escala de
 *     1.5 a 4 veces la presión de prueba.
 *   · NOM-020-STPS-2011: recipientes sujetos a presión en los centros de trabajo.
 */
final class PruebaHidrostatica
{
    /** Plantilla de dictamen de los equipos que se certifican con esta prueba. */
    public const PLANTILLA = 'dictamen_recipiente_presion.html';

    public const UNIDADES   = ['psi', 'kg/cm²', 'bar', 'kPa'];
    public const FUGAS      = ['SIN FUGAS', 'CON FUGAS'];
    public const DEFORMA    = ['SIN DEFORMACIÓN', 'CON DEFORMACIÓN'];
    public const VALVULA    = ['CALIBRADA Y OPERATIVA', 'NO OPERATIVA', 'SIN VÁLVULA', 'NO APLICA'];

    /** Factor mínimo de la presión de prueba sobre la MAWP (ASME VIII-1 UG-99). */
    public const FACTOR_MIN = 1.3;
    /** Arriba de este factor se le pide a Calidad que revise el valor. */
    public const FACTOR_REVISAR = 1.5;

    /** Campos de texto libre que se aceptan, con su largo máximo. */
    private const TEXTOS = [
        'mawp' => 20, 'presion_prueba' => 20, 'tiempo' => 10, 'p_inicial' => 20, 'p_final' => 20,
        'medio' => 40, 'temperatura' => 10, 'manometro' => 60, 'manometro_rango' => 30,
        'valvula_disparo' => 20, 'observaciones' => 1000,
    ];

    /** Número desde lo que se tecleó: «1,500», «12,5», «150 psi». null si no hay. */
    public static function num($v): ?float
    {
        $t = trim((string)($v ?? ''));
        if ($t === '') return null;
        if (!preg_match('/-?\d[\d.,]*/', $t, $m)) return null;
        $s = $m[0];
        if (preg_match('/^\d{1,3}(,\d{3})+(\.\d+)?$/', $s)) $s = str_replace(',', '', $s);  // 1,500.5
        else $s = str_replace(',', '.', $s);                                                // 12,5
        return is_numeric($s) ? (float)$s : null;
    }

    /** El mayor número de un texto («0-300 psi» → 300). */
    private static function maximo(string $t): ?float
    {
        if (!preg_match_all('/\d[\d.,]*/', $t, $m)) return null;
        $nums = array_filter(array_map([self::class, 'num'], $m[0]), fn($x) => $x !== null);
        return $nums ? max($nums) : null;
    }

    private static function fmt(float $n): string
    {
        return rtrim(rtrim(number_format($n, 2, '.', ''), '0'), '.');
    }

    /**
     * Limpia lo capturado y calcula lo derivado (factor, caída y resultado).
     * Devuelve null si no se capturó nada.
     */
    public static function normalizar($ph): ?array
    {
        if (!is_array($ph)) return null;
        $o = [];
        foreach (self::TEXTOS as $k => $max) {
            $o[$k] = mb_substr(trim((string)(is_scalar($ph[$k] ?? null) ? $ph[$k] : '')), 0, $max);
        }
        $hayDato = (bool)array_filter($o, fn($v) => $v !== '');

        $unidad = (string)($ph['unidad'] ?? '');
        $o['unidad'] = in_array($unidad, self::UNIDADES, true) ? $unidad : 'psi';
        $o['fugas']       = in_array($ph['fugas'] ?? '', self::FUGAS, true) ? $ph['fugas'] : '';
        $o['deformacion'] = in_array($ph['deformacion'] ?? '', self::DEFORMA, true) ? $ph['deformacion'] : '';
        $o['valvula']     = in_array($ph['valvula'] ?? '', self::VALVULA, true) ? $ph['valvula'] : '';
        $cal = trim((string)($ph['manometro_cal'] ?? ''));
        $o['manometro_cal'] = (preg_match('/^\d{4}-\d{2}-\d{2}$/', $cal) && strtotime($cal)) ? $cal : '';
        $hayDato = $hayDato || $o['fugas'] !== '' || $o['deformacion'] !== '' || $o['valvula'] !== '' || $o['manometro_cal'] !== '';
        if (!$hayDato) return null;
        if ($o['medio'] === '') $o['medio'] = 'AGUA';

        // Derivados: se calculan aquí, nunca se confía en los que mande la pantalla.
        $mawp = self::num($o['mawp']);
        $pp   = self::num($o['presion_prueba']);
        $pi   = self::num($o['p_inicial']);
        $pf   = self::num($o['p_final']);
        $o['factor'] = ($mawp && $pp) ? number_format($pp / $mawp, 2, '.', '') : '';
        $o['caida']  = ($pi !== null && $pf !== null) ? self::fmt(max(0, $pi - $pf)) : '';

        if ($o['fugas'] === 'CON FUGAS' || $o['deformacion'] === 'CON DEFORMACIÓN') {
            $o['resultado'] = 'NO APROBADA';
        } elseif ($o['fugas'] === 'SIN FUGAS' && $o['deformacion'] === 'SIN DEFORMACIÓN' && $pp) {
            $o['resultado'] = 'APROBADA';
        } else {
            $o['resultado'] = '';   // incompleta
        }
        return $o;
    }

    /** La prueba guardada (JSON o arreglo), ya normalizada. */
    public static function leer($valor): ?array
    {
        if (is_array($valor)) return self::normalizar($valor);
        $d = json_decode((string)($valor ?? ''), true);
        return is_array($d) ? self::normalizar($d) : null;
    }

    /** Avisos para Calidad antes de aprobar. $fecha: AAAA-MM-DD de la inspección. */
    public static function hallazgos(?array $ph, string $fecha = ''): array
    {
        if (!$ph) {
            return ['No tiene prueba hidrostática capturada: es la base de la certificación de este equipo y el dictamen saldría sin sus resultados.'];
        }
        $h = [];
        $u = $ph['unidad'] ?? 'psi';
        if (($ph['resultado'] ?? '') === 'NO APROBADA') {
            $h[] = 'La prueba hidrostática está NO APROBADA (' . trim(($ph['fugas'] === 'CON FUGAS' ? 'con fugas ' : '')
                 . ($ph['deformacion'] === 'CON DEFORMACIÓN' ? 'con deformación' : '')) . '): el dictamen saldría «Satisfactoria · Operativo».';
        } elseif (($ph['resultado'] ?? '') === '') {
            $h[] = 'La prueba hidrostática está incompleta: falta la presión de prueba o marcar fugas y deformación.';
        }
        $mawp = self::num($ph['mawp'] ?? '');
        $pp   = self::num($ph['presion_prueba'] ?? '');
        if (!$mawp) {
            $h[] = 'Falta la presión máxima de trabajo (MAWP) de la placa del recipiente.';
        } elseif ($pp) {
            $f = $pp / $mawp;
            if ($pp < $mawp) {
                $h[] = "La presión de prueba ({$ph['presion_prueba']} {$u}) es menor que la presión máxima de trabajo ({$ph['mawp']} {$u}).";
            } elseif ($f < self::FACTOR_MIN - 0.005) {
                $h[] = 'La presión de prueba es ' . number_format($f, 2) . ' veces la MAWP; ASME VIII Div. 1 (UG-99) pide al menos ' . self::FACTOR_MIN . ' veces.';
            } elseif ($f > self::FACTOR_REVISAR + 0.005) {
                $h[] = 'La presión de prueba es ' . number_format($f, 2) . ' veces la MAWP: verifica que no se rebasó lo que el recipiente admite.';
            }
        }
        if (!self::num($ph['tiempo'] ?? '')) {
            $h[] = 'Falta el tiempo que se sostuvo la presión de prueba.';
        }
        $caida = self::num($ph['caida'] ?? '');
        if ($caida && $caida > 0) {
            $h[] = "La presión bajó {$ph['caida']} {$u} durante el sostenimiento (de {$ph['p_inicial']} a {$ph['p_final']} {$u}).";
        }
        if (($ph['manometro_cal'] ?? '') === '') {
            $h[] = 'Falta la vigencia de calibración del manómetro de prueba.';
        } elseif ($fecha !== '' && $ph['manometro_cal'] < substr($fecha, 0, 10)) {
            $h[] = 'El manómetro de prueba tenía la calibración vencida (' . date('d/m/Y', strtotime($ph['manometro_cal'])) . ') en la fecha de inspección.';
        }
        $rango = self::maximo((string)($ph['manometro_rango'] ?? ''));
        if ($rango && $pp && ($rango < 1.5 * $pp - 0.001 || $rango > 4 * $pp + 0.001)) {
            $h[] = "La escala del manómetro ({$ph['manometro_rango']}) no está entre 1.5 y 4 veces la presión de prueba (ASME VIII Div. 1, UG-102).";
        }
        if (in_array($ph['valvula'] ?? '', ['NO OPERATIVA', 'SIN VÁLVULA'], true)) {
            $h[] = 'Válvula de seguridad «' . $ph['valvula'] . '»: el recipiente no debe operar sin una válvula de seguridad operativa.';
        }
        return $h;
    }

    /**
     * Renglones para imprimir (etiqueta → valor), ya escapados para HTML.
     * Lo que no se capturó sale como «NA».
     */
    public static function renglones(?array $ph): array
    {
        $e  = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $na = 'NA';
        if (!$ph) $ph = [];
        $u  = $ph['unidad'] ?? 'psi';
        $conU = fn($v) => trim((string)$v) !== '' ? $e(trim((string)$v) . ' ' . $u) : $na;
        $factor = ($ph['factor'] ?? '') !== '' ? ' (' . $e($ph['factor']) . ' × MAWP)' : '';
        $cal = ($ph['manometro_cal'] ?? '') !== '' ? 'calibración vigente al ' . date('d/m/Y', strtotime($ph['manometro_cal'])) : '';
        $mano = implode(' · ', array_filter([
            ($ph['manometro'] ?? '') !== '' ? 'ID ' . $ph['manometro'] : '',
            ($ph['manometro_rango'] ?? '') !== '' ? 'escala ' . $ph['manometro_rango'] . (preg_match('/[a-z]/i', $ph['manometro_rango']) ? '' : ' ' . $u) : '',
            $cal,
        ]));
        $valv = ($ph['valvula'] ?? '') !== ''
            ? $ph['valvula'] . (($ph['valvula_disparo'] ?? '') !== '' ? ' · disparo a ' . $ph['valvula_disparo'] . ' ' . $u : '')
            : '';
        $medio = trim(($ph['medio'] ?? '') . (($ph['temperatura'] ?? '') !== '' ? ' a ' . $ph['temperatura'] . ' °C' : ''));
        $presiones = (($ph['p_inicial'] ?? '') !== '' || ($ph['p_final'] ?? '') !== '')
            ? $e(($ph['p_inicial'] ?: '—') . ' / ' . ($ph['p_final'] ?: '—') . ' ' . $u)
              . (($ph['caida'] ?? '') !== '' ? ' · caída ' . $e($ph['caida'] . ' ' . $u) : '')
            : $na;
        return [
            ['Presión máxima de trabajo (placa)', 'Maximum allowable working pressure', $conU($ph['mawp'] ?? '')],
            ['Presión de prueba', 'Test pressure', $conU($ph['presion_prueba'] ?? '') . $factor],
            ['Tiempo de sostenimiento', 'Holding time', ($ph['tiempo'] ?? '') !== '' ? $e($ph['tiempo'] . ' min') : $na],
            ['Presión al inicio / al final', 'Initial / final pressure', $presiones],
            ['Medio de prueba', 'Test medium', $medio !== '' ? $e($medio) : $na],
            ['Manómetro de prueba', 'Test gauge', $mano !== '' ? $e($mano) : $na],
            ['Fugas', 'Leaks', ($ph['fugas'] ?? '') !== '' ? $e($ph['fugas']) : $na],
            ['Deformación permanente', 'Permanent deformation', ($ph['deformacion'] ?? '') !== '' ? $e($ph['deformacion']) : $na],
            ['Válvula de seguridad', 'Safety valve', $valv !== '' ? $e($valv) : $na],
        ];
    }

    /** El resultado para imprimir: APROBADA / NO APROBADA / NA. */
    public static function resultado(?array $ph): string
    {
        $r = (string)($ph['resultado'] ?? '');
        return $r !== '' ? $r : 'NA';
    }
}
