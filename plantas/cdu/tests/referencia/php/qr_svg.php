<?php
// Un código QR en SVG (para las pruebas del lector de QR de CDU): php qr_svg.php "00287"
require __DIR__ . '/../../../api/lib/qrcode.php';
$t = (string)($argv[1] ?? '');
$qr = QRCode::getMinimumQRCode($t, QR_ERROR_CORRECT_LEVEL_M);
$n = $qr->getModuleCount();
$m = 4;
$p = '';
for ($r = 0; $r < $n; $r++) for ($c = 0; $c < $n; $c++) if ($qr->isDark($r, $c)) $p .= 'M' . ($c + $m) . ' ' . ($r + $m) . 'h1v1h-1z';
$l = $n + 2 * $m;
echo '<svg xmlns="http://www.w3.org/2000/svg" width="' . ($l * 10) . '" height="' . ($l * 10) . '" viewBox="0 0 ' . $l . ' ' . $l . '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="' . $p . '"/></svg>';
