<?php
/* LO QUE SE HACE CON LO LEÍDO de un documento, sin leer ninguno (no gasta nada): si la persona viene en el SUA o en la carta con su nombre escrito como sea (api/ListaPersonal.php, cuidado 64), qué se le
   sugiere al servicio médico (api/DocMedicos.php, cuidado 67) y si las fechas y los nombres cuadran (Documental::juzgar). Sale de la revisión del 30/12/2026: a «MA GUADALUPE» se le negaba el paso, una presión
   de 164/102 escrita de otro modo no se decía y «Diabetes: negado» salía como advertencia. Nombres inventados. Sin base de datos. */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('MODO_PRUEBAS', true);
$A = __DIR__ . '/../../../api/';
foreach (['helpers', 'Planta', 'ControlAccesos', 'Personal', 'Medico', 'ListaPersonal', 'DocMedicos', 'Subcontratos', 'Gemini', 'LectorPdf', 'Documental'] as $f) require_once $A . $f . '.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }

// ── 1) ¿Viene en la lista? [registrado, como viene en el documento, lo que debe dar] ──
$casos = [
 // [registrado, como viene en el documento, qué debería dar]
 ['MARIA GUADALUPE LOPEZ PEREZ', 'LOPEZ/PEREZ/MA GUADALUPE', 'si|duda'],
 ['MARIA GUADALUPE LOPEZ PEREZ', 'LOPEZ PEREZ MA. GUADALUPE', 'si|duda'],
 ['MA GUADALUPE LOPEZ PEREZ', 'LOPEZ PEREZ MARIA GUADALUPE', 'si|duda'],
 ['MARIA DEL CARMEN SOTO RUIZ', 'SOTO RUIZ MA DEL CARMEN', 'si|duda'],
 ['JOSE FRANCISCO MENA LARA', 'MENA LARA JOSE FCO', 'si|duda'],
 ['JOSE FRANCISCO MENA LARA', 'MENA LARA J FRANCISCO', 'si|duda'],
 ['JUAN CARLOS HERNANDEZ HERNANDEZ', 'HERNANDEZ HERNANDEZ JUAN CARLOS', 'si'],
 ['JUAN CARLOS HERNANDEZ HERNANDEZ', 'HDEZ HDEZ JUAN CARLOS', 'si|duda'],
 ['JUAN CARLOS HERNANDEZ GARCIA', 'HERNANDEZ GARCIA JUAN CARL', 'si|duda'],
 ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'VILLARREAL DUARTE RAMIRO ESTEB', 'si|duda'],
 ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'VILLARREAL DUARTE RAMIRO ESTE', 'si|duda'],
 // cortado a media palabra, con sólo una o dos letras de la que sigue (30/12/2026: salía «no viene»)
 ['JOSE MARIA DE JESUS ESCOBEDO GONZALEZ', 'ESCOBEDO GONZALEZ JOSE MARIA D', 'si|duda'],
 ['PERLA YAZMIN IRIGOYEN QUINTANILLA', 'IRIGOYEN QUINTANILLA PERLA YA', 'si|duda'],
 ['JOSE MARIA ESCOBEDO GONZALEZ', 'ESCOBEDO GONZALEZ ROSA ELENA D', 'no'],
 ['BRENDA YAMILETH OLVERA TREVIÑO', 'OLVERA TREVINO BRENDA YAMILETH', 'si'],
 ['BRENDA YAMILETH OLVERA TREVIÑO', 'OLVERA TREVI?O BRENDA YAMILETH', 'si|duda'],
 ['BRENDA YAMILETH OLVERA TREVIÑO', 'OLVERA TREVI¥O BRENDA YAMILETH', 'si|duda'],
 ['BRENDA YAMILETH OLVERA TREVIÑO', 'OLVERA TREVIÃ‘O BRENDA YAMILETH', 'si|duda'],
 ['BRENDA YAMILETH OLVERA TREVIÑO', 'OLVERA TREVI@O BRENDA YAMILETH', 'si|duda'],
 ['BRENDA YAMILETH OLVERA TREVIÑO', 'OLVERA TREVI O BRENDA YAMILETH', 'si|duda'],
 ['IRMA NUÑEZ PEÑA', 'NU#EZ PE#A IRMA', 'si'],
 ['IRMA NUÑEZ PEÑA', 'NU EZ PE A IRMA', 'si|duda'],
 ['IRMA NUÑEZ PEÑA', 'NUEZ PEA IRMA', 'si|duda'],
 ['ANA LAURA QUIROZ PEÑA', 'QUIROZ PEÑA ANA LAURA', 'si'],
 ['ANA QUIROZ PEÑA', 'QUIROZ PEÑA ANA LAURA', 'si|duda'],
 ['LUIS ANGEL DE LA CRUZ SOTO', 'DE LA CRUZ SOTO LUIS ANGEL', 'si'],
 ['LUIS ANGEL DE LA CRUZ SOTO', 'DELACRUZ SOTO LUIS ANGEL', 'si|duda'],
 ['LUIS ANGEL DE LA CRUZ SOTO', 'D LA CRUZ SOTO LUIS ANGEL', 'si|duda'],
 ['LUIS ANGEL DE LA CRUZ SOTO', 'CRUZ SOTO LUIS ANGEL', 'si'],
 ['OSCAR RUIZ', 'RUIZ LARA OSCAR', 'si|duda'],
 ['OSCAR RUIZ', 'RUIZ LARA OSCAR EDUARDO', 'si|duda'],
 ['OSCAR EDUARDO RUIZ LARA', 'RUIZ OSCAR', 'si|duda'],
 ['LUZ ELENA VEGA CANO', 'VEGA CANO LUZ HELENA', 'si|duda'],
 ['JESUS IVAN SOTO MATA', 'SOTO MATTA JESUS IVAN', 'si|duda'],
 ['JESUS IVAN SOTO MATA', 'SOTO MATA JESUS YVAN', 'si|duda'],
 ['ERIK ALAN RIOS LUNA', 'RIOS LUNA ERICK ALAN', 'si|duda'],
 ['ERICK ALAN RIOS LUNA', 'RIOS LUNA ERIK ALAN', 'si|duda'],
 ['CRISTHIAN RIOS LUNA', 'RIOS LUNA CRISTIAN', 'si|duda'],
 ['CHRISTIAN RIOS LUNA', 'RIOS LUNA CRISTIAN', 'si|duda'],
 ['JONATHAN RIOS LUNA', 'RIOS LUNA JONATAN', 'si|duda'],
 ['ROSA RIOS LUNA', 'RIOS LUNA ROSSA', 'si|duda'],
 ['OMAR SAID RIOS LUNA', 'RIOS LUNA OMAR ZAID', 'si|duda'],
 ['LUIS RIOS LUNA', 'RIOS LUNA LUIZ', 'si|duda'],
 // que NO se confunda con otra persona
 ['MARIO LOPEZ PEREZ', 'LOPEZ PEREZ MARIA', 'no|duda'],
 ['JOSE LUIS LOPEZ PEREZ', 'LOPEZ PEREZ JOSE JUAN', 'no'],
 ['PEDRO LOPEZ PEREZ', 'LOPEZ PEREZ PABLO', 'no'],
 ['ROSA LOPEZ PEREZ', 'LOPEZ PEREZ RAUL', 'no'],
 ['JUAN LOPEZ PEREZ', 'LOPEZ PEREZ IVAN', 'no'],
 ['CARLOS LOPEZ PEREZ', 'LOPEZ PEREZ CARLA', 'no'],

 ['María Guadalupe Peña Ruiz', 'PEÑA RUIZ MA GUADALUPE', 'si'], ['María Guadalupe Peña Ruiz', 'PEÑA RUIZ MA. GPE.', 'si'], ['Brenda Lizeth Treviño Salas', 'TREVI¥O SALAS BRENDA LIZETH', 'si'],
 ['Brenda Lizeth Treviño Salas', 'TREVI/O/SALAS/BRENDA LIZETH', 'si'], ['Brenda Lizeth Treviño Salas', 'TREVI O SALAS BRENDA LIZETH', 'si'], ['Brenda Lizeth Treviño Salas', 'TREVI&O SALAS BRENDA LIZETH', 'si'],
 ['Brenda Lizeth Treviño Salas', 'TREVI?O SALAS BRENDA LIZETH', 'si'], ['Brenda Lizeth Treviño Salas', "TREVI\u{FFFD}O SALAS BRENDA LIZETH", 'si'], ['Brenda Lizeth Treviño Salas', 'TREVIÃ‘O SALAS BRENDA LIZETH', 'si'],
 ['Brenda Lizeth Treviño Salas', "TREVIN\u{303}O SALAS BRENDA LIZETH", 'si'], ["Brenda Lizeth Trevin\u{303}o Salas", 'TREVI/O SALAS BRENDA LIZETH', 'si'], ['Brenda Lizeth Treviño Salas', 'TREVI¤O SALAS BRENDA LIZETH', 'si'], ['Brenda Lizeth Treviño Salas', 'TREVI\\O SALAS BRENDA LIZETH', 'si'],
 ['Francisco Javier Martínez Soto', 'MARTINEZ SOTO FCO JAVIER', 'si'], ['Francisco Javier Martínez Soto', 'MTZ SOTO FCO. JAVIER', 'si'], ['Ramiro Hernández Ortiz', 'C. RAMIRO HDZ ORTIZ', 'si'], ['Ramiro Hernández Ortiz', 'ING. RAMIRO HERNANDEZ ORTIZ', 'si'],
 ['Carlos Ramiro Hernández Ortiz', 'C RAMIRO HERNANDEZ ORTIZ', 'duda'], ['Ramiro Hernández Ortiz', 'HERNANDEZ ORTIZ RAMON', 'no'], ['Ma. Guadalupe Peña Ruiz', 'PENA RUIZ MARIA GUADALUPE', 'si'], ['María Guadalupe Peña Ruiz', 'PEÑA RUIZ GUADALUPE', 'duda'],
 ['Juan de la Cruz Peña', 'CRUZ PE/A JUAN DE LA', 'si'], ['Marco Antonio Ruiz', 'RUIZ MARIA ANTONIA', 'no'], ['José Luis García', 'GARCIA JOSE LUIS', 'si'], ['Omar Peña Peña', 'PE/A PE/A OMAR', 'si'], ['Lucía Ochoa Mireles', 'OCHOA MIRELES LUCIO', 'duda'],
 ['Ana Laura Quiroz Peña', 'QUIROZ PEÑA ANA LAURA', 'si'], ['Ana Laura Quiroz Peña', 'QUIROZ PEÑA ANA PAULA', 'no'], ['Mariana Soto Díaz', 'SOTO DIAZ MA ANA', 'duda'], ['Rodrigo Núñez Edo', 'NUÐEZ EDO RODRIGO', 'si'],
];
$mal = [];
foreach ($casos as [$reg, $doc, $deb]) { $r = ListaPersonal::buscar(['nombre' => $reg, 'nss' => '', 'curp' => ''], ListaPersonal::limpiar([['nombre' => $doc]])); if (!in_array($r[0], explode('|', $deb), true)) $mal[] = "«{$reg}» en «{$doc}»: {$r[0]}, debía ser $deb"; }
ok(count($casos) > 70 && !$mal, count($casos) . ' nombres escritos de otra forma (MA., FCO., HDZ, la Ñ con otro signo, cortados) y parecidos de otra persona' . ($mal ? ': ' . implode('; ', $mal) : ''));
$lista = ListaPersonal::limpiar([['nombre' => 'SOTO CANO PEDRO', 'nss' => '12345678903', 'curp' => ''], ['nombre' => 'LARA RUIZ ANA', 'nss' => '', 'curp' => '']]);
$r = ListaPersonal::buscar(['nombre' => 'JULIO CASAS MENA', 'nss' => '12345678903', 'curp' => ''], $lista); ok($r[0] === 'no' && preg_match('/a nombre de/u', $r[1]) === 1, 'con el NSS de un compañero no queda cubierto: «' . $r[1] . '»');
ok(ListaPersonal::buscar(['nombre' => 'PEDRO SOTO CANO', 'nss' => '12345678903', 'curp' => ''], $lista)[0] === 'si', 'con el suyo, sí');
// Dos hermanos comparten los apellidos: con el NSS del otro no se entra. Con el suyo, aunque el nombre venga abreviado o cortado, sí
$her = ListaPersonal::limpiar([['nombre' => 'SOTO CANO PEDRO', 'nss' => '12345678903', 'curp' => '']]);
foreach ([['JUAN SOTO CANO', 'no'], ['MARIA SOTO CANO', 'no'], ['JOSE PEDRO SOTO CANO', 'si'], ['PEDRO SOTO CANO', 'si']] as [$q, $deb]) { $r = ListaPersonal::buscar(['nombre' => $q, 'nss' => '12345678903', 'curp' => ''], $her); ok($r[0] === $deb, "$q con ese NSS: {$r[0]} («{$r[1]}»)"); }
foreach (['VILLARREAL DUARTE RAMIRO E.', 'VILLARREAL DUARTE R ESTEBAN', 'VILLARREALDUARTE RAMIRO ESTEB'] as $q) ok(ListaPersonal::buscar(['nombre' => 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'nss' => '12345678903', 'curp' => ''], [[$q, '12345678903', '']])[0] === 'si', "con su NSS y su nombre como «{$q}», sí");
ok(ListaPersonal::buscar(['nombre' => 'JUAN SOTO CANO', 'nss' => '12345678903', 'curp' => ''], [['', '12345678903', '']])[0] === 'si', 'un renglón que sólo trae el NSS, también');
// Todo en un solo texto, con su CURP mal copiada (una O por un cero, una I por un 1) o el número del renglón pegado: sólo se quita eso (30/12/2026: dejaba las letras de la CURP en el nombre y «no aparecía»)
foreach ([['OMAR ALEJANDRO SIFUENTES CARRANZA', 'SICO90O214HDGFRM05 SIFUENTES CARRANZA OMAR ALEJANDRO'], ['OMAR ALEJANDRO SIFUENTES CARRANZA', 'SIFUENTES CARRANZA OMAR ALEJANDRO SICO9002I4HDGFRMO5'], ['OMAR ALEJANDRO SIFUENTES CARRANZA', 'SIFUENTES CARRANZA OMAR ALEJANDRO SICO-900214-HDGFRM-05'],
    ['OMAR ALEJANDRO SIFUENTES CARRANZA', '12 SIFUENTES CARRANZA OMAR ALEJANDRO SICO900214AB1'], ['RAMIRO ESTEBAN VILLARREAL DUARTE', '1.VILLARREAL DUARTE RAMIRO ESTEBAN'], ['BRENDA YAMILETH OLVERA TREVIÑO', '3-OLVERA TREVIÑO BRENDA YAMILETH'], ['BRENDA YAMILETH OLVERA TREVIÑO', '12345678903 OLVERA TREVIÑO BRENDA YAMILETH 2']] as [$q, $t])
    ok(ListaPersonal::buscar(['nombre' => $q, 'nss' => '', 'curp' => ''], ListaPersonal::limpiar([$t]))[0] === 'si', "«{$t}»");
// Cada renglón cubre a UNA persona
$g = fn(int $id, string $n, string $nss = '', string $c = '2026-12-01 08:00:00') => ['id' => $id, 'nombre' => $n, 'nss' => $nss, 'curp' => '', 'creado' => $c];
$c = fn(array $l, array $g) => array_column(ListaPersonal::cruce('S', ['estado' => 'ok', 'datos' => ['lista' => count($l)]], $g, ListaPersonal::limpiar($l), [], '')['filas'], 'e', 'id');
$uno = [['nombre' => 'PEREZ GARCIA JUAN', 'nss' => '12345678903']]; $dos = [...$uno, ['nombre' => 'PEREZ GARCIA JUAN', 'nss' => '10000000025']];
$r = $c($uno, [$g(1, 'JUAN PEREZ GARCIA', '', '2026-11-01 08:00:00'), $g(2, 'JUAN PEREZ GARCIA', '12345678903')]); ok($r[2] === 'si' && $r[1] === 'duda', 'dos que se llaman igual y un renglón: es de quien trae ese NSS, aunque se registró después');
$r = $c($dos, [$g(1, 'JUAN PEREZ GARCIA'), $g(2, 'JUAN PEREZ GARCIA', '12345678903')]); ok($r[1] === 'si' && $r[2] === 'si', 'con dos renglones, los dos');
$r = $c([['nombre' => 'PEREZ GARCIA JUAN']], [$g(1, 'JUAN PEREZ GARCIA'), $g(2, 'JUAN PEREZ GARCIA', '', '2026-12-05 08:00:00')]); ok($r[1] === 'si' && $r[2] === 'duda', 'sin NSS, es de la que se registró primero');
$r = $c($uno, [$g(1, 'JUAN PEREZ GARCIA', '12345678903'), $g(2, 'JUAN PEREZ GARCIA', '12345678903', '2026-12-05 08:00:00')]); ok($r[1] === 'si' && $r[2] === 'duda', 'registrada dos veces con el mismo NSS: el renglón es de la primera');

// ── 2) Las sugerencias al servicio médico: [tipo de medición, valor, ayuno, nivel que debe salir ('' = nada)] ──
$base = ['resultado' => 'favorable', 'resultado_texto' => 'APTO', 'observaciones' => []];
$ver = fn(array $x, array $d = [], string $tipo = 'Certificado médico') => DocMedicos::sugerencias(DocMedicos::limpiar($x + ['cedula' => '123'], $d + $base), $tipo, ['puesto' => 'Soldador', 'actividades' => '']);
$niv = function (array $r): string { $n = array_column($r['puntos'], 0); foreach (['mal', 'duda', 'info'] as $x) if (in_array($x, $n, true)) return $x; return ''; };
$ta = ['que' => 'presion_arterial', 'nombre' => 'T/A', 'valor' => '118/76']; $mal = [];
$med = [['presion_arterial', '118/76 mmHg', '', ''], ['presion_arterial', '150 sobre 95', '', 'duda'], ['presion_arterial', '12/8', '', ''], ['presion_arterial', '14.5/9', '', 'duda'], ['presion_arterial', '110/70 y 150/95 (2a toma)', '', 'duda'],
    ['presion_arterial', '164/102 mmHg', '', 'mal'], ['presion_arterial', '90/55', '', 'duda'], ['presion_arterial', '135/80', '', 'info'], ['presion_arterial', 'normal', '', 'duda'], ['presion_arterial', '310/100', '', 'duda'],
    ['saturacion_oxigeno', 'SpO2 85%', '', 'mal'], ['saturacion_oxigeno', '97 %', '', ''], ['saturacion_oxigeno', 'O2: 91', '', 'duda'], ['glucosa', '2 h posprandial: 210', 'no', 'mal'], ['glucosa', '138 mg/dL', 'si', 'duda'], ['glucosa', '138 mg/dL', 'no', ''],
    ['glucosa', '15 mmol/L', 'no_dice', 'mal'], ['glucosa', '5.2 mmol/L', 'si', ''], ['temperatura', '101.3 °F', '', 'duda'], ['temperatura', '98.6 F', '', ''], ['temperatura', '36,5', '', ''], ['vision_derecho', '20/100', '', 'duda'], ['vision_derecho', '6/12', '', ''],
    ['frecuencia_cardiaca', '72 x min', '', ''], ['frecuencia_cardiaca', '110 lpm', '', 'duda']];
foreach ($med as [$q, $v, $ay, $n]) { $s = $niv($ver(['mediciones' => array_merge($q === 'presion_arterial' ? [] : [$ta], [['que' => $q, 'nombre' => $q, 'valor' => $v, 'ayuno' => $ay ?: 'no_dice']])])); if ($s !== $n) $mal[] = "$q $v: «{$s}», debía «{$n}»"; }
ok(!$mal, count($med) . ' valores escritos de muchas formas' . ($mal ? ': ' . implode('; ', $mal) : ''));
$mal = []; $dice = [['Diabetes: negado', ''], ['Niega diabetes, asma y epilepsia', ''], ['Diabetes, hipertensión y asma: negados', ''], ['Sin restricciones', ''], ['Ninguna', ''], ['N/A', ''], ['No refiere', ''], ['Padre con diabetes', 'info'], ['Diabetes negada, hipertensión en control', 'duda'],
    ['Niega diabetes pero refiere mareos', 'duda'], ['Epilepsia desde 2019', 'duda'], ['Asma leve', 'duda'], ['Seropositivo', ''], ['Virus de inmunodeficiencia humana', ''], ['Encinta de 3 meses', ''], ['G2P1', ''], ['VPH positivo', '']];
foreach ($dice as [$v, $n]) { $r = $ver(['mediciones' => [$ta], 'menciones' => [['tipo' => 'padecimiento', 'texto' => $v]]]); if ($niv($r) !== $n) $mal[] = "«$v»: «{$niv($r)}», debía «{$n}»"; if ($n === '' && preg_match('/seroposit|inmunodef|encinta|VPH|G2P1/iu', json_encode($r, JSON_UNESCAPED_UNICODE))) $mal[] = "«$v» no se debe guardar"; }
ok(!$mal, 'lo que el certificado niega no es advertencia; VIH, embarazo y otras infecciones nunca se guardan' . ($mal ? ': ' . implode('; ', $mal) : ''));
$x = DocMedicos::sinVedado(['que_es' => 'Resultado de laboratorio de VIH (reactivo)', 'resultado_texto' => 'V.I.H. reactivo']); ok(!preg_match('/v\.?i\.?h|reactivo/iu', json_encode($x)), 'ni en «parece ser…»: «' . $x['que_es'] . '»');
ok($niv($ver(['mediciones' => [$ta]], ['resultado_texto' => 'NO APTO'])) === 'mal' && $niv($ver(['mediciones' => [$ta]], ['resultado_texto' => 'Apto con restricciones'])) === 'duda' && $niv($ver(['mediciones' => [$ta]], ['resultado_texto' => 'Apto sin restricciones'])) === '', '«No apto», «apto con restricciones» y «apto sin restricciones»');

// ── 3) El dictamen: fechas, nombres y lo que ampara ──
$hoy = '2026-12-29'; $pe = ['nombre' => 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'curp' => '', 'nss' => '', 'puesto' => 'Soldador']; $em = ['nombre' => 'Montajes del Nazas S.A. de C.V.', 'rfc' => ''];
$leido = fn(array $x) => $x + ['es_lo_pedido' => 'si', 'que_es' => '', 'legible' => 'si', 'completo' => 'si', 'titular' => '', 'curp' => '', 'nss' => '', 'rfc' => '', 'fecha_documento' => '', 'fecha_vencimiento' => '', 'resultado' => 'no_aplica', 'resultado_texto' => '', 'periodo' => '', 'firmado' => 'no_aplica', 'observaciones' => []];
$j = fn(array $x, array $t, array $doc = [], bool $p = true) => Documental::juzgar($leido($x), $t + ['nombre' => 'INE', 'ambito' => $p ? 'P' : 'E', 'vigencia' => 'V', 'dias' => 0, 'medico' => 0], $doc, $p ? $pe : null, $em, $hoy);
$tx = fn(array $r) => implode(' | ', array_column($r['hallazgos'], 1));
$r = $j(['titular' => 'VILLARREAL DUARTE RAMIRO ESTEBAN', 'fecha_vencimiento' => '2027-12-31'], [], ['vence' => '2027-01-01']); ok($r['veredicto'] === 'bien', 'la INE sólo dice el año: cualquier día de ese año está bien (' . $tx($r) . ')');
$r = $j(['titular' => 'VILLARREAL DUARTE RAMIRO ESTEBAN', 'fecha_vencimiento' => '2027-12-31'], [], ['vence' => '2028-12-31']); ok($r['veredicto'] === 'duda' && str_contains($tx($r), '31/12/2028'), 'con otro año, se avisa');
$r = $j(['titular' => 'MONTAJES DEL NAZAS, SOCIEDAD ANONIMA DE CAPITAL VARIABLE', 'fecha_documento' => '2023-01-10'], ['nombre' => 'REPSE'], [], false); ok($r['veredicto'] === 'mal' && preg_match('/3 años/u', $tx($r)) === 1, 'un REPSE de hace más de 3 años ya venció aunque no diga hasta cuándo vale');
$sua = ['nombre' => 'SUA', 'vigencia' => 'D', 'dias' => 45];
$r = $j(['titular' => 'MONTAJES DEL NAZAS', 'fecha_documento' => '2026-12-28', 'periodo' => '2026-08'], $sua, [], false); ok($r['veredicto'] === 'duda' && str_contains($tx($r), 'agosto'), 'un SUA de agosto impreso ayer no es el del mes: ' . $tx($r));
$r = $j(['titular' => 'MONTAJES DEL NAZAS', 'fecha_documento' => '2026-12-28', 'periodo' => '2026-11'], $sua, [], false); ok($r['veredicto'] === 'bien' && !str_contains($tx($r), '..'), 'el del mes pasado sí, sin puntos dobles');
foreach ([['TITULAR: C. RAMIRO ESTEBAN VILLARREAL DUARTE', false], ['ING. RAMIRO ESTEBAN VILLARREAL DUARTE', true], ['PEDRO SOTO CANO', false]] as [$n, $b]) { $r = $j(['titular' => $n, 'fecha_vencimiento' => '2028-12-31'], []); if ($b) ok($r['veredicto'] === 'bien', "«{$n}» es la misma persona"); elseif ($n[0] === 'P') ok($r['veredicto'] === 'mal', "«{$n}» es otra"); }
// ── El SUA en PDF, leído completo por la plataforma (cedulaSua, cuidado 73): de lo que dice arriba de la lista. Si algo no es claro, null: se le pregunta al lector ──
$ced = new ReflectionMethod('Documental', 'cedulaSua'); $dat = new ReflectionMethod('Documental', 'datosIa'); $yo = (new ReflectionClass('Documental'))->newInstanceWithoutConstructor(); $C = "CÉDULA DE DETERMINACIÓN DE CUOTAS\n"; $a = (int)date('Y') - 1; $R = "RFC: MEN010203AB1\n";
$lee = function (array $arriba, string $tipo = 'SUA', array $resto = []) use ($ced, $dat, $yo): string { $r = $ced->invoke($yo, ['nombre' => $tipo], ['arriba' => $arriba, 'resto' => $resto]); if (!$r) return ''; $x = $dat->invoke($yo, $r); return implode(' | ', [$x['titular'], $x['rfc'], $x['periodo'], $x['fecha_documento']]); };
foreach ([
 ['como lo pone el programa del IMSS', ["INSTITUTO MEXICANO DEL SEGURO SOCIAL\nSISTEMA ÚNICO DE AUTODETERMINACIÓN\n{$C}Período de Proceso:  Noviembre - $a  Fecha de Proceso:  10/12/$a\nRegistro Patronal:  Y12-34567-10-3  RFC:  MAD-010203-AB1  Área Geográfica:  Única\nNombre o Razón Social:  MONTAJES DEMO SA DE CV  Delegación IMSS:  10 DURANGO\nNo. de Seguridad Social  N O M B R E  RFC/CURP"], "MONTAJES DEMO SA DE CV | MAD010203AB1 | $a-11 | $a-12-10"],
 ['con la fecha en letra', ["{$C}Nombre o Razón Social: MONTAJES DEL NAZAS\n{$R}Período de Proceso: Noviembre-$a\nFecha de Proceso: 27 de diciembre de $a"], "MONTAJES DEL NAZAS | MEN010203AB1 | $a-11 | $a-12-27"],
 ['de una persona con negocio', ["{$C}Nombre, Denominación o Razón Social:  RAMIRO ESTEBAN VILLARREAL DUARTE  C.P.:  35000\nR.F.C.:  VIDR800101AB1\nPeriodo de Proceso: 11/$a\nFecha de Proceso: 05-DIC-$a"], "RAMIRO ESTEBAN VILLARREAL DUARTE | VIDR800101AB1 | $a-11 | $a-12-05"],
 ['dos meses juntos', ["{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Nov-Dic $a\nFecha de Proceso: 27/12/$a"], ''], ['un bimestre', ["{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Noviembre-$a a Diciembre-$a\nFecha de Proceso: 27/12/$a"], ''],
 ['sin la fecha', ["{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Noviembre-$a"], ''], ['con una fecha que no ha llegado', ["{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Noviembre-$a\nFecha de Proceso: 27/12/" . ($a + 3)], ''],
 ['con la fecha antes de su mes', ["{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Noviembre-$a\nFecha de Proceso: 27/10/$a"], ''], ['sin la empresa', ["{$C}Nombre o Razón Social:  RFC:  MEN010203AB1\nPeríodo de Proceso: Noviembre-$a\nFecha de Proceso: 27/12/$a"], ''],
 ['con dos RFC', ["{$C}Razón Social: XY DEMO\n{$R}RFC: ZZZ010203AB1\nPeríodo de Proceso: Noviembre-$a\nFecha de Proceso: 27/12/$a"], ''], ['una emisión del IMSS, que no es el SUA', ["EMISIÓN MENSUAL ANTICIPADA\nRazón Social: XY DEMO\n{$R}Período: 11/$a\nFecha de Proceso: 27/12/$a"], ''],
 ['dos archivos de meses distintos', ["{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Noviembre-$a\nFecha de Proceso: 27/12/$a", "{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Octubre-$a\nFecha de Proceso: 27/12/$a"], ''],
] as [$q, $arriba, $debe]) { $x = $lee($arriba); ok($x === $debe, "el encabezado del SUA, $q: " . ($x ?: 'no se fía, lo lee el modelo')); }
$bien = ["{$C}Razón Social: XY DEMO\n{$R}Período de Proceso: Noviembre-$a\nFecha de Proceso: 27/12/$a"]; ok($lee($bien) !== '' && $lee($bien, 'Carta responsiva') === '' && $lee($bien, 'SUA', [['tipo' => 'jpg']]) === '', 'sólo el SUA, y sólo si llegó completo así: con la foto del pago junto, la ve el modelo');

// ── El comprobante de pago (dicePago y pago, cuidado 73): [qué es, lo que dice, 'si' | 'duda' | 'otra' | el mes | el día | 'no' (no es un comprobante)]. La cédula es de noviembre de 2026. Textos inventados: falta verlos de verdad ──
$dice = new ReflectionMethod('ListaPersonal', 'dicePago'); $pago = new ReflectionMethod('ListaPersonal', 'pago'); $R = "Registro patronal: Y12-34567-10-3\n";
$ced11 = "Registro Patronal: Y12-34567-10-3   RFC: MAD010203AB1   Período de Proceso: Noviembre-2026\nFecha de Proceso: 10/dic/2026";
foreach ([
 ['banco normal', "COMPROBANTE DE PAGO SUA\n{$R}Importe pagado: \$ 123,456.78\nFecha de pago: 15/dic/2026", 'si'], ['sin pagado, con fecha', "COMPROBANTE DE PAGO\n{$R}Fecha de pago: 15/12/2026\nImporte: \$ 1,000.00", 'si'],
 ['fecha y hora', "RECIBO BANCARIO DE PAGO\n{$R}Fecha y hora de pago: 15/12/2026 10:22", 'si'], ['viejo', "COMPROBANTE DE PAGO\n{$R}Importe pagado: \$ 1\nFecha de pago: 15/03/2026", '2026-03-15'],
 ['viejo reimpreso', "BANCO\nFecha: 28/12/2026\nCOMPROBANTE DE PAGO\n{$R}Importe pagado: \$ 1.00\nFecha de pago: 15/03/2026", '2026-03-15'], ['viejo con otra fecha de operación', "COMPROBANTE DE PAGO\n{$R}Fecha de operación: 28/12/2026\nImporte pagado: \$ 1.00\nFecha de pago: 15/03/2026", 'duda'],
 ['solo Fecha suelta', "COMPROBANTE DE PAGO\n{$R}Fecha: 15/12/2026\nImporte pagado: \$ 1.00", 'duda'], ['solo Fecha suelta y mes', "COMPROBANTE DE PAGO\n{$R}Fecha: 15/12/2026\nPeriodo de pago: Noviembre-2026\nImporte pagado: \$ 1.00", 'si'],
 ['mes y pagado', "COMPROBANTE DE PAGO\n{$R}Periodo de pago: Noviembre-2026\nImporte pagado: \$ 1.00", 'si'], ['mes sin pagado', "COMPROBANTE DE PAGO\n{$R}Periodo de pago: Noviembre-2026", 'duda'],
 ['hoja para pagar', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nFecha límite de pago: 17/12/2026\nTotal a pagar: \$ 123,456.78\nAl pagar, su banco le entregará un comprobante de pago.", 'no'], ['hoja para pagar cortada', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nFecha límite de pago: 17/12/2026\nAl pagar, su banco le entregará un\ncomprobante de pago.", 'no'],
 ['una vez pagado', "LÍNEA DE CAPTURA\n{$R}Periodo de pago: Noviembre-2026\nUna vez pagado, conserve su comprobante de pago", 'no'], ['podrá descargar', "LÍNEA DE CAPTURA\n{$R}Periodo de pago: Noviembre-2026\nPodrá descargar su comprobante de pago en el portal", 'no'],
 ['fecha de pago como límite', "COMPROBANTE DE PAGO\n{$R}Fecha de pago: 17/12/2026\nTotal a pagar: \$ 123.00\nVigencia de la línea: 17/12/2026", 'duda'], ['programado', "COMPROBANTE DE PAGO PROGRAMADO\n{$R}Fecha de pago: 15/12/2026\nEstatus: PENDIENTE DE APLICAR", 'no'],
 ['pendiente de pago', "COMPROBANTE DE PAGO\n{$R}Estatus: pendiente de pago", 'no'], ['por pagar', "RECIBO DE PAGO\n{$R}Por pagar: \$ 123.00", 'no'],
 ['no pagado', "RECIBO DE PAGO\n{$R}Estado: NO PAGADO", 'no'], ['rechazado', "COMPROBANTE DE PAGO\n{$R}TRANSFERENCIA RECHAZADA\nFecha de pago: 15/12/2026", 'no'],
 ['en ceros', "COMPROBANTE DE PAGO\n{$R}Importe pagado: \$ 0.00\nFecha de pago: 15/12/2026", 'no'], ['futuro', "COMPROBANTE DE PAGO\n{$R}Importe pagado: \$ 5.00\nFecha de pago: 15/12/2030", 'duda'],
 ['otro registro', "COMPROBANTE DE PAGO\nRegistro patronal: B98-76543-21-0\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", 'otra'], ['otro mes por nombre', "COMPROBANTE DE PAGO\n{$R}Periodo de pago: Octubre-2026\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", '2026-10'],
 ['otro mes por número', "COMPROBANTE DE PAGO\n{$R}Periodo de pago: 10-2026\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", 'duda'], ['mismo mes por número', "COMPROBANTE DE PAGO\n{$R}Periodo de pago: 11-2026\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", 'si'],
 ['bimestre', "COMPROBANTE DE PAGO\n{$R}Periodo de pago: 06-2026\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", 'si'], ['mes AAAAMM', "COMPROBANTE DE PAGO\n{$R}Periodo: 202611\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", 'si'],
 ['cédula sola', "CÉDULA DE DETERMINACIÓN DE CUOTAS\n{$R}Fecha de pago: 17/12/2026\nTotal a pagar: \$ 5.00", 'no'], ['sin registro', "COMPROBANTE DE PAGO\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", 'duda'],
 ['pagado y con límite', "COMPROBANTE DE PAGO\n{$R}Fecha límite de pago: 17/12/2026\nImporte pagado: \$ 5.00\nFecha de pago: 15/12/2026", 'si'], ['aplicación después', "COMPROBANTE DE PAGO\n{$R}Importe pagado: \$ 5.00\nFecha de pago: 15/12/2026\nFecha de aplicación: 16/12/2026", 'si'],
 ['conserve al pie', "COMPROBANTE DE PAGO\n{$R}Importe pagado: \$ 5.00\nFecha de pago: 15/12/2026\nConserve este comprobante de pago", 'si'], ['renglones en columnas', "COMPROBANTE DE PAGO DE CUOTAS\n{$R}Importe pagado          Fecha de pago\n\$ 5.00", 'duda'],
 ['la hoja para pagar que habla de si ya lo pagaron', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nImporte total a pagar: \$ 123,456.78\nFecha límite de pago: 17/12/2026\nSi ya fue pagado haga caso omiso de este formato.", 'duda'], ['la hoja para pagar que habla de el periodo pagado antes', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nImporte total a pagar: \$ 123,456.78\nFecha límite de pago: 17/12/2026\nÚltimo periodo pagado: Octubre-2026", 'duda'],
 ['la hoja para pagar que habla de un saldo en ceros', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nImporte total a pagar: \$ 123,456.78\nFecha límite de pago: 17/12/2026\nSaldo pagado a la fecha: \$ 0.00", 'duda'], ['la hoja para pagar que habla de lo pagado de más antes', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nImporte total a pagar: \$ 123,456.78\nFecha límite de pago: 17/12/2026\nImporte pagado en exceso de meses anteriores: \$ 0.00", 'duda'],
 ['la hoja para pagar que habla de el pago del mes anterior', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nImporte total a pagar: \$ 123,456.78\nFecha límite de pago: 17/12/2026\nPago realizado del mes anterior: \$ 98,000.00", 'duda'], ['la hoja para pagar que habla de una fecha de operación', "FORMATO PARA PAGO\n{$R}Periodo de pago: Noviembre-2026\nImporte total a pagar: \$ 123,456.78\nFecha límite de pago: 17/12/2026\nSi ya fue pagado haga caso omiso. Fecha de operación: 20/12/2026", 'duda'],
] as [$q, $t, $e]) { $x = $dice->invoke(null, $t) ? $pago->invoke(null, $t, $ced11) : 'no'; ok($x === $e, "el pago, $q: $x" . ($x === $e ? '' : " (debía dar $e)")); }

// ── El personal extranjero (cuidado 74): [registrado, como viene en su pasaporte, en la póliza o en la carta, si es la misma persona] ──
$mal = []; $ext = [
 ['Kenji Tanaka', 'TANAKA, KENJI', 'igual'], ['Karl-Heinz Weber', 'WEBER KARLHEINZ', 'igual'], ['Youssef El-Sayed', 'ELSAYED YOUSSEF', 'igual'], ['Sean O’Brien', 'O BRIEN SEAN', 'igual'], ['John McDonald', 'MC DONALD JOHN', 'igual'], ['Li Xiaoming', 'LI XIAO MING', 'igual'],
 ['Klaus Müller', 'MUELLER KLAUS', 'igual'], ['Hans Groß', 'GROSS HANS', 'igual'], ['Lars Ødegård', 'OEDEGAARD LARS', 'igual'], ['Michał Łukasiewicz', 'LUKASIEWICZ MICHAL', 'igual'], ['João da Conceição', 'DA CONCEICAO JOAO', 'igual'], ['Nguyễn Đức Anh', 'NGUYEN DUC ANH', 'igual'],
 ['Ramesh Kumar', 'FNU RAMESH KUMAR', 'igual'], ['Klaus Müller', 'Mr. Klaus Mueller', 'igual'], ['Hans Schneider', 'P<D<<SCHNEIDER<<HANS<<<<<<<<', 'igual'], ['Suparman', 'SUPARMAN SUPARMAN', 'igual'], ['Suparman', 'FNU SUPARMAN', 'igual'], ['Suparman', 'SUPARMAN', 'igual'],
 ['Pedro Alves', 'ALVES DE OLIVEIRA SANTOS PEDRO HENRIQUE', 'parecido'], ['John Smith', 'SMITH JOHN MICHAEL ANDREW PATRICK', 'parecido'], ['John Michael Carter', 'JOHN M. CARTER', 'parecido'],
 // que NO se confunda con otra persona: comparten el apellido (juntar «VAN DER» o «MIN JUN» los hacía parecidos) o un nombre
 ['Jan van der Berg', 'VAN DER BERG PIET', ''], ['Kim Min Jun', 'KIM MIN SEO', ''], ['Li Wei', 'LI NA', ''], ['Klaus Müller', 'MUELLER HANS', ''], ['Sean O’Brien', 'O’BRIEN PATRICK', ''], ['Suparman', 'BUDI SUPARMAN', ''], ['Budi Suparman', 'SUPARMAN', ''], ['Suparman', 'SUHARTO', '']];
foreach ($ext as [$q, $doc, $debe]) if (($x = ListaPersonal::comparar(textoEstandar($q), $doc, true)) !== $debe) $mal[] = "«{$q}» y «{$doc}»: «{$x}», debía «{$debe}»";
ok(!$mal, count($ext) . ' nombres de otros países, juntos o separados, con otras letras, y parecidos de otra persona' . ($mal ? ': ' . implode('; ', $mal) : ''));
$trae = [['nombre' => 'NOMBRE'], ['nombre' => 'SUPARMAN'], ['nombre' => 'SOLDADOR'], ['nombre' => 'N/A'], ['nombre' => 'NO APLICA'], ['nombre' => 'Ninguno'], ['nombre' => 'VAN DER BERG PIET']]; $l = ListaPersonal::limpiar($trae, ['Suparman']);
ok(array_column($l, 0) === ['SUPARMAN', 'VAN DER BERG PIET'] && array_column(ListaPersonal::limpiar($trae), 0) === ['VAN DER BERG PIET'], 'de una lista, un renglón de una sola palabra sólo se queda si alguien se registró con ese único nombre; un puesto, un encabezado o un «no aplica», nunca');
$busca = fn(string $q, bool $e = true) => ListaPersonal::buscar(['nombre' => textoEstandar($q), 'nss' => '', 'curp' => '', 'extranjero' => $e], $l)[0];
ok($busca('Suparman') === 'si' && $busca('Jan van der Berg') === 'no' && $busca('Suparman Hidayat') === 'no' && $busca('Suparman Hidayat', false) === 'no', 'y sólo es de quien se registró así; la carta de «PIET VAN DER BERG» no cubre a «JAN VAN DER BERG»');
// Una Ñ mal convertida deja una «Ã»: para los de aquí es un hueco, no una A (con ella dejaban de aparecer en el SUA); en «JOÃO» sí es una A
foreach ([['JAVIER MUÑOZ PEÑA', 'JAVIER MUÃ OZ PEÃ A'], ['MARIO TREVIÑO IBAÑEZ', 'TREVIÃ O IBAÃ EZ MARIO'], ['LUCÍA NÚÑEZ PEÑA', "NUÃ\u{91}EZ PEÃ\u{91}A LUCIA"]] as [$q, $doc]) ok(ListaPersonal::buscar(['nombre' => $q, 'nss' => '', 'curp' => '', 'extranjero' => 0], ListaPersonal::limpiar([['nombre' => $doc]]))[0] === 'si', "«{$q}» en «{$doc}»");
// Qué documento es su póliza: no un curso de «manejo seguro»
$pol = fn(string $n): bool => Extranjeros::esPoliza(['ambito' => 'P', 'nombre' => $n]);
ok($pol('Póliza de seguro') && $pol('Seguro de accidentes') && $pol('Constancia de seguro') && $pol('Gastos médicos mayores') && !$pol('Manejo seguro de montacargas') && !$pol('Curso de trabajo seguro en alturas') && !$pol('Alta en el Seguro Social'), 'se reconoce su póliza por el nombre del documento, y no un curso de «manejo seguro»');
$carter = ['nombre' => 'JOHN MICHAEL CARTER', 'extranjero' => 1] + $pe; $tPol = ['nombre' => 'Póliza de seguro', 'ambito' => 'P', 'vigencia' => 'V', 'dias' => 0, 'quien' => 'X']; $tPas = ['nombre' => 'Pasaporte o visa'] + $tPol;
$jx = fn(array $x, array $t) => Documental::juzgar($leido($x + ['fecha_documento' => $t === $tPol ? '2026-10-01' : '', 'fecha_vencimiento' => '2027-10-01', 'pais' => 'otro', 'titular' => 'CARTER JOHN MICHAEL']), $t, [], $carter, $em, $hoy);
// Lo que contestó el lector de una póliza: ni la salud ni el nombre de otro asegurado, ni un «no viene» cuando no se pudo ver
$lee = fn(array $x, array $r) => Extranjeros::leido($leido($x), $r, $tPol, 'JOHN MICHAEL CARTER');
$x = $lee(['titular' => 'CARTER JOHN MICHAEL', 'observaciones' => ['Peter Invento Falso tiene excluida la diabetes', 'La vigencia está tachada', 'También asegura a PETER INVENTO FALSO']], ['asegurados' => ['CARTER JOHN MICHAEL', 'PETER INVENTO FALSO']]);
ok($lee(['titular' => 'CARTER JOHN MICHAEL', 'que_es' => 'Póliza de accidentes y enfermedades'], ['asegurados' => ['CARTER JOHN MICHAEL', 'PETER INVENTO FALSO']])['que_es'] === 'Póliza de accidentes y enfermedades', 'una póliza «de accidentes y enfermedades» no pierde su nombre');
ok($x['observaciones'] === ['La vigencia está tachada'] && $x['titular'] === 'CARTER JOHN MICHAEL', 'de sus observaciones se quita lo de la salud y el nombre de otro asegurado: ' . implode(' | ', $x['observaciones']));
$dic = fn(array $x) => Documental::juzgar($x + ['fecha_documento' => '2026-10-01', 'fecha_vencimiento' => '2027-10-01'], $tPol, [], $carter, $em, $hoy); $base2 = ['fecha_documento' => '2026-10-01', 'fecha_vencimiento' => '2027-10-01', 'que_es' => 'Póliza'];
$r = $dic($lee($base2, ['asegurados' => ['PIERRE DUBOIS', 'ANNA SCHULZ']])); ok($r['veredicto'] === 'mal' && str_contains($tx($r), 'no aparece entre los 2 asegurados'), 'completa y sin él: ' . $tx($r));
$r = $dic($lee(['legible' => 'parcial'] + $base2, ['asegurados' => ['PIERRE DUBOIS', 'ANNA SCHULZ']])); ok($r['veredicto'] === 'duda' && str_contains($tx($r), 'búscalo en la hoja'), 'si sólo se lee en parte, no se dice que no viene: ' . $tx($r));
$r = $dic($lee($base2, ['asegurados' => ['王伟', '李娜', 'ANNA SCHULZ']])); ok($r['veredicto'] === 'duda', 'con nombres en otro alfabeto, tampoco: ' . $tx($r));
$r = $jx(['titular' => 'Иван Петров', 'que_es' => 'Pasaporte'], $tPas); ok($r['veredicto'] === 'duda' && str_contains($tx($r), 'otro alfabeto'), 'ni en un pasaporte: ' . $tx($r));
$mal = []; foreach (['No se indica', 'No visible', 'Desconocida', 'No lo dice', 'N/A', ''] as $q) if (($x = Extranjeros::leido($leido([]), ['nacionalidad' => $q], $tPas, 'JOHN MICHAEL CARTER')['pais']) !== '') $mal[] = "«{$q}»: {$x}";
ok(!$mal, 'si no se ve de qué país es, no cuenta como «de otro país»' . ($mal ? ': ' . implode('; ', $mal) : ''));
// Su pasaporte y su póliza
foreach ([['Póliza de gastos médicos', $tPol, 'bien'], ['Póliza de seguro y recibo de pago', $tPol, 'bien'], ['Seguro de gastos médicos y recibo de pago', $tPol, 'duda'], ['Cotización de póliza de accidentes', $tPol, 'mal'], ['Insurance quote', $tPol, 'duda'], ['Recibo de pago de la póliza', $tPol, 'mal'], ['Póliza de seguro de viaje', $tPol, 'duda'],
    ['Pasaporte de Estados Unidos', $tPas, 'bien'], ['Forma migratoria múltiple (FMM)', $tPas, 'duda'], ['Pasaporte con visa', $tPas, 'bien'], ['Credencial para votar', $tPas, 'mal']] as [$q, $t, $debe]) { $r = $jx(['que_es' => $q], $t); ok($r['veredicto'] === $debe, "«{$q}» como «{$t['nombre']}»: {$r['veredicto']} ({$tx($r)})"); }
$r = $jx(['titular' => 'MONTAJES DEL NAZAS SA DE CV', 'que_es' => 'Póliza de accidentes'], $tPol); ok($r['veredicto'] === 'duda' && str_contains($tx($r), 'no dice a quién asegura'), 'a nombre de su empresa: ' . $tx($r));
$r = $jx(['titular' => 'SMITH JAMES', 'que_es' => 'Pasaporte'], $tPas); ok($r['veredicto'] === 'mal', 'el pasaporte de otra persona: ' . $tx($r)); $r = $jx(['titular' => 'CARTER JAMES', 'que_es' => 'Pasaporte'], $tPas); ok($r['veredicto'] !== 'bien', 'ni el de alguien con su apellido: ' . $tx($r));
$r = $jx(['firmado' => 'no', 'que_es' => 'Póliza'], $tPol); ok($r['veredicto'] === 'bien', 'a una póliza no se le reclama la firma del asegurado');
$mal = []; foreach ([['15 MAR/MAR 2031', '2031-03-15'], ['Mar 4, 2029', '2029-03-04'], ['04 AVR 2029', '2029-04-04'], ['12 JUIL 2030', '2030-07-12'], ['12 JUIN 2030', '2030-06-12'], ['01 DEZ 2028', '2028-12-01'], ['7 OKT 2027', '2027-10-07'], ['15 GEN/JAN 2030', '2030-01-15'], ['17 de diciembre de 2026', '2026-12-17'], ['15DIC2026', '2026-12-15'], ['31/12/2027', '2027-12-31']] as [$q, $debe])
    if (($x = Documental::diaDe($q)) !== $debe) $mal[] = "«{$q}»: {$x}";
ok(!$mal, 'las fechas de un pasaporte, con el mes en su idioma o en dos' . ($mal ? ': ' . implode('; ', $mal) : ''));

echo $fallas ? "$fallas FALLAS\n" : "Lo que se hace con lo leído: todo pasó\n"; exit($fallas ? 1 : 0);
