<?php
/* El banco de la prueba de PARIDAD caseta ↔ servidor de los requisitos de ingreso (pantalla/requisitos_paridad_test.mjs): muchos `q`
   —leídos con Requisitos::deRenglon de renglones inventados (también con lo guardado de una carga anterior: conAntes) y armados a mano
   (la inducción, la salud con md/fu/r, la ruta crítica con el IMSS y el SUA)— con lo que dice el servidor de cada uno
   (Requisitos::estado y ::curso) y las reglas `ingreso` como le llegan a la caseta (ControlAccesos::reglasTarjeta). Sin base de datos.
   Datos inventados. Uso: php requisitos_banco.php cdu | atc <hoy AAAA-MM-DD>  → JSON */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('PLANTA', $argv[1] ?? 'cdu');
define('MODO_PRUEBAS', true);
$hoy = $argv[2] ?? '2026-12-09';
$_SERVER['HTTP_X_PRUEBA_AHORA'] = $hoy . ' 10:00:00';
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/Planta.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
require_once __DIR__ . '/../../../api/Requisitos.php';
function serie(string $f): string { return (string)(int)round((strtotime($f . ' 12:00') - strtotime('1899-12-30 12:00')) / 86400); }
// [nombre, cert, antidoping, ind fecha, ind calif, ind vigencia, curso fecha, curso vigencia]
$cols = ['in' => ['f' => 3, 'c' => 4, 'v' => 5], 'me' => 1, 'ad' => 2, 'cu' => [['ALTURAS', 'OTROS', 6, 7]], 'sa' => [], 'hs' => -1];
$lee = fn(array $r, string $ref = '2026-12-09', ?array $antes = null) => Requisitos::deRenglon(array_merge(['RAMIRO ESTEBAN VILLARREAL DUARTE'], $r) + array_fill(0, 8, ''), $cols, $ref, $antes);
$qs = [];
// La inducción: calificaciones, fechas y vigencias (con «NA», «PENDIENTE», texto mes/día, años mal escritos)
$califs = ['', 'APROBADO', 'APROBAOD', 'NO APROBADO', 'NOAPROBADO', 'APROBADO CONDICIONADO', 'REPROBADO', 'VENCIDO', 'VENCIDA', 'vencido', 'NA', 'N/A',
           'NO APLICA', '95', '0', 'DESAPROBADO', 'aprobado', 'NO APTO', 'PENDIENTE', 'APROBADO VENCIDO', 'NEGADO', 'APROBADO (DENEGADO)', 'NO APROBÓ',
           'No aprobo', 'REPROBADO VENCIDO', 'NO APROBADO (VENCIDO)'];
$fechas = ['', 'NA', serie('2026-06-01'), serie('2026-12-01'), serie('2025-01-15'), serie('2027-10-13'), 'PENDIENTE', '13/10/2026', '06-1226', '11/15/2026'];
$vigs = ['', 'NA', serie('2026-12-20'), serie('2027-06-01'), serie('2026-04-12'), serie('2026-12-09'), serie('2027-04-12'), '5/14/2027'];
foreach ($califs as $c) foreach ($fechas as $f) foreach ($vigs as $v) $qs[] = $lee(['', '', $f, $c, $v]);
// La salud: textos, fechas que se pueden leer de dos formas, mes/día, posteriores al día en que se guardó el Excel
$salud = ['', 'NA', 'N/A', 'VENCIDO', 'APTO CONDICIONADO', 'NO APTO', 'DENEGADO', 'POSITIVO', 'NEGATIVO', '-', serie('2026-03-12'), serie('2026-12-10'),
          serie('2026-06-10'), serie('2025-08-31'), serie('2026-12-15'), serie('2026-07-06'), serie('2026-07-09'), '5/18/2026', '11/30/2026', '5/28/2027',
          '18/05/2026', 'INSPECCION C U11'];
foreach ($salud as $a) foreach ($salud as $b) $qs[] = $lee([$a, $b]);
// …y con lo guardado de una carga anterior (la celda que no cambió conserva su decisión), leídas otro día
foreach ([[serie('2026-12-10'), serie('2026-12-15')], [serie('2026-07-06'), serie('2026-07-09')], ['', '5/28/2027']] as $r) {
  $q1 = $lee($r, '2026-12-09');
  foreach (['2026-12-12', '2027-01-15'] as $ref) { $qs[] = $q1; $qs[] = $lee($r, $ref, $q1); $qs[] = Requisitos::conAntes($lee($r, $ref), $q1, $ref); }
}
// Los cursos
$cur = ['', serie('2026-11-09'), serie('2027-06-21'), serie('2024-04-23'), serie('2025-12-10'), serie('2027-11-09'), serie('2027-11-08'), '11/15/2026', '15/01/2026', '06-11-226'];
foreach ($cur as $a) foreach ($cur as $b) $qs[] = $lee(['', '', '', '', '', $a, $b]);
// A mano: la inducción con f/c/v en cualquier combinación (también lo que el servidor de antes pudo guardar en la copia de un equipo)
foreach (['', 'APROBADO', 'NO APROBADO', 'VENCIDO', 'NA', 'DESAPROBADO', 'aprobado', 'Vencido', 'NO APROBADO VENCIDO', 'NO APROBÓ'] as $c)
  foreach ([null, '2026-06-01', '2026-12-08'] as $f) foreach ([null, '2026-12-09', '2026-12-10', '2026-12-24', '2026-12-25', '2027-06-01', '2026-01-01'] as $v) {
    $i = []; if ($f) $i['f'] = $f; if ($c !== '') $i['c'] = $c; if ($v) $i['v'] = $v;
    $q = ['k' => ['in']]; if ($i) $q['in'] = $i; $qs[] = $q;
  }
// (CDU, regla induccion.maxMeses) la vigencia de más de 6 meses: se recorta a la fecha + 6 meses − 1 día, con 10 días de tolerancia,
// salvo la fecha + 18 meses − 1 día (el año de la fecha mal escrito); con la calificación y sin ella, leídas del Excel y a mano
foreach ([['2026-12-08', '2027-12-08'], ['2025-12-06', '2027-06-05'], ['2026-12-08', '2027-06-07'], ['2026-12-08', '2027-06-17'], ['2026-12-08', '2027-06-18'],
          ['2026-12-08', '2028-06-07'], ['2026-12-08', '2028-06-20'], ['2026-08-31', '2027-08-31'], ['2026-02-28', '2027-02-28'], ['2026-06-01', '2026-12-31'],
          ['2026-06-01', '2027-06-01'], ['2026-01-10', '2027-01-10']] as [$f, $v])
  foreach (['APROBADO', 'VENCIDO', ''] as $c) {
    $qs[] = $lee(['', '', serie($f), $c, serie($v)]);
    $i = ['f' => $f, 'v' => $v]; if ($c !== '') $i['c'] = $c; $qs[] = ['k' => ['in'], 'in' => $i];
  }
// A mano: la salud con su fecha posterior (fu) y lo que trae la copia de un equipo de antes («FECHA FUTURA (…)» como texto)
foreach ([['f' => '2026-12-15', 'fu' => '2026-12-09'], ['f' => '2027-05-28', 'md' => 1, 'fu' => '2026-12-09'], ['f' => '2026-10-12', 'md' => 1],
          ['t' => 'FECHA FUTURA (15/12/2026)'], ['t' => 'NO APLICA']] as $x) $qs[] = ['k' => ['me', 'ad'], 'me' => $x, 'ad' => $x];
// (CDU, versión 2 de las fechas; base 3_37) la inducción del renglón como ancla de una fecha de salud dudosa, la fecha posterior a
// cuando se guardó el Excel como su vencimiento, el año mal escrito y la calificación con una fecha
// [cert, antidoping, ind fecha, ind calif, ind vigencia]
foreach ([[serie('2026-12-04'), '2/25/2026', serie('2026-12-06'), 'APROBADO', serie('2027-06-05')],          // el ancla: el 4 de diciembre
          [serie('2026-03-12'), serie('2026-03-12'), serie('2026-11-05'), 'APROBADO', serie('2027-05-04')],   // lejos de la inducción
          ['11/25/2026', '11/25/2028', '', '', ''],                                                          // el año mal escrito
          [serie('2026-11-25'), serie('2027-02-12'), serie('2026-12-06'), 'APROBADO', serie('2027-06-05')],   // su vencimiento
          [serie('2026-12-15'), serie('2026-12-15'), serie('2026-12-06'), 'APROBADO', serie('2027-06-05')],
          [serie('2026-11-25'), serie('2028-02-12'), serie('2026-12-06'), 'APROBADO', serie('2027-06-05')],   // más allá de su vencimiento
          ['', '', serie('2026-12-09'), serie('2026-12-09'), serie('2026-12-09')],                           // la fecha en las tres columnas
          ['', '', '', 'PENDIENTE LLEGADA', ''], ['', '', '', 'VISITA', ''], ['', '', '12/09/2026', '12/09/2026', ''],
          ['', '', '06-1226', 'APROBADO', serie('2027-06-05')]] as $r) $qs[] = $lee($r);
foreach ([['f' => '2027-05-28', 'md' => 1, 've' => 1], ['f' => '2026-12-15', 've' => 1], ['f' => '2026-11-25', 'md' => 1, 'fx' => '2028-11-25'],
          ['f' => '2026-01-10', 've' => 1], ['f' => '2026-12-20', 've' => 1]] as $x) $qs[] = ['k' => ['me', 'ad'], 'me' => $x, 'ad' => $x];
// (CDU, 15/12/2026) las celdas de salud con un error de dedo: «/» escrito como «7», sin separador, el año con un dígito de más y el año
// imposible (338479 = 20/09/2826); leídas del Excel y a mano (también con la fecha vencida y la que vence pronto)
foreach ([['31/1072026', '338479'], ['31102026', '20/09/2826'], ['06-1226', '06-11-226'], ['05/1272026', serie('2062-09-20')], ['11/2072026', '2826-09-20']] as $r)
  $qs[] = $lee($r);
foreach ([['f' => '2026-10-31', 'ed' => '31/1072026'], ['f' => '2026-01-31', 'ed' => '31/0172026'], ['f' => '2026-06-20', 'ed' => '20/0672026'],
          ['f' => '2026-09-20', 'fx' => '2826-09-20'], ['f' => '2026-12-05', 'md' => 1, 'ed' => '12/0572026']] as $x) $qs[] = ['k' => ['me', 'ad'], 'me' => $x, 'ad' => $x];
$qs[] = ['k' => ['in'], 'in' => ['f' => '2026-12-09', 'c' => '46365', 'v' => '2026-12-09']];          // como se guardaba antes
$qs[] = ['k' => ['in'], 'in' => ['c' => 'PENDIENTE LLEGADA']];
$qs[] = ['k' => ['in'], 'in' => ['c' => '2026-12-09']];
// La ruta crítica: el IMSS y el SUA (CDU; con la regla en false, la caseta y el servidor no la revisan)
$im = ['', '12345678901', 'PRE ALTA', 'ACE', 'POLIZA DE SEGURO', 'NO', 'SIN SEGURO', 'EN TRAMITE 05/12/2026', 'CANCELADO', 'IMSS CANCELADO', 'NA', '1234'];
$su = ['', 'OK', 'ALTA 02-12-26', 'VENCE 01-02-27', 'VENCE 01-12-26', 'VENCE 20-12-26', 'FALTA ALTA', 'VENCIDO', 'ACE VENCE 01-02-27', 'ACE VENCIDA',
       'ACE CANCELADA', 'CANCELADO', 'PRE ALTA', serie('2026-11-30'), 'OTRA COSA'];
foreach ($im as $a) foreach ($su as $b) {
  $q = ['k' => ['im', 'su']];
  if ($x = Requisitos::imss($a)) $q['im'] = $x;
  if ($x = Requisitos::sua($b)) $q['su'] = $x;
  $qs[] = $q;
  // (con lo demás)
  $qs[] = ['k' => ['in', 'me', 'ad', 'im', 'su'], 'in' => ['f' => '2026-12-01', 'c' => 'APROBADO'], 'me' => ['f' => '2026-12-01'], 'ad' => ['t' => 'VENCIDO']] + $q;
}
// (CDU) «no viene en la última base de ingreso» (nv): sola, con la ruta crítica y con lo demás
foreach (['2026-12-09', '2026-11-30'] as $nv) {
  $qs[] = ['k' => ['in'], 'in' => ['f' => '2026-12-01', 'c' => 'APROBADO'], 'nv' => $nv];
  $qs[] = ['k' => ['im', 'su'], 'im' => ['e' => 's'], 'su' => ['e' => 'ok'], 'nv' => $nv];
  $qs[] = ['k' => ['im', 'su', 'me'], 'nv' => $nv];
}
// (CDU) «ACCESO DENEGADO: <motivo>» en cualquier celda del renglón (en GE, la columna CN): con y sin motivo, en mayúsculas o minúsculas,
// «ACCESO NEGADO», lo que no es la leyenda; leídas del Excel (la celda después de los cursos) y a mano, solas, con la ruta crítica y con lo demás
foreach (['ACCESO DENEGADO: NO PRESENTÓ SU ALTA', 'acceso denegado: reincidencia', 'ACCESO DENEGADO', 'ACCESO DENEGADO:', 'Acceso negado - falta de pago',
          'NO ACCESO DENEGADO', 'ACCESO PERMITIDO'] as $d)
  $qs[] = $lee([serie('2026-11-01'), serie('2026-11-01'), serie('2026-11-01'), 'APROBADO', '', '', '', $d]);
foreach (['NO PRESENTÓ SU ALTA', ''] as $d) {
  $qs[] = ['k' => [], 'dn' => $d];
  $qs[] = ['k' => ['in', 'me'], 'in' => ['f' => '2026-12-01', 'c' => 'APROBADO'], 'me' => ['t' => 'VENCIDO'], 'dn' => $d];
  $qs[] = ['k' => ['im', 'su'], 'su' => ['e' => 'ok'], 'dn' => $d];
}
// (TMZ, fase 2 del control documental) los documentos de la persona y de su empresa (q.dc) y la baja (q.db): cada estado, con su vencimiento
// pasado, por vencer, lejano o sin vencimiento, y otros días de aviso; solos, con la ruta crítica y con lo demás (vale en cualquier planta: la
// trae la base que pone el control documental)
$dcs = [['INE', 'ok', '2027-08-01', 15], ['Alta en el IMSS', 'falta', '', 15], ['Certificado médico', 'rev', '', 15], ['DC-3 Alturas', 'cor', '', 15],
        ['Acta constitutiva (de la empresa)', 'rec', '', 15], ['Opinión del SAT (de la empresa)', 'ok', '2026-12-20', 15], ['Póliza (de la empresa)', 'ok', '2026-12-05', 15],
        ['REPSE (de la empresa)', 'ok', '', 30], ['SUA (de la empresa)', 'ok', '2027-01-10', 45], ['Constancia', 'raro', '', 15]];
foreach ($dcs as $i => $d) {
  $qs[] = ['k' => ['dc'], 'dc' => [$d]];
  $qs[] = ['k' => ['dc'], 'dc' => array_slice($dcs, 0, $i + 1)];
}
$qs[] = ['k' => ['dc'], 'dc' => []];
$qs[] = ['k' => ['dc'], 'dc' => [$dcs[0], $dcs[7]], 'db' => 'DADO DE BAJA POR SU EMPRESA (20/12/2026)'];
$qs[] = ['k' => ['dc'], 'dc' => $dcs, 'db' => 'SU EMPRESA ESTÁ DESACTIVADA EN EL CONTROL DOCUMENTAL'];
$qs[] = ['k' => ['dc', 'im', 'su'], 'dc' => [$dcs[1], $dcs[0]], 'su' => ['e' => 'ok']];
$qs[] = ['k' => ['dc', 'in', 'me'], 'dc' => [$dcs[0]], 'in' => ['f' => '2026-12-01', 'c' => 'APROBADO'], 'me' => ['t' => 'VENCIDO'], 'dn' => 'REINCIDENCIA'];
// (ATC) la fecha límite del IMSS (q.vi): antes, ese día y después; sola y con lo demás (en CDU la regla está apagada: no cuenta)
foreach (['2026-01-20', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-31', '2027-01-01', '2027-03-01', '2028-02-29'] as $vi) {
  $qs[] = ['k' => [], 'vi' => $vi];
  $qs[] = ['k' => ['in', 'me'], 'in' => ['f' => '2026-12-01', 'c' => 'APROBADO'], 'me' => ['t' => 'VENCIDO'], 'vi' => $vi];
  $qs[] = ['k' => ['im', 'su'], 'su' => ['e' => 'ok'], 'dn' => 'REINCIDENCIA', 'vi' => $vi];
}
$out = [];
foreach ($qs as $q) $out[] = ['q' => Requisitos::paraTelefono($q), 'php' => Requisitos::estado($q, $hoy), 'cursos' => array_map(fn($c) => Requisitos::curso($c, $hoy), $q['cu'] ?? [])];
echo json_encode(['planta' => PLANTA, 'hoy' => $hoy, 'reglas' => ControlAccesos::reglasTarjeta()['reglas']['ingreso'] ?? null, 'casos' => $out], JSON_UNESCAPED_UNICODE);
