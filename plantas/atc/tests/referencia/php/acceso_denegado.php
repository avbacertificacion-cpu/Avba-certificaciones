<?php
/* «ACCESO DENEGADO: <motivo>» en la base de ingreso (api/Requisitos.php, sólo la planta con la regla ingreso.accesoDenegado: CDU;
   cuidado 46). Pedido del usuario: «Si en la columna CN aparece una leyenda "acceso denegado: después de los dos puntos debe existir una
   justificación" se debe negar el acceso a esa persona y mostrar el por qué, la leyenda de acceso denegado siempre va al inicio y puede
   ser en mayúsculas o minúsculas». Cómo se lee la leyenda, qué se guarda (dn), el estado (critico, primero; también el personal de AVBA),
   el color, lo que cambia y el resumen de la carga. Sin base de datos y con datos inventados. Uso: php acceso_denegado.php cdu | atc */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('PLANTA', $argv[1] ?? 'cdu');
define('MODO_PRUEBAS', true);
$_SERVER['HTTP_X_PRUEBA_AHORA'] = '2026-12-17 10:00:00';
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/Planta.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
require_once __DIR__ . '/../../../api/Requisitos.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }
$cdu = PLANTA !== 'atc';                       // CDU y TMZ: las reglas de la base de ingreso
$hoy = '2026-12-17';
ok(Requisitos::accesoDenegado() === $cdu, PLANTA . ': la regla accesoDenegado ' . ($cdu ? 'está' : 'no está'));

// 1) La leyenda: al inicio de la celda, en mayúsculas o minúsculas; el motivo es lo de después del separador (en mayúsculas)
foreach ([['ACCESO DENEGADO: NO PRESENTÓ SU ALTA', 'NO PRESENTÓ SU ALTA'], ['acceso denegado: falta de pago', 'FALTA DE PAGO'], ['Acceso Denegado:sin epp', 'SIN EPP'],
          ['ACCESO DENEGADO - motivo', 'MOTIVO'], ['ACCESO  DENEGADO.  motivo', 'MOTIVO'], ['acceso denegado por reincidir', 'POR REINCIDIR'],
          ["ACCESO DENEGADO:\nconsumo de\nalcohol", 'CONSUMO DE ALCOHOL'], ['* Acceso denegado: x', 'X'], ['⛔ ACCESO DENEGADO: y', 'Y'],
          ['ACCESO NEGADO: z', 'Z'], ['ACCESO DENEGADA: w', 'W'], ['ACCESO_DENEGADO: u', 'U'], ['ACCÉSO DENEGADO: con acento', 'CON ACENTO'],
          ['Acceso denegado: Falta inducción', 'FALTA INDUCCIÓN'], ['  ACCESO DENEGADO  :  espacios  ', 'ESPACIOS']] as [$v, $esperado])
  ok(Requisitos::denegado($v) === $esperado, json_encode($v, JSON_UNESCAPED_UNICODE) . ' → «' . $esperado . '»: ' . var_export(Requisitos::denegado($v), true));
foreach (['ACCESO DENEGADO', 'ACCESO DENEGADO:', 'ACCESO DENEGADO: -', 'acceso denegado :'] as $v)
  ok(Requisitos::denegado($v) === '', json_encode($v) . ' → negado, sin el motivo');
foreach (['NO ACCESO DENEGADO', 'SIN ACCESO DENEGADO', 'ACCESO PERMITIDO', 'ACCESO DENEGADOS', 'ACCESOS DENEGADOS', 'DENEGADO', 'ANTIDOPING DENEGADO', '', 'APROBADO'] as $v)
  ok(Requisitos::denegado($v) === null, json_encode($v, JSON_UNESCAPED_UNICODE) . ' → no es la leyenda');

// 2) Un renglón como la base de ingreso: la leyenda en la columna CN (sin título) y en la de las SANCIONES; una columna titulada «ACCESO»
$tit = ['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION', 'SANCIONES APLICADAS', 'TIEMPO DE SUSPENSIÓN', 'ACCESO'];
$c = Requisitos::columnas($tit, [3 => 'SALUD (EXAMENES MEDICOS)']);
if ($cdu) ok($c['cu'] === [], 'CDU: una columna titulada «ACCESO» no se lee como curso');
$renglon = function (string $sancion, string $cn, string $acceso = '') {
  $r = ['AVBA-0287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', '01/12/2026', '01/12/2026', '01/12/2026', $sancion, '', $acceso] + array_fill(0, 92, '');
  $r[91] = $cn;                                                     // la columna CN
  return $r;
};
$q = Requisitos::deRenglon($renglon('ACCESO DENEGADO: SANCIÓN GRAVE', 'Acceso denegado: no presentó su alta'), $c, '2026-12-16');
if ($cdu) {
  ok(($q['dn'] ?? null) === 'SANCIÓN GRAVE · NO PRESENTÓ SU ALTA', 'CDU: los motivos de las dos celdas, juntos: ' . ($q['dn'] ?? 'NULL'));
  ok(!isset($q['sa']), 'CDU: la leyenda en la columna de SANCIONES no es una sanción');
  ok(!in_array('dn', $q['k'], true), 'CDU: «dn» no va en «k»');
  $e = Requisitos::estado($q, $hoy);
  ok($e[0] === ['dn', 'critico', 'ACCESO DENEGADO: SANCIÓN GRAVE · NO PRESENTÓ SU ALTA'], 'CDU: el estado lo pone primero, critico');
  ok(Requisitos::criticos($q, $hoy) === [], 'CDU: no cuenta como ruta crítica (va aparte: denegadoDe)');
  ok(Requisitos::color($q, $hoy, 'MONTAJES DEL GOLFO') === 'rojo' && Requisitos::color($q, $hoy, 'AVBA INSPECTIONS') === 'rojo', 'CDU: rojo en la caseta, también el personal de AVBA');
  ok(Requisitos::porQue($q, $hoy, 'AVBA INSPECTIONS') === 'ACCESO DENEGADO: SANCIÓN GRAVE · NO PRESENTÓ SU ALTA', 'CDU: …y el porqué, también al de AVBA');
  $q2 = Requisitos::deRenglon($renglon('', 'ACCESO DENEGADO'), $c, '2026-12-16');
  ok(($q2['dn'] ?? null) === '' && Requisitos::estado($q2, $hoy)[0] === ['dn', 'critico', 'ACCESO DENEGADO (la base no trae el motivo)'], 'CDU: sin el motivo, «ACCESO DENEGADO (la base no trae el motivo)»');
  $q3 = Requisitos::deRenglon($renglon('', ''), $c, '2026-12-16');
  ok(!isset($q3['dn']) && Requisitos::color($q3, $hoy) === 'verde', 'CDU: sin la leyenda, nada (verde)');
  ok(Requisitos::cambios($q3, $q2, $hoy) === ['Acceso denegado: (no) → sí, sin el motivo'] && Requisitos::cambios($q, $q3, $hoy) === ['Acceso denegado: «SANCIÓN GRAVE · NO PRESENTÓ SU ALTA» → (no)'],
     'CDU: lo que cambia, en palabras: ' . json_encode(Requisitos::cambios($q, $q3, $hoy), JSON_UNESCAPED_UNICODE));
  ok(Requisitos::huella($q3) === Requisitos::huella(Requisitos::deRenglon(array_slice($renglon('', ''), 0, 9), $c, '2026-12-16')), 'CDU: quien no la trae, la misma huella que antes (no cambia)');
  $r = Requisitos::resumen([$q, $q2, $q3], $hoy);
  ok($r['denegados'] === 2 && $r['denegados_sin_motivo'] === 1 && $r['denegados_ej'] === ['SANCIÓN GRAVE · NO PRESENTÓ SU ALTA'], 'CDU: el resumen de la carga: 2, 1 sin motivo, y su ejemplo');
  // La columna de las condiciones de trabajo (la BS sin título) con la leyenda: es su ACCESO DENEGADO, no una condición
  $ct = Requisitos::columnas(['CARNET', 'NOMBRE COMPLETO', 'CERTIFICADO APROBADO'], [2 => 'SALUD']);
  $rct = ['AVBA-0287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', '01/12/2026'] + array_fill(0, 72, '');
  $rct[70] = 'acceso denegado - falta su inducción';                // la columna BS
  $qct = Requisitos::deRenglon($rct, $ct, '2026-12-16');
  ok(($qct['dn'] ?? null) === 'FALTA SU INDUCCIÓN' && !isset($qct['ct']), 'CDU: en la BS (la de las condiciones de trabajo), es su ACCESO DENEGADO');
} else {
  ok(!isset($q['dn']) && ($q['sa'] ?? '') === 'ACCESO DENEGADO: SANCIÓN GRAVE', 'ATC: no se lee; lo de la columna de sanciones sigue siendo una sanción (como siempre)');
  $e = Requisitos::estado(['k' => [], 'dn' => 'X'], $hoy);
  ok($e === [], 'ATC: aunque llegara un «dn», el estado no lo cuenta');
  ok(Requisitos::resumen([$q], $hoy)['denegados'] === 0, 'ATC: el resumen no cuenta nada');
}

echo $fallas ? "\n$fallas FALLA(S)\n" : "\nTODO BIEN\n";
exit($fallas ? 1 : 0);
