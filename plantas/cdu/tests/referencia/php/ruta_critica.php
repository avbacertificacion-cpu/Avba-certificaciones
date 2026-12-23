<?php
/* La RUTA CRÍTICA: el N° IMSS y el SUA de cada persona (api/Requisitos.php, sólo la planta con la regla ingreso.rutaCritica: CDU).
   Pedido del usuario: «La validación de la plataforma debe tomar como ruta crítica el IMSS y el SUA que vienen en las bases… Si no
   los tienen, ya debe marcar en rojo porque es la ruta crítica». Sin IMSS o sin SUA: critico (no entra); la PRE ALTA cuenta como que
   tiene los dos; una póliza de seguro privada vale mientras no venza. Del IMSS NUNCA se guarda el número. Sin base de datos y con
   datos inventados. Hoy fijo: 8 de diciembre de 2026. Uso: php ruta_critica.php cdu | atc */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('PLANTA', $argv[1] ?? 'cdu');
define('MODO_PRUEBAS', true);
$_SERVER['HTTP_X_PRUEBA_AHORA'] = '2026-12-08 10:00:00';
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/Planta.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
require_once __DIR__ . '/../../../api/Requisitos.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }
function serie(string $f): string { return (string)(int)round((strtotime($f . ' 12:00') - strtotime('1899-12-30 12:00')) / 86400); }
$cdu = PLANTA !== 'atc';                       // CDU y TMZ: las reglas de la base de ingreso
$hoy = '2026-12-08';
ok(Requisitos::rutaCritica() === $cdu, PLANTA . ': la regla rutaCritica ' . ($cdu ? 'está' : 'no está'));

// Los títulos como en la base de ingreso del cliente: el IMSS y varias columnas del SUA (una por mes) junto al carnet
$titulos = ['CARNET', 'N° IMSS', 'SUA ENERO 2026', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION', 'DC-3 ALTURAS'];
$c = Requisitos::columnas($titulos, [6 => 'SALUD (EXAMENES MEDICOS)', 9 => 'CURSOS']);   // (los grupos van en el renglón de arriba)
if ($cdu) {
  ok(($c['im'] ?? null) === 1 && ($c['su'] ?? null) === [2, 3], 'CDU: reconoce la columna del N° IMSS y las dos del SUA');
  ok(count($c['cu']) === 1 && $c['cu'][0][0] === 'ALTURAS', 'CDU: el IMSS y el SUA no se toman por cursos');
  ok(Requisitos::columnas(['CARNET', 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO'], []) !== [], 'CDU: un archivo sólo con el IMSS y el SUA también se lee');
  // Una lista de RR. HH. con sólo el NSS no es la base de ingreso: guardarla borraría la inducción, la salud y los cursos (revisión)
  ok(Requisitos::columnas(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO', 'NSS'], []) === [], 'CDU: una lista que sólo trae el NSS no se lee como requisitos');
  // El registro patronal de la empresa no es el número del trabajador
  ok((Requisitos::columnas(['CARNET', 'REGISTRO PATRONAL IMSS', 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE'], [])['im'] ?? null) === 2, 'CDU: el «REGISTRO PATRONAL IMSS» no se toma por el N° IMSS');
} else {
  ok(!isset($c['im']) && !isset($c['su']), 'ATC: el IMSS y el SUA no se leen (como siempre)');
  ok(count($c['cu']) === 1, 'ATC: los cursos, como siempre');
}

// Un renglón: [carnet, IMSS, SUA enero, SUA octubre, nombre, empresa, certificado, antidoping, inducción, curso]
function lee(string $imss, string $suaEne, string $suaOct): array {
  global $c;
  return Requisitos::deRenglon(['AVBA-0287', $imss, $suaEne, $suaOct, 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'EMPRESA DE PRUEBA', '01/10/2026', '01/10/2026', '01/10/2026', ''], $c);
}
function niveles(array $q): array { global $hoy; return array_values(array_filter(Requisitos::estado($q, $hoy), fn($e) => $e[0] === 'im' || $e[0] === 'su')); }
function criticos(array $q): array { global $hoy; return Requisitos::criticos($q, $hoy); }

if ($cdu) {
  // 1) El N° IMSS: sólo SI lo tiene (el número nunca se guarda)
  foreach (['12-34-56-7890-1', '12345678901', '1234567890', '12 34 56 7890 1', '1.2345678901E10'] as $v)
    ok((Requisitos::imss($v)['e'] ?? '') === 's' && count(Requisitos::imss($v)) === 1, "IMSS «{$v}»: lo tiene (sin el número)");
  ok(Requisitos::imss('PREALTA') === ['e' => 'pa'] && Requisitos::imss('Pre alta') === ['e' => 'pa'], 'IMSS «PREALTA»: pre alta');
  ok(Requisitos::imss('ACE') === ['e' => 'p', 't' => 'ACE'], 'IMSS «ACE»: póliza de seguro (la aseguradora)');
  ok((Requisitos::imss('PÓLIZA DE GASTOS MÉDICOS')['e'] ?? '') === 'p', 'IMSS «PÓLIZA DE GASTOS MÉDICOS»: póliza de seguro');
  ok(Requisitos::imss('ACE 98765432') === ['e' => 'p', 't' => 'ACE'] && Requisitos::imss('POLIZA GNP 123456789') === ['e' => 'p', 't' => 'POLIZA GNP'], 'IMSS «ACE 98765432»: póliza (su número no es el NSS ni se guarda)');
  // Lo que dice que NO lo tiene se revisa antes que la póliza (revisión: «SIN SEGURO» entraba como póliza)
  foreach (['SIN SEGURO', 'NO TIENE SEGURO', 'SIN SEGURO SOCIAL', 'SIN PÓLIZA', 'PENDIENTE SEGURO', 'BAJA DEL SEGURO', 'FALTA SEGURO'] as $v)
    ok(Requisitos::imss($v) === ['e' => 'no'], "IMSS «{$v}»: no lo tiene");
  ok(Requisitos::imss('SEGURO SOCIAL 12345678901') === ['e' => 's'] && (Requisitos::imss('SEGURO POPULAR')['e'] ?? '') === 'x', 'IMSS «SEGURO SOCIAL …» es el IMSS; «SEGURO POPULAR» no es una póliza (se avisa)');
  // Una fecha junto a un texto no es el NSS (revisión: «EN TRÁMITE 05/12/2026» contaba como «lo tiene»)
  ok(Requisitos::imss('EN TRÁMITE 05/12/2026') === ['e' => 'no'] && Requisitos::imss('PENDIENTE 05-12-2026') === ['e' => 'no'] && Requisitos::imss('BAJA 30/11/2026') === ['e' => 'no'], 'IMSS «EN TRÁMITE 05/12/2026»: no lo tiene');
  ok(Requisitos::imss('PREALTA 05/12/2026') === ['e' => 'pa'], 'IMSS «PREALTA 05/12/2026»: pre alta');
  ok((Requisitos::imss('ACE VENCE 01/02/2026')['e'] ?? '') === 'p', 'IMSS «ACE VENCE 01/02/2026»: póliza');
  ok((Requisitos::imss('ALTA 02/12/2026')['e'] ?? '') === 'x' && Requisitos::imss('NSS 12-34-56-7890-1') === ['e' => 's'], 'IMSS con texto: sólo cuenta un número que no es fecha');
  ok(Requisitos::imss('05/12/2026') === ['e' => 'x', 't' => 'UNA FECHA, NO EL NÚMERO'] && Requisitos::imss('12345') === ['e' => 'x', 't' => 'NÚMERO INCOMPLETO'], 'IMSS con sólo una fecha o un número incompleto: se avisa');
  ok(Requisitos::imss('NO') === ['e' => 'no'] && Requisitos::imss('En trámite') === ['e' => 'no'], 'IMSS «NO» / «En trámite»: no lo tiene');
  ok(Requisitos::imss('N/A') === ['e' => 'x', 't' => 'NO APLICA'], 'IMSS «N/A»: no se sabe (se avisa)');
  ok(Requisitos::imss('') === null && Requisitos::imss('-') === null && Requisitos::imss('0') === null, 'IMSS vacío, «-» o «0»: no lo tiene');
  // 2) El SUA, con sus fechas día-mes-año como vienen en la base
  ok(Requisitos::sua('OK') === ['e' => 'ok'], 'SUA «OK»: al corriente');
  ok(Requisitos::sua('ALTA 02-12-26') === ['e' => 'alta', 'f' => '2026-12-02'], 'SUA «ALTA 02-12-26»: el 2 de diciembre');
  ok(Requisitos::sua('ALTA-05-10-26') === ['e' => 'alta', 'f' => '2026-10-05'], 'SUA «ALTA-05-10-26»');
  ok(Requisitos::sua('ALTA 30/11/2026') === ['e' => 'alta', 'f' => '2026-11-30'], 'SUA «ALTA 30/11/2026»');
  ok(Requisitos::sua(serie('2026-11-21')) === ['e' => 'fecha', 'f' => '2026-11-21'], 'SUA con sólo una fecha (número de serie de Excel)');
  ok(Requisitos::sua('VENCE 01-02-27') === ['e' => 'vence', 'f' => '2027-02-01'], 'SUA «VENCE 01-02-27»: el 1 de febrero de 2027');
  ok(Requisitos::sua('PRE ALTA') === ['e' => 'pre'] && Requisitos::sua('PRE ALTA 05-12-26') === ['e' => 'pre', 'f' => '2026-12-05'], 'SUA «PRE ALTA» (con o sin fecha)');
  ok(Requisitos::sua('FALTA ALTA') === ['e' => 'falta', 't' => 'FALTA ALTA'], 'SUA «FALTA ALTA»: no lo tiene');
  ok((Requisitos::sua('VENCIDO')['e'] ?? '') === 'vencido', 'SUA «VENCIDO»');
  ok(Requisitos::sua('') === null && Requisitos::sua('-') === null, 'SUA vacío o «-»: no lo tiene');

  // 3) De cada persona cuenta el SUA más reciente que trae (la columna de más a la derecha con algo)
  $q = lee('12345678901', 'ALTA 05-01-26', '');
  ok(($q['su'] ?? null) === ['e' => 'alta', 'f' => '2026-01-05'], 'Con el mes nuevo vacío, cuenta el SUA anterior');
  $q = lee('12345678901', 'ALTA 05-01-26', 'FALTA ALTA');
  ok(($q['su']['e'] ?? '') === 'falta', 'Con los dos, cuenta el más reciente (a la derecha)');
  ok(in_array('im', $q['k'], true) && in_array('su', $q['k'], true), 'k dice que el archivo trae el IMSS y el SUA');

  // 4) Quién entra y quién no (hoy: 8 de diciembre de 2026)
  $bien = lee('12-34-56-7890-1', '', 'OK');
  ok(criticos($bien) === [] && niveles($bien) === [['su', 'bien', 'IMSS y SUA: al corriente']], 'IMSS y SUA «OK»: entra («IMSS y SUA: al corriente», un renglón)');
  ok(niveles(lee('12345678901', '', 'ALTA 02-12-26')) === [['su', 'bien', 'IMSS y SUA: alta del 02/12/2026']], 'IMSS y SUA con su alta: entra');
  ok(criticos(lee('', '', '')) === ['SIN IMSS', 'SIN SUA'], 'Sin IMSS ni SUA: NO ENTRA (SIN IMSS, SIN SUA)');
  ok(criticos(lee('12345678901', '', '')) === ['SIN SUA'], 'Con IMSS y sin SUA: NO ENTRA (SIN SUA)');
  // la celda del IMSS VACÍA con el SUA dado de alta: lo tiene (el SUA sólo existe con el IMSS): entra con aviso (base 3_37); «NO» sigue sin IMSS
  ok(criticos(lee('', '', 'OK')) === [] && niveles(lee('', '', 'OK')) === [['im', 'aviso', 'IMSS: la base no trae su número (su SUA sí viene)'], ['su', 'bien', 'SUA: al corriente']],
     'IMSS vacío y con SUA: entra con aviso (su número no viene en la base) → ' . json_encode(niveles(lee('', '', 'OK')), JSON_UNESCAPED_UNICODE));
  ok(criticos(lee('', '', 'ALTA 02-12-26')) === [] && criticos(lee('NO', '', 'OK')) === ['SIN IMSS'], 'IMSS vacío con el SUA «ALTA …»: entra; IMSS «NO» con el SUA «OK»: NO ENTRA');
  ok(criticos(lee('12345678901', '', 'FALTA ALTA')) === ['SIN SUA (FALTA ALTA)'], 'SUA «FALTA ALTA»: NO ENTRA');
  ok(criticos(lee('', '', 'PRE ALTA 05-12-26')) === [] && niveles(lee('', '', 'PRE ALTA 05-12-26'))[0][1] === 'bien', 'PRE ALTA en el SUA (sin IMSS): entra en verde');
  ok(criticos(lee('PREALTA', '', serie('2026-12-05'))) === [] && niveles(lee('PREALTA', '', serie('2026-12-05')))[0][1] === 'bien', 'PRE ALTA en el IMSS: entra en verde');
  ok(niveles(lee('ACE', '', 'VENCE 01-02-27')) === [['im', 'bien', 'Póliza de seguro (ACE) vigente hasta 01/02/2027']], 'Póliza de seguro vigente: entra');
  ok(criticos(lee('ACE', '', serie('2027-02-01'))) === [], 'Póliza con la fecha sola (número de serie): es su vencimiento');
  ok(criticos(lee('ACE', '', 'VENCE 01-02-26')) === ['PÓLIZA DE SEGURO VENCIDA (01/02/2026)'], 'Póliza de seguro vencida: NO ENTRA');
  ok((niveles(lee('POLIZA DE SEGURO', '', 'VENCE 15-12-26'))[0][1] ?? '') === 'aviso', 'Póliza que vence en 7 días: entra con aviso');
  ok((niveles(lee('POLIZA DE GASTOS MEDICOS', '', ''))[0] ?? null) === ['im', 'aviso', 'Póliza de seguro (GASTOS MEDICOS) sin fecha de vencimiento: revisa que esté vigente'], 'Póliza sin fecha: entra con aviso');
  ok(criticos(lee('N/A', '', 'OK')) === [] && (niveles(lee('N/A', '', 'OK'))[0][1] ?? '') === 'aviso', 'IMSS «N/A»: no se sabe, entra con aviso');
  // ACE es la póliza del EXTRANJERO (respuesta del usuario: «cuando les aparece que es ACE, es porque es extranjero. Entonces, si tienen
  // esa leyenda, debería de estar correcto. Ellos no cuentan con IMSS ni con SUA»): en la columna del SUA, con su vencimiento
  ok(Requisitos::sua('ACE VENCE 01-02-27') === ['e' => 'x', 't' => 'ACE VENCE', 'f' => '2027-02-01'], 'SUA «ACE VENCE 01-02-27»: su texto (sin números) y su fecha');
  ok(Requisitos::sua('ACE VENCIDA') === ['e' => 'vencido', 't' => 'ACE VENCIDA'], 'SUA «ACE VENCIDA»: vencido, con su texto');
  ok(niveles(lee('POLIZA DE SEGURO', '', 'ACE VENCE 01-02-27')) === [['im', 'bien', 'Póliza de seguro (ACE) vigente hasta 01/02/2027']], 'IMSS «POLIZA DE SEGURO» y SUA «ACE VENCE 01-02-27»: póliza vigente, entra (antes: «sin fecha», con aviso)');
  ok(niveles(lee('POLIZA DE SEGURO', '', "ACE\nVENCE\n28-02-27")) === [['im', 'bien', 'Póliza de seguro (ACE) vigente hasta 28/02/2027']], 'SUA en tres renglones («ACE / VENCE / 28-02-27»): igual');
  ok(criticos(lee('', '', 'ACE VENCE 01-02-27')) === [] && niveles(lee('', '', 'ACE VENCE 01-02-27')) === [['im', 'bien', 'Póliza de seguro (ACE) vigente hasta 01/02/2027']],
     'Extranjero con el IMSS VACÍO y «ACE VENCE 01-02-27» en el SUA: entra (antes: SIN IMSS, no entraba)');
  ok(criticos(lee('12345678901', '', 'ACE VENCE 01-02-27')) === [], 'Con la leyenda de ACE, el IMSS no cambia nada: entra');
  ok(criticos(lee('', '', 'ACE VENCE 01-02-26')) === ['PÓLIZA DE SEGURO VENCIDA (01/02/2026)'], 'ACE vencida (su fecha ya pasó): NO ENTRA');
  ok(criticos(lee('', '', 'ACE VENCIDA')) === ['PÓLIZA DE SEGURO VENCIDA'], 'SUA «ACE VENCIDA»: NO ENTRA (póliza vencida, no «SIN IMSS · SUA VENCIDO»)');
  ok(niveles(lee('', '', 'ACE VENCE 15-12-26')) === [['im', 'aviso', 'Póliza de seguro (ACE): vence el 15/12/2026']], 'ACE que vence en 7 días: entra con aviso');
  ok(niveles(lee('', '', 'ACE')) === [['im', 'aviso', 'Póliza de seguro (ACE) sin fecha de vencimiento: revisa que esté vigente']], 'SUA «ACE» sin fecha: entra con aviso');
  $n = niveles(lee('', '', 'ACE ALTA 05-01-26'));
  ok(criticos(lee('', '', 'ACE ALTA 05-01-26')) === [] && count($n) === 1 && $n[0][1] === 'aviso' && strpos($n[0][2], 'sin fecha de vencimiento') !== false,
     'SUA «ACE ALTA 05-01-26»: esa fecha no es su vencimiento (no se le niega la entrada por ella): entra con aviso: ' . ($n[0][2] ?? ''));
  ok(criticos(lee('', '', 'SEGURO SOCIAL ALTA')) === ['SIN IMSS'], 'SUA «SEGURO SOCIAL …» no es una póliza privada: sin IMSS, no entra');
  ok((Requisitos::estado(lee('', '', ''), $hoy)[0][1] ?? '') === 'critico', 'La ruta crítica va primero en la lista');
  // Sin la regla (p. ej. las reglas de otra planta) no cuenta
  ok(Requisitos::criticos(lee('', '', ''), $hoy, ['rutaCritica' => false] + Requisitos::reglas()) === [], 'Sin la regla, nadie se queda fuera por el IMSS o el SUA');

  // 5) Lo que se guarda: nunca el número del IMSS (ni ningún número largo)
  $todos = [];
  foreach (['12-34-56-7890-1', '12345678901', '1234567890', 'ACE 98765', 'PREALTA', '', 'NO'] as $v)
    foreach (['OK', 'ALTA 02-12-26', 'VENCE 01-02-27', 'ACE VENCE 01-02-27', 'ACE 98765432 VENCIDA', 'FALTA ALTA 12345', ''] as $s) $todos[] = lee($v, '', $s);
  $json = json_encode($todos, JSON_UNESCAPED_UNICODE);
  ok(!preg_match('/\d{5,}/', $json) && strpos($json, '7890') === false && strpos($json, '98765') === false && strpos($json, '12345') === false,
     'En lo que se guarda no queda ningún número del IMSS, de la póliza ni del SUA (sólo las fechas)');

  // 6) La revisión de la carga
  $r = Requisitos::resumen([lee('', '', ''), lee('12345678901', '', ''), lee('', '', 'OK'), lee('12345678901', '', 'OK'), lee('', '', 'PRE ALTA'),
                            lee('ACE', '', 'VENCE 01-02-27'), lee('ACE', '', 'VENCE 01-02-26'), lee('N/A', '', 'OK')], $hoy);
  ok($r['con_ruta'] === 8 && $r['ruta_critica'] === 3, 'Revisión: 8 con IMSS/SUA en el archivo, 3 no podrán entrar (' . $r['con_ruta'] . ', ' . $r['ruta_critica'] . ')');
  ok($r['sin_imss'] === 1 && $r['sin_sua'] === 2 && $r['poliza_vencida'] === 1, 'Revisión: 1 sin IMSS, 2 sin SUA, 1 póliza vencida');
  ok($r['pre_alta'] === 1 && $r['con_poliza'] === 2 && $r['ruta_revisar'] === 2, 'Revisión: 1 pre alta, 2 con póliza, 2 por revisar (el IMSS vacío con su SUA y el «N/A»)');
  // Los extranjeros con ACE en el SUA cuentan con póliza; el del IMSS vacío ya no cuenta entre quienes no podrán entrar
  $r = Requisitos::resumen([lee('POLIZA DE SEGURO', '', 'ACE VENCE 01-02-27'), lee('', '', 'ACE VENCE 01-02-27'), lee('', '', 'ACE VENCE 01-02-26'), lee('', '', '')], $hoy);
  ok($r['con_poliza'] === 3 && $r['ruta_critica'] === 2 && $r['poliza_vencida'] === 1 && $r['sin_imss'] === 1 && $r['ruta_revisar'] === 0,
     'Revisión con ACE: 3 con póliza, 2 no podrán entrar (la ACE vencida y el que no trae nada), ninguno «por revisar»: ' . json_encode([$r['con_poliza'], $r['ruta_critica'], $r['poliza_vencida'], $r['sin_imss'], $r['ruta_revisar']]));

  // 7) Las empresas exentas (regla ingreso.exentas de CDU: AVBA). Pedido del usuario: «En el ingreso, los que vengan con la compañía
  //    Avba deben aparecer en verde aún cuando les falte algo, solo los de Avba». La palabra completa, sin acentos ni puntos
  ok(Requisitos::reglas()['exentas'] === ['AVBA'], 'CDU: la regla dice que el personal de AVBA entra en verde aunque le falte algo');
  foreach (['AVBA', 'AVBA INSPECTIONS', 'Avbá ICM', 'A.V.B.A.', 'AVBA-ICM', 'GRUPO AVBA'] as $e) ok(Requisitos::exentaDe($e) === 'AVBA', "Empresa «{$e}»: es de AVBA");
  foreach (['AVBAR', 'SAVBA', 'AVBAS SA', 'GE VERNOVA', 'MONTAJES DEL GOLFO', ''] as $e) ok(Requisitos::exentaDe($e) === '', "Empresa «{$e}»: no es de AVBA");
  // En la revisión de la carga, el personal de AVBA no cuenta entre quienes NO podrán entrar
  $qs = [lee('', '', ''), lee('', '', ''), lee('12345678901', '', 'OK'), lee('NO', '', 'OK')];
  $r = Requisitos::resumen($qs, $hoy, ['AVBA', 'MONTAJES DEL GOLFO', 'AVBA INSPECTIONS', 'AVBAR SA DE CV']);
  ok($r['exentos'] === 2 && $r['ruta_exentos'] === 1 && $r['ruta_critica'] === 2 && $r['exentas'] === ['AVBA'],
     'Revisión: 2 de AVBA (1 sin su IMSS ni SUA entra de todos modos); NO podrán entrar 2 (la de MONTAJES y la de AVBAR): ' . json_encode([$r['exentos'], $r['ruta_exentos'], $r['ruta_critica']]));
  ok($r['sin_imss'] === 2 && $r['sin_sua'] === 1, 'Revisión: los motivos sólo cuentan a quienes no podrán entrar (2 sin IMSS, 1 sin SUA)');
  ok(Requisitos::resumen($qs, $hoy)['ruta_critica'] === 3, 'Revisión sin las empresas (como antes): 3 no podrán entrar');
} else {
  // ATC: aunque llegara un q con el IMSS y el SUA (no puede: no se leen), la regla no está y nadie se queda fuera
  $q = ['k' => ['im', 'su'], 'im' => ['e' => 'no']];
  ok(Requisitos::criticos($q, $hoy) === [] && !array_filter(Requisitos::estado($q, $hoy), fn($e) => $e[0] === 'im' || $e[0] === 'su'), 'ATC: sin la regla, la ruta crítica no cuenta');
  $q = Requisitos::deRenglon(['00287', '12345678901', '', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'EMPRESA DE PRUEBA', '01/10/2026', '01/10/2026', '01/10/2026', ''], $c);
  ok(!isset($q['im']) && !isset($q['su']) && !in_array('im', $q['k'], true), 'ATC: del renglón no se lee el IMSS ni el SUA');
  ok(Requisitos::resumen([$q], $hoy)['con_ruta'] === 0, 'ATC: la revisión no cuenta la ruta crítica');
  // ATC no tiene empresas exentas (la regla ingreso.exentas es sólo de CDU)
  ok(Requisitos::reglas()['exentas'] === [] && Requisitos::exentaDe('AVBA') === '' && Requisitos::exentaDe('AVBA INSPECTIONS') === '', 'ATC: no hay empresas exentas (AVBA tampoco)');
  $r = Requisitos::resumen([$q], $hoy, ['AVBA']);
  ok($r['exentos'] === 0 && $r['exentas'] === [], 'ATC: la revisión no cuenta a nadie como exento');
}
echo $fallas ? "\n$fallas FALLAS\n" : "\nTODO BIEN\n";
exit($fallas ? 1 : 0);
