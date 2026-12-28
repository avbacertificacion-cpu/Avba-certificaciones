<?php
/* Los acentos «descompuestos» (NFD) de una celda se juntan al leerla (LectorTabla::limpio, cuidado 29): con la extensión intl y sin
   ella (nfcSinIntl, por si el hosting no la tiene). Nombres inventados. Uso: php nfc.php */
declare(strict_types=1);
require_once __DIR__ . '/../../../api/lib/xlsx_lector.php';
$f = 0;
function ok(bool $c, string $m): void { global $f; if (!$c) $f++; echo ($c ? 'OK    ' : 'FALLA ') . $m . "\n"; }
$nfd = "Oscar Daniel Avendan\u{303}o Ri\u{301}os Mu\u{308}ller Garc\u{327}a";
$nfc = 'Oscar Daniel Avendaño Ríos Müller Garça';
ok(LectorTabla::limpio($nfd) === $nfc, 'limpio junta cada letra con su acento: «' . LectorTabla::limpio($nfd) . '»');
ok(LectorTabla::nfcSinIntl($nfd) === $nfc, 'sin intl, a mano: lo mismo (las vocales con su acento, la Ñ, la Ü, la Ç)');
ok(preg_replace('/\p{Mn}+/u', '', LectorTabla::nfcSinIntl("PE\u{301}REZ X\u{301}")) === 'PÉREZ X', 'un acento sobre una letra que no lo lleva se quita (sin intl)');
ok(LectorTabla::limpio("X\u{301}YZ") === 'XYZ', '…y con intl, también');
ok(LectorTabla::limpio('JOSÉ PEÑA') === 'JOSÉ PEÑA' && LectorTabla::limpio('RAMIRO ESTEBAN') === 'RAMIRO ESTEBAN', 'lo que ya viene bien no cambia');
ok(LectorTabla::limpio("\u{2060}ANA\u{00A0}LUZ") === 'ANA LUZ', 'y sigue quitando los invisibles y los espacios raros');
echo $f ? "\n$f falla(s)\n" : "\nTodo bien\n";
exit($f ? 1 : 0);
