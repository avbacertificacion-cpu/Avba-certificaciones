<?php
/* ══════════════════════════════════════════════════════════════
   LOS DOCUMENTOS DE EJEMPLO del área de pruebas (cuidado 63; api/AreaPruebas.php)

   Para que el cliente vea cómo se suben y cómo se validan sin buscar papeles ni usar los de una persona de verdad: aquí se dibujan, con la
   fecha de hoy, los documentos de la lista (DOC_TIPOS). Son hojas inventadas, sin escudos ni formatos de ninguna dependencia, y cada una lo dice
   de lado a lado: «EJEMPLO · SIN VALIDEZ».

   AreaEjemplos::hacer($tipo, $empresa, $persona, $caso) → ['hojas' => [[nombre, jpg]…], 'fecha', 'vence', 'texto']
     $caso   bien      como debe ser
             vencido   su fecha ya pasó: el sistema no lo deja subir (sólo los que vencen)
             otra      es de otra persona (o de otra empresa): se recibe y la revisión lo regresa
             grande    (sólo el SUA) correcto, en PDF y con 300 personas: aunque sólo unas trabajen en la planta
             falta     (SUA y carta responsiva) correcto, pero sin una persona de la empresa: se ve quién no viene (cuidado 64)
             borroso   una foto que no se lee
             valorar   (certificado médico y antidoping) de la persona y vigente, pero con algo que el médico debe ver: presión alta, una restricción, un positivo (cuidado 67)
   ══════════════════════════════════════════════════════════════ */
final class AreaEjemplos {
    public const CASOS = ['bien' => 'Correcto', 'vencido' => 'Vencido', 'otra' => 'De otra persona', 'falta' => 'Falta una persona', 'grande' => 'Con 300 personas', 'borroso' => 'Foto borrosa', 'valorar' => 'Con algo que valorar'];
    private const AN = 1000;
    private const AL = 1414;
    /** De quién es el documento «de otra persona» y el «de otra empresa» */
    private const OTRA_PERSONA = ['nombre' => 'JULIO CÉSAR ZAMARRIPA ESCAMILLA', 'curp' => 'ZAEJ880314HCLMSL0', 'nss' => '4703881274', 'puesto' => 'TUBERO'];
    private const OTRA_DE_FUERA = ['nombre' => 'KAREN ELISE WHITFIELD', 'curp' => '', 'nss' => '', 'puesto' => 'TUBERO', 'extranjero' => 1];
    private const OTRA_EMPRESA = ['nombre' => 'PAILERÍA EJEMPLO DEL DESIERTO, S.A. DE C.V.', 'rfc' => 'PED180912QX4'];

    /** Dónde están las letras (las de mPDF; en una máquina de pruebas, las del sistema) */
    private static function letra(bool $negra = false): string {
        $f = $negra ? 'DejaVuSans-Bold.ttf' : 'DejaVuSans.ttf';
        foreach ([defined('AREA_ORIGEN') ? AREA_ORIGEN . '/vendor' : '', dirname(__DIR__) . '/vendor'] as $v)
            if ($v !== '' && is_file("$v/mpdf/mpdf/ttfonts/$f")) return "$v/mpdf/mpdf/ttfonts/$f";
        return "/usr/share/fonts/truetype/dejavu/$f";
    }
    private static function clave(string $t): string {
        return strtoupper(strtr($t, ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ñ' => 'n', 'Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ñ' => 'N']));
    }
    /** La CURP completa (su dígito) y el NSS completo de los ejemplos: son válidos en su forma, de nadie */
    public static function curp(string $c17): string { return strlen($c17) === 17 ? $c17 . Documental::curpDigito($c17) : $c17; }
    public static function nss(string $n10): string {
        if (strlen($n10) !== 10) return $n10;
        for ($d = 0; $d < 10; $d++) if (Documental::nssValido($n10 . $d)) return $n10 . $d;
        return $n10;
    }
    /** A quien se registró sin CURP o sin NSS, su documento de ejemplo se los inventa: siempre los mismos, con buena forma y de nadie. Sin ellos la lectura avisa que faltan (29/12/2026) */
    public static function completar(array $p): array {
        if (!empty($p['extranjero'])) return $p;                                 // un extranjero no trae NSS, y su CURP sólo si la escribieron (cuidado 74)
        $k = crc32(self::clave((string)($p['nombre'] ?? '')));
        if (trim((string)($p['nss'] ?? '')) === '') $p['nss'] = self::nss(sprintf('%02d%02d%02d%04d', 3 + $k % 46, 75 + $k % 24, 60 + $k % 39, 1000 + $k % 8999));
        if (trim((string)($p['curp'] ?? '')) === '') {
            $w = array_values(array_filter(explode(' ', (string)preg_replace('/[^A-Z ]/', '', self::clave((string)($p['nombre'] ?? '')))), 'strlen')); $n = count($w);
            $x = $n > 2 ? [$w[$n - 2], $w[$n - 1], $w[0]] : [$w[1] ?? 'X', 'X', $w[0] ?? 'X'];
            $den = fn(string $t, string $re): string => preg_match($re, substr($t, 1), $m) ? $m[0] : 'X';
            $i = $x[0][0] . $den($x[0], '/[AEIOU]/') . $x[1][0] . $x[2][0];
            if (preg_match('/^(BUEI|CAC[AO]|CAG[AO]|CAKA|COGE|COJ[AEIO]|CULO|FETO|GUEY|JOTO|KAC[AO]|KAG[AO]|KAKA|KOGE|KOJO|KULO|MAM[EO]|MEAR|MEON|MION|MOCO|MULA|PED[AO]|PENE|PUT[AO]|QULO|RATA|RUIN)$/', $i)) $i[1] = 'X';      // como lo hace el Renapo
            $p['curp'] = self::curp($i . sprintf('%02d%02d%02d', 70 + $k % 30, 1 + $k % 12, 1 + $k % 28) . (substr($x[2], -1) === 'A' ? 'M' : 'H') . 'DG' . $den($x[0], '/[B-DF-HJ-NP-TV-Z]/') . $den($x[1], '/[B-DF-HJ-NP-TV-Z]/') . $den($x[2], '/[B-DF-HJ-NP-TV-Z]/') . '0');
        }
        return $p;
    }
    /**
     * Lo que leyó la inteligencia artificial en el área (Documental::analizar), sin lo que sólo dice que la hoja es de ejemplo: se le explica que es un ensayo, pero el modelo
     * económico a veces lo reporta de todos modos y un documento «Correcto» salía con avisos. Todo lo demás (de quién es, si se lee, si venció, quién falta) queda igual.
     */
    public static function leido(array $d, string $nombre): array {
        $ej = fn(string $t): bool => (bool)preg_match('/\b(EJEMPLOS?|SIN VALIDEZ|INVENTAD[AO]S?|FICTICI[AO]S?|AREA DE PRUEBAS)\b/', self::clave($t));
        $d['observaciones'] = array_values(array_filter((array)($d['observaciones'] ?? []), fn($o) => !$ej((string)$o)));
        if (($d['es_lo_pedido'] ?? '') !== 'si' && $ej((string)($d['que_es'] ?? '')) && preg_match('/IDENTIFICACION|CREDENCIAL|TARJETA/', self::clave((string)$d['que_es'])) && preg_match('/\bINE\b|IDENTIFICACION/', self::clave($nombre))) $d['es_lo_pedido'] = 'si';
        if (($d['es_lo_pedido'] ?? '') !== 'si' && $ej((string)($d['que_es'] ?? '')) && preg_match('/PASAPORTE/', self::clave((string)$d['que_es'])) && preg_match('/PASAPORTE|VISA/', self::clave($nombre))) $d['es_lo_pedido'] = 'si';
        return $d;
    }
    private static function dias(string $f, int $n): string { return date('Y-m-d', strtotime($f . ' 12:00:00 ' . ($n >= 0 ? '+' : '') . $n . ' days')); }
    private static function dmy(string $f): string {
        $m = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        return $f === '' ? '' : (int)substr($f, 8, 2) . ' de ' . $m[(int)substr($f, 5, 2) - 1] . ' de ' . substr($f, 0, 4);
    }

    /** $gente: el personal de la empresa ([nombre, nss, curp]), para los documentos que traen su lista */
    public static function hacer(array $t, array $e, ?array $p, string $caso, string $hoy, array $gente = []): array {
        if (!isset(self::CASOS[$caso])) $caso = 'bien';
        $sin = ''; $gente = array_map([self::class, 'completar'], $gente); if ($p) $p = self::completar($p);
        if ($caso === 'falta') { if ($p || count($gente) < 2 || ($t['lista'] ?? '') !== 'S') $caso = 'bien'; else $sin = (string)array_pop($gente)['nombre']; }
        if ($caso === 'grande') { if ($p || !$gente || strpos(self::clave((string)$t['nombre']), 'SUA') === false) $caso = 'bien'; else return self::suaGrande($e, $gente, self::dias($hoy, -3)); }
        if ($caso === 'valorar' && !(($t['ambito'] ?? '') === 'P' && DocMedicos::esTipo($t))) $caso = 'bien';
        $vig = (string)$t['vigencia']; $quien = DocMedicos::esTipo($t) ? 'el servicio médico' : 'AVBA';
        if ($caso === 'vencido' && $vig === 'N') $caso = 'bien';
        if ($caso === 'otra') { if (!empty($p['extranjero'])) $p = self::OTRA_DE_FUERA; elseif ($p) { $x = self::OTRA_PERSONA; $p = ['nombre' => $x['nombre'], 'curp' => self::curp($x['curp']), 'nss' => self::nss($x['nss']), 'puesto' => $x['puesto']]; } else $e = self::OTRA_EMPRESA + $e; }
        // Las fechas: la del documento y hasta cuándo vale
        $fecha = self::dias($hoy, -3); $vence = '';
        if ($vig === 'D') { if ($caso === 'vencido') $fecha = self::dias($hoy, -(int)$t['dias'] - 12); }
        elseif ($vig === 'V') { $vence = $caso === 'vencido' ? (preg_match('/\bINE\b|IDENTIFICACION|CREDENCIAL/', self::clave((string)$t['nombre'])) ? ((int)substr($hoy, 0, 4) - 1) . '-12-31' : self::dias($hoy, -12)) : (string)((int)substr($hoy, 0, 4) + 2) . '-12-31'; $fecha = self::dias($hoy, -400); }
        else $fecha = self::dias($hoy, -200);
        if ($pol = $p && Extranjeros::esPoliza($t)) { $fecha = self::dias($hoy, $caso === 'vencido' ? -377 : -30); $vence = self::dias($fecha, 365); }      // desde cuándo y hasta cuándo cubre (cuidado 74)
        $hojas = [];
        foreach (self::contenido($t, $e, $p, $fecha, $vence, $gente, $caso === 'valorar') as $i => $h) {
            $im = $h['forma'] === 'tarjeta' ? self::tarjeta($h) : self::hoja($h);
            if ($caso === 'borroso') $im = self::borroso($im);
            ob_start(); imagejpeg($im, null, $caso === 'borroso' ? 60 : 84); $hojas[] = ['ejemplo-' . ($i + 1) . '.jpg', (string)ob_get_clean()];
            imagedestroy($im);
        }
        $texto = ['bien' => 'Listo: es un documento correcto y vigente. Toca «Enviar a revisión».',
                  'vencido' => $vig === 'V' ? 'Este documento venció el ' . self::dmy($vence) . '. Toca «Enviar a revisión» y verás que el sistema no lo recibe.'
                                            : 'Este documento es del ' . self::dmy($fecha) . ' y ya no vale. Toca «Enviar a revisión» y verás que el sistema no lo recibe.',
                  'otra' => $p ? 'Este documento es de otra persona. Envíalo: después, como ' . $quien . ', compara el nombre y recházalo.' : 'Este documento es de otra empresa. Envíalo: después, como AVBA, compara el nombre y recházalo.',
                  'falta' => 'Este documento está bien, pero no trae a ' . $sin . '. Envíalo: con la lectura automática encendida se ve quién falta; sin ella, búscalo como AVBA.',
                  'borroso' => 'Esta foto no se lee. Envíala: después, como ' . $quien . ', obsérvala para que la empresa la repita.',
                  'valorar' => 'Es de la persona y está vigente, pero trae algo que ver con calma. Envíalo y ábrelo como el servicio médico: con la lectura automática encendida salen las sugerencias.'][$caso];
        return ['hojas' => $hojas, 'fecha' => $vig === 'V' && !$pol ? '' : $fecha, 'vence' => $vence, 'texto' => $texto, 'caso' => $caso];
    }

    /** Un SUA de una empresa grande: 300 personas en un PDF, y entre ellas las que registró ($gente). Los demás nombres se arman al azar con los más comunes, siempre los mismos */
    public const GRANDE = 300;
    private static function suaGrande(array $e, array $gente, string $fecha): array {
        $N = ['JOSÉ LUIS', 'JUAN CARLOS', 'MARÍA ELENA', 'ANA LAURA', 'MIGUEL ÁNGEL', 'JESÚS', 'ROBERTO', 'FRANCISCO JAVIER', 'JORGE ALBERTO', 'RAÚL', 'SERGIO', 'FERNANDO', 'EDUARDO', 'RICARDO', 'DANIEL', 'ÓSCAR', 'GERARDO', 'VÍCTOR MANUEL', 'ARTURO',
              'GUADALUPE', 'ROSA MARÍA', 'PATRICIA', 'VERÓNICA', 'LETICIA', 'CLAUDIA', 'NORMA', 'ADRIÁN', 'HUGO', 'ISMAEL', 'SAÚL', 'ABEL', 'TOMÁS', 'EFRAÍN', 'GUSTAVO'];
        $A = explode(' ', 'HERNÁNDEZ GARCÍA MARTÍNEZ LÓPEZ GONZÁLEZ RODRÍGUEZ PÉREZ SÁNCHEZ RAMÍREZ CRUZ FLORES GÓMEZ MORALES VÁZQUEZ REYES JIMÉNEZ TORRES DÍAZ GUTIÉRREZ RUIZ MENDOZA AGUILAR ORTIZ MORENO CASTILLO ROMERO ÁLVAREZ MÉNDEZ CHÁVEZ RIVERA JUÁREZ RAMOS HERRERA MEDINA MUÑOZ IBÁÑEZ NÚÑEZ PEÑA');
        $az = 20261229; $al = function (int $n) use (&$az): int { $az = ($az * 1103515245 + 12345) & 0x7fffffff; return ($az >> 8) % $n; };
        $l = []; $ya = [];
        while (count($l) < self::GRANDE - count($gente)) {
            $x = [$A[$al(count($A))], $A[$al(count($A))], $N[$al(count($N))]]; $k = implode(' ', $x); if (isset($ya[$k])) continue; $ya[$k] = true;
            $l[] = [$x, self::nss(sprintf('%02d%02d%02d%04d', 3 + $al(46), 75 + $al(24), 60 + $al(39), 1000 + $al(8999)))];
        }
        // Los registrados, repartidos por toda la lista
        foreach (array_values($gente) as $i => $g) {
            $w = explode(' ', (string)$g['nombre']); $x = count($w) > 2 ? [$w[count($w) - 2], $w[count($w) - 1], implode(' ', array_slice($w, 0, -2))] : [$w[0], '', $w[1] ?? ''];
            array_splice($l, (int)((count($l) / count($gente)) * ($i + .6)), 0, [[$x, (string)$g['nss']]]);
        }
        $e['rfc'] = trim((string)($e['rfc'] ?? '')) !== '' ? $e['rfc'] : 'EJE010203AB1';      // sin RFC no sería un SUA: la plataforma no lo leería sola
        $h = fn(string $t): string => htmlspecialchars($t, ENT_QUOTES, 'UTF-8'); $f = self::dmy($fecha); $n = 0; $total = 0.0; $r = '';
        foreach ($l as [$x, $s]) {
            $c = 1900 + ($n * 37) % 640 + .35; $total += $c; $n++;
            $r .= '<tr' . ($n % 2 ? '' : ' style="background:#f0f3f9"') . '><td>' . $n . '</td><td>' . $h(preg_match('/^\d{11}$/', $s) ? preg_replace('/^(..)(..)(..)(....)(.)$/', '$1-$2-$3-$4-$5', $s) : $s) . '</td><td><b>' . $h(trim(implode(' ', $x))) . '</b></td><td align="center">30</td><td align="right">'
                . number_format(300 + ($n * 13) % 270, 2) . '</td><td align="right">' . number_format($c, 2) . '</td></tr>';
        }
        require_once dirname(__DIR__) . '/vendor/autoload.php';
        $m = new \Mpdf\Mpdf(['mode' => 'utf-8', 'format' => 'Letter', 'margin_left' => 13, 'margin_right' => 13, 'margin_top' => 26, 'margin_bottom' => 16, 'tempDir' => sys_get_temp_dir(), 'default_font' => 'dejavusans']);
        // Con lo que trae el de verdad (de quién es, el mes, la fecha y cuántos son): así lo lee la plataforma sola, sin costo (LectorPdf, cuidado 73). La marca, que se vea: un texto casi invisible la haría desconfiar
        $m->SetTitle('SUA de ejemplo'); $m->SetWatermarkText('EJEMPLO · SIN VALIDEZ', 0.16); $m->showWatermarkText = true;
        $mes = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']; $am = strtotime(substr($fecha, 0, 7) . '-15 12:00:00 -1 month');
        $m->SetHTMLHeader('<div style="font-size:8pt;color:#5a6072;border-bottom:1px solid #cdd4e0;padding-bottom:4px"><b>' . $h($e['nombre']) . '</b> · RFC ' . $h((string)($e['rfc'] ?? '')) . ' · Documento de ejemplo, inventado para el área de pruebas de AVBA</div>');
        $m->SetHTMLFooter('<div style="font-size:8pt;color:#5a6072">Hoja {PAGENO} de {nbpg} · No sirve para ningún trámite</div>');
        $m->WriteHTML('<h2 style="color:#1c6e4a;margin:0 0 4px">Cédula de determinación de cuotas (SUA)</h2><p style="font-size:9.5pt;margin:0 0 10px">Nombre o Razón Social: <b>' . $h($e['nombre']) . '</b>' . (($e['rfc'] ?? '') !== '' ? '<br>RFC: <b>' . $h((string)$e['rfc']) . '</b>' : '')
            . '<br>Período de Proceso: <b>' . $mes[(int)date('n', $am) - 1] . '-' . date('Y', $am) . '</b><br>Fecha de Proceso: <b>' . $h($f) . '</b><br>Total de Cotizantes: <b>' . count($l) . '</b></p>'
            . '<table width="100%" style="border-collapse:collapse;font-size:8.6pt" cellpadding="3"><thead><tr style="background:#1c6e4a;color:#fff"><th>#</th><th align="left">Número de seguridad social</th><th align="left">Nombre (apellidos primero)</th><th>Días</th><th align="right">SDI</th><th align="right">Cuota</th></tr></thead><tbody>' . $r . '</tbody></table>'
            . '<h3 style="color:#1c6e4a;margin:18px 0 4px">Comprobante de pago del SUA</h3><p style="font-size:10pt;margin:0">Importe pagado: <b>$ ' . number_format($total, 2) . '</b> · Fecha de pago: <b>' . $h($f) . '</b> · Estatus: <b>PAGADO</b></p>');
        $k = count($gente);
        return ['hojas' => [['sua-de-' . count($l) . '-personas.pdf', $m->Output('', 'S')]], 'fecha' => $fecha, 'vence' => '', 'caso' => 'grande',
                'texto' => 'Listo: trae ' . count($l) . ' personas y sólo ' . ($k === 1 ? '1 es la' : $k . ' son las') . ' que registraste para la planta. El sistema busca a ' . ($k === 1 ? 'esa' : 'esas ' . $k) . ' y no le importa que vengan las demás. Toca «Enviar a revisión».'];
    }

    /** Lo que dice cada documento de la lista: una o dos hojas */
    private static function contenido(array $t, array $e, ?array $p, string $fecha, string $vence, array $gente = [], bool $valorar = false): array {
        $k = self::clave((string)$t['nombre']); $tiene = fn(string $x) => strpos($k, $x) !== false;
        $f = self::dmy($fecha); $v = self::dmy($vence); $folio = 'EJ-' . substr(strtoupper(md5($k . $fecha . ($p['nombre'] ?? $e['nombre']))), 0, 8);
        $emp = [['Nombre o razón social', $e['nombre']], ['RFC', $e['rfc'] ?? '']];
        $per = $p ? [['Nombre', $p['nombre']], ['CURP', $p['curp']]] : [];
        $h = fn(array $x) => $x + ['forma' => 'hoja', 'titulo' => (string)$t['nombre'], 'color' => [24, 95, 165], 'sello' => '', 'firma' => '', 'parrafo' => '', 'datos' => [], 'gente' => []];
        if (!$p) {
            if ($tiene('SITUACION FISCAL')) return [$h(['datos' => array_merge($emp, [['Régimen', 'General de Ley Personas Morales'], ['Domicilio fiscal', 'Calle de Ejemplo 100, Gómez Palacio, Durango'], ['Estatus', 'ACTIVO'], ['Fecha de emisión', $f]])])];
            if ($tiene('OPINION')) return [$h(['color' => [28, 110, 74], 'sello' => 'OPINIÓN POSITIVA', 'datos' => array_merge($emp, [['Folio', $folio], ['Fecha de emisión', $f]]),
                'parrafo' => 'A la fecha de emisión, la empresa se encuentra al corriente en el cumplimiento de sus obligaciones y no se le encontraron adeudos.'])];
            if ($tiene('REPSE')) return [$h(['color' => [120, 40, 80], 'sello' => 'REGISTRO VIGENTE', 'datos' => array_merge($emp, [['Folio del registro', $folio], ['Servicio registrado', 'Montaje y mantenimiento industrial'], ['Vigente hasta', $v]])])];
            // En el SUA los apellidos van primero, como en el de verdad
            $orden = fn(string $n): string => (function (array $x): string { return count($x) > 2 ? implode(' ', array_merge(array_slice($x, -2), array_slice($x, 0, -2))) : implode(' ', $x); })(explode(' ', $n));
            if ($tiene('RESPONSIVA')) return [$h(['titulo' => 'Carta responsiva', 'color' => [70, 60, 110], 'firma' => 'Representante legal de ejemplo', 'datos' => array_merge($emp, [['Fecha', $f]]),
                'parrafo' => 'La empresa se hace responsable de la seguridad, los daños y las obligaciones laborales de las siguientes personas durante su estancia en la planta La Laguna:',
                'gente' => array_map(fn($x) => [$x['nombre']], $gente)])];
            if ($tiene('SUA')) return [
                $h(['titulo' => 'Cédula de determinación de cuotas', 'color' => [28, 110, 74], 'datos' => array_merge($emp, [['Trabajadores', (string)count($gente)], ['Fecha', $f]]),
                    'gente' => array_map(fn($x) => [$orden((string)$x['nombre']), (string)$x['nss']], $gente)]),
                $h(['titulo' => 'Comprobante de pago del SUA', 'color' => [28, 110, 74], 'sello' => 'PAGADO', 'datos' => array_merge($emp, [['Folio del pago', $folio], ['Importe pagado', '$ 18,452.30'], ['Fecha de pago', $f]])])];
            if ($tiene('POLIZA') || $tiene('SEGURO')) return [$h(['color' => [150, 84, 20], 'sello' => 'PÓLIZA PAGADA', 'datos' => [['Asegurado', $e['nombre']], ['RFC', $e['rfc'] ?? ''], ['Número de póliza', $folio], ['Cobertura', 'Responsabilidad civil general'], ['Suma asegurada', '$ 5,000,000.00'], ['Vigencia hasta', $v]]])];
            if ($tiene('ACTA')) return [$h(['color' => [70, 60, 110], 'firma' => 'Notaría de ejemplo', 'datos' => [['Denominación', $e['nombre']], ['Número de escritura', $folio], ['Fecha', $f], ['Objeto social', 'Montaje, mantenimiento y obra industrial']],
                'parrafo' => 'Comparecen los socios para constituir la sociedad que se denominará como arriba se indica, con duración indefinida y domicilio en Gómez Palacio, Durango.'])];
            return [$h(['datos' => array_merge($emp, [['Folio', $folio], [$v !== '' ? 'Vigente hasta' : 'Fecha', $v !== '' ? $v : $f]])])];
        }
        // (cuidado 74) Lo del personal extranjero
        if (Extranjeros::esPoliza($t)) return [$h(['color' => [150, 84, 20], 'sello' => 'PÓLIZA VIGENTE', 'datos' => [['Asegurado', $p['nombre']], ['Contratante', $e['nombre']], ['Número de póliza', $folio], ['Cobertura', 'Accidentes personales y gastos médicos en México'], ['Suma asegurada', '$ 1,000,000.00'], ['Vigente desde', $f], ['Vigente hasta', $v]]])];
        if (Extranjeros::esIdentidad($t)) return [['forma' => 'tarjeta', 'lado' => 'frente', 'pasaporte' => $folio, 'nombre' => $p['nombre'], 'curp' => '', 'vence' => $vence !== '' ? $v : $f]];
        if ($tiene('IDENTIFICACION') || $tiene('INE')) return [
            ['forma' => 'tarjeta', 'lado' => 'frente', 'nombre' => $p['nombre'], 'curp' => $p['curp'], 'vence' => $vence !== '' ? $v : $f],
            ['forma' => 'tarjeta', 'lado' => 'reverso', 'nombre' => $p['nombre'], 'curp' => $p['curp'], 'vence' => $vence !== '' ? $v : $f]];
        if ($tiene('IMSS')) return [$h(['titulo' => 'Aviso de alta del trabajador', 'color' => [28, 110, 74], 'sello' => 'ALTA RECIBIDA', 'datos' => array_merge($per, [['Número de seguridad social', $p['nss']], ['Patrón', $e['nombre']], ['Fecha del alta', $f]])])];
        // (cuidado 67) Con algo que el médico debe ver: todo inventado
        if ($valorar && $tiene('ANTIDOPING')) return [$h(['titulo' => 'Prueba antidoping', 'color' => [20, 110, 120], 'sello' => 'RESULTADO: POSITIVO', 'firma' => 'Laboratorio de ejemplo', 'datos' => array_merge($per, [['Marihuana', 'Negativo'], ['Cocaína', 'Negativo'], ['Anfetaminas y metanfetaminas', 'Positivo'], ['Opiáceos', 'Negativo'], ['Medicamentos que dice tomar', 'Pseudoefedrina para la gripe'], ['Fecha de la muestra', $f]])])];
        if ($valorar && $tiene('MEDICO')) return [$h(['color' => [20, 110, 120], 'sello' => 'APTO CON RESTRICCIONES', 'firma' => 'Dra. de Ejemplo · Cédula 0000000', 'datos' => array_merge($per, [['Puesto', $p['puesto']], ['Presión arterial', '164 / 102 mmHg'], ['Frecuencia cardiaca', '96 por minuto'], ['Peso y talla', '88 kg · 1.72 m'], ['Glucosa en ayuno', '131 mg/dL'], ['Agudeza visual', 'Ojo derecho 20/60 · Ojo izquierdo 20/30'], ['Restricción', 'Usar lentes para trabajar'], ['Fecha del examen', $f]])])];
        if ($tiene('ANTIDOPING')) return [$h(['titulo' => 'Prueba antidoping', 'color' => [20, 110, 120], 'sello' => 'RESULTADO: NEGATIVO', 'firma' => 'Laboratorio de ejemplo', 'datos' => array_merge($per, [['Marihuana', 'Negativo'], ['Cocaína', 'Negativo'], ['Anfetaminas y metanfetaminas', 'Negativo'], ['Opiáceos', 'Negativo'], ['Fecha de la muestra', $f]])])];
        if ($k === 'CV' || $tiene('CURRICUL')) return [$h(['titulo' => 'Currículum', 'color' => [24, 95, 165], 'datos' => array_merge($per, [['Puesto', $p['puesto']], ['Estudios', 'Técnico en urgencias médicas (ejemplo)'], ['Experiencia', '6 años en obra industrial'], ['Certificados', 'Soporte vital básico · Brigadas de emergencia']])])];
        if ($tiene('MEDICO')) return [$h(['color' => [20, 110, 120], 'sello' => 'APTO PARA TRABAJAR', 'firma' => 'Dra. de Ejemplo · Cédula 0000000', 'datos' => array_merge($per, [['Puesto', $p['puesto']], ['Presión arterial', '118 / 76 mmHg'], ['Vista y oído', 'Normales'], ['Fecha del examen', $f]])])];
        if ($tiene('INDUCCION')) return [$h(['color' => [24, 95, 165], 'sello' => 'APROBADO', 'firma' => 'Instructor de ejemplo', 'datos' => array_merge($per, [['Empresa', $e['nombre']], ['Curso', 'Inducción de seguridad de la planta'], ['Calificación', '95 de 100'], ['Fecha', $f]])])];
        if ($tiene('DC-3') || $tiene('CURSO')) return [$h(['titulo' => 'Constancia de competencias (DC-3)', 'color' => [120, 40, 80], 'sello' => 'CURSO APROBADO', 'firma' => 'Agente capacitador de ejemplo',
            'datos' => array_merge($per, [['Puesto', $p['puesto']], ['Empresa', $e['nombre']], ['Curso', trim((string)preg_replace('/^DC-3\s*/', '', (string)$t['nombre'])) ?: 'Seguridad en los trabajos de su puesto'], ['Duración', '8 horas'], ['Fecha en que terminó', $f]])])];
        return [$h(['datos' => array_merge($per, [['Puesto', $p['puesto']], ['Folio', $folio], [$v !== '' ? 'Vigente hasta' : 'Fecha', $v !== '' ? $v : $f]])])];
    }

    /* ── El dibujo ── */
    private static function color($im, array $c, int $transparente = 0): int { return imagecolorallocatealpha($im, $c[0], $c[1], $c[2], $transparente); }
    private static function ancho(string $t, float $tam, bool $negra = false): int { $b = imagettfbbox($tam, 0, self::letra($negra), $t); return (int)abs($b[2] - $b[0]); }
    /** Escribe un texto en renglones que quepan en $an; regresa la altura del renglón que sigue */
    private static function texto($im, string $t, int $x, int $y, float $tam, array $c, bool $negra = false, int $an = 860, float $salto = 1.55): int {
        $ren = ['']; $col = self::color($im, $c);
        foreach (preg_split('/\s+/u', trim($t)) as $w) { $u = count($ren) - 1; $z = trim($ren[$u] . ' ' . $w); if ($ren[$u] === '' || self::ancho($z, $tam, $negra) <= $an) $ren[$u] = $z; else $ren[] = $w; }
        foreach ($ren as $r) { imagettftext($im, $tam, 0, $x, $y, $col, self::letra($negra), $r); $y += (int)round($tam * $salto * 1.333); }
        return $y;
    }
    private static function marca($im, int $an, int $al): void {
        $c = self::color($im, [190, 40, 40], 108); $t = 'EJEMPLO · SIN VALIDEZ';
        for ($y = (int)($al * .34); $y < $al * 1.25; $y += 330) imagettftext($im, 44, 24, 90, $y, $c, self::letra(true), $t);
    }
    private static function hoja(array $h) {
        [$an, $al] = [self::AN, self::AL];
        $im = imagecreatetruecolor($an, $al); imagealphablending($im, true);
        imagefilledrectangle($im, 0, 0, $an, $al, self::color($im, [255, 255, 255]));
        $c = $h['color']; $suave = array_map(fn($x) => (int)(255 - (255 - $x) * .1), $c);
        imagefilledrectangle($im, 0, 0, $an, 18, self::color($im, $c));
        imagefilledrectangle($im, 0, 18, $an, 172, self::color($im, $suave));
        imagefilledellipse($im, 122, 95, 96, 96, self::color($im, $c)); imagefilledellipse($im, 122, 95, 78, 78, self::color($im, $suave));
        imagettftext($im, 22, 0, 99, 106, self::color($im, $c), self::letra(true), 'EJ');
        self::texto($im, 'Documento de ejemplo', 196, 84, 19, $c, true);
        self::texto($im, 'Inventado para el área de pruebas de AVBA', 196, 120, 14, [90, 96, 114]);
        $y = self::texto($im, $h['titulo'], 70, 252, 27, [26, 26, 46], true) + 26;
        foreach ($h['datos'] as [$q, $v]) {
            if ((string)$v === '') continue;
            self::texto($im, (string)$q, 70, $y, 12.5, [110, 118, 136]);
            $y = self::texto($im, (string)$v, 70, $y + 36, 18, [26, 26, 46], true) + 14;
            imageline($im, 70, $y - 22, $an - 70, $y - 22, self::color($im, [222, 228, 238])); $y += 14;
        }
        if ($h['parrafo'] !== '') $y = self::texto($im, $h['parrafo'], 70, $y + 12, 14, [70, 76, 94], false, 860, 1.7) + 10;
        if ($h['gente']) {                                   // la lista del personal: hasta donde quepa (22)
            $y += 12;
            foreach (array_slice($h['gente'], 0, 22) as $i => $g) {
                if ($i % 2 === 0) imagefilledrectangle($im, 70, $y - 24, $an - 70, $y + 10, self::color($im, [240, 243, 249]));
                self::texto($im, ($i + 1) . '.', 82, $y, 13, [110, 118, 136]); self::texto($im, $g[0], 126, $y, 14, [26, 26, 46], true, 560);
                if (isset($g[1])) self::texto($im, 'NSS ' . $g[1], 720, $y, 13, [70, 76, 94]);
                $y += 34;
            }
        }
        if ($h['sello'] !== '') {
            $a = self::ancho($h['sello'], 25, true) + 64; $y = max($y + 6, 900); $s = [28, 118, 74];
            imagesetthickness($im, 5); imagerectangle($im, 70, $y, 70 + $a, $y + 82, self::color($im, $s)); imagesetthickness($im, 1);
            imagettftext($im, 25, 0, 102, $y + 54, self::color($im, $s), self::letra(true), $h['sello']); $y += 82;
        }
        if ($h['firma'] !== '') {
            $x0 = 560; $yy = 1218; $tinta = self::color($im, [30, 50, 120]); imagesetthickness($im, 4); $a = null;
            for ($i = 0; $i <= 120; $i++) { $b = [$x0 + 40 + $i * 2, (int)($yy - 40 + 24 * sin($i / 7) * cos($i / 19))]; if ($a) imageline($im, $a[0], $a[1], $b[0], $b[1], $tinta); $a = $b; }
            imagesetthickness($im, 2); imageline($im, $x0, $yy, 930, $yy, self::color($im, [90, 96, 114])); imagesetthickness($im, 1);
            self::texto($im, $h['firma'], $x0, $yy + 30, 13, [70, 76, 94], false, 380);
        }
        self::marca($im, $an, $al);
        self::texto($im, 'Hoja inventada: no la emitió ninguna dependencia y no sirve para ningún trámite.', 70, $al - 44, 12, [120, 126, 142]);
        imagerectangle($im, 0, 0, $an - 1, $al - 1, self::color($im, [205, 212, 224]));
        return $im;
    }
    /** La identificación de ejemplo: una tarjeta que no se parece a ninguna de verdad */
    private static function tarjeta(array $h) {
        [$an, $al] = [1100, 700];
        $im = imagecreatetruecolor($an, $al); imagealphablending($im, true);
        imagefilledrectangle($im, 0, 0, $an, $al, self::color($im, [216, 220, 228]));
        imagefilledrectangle($im, 40, 40, $an - 40, $al - 40, self::color($im, [250, 251, 254]));
        imagefilledrectangle($im, 40, 40, $an - 40, 132, self::color($im, [70, 60, 130]));
        $pas = (string)($h['pasaporte'] ?? '');                                 // el de un extranjero (cuidado 74)
        self::texto($im, $pas !== '' ? 'PASAPORTE DE EJEMPLO' : 'IDENTIFICACIÓN DE EJEMPLO', 74, 100, 25, [255, 255, 255], true, 900);
        if ($h['lado'] === 'frente') {
            imagefilledrectangle($im, 74, 172, 320, 480, self::color($im, [222, 226, 240]));
            imagefilledellipse($im, 197, 286, 112, 128, self::color($im, [150, 158, 186])); imagefilledarc($im, 197, 480, 216, 220, 180, 360, self::color($im, [150, 158, 186]), IMG_ARC_PIE);
            self::texto($im, 'Nombre', 360, 196, 13, [110, 118, 136]); $y = self::texto($im, $h['nombre'], 360, 234, 22, [26, 26, 46], true, 660);
            if ($pas !== '') { self::texto($im, 'Nacionalidad', 360, $y + 14, 13, [110, 118, 136]); self::texto($im, 'Número de pasaporte', 660, $y + 14, 13, [110, 118, 136]); self::texto($im, $pas, 660, $y + 50, 20, [26, 26, 46], true, 380); $y = self::texto($im, 'Canadiense', 360, $y + 50, 20, [26, 26, 46], true, 280); }
            else { self::texto($im, 'CURP', 360, $y + 14, 13, [110, 118, 136]); $y = self::texto($im, $h['curp'], 360, $y + 50, 20, [26, 26, 46], true, 660); }
            self::texto($im, 'Vigente hasta', 360, $y + 14, 13, [110, 118, 136]); self::texto($im, $h['vence'], 360, $y + 50, 20, [26, 26, 46], true, 660);
            self::texto($im, $pas !== '' ? 'Hoja de datos' : 'Frente', 74, 540, 13, [110, 118, 136]);
        } else {
            mt_srand(crc32((string)$h['curp']));
            for ($x = 80; $x < 1010; $x += $w + mt_rand(3, 8)) { $w = mt_rand(2, 9); imagefilledrectangle($im, $x, 180, $x + $w, 330, self::color($im, [40, 40, 60])); }
            mt_srand();
            self::texto($im, $h['nombre'], 80, 400, 18, [26, 26, 46], true, 900); self::texto($im, 'CURP ' . $h['curp'] . ' · Vigente hasta ' . $h['vence'], 80, 446, 15, [70, 76, 94], false, 940);
            self::texto($im, 'Reverso', 74, 540, 13, [110, 118, 136]);
        }
        $c = self::color($im, [190, 40, 40], 96); imagettftext($im, 42, 12, 150, 560, $c, self::letra(true), 'EJEMPLO · SIN VALIDEZ');
        self::texto($im, 'Tarjeta inventada para el área de pruebas de AVBA', 74, 632, 13, [110, 118, 136]);
        return $im;
    }
    /** Una foto movida y oscura: se achica mucho, se agranda y se desenfoca */
    private static function borroso($im) {
        $w = imagesx($im); $h = imagesy($im); $k = 11;
        $a = imagecreatetruecolor((int)($w / $k), (int)($h / $k)); imagecopyresampled($a, $im, 0, 0, 0, 0, imagesx($a), imagesy($a), $w, $h); imagedestroy($im);
        for ($i = 0; $i < 2; $i++) imagefilter($a, IMG_FILTER_GAUSSIAN_BLUR);
        $b = imagecreatetruecolor($w, $h); imagecopyresampled($b, $a, 0, 0, 0, 0, $w, $h, imagesx($a), imagesy($a)); imagedestroy($a);
        imagefilter($b, IMG_FILTER_BRIGHTNESS, -46);
        return $b;
    }
}
