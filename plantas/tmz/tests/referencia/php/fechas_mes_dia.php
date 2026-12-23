<?php
/* Fechas de salud escritas MES/DÍA (api/Requisitos.php: fechasMesDia, sólo la planta con la regla: CDU). Pedido del usuario: la base
   de ingreso del cliente trae el certificado médico y el antidoping mezclados, unos día/mes y otros mes/día, y la caseta daba por
   VENCIDOS los que están vigentes. Una fecha que se puede leer de las dos formas se decide contra el día en que se GUARDÓ el Excel ($ref,
   el que la carga le pasa a deRenglon), no contra el día de la carga. Sin base de datos. Hoy fijo: 7 de diciembre de 2026; el Excel,
   guardado ese mismo día salvo donde se dice. Uso: php fechas_mes_dia.php cdu | atc */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('PLANTA', $argv[1] ?? 'cdu');
define('MODO_PRUEBAS', true);
$_SERVER['HTTP_X_PRUEBA_AHORA'] = '2026-12-07 10:00:00';
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/Planta.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
require_once __DIR__ . '/../../../api/Requisitos.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }
// Una fecha como la entrega el lector de Excel: su número de serie
function serie(string $f): string { return (string)(int)round((strtotime($f . ' 12:00') - strtotime('1899-12-30 12:00')) / 86400); }
$cols = ['in' => [], 'me' => 1, 'ad' => 2, 'cu' => [], 'sa' => [], 'hs' => -1];
$hoy = '2026-12-07';
// $ref: el día en que se guardó el Excel (en ATC no cuenta: sus fechas se leen como vienen)
function lee(string $me, string $ad, string $ref = '2026-12-07'): array { global $cols; return Requisitos::deRenglon(['RAMIRO ESTEBAN VILLARREAL DUARTE', $me, $ad], $cols, $ref); }
$cdu = PLANTA !== 'atc';                       // CDU y TMZ: las reglas de la base de ingreso
ok(Requisitos::fechasMesDia() === $cdu, PLANTA . ': la regla fechasMesDia ' . ($cdu ? 'está' : 'no está'));

// 1) Texto «a/b/aaaa» con b > 12: sólo puede ser mes/día
$q = lee('11/20/2026', '12/01/2026');
if ($cdu) {
  ok(($q['me']['f'] ?? '') === '2026-11-20' && !empty($q['me']['md']), 'CDU: «11/20/2026» (texto) es el 20 de noviembre');
} else {
  ok(($q['me']['t'] ?? '') === '11/20/2026', 'ATC: «11/20/2026» sigue como texto que no se entiende (como siempre)');
}
// 2) Excel convirtió «12/03/2026» (3 de diciembre, escrito mes/día) en el 12 de marzo: como viene, el antidoping ya venció
$q = lee(serie('2026-02-12'), serie('2026-03-12'));
if ($cdu) {
  ok(($q['ad']['f'] ?? '') === '2026-12-03' && !empty($q['ad']['md']), 'CDU: el 12 de marzo (vencido) que al revés es el 3 de diciembre (vigente) se lee 3 de diciembre');
  // (la decisión ya no depende de cuánto dura cada requisito: sin otra pista, la más reciente de las dos lecturas; base 3_32: el 12
  // como día aparece 104 veces en los certificados contra ~8 de cualquier otro día: era diciembre escrito mes/día)
  ok(($q['me']['f'] ?? '') === '2026-12-02' && !empty($q['me']['md']), 'CDU: el certificado con el mismo tipo de número se lee igual: 2 de diciembre');
  $e = Requisitos::estado($q, $hoy);
  ok(!array_filter($e, fn($x) => $x[1] === 'mal'), 'CDU: ya no sale VENCIDO → ' . implode(' · ', array_column($e, 2)));
} else {
  ok(($q['ad']['f'] ?? '') === '2026-03-12', 'ATC: la fecha se lee como viene');
}
// 3) Cuándo NO se voltea
$qx = lee('', serie('2026-09-12'));  // al revés: 9 de diciembre, en el futuro → se queda (y como viene, 12 sep., vigente)
$q4 = lee('', serie('2026-01-12'));
if ($cdu) {
  ok(($qx['ad']['f'] ?? '') === '2026-09-12', 'CDU: si al revés quedaría en el futuro, se queda como viene');
  $qv = lee('', serie('2025-04-10'));  // al revés: 4 de octubre de 2025 → también vencido: se queda
  ok(Requisitos::estado($qv, $hoy)[0][1] === 'mal', 'CDU: si de las dos formas está vencido, sale vencido');
  $qd = lee('', serie('2026-06-10'));  // 10 jun. o 6 oct.: sin otra pista, la más reciente (antes dependía del día de la carga)
  ok(($qd['ad']['f'] ?? '') === '2026-10-06', 'CDU: sin otra pista, la más reciente de las dos lecturas');
  // Contra el día en que se guardó el Excel, no contra hoy: el 10/12/2026 de un Excel guardado el 7 de diciembre es posterior (al
  // revés, 12 de octubre); el mismo número en un Excel guardado el 15 de diciembre ya no lo es (la más reciente: 10 de diciembre).
  // (Una celda que ya se había cargado conserva su decisión: ver requisitos_lectura.php)
  $qg = lee('', serie('2026-12-10'), '2026-12-07');
  $qh = lee('', serie('2026-12-10'), '2026-12-15');
  ok(($qg['ad']['f'] ?? '') === '2026-10-12' && ($qh['ad']['f'] ?? '') === '2026-12-10', 'CDU: se decide contra el día en que se guardó el Excel ($ref), no contra hoy → ' . ($qg['ad']['f'] ?? '-') . ' / ' . ($qh['ad']['f'] ?? '-'));
  $qf = lee('', serie('2026-12-10'), '2026-12-07');
  ok(empty($qf['ad']['fu']), 'CDU: (y la lectura al revés no es posterior: no avisa)');
  $qf = lee('', serie('2026-12-20'), '2026-12-07');     // 20/12 (posterior) y al revés no existe (día 20)
  ok(!empty($qf['ad']['ve']) && empty($qf['ad']['fu']), 'CDU: una fecha posterior al día en que se guardó el Excel, dentro de lo que dura el examen, es su vencimiento (ve; versión 2 de las fechas)');
  $qf = lee('', serie('2027-12-20'), '2026-12-07');     // más allá de lo que dura el antidoping: no se explica
  ok(($qf['ad']['fu'] ?? '') === '2026-12-07', 'CDU: una fecha posterior que no puede ser su vencimiento queda marcada (fu) → aviso en la caseta');
  $qi = lee('', serie('2026-07-07'));  // día = mes: igual de las dos formas
  ok(empty($qi['ad']['md']), 'CDU: día y mes iguales: nada que voltear');
  $qa = lee('', serie('2026-05-20'));  // día > 12: sin duda
  ok(($qa['ad']['f'] ?? '') === '2026-05-20' && empty($qa['ad']['md']), 'CDU: una fecha con el día mayor que 12 no tiene duda: se queda');
  $r = Requisitos::resumen([lee('11/20/2026', serie('2026-03-12')), lee('', '')], $hoy);
  ok($r['fechas_mes_dia'] === 2, 'CDU: la revisión de la carga cuenta las fechas leídas mes/día → ' . $r['fechas_mes_dia']);
} else {
  ok(($qx['ad']['f'] ?? '') === '2026-09-12' && empty($q4['ad']['md']), 'ATC: nada se voltea');
  ok(Requisitos::resumen([lee('', serie('2026-03-12'))], $hoy)['fechas_mes_dia'] === 0, 'ATC: la revisión no cuenta fechas mes/día');
}
// (revisión) La inducción y los cursos con la vigencia ANTES de la fecha (un año mal escrito) también se deciden UNA vez: el mismo
// archivo vuelto a guardar otro día no cambia lo que se decidió (antes: guardado el 09/12, «INDUCCIÓN VENCIDA»; el 20/12, vigente)
$ci = ['in' => ['f' => 1, 'c' => 2, 'v' => 3], 'me' => -1, 'ad' => -1, 'cu' => [['ALTURAS', '', 4, 5]], 'sa' => [], 'hs' => -1];
$ren = ['RAMIRO ESTEBAN VILLARREAL DUARTE', '15/12/2026', 'APROBADO', '14/06/2026', '15/12/2026', '15/06/2026'];
$q9 = Requisitos::deRenglon($ren, $ci, '2026-12-09');
$q20 = Requisitos::deRenglon($ren, $ci, '2026-12-20');
if ($cdu) {
  ok(($q9['in'] ?? null) === ['v' => '2026-06-14', 'c' => 'APROBADO'] && ($q20['in'] ?? null) === ['f' => '2026-12-15', 'c' => 'APROBADO'],
     'CDU: la primera vez se decide contra el día en que se guardó el Excel (como antes): 09/12 → la vigencia; 20/12 → la fecha');
  ok(($q9['dr']['in'] ?? null) === ['2026-12-15', '2026-06-14', 'v'] && ($q9['dr']['cu:ALTURAS'] ?? null) === ['2026-12-15', '2026-06-15', 'v'],
     'CDU: …y se guarda la decisión (dr: las dos fechas y cuál se quedó)');
  $q = Requisitos::conAntes($q20, $q9, '2026-12-20');
  ok(($q['in'] ?? null) === $q9['in'] && ($q['cu'] ?? null) === $q9['cu'] && ($q['dr'] ?? null) === $q9['dr'],
     'CDU: el mismo archivo guardado el 20/12 conserva lo que se decidió con el del 09/12 (inducción y curso) → ' . json_encode($q['in'] ?? null));
  $e9 = array_column(Requisitos::estado($q9, '2026-12-21'), 2, 0); $e = array_column(Requisitos::estado($q, '2026-12-21'), 2, 0);
  ok(($e9['in'] ?? '') === ($e['in'] ?? '-'), 'CDU: el mismo color en la caseta: ' . ($e['in'] ?? '-'));
  $ren2 = $ren; $ren2[3] = '14/06/2025';
  $q = Requisitos::conAntes(Requisitos::deRenglon($ren2, $ci, '2026-12-20'), $q9, '2026-12-20');
  ok(($q['in']['f'] ?? '') === '2026-12-15', 'CDU: si la celda cambió, se decide de nuevo');
  ok(!isset(Requisitos::paraTelefono($q9)['dr']), 'CDU: la decisión (dr) no viaja a los teléfonos');
} else {
  ok(!isset($q9['dr']) && $q9 === $q20, 'ATC: nada se decide con el día de guardado (sin dr), como siempre');
}
// Lo de siempre no cambia: «NA», «VENCIDO», vacío
$q = lee('NA', 'VENCIDO');
ok(($q['me']['t'] ?? '') === Requisitos::NO_APLICA && ($q['ad']['t'] ?? '') === 'VENCIDO', PLANTA . ': «NA» y «VENCIDO» como siempre');
echo $fallas ? "\n$fallas FALLAS\n" : "\nTodo bien\n";
exit($fallas ? 1 : 0);
