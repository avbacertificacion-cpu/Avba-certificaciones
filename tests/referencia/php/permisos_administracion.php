<?php
/* La regla permisosAdministracion (los permisos que el guardia NO da: sólo el administrador de la planta y Administración AVBA).
   CDU la tuvo (los dispositivos electrónicos) hasta que el usuario pidió «El perfil de guardia deberá también poder agregar
   permisos»: ya no está en api/plantas/cdu.json y el guardia da todos. El código se queda por si otra planta la pide; aquí se prueba
   sin base de datos lo que decide el servidor (Personal::soloDeAdministracion) con la lista que tenía CDU, y que ni CDU ni ATC la
   tienen hoy (ControlAccesos::permisosDeAdministracion). Uso: php permisos_administracion.php cdu | atc */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('PLANTA', $argv[1] ?? 'cdu');
define('MODO_PRUEBAS', true);
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/Planta.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }

ok(ControlAccesos::permisosDeAdministracion() === [], PLANTA . ': sin la regla permisosAdministracion (el guardia da todos los permisos)');

$antes = ['CELULAR', 'COMPUTADORA', 'RADIO', 'ELECTRONICO'];          // la lista que tenía CDU
foreach ([[['CELULAR'], '', 'el permiso de celular'], [['COMPUTADORA'], 'Laptop Dell', 'el permiso de computadora o tablet'],
          [['RADIO'], '', 'el permiso de radio'], [['OTRO'], 'Bocina bluetooth JBL', 'un dispositivo electrónico'],
          [['OTRO'], 'Tablet Samsung', 'el permiso de computadora o tablet'], [['HERRAMIENTA'], 'Celular Samsung', 'el permiso de celular'],
          [['OTRO'], 'Cámara fotográfica', 'un dispositivo electrónico']] as [$tipos, $detalle, $que]) {
    $r = Personal::soloDeAdministracion($tipos, $detalle, $antes);
    ok($r === $que, 'con la regla: ' . implode(',', $tipos) . ($detalle ? " «{$detalle}»" : '') . " → «{$r}»");
}
foreach ([[['HERRAMIENTA'], 'Manguera hidráulica'], [['HERRAMIENTA'], 'Taladro y multímetro'], [['OTRO'], 'Pantalla facial'],
          [['OTRO'], 'Monitor de gases'], [['HERRAMIENTA'], '']] as [$tipos, $detalle]) {
    ok(Personal::soloDeAdministracion($tipos, $detalle, $antes) === '', 'con la regla, el guardia sí da: ' . implode(',', $tipos) . ($detalle ? " «{$detalle}»" : ''));
}
foreach ([['CELULAR'], ['COMPUTADORA'], ['RADIO']] as $tipos) {
    ok(Personal::soloDeAdministracion($tipos, '', []) === '', 'sin la regla (hoy): el guardia da ' . $tipos[0]);
}
ok(Personal::soloDeAdministracion(['OTRO'], 'Bocina bluetooth', []) === '', 'sin la regla: …y una bocina como «Otro»');
echo $fallas ? "\n$fallas FALLA(S)\n" : "\nTodo bien\n";
exit($fallas ? 1 : 0);
