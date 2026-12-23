<?php
/* Fechas con el MES EN LETRA («05/nov/2026»): se leen tal cual (api/lib/xlsx_lector.php: estilosMesEnLetra; api/Requisitos.php:
   lecturas). La base de ingreso de CDU mezcla «dd/mm» y «mm/dd» y, con números, el sistema decide qué fecha es (Requisitos::salud).
   Una fecha que el Excel enseña con el mes en letra no tiene esa duda: la del archivo corregido. Con un formato de números, todo
   sigue como siempre. Sin base de datos; personas inventadas. Uso: php fechas_mes_en_letra.php cdu | atc */
declare(strict_types=1);
date_default_timezone_set('America/Mexico_City');
define('PLANTA', $argv[1] ?? 'cdu');
define('MODO_PRUEBAS', true);
$_SERVER['HTTP_X_PRUEBA_AHORA'] = '2026-12-14 10:00:00';
require_once __DIR__ . '/../../../api/helpers.php';
require_once __DIR__ . '/../../../api/Planta.php';
require_once __DIR__ . '/../../../api/ControlAccesos.php';
require_once __DIR__ . '/../../../api/Requisitos.php';
require_once __DIR__ . '/../../../api/lib/xlsx_lector.php';
$fallas = 0;
function ok($c, $m) { global $fallas; if (!$c) $fallas++; echo ($c ? "OK    " : "FALLA ") . $m . "\n"; }
function serie(string $f, bool $d1904 = false): int {
    return (int)round((strtotime($f . ' 12:00') - strtotime(($d1904 ? '1904-01-01' : '1899-12-30') . ' 12:00')) / 86400);
}
$cdu = PLANTA !== 'atc';                       // CDU y TMZ: las reglas de la base de ingreso

// 1) Un libro con cada tipo de formato: estilo 1 «[$-080A]dd/mmm/yyyy», 2 «dd/mm/yyyy» (números), 3 el integrado 14 (números),
//    4 el integrado 16 «d-mmm», 5 «"vence "dd mmmm yyyy» (texto entre comillas y el mes completo), 6 «mm/dd/yyyy» con la «m» escapada
//    entre comillas (números), 7 «[h]:mm» (no es fecha)
function libro(string $ruta, bool $d1904 = false): void {
    $z = new ZipArchive();
    $z->open($ruta, ZipArchive::CREATE | ZipArchive::OVERWRITE);
    $z->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    $z->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    $z->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        . ($d1904 ? '<workbookPr date1904="1"/>' : '') . '<sheets><sheet name="GE" sheetId="1" r:id="rId1"/></sheets></workbook>');
    $z->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    $z->addFromString('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<numFmts count="5"><numFmt numFmtId="164" formatCode="[$-080A]dd/mmm/yyyy;@"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/>'
        . '<numFmt numFmtId="166" formatCode="&quot;vence &quot;dd mmmm yyyy"/><numFmt numFmtId="167" formatCode="dd/mm/yyyy&quot; mmm&quot;"/><numFmt numFmtId="168" formatCode="[h]:mm"/></numFmts>'
        . '<fonts count="1"><font><sz val="11"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders>'
        . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        . '<cellXfs count="8"><xf numFmtId="0" xfId="0"/><xf numFmtId="164" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" xfId="0" applyNumberFormat="1"/>'
        . '<xf numFmtId="14" xfId="0" applyNumberFormat="1"/><xf numFmtId="16" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" xfId="0" applyNumberFormat="1"/>'
        . '<xf numFmtId="167" xfId="0" applyNumberFormat="1"/><xf numFmtId="168" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>');
    $s = fn(string $f) => serie($f, $d1904);
    $filas = [
        ['A1' => ['t', 'CARNET'], 'B1' => ['t', 'NOMBRE'], 'C1' => ['t', 'FECHA']],
        ['A2' => ['t', 'AVBA-0001'], 'B2' => ['t', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], 'C2' => [1, $s('2026-11-05')], 'D2' => [2, $s('2026-11-05')],
         'E2' => [3, $s('2026-11-05')], 'F2' => [4, $s('2026-11-05')], 'G2' => [5, $s('2026-11-05')], 'H2' => [6, $s('2026-11-05')],
         'I2' => [7, 1.5], 'J2' => [1, 12345678901], 'K2' => [0, $s('2026-11-05')], 'L2' => [1, $s('2026-11-05') + 0.75]],
    ];
    $xml = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    foreach ($filas as $i => $cs) {
        $xml .= '<row r="' . ($i + 1) . '">';
        foreach ($cs as $ref => [$st, $v]) {
            if ($st === 't') $xml .= '<c r="' . $ref . '" t="inlineStr"><is><t>' . $v . '</t></is></c>';
            else $xml .= '<c r="' . $ref . '" s="' . $st . '"><v>' . $v . '</v></c>';
        }
        $xml .= '</row>';
    }
    $z->addFromString('xl/worksheets/sheet1.xml', $xml . '</sheetData></worksheet>');
    $z->close();
}
$tmp = sys_get_temp_dir() . '/fechas_mes_en_letra_' . getmypid() . '.xlsx';
foreach ([false, true] as $d1904) {
    libro($tmp, $d1904);
    $l = LectorTabla::leer($tmp, 'base.xlsx');
    $r = $l['renglones'][2] ?? [];
    $tag = $d1904 ? ' (libro con fechas de 1904)' : '';
    ok($l['ok'] && ($r[2] ?? '') === '2026-11-05', 'Lector: «05/nov/2026» (dd/mmm/yyyy) sale como 2026-11-05' . $tag);
    ok(($r[3] ?? '') === (string)serie('2026-11-05', $d1904), 'Lector: «05/11/2026» (dd/mm/yyyy, números) sigue saliendo como su número de serie' . $tag);
    ok(($r[4] ?? '') === (string)serie('2026-11-05', $d1904), 'Lector: el formato integrado de fecha corta (14) sigue con su número de serie' . $tag);
    ok(($r[5] ?? '') === '2026-11-05', 'Lector: el integrado «d-mmm» (16) también tiene el mes en letra' . $tag);
    ok(($r[6] ?? '') === '2026-11-05', 'Lector: el mes completo («dd mmmm yyyy») con texto entre comillas' . $tag);
    ok(($r[7] ?? '') === (string)serie('2026-11-05', $d1904), 'Lector: «mmm» dentro de comillas no cuenta: sigue el número' . $tag);
    ok(($r[8] ?? '') === '1.5', 'Lector: un formato de horas no es una fecha' . $tag);
    ok(($r[9] ?? '') === '12345678901', 'Lector: un número enorme (un NSS) con el formato de fecha no se vuelve fecha' . $tag);
    ok(($r[10] ?? '') === (string)serie('2026-11-05', $d1904), 'Lector: sin formato, el número tal cual' . $tag);
    ok(($r[11] ?? '') === '2026-11-05', 'Lector: con hora, sólo el día' . $tag);
}
@unlink($tmp);
ok(LectorTabla::mesEnLetra('[$-080A]dd/mmm/yyyy') && LectorTabla::mesEnLetra('mmm-yy') && !LectorTabla::mesEnLetra('dd/mm/yyyy')
   && !LectorTabla::mesEnLetra('mm-dd-yy') && !LectorTabla::mesEnLetra('"mmm" 0') && !LectorTabla::mesEnLetra('mmmm'),
   'mesEnLetra: con «mmm» y día o año sí; los de números, «mmm» entre comillas o sólo el mes, no');

// 2) Requisitos: la fecha «AAAA-MM-DD» de salud se lee TAL CUAL; el número de serie, como siempre
$cols = ['in' => [], 'me' => 1, 'ad' => 2, 'cu' => [], 'sa' => [], 'hs' => -1];
$lee = fn(string $me, string $ad, ?array $antes = null) => Requisitos::deRenglon(['RAMIRO ESTEBAN VILLARREAL DUARTE', $me, $ad], $cols, '2026-12-14', $antes);
// 10 de marzo: al revés es el 3 de octubre (más reciente y antes del día en que se guardó): con números se lee 3 de octubre
$q = $lee((string)serie('2026-03-10'), (string)serie('2026-03-10'));
ok(($q['ad']['f'] ?? '') === ($cdu ? '2026-10-03' : '2026-03-10'), ($cdu ? 'CDU' : 'ATC') . ': con números, el 10 de marzo se ' . ($cdu ? 'decide como siempre (la más reciente: 3 de octubre)' : 'lee como viene'));
$q = $lee('2026-03-10', '2026-03-10');
ok(($q['ad']['f'] ?? '') === '2026-03-10' && empty($q['ad']['md']), 'Con el mes en letra, el antidoping del 10 de marzo es el 10 de marzo (no se voltea)');
ok(($q['me']['f'] ?? '') === '2026-03-10' && empty($q['me']['md']), 'Con el mes en letra, el certificado del 10 de marzo es el 10 de marzo');
if ($cdu) {
    $est = Requisitos::estado($q, '2026-12-14');
    $ad = array_values(array_filter($est, fn($e) => $e[0] === 'ad'))[0] ?? null;
    ok($ad && $ad[1] === 'mal', 'CDU: así, el antidoping del 10 de marzo está VENCIDO (con números salía vigente hasta abril)');
    // la celda guardada como número y ahora con el mes en letra: se decide de nuevo, tal cual
    $antes = $lee((string)serie('2026-03-10'), (string)serie('2026-03-10'));
    $q2 = Requisitos::conAntes($lee('2026-03-10', '2026-03-10'), $antes, '2026-12-14');
    ok(($q2['ad']['f'] ?? '') === '2026-03-10' && ($q2['ad']['r'] ?? '') === '2026-03-10', 'CDU: lo guardado con el número de serie no se queda: la celda cambió y se lee tal cual');
    // y la misma celda otra vez: conserva su decisión
    $q3 = Requisitos::conAntes($lee('2026-03-10', '2026-03-10'), $q2, '2026-12-14');
    ok(($q3['ad']['f'] ?? '') === '2026-03-10', 'CDU: la siguiente carga con la misma celda conserva la fecha');
    // una fecha posterior a cuando se guardó el Excel sigue avisándose (o es su vencimiento), aunque venga con el mes en letra
    $q = $lee('2026-12-02', '2027-05-28');
    ok(($q['ad']['f'] ?? '') === '2027-05-28' && !empty($q['ad']['ve']), 'CDU: un antidoping «28/may/2027» (después de que se guardó el Excel) es su vencimiento, como siempre');
    // la otra celda con el mes en letra no voltea a la dudosa (la lectura conjunta sólo con dos dudosas)
    $q = $lee('2026-11-03', (string)serie('2026-03-11'));
    ok(($q['me']['f'] ?? '') === '2026-11-03' && ($q['ad']['f'] ?? '') === '2026-11-03', 'CDU: la dudosa junto a una con el mes en letra se decide como siempre (3 de noviembre)');
}
echo $fallas ? "\n$fallas FALLA(S)\n" : "\nTODO BIEN\n";
exit($fallas ? 1 : 0);
