<?php
/*
 * Ninguna consulta compara un valor ENVIADO («?») con un texto fijo de la consulta («''», «'x'»).
 *
 * Por qué (15/12/2026, «Sustituir toda la base» en CDU): en el servidor de producción el valor enviado y el texto fijo se comparan
 * con reglas distintas (utf8mb4_general_ci y utf8mb4_unicode_ci) y la consulta falla con «Illegal mix of collations … for operation
 * '<>'». En la base de las pruebas los dos usan la misma y nunca falla, así que sólo esta revisión lo detecta. Se reproduce con un
 * MariaDB arrancado con --skip-character-set-client-handshake --collation-server=utf8mb4_unicode_ci. Lo que se compara con un texto
 * fijo se decide en PHP y se manda como 1 o 0 (ver el UPDATE $mover de Personal::importar).
 */
$raiz = dirname(__DIR__, 3);
$archivos = array_merge(glob($raiz . '/api/*.php'), glob($raiz . '/api/lib/*.php'), [$raiz . '/descargar.php', $raiz . '/instalar.php']);
$malo = [
    '/\?\s*(<>|!=|<=>|<=|>=|=|<|>|LIKE)\s*\'/i',           // ? <> ''      ? = 'x'
    '/\'\s*(<>|!=|<=>|<=|>=|=|<|>)\s*\?/',                 // '' = ?
    '/\b(NULLIF|IFNULL|COALESCE)\s*\(\s*\?\s*,\s*\'/i',    // NULLIF(?, '')
    '/\b(NULLIF|IFNULL|COALESCE)\s*\(\s*\'[^\']*\'\s*,\s*\?/i',
];
/** CONCAT('%', ?, '%'): un valor enviado y un texto fijo juntos (sin contar lo que va entre comillas al buscar el «?») */
function concatMalo(string $s): ?string {
    if (!preg_match_all('/\bCONCAT(?:_WS)?\s*\(((?:[^()\']|\'[^\']*\')*)\)/i', $s, $mm, PREG_SET_ORDER)) return null;
    foreach ($mm as $m) {
        $sinTextos = preg_replace('/\'[^\']*\'/', "''", $m[1]);
        if (strpos($sinTextos, '?') !== false && strpos($sinTextos, "''") !== false) return $m[0];
    }
    return null;
}
$fallas = 0; $revisadas = 0;
foreach ($archivos as $f) {
    if (!is_file($f)) continue;
    foreach (token_get_all((string)file_get_contents($f)) as $t) {
        if (!is_array($t) || !in_array($t[0], [T_CONSTANT_ENCAPSED_STRING, T_ENCAPSED_AND_WHITESPACE], true)) continue;
        $s = $t[1];
        if (!preg_match('/\b(SELECT|UPDATE|INSERT|DELETE|WHERE|SET)\b/', $s) || strpos($s, '?') === false) continue;
        $revisadas++;
        $hallado = [];
        foreach ($malo as $p) if (preg_match($p, $s, $m)) $hallado[] = trim($m[0]);
        if (($c = concatMalo($s)) !== null) $hallado[] = $c;
        foreach ($hallado as $h) {
            $fallas++;
            echo 'FALLA ' . basename($f) . ':' . $t[2] . ' junta un valor enviado con un texto fijo («' . $h . '»): ' .
                 'en producción falla con «Illegal mix of collations». Decide eso en PHP (y manda 1 o 0, o el texto ya armado).' . "\n";
        }
    }
}
echo ($fallas ? "\n$fallas FALLA(S)" : "OK    Ninguna de las $revisadas consultas con valores enviados los compara con un texto fijo") . "\n";
exit($fallas ? 1 : 0);
