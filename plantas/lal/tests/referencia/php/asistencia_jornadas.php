<?php
/* Asistencia automática: qué lecturas de la caseta cuentan como asistencia y para qué día (Asistencia::asistenciasDe).
   Sin base de datos. El personal trabaja turnos de 12 h, de día (entra hacia las 05:40) o de noche (hacia las 17:40). */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('UPLOAD_DIR', __DIR__ . '/uploads/');
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
require_once __DIR__ . '/../../../api/Personal.php';
require_once __DIR__ . '/../../../api/Omitidos.php';
require_once __DIR__ . '/../../../api/Asistencia.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }
// Una lectura: tipo, día (0 = lunes 9 de marzo de 2026, 1 = martes…) y hora; lo demás, aparte
function L(string $tipo, int $dia, string $hora, array $mas = []): array {
    $cap = date('Y-m-d', strtotime('2026-03-09 12:00:00') + $dia * 86400) . " $hora:00";
    return $mas + ['tipo' => $tipo, 'capturado' => $cap, 'recibido' => $cap, 'origen' => 'tarjeta', 'resultado' => 'CONFIRMADO'];
}
// Lo que resulta, compacto: «lun 05:40» por cada asistencia (con «s» si salió de una salida)
function res(array $lecturas): string {
    $d = ['2026-03-09' => 'lun', '2026-03-10' => 'mar', '2026-03-11' => 'mié', '2026-03-12' => 'jue'];
    return implode(', ', array_map(fn($a) => $d[$a['fecha']] . ' ' . substr($a['capturado'], 11, 5) . ($a['tipo'] === 'salida' ? 's' : ''), Asistencia::asistenciasDe($lecturas)));
}
$E = fn(int $d, string $h, array $m = []) => L('entrada', $d, $h, $m);
$S = fn(int $d, string $h, array $m = []) => L('salida', $d, $h, $m);

echo "── Turno de día ──\n";
ok(res([$E(0, '05:40'), $S(0, '17:40'), $E(1, '05:38'), $S(1, '17:45')]) === 'lun 05:40, mar 05:38', 'dos días normales: una asistencia por día');
ok(res([$E(0, '05:40'), $S(0, '12:30'), $E(0, '13:05'), $S(0, '17:40'), $E(1, '05:18')]) === 'lun 05:40, mar 05:18', 'salió a comer, volvió, y al otro día llega antes de las 05:30: cuenta el martes');
ok(res([$E(0, '05:40'), $E(0, '13:05'), $E(1, '05:18')]) === 'lun 05:40, mar 05:18', 'lo mismo sin ninguna salida registrada');
ok(res([$E(0, '05:40'), $S(0, '17:40'), $E(0, '21:00'), $E(1, '05:40')]) === 'lun 05:40, mar 05:40', 'regresó un rato en la noche sin registrar su salida: el martes cuenta igual');
ok(res([$E(0, '05:40'), $S(0, '09:00'), $E(0, '14:00'), $S(0, '17:40')]) === 'lun 05:40', 'una sola asistencia por día aunque entre dos veces');
ok(res([$E(0, '05:40'), $E(0, '17:40'), $E(1, '05:38')]) === 'lun 05:40, mar 05:38', 'su salida de la tarde leída como entrada no estorba al día siguiente');
ok(res([$E(0, '13:21'), $E(1, '05:40')]) === 'lun 13:21, mar 05:40', 'entró a media tarde sin registrar salida y al otro día entra temprano (más de 16 h después)');

echo "── Turno de noche ──\n";
ok(res([$E(0, '17:40'), $S(1, '05:35'), $E(1, '17:38'), $S(2, '05:40')]) === 'lun 17:40, mar 17:38', 'dos noches: cuenta el día en que empieza cada una, no el de la salida');
ok(res([$E(0, '17:40'), $S(1, '01:00'), $E(1, '01:30'), $S(1, '05:35')]) === 'lun 17:40', 'salió y volvió a entrar de madrugada: no gana el martes');
ok(res([$E(0, '17:40'), $E(1, '01:30'), $E(1, '17:38')]) === 'lun 17:40, mar 17:38', 'volvió a entrar de madrugada sin registrar salida: tampoco; la noche del martes sí');
ok(res([$E(0, '17:20'), $E(1, '05:36'), $E(1, '17:38')]) === 'lun 17:20, mar 17:38', 'su salida de las 05:36 leída como entrada no es asistencia del martes; su entrada de la tarde, sí');
ok(res([$E(0, '17:40'), $S(0, '23:00'), $E(1, '05:40')]) === 'lun 17:40, mar 05:40', 'lo regresaron a las 23:00 y vuelve al turno de día: son dos días');
ok(res([$E(1, '00:40')]) === 'mar 00:40' && Asistencia::asistenciasDe([$E(1, '00:40')])[0]['notas'] === ['entró de madrugada'], 'su primera lectura es de madrugada: cuenta ese día y se anota');

echo "── Salidas sin entrada ──\n";
$a = Asistencia::asistenciasDe([$S(0, '17:42')]);
ok(res([$S(0, '17:42')]) === 'lun 17:42s' && $a[0]['notas'] === ['sin entrada registrada'], 'no se leyó su credencial al entrar, pero salió por la tarde: cuenta, y se anota');
ok(res([$S(0, '17:42'), $E(1, '05:40')]) === 'lun 17:42s, mar 05:40', '…y al otro día su entrada cuenta normal');
ok(res([$S(1, '05:40')]) === '', 'una salida de la mañana sin entrada no cuenta (puede ser la del turno de noche de ayer)');
ok(res([$E(0, '17:20'), $S(1, '17:35')]) === 'lun 17:20, mar 17:35s', 'dobló turno (noche y día) sin salir: su salida de la tarde le da el martes');
ok(res([$E(0, '05:40'), $S(0, '12:30'), $S(0, '17:40')]) === 'lun 05:40', 'dos salidas seguidas el mismo día no agregan nada');
ok(res([$S(0, '13:00'), $E(0, '13:30'), $E(1, '05:40')]) === 'lun 13:00s, mar 05:40', 'lo primero que se le leyó fue una salida y volvió a entrar enseguida: al otro día su entrada cuenta');
ok(res([$S(0, '05:35'), $E(0, '06:30'), $E(0, '07:15'), $E(0, '17:40')]) === 'lun 17:40', 'salió del turno de noche, volvió a entrar dos veces en la mañana (no cuenta) y entró a su turno de la tarde (sí)');

echo "── Lo que no cuenta ──\n";
ok(res([$E(0, '06:00', ['resultado' => 'OTRO_NOMBRE'])]) === '', 'una lectura cuyo nombre leído era de otra persona');
ok(res([$E(0, '05:40'), $S(1, '05:00', ['origen' => 'admin']), $E(1, '05:38')]) === 'lun 05:40, mar 05:38', 'la salida que da Administración no cuenta ni cambia nada');
ok(res([$S(0, '17:50', ['origen' => 'admin'])]) === '', '…ni da asistencia');
ok(res([L('entrada', 0, '10:15', ['recibido' => '2026-03-09 09:55:00'])]) === '', 'la hora del teléfono va 20 minutos adelante de cuando llegó al servidor');
ok(res([L('entrada', 0, '10:05', ['recibido' => '2026-03-09 09:55:00'])]) === 'lun 10:05', '…10 minutos sí se toleran');
ok(res([L('entrada', 0, '06:00', ['recibido' => '2026-03-18 10:00:00'])]) === '', 'un registro que llega 9 días después de su hora');
ok(res([L('entrada', 0, '06:05', ['recibido' => '2026-03-09 11:00:00'])]) === 'lun 06:05', 'el que llega unas horas tarde (la caseta sin señal) sí cuenta');
$a = Asistencia::asistenciasDe([$E(0, '06:00', ['origen' => 'manual', 'resultado' => 'MANUAL'])]);
ok(count($a) === 1 && $a[0]['notas'] === ['ID escrito a mano'], 'un ID escrito a mano cuenta, y se anota');

echo $fallas ? "\n$fallas FALLAS\n" : "\nTODO BIEN\n";
exit($fallas ? 1 : 0);
