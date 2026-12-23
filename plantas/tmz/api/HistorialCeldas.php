<?php
/**
 * El historial de cada celda de la base de ingreso (CDU; cuidado 48): una copia atrasada del Excel no regresa lo más nuevo.
 *
 * Pedido del usuario (19/12/2026): «yo subí la base o el Excel actualizado, pero la otra persona no tiene esas actualizaciones. ¿Qué
 * podríamos hacer para que, aunque él siga trabajando en su misma base, intente subir y sí le deje, obviamente, pero no borre las
 * actualizaciones que ya tenemos?». Pasó ese día: el administrador cargó la base con los DC-3 de 39 personas (hecha sobre la copia de las
 * 07:47) y con eso regresó lo que el auxiliar había cargado de las 08:29 a las 09:17 (6 personas volvieron a amarillo o a rojo).
 *
 * Cada carga anota, de cada celda que cambia (el nombre, la empresa, el cargo y cada requisito: la inducción, el certificado médico, el
 * antidoping, el IMSS, el SUA, cada curso, la sanción, las condiciones de trabajo, el acceso denegado; y si la persona está en la base),
 * el valor que reemplazó (`hasta` = la hora de esa carga) y el de ahora (`desde` = la misma hora, `por` = quién). La hora de la carga es
 * su identidad.
 *
 * Al cargar otro Excel se ve QUÉ CARGAS CONOCE (`conocimiento`): por cada carga, cuántas de sus celdas trae el archivo con el valor que
 * dejó esa carga (la conoce) y cuántas con el valor que esa carga reemplazó (no la conoce). Una carga que el archivo no conoce —le faltan
 * la mayoría de sus cambios; la de la misma cuenta se da por conocida salvo que le falten 3 o más— deja sus celdas como están: SE QUEDA LO
 * MÁS NUEVO. Lo demás que trae el archivo se carga como siempre (son cambios de verdad, también un valor que ya se había tenido: el IMSS
 * que vuelve a estar de alta, una leyenda que se quita). Así dos personas con copias distintas suman lo de cada quien. Las celdas de
 * salud se comparan como vienen en el Excel (`r`): una nueva lectura de fechas no cuenta como un cambio.
 *
 * Tabla personal_celdas (nace completa): clave, campo («nombre», «empresa», «cargo», «in», «me», «ad», «im», «su», «cu:<curso>|<grupo>»,
 * «sa», «ct», «dn», «@base»), huella (sha1 del valor), valor (los primeros 250 caracteres, para revisarlo), desde, hasta (NULL: el de
 * ahora) y por. Una fila por clave, campo y valor (uk_valor).
 */
class HistorialCeldas {
    /** Lo que no es una celda del Excel: lo que trae el archivo (k), la marca «no viene» (nv), las decisiones de fechas (dr, md). */
    const FUERA = ['k', 'nv', 'dr', 'md'];
    const PERSONA = ['nombre', 'empresa', 'cargo'];
    /** El campo que dice si la persona está en la base («1») o no (''). */
    const BASE = '@base';
    /** Una carga de la misma cuenta se da por conocida salvo que al archivo le falten al menos estas celdas de ella. */
    const PROPIA_FALTAN = 3;

    public static function asegurar(PDO $pdo): void {
        static $hecho = false;
        if ($hecho) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS personal_celdas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            clave VARCHAR(40) NOT NULL,
            campo VARCHAR(190) NOT NULL,
            huella CHAR(40) NOT NULL,
            valor VARCHAR(250) NOT NULL DEFAULT '',
            desde DATETIME NULL,
            hasta DATETIME NULL,
            por VARCHAR(150) NOT NULL DEFAULT '',
            UNIQUE KEY uk_valor (clave, campo, huella),
            KEY k_clave (clave)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $hecho = true;
    }

    public static function huella(string $v): string { return sha1($v); }

    private static function normal($v) {
        if (!is_array($v)) return $v;
        unset($v['rv']);
        if (array_keys($v) !== range(0, count($v) - 1)) ksort($v);
        foreach ($v as $k => $x) $v[$k] = self::normal($x);
        return $v;
    }

    private static function claveCurso(array $c): string {
        return 'cu:' . mb_strtoupper((string)$c[0], 'UTF-8') . '|' . (string)($c[1] ?? '');
    }

    /**
     * Las celdas de una persona: campo => valor (texto). $per: nombre, empresa, cargo (sólo los que se pasan); $q: sus requisitos.
     * Una celda vacía no está en la lista (vale '').
     */
    public static function campos(array $per, ?array $q): array {
        $out = [];
        foreach (self::PERSONA as $k) if (array_key_exists($k, $per) && (string)$per[$k] !== '') $out[$k] = (string)$per[$k];
        if (!$q) return $out;
        foreach ($q as $k => $v) {
            if (in_array($k, self::FUERA, true) || $k === 'cu' || $v === null || $v === '' || $v === []) continue;
            // el certificado médico y el antidoping: como vienen en el Excel (la fecha que se decidió depende de la versión de la regla)
            if (in_array($k, ['me', 'ad'], true) && is_array($v) && array_key_exists('r', $v)) { $out[$k] = 'r:' . json_encode($v['r'], JSON_UNESCAPED_UNICODE); continue; }
            $out[$k] = is_array($v) ? json_encode(self::normal($v), JSON_UNESCAPED_UNICODE) : (string)$v;
        }
        foreach ((array)($q['cu'] ?? []) as $c) if (is_array($c) && isset($c[0])) $out[self::claveCurso($c)] = json_encode(array_slice(array_values($c), 2), JSON_UNESCAPED_UNICODE);
        return $out;
    }

    /** Lo que se sabe de cada celda de esas personas: [clave][campo] => ['h' => huella de ahora, 'desde', 'por', 'viejos' => [huella => hasta]]. */
    public static function filas(PDO $pdo, array $claves): array {
        self::asegurar($pdo);
        $out = [];
        foreach (array_chunk(array_values(array_unique(array_map('strval', $claves))), 500) as $parte) {
            if (!$parte) continue;
            $st = $pdo->prepare("SELECT clave, campo, huella, desde, hasta, por FROM personal_celdas WHERE clave IN (" . implode(',', array_fill(0, count($parte), '?')) . ")");
            $st->execute($parte);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $f = &$out[(string)$r['clave']][(string)$r['campo']];
                if ($f === null) $f = ['h' => null, 'desde' => null, 'por' => '', 'viejos' => []];
                if ($r['hasta'] === null) { $f['h'] = (string)$r['huella']; $f['desde'] = (string)$r['desde']; $f['por'] = (string)$r['por']; }
                else $f['viejos'][(string)$r['huella']] = (string)$r['hasta'];
                unset($f);
            }
        }
        return $out;
    }

    /**
     * Qué cargas conoce un archivo. $personas [clave => [campos del archivo, campos de ahora]] (las que vienen y ya estaban); $fuera
     * [clave] (están en la base y no vienen). Regresa [hora de la carga => ['conoce' => n, 'faltan' => n, 'por' => quién]].
     */
    public static function evidencia(array $personas, array $fuera, array $F): array {
        $ev = [];
        $sumar = function (string $t, string $por, string $que) use (&$ev) {
            if (!isset($ev[$t])) $ev[$t] = ['conoce' => 0, 'faltan' => 0, 'por' => $por];
            $ev[$t][$que]++;
        };
        foreach ($personas as $c => [$cn, $ca]) {
            foreach ($F[$c] ?? [] as $k => $f) {
                if ($f['h'] === null || $f['desde'] === null) continue;
                $va = $k === self::BASE ? '1' : (string)($ca[$k] ?? '');
                if (self::huella($va) !== $f['h']) continue;             // la base cambió fuera de una carga (a mano): no dice nada
                $vn = $k === self::BASE ? '1' : (string)($cn[$k] ?? '');
                if ($vn === $va) $sumar($f['desde'], $f['por'], 'conoce');
                elseif (($f['viejos'][self::huella($vn)] ?? null) === $f['desde']) $sumar($f['desde'], $f['por'], 'faltan');
            }
        }
        foreach ($fuera as $c) {
            $f = $F[(string)$c][self::BASE] ?? null;
            if ($f && $f['h'] === self::huella('1') && $f['desde'] !== null) $sumar($f['desde'], $f['por'], 'faltan');
        }
        return $ev;
    }

    /** ¿El archivo conoce esa carga? (la mayoría de sus cambios; la de la misma cuenta, salvo que le falten PROPIA_FALTAN o más) */
    public static function conoce(array $e, string $quien): bool {
        if ($e['conoce'] >= $e['faltan']) return true;
        return $e['por'] === $quien && $e['faltan'] < self::PROPIA_FALTAN;
    }

    /**
     * Junta lo que trae el Excel de UNA persona con lo que ya está: la celda cuyo valor de ahora lo dejó una carga que el archivo no
     * conoce ($noConoce [hora => true]) se queda como está. $x: el renglón ($define dice si la hoja trae esa columna), $qn: sus requisitos
     * (ya decididos), $e: lo de la base, $qa: sus requisitos guardados, $Fc: filas($pdo)[$clave].
     * Regresa ['x' => el renglón, 'q' => los requisitos, 'campos' => [campo => [excel, queda, hora de la carga, por]]].
     */
    public static function fusionar(array $x, ?array $qn, array $e, ?array $qa, array $Fc, array $noConoce, callable $define): array {
        $perN = []; foreach (self::PERSONA as $k) if ($k === 'nombre' || $define($x, $k)) $perN[$k] = (string)$x[$k];
        $cn = self::campos($perN, $qn);
        $ca = self::campos(['nombre' => (string)$e['nombre'], 'empresa' => (string)$e['empresa'], 'cargo' => (string)$e['cargo']], $qa);
        $quedan = [];
        foreach ($Fc as $k => $f) {
            if ($k === self::BASE || $f['h'] === null || !isset($noConoce[(string)$f['desde']])) continue;
            if (in_array($k, self::PERSONA, true) && !array_key_exists($k, $perN)) continue;   // la hoja no trae esa columna: no la toca
            if ($qn === null && !in_array($k, self::PERSONA, true)) continue;                  // sin requisitos en el archivo: no se tocan
            $vn = (string)($cn[$k] ?? ''); $va = (string)($ca[$k] ?? '');
            if ($vn === $va || self::huella($va) !== $f['h']) continue;
            $quedan[$k] = [$vn, $va, (string)$f['desde'], (string)$f['por']];
        }
        if (!$quedan) return ['x' => $x, 'q' => $qn, 'campos' => []];
        foreach ($quedan as $k => $_) {
            if (in_array($k, self::PERSONA, true)) { $x[$k] = (string)$e[$k]; if ($k !== 'nombre') $x[$k === 'empresa' ? 'ce' : 'cc'] = true; continue; }
            if (strpos($k, 'cu:') === 0) {
                $cu = [];
                foreach ((array)($qn['cu'] ?? []) as $c) if (!(is_array($c) && self::claveCurso($c) === $k)) $cu[] = $c;
                foreach ((array)($qa['cu'] ?? []) as $c) if (is_array($c) && self::claveCurso($c) === $k) $cu[] = $c;
                if ($cu) $qn['cu'] = $cu; else unset($qn['cu']);
                continue;
            }
            if (is_array($qa) && array_key_exists($k, $qa)) $qn[$k] = $qa[$k];
            else unset($qn[$k]);
        }
        // los cursos en el orden en que ya estaban (así, si sólo se quedó lo de antes, no cambia nada de lo guardado)
        if (isset($qn['cu']) && is_array($qa) && !empty($qa['cu'])) {
            $pos = []; foreach (array_values((array)$qa['cu']) as $i => $c) if (is_array($c) && isset($c[0])) $pos[self::claveCurso($c)] = $i;
            $orden = []; foreach (array_values($qn['cu']) as $i => $c) $orden[] = [$pos[is_array($c) && isset($c[0]) ? self::claveCurso($c) : ''] ?? 1000 + $i, $c];
            usort($orden, fn($a, $b) => $a[0] <=> $b[0]);
            $qn['cu'] = array_column($orden, 1);
        }
        // lo que trae el archivo (k) incluye lo que se quedó de antes
        if (is_array($qa) && isset($qa['k']) && is_array($qn)) $qn['k'] = array_values(array_unique(array_merge((array)($qn['k'] ?? []), array_values(array_intersect((array)$qa['k'], array_keys($quedan))))));
        // las decisiones de fechas (dr) de lo que se quedó, las de antes
        if (is_array($qn) && is_array($qa)) {
            $dr = (array)($qn['dr'] ?? []);
            foreach ($quedan as $k => $_) {
                $kd = $k === 'in' ? 'in' : (strpos($k, 'cu:') === 0 ? 'cu:' . explode('|', substr($k, 3))[0] : null);
                if ($kd === null) continue;
                foreach ([$kd, mb_strtoupper($kd, 'UTF-8')] as $kk) { unset($dr[$kk]); if (isset($qa['dr'][$kk])) $dr[$kk] = $qa['dr'][$kk]; }
            }
            if ($dr) $qn['dr'] = $dr; else unset($qn['dr']);
            // si del archivo no queda nada distinto, lo guardado tal cual (nada que volver a guardar); si no, en el orden de lo guardado
            if (self::campos([], $qn) === self::campos([], $qa)) $qn = $qa;
            else {
                $orden = [];
                foreach ($qa as $k => $_) if (array_key_exists($k, $qn)) $orden[$k] = $qn[$k];
                foreach ($qn as $k => $v) if (!array_key_exists($k, $orden)) $orden[$k] = $v;
                $qn = $orden;
            }
        }
        return ['x' => $x, 'q' => $qn, 'campos' => $quedan];
    }

    /** La hora de una carga nueva: la de ahora o, si otra carga ya usó ese segundo (o uno después), el siguiente (la hora es su identidad). */
    public static function horaNueva(PDO $pdo): string {
        self::asegurar($pdo);
        $t = ControlAccesos::ahora();
        $u = $pdo->query("SELECT GREATEST(COALESCE(MAX(desde), '2000-01-01'), COALESCE(MAX(hasta), '2000-01-01')) FROM personal_celdas")->fetchColumn();
        if ($u && strtotime((string)$u) >= $t) $t = strtotime((string)$u) + 1;
        return date('Y-m-d H:i:s', $t);
    }

    /**
     * Anota lo que cambió con una carga: $cambios [clave => [antes (campos), después (campos)]]. El valor de antes queda reemplazado (hasta
     * = $cuando) y el de después es el de ahora (desde = $cuando, por).
     */
    public static function anotar(PDO $pdo, array $cambios, string $por, string $cuando): int {
        if (!$cambios) return 0;
        self::asegurar($pdo);
        $viejo = $pdo->prepare("INSERT INTO personal_celdas (clave, campo, huella, valor, desde, hasta, por) VALUES (?, ?, ?, ?, NULL, ?, ?)
                                ON DUPLICATE KEY UPDATE hasta = VALUES(hasta)");
        $nuevo = $pdo->prepare("INSERT INTO personal_celdas (clave, campo, huella, valor, desde, hasta, por) VALUES (?, ?, ?, ?, ?, NULL, ?)
                                ON DUPLICATE KEY UPDATE desde = VALUES(desde), hasta = NULL, por = VALUES(por)");
        $n = 0;
        foreach ($cambios as $c => [$antes, $despues]) {
            foreach (array_unique(array_merge(array_keys($antes), array_keys($despues))) as $k) {
                $va = (string)($antes[$k] ?? ''); $vd = (string)($despues[$k] ?? '');
                if ($va === $vd) continue;
                $viejo->execute([(string)$c, mb_substr((string)$k, 0, 190), self::huella($va), mb_substr($va, 0, 250), $cuando, mb_substr($por, 0, 150)]);
                $nuevo->execute([(string)$c, mb_substr((string)$k, 0, 190), self::huella($vd), mb_substr($vd, 0, 250), $cuando, mb_substr($por, 0, 150)]);
                $n++;
            }
        }
        return $n;
    }

    /**
     * Sembrar (sólo desde la terminal del servidor: api/sembrar_historial.php): lo de ahora queda como lo que dejó una carga a la hora
     * $cuando (la de la copia vieja del Excel) que esa copia no conoce. Así esa copia, si alguien la vuelve a subir, no regresa nada. No
     * cambia la base. $viejas [clave => [campos de la copia, campos de ahora]]; $fuera [clave] (están en la base y no en esa copia).
     */
    public static function sembrar(PDO $pdo, array $viejas, array $fuera, string $cuando, string $por): array {
        $cambios = [];
        foreach ($viejas as $c => [$cn, $ca]) if ($cn !== $ca) $cambios[$c] = [$cn, $ca];
        foreach ($fuera as $c) $cambios[(string)$c] = [[], [self::BASE => '1']];
        self::asegurar($pdo);
        // (sólo las celdas que todavía no tienen historial con el valor de ahora: lo que ya anotó una carga se queda)
        $F = self::filas($pdo, array_keys($cambios));
        $celdas = 0; $personas = 0;
        foreach ($cambios as $c => [$cn, $ca]) {
            $sol = [[], []];
            foreach (array_unique(array_merge(array_keys($cn), array_keys($ca))) as $k) {
                $va = (string)($ca[$k] ?? ''); $vn = (string)($cn[$k] ?? '');
                if ($va === $vn || (($F[$c][$k]['h'] ?? null) === self::huella($va))) continue;
                $sol[0][$k] = $vn; $sol[1][$k] = $va;
            }
            if (!$sol[1] && !$sol[0]) continue;
            $celdas += self::anotar($pdo, [$c => $sol], $por, $cuando);
            $personas++;
        }
        return ['celdas' => $celdas, 'personas' => $personas];
    }
}
