<?php
/* LA LISTA DE UN SUA EN PDF, LEÍDA POR LA PLATAFORMA (api/LectorPdf.php, cuidado 73): sin costo, pero sólo si se puede comprobar que está completa. Los PDF de tests/referencia/pdf son INVENTADOS, hechos con
   programas distintos (Crystal Reports, Jasper, Ghostscript, «Imprimir a PDF» de Windows, Chrome…), porque cada uno guarda las letras a su manera; «banco.json» dice qué traen. Cuatro clases:
     si   se debe leer, y las personas deben salir EXACTAS (una de más o de menos deja entrar a quien no viene o deja afuera a quien sí)
     no   no se debe confiar: escaneado, con texto que no se ve, tapado, del color de su fondo o con notas encima, que por dentro dice otra cosa, un número que no es válido, el total que no cuadra o que no viene, con contraseña
     dos  el SUA de dos empresas en un archivo: se lee, y dice quién es de cuál
     hostil   hechos para tumbar el servidor (una bomba de 1 GB en 2 KB, hojas que se llaman a sí mismas): se rechazan en un momento, sin error ni quedarse con la memoria */
declare(strict_types=1);
$A = realpath(__DIR__ . '/../../../api/LectorPdf.php'); $B = __DIR__ . '/../pdf/';
if (($argv[1] ?? '') === '--uno') { require $A; $t = microtime(true); $r = LectorPdf::lista($argv[2]); echo json_encode($r + ['seg' => microtime(true) - $t, 'mb' => memory_get_peak_usage() / 1048576], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE); exit; }
$fallas = 0; function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? 'OK    ' : 'FALLA ') . $m . "\n"; }
$lim = static fn(string $t): string => trim((string)preg_replace('/\s+/u', ' ', $t));
$banco = json_decode((string)file_get_contents($B . 'banco.json'), true); $seg = $mb = 0.0; $n = ['si' => 0, 'no' => 0, 'hostil' => 0, 'dos' => 0]; $mal = [];
foreach ($banco as $d) {
    // Cada uno en su proceso, con la memoria del servidor: así se ve si alguno la acaba o deja un aviso
    $sale = []; exec(escapeshellarg(PHP_BINARY) . ' -d memory_limit=256M -d max_execution_time=30 -d display_errors=1 ' . escapeshellarg(__FILE__) . ' --uno ' . escapeshellarg($B . $d['archivo'] . '.pdf') . ' 2>&1', $sale);
    $r = json_decode(implode("\n", $sale), true); if (!is_array($r)) { $mal[] = $d['archivo'] . ' se cayó: ' . mb_substr(implode(' ', $sale), 0, 160); continue; }
    $seg = max($seg, $r['seg']); $mb = max($mb, $r['mb']); $n[$d['espera']]++;
    if ($d['espera'] === 'dos') { $x = array_map(static fn($q) => count($q['personas']), $r['empresas']); if (!$r['ok'] || $x != $d['empresas']) $mal[] = $d['archivo'] . ' (' . $d['que'] . '): ' . json_encode($x) . ' ' . $r['por_que']; continue; }
    if ($d['espera'] !== 'si') { if ($r['ok'] || $r['por_que'] === '') $mal[] = $d['archivo'] . ' (' . $d['que'] . ') se aceptó'; continue; }
    if (!$r['ok']) { $mal[] = $d['archivo'] . ' (' . $d['que'] . ') no se leyó: ' . $r['por_que']; continue; }
    $por = array_column($r['personas'], null, 1); if (count($por) !== count($d['personas']) || count($r['personas']) !== count($d['personas'])) { $mal[] = $d['archivo'] . ': son ' . count($d['personas']) . ' y salieron ' . count($r['personas']); continue; }
    foreach ($d['personas'] as [$impreso, $nss, $curp, $completo]) { $x = $por[$nss] ?? ['', '', '']; if (!in_array($lim($x[0]), [$lim($impreso), $lim($completo)], true) || ($curp !== '' && $x[2] !== $curp)) { $mal[] = $d['archivo'] . ': «' . $x[0] . '» debía ser «' . $impreso . '»'; break; } }
}
$de = static fn(string $e): array => array_values(array_filter($mal, static fn($m) => (bool)array_filter($banco, static fn($d) => $d['espera'] === $e && str_starts_with($m, $d['archivo'] . ' ') || $d['espera'] === $e && str_starts_with($m, $d['archivo'] . ':'))));
foreach (['si' => 'se leen, con cada persona exacta', 'no' => 'no se aceptan: no se puede comprobar que lo que dicen es lo que se ve, ni que están completos', 'hostil' => 'hechos para tumbar el servidor se rechazan', 'dos' => 'con el SUA de dos empresas: cada una con su gente'] as $e => $t) { $x = $de($e); ok(!$x && $n[$e] > ($e === 'dos' ? 0 : 5), $n[$e] . ' ' . $t . ($x ? ': ' . implode(' · ', array_slice($x, 0, 4)) : '')); }
ok($seg < 11 && $mb < 200, sprintf('ninguno tarda ni ocupa de más (lo más: %.1f s y %.0f MB)', $seg, $mb));      // a los 8 s se rinde (LectorPdf::MAX_SEG)

// ── Un SUA de 300, el tamaño que preocupaba: gratis y al instante ──
require $A; $t = microtime(true); $r = LectorPdf::lista($B . 'sua_300.pdf'); $s = microtime(true) - $t; ok($r['ok'] && count($r['personas']) === 300 && $r['total'] === 300 && $s < 3, sprintf('uno de 300 personas: completo en %.1f s', $s));
ok(!array_filter($r['personas'], static fn($p) => !LectorPdf::nssBien($p[1])) && LectorPdf::nssBien('50000079199') && !LectorPdf::nssBien('50000079198') && !LectorPdf::nssBien('5000007919'), 'cada número de seguridad social con su dígito bien');
$r = LectorPdf::lista($B . 'no-existe.pdf'); ok(!$r['ok'] && $r['por_que'] !== '', 'si el archivo no está, lo dice y no se cae');
echo $fallas ? "\n$fallas FALLAS\n" : "\nTODO BIEN\n"; exit($fallas ? 1 : 0);
