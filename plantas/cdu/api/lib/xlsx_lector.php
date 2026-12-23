<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — leer un Excel (.xlsx) o un .csv, sin librerías

   Regresa los renglones de la primera hoja como arreglos de textos, con el
   número de renglón que muestra Excel como llave:
     $r = LectorTabla::leer('/ruta/archivo.xlsx', 'personal.xlsx');
     // ['ok' => true, 'renglones' => [1 => ['ID', 'NOMBRE', …], 2 => ['00287', 'RAMIRO …'], …]]
     // ['ok' => false, 'message' => 'por qué no se pudo']

   El .xlsx es un ZIP con XML: el ZIP se abre aquí mismo (con zlib, que trae
   cualquier PHP), así no hace falta la extensión zip del servidor. Los números
   se regresan como texto tal cual («287», no «287.0»).

   Todas las hojas del libro, cada una con su nombre (un .csv es una sola hoja
   sin nombre):
     $r = LectorTabla::leerHojas('/ruta/altas.xlsx', 'altas.xlsx');
     // ['ok' => true, 'hojas' => [['nombre' => 'PLANTA NORTE', 'oculta' => false, 'renglones' => [3 => […], …]], …]]
   ══════════════════════════════════════════════════════════════ */

class LectorTabla {
    public const MAX_RENGLONES = 20000;
    public const MAX_BYTES = 15 * 1048576;

    public static function leer(string $ruta, string $nombre): array {
        $tipo = self::tipo($ruta, $nombre);
        if (is_array($tipo)) return $tipo;
        return $tipo === 'xlsx' ? self::xlsx($ruta) : self::csv($ruta);
    }

    /** Todas las hojas del libro con su nombre (las vacías no). Un .csv regresa una sola hoja, sin nombre. */
    public static function leerHojas(string $ruta, string $nombre): array {
        $tipo = self::tipo($ruta, $nombre);
        if (is_array($tipo)) return $tipo;
        if ($tipo === 'csv') {
            $r = self::csv($ruta);
            return $r['ok'] ? ['ok' => true, 'hojas' => [['nombre' => '', 'oculta' => false, 'renglones' => $r['renglones']]]] : $r;
        }
        return self::xlsx($ruta, true);
    }

    /** 'xlsx' | 'csv', o por qué no se puede leer (['ok' => false, 'message' => …]). */
    private static function tipo(string $ruta, string $nombre) {
        if (!is_file($ruta)) return ['ok' => false, 'message' => 'No llegó el archivo.'];
        if (filesize($ruta) > self::MAX_BYTES) return ['ok' => false, 'message' => 'El archivo pesa más de 15 MB.'];
        $ext = strtolower(pathinfo($nombre, PATHINFO_EXTENSION));
        $inicio = (string)@file_get_contents($ruta, false, null, 0, 4);
        if ($ext === 'xls') return ['ok' => false, 'message' => 'El archivo es de un Excel antiguo (.xls). Ábrelo en Excel y guárdalo como «Libro de Excel (.xlsx)».'];
        if (str_starts_with($inicio, "PK\x03\x04")) return 'xlsx';
        if ($ext === 'xlsx') return ['ok' => false, 'message' => 'El archivo no parece un Excel válido.'];
        return 'csv';
    }

    /* ── .csv ── */
    private static function csv(string $ruta): array {
        $txt = (string)file_get_contents($ruta);
        if (str_starts_with($txt, "\xEF\xBB\xBF")) $txt = substr($txt, 3);
        if (!mb_check_encoding($txt, 'UTF-8')) $txt = mb_convert_encoding($txt, 'UTF-8', 'Windows-1252');   // CSV guardado por Excel en Windows
        $primera = strtok($txt, "\n") ?: '';
        $sep = ',';
        foreach ([';', "\t", '|'] as $s) if (substr_count($primera, $s) > substr_count($primera, $sep)) $sep = $s;
        $f = fopen('php://memory', 'w+');
        fwrite($f, $txt);
        rewind($f);
        $out = []; $n = 0;
        while (($r = fgetcsv($f, 0, $sep, '"', '')) !== false) {
            $n++;
            if ($r === [null]) continue;
            $out[$n] = array_map(fn($v) => self::limpio((string)$v), $r);
            if (count($out) > self::MAX_RENGLONES + 20) break;
        }
        fclose($f);
        return ['ok' => true, 'renglones' => $out];
    }

    /* ── .xlsx ── */
    private static function xlsx(string $ruta, bool $todas = false): array {
        $zip = self::abrirZip((string)file_get_contents($ruta));
        if ($zip === null) return ['ok' => false, 'message' => 'No se pudo abrir el Excel (¿está dañado o protegido con contraseña?).'];
        // Las hojas del libro, en su orden: nombre, archivo y si está oculta
        $hojas = [];
        $wb = self::xml($zip, 'xl/workbook.xml');
        $rels = self::xml($zip, 'xl/_rels/workbook.xml.rels');
        if ($wb && $rels && isset($wb->sheets->sheet)) {
            // El r:id de cada hoja: en el espacio de nombres «…/relationships» (el de siempre o el del formato estricto)
            $espacios = array_values(array_filter($wb->getDocNamespaces(true), fn($u) => str_ends_with((string)$u, '/relationships')));
            foreach ($wb->sheets->sheet as $sh) {
                $rid = '';
                foreach ($espacios as $u) { $v = (string)($sh->attributes($u)['id'] ?? ''); if ($v !== '') $rid = $v; }
                foreach ($rels->children() as $rel) {
                    if ((string)$rel['Id'] !== $rid) continue;
                    $t = ltrim((string)$rel['Target'], '/');
                    $hojas[] = ['nombre' => trim((string)$sh['name']), 'archivo' => str_starts_with($t, 'xl/') ? $t : 'xl/' . $t,
                                'oculta' => in_array((string)$sh['state'], ['hidden', 'veryHidden'], true)];
                }
            }
        }
        if (!$hojas) {
            if ($todas) return ['ok' => false, 'message' => 'No se pudieron leer las hojas del libro. Ábrelo en Excel y guárdalo como «Libro de Excel (.xlsx)».'];
            $hojas[] = ['nombre' => '', 'archivo' => 'xl/worksheets/sheet1.xml', 'oculta' => false];
        }
        // Textos compartidos
        $textos = [];
        if ($ss = self::xml($zip, 'xl/sharedStrings.xml')) {
            foreach ($ss->si as $si) $textos[] = self::textoDe($si);
        }
        // Las fechas que el libro enseña con el MES EN LETRA («05/nov/2026»): salen como «AAAA-MM-DD» (ver estilosMesEnLetra)
        $letra = ['estilos' => self::estilosMesEnLetra($zip), 'd1904' => $wb && preg_match('/^(1|true)$/i', (string)($wb->workbookPr['date1904'] ?? ''))];
        if (!$todas) {                                                    // sólo la primera hoja
            if (!isset($zip[$hojas[0]['archivo']])) return ['ok' => false, 'message' => 'El Excel no tiene hojas con datos.'];
            $out = self::renglonesDe($zip, $hojas[0]['archivo'], $textos, self::MAX_RENGLONES + 20, false, $letra);
            return $out === null ? ['ok' => false, 'message' => 'No se pudo leer la hoja del Excel.'] : ['ok' => true, 'renglones' => $out, 'guardado' => self::guardadoDe($zip)];
        }
        $r = []; $quedan = self::MAX_RENGLONES + 20;
        foreach ($hojas as $h) {
            if (!isset($zip[$h['archivo']])) continue;                    // hojas de gráfica, etc.
            $out = self::renglonesDe($zip, $h['archivo'], $textos, $quedan, true, $letra);
            if ($out === null) return ['ok' => false, 'message' => 'No se pudo leer la hoja «' . $h['nombre'] . '» del Excel.'];
            if (!$out) continue;
            $quedan -= count($out);
            $r[] = ['nombre' => $h['nombre'], 'oculta' => $h['oculta'], 'renglones' => $out];
            if ($quedan <= 0) return ['ok' => false, 'message' => 'El archivo tiene más de ' . self::MAX_RENGLONES . ' renglones.'];
        }
        if (!$r) return ['ok' => false, 'message' => 'El Excel no tiene hojas con datos.'];
        return ['ok' => true, 'hojas' => $r, 'guardado' => self::guardadoDe($zip)];
    }

    /** Los renglones de una hoja (llave = renglón de Excel), o null si no se pudo leer. $sinVacios: sin los renglones que
     *  sólo traen formato (una hoja con el formato corrido hasta abajo no debe llenar el tope de renglones). */
    private static function renglonesDe(array $zip, string $hoja, array $textos, int $tope, bool $sinVacios = false, array $letra = []): ?array {
        $sh = self::xml($zip, $hoja);
        if (!$sh) return null;
        $mesLetra = $letra['estilos'] ?? []; $d1904 = !empty($letra['d1904']);
        $out = []; $n = 0;
        foreach ($sh->sheetData->row as $row) {
            $n = (int)$row['r'] > $n ? (int)$row['r'] : $n + 1;          // el número de renglón de Excel
            $ren = [];
            foreach ($row->c as $c) {
                $col = self::columna((string)$c['r']);
                $t = (string)$c['t'];
                if ($t === 's') $v = $textos[(int)$c->v] ?? '';
                elseif ($t === 'inlineStr') $v = self::textoDe($c->is);
                elseif ($t === 'b') $v = ((string)$c->v) === '1' ? 'SI' : 'NO';
                elseif ($mesLetra && isset($c['s'], $mesLetra[(int)$c['s']]) && ($t === '' || $t === 'n')
                        && ($f = self::fechaDeSerie((string)$c->v, $d1904)) !== null) $v = $f;   // «05/nov/2026» → «2026-11-05»
                else $v = self::numero((string)$c->v);
                if ($col < 0) $col = count($ren);
                $ren[$col] = self::limpio($v);
            }
            if (!$ren || ($sinVacios && implode('', $ren) === '')) continue;
            $max = max(array_keys($ren));
            $fila = [];
            for ($i = 0; $i <= $max; $i++) $fila[] = $ren[$i] ?? '';
            $out[$n] = $fila;
            if (count($out) > $tope) break;
        }
        return $out;
    }

    /** El texto de una celda, limpio: sin los caracteres invisibles que se cuelan al copiar y pegar —toda la categoría Unicode
     *  «de formato» (Cf): el «word joiner» U+2060, el espacio de ancho cero U+200B, la marca U+FEFF, el guion suave U+00AD, las
     *  marcas de dirección…— y con los espacios raros (el de no separación U+00A0 y los demás separadores) como espacio normal.
     *  En la base de CDU (U11_3_5) seis nombres empezaban con U+2060: no se ve, pero esos nombres se ordenaban al final y no
     *  eran iguales, letra por letra, al mismo nombre escrito sin él. */
    public static function limpio(string $v): string {
        if ($v === '' || !preg_match('/[^\x20-\x7E]/', $v)) return trim($v);          // (lo más común: sólo ASCII)
        $s = preg_replace('/\p{Cf}+/u', '', $v);
        if ($s === null) return trim($v);                                              // (no es UTF-8 válido: tal cual)
        $s = preg_replace('/[\p{Zs}\x{2028}\x{2029}]/u', ' ', $s);
        // Los acentos «descompuestos» (NFD: la letra y su acento como dos caracteres; los deja así copiar de una Mac o de un PDF): se
        // juntan (NFC). En la base de CDU un nombre (p. ej. «Rubén Darío Villarreal Añas») venía así y quedaba «RUBE N DARI O VILLARREAL AN AS»
        if (preg_match('/\p{Mn}/u', (string)$s)) $s = self::nfc((string)$s);
        return trim((string)$s);
    }
    /** Junta cada letra con su acento (NFC): con la extensión intl de PHP, Normalizer; si el hosting no la tiene, a mano (nfcSinIntl).
     *  Un acento suelto que no se pudo juntar (sobre una letra que no lo lleva) se quita. */
    public static function nfc(string $s): string {
        if (class_exists('Normalizer')) { $n = \Normalizer::normalize($s, \Normalizer::FORM_C); if (is_string($n)) $s = $n; }
        else $s = self::nfcSinIntl($s);
        return (string)(preg_replace('/\p{Mn}+/u', '', $s) ?? $s);
    }
    /** NFC sin intl: las vocales con acento agudo, grave, circunflejo o diéresis, la Ñ (N + tilde), Ã, Õ y la Ç; lo demás, sin el acento. */
    public static function nfcSinIntl(string $s): string {
        static $t = null;
        if ($t === null) {
            $t = [];
            $tabla = ["\u{301}" => ['AÁ', 'EÉ', 'IÍ', 'OÓ', 'UÚ', 'YÝ', 'aá', 'eé', 'ií', 'oó', 'uú', 'yý'],
                      "\u{300}" => ['AÀ', 'EÈ', 'IÌ', 'OÒ', 'UÙ', 'aà', 'eè', 'iì', 'oò', 'uù'],
                      "\u{302}" => ['AÂ', 'EÊ', 'IÎ', 'OÔ', 'UÛ', 'aâ', 'eê', 'iî', 'oô', 'uû'],
                      "\u{308}" => ['AÄ', 'EË', 'IÏ', 'OÖ', 'UÜ', 'aä', 'eë', 'iï', 'oö', 'uü', 'yÿ'],
                      "\u{303}" => ['NÑ', 'nñ', 'AÃ', 'aã', 'OÕ', 'oõ'],
                      "\u{327}" => ['CÇ', 'cç']];
            foreach ($tabla as $acento => $l) foreach ($l as $par) $t[$par[0] . $acento] = mb_substr($par, 1, 1, 'UTF-8');
        }
        return strtr($s, $t);
    }

    /**
     * Los estilos de celda (cellXfs, por su número) cuyo formato enseña una fecha con el MES EN LETRA («05/nov/2026», «5-nov-26»): los
     * integrados 15, 16 y 17 y los propios con «mmm». Una fecha así se lee TAL CUAL («2026-11-05» en lugar de su número de serie):
     * quien la escribió o la revisó vio el mes con su nombre, así que no hay confusión de día y mes (la base de ingreso de CDU mezcla
     * «dd/mm» y «mm/dd» y, con números, el sistema tiene que decidir cuál es: Requisitos::salud). Con un formato de números («05/11/2026»)
     * todo sigue como siempre: el número de serie.
     */
    private static function estilosMesEnLetra(array $zip): array {
        $st = self::xml($zip, 'xl/styles.xml');
        if (!$st) return [];
        $codigos = [15 => 'd-mmm-yy', 16 => 'd-mmm', 17 => 'mmm-yy'];
        if (isset($st->numFmts->numFmt)) foreach ($st->numFmts->numFmt as $nf) $codigos[(int)$nf['numFmtId']] = (string)$nf['formatCode'];
        $out = []; $i = 0;
        if (isset($st->cellXfs->xf)) foreach ($st->cellXfs->xf as $xf) {
            if (self::mesEnLetra($codigos[(int)$xf['numFmtId']] ?? '')) $out[$i] = true;
            $i++;
        }
        return $out;
    }
    /** ¿El formato de número es una fecha con el mes en letra? (sin lo que va entre comillas o corchetes ni lo escapado; su primera sección) */
    public static function mesEnLetra(string $codigo): bool {
        $c = explode(';', (string)preg_replace(['/"[^"]*"/', '/\[[^\]]*\]/', '/\\\\./'], '', $codigo))[0];
        return (bool)preg_match('/m{3,}/i', $c) && (bool)preg_match('/[dy]/i', $c);
    }
    /** «AAAA-MM-DD» del número de serie de una fecha de Excel (sólo el día; el sistema de 1904 si el libro lo usa); null si no es un día posible. */
    private static function fechaDeSerie(string $v, bool $d1904): ?string {
        if ($v === '' || !is_numeric($v)) return null;
        $n = (int)floor((float)$v);
        if ($n < 1 || $n > 2958465) return null;                             // (el 31/12/9999 es el último día de Excel: un NSS no es fecha)
        return (new DateTime($d1904 ? '1904-01-01' : '1899-12-30'))->modify('+' . $n . ' days')->format('Y-m-d');
    }

    /** «287», no «287.0»; números grandes sin notación científica. */
    private static function numero(string $v): string {
        if ($v === '' || !is_numeric($v)) return $v;
        if (preg_match('/^-?\d+$/', $v)) return $v;
        $f = (float)$v;
        if (floor($f) == $f && abs($f) < 1e15) return number_format($f, 0, '.', '');
        return rtrim(rtrim(sprintf('%.6F', $f), '0'), '.');
    }
    private static function textoDe($nodo): string {
        if (!$nodo) return '';
        if (isset($nodo->t)) {
            $s = (string)$nodo->t;
            if (!isset($nodo->r)) return $s;
        }
        $s = '';
        foreach ($nodo->r as $r) $s .= (string)$r->t;                     // texto con formatos mezclados
        return $s !== '' ? $s : (string)($nodo->t ?? '');
    }
    private static function columna(string $ref): int {
        if (!preg_match('/^([A-Z]+)/', $ref, $m)) return -1;
        $n = 0;
        foreach (str_split($m[1]) as $ch) $n = $n * 26 + (ord($ch) - 64);
        return $n - 1;
    }
    /**
     * Cuándo se guardó el libro por última vez («AAAA-MM-DD HH:MM:SS», hora de la planta), como lo anota Excel —también Excel en la
     * web de SharePoint— en docProps/core.xml (dcterms:modified, en UTC); null si no lo trae (un .csv, un libro armado por otro
     * programa). Sirve para avisar que un archivo es más viejo que el último que se cargó (la fecha del archivo en el teléfono no
     * sirve: es la de la descarga).
     */
    private static function guardadoDe(array $zip): ?string {
        // (no con xml(): un elemento cuyos hijos están todos en otros espacios de nombres —así es core.xml— cuenta como «vacío»)
        if (!isset($zip['docProps/core.xml'])) return null;
        $prev = libxml_use_internal_errors(true);
        $x = simplexml_load_string($zip['docProps/core.xml'], 'SimpleXMLElement', LIBXML_NONET);
        libxml_use_internal_errors($prev);
        if ($x === false) return null;
        $v = trim((string)$x->children('http://purl.org/dc/terms/')->modified);
        if (!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/', $v)) return null;
        $t = strtotime($v);
        if ($t === false || $t < strtotime('2000-01-01')) return null;
        if ($t > time() + 86400) return null;                                // en el futuro: el reloj de esa computadora estaba mal
        return date('Y-m-d H:i:s', $t);
    }
    private static function xml(array $zip, string $nombre): ?SimpleXMLElement {
        if (!isset($zip[$nombre])) return null;
        $prev = libxml_use_internal_errors(true);
        $x = simplexml_load_string($zip[$nombre], 'SimpleXMLElement', LIBXML_NONET | LIBXML_COMPACT | LIBXML_PARSEHUGE);
        libxml_use_internal_errors($prev);
        return $x ?: null;
    }

    /** Los archivos del ZIP que interesan (xl/… y docProps/core.xml, la fecha en que se guardó), ya descomprimidos. */
    private static function abrirZip(string $d): ?array {
        $fin = strrpos($d, "PK\x05\x06");
        if ($fin === false || strlen($d) < $fin + 22) return null;
        $e = unpack('vdisco/vdiscoDir/vaqui/vtotal/Vtam/Vdesde', substr($d, $fin + 4, 16));
        $p = $e['desde'];
        $out = [];
        for ($i = 0; $i < $e['total']; $i++) {
            if (substr($d, $p, 4) !== "PK\x01\x02") return null;
            $c = unpack('vver/vnec/vbits/vmetodo/vhora/vfecha/Vcrc/Vcomp/Vtam/vlnom/vlextra/vlcom/vdisco/vint/Vext/Vlocal', substr($d, $p + 4, 42));
            $nombre = substr($d, $p + 46, $c['lnom']);
            $p += 46 + $c['lnom'] + $c['lextra'] + $c['lcom'];
            // docProps/core.xml (sólo la fecha en que se guardó) es opcional: si algo falla con él, el libro se lee igual, sin la fecha
            $core = $nombre === 'docProps/core.xml';
            if (!$core && (!str_starts_with($nombre, 'xl/') || !str_ends_with($nombre, '.xml') && !str_ends_with($nombre, '.rels'))) continue;
            if ($c['tam'] > ($core ? 1048576 : 60 * 1048576)) { if ($core) continue; return null; }   // demasiado grande al descomprimir
            $l = unpack('vlnom/vlextra', substr($d, $c['local'] + 26, 4));
            $datos = substr($d, $c['local'] + 30 + $l['lnom'] + $l['lextra'], $c['comp']);
            if ($c['metodo'] === 8) $datos = @gzinflate($datos);
            elseif ($c['metodo'] !== 0) { if ($core) continue; return null; }
            if ($datos === false) { if ($core) continue; return null; }
            $out[$nombre] = $datos;
        }
        return $out;
    }
}
