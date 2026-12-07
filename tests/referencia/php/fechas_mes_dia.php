<?php
/* Fechas de salud escritas MES/DÍA (api/Requisitos.php: fechasMesDia, sólo la planta con la regla: CDU). Pedido del usuario: la base
   de ingreso del cliente trae el certificado médico y el antidoping mezclados, unos día/mes y otros mes/día, y la caseta daba por
   VENCIDOS los que están vigentes. Sin base de datos. Hoy fijo: 7 de diciembre de 2026. Uso: php fechas_mes_dia.php cdu | atc */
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
function lee(string $me, string $ad): array { global $cols; return Requisitos::deRenglon(['RAMIRO ESTEBAN VILLARREAL DUARTE', $me, $ad], $cols); }
$cdu = PLANTA === 'cdu';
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
  ok(($q['me']['f'] ?? '') === '2026-02-12' && empty($q['me']['md']), 'CDU: el certificado del 12 de febrero sigue vigente como viene (12 meses): no se toca');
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
  ok(($qv['ad']['f'] ?? '') === '2025-04-10', 'CDU: si al revés también está vencido, se queda como viene (vencido de verdad)');
  $qd = lee('', serie('2026-06-10'));  // como viene, vigente (vence el 10 dic.); al revés 6 oct. → no se toca
  ok(($qd['ad']['f'] ?? '') === '2026-06-10', 'CDU: si como viene está vigente, no se toca');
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
// Lo de siempre no cambia: «NA», «VENCIDO», vacío
$q = lee('NA', 'VENCIDO');
ok(($q['me']['t'] ?? '') === Requisitos::NO_APLICA && ($q['ad']['t'] ?? '') === 'VENCIDO', PLANTA . ': «NA» y «VENCIDO» como siempre');
echo $fallas ? "\n$fallas FALLAS\n" : "\nTodo bien\n";
exit($fallas ? 1 : 0);
