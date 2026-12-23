<?php
/* La lectura de la base de ingreso (api/Requisitos.php, deRenglon y conAntes) con lo que trae el Excel del cliente (CDU, bases 3_x):
   cada fecha de salud dudosa se decide UNA vez (contra el día en que se GUARDÓ el Excel) y la celda que no cambió conserva esa decisión
   aunque el archivo se vuelva a guardar otro día; el certificado y el antidoping dudosos los dos se leen igual (la lectura conjunta más
   cercana); una fecha posterior al día en que se guardó el Excel avisa («… es posterior a cuando se guardó el Excel: revisa»), nunca ✔;
   la inducción (la vigencia antes de la fecha, «NA», fechas «11/15/2026») y los cursos; la calificación de la inducción con la regla
   calificacionEstricta (CDU) y como siempre en ATC; «CANCELADO» en el IMSS o en el SUA de una póliza. Datos inventados. Sin base de datos.
   Uso: php requisitos_lectura.php cdu | atc [decisiones]
   Con «decisiones» sólo imprime en JSON cómo se leyeron unos renglones: correr.sh lo corre con varios AHORA= (otro día de la carga,
   cada uno en su proceso: ControlAccesos::ahora se guarda una vez) y compara que salga lo mismo. */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('PLANTA', $argv[1] ?? 'cdu');
define('MODO_PRUEBAS', true);
$_SERVER['HTTP_X_PRUEBA_AHORA'] = getenv('AHORA') ?: '2026-12-09 10:00:00';
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/Planta.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
require_once __DIR__ . '/../../../api/Requisitos.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }
function serie(string $f): string { return (string)(int)round((strtotime($f . ' 12:00') - strtotime('1899-12-30 12:00')) / 86400); }
$cdu = PLANTA !== 'atc';                       // CDU y TMZ: las reglas de la base de ingreso
$hoy = substr($_SERVER['HTTP_X_PRUEBA_AHORA'], 0, 10);
// [nombre, cert, antidoping, ind fecha, ind calif, ind vigencia, curso fecha, curso vigencia]
$cols = ['in' => ['f' => 3, 'c' => 4, 'v' => 5], 'me' => 1, 'ad' => 2, 'cu' => [['ALTURAS', 'OTROS', 6, 7]], 'sa' => [], 'hs' => -1];
// (ATC no tiene la regla fechasMesDia: sus fechas no se deciden contra el día en que se guardó el Excel; se lee como lo hace la carga)
function lee(array $r, ?string $ref = '2026-12-09', ?array $antes = null): array {
  global $cols, $cdu;
  return Requisitos::deRenglon(array_merge(['RAMIRO ESTEBAN VILLARREAL DUARTE'], $r) + array_fill(0, 8, ''), $cols, $cdu ? $ref : null, $antes);
}
function niv(array $q, string $k, ?array $R = null): string { global $hoy; foreach (Requisitos::estado($q, $hoy, $R) as $e) if ($e[0] === $k) return $e[1] . ' ' . $e[2]; return '(nada)'; }
function fs(array $q): string { return ($q['me']['f'] ?? '-') . ' ' . ($q['ad']['f'] ?? '-'); }

// ── Para correr.sh: las decisiones de unos renglones (con el día en que se guardó el Excel fijo), que no deben depender del día de la carga
if (($argv[2] ?? '') === 'decisiones') {
  $filas = [[serie('2026-12-10'), serie('2026-06-12')], [serie('2026-02-12'), serie('2026-02-12')], ['5/18/2026', serie('2026-08-05')],
            [serie('2026-07-06'), serie('2026-07-09')], [serie('2026-03-12'), serie('2026-01-12')], ['', '5/28/2027'],
            ['', '', serie('2027-10-13'), 'APROBADO', serie('2027-04-12')], ['', '', '11/15/2026', 'APROBADO', '5/14/2027'],
            ['', '', '', '', '', serie('2027-11-09'), serie('2027-11-08')], ['', '', '', '', '', serie('2026-11-09'), serie('2026-11-09')]];
  $q1 = lee([serie('2026-12-10'), serie('2026-12-15')]);
  echo json_encode(['filas' => array_map(fn($r) => lee($r), $filas),
                    'conAntes' => Requisitos::conAntes(lee([serie('2026-12-10'), serie('2026-12-15')], '2026-12-20'), $q1, '2026-12-20')], JSON_UNESCAPED_UNICODE), "\n";
  exit(0);
}

if ($cdu) {
  // 1) La fecha dudosa se decide contra el día en que se guardó el Excel (no contra el de la carga)
  $q = lee([serie('2026-12-10'), serie('2026-06-12')]);
  ok(fs($q) === '2026-10-12 2026-12-06', 'CDU: guardado el 9/dic: 10/12 (posterior) → 12/10 y 12/06 → 06/12 (la más reciente) → ' . fs($q));
  // 2) El mismo número en el certificado y el antidoping: la misma fecha
  $q = lee([serie('2026-02-12'), serie('2026-02-12')]);
  ok(fs($q) === '2026-12-02 2026-12-02', 'CDU: el mismo número en las dos columnas da la misma fecha (02/12/2026) → ' . fs($q));
  // 3) El renglón escrito mes/día («5/18/2026»): la fecha dudosa del mismo renglón se lee al revés (y así está VENCIDO)
  $q = lee(['5/18/2026', serie('2026-08-05')]);
  ok(($q['ad']['f'] ?? '') === '2026-05-08' && str_starts_with(niv($q, 'ad'), 'mal ANTIDOPING VENCIDO'), 'CDU: con «5/18/2026» en el renglón, 05/08 es el 8 de mayo: ' . niv($q, 'ad'));
  $q = lee(['18/05/2026', serie('2026-08-05')]);
  ok(($q['ad']['f'] ?? '') === '2026-08-05', 'CDU: con «18/05/2026» (día/mes) en el renglón, 05/08 es el 5 de agosto');
  // 4) Los dos dudosos y sin pista: la más reciente de cada uno, salvo que así queden leídos de formas distintas: entonces la lectura
  //    CONJUNTA (los dos como vienen o los dos al revés) que deja sus fechas a 30 días o menos
  $q = lee([serie('2026-07-06'), serie('2026-07-09')]);
  ok(fs($q) === '2026-07-06 2026-07-09', 'CDU: 06/07 y 09/07 se leen igual (6 y 9 de julio: 3 días; al revés 92) → ' . fs($q) . ' (antes: el antidoping al 7 de septiembre)');
  $q = lee([serie('2026-03-12'), serie('2026-01-12')]);
  ok(fs($q) === '2026-12-03 2026-12-01' && !empty($q['me']['md']) && !empty($q['ad']['md']), 'CDU: 12/03 y 12/01 se voltean los dos (la más reciente de cada uno ya los lee igual) → ' . fs($q));
  $q = lee([serie('2026-01-04'), serie('2026-01-12')]);
  ok(fs($q) === '2026-04-01 2026-12-01', 'CDU: 04/01 y 12/01, que la más reciente ya lee igual (al revés), no se cambian por estar más cerca como vienen (el antidoping «12/01» es de la ola de diciembre) → ' . fs($q));
  $q = lee([serie('2026-05-02'), serie('2026-02-12')]);
  ok(fs($q) === '2026-05-02 2026-12-02', 'CDU: leídos de formas distintas pero sin una lectura conjunta a 30 días o menos (79 y 300): la más reciente de cada uno → ' . fs($q));
  $q = lee([serie('2026-06-04'), serie('2026-04-06')]);
  ok(fs($q) === '2026-06-04 2026-06-04', 'CDU: si las dos lecturas conjuntas quedan igual de cerca, cada una la más reciente → ' . fs($q));
  // 5) Una fecha posterior al día en que se guardó el Excel no puede ser la del examen (versión 2 de las fechas, base 3_37): dentro de
  // lo que dura el examen es su VENCIMIENTO (ve); más allá, si no es un año mal escrito, aviso con las dos fechas (fu), nunca ✔
  $q = lee(['', '5/28/2027']);
  ok(($q['ad'] ?? null) === ['f' => '2027-05-28', 'md' => 1, 've' => 1, 'r' => '5/28/2027', 'rv' => Requisitos::VERSION_FECHAS], 'CDU: antidoping «5/28/2027» → {f, md, ve, r, rv} → ' . json_encode($q['ad'] ?? null));
  ok(niv($q, 'ad') === 'bien Antidoping vigente hasta 28/05/2027 (la fecha del Excel es su vencimiento)', 'CDU: → ' . niv($q, 'ad'));
  $q = lee([serie('2026-12-15'), '']);
  ok(niv($q, 'me') === 'aviso Certificado médico: vence el 15/12/2026 (la fecha del Excel es su vencimiento)', 'CDU: certificado 15/12/2026 (después del 9/dic) → ' . niv($q, 'me'));
  $q = lee([serie('2028-12-15'), '']);
  ok(str_starts_with(niv($q, 'me'), 'aviso Certificado médico: la fecha 15/12/2028 es posterior a cuando se guardó el Excel (09/12/2026): revisa'), 'CDU: certificado 15/12/2028 (más allá de lo que dura) → ' . niv($q, 'me'));
  ok(!str_starts_with(niv($q, 'me', null), 'bien'), 'CDU: nunca ✔ vigente');

  // 6) CADA FECHA DUDOSA SE DECIDE UNA VEZ: la misma fila con el Excel vuelto a guardar el 12/dic (sin tocar la celda)
  $r1 = [serie('2026-12-10'), serie('2026-12-15')];
  $q1 = lee($r1, '2026-12-09');
  $sinAntes = lee($r1, '2026-12-12');
  ok(($sinAntes['me']['f'] ?? '') === '2026-12-10', 'CDU: (sin lo guardado, el 10/12 se decidiría otra vez y saldría 10 de diciembre: el problema de la revisión)');
  $q2 = lee($r1, '2026-12-12', $q1);
  ok(($q2['me'] ?? null) === ($q1['me'] ?? 0) && ($q2['me']['f'] ?? '') === '2026-10-12', 'CDU: con lo guardado, la misma celda conserva su fecha: 12/10/2026 → ' . ($q2['me']['f'] ?? '-'));
  $q3 = Requisitos::conAntes(lee($r1, '2026-12-20'), $q1, '2026-12-20');
  ok($q3['me'] === $q1['me'] && $q3['ad'] === $q1['ad'], 'CDU: lo mismo con conAntes (la carga: ya sabe de quién es cada renglón), guardado el 20/dic');
  ok(!empty($q3['ad']['ve']) && str_starts_with(niv($q3, 'ad'), 'aviso Antidoping: vence el 15/12/2026'), 'CDU: la fecha posterior sigue como su vencimiento mientras la celda no cambie → ' . niv($q3, 'ad'));
  $sinAntes = lee($r1, '2026-12-20');
  ok(empty($sinAntes['ad']['ve']), 'CDU: (sin lo guardado, el 15/12 guardado el 20/dic ya sería la fecha del examen: por eso se conserva)');
  // la celda cambió: se decide de nuevo contra el día en que se guardó el nuevo Excel
  $q4 = lee([serie('2026-11-12'), serie('2026-12-15')], '2026-12-20', $q1);
  ok(($q4['me']['f'] ?? '') === '2026-12-11' && $q4['ad'] === $q1['ad'], 'CDU: si la celda cambia, se decide otra vez (11/12/2026); la otra conserva la suya → ' . fs($q4));
  // lo que se guardó antes de esto (sin «r») se decide de nuevo una vez
  $viejo = ['k' => ['me', 'ad'], 'me' => ['f' => '2026-10-12', 'md' => 1], 'ad' => ['t' => 'FECHA FUTURA (15/12/2026)']];
  $q5 = Requisitos::conAntes(lee($r1, '2026-12-20'), $viejo, '2026-12-20');
  ok(($q5['me']['f'] ?? '') === '2026-12-10' && isset($q5['me']['r']), 'CDU: lo guardado antes de esto (sin la celda) se decide de nuevo una vez → ' . fs($q5));
  // la otra celda del renglón conserva su decisión de antes y también era dudosa: la misma lectura que ella
  $q6 = lee([serie('2026-07-06'), serie('2026-07-09')], '2026-12-09', ['k' => ['me', 'ad'], 'me' => ['f' => '2026-06-07', 'md' => 1, 'r' => serie('2026-07-06')]]);
  ok(fs($q6) === '2026-06-07 2026-09-07', 'CDU: con el certificado volteado en una carga anterior, el antidoping nuevo también se voltea → ' . fs($q6));
  $q7 = lee([serie('2026-07-06'), serie('2026-07-09')], '2026-12-09', ['k' => ['me', 'ad'], 'me' => ['f' => '2026-07-06', 'r' => serie('2026-07-06')]]);
  ok(fs($q7) === '2026-07-06 2026-07-09', 'CDU: con el certificado como viene en una carga anterior (6 de julio), el antidoping nuevo se lee igual (9 de julio: 3 días) → ' . fs($q7));
  // un .csv (sin el día en que se guardó): la primera vez contra el día de la carga; después, lo guardado
  $qc1 = lee(['', serie('2026-12-10')], '2026-12-09');
  $qc2 = lee(['', serie('2026-12-10')], '2026-12-11', $qc1);
  ok(($qc1['ad']['f'] ?? '') === '2026-10-12' && ($qc2['ad']['f'] ?? '') === '2026-10-12', 'CDU: un .csv cargado el 9 y el 11/dic: la misma fecha (12/10/2026)');
  // lo que viaja al teléfono no trae la celda tal cual
  $t = Requisitos::paraTelefono($q1);
  ok(!isset($t['me']['r']) && !isset($t['ad']['r']) && !isset($t['me']['rv']) && $t['me']['f'] === '2026-10-12' && !empty($t['ad']['ve']), 'CDU: al teléfono va sin «r» ni «rv» (con f, md y ve)');

  // 7) Inducción: la vigencia antes de la fecha (el año mal escrito); fechas de texto mes/día; «NA»
  $q = lee(['', '', serie('2026-10-13'), 'APROBADO', serie('2026-04-12')]);
  ok(str_starts_with(niv($q, 'in'), 'bien Inducción vigente hasta 13/04/2027'), 'CDU: inducción 13/10/2026 con vigencia 12/04/2026 (la vigencia mal escrita: se calcula) → ' . niv($q, 'in'));
  $q = lee(['', '', serie('2027-10-13'), 'APROBADO', serie('2027-04-12')]);
  ok(($q['in'] ?? null) === ['v' => '2027-04-12', 'c' => 'APROBADO'] && niv($q, 'in') === 'bien Inducción vigente hasta 12/04/2027',
     'CDU: inducción 13/10/2027 (posterior a cuando se guardó el Excel: la FECHA mal escrita) con vigencia 12/04/2027 → ' . niv($q, 'in'));
  $q = lee(['', '', '11/15/2026', 'APROBADO', '5/14/2027']);
  ok(niv($q, 'in') === 'bien Inducción vigente hasta 14/05/2027', 'CDU: inducción «11/15/2026» y «5/14/2027» (texto mes/día) → ' . niv($q, 'in'));
  $q = lee(['', '', 'NA', 'N/A', 'NO APLICA']);
  ok(!in_array('in', $q['k'], true) && niv($q, 'in') === '(nada)', 'CDU: inducción «NA» en las tres: no se toma en cuenta');
  $q = lee(['', '', 'NA', '', '']);
  ok(!in_array('in', $q['k'], true), 'CDU: «NA» en la celda de la fecha: no se toma en cuenta');
  $q = lee(['', '', '', 'NA', 'N/A']);
  ok(!in_array('in', $q['k'], true), 'CDU: «NA» en las dos que traen algo (fecha vacía): no se toma en cuenta');
  $q = lee(['', '', '', '', 'N/A']);
  ok(niv($q, 'in') === 'mal SIN INDUCCIÓN', 'CDU: «N/A» sólo en la vigencia, con la fecha vacía: sigue SIN INDUCCIÓN → ' . niv($q, 'in'));
  $q = lee(['', '', '', 'NA', '']);
  ok(niv($q, 'in') === 'mal SIN INDUCCIÓN', 'CDU: «NA» sólo en la calificación, con la fecha vacía: sigue SIN INDUCCIÓN → ' . niv($q, 'in'));
  $q = lee(['', '', 'PENDIENTE', 'N/A', '']);
  ok(str_starts_with(niv($q, 'in'), 'mal'), 'CDU: «PENDIENTE» en la fecha nunca es «no aplica» → ' . niv($q, 'in'));
  $q = lee(['', '', 'EN CURSO', 'NA', 'NA']);
  ok(str_starts_with(niv($q, 'in'), 'mal'), 'CDU: «EN CURSO» en la fecha con «NA» en las otras: tampoco → ' . niv($q, 'in'));
  $q = lee(['', '', serie('2026-12-06'), 'NA', serie('2027-06-05')]);
  ok(str_starts_with(niv($q, 'in'), 'bien'), 'CDU: «NA» en la calificación con fechas: manda la vigencia → ' . niv($q, 'in'));
  $q = lee(['', '', '', '', '']);
  ok(niv($q, 'in') === 'mal SIN INDUCCIÓN', 'CDU: vacía sigue siendo SIN INDUCCIÓN');
  // 8) Cursos: «11/15/2026» (texto) es mes/día; la vigencia igual o antes de la fecha no se usa (o la fecha, si es la mal escrita)
  $q = lee(['', '', '', '', '', '11/15/2026', '11/15/2027']);
  ok(($q['cu'][0] ?? null) === ['ALTURAS', 'OTROS', '2026-11-15', '2027-11-15'], 'CDU: curso «11/15/2026»/«11/15/2027» se lee (antes se perdía)');
  $q = lee(['', '', '', '', '', serie('2026-11-09'), serie('2026-11-09')]);
  $c = Requisitos::curso($q['cu'][0], $hoy);
  ok($c[3] === '2027-11-09' && $c[4] === 'vigente' && $c[5] === true, 'CDU: curso con la vigencia igual a la fecha → calculada ' . $c[3] . ' ' . $c[4]);
  $q = lee(['', '', '', '', '', serie('2026-04-23'), serie('2024-04-23')]);
  $c = Requisitos::curso($q['cu'][0], $hoy);
  ok($c[3] === '2027-04-23' && $c[5] === true, 'CDU: curso con la vigencia antes de la fecha → calculada ' . $c[3]);
  $q = lee(['', '', '', '', '', serie('2027-06-21'), serie('2027-06-21')]);
  ok(($q['cu'][0] ?? null) === ['ALTURAS', 'OTROS', '', '2027-06-21'], 'CDU: la vigencia copiada en la fecha (futura): sólo la vigencia');
  $q = lee(['', '', '', '', '', serie('2027-11-09'), serie('2027-11-08')]);
  ok(($q['cu'][0] ?? null) === ['ALTURAS', 'OTROS', '', '2027-11-08'], 'CDU: curso del 09/11/2027 (posterior: la FECHA mal escrita) con vigencia 08/11/2027 → la vigencia (no un año de más)');
} else {
  $q = lee([serie('2026-02-12'), serie('2026-02-12')]);
  ok(($q['me'] ?? null) === ['f' => '2026-02-12'] && ($q['ad'] ?? null) === ['f' => '2026-02-12'], 'ATC: las fechas se leen como vienen, sin «r» (como siempre)');
  $q = lee(['', '5/28/2027']);
  ok(($q['ad'] ?? null) === ['t' => '5/28/2027'], 'ATC: «5/28/2027» sigue como texto (como siempre)');
  // (los errores de dedo de la salud, sólo CDU: sinErrorDeDedo)
  ok((lee(['', '31/1072026'])['ad'] ?? null) === ['t' => '31/1072026'] && (lee(['338479', ''])['me'] ?? null) === ['t' => '338479'],
     'ATC: «31/1072026» y «338479» siguen como texto (como siempre)');
  $q = lee(['', '', '', '', '', '11/15/2026', '11/15/2027']);
  ok(empty($q['cu']), 'ATC: un curso «11/15/2026» no se entiende (como siempre)');
  $q = lee(['', '', serie('2026-10-13'), 'APROBADO', serie('2026-04-12')]);
  ok(str_starts_with(niv($q, 'in'), 'mal INDUCCIÓN VENCIDA'), 'ATC: la vigencia del Excel manda (como siempre)');
  $q = lee(['', '', '', '', 'N/A']);
  ok(niv($q, 'in') === 'mal SIN INDUCCIÓN', 'ATC: «N/A» en la vigencia: SIN INDUCCIÓN (como siempre)');
  $q = lee(['', '', 'NA', 'NA', 'NA']);
  ok(niv($q, 'in') === 'mal INDUCCIÓN NO APROBADA (NA)', 'ATC: «NA» en la inducción: como siempre → ' . niv($q, 'in'));
  ok(Requisitos::conAntes($q, ['k' => ['me'], 'me' => ['f' => '2026-01-01', 'r' => 'x']]) === $q, 'ATC: conAntes no cambia nada');
}
// La calificación de la inducción: con la regla calificacionEstricta (CDU), lo que dice que no pasó es ✖; en ATC, como siempre (HEAD)
ok((Requisitos::reglas()['calificacionEstricta'] ?? null) === $cdu, PLANTA . ': la regla calificacionEstricta ' . ($cdu ? 'está' : 'no está'));
$cal = fn($c, string $f = '2026-12-06', string $v = '2027-06-05') => niv(['k' => ['in'], 'in' => ['f' => $f, 'c' => (string)$c, 'v' => $v]], 'in');   // (la clave «95» llega como número)
$esperado = $cdu
  ? ['NO APROBADO' => 'mal INDUCCIÓN NO APROBADA', 'DESAPROBADO' => 'mal INDUCCIÓN NO APROBADA', 'NO APROBÓ' => 'mal INDUCCIÓN NO APROBADA',
     'No aprobo' => 'mal INDUCCIÓN NO APROBADA', 'REPROBADO VENCIDO' => 'mal INDUCCIÓN NO APROBADA', 'NO APROBADO (VENCIDO)' => 'mal INDUCCIÓN NO APROBADA',
     'VENCIDO' => 'aviso Inducción: la calificación dice «VENCIDO»', 'APROBADO' => 'bien', 'APROBAOD' => 'bien', '95' => 'mal INDUCCIÓN NO APROBADA']
  : ['NO APROBADO' => 'bien', 'DESAPROBADO' => 'bien', 'NO APROBÓ' => 'bien', 'REPROBADO VENCIDO' => 'mal INDUCCIÓN NO APROBADA',
     'VENCIDO' => 'mal INDUCCIÓN NO APROBADA (VENCIDO)', 'APROBADO' => 'bien', 'APROBAOD' => 'bien', '95' => 'mal INDUCCIÓN NO APROBADA'];
foreach ($esperado as $c => $e) ok(str_starts_with($cal($c), $e), PLANTA . ": calificación «{$c}» → " . $cal($c));
$e = $cal('VENCIDO', '2025-12-06', '2026-06-05');
ok(str_starts_with($e, $cdu ? 'mal INDUCCIÓN VENCIDA (05/06/2026)' : 'mal INDUCCIÓN NO APROBADA (VENCIDO)'), PLANTA . ': calificación «VENCIDO» con la vigencia pasada → ' . $e);
// La inducción vale a lo más 6 meses (CDU, regla induccion.maxMeses; respuesta del usuario: «Son 6 meses de vigencia»): una vigencia del
// Excel de más de la fecha + 6 meses − 1 día (con 10 días de tolerancia) vale la fecha + 6 meses − 1 día; la fecha + 18 meses − 1 día (el
// año de la FECHA mal escrito) se queda. En ATC, la del Excel (como siempre)
ok((Requisitos::reglas()['induccion']['maxMeses'] ?? null) === ($cdu ? 6 : 0), PLANTA . ': induccion.maxMeses = ' . (Requisitos::reglas()['induccion']['maxMeses'] ?? '?'));
$ind = fn(string $f, string $v, string $c = 'APROBADO') => niv(lee(['', '', serie($f), $c, serie($v)]), 'in');
$casos = [
  // [fecha, vigencia del Excel, CDU, ATC]
  ['2026-12-08', '2027-12-08', 'bien Inducción vigente hasta 07/06/2027 (el Excel dice hasta 08/12/2027: la inducción vale 6 meses)', 'bien Inducción vigente hasta 08/12/2027'],
  ['2025-12-06', '2027-06-05', 'bien Inducción vigente hasta 05/06/2027', 'bien Inducción vigente hasta 05/06/2027'],
  ['2026-12-08', '2027-06-07', 'bien Inducción vigente hasta 07/06/2027', 'bien Inducción vigente hasta 07/06/2027'],
  ['2026-12-08', '2027-06-17', 'bien Inducción vigente hasta 17/06/2027', 'bien Inducción vigente hasta 17/06/2027'],
  ['2026-12-08', '2027-06-18', 'bien Inducción vigente hasta 07/06/2027 (el Excel dice hasta 18/06/2027: la inducción vale 6 meses)', 'bien Inducción vigente hasta 18/06/2027'],
  ['2026-06-01', '2027-06-01', 'mal INDUCCIÓN VENCIDA (30/11/2026) (el Excel dice hasta 01/06/2027: la inducción vale 6 meses)', 'bien Inducción vigente hasta 01/06/2027'],
  ['2026-06-20', '2027-06-20', 'aviso Inducción: vence el 19/12/2026 (el Excel dice hasta 20/06/2027: la inducción vale 6 meses)', 'bien Inducción vigente hasta 20/06/2027'],
];
foreach ($casos as [$f, $v, $eC, $eA]) { $e = $ind($f, $v); ok($e === ($cdu ? $eC : $eA), PLANTA . ": inducción del {$f} con vigencia {$v} → {$e}"); }
$e = $ind('2026-12-08', '2027-12-08', 'VENCIDO');
ok($e === ($cdu ? 'aviso Inducción: la calificación dice «VENCIDO» pero la vigencia es hasta 07/06/2027 (el Excel dice hasta 08/12/2027: la inducción vale 6 meses): revisa' : 'mal INDUCCIÓN NO APROBADA (VENCIDO)'),
   PLANTA . ': con la calificación «VENCIDO», la misma vigencia → ' . $e);
$r = Requisitos::resumen([lee(['', '', serie('2026-12-08'), 'APROBADO', serie('2027-12-08')]), lee(['', '', serie('2025-12-06'), 'APROBADO', serie('2027-06-05')])], $hoy);
ok($r['induccion_recortada'] === ($cdu ? 1 : 0) && $r['induccion_max'] === ($cdu ? 6 : 0), PLANTA . ': la revisión de la carga cuenta ' . $r['induccion_recortada'] . ' inducción recortada');
$cmb = Requisitos::cambios(['k' => ['in']], lee(['', '', serie('2026-12-08'), 'APROBADO', serie('2027-12-08')]), $hoy);
ok(!$cdu || in_array('Inducción: (vacía) → vigente hasta 07/06/2027 (el Excel dice 08/12/2027) (del 08/12/2026)', $cmb, true), PLANTA . ': cambios lo dice → ' . json_encode($cmb, JSON_UNESCAPED_UNICODE));
// La ruta crítica (CDU): «CANCELADO» en el IMSS (en cualquier parte) es que no lo tiene; el SUA «CANCELADO» de quien tiene póliza, en rojo
if ($cdu) {
  foreach (['CANCELADO', 'IMSS CANCELADO', 'PÓLIZA CANCELADA', 'ACE CANCELADO'] as $t) ok((Requisitos::imss($t)['e'] ?? '') === 'no', "CDU: IMSS «{$t}» = no lo tiene");
  ok((Requisitos::sua('CANCELADO')['e'] ?? '') === 'falta', 'CDU: SUA «CANCELADO» = no lo tiene');
  foreach ([['POLIZA DE SEGURO', 'CANCELADO'], ['ACE', 'ACE CANCELADA']] as [$im, $su]) {
    $q = ['k' => ['im', 'su'], 'im' => Requisitos::imss($im), 'su' => Requisitos::sua($su)];
    ok(niv($q, 'im') === 'critico PÓLIZA DE SEGURO CANCELADA', "CDU: IMSS «{$im}» y SUA «{$su}» → " . niv($q, 'im'));
  }
}
// ── (CDU) La versión 2 de las fechas (base 3_37): la calificación con una fecha, la vigencia igual a la fecha, «PENDIENTE LLEGADA», la
// inducción del renglón como ancla de una fecha de salud dudosa, la fecha posterior a cuando se guardó el Excel como su vencimiento, el
// año mal escrito, las fechas con un error de dedo, el IMSS vacío con el SUA dado de alta y la decisión de la versión anterior
$q = lee(['', '', serie('2026-12-09'), serie('2026-12-09'), serie('2026-12-09')]);
ok($cdu ? !isset($q['in']['c']) && niv($q, 'in') === 'bien Inducción vigente hasta 09/06/2027' : niv($q, 'in') === 'mal INDUCCIÓN NO APROBADA (46365)',
   PLANTA . ': la fecha de la inducción en las tres columnas → ' . niv($q, 'in'));
ok(niv(['k' => ['in'], 'in' => ['f' => '2026-12-09', 'c' => '46365', 'v' => '2026-12-09']], 'in') === ($cdu ? 'bien Inducción vigente hasta 09/06/2027' : 'mal INDUCCIÓN NO APROBADA (46365)'),
   PLANTA . ': lo que se guardó así antes, igual (sin volver a cargar la base)');
$e = niv(lee(['', '', '', 'PENDIENTE LLEGADA', '']), 'in');
ok($e === ($cdu ? 'mal SIN INDUCCIÓN (PENDIENTE LLEGADA)' : 'mal INDUCCIÓN NO APROBADA (PENDIENTE LLEGADA)'), PLANTA . ': calificación «PENDIENTE LLEGADA» sin fechas → ' . $e);
$e = niv(lee(['', '', serie('2026-12-01'), 'PENDIENTE', serie('2027-05-31')]), 'in');
ok($e === 'mal INDUCCIÓN NO APROBADA (PENDIENTE)', PLANTA . ': «PENDIENTE» con fechas sigue «no aprobada» → ' . $e);
if ($cdu) {
  // el ancla: el antidoping «04/12/2026» (o 12 de abril) con la inducción del 6 de diciembre y el certificado escrito mes/día
  $q = lee(['2/25/2026', serie('2026-12-04'), serie('2026-12-06'), 'APROBADO', serie('2027-06-05')]);
  ok(($q['ad']['f'] ?? '') === '2026-12-04' && ($q['ad']['rv'] ?? 0) === Requisitos::VERSION_FECHAS, 'CDU: el antidoping dudoso queda en el mes antes de la inducción → ' . json_encode($q['ad']));
  // lejos de la inducción (una renovación): decide lo de siempre (la más reciente)
  $q = lee([serie('2026-03-12'), serie('2026-03-12'), serie('2026-11-05'), 'APROBADO', serie('2027-05-04')]);
  ok(fs($q) === '2026-12-03 2026-12-03', 'CDU: lejos de la inducción, la más reciente → ' . fs($q));
  // después de la inducción no es «el mes antes» (ningún examen con la fecha sin duda de las bases de CDU es de los días siguientes): el
  // certificado «12/08/2026» con la inducción del 06/12 y el antidoping escrito mes/día es el 12 de agosto, no el 8 de diciembre…
  $fila = [serie('2026-12-08'), '7/31/2026', serie('2026-12-06'), 'APROBADO', serie('2027-06-05')];
  $q = lee($fila);
  ok(($q['me']['f'] ?? '') === '2026-08-12', 'CDU: la lectura de dos días después de la inducción no es el ancla → ' . json_encode($q['me']));
  // …y lo que se decidió en una carga anterior (un Excel guardado el 06/12: ese día el 8 de diciembre no había llegado) se queda
  $antes = ['k' => ['me', 'ad', 'in'], 'me' => ['f' => '2026-08-12', 'md' => 1, 'r' => serie('2026-12-08')], 'ad' => ['f' => '2026-07-31', 'md' => 1, 'r' => '7/31/2026']];
  $q = lee($fila, '2026-12-09', $antes);
  ok(($q['me']['f'] ?? '') === '2026-08-12' && ($q['me']['rv'] ?? 0) === Requisitos::VERSION_FECHAS,
     'CDU: la inducción no voltea lo decidido antes hacia un día posterior a ella → ' . json_encode($q['me']));
  // el mismo día de la inducción sí cuenta (el certificado del 04/12 con la inducción del 04/12, antes leído 12 de abril)
  $q = lee([serie('2026-12-04'), '11/20/2026', serie('2026-12-04'), 'APROBADO', serie('2027-06-03')], '2026-12-09',
           ['k' => ['me', 'ad', 'in'], 'me' => ['f' => '2026-04-12', 'md' => 1, 'r' => serie('2026-12-04')]]);
  ok(($q['me']['f'] ?? '') === '2026-12-04', 'CDU: el examen del mismo día de la inducción → ' . json_encode($q['me']));
  // la fecha posterior a cuando se guardó el Excel: su vencimiento (dentro de lo que dura el examen)
  $q = lee([serie('2026-11-25'), '5/28/2027']);
  ok(!empty($q['ad']['ve']) && niv($q, 'ad') === 'bien Antidoping vigente hasta 28/05/2027 (la fecha del Excel es su vencimiento)', 'CDU: «5/28/2027» es su vencimiento → ' . niv($q, 'ad'));
  $q = lee([serie('2026-12-15'), serie('2026-12-15')]);
  ok(niv($q, 'me') === 'aviso Certificado médico: vence el 15/12/2026 (la fecha del Excel es su vencimiento)', 'CDU: 6 días después del guardado → ' . niv($q, 'me'));
  // el año mal escrito: con dos años menos es el certificado del mismo renglón
  $q = lee(['11/25/2026', '11/25/2028']);
  ok(($q['ad']['f'] ?? '') === '2026-11-25' && ($q['ad']['fx'] ?? '') === '2028-11-25'
     && niv($q, 'ad') === 'bien Antidoping vigente hasta 25/05/2027 (el Excel dice 25/11/2028: el año venía mal escrito)', 'CDU: «11/25/2028» con el certificado del «11/25/2026» → ' . niv($q, 'ad'));
  // …y la que no se explica: sigue el aviso
  $q = lee([serie('2026-11-25'), serie('2028-02-12')]);
  ok(!empty($q['ad']['fu']) && str_starts_with(niv($q, 'ad'), 'aviso Antidoping: la fecha 12/02/2028 es posterior'), 'CDU: más allá de su vencimiento, aviso → ' . niv($q, 'ad'));
  $r = Requisitos::resumen([lee([serie('2026-11-25'), '5/28/2027']), lee(['11/25/2026', '11/25/2028'])], $hoy);
  ok($r['fechas_vencimiento'] === 1 && $r['fechas_anio'] === 1, 'CDU: la revisión de la carga las cuenta (' . $r['fechas_vencimiento'] . ' vencimiento, ' . $r['fechas_anio'] . ' año)');
  // las fechas con un error de dedo
  ok((lee(['', '', '06-1226', 'APROBADO', serie('2027-06-05')])['in']['f'] ?? '') === '2026-12-06', 'CDU: la inducción «06-1226» es el 06/12/2026');
  ok((lee(['', '', '', '', '', '06-11-226', ''])['cu'][0][2] ?? '') === '2026-11-06', 'CDU: el curso «06-11-226» es del 06/11/2026');
  // el IMSS vacío con el SUA dado de alta: aviso, entra
  foreach (['OK', 'ALTA 02-12-26', serie('2026-11-30')] as $s) {
    $q = ['k' => ['im', 'su'], 'su' => Requisitos::sua($s)];
    ok(niv($q, 'im') === 'aviso IMSS: la base no trae su número (su SUA sí viene)' && !Requisitos::criticos($q, $hoy), "CDU: IMSS vacío con el SUA «{$s}» → " . niv($q, 'im'));
  }
  $q = ['k' => ['im', 'su'], 'im' => Requisitos::imss('NO'), 'su' => Requisitos::sua('OK')];
  ok(niv($q, 'im') === 'critico SIN IMSS', 'CDU: IMSS «NO» con el SUA «OK» sigue sin IMSS');
  ok(Requisitos::criticos(['k' => ['im', 'su']], $hoy) === ['SIN IMSS', 'SIN SUA'], 'CDU: sin IMSS ni SUA, igual que siempre');
  // la decisión de la versión anterior (sin rv): sin nada nuevo que diga otra cosa se queda; la que tenía «fu» pasa a su vencimiento
  $antes = ['k' => ['me', 'ad'], 'me' => ['f' => '2026-06-07', 'md' => 1, 'r' => serie('2026-07-06')], 'ad' => ['f' => '2027-05-28', 'md' => 1, 'fu' => '2026-12-09', 'r' => '5/28/2027']];
  $q = lee([serie('2026-07-06'), '5/28/2027'], '2026-12-09', $antes);
  ok(($q['me']['f'] ?? '') === '2026-06-07' && ($q['me']['rv'] ?? 0) === Requisitos::VERSION_FECHAS && !empty($q['ad']['ve']) && empty($q['ad']['fu']),
     'CDU: lo decidido con la versión anterior se conserva y la fecha posterior pasa a su vencimiento → ' . json_encode([$q['me'], $q['ad']]));
  ok(Requisitos::formatoAnterior($antes) && !Requisitos::formatoAnterior($q), 'CDU: «formato anterior» lo de la versión 1, no lo de la 2');
  // Las celdas de SALUD con un error de dedo (15/12/2026; pedido del usuario: «las columnas que llena el médico no están estandarizadas,
  // pone cualquier cosa»): «/» escrito como «7», le falta un separador, el año con un dígito de más o un año imposible a un dígito
  foreach ([['31/1072026', '2026-10-31', 'ed', 'bien Antidoping vigente hasta 01/05/2027 (el Excel dice «31/1072026»: tenía un error de dedo)'],
            ['17/1172026', '2026-11-17', 'ed', ''], ['11/2072026', '2026-11-20', 'ed', ''], ['31102026', '2026-10-31', 'ed', ''],
            ['06-1226', '2026-12-06', 'ed', ''], ['06-11-226', '2026-11-06', 'ed', ''],
            ['338479', '2026-09-20', 'fx', 'bien Antidoping vigente hasta 20/03/2027 (el Excel dice 20/09/2826: el año venía mal escrito)'],
            ['20/09/2826', '2026-09-20', 'fx', ''], ['2826-09-20', '2026-09-20', 'fx', ''], [serie('2062-09-20'), '2026-09-20', 'fx', '']] as [$cel, $f, $nota, $txt]) {
    $q = lee([serie('2026-12-05'), $cel]);
    $ok = ($q['ad']['f'] ?? '') === $f && isset($q['ad'][$nota]) && ($q['ad']['r'] ?? '') === $cel && ($nota !== 'ed' || $q['ad']['ed'] === $cel);
    ok($ok && ($txt === '' || niv($q, 'ad') === $txt), "CDU: el antidoping «{$cel}» es del " . $f . ' → ' . json_encode($q['ad'], JSON_UNESCAPED_UNICODE) . ' · ' . niv($q, 'ad'));
  }
  ok((lee(['20/09/2826', ''])['me']['fx'] ?? '') === '2826-09-20', 'CDU: también el certificado médico');
  // …corregida, el día y el mes se deciden como siempre: «05/1272026» es el 05/12/2026 o el 12/05/2026 (la más reciente)
  $q = lee(['', '05/1272026']);
  ok(($q['ad']['f'] ?? '') === '2026-12-05' && empty($q['ad']['md']) && ($q['ad']['ed'] ?? '') === '05/1272026', 'CDU: «05/1272026» → ' . json_encode($q['ad']));
  // lo que no se entiende de una sola forma, o un año que no está a un dígito, sigue como antes
  foreach (['31/1372026' => 'aviso Antidoping: «31/1372026»', 'PENDIENTE' => 'aviso Antidoping: «PENDIENTE»', '12345678' => 'aviso Antidoping: «12345678»',
            '20/09/2896' => 'aviso Antidoping: la fecha 20/09/2896 es posterior a cuando se guardó el Excel (09/12/2026): revisa',
            '20/12/2826' => 'aviso Antidoping: la fecha 20/12/2826 es posterior a cuando se guardó el Excel (09/12/2026): revisa',
            '17/1772026' => 'aviso Antidoping: «17/1772026»'] as $cel => $txt) {
    $q = lee(['', $cel]);
    ok(niv($q, 'ad') === $txt && empty($q['ad']['ed']) && empty($q['ad']['fx']), "CDU: «{$cel}» no se corrige → " . niv($q, 'ad'));
  }
  // guardada antes como texto (o con un año imposible: «revisa») y con la misma versión: se decide una vez más, ya corregida…
  foreach ([['t' => '31/1072026', 'r' => '31/1072026', 'rv' => Requisitos::VERSION_FECHAS], ['t' => '338479', 'r' => '338479', 'rv' => Requisitos::VERSION_FECHAS],
            ['f' => '2826-09-20', 'fu' => '2026-12-09', 'r' => '20/09/2826', 'rv' => Requisitos::VERSION_FECHAS]] as $prev) {
    $antes = ['k' => ['me', 'ad'], 'ad' => $prev];
    $q = Requisitos::conAntes(lee([serie('2026-12-05'), $prev['r']]), $antes, '2026-12-15');
    ok(isset($q['ad']['f']) && empty($q['ad']['fu']) && (!empty($q['ad']['ed']) || !empty($q['ad']['fx'])), 'CDU: «' . $prev['r'] . '» guardada antes sin corregir → ' . json_encode($q['ad']));
  }
  // …y la que ya se corrigió conserva su decisión (como cualquier celda que no cambió)
  $antes = ['k' => ['me', 'ad'], 'ad' => ['f' => '2026-12-05', 'md' => 1, 'ed' => '12/0572026', 'r' => '12/0572026', 'rv' => Requisitos::VERSION_FECHAS]];
  $q = Requisitos::conAntes(lee([serie('2026-12-05'), '12/0572026'], '2027-01-20'), $antes, '2027-01-20');
  ok(($q['ad'] ?? null) === $antes['ad'], 'CDU: la corregida conserva su decisión → ' . json_encode($q['ad'] ?? null));
  // la revisión de la carga las cuenta
  $r = Requisitos::resumen([lee([serie('2026-12-05'), '31/1072026']), lee([serie('2026-12-05'), '338479']), lee([serie('2026-12-05'), serie('2026-12-01')])], $hoy);
  ok($r['fechas_dedo'] === 1 && $r['fechas_anio'] === 1, 'CDU: la revisión cuenta ' . $r['fechas_dedo'] . ' con error de dedo y ' . $r['fechas_anio'] . ' con el año mal escrito');
  ok(in_array('Antidoping: «31/1072026» → del 31/10/2026 (el Excel dice «31/1072026»)', Requisitos::cambios(['k' => ['ad'], 'ad' => ['t' => '31/1072026']], lee(['', '31/1072026']), $hoy), true),
     'CDU: «Qué cambia» lo dice');
  ok(!isset(Requisitos::paraTelefono($q)['me']['rv']), 'CDU: la versión de la decisión no viaja al teléfono');
}
echo $fallas ? "\n$fallas FALLAS\n" : "\nTodo bien\n";
exit($fallas ? 1 : 0);
