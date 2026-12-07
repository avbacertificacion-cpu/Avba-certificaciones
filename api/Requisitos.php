<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — requisitos de ingreso de cada persona

   La base de ingreso del cliente (CDU: «GE Y SUS CONTRATISTAS») trae, junto al carnet, el nombre y la empresa, la SALUD
   (certificado médico y antidoping), la INDUCCIÓN de ingreso (fecha, calificación y vigencia), los CURSOS DC-3 de cada
   persona con su vigencia (alturas, espacio confinado, izaje, montacargas, andamiero, LOTO…) y sus SANCIONES. Se leen al
   cargar el Excel en «Personal y permisos» (Personal::importar; también la copia automática de Drive) por el título de cada
   columna —y, para el nombre del grupo de un curso, el renglón de arriba («IZAJE», «OTROS»)—, se guardan por persona
   (tabla personal_requisitos: una fila por clave, los datos en JSON) y viajan a los teléfonos con la copia de la base
   (PADRON_CAJA): la caseta avisa SIN SEÑAL al leer la credencial en una ENTRADA (lo vencido o lo que falta, lo que vence
   pronto y lo vigente). Lo que viene sólo con su fecha dura lo que dice la regla `ingreso` de api/accesos-tarjeta.json
   (cada planta la puede cambiar en su archivo: tarjeta.ingreso). El N° IMSS, el SUA y el teléfono no se leen.

   Los datos de una persona (`q`, también en el teléfono):
     k  qué requisitos trae el archivo: 'in' inducción, 'me' certificado médico, 'ad' antidoping (sin la columna, no se avisa)
     in {f: fecha, c: calificación, v: vigencia}   me / ad {f: fecha} o {t: texto, p. ej. «VENCIDO»}
     cu [[nombre, grupo, fecha, vigencia]]          sa sanciones (texto)          hs calificación del examen HSE (texto)
   ══════════════════════════════════════════════════════════════ */
require_once __DIR__ . '/Planta.php';

final class Requisitos {
    public const MAX_CURSOS = 40;

    public static function asegurar(PDO $pdo): void {
        static $hecho = false;
        if ($hecho) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS personal_requisitos (
            clave VARCHAR(40) NOT NULL PRIMARY KEY,
            codigo VARCHAR(40) NOT NULL DEFAULT '',
            datos MEDIUMTEXT NOT NULL,
            huella CHAR(40) NOT NULL DEFAULT '',
            actualizado DATETIME NOT NULL,
            actualizado_por VARCHAR(150) NOT NULL DEFAULT ''
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $hecho = true;
    }

    /** Las reglas: cuántos meses dura lo que viene sólo con su fecha y con cuántos días antes se avisa que vence. */
    public static function reglas(): array {
        static $r = null;
        if ($r !== null) return $r;
        $r = ['induccion' => ['meses' => 6, 'avisoDias' => 15], 'certificadoMedico' => ['meses' => 12, 'avisoDias' => 15],
              'antidoping' => ['meses' => 6, 'avisoDias' => 15], 'cursos' => ['meses' => 12, 'avisoDias' => 30]];
        $j = @file_get_contents(__DIR__ . '/accesos-tarjeta.json');
        $g = is_string($j) ? json_decode($j, true) : null;
        foreach ([$g['ingreso'] ?? null, Planta::datos()['tarjeta']['ingreso'] ?? null] as $capa) {
            if (!is_array($capa)) continue;
            foreach ($r as $k => $v) foreach ($v as $kk => $_)
                if (isset($capa[$k][$kk]) && is_numeric($capa[$k][$kk])) $r[$k][$kk] = max(0, min(120, (int)$capa[$k][$kk]));
        }
        return $r;
    }

    private static function norma($t): string {
        return trim((string)preg_replace('/\s+/', ' ', (string)preg_replace('/[^A-Z0-9Ñ ]+/u', ' ', textoEstandar((string)$t))));
    }
    /** El nombre de un curso como se enseña: el título de su columna sin «DC-3» y en mayúsculas («DC-3 ALTURAS» → «ALTURAS»). */
    private static function nombreCurso(string $t): string {
        $t = trim((string)preg_replace('/\s+/u', ' ', $t));
        $t = trim((string)preg_replace('/(^|\s)DC\s*-?\s*3(?=\s|$)/iu', ' ', $t));
        return mb_substr(mb_strtoupper(trim((string)preg_replace('/\s+/u', ' ', $t)), 'UTF-8'), 0, 80);
    }

    /**
     * Qué columna es qué, por su título ($titulos) y el renglón de arriba ($grupos: el nombre de cada grupo va en la primera
     * columna del grupo, como en una celda combinada). [] si el archivo no trae requisitos de ingreso.
     */
    public static function columnas(array $titulos, array $grupos = []): array {
        $c = ['in' => [], 'me' => -1, 'ad' => -1, 'sa' => [], 'hs' => -1, 'cu' => []];
        $grupo = ''; $despues = false;
        foreach ($titulos as $i => $t0) {
            $g = trim((string)preg_replace('/\s+/u', ' ', (string)($grupos[$i] ?? '')));
            if ($g !== '') $grupo = $g;
            $t = self::norma($t0);
            if ($t === '') continue;
            $p = ' ' . $t . ' ';
            if (preg_match('/ (NSS|IMSS|SEGURO SOCIAL|CURP|RFC|TELEFONO|CELULAR|CORREO|SUA|NOMBRE|EMPRESA|PUESTO|CARGO|CARNET|GAFETE|CREDENCIAL) /', $p)) continue;
            if (strpos($t, 'INDUCCION') !== false) {
                if (strpos($t, 'VIGENCIA') !== false || strpos($t, 'VENCE') !== false) $c['in']['v'] = $i;
                elseif (strpos($t, 'CALIFICACION') !== false || strpos($t, 'RESULTADO') !== false) $c['in']['c'] = $i;
                else $c['in']['f'] = $i;
                $despues = true;
                continue;
            }
            if (preg_match('/ANTI ?DOPING|DOPING/', $t)) { $c['ad'] = $i; $despues = true; continue; }
            $gn = self::norma($grupo);
            if ((strpos($gn, 'SALUD') !== false || strpos($gn, 'MEDIC') !== false) && preg_match('/CERTIFICADO|EXAMEN|MEDIC|APROBADO/', $t)
                || preg_match('/^(CERTIFICADO MEDICO|EXAMEN MEDICO)/', $t)) { $c['me'] = $i; $despues = true; continue; }
            if (strpos($t, 'SANCION') !== false || strpos($t, 'SUSPENSION') !== false) { $c['sa'][] = $i; continue; }
            if (strpos($t, 'EXAMEN HSE') !== false || strpos($t, 'CALIFICACION DE EXAMEN') !== false) { $c['hs'] = $i; continue; }
            if (strpos($t, 'VIGENCIA') === 0 || strpos($t, 'VENCIMIENTO') === 0) {         // la vigencia del curso de la columna anterior
                $u = count($c['cu']) - 1;
                if ($u >= 0 && $c['cu'][$u][2] === $i - 1 && $c['cu'][$u][3] < 0) $c['cu'][$u][3] = $i;
                continue;
            }
            if (preg_match('/^(OBSERVACIONES|COMENTARIOS|NOTAS|ESTATUS|STATUS|FIRMA|FOTO|TIPO DE TRABAJO|AREA|DEPARTAMENTO)/', $t)) continue;
            // Un curso: un DC-3, una NOM, un certificado o cualquier columna después de la salud y la inducción
            if ($despues || preg_match('/(^| )(DC ?3|NOM \d|CURSO|CERTIFICADO|CAPACITACION)( |$)/', $t))
                $c['cu'][] = [self::nombreCurso((string)$t0), mb_strtoupper(mb_substr($grupo, 0, 60), 'UTF-8'), $i, -1];
        }
        $hay = $c['in'] || $c['me'] >= 0 || $c['ad'] >= 0;
        return $hay ? $c : [];
    }

    /** «AAAA-MM-DD» de una fecha de Excel (número de serie), «dd/mm/aaaa» (también «23.08-26») o «aaaa-mm-dd»; null si no es. */
    public static function fecha($v): ?string {
        $v = trim((string)$v);
        if ($v === '') return null;
        if (preg_match('/^\d{5}(\.\d+)?$/', $v)) {
            $n = (int)floor((float)$v);
            if ($n < 20000 || $n > 80000) return null;
            return (new DateTime('1899-12-30'))->modify('+' . $n . ' days')->format('Y-m-d');
        }
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $v, $m)) return checkdate((int)$m[2], (int)$m[3], (int)$m[1]) ? sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]) : null;
        if (preg_match('/^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2}|\d{4})$/', $v, $m)) {
            $a = strlen($m[3]) === 2 ? 2000 + (int)$m[3] : (int)$m[3];
            return checkdate((int)$m[2], (int)$m[1], $a) ? sprintf('%04d-%02d-%02d', $a, $m[2], $m[1]) : null;
        }
        return null;
    }
    /**
     * ¿El resultado dice que NO pasó? (el antidoping «DENEGADO» o «POSITIVO», el certificado «NO APTO», «RECHAZADO»…): cuenta como
     * vencido (✖, la entrada en amarillo). «APTO CONDICIONADO» o «NEGATIVO» no: se enseñan como aviso. La caseta usa la misma regla
     * (negativoSalud de accesos.html). En la base de ingreso de CDU hay quien trae «DENEGADO» en las dos columnas.
     */
    public static function negativo(string $t): bool {
        return (bool)preg_match('/DENEGAD|NEGADO|NO ?APTO|RECHAZAD|POSITIV|REPROBAD|NO ?APROBAD/u', mb_strtoupper($t, 'UTF-8'));
    }
    /**
     * Lo que dice una celda de salud con «NA», «N/A» o «NO APLICA»: a esa persona no se le pide (respuesta del usuario: «NA» significa
     * «No aplica»; en la base de CDU, la gente de la ambulancia). La caseta no lo avisa: «Antidoping: no aplica».
     */
    public const NO_APLICA = 'NO APLICA';
    /**
     * Fechas de salud escritas MES/DÍA (sólo la planta con la regla `fechasMesDia`: CDU). En la base de ingreso del cliente el
     * certificado médico y el antidoping vienen mezclados: unos «dd/mm/aaaa» y otros «mm/dd/aaaa» (también en la misma columna y la
     * misma empresa), y Excel convierte «12/03/2026» (3 de diciembre) en el 12 de marzo: la caseta los daba por VENCIDOS (pedido del
     * usuario: «necesito que sean las fechas correctas y en efecto están vigentes… me está marcando muchos vencimientos»).
     *  1) Un texto «a/b/aaaa» con b > 12 sólo puede ser mes/día: se lee así (antes no se entendía y salía como aviso).
     *  2) Una fecha que se puede leer de las dos formas (día y mes de 1 a 12 y distintos) se lee al revés SÓLO si así no está en el
     *     futuro y está vigente, y como viene ya venció o está en el futuro (un examen no puede ser de mañana). Si como viene está
     *     vigente, se queda como viene. En la base del cliente, el 12 como día aparece 180 veces y cualquier otro ~10: era diciembre.
     * Se marca `md` (la revisión de la carga dice cuántas se leyeron así). ATC no la tiene: sus fechas se leen como siempre.
     */
    public static function fechasMesDia(): bool { return (Planta::datos()['fechasMesDia'] ?? false) === true; }
    private static function fechaSalud(string $v, int $meses, string $hoy): ?array {
        if (preg_match('/^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2}|\d{4})$/', $v, $m) && (int)$m[2] > 12 && (int)$m[1] >= 1 && (int)$m[1] <= 12) {
            $a = strlen($m[3]) === 2 ? 2000 + (int)$m[3] : (int)$m[3];
            return checkdate((int)$m[1], (int)$m[2], $a) ? ['f' => sprintf('%04d-%02d-%02d', $a, $m[1], $m[2]), 'md' => 1] : null;
        }
        $f = self::fecha($v);
        if (!$f) return null;
        [$a, $mes, $dia] = array_map('intval', explode('-', $f));
        if ($dia > 12 || $dia === $mes) return ['f' => $f];
        $alReves = sprintf('%04d-%02d-%02d', $a, $dia, $mes);
        $vigente = fn(string $x) => self::masMeses($x, $meses) >= $hoy;
        if ($alReves <= $hoy && $vigente($alReves) && ($f > $hoy || !$vigente($f))) return ['f' => $alReves, 'md' => 1];
        return ['f' => $f];
    }
    /** Una celda de salud: {f: fecha} | {t: texto} (también {t: «NO APLICA»}) | null (vacía, «-» o «.»: no lo tiene). */
    private static function valor($v, ?int $meses = null, ?string $hoy = null): ?array {
        $v = trim((string)preg_replace('/\s+/u', ' ', (string)$v));
        if ($v === '' || preg_match('/^(-+|\.)$/', $v)) return null;
        if (preg_match('/^(N ?\/ ?A|N\.? ?A\.?|NO APLICA)$/i', $v)) return ['t' => self::NO_APLICA];
        if ($meses !== null && $hoy !== null && ($x = self::fechaSalud($v, $meses, $hoy))) return $x;
        $f = self::fecha($v);
        if ($f) return ['f' => $f];
        return ['t' => preg_match('/VENCID/i', $v) ? 'VENCIDO' : mb_substr(mb_strtoupper($v, 'UTF-8'), 0, 60)];
    }

    /** Los requisitos de un renglón del Excel (ver arriba). */
    public static function deRenglon(array $r, array $c): array {
        $cel = fn(int $i) => $i >= 0 ? trim((string)($r[$i] ?? '')) : '';
        $q = ['k' => []];
        if ($c['in']) {
            $q['k'][] = 'in'; $x = [];
            foreach (['f', 'v'] as $s) if (isset($c['in'][$s]) && ($f = self::fecha($cel($c['in'][$s])))) $x[$s] = $f;
            if (isset($c['in']['c']) && ($t = $cel($c['in']['c'])) !== '') $x['c'] = mb_substr(mb_strtoupper($t, 'UTF-8'), 0, 40);
            if ($x) $q['in'] = $x;
        }
        $md = self::fechasMesDia();
        $hoy = $md ? date('Y-m-d', class_exists('ControlAccesos') ? ControlAccesos::ahora() : time()) : null;
        foreach (['me' => 'certificadoMedico', 'ad' => 'antidoping'] as $k => $rk) {
            if ($c[$k] < 0) continue;
            $q['k'][] = $k;
            if ($v = self::valor($cel($c[$k]), $md ? self::reglas()[$rk]['meses'] : null, $hoy)) $q[$k] = $v;
        }
        foreach ($c['cu'] as [$n, $g, $i, $iv]) {
            $f = self::fecha($cel($i)) ?? ''; $v = $iv >= 0 ? (self::fecha($cel($iv)) ?? '') : '';
            if ($f !== '' || $v !== '') $q['cu'][] = [$n, $g, $f, $v];
            if (count($q['cu'] ?? []) >= self::MAX_CURSOS) break;
        }
        $sa = array_values(array_filter(array_map(fn($i) => $cel($i), $c['sa']), fn($x) => $x !== '' && !preg_match('/^(N ?\/ ?A|NA|NO|NINGUNA?|-+|0)$/i', $x)));
        if ($sa) $q['sa'] = mb_substr(mb_strtoupper(implode(' · ', $sa), 'UTF-8'), 0, 200);
        if (($h = $cel($c['hs'])) !== '') $q['hs'] = mb_substr(mb_strtoupper($h, 'UTF-8'), 0, 40);
        return $q;
    }

    /* ── El estado (la misma regla en la caseta: estadoRequisitos de accesos.html) ── */
    private static function masMeses(string $f, int $m): string { return (new DateTime($f))->modify('+' . $m . ' months')->format('Y-m-d'); }
    private static function dias(string $a, string $b): int { return (int)round((strtotime($b . ' 12:00') - strtotime($a . ' 12:00')) / 86400); }
    private static function dmy(string $f): string { return substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4); }

    /**
     * Cómo está cada requisito hoy: [[k, nivel, texto]] con nivel mal (vencido, falta o no aprobada: la pantalla en amarillo)
     * | aviso (vence pronto, o un dato que no se entiende) | bien.
     */
    public static function estado(array $q, string $hoy, ?array $reglas = null): array {
        $R = $reglas ?? self::reglas();
        $k = $q['k'] ?? [];
        $out = [];
        if (in_array('in', $k, true)) {
            $i = $q['in'] ?? [];
            if (!$i) $out[] = ['in', 'mal', 'SIN INDUCCIÓN'];
            elseif (($i['c'] ?? '') !== '' && stripos($i['c'], 'APROB') === false) $out[] = ['in', 'mal', 'INDUCCIÓN NO APROBADA (' . $i['c'] . ')'];
            else {
                $v = $i['v'] ?? (isset($i['f']) ? self::masMeses($i['f'], $R['induccion']['meses']) : '');
                if ($v === '') $out[] = ['in', 'aviso', 'Inducción aprobada, sin fecha'];
                elseif ($v < $hoy) $out[] = ['in', 'mal', 'INDUCCIÓN VENCIDA (' . self::dmy($v) . ')'];
                elseif (self::dias($hoy, $v) <= $R['induccion']['avisoDias']) $out[] = ['in', 'aviso', 'Inducción: vence el ' . self::dmy($v)];
                else $out[] = ['in', 'bien', 'Inducción vigente hasta ' . self::dmy($v)];
            }
        }
        foreach (['me' => ['certificadoMedico', 'CERTIFICADO MÉDICO', 'Certificado médico'], 'ad' => ['antidoping', 'ANTIDOPING', 'Antidoping']] as $kk => [$rk, $T, $t]) {
            if (!in_array($kk, $k, true)) continue;
            $x = $q[$kk] ?? null;
            if (!$x) { $out[] = [$kk, 'mal', 'SIN ' . $T]; continue; }
            if (isset($x['t'])) {
                $out[] = $x['t'] === 'VENCIDO' ? [$kk, 'mal', $T . ' VENCIDO']
                       : ($x['t'] === self::NO_APLICA ? [$kk, 'bien', $t . ': no aplica']
                       : (self::negativo($x['t']) ? [$kk, 'mal', $T . ': ' . $x['t']] : [$kk, 'aviso', $t . ': «' . $x['t'] . '»']));
                continue;
            }
            $v = self::masMeses($x['f'], $R[$rk]['meses']);
            if ($v < $hoy) $out[] = [$kk, 'mal', $T . ' VENCIDO (es del ' . self::dmy($x['f']) . ')'];
            elseif (self::dias($hoy, $v) <= $R[$rk]['avisoDias']) $out[] = [$kk, 'aviso', $t . ': vence el ' . self::dmy($v)];
            else $out[] = [$kk, 'bien', $t . ' vigente hasta ' . self::dmy($v)];
        }
        if (($q['sa'] ?? '') !== '') $out[] = ['sa', 'mal', 'SANCIÓN: ' . $q['sa']];
        return $out;
    }
    /** Un curso hoy: [nombre, grupo, fecha, vigencia (la suya o la calculada), estado vigente | por_vencer | vencido, calculada]. */
    public static function curso(array $c, string $hoy, ?array $reglas = null): array {
        $R = ($reglas ?? self::reglas())['cursos'];
        [$n, $g, $f, $v] = $c + [1 => '', 2 => '', 3 => ''];
        $calc = false;
        if ($v === '' && $f !== '') { $v = self::masMeses($f, $R['meses']); $calc = true; }
        $e = $v === '' ? 'vigente' : ($v < $hoy ? 'vencido' : (self::dias($hoy, $v) <= $R['avisoDias'] ? 'por_vencer' : 'vigente'));
        return [$n, $g, $f, $v, $e, $calc];
    }

    /* ── Guardar y leer ── */
    public static function huella(array $q): string { return sha1(json_encode($q, JSON_UNESCAPED_UNICODE)); }

    /** Guarda los requisitos de varias personas [clave => [codigo, q]] (sólo los que cambiaron); regresa cuántos cambiaron. */
    public static function guardar(PDO $pdo, array $porClave, string $quien): int {
        if (!$porClave) return 0;
        self::asegurar($pdo);
        $antes = [];
        foreach (array_chunk(array_map('strval', array_keys($porClave)), 500) as $parte) {
            $st = $pdo->prepare("SELECT clave, huella FROM personal_requisitos WHERE clave IN (" . implode(',', array_fill(0, count($parte), '?')) . ")");
            $st->execute($parte);
            foreach ($st->fetchAll(PDO::FETCH_KEY_PAIR) as $c => $h) $antes[(string)$c] = (string)$h;
        }
        $ins = $pdo->prepare("INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado, actualizado_por) VALUES (?, ?, ?, ?, NOW(), ?)
                              ON DUPLICATE KEY UPDATE codigo = VALUES(codigo), datos = VALUES(datos), huella = VALUES(huella), actualizado = NOW(),
                                actualizado_por = VALUES(actualizado_por)");
        $n = 0;
        foreach ($porClave as $c => [$codigo, $q]) {
            $h = self::huella($q);
            if (($antes[(string)$c] ?? '') === $h) continue;
            $ins->execute([(string)$c, (string)$codigo, json_encode($q, JSON_UNESCAPED_UNICODE), $h, mb_substr($quien, 0, 150)]);
            $n++;
        }
        return $n;
    }
    /** ¿Cambiarían? Cuántas de esas personas traen requisitos distintos a los guardados (para la revisión de la carga). */
    public static function cuantosCambian(PDO $pdo, array $porClave): int {
        if (!$porClave) return 0;
        self::asegurar($pdo);
        $antes = [];
        foreach (array_chunk(array_map('strval', array_keys($porClave)), 500) as $parte) {
            $st = $pdo->prepare("SELECT clave, huella FROM personal_requisitos WHERE clave IN (" . implode(',', array_fill(0, count($parte), '?')) . ")");
            $st->execute($parte);
            foreach ($st->fetchAll(PDO::FETCH_KEY_PAIR) as $c => $h) $antes[(string)$c] = (string)$h;
        }
        $n = 0;
        foreach ($porClave as $c => [, $q]) if (($antes[(string)$c] ?? '') !== self::huella($q)) $n++;
        return $n;
    }
    /** Los requisitos guardados: clave → q (de todas o de esas claves). */
    public static function de(PDO $pdo, ?array $claves = null): array {
        try {
            self::asegurar($pdo);
            if ($claves !== null) {
                if (!$claves) return [];
                $st = $pdo->prepare("SELECT clave, datos FROM personal_requisitos WHERE clave IN (" . implode(',', array_fill(0, count($claves), '?')) . ")");
                $st->execute(array_map('strval', array_values($claves)));
            } else $st = $pdo->query("SELECT clave, datos FROM personal_requisitos");
            $out = [];
            foreach ($st->fetchAll(PDO::FETCH_KEY_PAIR) as $c => $d) { $q = json_decode((string)$d, true); if (is_array($q)) $out[(string)$c] = $q; }
            return $out;
        } catch (\Throwable $e) { return []; }
    }

    /** Lo que dice la revisión de una carga: cuántos traen cada cosa y cómo están hoy. */
    public static function resumen(array $qs, string $hoy): array {
        $r = ['personas' => count($qs), 'cursos' => 0, 'induccion_vigente' => 0, 'sin_induccion' => 0, 'induccion_vencida' => 0,
              'medico_vencido' => 0, 'sin_medico' => 0, 'medico_denegado' => 0, 'antidoping_vencido' => 0, 'sin_antidoping' => 0,
              'antidoping_denegado' => 0, 'medico_no_aplica' => 0, 'antidoping_no_aplica' => 0, 'con_sancion' => 0, 'fechas_mes_dia' => 0];
        foreach ($qs as $q) {
            $r['cursos'] += count($q['cu'] ?? []);
            foreach (['me', 'ad'] as $kk) if (!empty($q[$kk]['md'])) $r['fechas_mes_dia']++;
            foreach (['me' => 'medico_no_aplica', 'ad' => 'antidoping_no_aplica'] as $kk => $nom) if (($q[$kk]['t'] ?? '') === self::NO_APLICA) $r[$nom]++;
            foreach (self::estado($q, $hoy) as [$k, $nivel, $t]) {
                if ($k === 'in') { if ($nivel === 'mal' && strpos($t, 'SIN') === 0) $r['sin_induccion']++; elseif ($nivel === 'mal') $r['induccion_vencida']++; else $r['induccion_vigente']++; }
                elseif ($k === 'me' && $nivel === 'mal') $r[strpos($t, 'SIN') === 0 ? 'sin_medico' : (self::negativo($q['me']['t'] ?? '') ? 'medico_denegado' : 'medico_vencido')]++;
                elseif ($k === 'ad' && $nivel === 'mal') $r[strpos($t, 'SIN') === 0 ? 'sin_antidoping' : (self::negativo($q['ad']['t'] ?? '') ? 'antidoping_denegado' : 'antidoping_vencido')]++;
                elseif ($k === 'sa') $r['con_sancion']++;
            }
        }
        return $r;
    }

    /** Para «Buscar persona»: sus requisitos de hoy y sus cursos (vigentes primero). null si no tiene. */
    public static function dePersona(PDO $pdo, string $clave): ?array {
        $q = self::de($pdo, [$clave])[$clave] ?? null;
        if (!$q) return null;
        $hoy = date('Y-m-d', class_exists('ControlAccesos') ? ControlAccesos::ahora() : time());
        $cursos = array_map(fn($c) => self::curso($c, $hoy), $q['cu'] ?? []);
        $orden = ['vigente' => 0, 'por_vencer' => 1, 'vencido' => 2];
        usort($cursos, fn($a, $b) => [$orden[$a[4]], $a[0]] <=> [$orden[$b[4]], $b[0]]);
        return ['q' => $q, 'estado' => self::estado($q, $hoy), 'cursos' => $cursos, 'examen_hse' => $q['hs'] ?? ''];
    }
}
