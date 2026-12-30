<?php
/* El turno de cada lectura (base local de prueba, datos inventados).
   Turnos de LAL (pedido del usuario, 23/12/2026: «aquí el corte es a las 7 pero las personas ingresan desde las 6:30»): de 07:00 a
   19:00 y de 19:00 a 07:00.
   Regla: una ENTRADA cuenta para el turno que empieza desde media hora antes (06:30 y 18:30) y una SALIDA para el
   que termina (hasta 2 h después), PERO la salida de quien tiene su entrada abierta (últimas
   16 h) va al turno de esa entrada: entrar a las 18:57 y salir a las 18:58 no se parte en dos. */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('UPLOAD_DIR', __DIR__ . '/uploads/');
@mkdir(UPLOAD_DIR, 0755, true);
define('MODO_PRUEBAS', true); $_SERVER['HTTP_X_PRUEBA_AHORA'] = '2026-12-01 12:00:00';      // el reloj, junto a las fechas de esta prueba: una lectura de hace más de 30 días es de un reloj mal puesto (ControlAccesos::RELOJ_ATRASADO)
require __DIR__ . '/../../../api/helpers.php';
require __DIR__ . '/../../../api/ControlAccesos.php';

$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }
$pdo = new PDO('mysql:host=127.0.0.1;dbname=ca_prueba;charset=utf8mb4', 'prueba', 'prueba', [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false,
]);
ControlAccesos::asegurarTabla($pdo);
$pdo->exec("DELETE FROM accesos_registros");
$ca = new ControlAccesos($pdo);
$admin = ['usuario' => 'admin', 'nombre' => 'ADMINISTRACION', 'rol' => 'ADMIN'];
$n = 0;
$lee = function (string $tipo, string $cap, string $codigo) use ($ca, $admin, &$n): string {
    $n++;
    $r = $ca->registrar(['uid' => 'turno-' . str_pad((string)$n, 10, '0', STR_PAD_LEFT), 'tipo' => $tipo, 'capturado' => $cap,
                         'lugar' => 'PUNTO DE CONTROL 1', 'codigo' => $codigo, 'persona' => 'PERSONA ' . $codigo, 'origen' => 'tarjeta'], [], $admin);
    return $r['turno'] ?? ('ERROR: ' . ($r['message'] ?? ''));
};

// 1) Entrada 18:57 y salida 18:58 (minutos después) → los dos en el turno de noche
$e = $lee('entrada', '2026-11-26 18:57:26', '00501');
$s = $lee('salida',  '2026-11-26 18:58:02', '00501');
ok($e === '2026-11-26-N' && $s === '2026-11-26-N', "entrada 18:57 y salida 18:58: mismo turno ($e / $s)");

// 2) Turno de día que se queda tarde: entra 06:50, sale 21:15 → día (por reloj sería noche)
ok($lee('entrada', '2026-11-26 06:50:00', '00502') === '2026-11-26-D' && $lee('salida', '2026-11-26 21:15:00', '00502') === '2026-11-26-D',
   'entra 06:50 y sale 21:15: turno de día (su entrada manda)');

// 3) Salida sin entrada: decide el reloj (hasta 2 h después del cambio cuenta para el que termina)
ok($lee('salida', '2026-11-26 19:28:00', '00503') === '2026-11-26-D', 'salida 19:28 sin entrada: turno de día (reloj)');

// 4) Llega antes de las 07:00: entra 06:35 (día) y sale 08:00 → día (por reloj sería la noche anterior)
ok($lee('entrada', '2026-11-26 06:35:00', '00504') === '2026-11-26-D' && $lee('salida', '2026-11-26 08:00:00', '00504') === '2026-11-26-D',
   'entra 06:35 y sale 08:00: turno de día');

// 5) Entrada de hace más de 16 h (no pasó su salida): ya no arrastra; decide el reloj
$lee('entrada', '2026-11-25 01:00:00', '00505');
ok($lee('salida', '2026-11-26 18:58:00', '00505') === '2026-11-26-D', 'entrada de hace más de 16 h: la salida va por el reloj');

// 6) Turno de noche normal: entra 18:40, sale 07:10 del día siguiente → noche del 26
ok($lee('entrada', '2026-11-26 18:40:00', '00506') === '2026-11-26-N' && $lee('salida', '2026-11-27 07:10:00', '00506') === '2026-11-26-N',
   'noche: entra 18:40 y sale 07:10 del día siguiente');

// 7) El ID se compara sin ceros: entrada «00507», salida «507» escrita a mano
ok($lee('entrada', '2026-11-26 18:40:00', '00507') === '2026-11-26-N' && $lee('salida', '2026-11-26 18:50:00', '507') === '2026-11-26-N',
   'entrada 00507 y salida 507: mismo turno');

// 8) Ya salió: una segunda salida no tiene entrada abierta y va por el reloj
$lee('entrada', '2026-11-26 18:00:00', '00508');
$lee('salida', '2026-11-26 18:10:00', '00508');
ok($lee('salida', '2026-11-26 18:20:00', '00508') === '2026-11-26-D', 'segunda salida (ya había salido): reloj');

// 9) Otra persona no cuenta: la entrada abierta es por ID
$lee('entrada', '2026-11-26 18:40:00', '00509');
ok($lee('salida', '2026-11-26 18:45:00', '00510') === '2026-11-26-D', 'la entrada de otro ID no arrastra la salida');

// 10) En el turno de noche, la persona del caso 1 queda emparejada (entrada y salida en el mismo renglón)
$filas = $pdo->query("SELECT id, uid, tipo, capturado, lugar, nombre, codigo FROM accesos_registros WHERE turno_fecha='2026-11-26' AND turno='N' ORDER BY capturado, id")->fetchAll();
$p = array_values(array_filter(ControlAccesos::emparejar($filas), fn($r) => $r['codigo'] === '00501'));
ok(count($p) === 1 && $p[0]['entrada'] === '2026-11-26 18:57:26' && $p[0]['salida'] === '2026-11-26 18:58:02' && $p[0]['minutos'] === 1,
   'en el PDF del turno de noche sale en un solo renglón (1 min dentro)');
$tot = $ca->listar(['turnos' => '2026-11-26-D,2026-11-26-N'], $admin)['totales'];
ok($tot['2026-11-26-N']['entrada'] === 4 && $tot['2026-11-26-N']['salida'] === 3, 'contadores del turno de noche: ' . json_encode($tot['2026-11-26-N']));

// 11) Horario de la planta: día 07:00–19:00 y noche 19:00–07:00; la entrada cuenta desde media hora antes, la salida hasta 2 h después
$t = fn($tipo, $hora) => implode('-', ControlAccesos::turnoDe($tipo, "2026-11-26 $hora"));
ok($t('entrada', '18:29:59') === '2026-11-26-D' && $t('entrada', '18:30:00') === '2026-11-26-N', 'entrada: hasta 18:29 es día; desde 18:30 es noche');
ok($t('entrada', '06:29:59') === '2026-11-25-N' && $t('entrada', '06:30:00') === '2026-11-26-D', 'entrada: hasta 06:29 es la noche anterior; desde 06:30 es día');
ok($t('salida', '08:59:59') === '2026-11-25-N' && $t('salida', '09:00:00') === '2026-11-26-D', 'salida (sin entrada): hasta 08:59 es la noche anterior; desde 09:00 es día');
ok($t('salida', '20:59:59') === '2026-11-26-D' && $t('salida', '21:00:00') === '2026-11-26-N', 'salida (sin entrada): hasta 20:59 es día; desde 21:00 es noche');
$r = fn($hora) => implode('-', ControlAccesos::turnoReloj("2026-11-26 $hora"));
ok($r('06:59:59') === '2026-11-25-N' && $r('07:00:00') === '2026-11-26-D' && $r('18:59:59') === '2026-11-26-D' && $r('19:00:00') === '2026-11-26-N',
   'incidencias (reloj, sin margen): el cambio es a las 07:00 y a las 19:00');
ok(str_contains(ControlAccesos::nombreTurno('2026-11-26', 'D'), '(07:00 a 19:00)') && str_contains(ControlAccesos::nombreTurno('2026-11-26', 'N'), '19:00 al'),
   'el PDF dice «07:00 a 19:00»: ' . ControlAccesos::nombreTurno('2026-11-26', 'D'));
// 12) Reinicio diario a las 06:30, cuando empieza a llegar el turno de día
$ra = fn($h) => date('Y-m-d H:i', ControlAccesos::reinicioAntes(strtotime("2026-11-26 $h")));
$rd = fn($h) => date('Y-m-d H:i', ControlAccesos::reinicioDespues(strtotime("2026-11-26 $h")));
ok($ra('06:29:59') === '2026-11-25 06:30' && $ra('06:30:00') === '2026-11-26 06:30' && $ra('23:00:00') === '2026-11-26 06:30',
   'el último reinicio: antes de las 06:30 es el de ayer');
ok($rd('06:29:59') === '2026-11-26 06:30' && $rd('06:30:00') === '2026-11-27 06:30', 'el siguiente reinicio');
ok(ControlAccesos::REINICIO === ControlAccesos::CAMBIO_DIA - ControlAccesos::MARGEN_ENTRADA, 'el reinicio es cuando empieza a entrar el turno de día (quien llega a las 06:35 no se borra a las 07:00)');
// 13) Quien entró de noche y sale a las 07:05 (después del reinicio): su salida cuenta en su noche
ok($lee('entrada', '2026-11-26 18:45:00', '00511') === '2026-11-26-N' && $lee('salida', '2026-11-27 07:05:00', '00511') === '2026-11-26-N',
   'entra 18:45 y sale 07:05 del día siguiente: los dos en su noche');
// 14) Quien llega temprano al turno de día (desde las 05:00) sigue dentro: el reinicio de las 06:30 no cierra su entrada (dentroDesde y reinicioDe dicen lo mismo)
$cierra = fn($h) => date('Y-m-d H:i', ControlAccesos::reinicioDe(strtotime("2026-11-26 $h")));
ok($cierra('04:59:59') === '2026-11-26 06:30' && $cierra('05:00:00') === '2026-11-27 06:30' && $cierra('06:20:00') === '2026-11-27 06:30' && $cierra('18:45:00') === '2026-11-27 06:30',
   'qué reinicio cierra cada entrada: la de las 04:59, el de ese día; desde las 05:00, el del día siguiente');
$iguales = true;
for ($e = strtotime('2026-11-25 00:00:00'); $e <= strtotime('2026-11-27 12:00:00'); $e += 600) for ($a = $e; $a <= $e + 129600; $a += 1800)
    if ((ControlAccesos::dentroDesde($a) <= $e) !== (ControlAccesos::reinicioDe($e) > $a)) $iguales = false;
ok($iguales, 'dentroDesde y reinicioDe coinciden a cualquier hora');
$l = fn($id, $tipo, $cap) => ['id' => $id, 'uid' => "u$id", 'tipo' => $tipo, 'capturado' => $cap, 'codigo' => '00512', 'nombre' => 'X', 'lugar' => 'ACCESO'];
$c = ControlAccesos::clasificar([$l(1, 'entrada', '2026-11-26 05:50:00'), $l(2, 'entrada', '2026-11-26 06:40:00')]);
$d = ControlAccesos::clasificar([$l(1, 'entrada', '2026-11-26 04:50:00'), $l(2, 'entrada', '2026-11-26 06:40:00')]);
ok($c[1] === 'repetida' && $c[2] === '' && $d[1] === '' && $d[2] === '', 'pasó su QR a las 05:50 y otra vez a las 06:40: cuenta una; la de las 04:50 era de la noche y cuentan las dos');
$m = ControlAccesos::clasificar([$l(1, 'entrada', '2026-11-26 05:50:00'), $l(2, 'entrada', '2026-11-27 05:55:00')]);
ok($m[1] === '' && $m[2] === '', 'llegó a las 05:50, se le olvidó su salida y al otro día llega a las 05:55: cuentan los dos días');

echo $fallas ? "$fallas FALLAS\n" : "TODO BIEN\n";
exit($fallas ? 1 : 0);
