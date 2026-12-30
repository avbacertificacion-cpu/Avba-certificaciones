<?php
/* ══════════════════════════════════════════════════════════════
   EL LECTOR DE PDF CON TEXTO (gratis, en el servidor, con PHP puro)

   Casi todos los SUA salen de un programa y traen sus letras por dentro: no hay que pagar para leerlos. Aquí se leen ésos; los escaneados (una foto dentro de un PDF) son de Gemini.

     LectorPdf::textoDe($ruta)   lo que dice cada hoja, renglón por renglón, con su lugar
     LectorPdf::lista($ruta)     la lista del personal, SÓLO si se puede comprobar que está completa

   La regla de lista(): decir «está completa» y equivocarse le niega el paso a alguien, o deja pasar a quien no viene. Por eso «ok» pide TODO esto, y si algo falta se manda a Gemini:
     1. El archivo se abrió entero: sin contraseña, sin partes dañadas, cortadas o que falten.
     2. Lo que dice el texto es lo que se ve: nada invisible, tapado, en blanco, fuera de la hoja o en una capa apagada; sin notas encima; ninguna hoja es una imagen; ninguna letra sin traducir.
     3. Cada persona trae su NSS con el dígito verificador bien, y su nombre en el mismo renglón y en la misma columna que los demás (arriba dice NOMBRE), sin nada encimado ni partido en dos renglones.
     4. El RFC o la CURP son de ese nombre (sus iniciales): la señal de que no se cruzaron los renglones.
     5. El documento dice cuántos son («Total de Cotizantes: 300») y son ésos, ni uno más ni uno menos.

   No usa nada de fuera ni ejecuta programas: zlib y mbstring (y openssl sólo para los PDF cifrados sin contraseña). Tiene sus propios límites: un archivo hecho para tumbar el servidor se rechaza.
   ══════════════════════════════════════════════════════════════ */
final class LectorPdfNo extends RuntimeException {}          // no se puede leer; el mensaje dice por qué

final class LectorPdf {
    public const MAX_BYTES = 20971520;       // lo que pesa el archivo (20 MB)
    public const MAX_FLUJO = 25165824;       // lo que crece una sola parte al descomprimirla (24 MB)
    public const MAX_TOTAL = 100663296;      // lo que crecen todas juntas (96 MB)
    public const MAX_OBJETOS = 100000;
    public const MAX_PAGINAS = 300;
    public const MAX_HONDO = 40;             // listas dentro de listas
    public const MAX_FORMAS = 4000;          // dibujos que llaman a otros dibujos
    public const MAX_LETRAS = 800000;       // un SUA de 300 personas trae unas 60 mil
    public const MAX_PALABRAS = 200000;
    public const MAX_SEG = 8.0;
    public const MAX_MEMORIA = 167772160;    // además de la que ya se usaba (160 MB), y nunca más de 60 % de la que da el servidor

    private const WS = "\0\t\n\f\r ";
    private const DEL = "\0\t\n\f\r ()<>[]{}/%";
    private const FIN = "\0fin";
    private const NADA = "\u{FFFD}";          // una letra que no se pudo traducir

    // Por qué no se ve una palabra
    private const INVISIBLE = 1, BLANCA = 2, MINUSCULA = 4, FUERA = 8, BAJO_IMAGEN = 16, TAPADA = 32, CAPA = 64, RECORTADA = 128, ESPEJO = 256, RARA = 512;

    private string $b; private int $n; private int $base = 0; private float $hasta; private int $tope;
    private array $xref = [], $obj = [], $abriendo = [], $paq = [], $cola = [], $fu = [], $idF = [], $apagadas = [], $cacheF = [];
    private ?array $llave = null; private int $crecido = 0, $formas = 0, $letras = 0, $npal = 0, $oculto = 0, $seq = 0, $trazos = 0, $malas = 0;
    /** reparado | danado | cortado | falta | circulo: lo que se encontró mal en el archivo */
    public array $avisos = [];
    // lo de la hoja que se está leyendo
    private array $pal = [], $cajas = [], $imgs = []; private bool $rec7 = false; private ?array $ult = null; private array $hoja = [0., 0., 0., 0.];

    /* ══ Lo que se usa de fuera ══ */

    /**
     * ['ok', 'por_que', 'avisos' => [reparado, danado, …], 'paginas' => [['ancho', 'alto', 'letras' (las que se ven), 'ocultas', 'sin_traducir', 'imagen' (0 a 1: cuánto de la hoja es imagen), 'notas' => [tipo…], 'de_lado',
     *   'renglones' => [['y', 'x', 'tam', 'texto', 'celdas' => [[x0, x1, texto]…], 'visible', 'imagen' (0 a 1: cuánto del renglón está sobre una imagen), 'pal' => …]…]]…]]. Las medidas, en puntos desde arriba a la izquierda, con la hoja como se ve.
     */
    public static function textoDe(string $ruta): array {
        set_error_handler(static fn() => true);                     // un archivo mal hecho no llena la bitácora ni ensucia la respuesta
        try { $x = new self($ruta); $p = $x->paginas(); return ['ok' => true, 'por_que' => '', 'avisos' => array_keys($x->avisos), 'paginas' => $p]; }
        catch (LectorPdfNo $e) { return ['ok' => false, 'por_que' => $e->getMessage(), 'avisos' => isset($x) ? array_keys($x->avisos) : [], 'paginas' => []]; }
        catch (\Throwable $e) { return ['ok' => false, 'por_que' => 'El archivo está mal hecho.', 'avisos' => [], 'paginas' => []]; }
        finally { restore_error_handler(); }
    }

    /* ══ Abrir el archivo ══ */

    private function __construct(string $ruta) {
        $this->hasta = microtime(true) + self::MAX_SEG;
        $m = trim((string)ini_get('memory_limit')); $lim = (int)$m * (['G' => 1 << 30, 'M' => 1 << 20, 'K' => 1024][strtoupper(substr($m, -1))] ?? 1); $ya = memory_get_usage();
        $this->tope = $ya + ($lim > 0 ? (int)min(self::MAX_MEMORIA, max(0, $lim - $ya) * .6) : self::MAX_MEMORIA);
        $t = @filesize($ruta); if ($t === false || $t < 20) throw new LectorPdfNo('El archivo está vacío.');
        if ($t > self::MAX_BYTES || $t > ($this->tope - $ya) / 2) throw new LectorPdfNo('El archivo pesa demasiado.');
        $this->b = (string)file_get_contents($ruta); $this->n = strlen($this->b);
        $i = strpos(substr($this->b, 0, 2048), '%PDF-'); if ($i === false) throw new LectorPdfNo('No es un PDF.');
        $this->base = $i; $x = strrpos($this->b, 'startxref'); $bien = false; if ($x !== false && $this->n - $x > 2048) $this->avisos['reparado'] = true;
        if ($x !== false && preg_match('/\G\s*(\d{1,12})/A', $this->b, $q, 0, $x + 9)) $bien = $this->tablas((int)$q[1]);
        if (!$bien || !isset($this->cola['Root'])) $this->reconstruye();
        if (isset($this->cola['Encrypt'])) $this->cifrado();
    }
    private function reloj(): void {
        if (microtime(true) > $this->hasta) throw new LectorPdfNo('Tarda demasiado en leerse.');
        if (memory_get_usage() > $this->tope) throw new LectorPdfNo('Ocupa demasiada memoria.');
    }
    private function crece(int $mas, int $flujo): void {
        if (($this->crecido += $mas) > self::MAX_TOTAL || $flujo > self::MAX_FLUJO) throw new LectorPdfNo('Crece demasiado al abrirlo.');
        $this->reloj();
    }

    /** Un valor del PDF desde $p (que avanza). Nombre: «/Nombre». Cadena: «(» y sus bytes. Referencia: «@12». Diccionario: por sus claves. Lista: 0, 1, 2… Una palabra suelta, tal cual */
    private function valor(string $s, int &$p, int $h, bool $ref = true) {
        if ($h > self::MAX_HONDO) throw new LectorPdfNo('El archivo está mal hecho.');
        for (;;) { $p += strspn($s, self::WS, $p); if (($s[$p] ?? '') !== '%') break; $p += strcspn($s, "\r\n", $p); }
        $c = $s[$p] ?? ''; if ($c === '') return self::FIN;
        if ($c === '/') {
            $k = strcspn($s, self::DEL, $p + 1); $t = substr($s, $p, $k + 1); $p += $k + 1;
            return strpos($t, '#') === false ? $t : (string)preg_replace_callback('/#([0-9A-Fa-f]{2})/', static fn($m) => chr(hexdec($m[1])), $t);
        }
        if ($c === '(') return '(' . $this->cadena($s, $p);
        if ($c === '<') {
            if (($s[$p + 1] ?? '') !== '<') {
                $f = strpos($s, '>', $p); if ($f === false) $f = strlen($s);
                $x = substr($s, $p + 1, $f - $p - 1); $p = $f + 1; if (!ctype_xdigit($x)) $x = (string)preg_replace('/[^0-9A-Fa-f]+/', '', $x);
                return '(' . (string)hex2bin(strlen($x) % 2 ? $x . '0' : $x);
            }
            $p += 2; $d = [];
            while (($k = $this->valor($s, $p, $h + 1, $ref)) !== '>' && $k !== self::FIN) {
                if (!is_string($k) || ($k[0] ?? '') !== '/' || ($k[1] ?? '') === "\0") continue;
                $v = $this->valor($s, $p, $h + 1, $ref); if ($v === '>' || $v === self::FIN) break;
                $d[substr($k, 1)] = $v;
            }
            return $d;
        }
        if ($c === '[') {
            $p++; $d = []; $k = 0;
            while (($v = $this->valor($s, $p, $h + 1, $ref)) !== ']' && $v !== self::FIN) { if ($v !== '>') $d[] = $v; if ((++$k & 4095) === 0) $this->reloj(); }
            return $d;
        }
        if ($c === ']' || $c === '>' || $c === ')' || $c === '{' || $c === '}') { $p += $c === '>' && ($s[$p + 1] ?? '') === '>' ? 2 : 1; return $c; }
        $k = strcspn($s, self::DEL, $p); $t = substr($s, $p, $k);
        if ($ref && $c >= '0' && $c <= '9' && preg_match('/\G(\d{1,10})\s+\d{1,5}\s+R(?![A-Za-z0-9])/A', $s, $m, 0, $p)) { $p += strlen($m[0]); return '@' . (int)$m[1]; }
        $p += $k;
        if (is_numeric($t)) return $t + 0;
        return $t === 'true' ? true : ($t === 'false' ? false : ($t === 'null' ? null : (preg_match('/^[-+.\d]+$/', $t) ? (float)$t : $t)));
    }
    /** Lo que va entre paréntesis, con sus escapes */
    private function cadena(string $s, int &$p): string {
        $p++; $h = 1; $o = ''; $n = strlen($s); static $esc = ['n' => "\n", 'r' => "\r", 't' => "\t", 'b' => "\x08", 'f' => "\f"];
        while ($p < $n) {
            $k = strcspn($s, "()\\\r", $p); if ($k) { $o .= substr($s, $p, $k); $p += $k; if ($p >= $n) break; }
            $c = $s[$p++];
            if ($c === ')') { if (--$h === 0) return $o; $o .= $c; }
            elseif ($c === '(') { $h++; $o .= $c; }
            elseif ($c === "\r") { if (($s[$p] ?? '') === "\n") $p++; $o .= "\n"; }
            else {
                $c = $s[$p++] ?? '';
                if ($c >= '0' && $c <= '7') { $k = strspn($s, '01234567', $p, 2); $o .= chr(octdec($c . substr($s, $p, $k)) & 255); $p += $k; }
                elseif ($c === "\r") { if (($s[$p] ?? '') === "\n") $p++; } elseif ($c !== "\n") $o .= $esc[$c] ?? $c;
            }
        }
        $this->avisos['danado'] = true; return $o;
    }

    /** Lo que hay detrás de una referencia */
    private function o($v) { for ($i = 0; is_string($v) && ($v[0] ?? '') === '@' && $i < 20; $i++) $v = $this->objeto((int)substr($v, 1)); return $v; }
    private function dic($v): array { $v = $this->o($v); return is_array($v) ? $v : []; }
    private function num($v, float $si = 0.0): float { $v = $this->o($v); return is_int($v) || is_float($v) ? (float)$v : $si; }
    private function objeto(int $n) {
        if (array_key_exists($n, $this->obj)) return $this->obj[$n];
        if (isset($this->abriendo[$n])) { $this->avisos['circulo'] = true; return null; }
        $x = $this->xref[$n] ?? null; if (!$x || !$x[0]) return null;
        $this->abriendo[$n] = true; $this->reloj();
        try {
            if ($x[0] === 2) $v = $this->empacado($x[1], $n);
            else {
                $p = $x[1];
                if (!preg_match('/\G\s*(\d+)\s+(\d+)\s+obj/A', $this->b, $m, 0, $p) || (int)$m[1] !== $n) {
                    if ($this->reparado) return null;
                    $this->reconstruye(); unset($this->abriendo[$n]); return $this->objeto($n);
                }
                $p += strlen($m[0]); $v = $this->valor($this->b, $p, 0);
                if (is_array($v)) {
                    $p += strspn($this->b, self::WS, $p);
                    if (substr_compare($this->b, 'stream', $p, 6) === 0) { $p += 6; $p += ($this->b[$p] ?? '') === "\r" ? (($this->b[$p + 1] ?? '') === "\n" ? 2 : 1) : (($this->b[$p] ?? '') === "\n" ? 1 : 0); $v["\0s"] = [$p, $n, (int)$m[2]]; }
                }
            }
        } finally { unset($this->abriendo[$n]); }
        return $this->obj[$n] = $v;
    }
    /** Un objeto que va comprimido junto con otros (PDF 1.5 en adelante) */
    private function empacado(int $caja, int $n) {
        if (!isset($this->paq[$caja])) {
            $d = ($this->xref[$caja][0] ?? 0) === 1 ? $this->objeto($caja) : null; $s = is_array($d) ? $this->flujo($d) : null; $q = [];
            if ($s !== null) { $p = 0; $m = min(self::MAX_OBJETOS, (int)$this->num($d['N'] ?? 0)); $f = (int)$this->num($d['First'] ?? 0); for ($i = 0; $i < $m; $i++) { $a = $this->valor($s, $p, 0, false); $b = $this->valor($s, $p, 0, false); if (!is_int($a) || !is_int($b)) break; $q[$a] ??= $f + $b; } }
            $this->paq[$caja] = [$s ?? '', $q];
        }
        [$s, $q] = $this->paq[$caja]; if (!isset($q[$n])) return null;
        $p = $q[$n]; return $this->valor($s, $p, 0);
    }

    /** Las tablas de objetos, de la más nueva a la más vieja */
    private function tablas(int $p): bool {
        $ya = [];
        while (true) {
            if (isset($ya[$p]) || count($ya) > 300) { $this->avisos['circulo'] = true; return false; }
            $ya[$p] = true; $q = $p + $this->base; if ($q >= $this->n) return false; $q += strspn($this->b, self::WS, $q);
            $t = substr_compare($this->b, 'xref', $q, 4) === 0 ? $this->tablaVieja($q + 4) : (preg_match('/\G\d+\s+\d+\s+obj/A', $this->b, $m, 0, $q) ? $this->tablaNueva($q + strlen($m[0])) : null);
            if ($t === null) return false;
            $this->cola += $t;
            if (is_int($t['XRefStm'] ?? null) && preg_match('/\G\s*\d+\s+\d+\s+obj/A', $this->b, $m, 0, $t['XRefStm'] + $this->base)) $this->tablaNueva($t['XRefStm'] + $this->base + strlen($m[0]));
            if (!is_int($t['Prev'] ?? null)) return true;
            $p = $t['Prev'];
        }
    }
    private function tablaVieja(int $q): ?array {
        $ya = [];
        while (preg_match('/\G\s*(\d{1,10})\s+(\d{1,10})\s+/A', $this->b, $m, 0, $q)) {
            $q += strlen($m[0]); $n0 = (int)$m[1]; $c = (int)$m[2]; if (count($this->xref) + $c > self::MAX_OBJETOS) throw new LectorPdfNo('Tiene demasiados objetos.');
            for ($i = 0; $i < $c; $i++) {
                if (!preg_match('/\G\s*(\d{1,10})\s+(\d{1,5})\s+([nf])/A', $this->b, $m, 0, $q)) return null;
                $q += strlen($m[0]); if (isset($ya[$n0 + $i])) $this->avisos['reparado'] = true; $ya[$n0 + $i] = true; $this->xref[$n0 + $i] ??= $m[3] === 'n' ? [1, (int)$m[1] + $this->base, (int)$m[2]] : [0];
            }
        }
        $q += strspn($this->b, self::WS, $q); if (substr_compare($this->b, 'trailer', $q, 7) !== 0) return null;
        $q += 7; $t = $this->valor($this->b, $q, 0); return is_array($t) ? $t : null;
    }
    private function tablaNueva(int $q): ?array {
        $d = $this->valor($this->b, $q, 0); if (!is_array($d)) return null;
        $q += strspn($this->b, self::WS, $q); if (substr_compare($this->b, 'stream', $q, 6) !== 0) return null;
        $q += 6; $q += ($this->b[$q] ?? '') === "\r" ? (($this->b[$q + 1] ?? '') === "\n" ? 2 : 1) : (($this->b[$q] ?? '') === "\n" ? 1 : 0); $d["\0s"] = [$q, 0, 0]; $d['Type'] = '/XRef';
        $w = array_map('intval', array_slice(is_array($d['W'] ?? null) ? $d['W'] : [], 0, 3)); if (count($w) < 3 || min($w) < 0 || max($w) > 8 || ($tam = array_sum($w)) < 1) return null;
        $s = $this->flujo($d); if ($s === null) return null;
        $ix = is_array($d['Index'] ?? null) ? $d['Index'] : [0, (int)($d['Size'] ?? 0)]; $p = 0; $n = strlen($s);
        for ($i = 0; $i + 1 < count($ix); $i += 2) for ($k = 0, $a = (int)$ix[$i], $c = (int)$ix[$i + 1]; $k < $c && $p + $tam <= $n; $k++, $p += $tam) {
            $v = [1, 0, 0]; $r = $p; foreach ($w as $j => $l) { if ($l) { $x = 0; for ($z = 0; $z < $l; $z++) $x = $x << 8 | ord($s[$r++]); $v[$j] = $x; } }
            $this->xref[$a + $k] ??= $v[0] === 1 ? [1, $v[1] + $this->base, $v[2]] : ($v[0] === 2 ? [2, $v[1], $v[2]] : [0]);
            if (count($this->xref) > self::MAX_OBJETOS) throw new LectorPdfNo('Tiene demasiados objetos.');
        }
        return $d;
    }
    /** Sin su tabla (o con una mala) se buscan los objetos uno por uno, como hacen los visores */
    private function reconstruye(): void {
        $this->reparado = true; $this->avisos['reparado'] = true; $this->xref = $this->obj = $this->paq = $this->abriendo = []; $cola = []; $p = 0; $cajas = []; $raiz = null;
        while (($p = strpos($this->b, 'obj', $p)) !== false) {
            $a = $this->b[$p - 1] ?? ''; $p += 3; if ($a !== ' ' && $a !== "\n" && $a !== "\r" && $a !== "\t") continue;
            if (!preg_match('/(\d{1,10})\s+(\d{1,5})\s+obj$/', substr($this->b, max(0, $p - 27), min(27, $p)), $m)) continue;
            $this->xref[(int)$m[1]] = [1, $p - strlen($m[0]), (int)$m[2]]; if (count($this->xref) > self::MAX_OBJETOS) throw new LectorPdfNo('Tiene demasiados objetos.');
            $x = substr($this->b, $p, 160); if (strpos($x, '/ObjStm') !== false) $cajas[(int)$m[1]] = true; elseif (preg_match('/\/Type\s*\/Catalog\b/', $x)) $raiz = '@' . (int)$m[1]; elseif (strpos($x, '/XRef') !== false) { $q = $p; $t = $this->valor($this->b, $q, 0); if (is_array($t)) $cola = $t + $cola; }
        }
        for ($p = 0; ($p = strpos($this->b, 'trailer', $p)) !== false;) { $p += 7; $q = $p; $t = $this->valor($this->b, $q, 0); if (is_array($t)) $cola = $t + $cola; $this->reloj(); }
        $this->cola = $cola; if (!isset($cola['Root']) && $raiz) $this->cola['Root'] = $raiz;
        if ($this->llave === null && isset($this->cola['Encrypt'])) $this->cifrado();
        foreach (array_keys($cajas) as $c) { $this->empacado($c, -1); foreach (array_keys($this->paq[$c][1]) as $n) $this->xref[$n] ??= [2, $c, 0]; }
        if (!isset($this->cola['Root'])) foreach ($this->xref as $n => $x) if ($x[0] === 2 && ($this->dic('@' . $n)['Type'] ?? '') === '/Catalog') $this->cola['Root'] = '@' . $n;
        if (!isset($this->cola['Root'])) throw new LectorPdfNo('El archivo llegó incompleto o dañado.');
    }

    /* ══ Descomprimir y descifrar ══ */

    /** El contenido de un flujo, ya sin sus filtros. null si es una imagen (no se abre) */
    private function flujo(array $d): ?string {
        if (!isset($d["\0s"])) return null;
        [$p, $num, $gen] = $d["\0s"]; $l = $this->o($d['Length'] ?? null);
        if (!is_int($l) || $l < 0 || $p + $l > $this->n || !preg_match('/\G\s{0,4}endstream/A', $this->b, $m, 0, $p + $l)) {
            $f = strpos($this->b, 'endstream', $p); if ($f === false) { $this->avisos['cortado'] = true; $f = $this->n; }
            $l = $f - $p; if ($l > 0 && $this->b[$f - 1] === "\n") $l--; if ($l > 0 && $this->b[$p + $l - 1] === "\r") $l--;
        }
        $x = substr($this->b, $p, $l); $f = $this->o($d['Filter'] ?? null); $f = $f === null ? [] : (is_array($f) ? $f : [$f]); $z = $this->o($d['DecodeParms'] ?? null); if (!is_array($z) || !array_is_list($z) || !$z) $z = [$z];
        if (count($f) > 6) throw new LectorPdfNo('El archivo está mal hecho.');
        if ($this->llave !== null && ($d['Type'] ?? '') !== '/XRef' && $num > 0 && !in_array('/Crypt', $f, true)) $x = $this->descifra($x, $num, $gen);
        foreach ($f as $i => $q) {
            $q = $this->o($q);
            if ($q === '/FlateDecode' || $q === '/Fl') $x = $this->predice($this->infla($x), $this->dic($z[$i] ?? null));
            elseif ($q === '/LZWDecode' || $q === '/LZW') $x = $this->predice($this->lzw($x, (int)$this->num($this->dic($z[$i] ?? null)['EarlyChange'] ?? 1, 1)), $this->dic($z[$i] ?? null));
            elseif ($q === '/ASCIIHexDecode' || $q === '/AHx') { $x = (string)preg_replace('/[^0-9A-Fa-f]+/', '', explode('>', $x, 2)[0]); $x = (string)hex2bin(strlen($x) % 2 ? $x . '0' : $x); }
            elseif ($q === '/ASCII85Decode' || $q === '/A85') $x = $this->a85($x);
            elseif ($q === '/RunLengthDecode' || $q === '/RL') { $o = ''; for ($k = 0, $n = strlen($x); $k < $n;) { $c = ord($x[$k++]); if ($c === 128) break; if ($c < 128) { $o .= substr($x, $k, $c + 1); $k += $c + 1; } else $o .= str_repeat($x[$k++] ?? '', 257 - $c); if (strlen($o) > self::MAX_FLUJO) break; } $this->crece(strlen($o), strlen($o)); $x = $o; }
            elseif ($q !== '/Crypt') return null;
        }
        return $x;
    }
    /** De a poco: uno que crece sin fin se detiene en el límite, no cuando ya llenó la memoria */
    private function infla(string $d): string {
        $z = inflate_init(ZLIB_ENCODING_DEFLATE); $o = ''; $n = strlen($d);
        for ($i = 0; $i < $n; $i += 4096) {
            $x = @inflate_add($z, substr($d, $i, 4096)); if ($x === false) break;
            $o .= $x; $this->crece(strlen($x), strlen($o)); if (inflate_get_status($z) === ZLIB_STREAM_END) return $o;
        }
        $this->avisos['danado'] = true; return $o;
    }
    private function lzw(string $d, int $antes): string {
        $o = ''; $t = $ini = array_map('chr', range(0, 255)) + [256 => '', 257 => '']; $sig = 258; $l = 9; $ac = $nb = 0; $w = null; $n = strlen($d);
        for ($i = 0; ;) {
            while ($nb < $l) { if ($i >= $n) break 2; $ac = ($ac << 8 | ord($d[$i++])) & 0xFFFFFFF; $nb += 8; }
            $nb -= $l; $c = $ac >> $nb & (1 << $l) - 1;
            if ($c === 257) break;
            if ($c === 256) { $t = $ini; $sig = 258; $l = 9; $w = null; continue; }
            $x = $t[$c] ?? ($w !== null && $c === $sig ? $w . $w[0] : null); if ($x === null) { $this->avisos['danado'] = true; break; }
            $o .= $x; if ($w !== null && $sig < 4096) $t[$sig++] = $w . $x[0];
            $w = $x; $l = $sig + $antes > 2047 ? 12 : ($sig + $antes > 1023 ? 11 : ($sig + $antes > 511 ? 10 : 9));
            if (strlen($o) > self::MAX_FLUJO) break;
        }
        $this->crece(strlen($o), strlen($o)); return $o;
    }
    private function a85(string $d): string {
        $d = (string)preg_replace('/\s+/', '', explode('~', $d, 2)[0]); if (str_starts_with($d, '<')) $d = substr($d, 1); $o = ''; $k = 0; $v = 0;
        for ($i = 0, $n = strlen($d); $i < $n; $i++) {
            $c = ord($d[$i]); if ($c === 122 && $k === 0) { $o .= "\0\0\0\0"; continue; } if ($c < 33 || $c > 117) { $this->avisos['danado'] = true; continue; }
            $v = $v * 85 + $c - 33; if (++$k === 5) { $o .= pack('N', $v & 0xFFFFFFFF); $k = $v = 0; }
        }
        if ($k > 1) { for ($i = $k; $i < 5; $i++) $v = $v * 85 + 84; $o .= substr(pack('N', $v & 0xFFFFFFFF), 0, $k - 1); }
        $this->crece(strlen($o), strlen($o)); return $o;
    }
    /** Los «predictores»: cada renglón se guardó como la diferencia con el de arriba */
    private function predice(string $s, array $d): string {
        $q = (int)$this->num($d['Predictor'] ?? 1, 1); if ($q < 2) return $s;
        $co = max(1, (int)$this->num($d['Colors'] ?? 1, 1)); $bi = max(1, (int)$this->num($d['BitsPerComponent'] ?? 8, 8)); $cs = max(1, (int)$this->num($d['Columns'] ?? 1, 1)); $bp = max(1, $co * $bi + 7 >> 3); $r = $co * $bi * $cs + 7 >> 3;
        if ($r > 65536 || $q === 2) throw new LectorPdfNo('El archivo está mal hecho.');
        $o = ''; $ant = array_fill(0, $r, 0); $n = strlen($s);
        for ($p = 0; $p < $n; $p += $r + 1) {
            $f = ord($s[$p]); $x = array_values(unpack('C*', substr($s, $p + 1, $r)) ?: []); if (!$x) break; $m = count($x);
            if ($f === 2) for ($i = 0; $i < $m; $i++) $x[$i] = $x[$i] + $ant[$i] & 255;
            elseif ($f) for ($i = 0; $i < $m; $i++) {
                $a = $i >= $bp ? $x[$i - $bp] : 0; $b = $ant[$i]; $c = $i >= $bp ? $ant[$i - $bp] : 0;
                if ($f === 4) { $z = $a + $b - $c; $pa = abs($z - $a); $pb = abs($z - $b); $pc = abs($z - $c); $z = $pa <= $pb && $pa <= $pc ? $a : ($pb <= $pc ? $b : $c); } else $z = $f === 1 ? $a : ($f === 3 ? $a + $b >> 1 : 0);
                $x[$i] = $x[$i] + $z & 255;
            }
            $o .= pack('C*', ...$x); $ant = $x + $ant; if (($p & 0xFFFF) < $r + 1) $this->reloj();
        }
        return $o;
    }

    /** Un PDF con contraseña sólo «de dueño» (para que no lo impriman o copien) se abre sin contraseña: aquí igual. Si pide una para abrirlo, no se lee */
    private function cifrado(): void {
        $c = $this->cola['Encrypt']; unset($this->cola['Encrypt']); $e = $this->dic($c); $no = new LectorPdfNo('El archivo pide contraseña para abrirse.');
        $V = (int)$this->num($e['V'] ?? 0); $R = (int)$this->num($e['R'] ?? 0); $O = substr((string)$this->o($e['O'] ?? ''), 1); $U = substr((string)$this->o($e['U'] ?? ''), 1); if (($e['Filter'] ?? '') !== '/Standard') throw $no;
        $id = $this->dic($this->cola['ID'] ?? null); $id = substr((string)$this->o($id[0] ?? '('), 1); $como = 'rc4'; $l = $V === 1 ? 5 : max(5, min(16, (int)($this->num($e['Length'] ?? 40, 40) / 8)));
        if ($V >= 4) { $f = $this->dic($this->dic($e['CF'] ?? null)[substr((string)$this->o($e['StmF'] ?? '/Identity'), 1)] ?? null); $como = ['/V2' => 'rc4', '/AESV2' => 'aes', '/AESV3' => 'aes3', '/None' => ''][$this->o($f['CFM'] ?? '/None')] ?? null; if ($como === null) throw $no; $l = 16; }
        if ($como !== 'rc4' && $como !== '' && !function_exists('openssl_decrypt')) throw new LectorPdfNo('El archivo está cifrado.');
        if ($V >= 5) {
            $h = fn(string $sal) => $R >= 6 ? self::hash6($sal) : hash('sha256', $sal, true);
            if (strlen($U) < 48 || $h(substr($U, 32, 8)) !== substr($U, 0, 32)) throw $no;
            $k = openssl_decrypt(substr((string)$this->o($e['UE'] ?? ''), 1, 32), 'aes-256-cbc', $h(substr($U, 40, 8)), OPENSSL_RAW_DATA | OPENSSL_ZERO_PADDING, str_repeat("\0", 16)); if (!is_string($k)) throw $no;
        } else {
            $pad = "\x28\xBF\x4E\x5E\x4E\x75\x8A\x41\x64\x00\x4E\x56\xFF\xFA\x01\x08\x2E\x2E\x00\xB6\xD0\x68\x3E\x80\x2F\x0C\xA9\xFE\x64\x53\x69\x7A";
            $k = md5($pad . substr($O, 0, 32) . pack('V', (int)$this->num($e['P'] ?? 0) & 0xFFFFFFFF) . $id . ($R >= 4 && $this->o($e['EncryptMetadata'] ?? true) === false ? "\xFF\xFF\xFF\xFF" : ''), true);
            if ($R >= 3) for ($i = 0; $i < 50; $i++) $k = md5(substr($k, 0, $l), true);
            $k = substr($k, 0, $l);
            if ($R < 3) $bien = self::rc4($k, $pad) === substr($U, 0, 32); else { $x = self::rc4($k, md5($pad . $id, true)); for ($i = 1; $i < 20; $i++) $x = self::rc4($k ^ str_repeat(chr($i), $l), $x); $bien = $x === substr($U, 0, 16); }
            if (!$bien) throw $no;
        }
        $this->llave = [$k, $como]; $this->obj = $this->paq = [];
        if (is_string($c) && $c[0] === '@') $this->obj[(int)substr($c, 1)] = $e;
    }
    private static function hash6(string $sal): string {
        $k = hash('sha256', $sal, true);
        for ($i = 0; $i < 64 || ord($x[-1]) > $i - 32; $i++) { $x = (string)openssl_encrypt(str_repeat($k, 64), 'aes-128-cbc', substr($k, 0, 16), OPENSSL_RAW_DATA | OPENSSL_ZERO_PADDING, substr($k, 16, 16)); $k = hash(['sha256', 'sha384', 'sha512'][array_sum(unpack('C16', $x)) % 3], $x, true); if ($i > 400) break; }
        return substr($k, 0, 32);
    }
    private static function rc4(string $k, string $d): string {
        $s = range(0, 255); $j = 0; $l = strlen($k); for ($i = 0; $i < 256; $i++) { $j = $j + $s[$i] + ord($k[$i % $l]) & 255; $t = $s[$i]; $s[$i] = $s[$j]; $s[$j] = $t; }
        $x = $y = 0; $c = ''; $n = strlen($d); for ($i = 0; $i < $n; $i++) { $x = $x + 1 & 255; $t = $s[$x]; $y = $y + $t & 255; $s[$x] = $s[$y]; $s[$y] = $t; $c .= chr($s[$s[$x] + $t & 255]); }
        return $d ^ $c;
    }
    private function descifra(string $x, int $n, int $g): string {
        [$k, $como] = $this->llave; if ($como === '') return $x;
        if ($como !== 'aes3') $k = substr(md5($k . substr(pack('V', $n), 0, 3) . substr(pack('V', $g), 0, 2) . ($como === 'aes' ? 'sAlT' : ''), true), 0, min(16, strlen($k) + 5));
        if ($como === 'rc4') { if (strlen($x) > 6291456) throw new LectorPdfNo('El archivo está cifrado y pesa demasiado.'); $this->reloj(); return self::rc4($k, $x); }
        $r = openssl_decrypt(substr($x, 16, strlen($x) - 16 & ~15), $como === 'aes3' ? 'aes-256-cbc' : 'aes-128-cbc', $k, OPENSSL_RAW_DATA | OPENSSL_ZERO_PADDING, substr($x, 0, 16));
        return is_string($r) && $r !== '' ? substr($r, 0, -min(16, max(1, ord($r[-1])))) : '';
    }

    /* ══ Las letras ══ */

    /** Los anchos de las letras estándar (de 32 a 255, dos signos en base 36 por letra, en milésimas): un PDF no los trae cuando usa Helvetica o Times sin incrustar */
    private const ANCHOS = [
        'h' => '7q7q9vfgfgopij5b9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg7q7qg8g8g8fgs7ijijk2k2ijgzlmk27qdwijfgn5k2lmijlmk2ijgzk2ijq8ijijgz7q7q7qd1fg99fgfgdwfgfg7qfgfg6666dw66n5fgfgfgfg99dw7qfgdwk2dwdwdw9a789ag8l5fg9q66fg99rsfgfg99rsij99rs9qgz9q9q666699999qfgrs99rsdw99q89qdwij7q99fgfgfgfg78fg99khaafgg899kh99b4g8999999fgex7q9999a5fgn6n6n6gzijijijijijijrsk2ijijijij7q7q7q7qk2k2lmlmlmlmlmg8lmk2k2k2k2ijijgzfgfgfgfgfgfgopdwfgfgfgfg7q7q7q7qfgfgfgfgfgfgfgg8gzfgfgfgfgdwfgdw',
        'hb' => '7q99d6fgfgopk26m9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg9999g8g8g8gzr3k2k2k2k2ijgzlmk27qfgk2gzn5k2lmijlmk2ijgzk2ijq8ijijgz997q99g8fg99fggzfggzfg99gzgz7q7qfg7qopgzgzgzgzatfg99gzfglmfgfgdwat7satg8l5fg9q7qfgdwrsfgfg99rsij99rs9qgz9q9q7q7qdwdw9qfgrs99rsfg99q89qdwij7q99fgfgfgfg7sfg99khaafgg899kh99b4g8999999gzfg7q9999a5fgn6n6n6gzk2k2k2k2k2k2rsk2ijijijij7q7q7q7qk2k2lmlmlmlmlmg8lmk2k2k2k2ijijgzfgfgfgfgfgfgopfgfgfgfgfg7q7q7q7qgzgzgzgzgzgzgzg8gzgzgzgzgzfggzfg',
        't' => '6y99bcdwdwn5lm509999dwfo6y996y7qdwdwdwdwdwdwdwdwdwdw7q7qfofofoccplk2ijijk2gzfgk2k299atk2gzopk2k2fgk2ijfggzk2k2q8k2k2gz997q99d1dw99ccdwccdwcc99dwdw7q7qdw7qlmdwdwdwdw99at7qdwdwk2dwdwccdc5kdcf1l5dw9q99dwccrsdwdw99rsfg99op9qgz9q9q9999cccc9qdwrs99r8at99k29qcck26y99dwdwdwdw5kdw99l47odwfo99l499b4fo8c8c99dwcl6y998c8mdwkukukucck2k2k2k2k2k2opijgzgzgzgz99999999k2k2k2k2k2k2k2fok2k2k2k2k2k2fgdwccccccccccccijcccccccccc7q7q7q7qdwdwdwdwdwdwdwfodwdwdwdwdwdwdwdw',
        'tb' => '6y99ffdwdwrsn57q9999dwfu6y996y7qdwdwdwdwdwdwdwdwdwdw9999fufufudwpuk2ijk2k2ijgzlmlmatdwlmijq8k2lmgzlmk2fgijk2k2rsk2k2ij997q99g5dw99dwfgccfgcc99dwfg7q99fg7qn5fgdwfgfgccat99fgdwk2dwdwccay64ayegl5dw9q99dwdwrsdwdw99rsfg99rs9qij9q9q9999dwdw9qdwrs99rsat99k29qcck26y99dwdwdwdw64dw99kr8cdwfu99kr99b4fu8c8c99fgf06y998c96dwkukukudwk2k2k2k2k2k2rsk2ijijijijatatatatk2k2lmlmlmlmlmfulmk2k2k2k2k2gzfgdwdwdwdwdwdwk2cccccccccc7q7q7q7qdwfgdwdwdwdwdwfudwfgfgfgfgdwfgdw',
    ];
    /** Los nombres de las letras (los de WinAnsi, en su orden desde el 32) */
    private const NOMBRES = 'space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde bullet Euro bullet quotesinglbase florin quotedblbase ellipsis dagger daggerdbl circumflex perthousand Scaron guilsinglleft OE bullet Zcaron bullet bullet quoteleft quoteright quotedblleft quotedblright bullet endash emdash tilde trademark scaron guilsinglright oe bullet zcaron Ydieresis nbspace exclamdown cent sterling currency yen brokenbar section dieresis copyright ordfeminine guillemotleft logicalnot sfthyphen registered macron degree plusminus twosuperior threesuperior acute mu paragraph periodcentered cedilla onesuperior ordmasculine guillemotright onequarter onehalf threequarters questiondown Agrave Aacute Acircumflex Atilde Adieresis Aring AE Ccedilla Egrave Eacute Ecircumflex Edieresis Igrave Iacute Icircumflex Idieresis Eth Ntilde Ograve Oacute Ocircumflex Otilde Odieresis multiply Oslash Ugrave Uacute Ucircumflex Udieresis Yacute Thorn germandbls agrave aacute acircumflex atilde adieresis aring ae ccedilla egrave eacute ecircumflex edieresis igrave iacute icircumflex idieresis eth ntilde ograve oacute ocircumflex otilde odieresis divide oslash ugrave uacute ucircumflex udieresis yacute thorn ydieresis';
    private const MAC = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ•ÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

    /** Una tabla de 256 letras: win | mac | std */
    private static function alfabeto(string $cual): array {
        static $t = []; if (isset($t[$cual])) return $t[$cual];
        $a = []; for ($i = 32; $i < 256; $i++) $a[$i] = $i < 127 ? chr($i) : ($cual === 'win' ? (in_array($i, [127, 129, 141, 143, 144, 157], true) ? '•' : mb_convert_encoding(chr($i), 'UTF-8', 'Windows-1252')) : null);
        if ($cual === 'mac') foreach (mb_str_split(self::MAC) as $i => $c) $a[128 + $i] = $c;
        if ($cual === 'std') $a = [39 => "'", 96 => "'", 174 => 'fi', 175 => 'fl', 177 => '-', 180 => '·', 183 => '•', 208 => '-'] + $a;
        return $t[$cual] = array_map(static fn($c) => $c === null ? null : self::limpia($c), $a);
    }
    /** Una letra en una sola forma: todos los guiones son «-», todos los espacios son espacio, las letras pegadas se separan; lo que no es una letra de verdad, NADA */
    private static function limpia(string $u): string {
        static $m = null;
        if ($m === null) {
            $m = ["\u{FB00}" => 'ff', "\u{FB01}" => 'fi', "\u{FB02}" => 'fl', "\u{FB03}" => 'ffi', "\u{FB04}" => 'ffl', "\u{FB05}" => 'st', "\u{FB06}" => 'st', "\u{200C}" => '', "\u{200D}" => '', "\u{FEFF}" => '', "\u{2018}" => "'", "\u{2019}" => "'", "\u{02BC}" => "'", "\u{201C}" => '"', "\u{201D}" => '"', "\u{2215}" => '/', "\u{2044}" => '/'];
            foreach ([0xAD, 0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2212, 0xFE58, 0xFE63, 0xFF0D] as $c) $m[mb_chr($c)] = '-';
            foreach ([9, 10, 13, 0xA0, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200A, 0x200B, 0x202F, 0x205F, 0x3000] as $c) $m[mb_chr($c)] = ' ';
            foreach (['A' => 'Á', 'E' => 'É', 'I' => 'Í', 'O' => 'Ó', 'U' => 'Ú', 'a' => 'á', 'e' => 'é', 'i' => 'í', 'o' => 'ó', 'u' => 'ú'] as $k => $v) $m[$k . "\u{0301}"] = $v;
            $m += ["N\u{0303}" => 'Ñ', "n\u{0303}" => 'ñ', "U\u{0308}" => 'Ü', "u\u{0308}" => 'ü'];
        }
        $u = strtr($u, $m); if ($u === '' || $u === ' ') return $u;
        return preg_match('/[\x{0}-\x{1F}\x{7F}-\x{9F}\x{E000}-\x{F8FF}\x{FFF0}-\x{FFFF}]/u', $u) !== 0 ? self::NADA : (trim($u) === '' ? ' ' : $u);
    }
    private static function porNombre(string $n): ?string {
        static $t = null;
        if ($t === null) { $w = self::alfabeto('win'); foreach (explode(' ', self::NOMBRES) as $i => $x) $t[$x] ??= $w[$i + 32]; $t += ['minus' => '-', 'fi' => 'fi', 'fl' => 'fl', 'ff' => 'ff', 'ffi' => 'ffi', 'ffl' => 'ffl', 'fraction' => '/', 'dotlessi' => 'i', 'uni00A0' => ' ']; }
        if (isset($t[$n])) return $t[$n];
        $n = explode('.', $n)[0]; if (isset($t[$n])) return $t[$n];
        if (preg_match('/^(?:uni((?:[0-9A-F]{4})+)|u([0-9A-F]{4,6}))$/', $n, $m)) return self::limpia(isset($m[2]) ? (string)mb_chr(hexdec($m[2])) : mb_convert_encoding((string)hex2bin($m[1]), 'UTF-8', 'UTF-16BE'));
        return null;                                                // /g12, /a45…: por dentro no dice qué letra es
    }

    /** Prepara una fuente (una vez): qué letra es cada código y cuánto mide. Regresa su lugar en $this->fu */
    private function fuente($v): int {
        $k = is_string($v) ? $v : 'd' . md5(serialize($v)); if (isset($this->idF[$k])) return $this->idF[$k];
        $d = $this->dic($v); if (!$d) $this->avisos['falta'] = true; if (count($this->fu) > 3000) throw new LectorPdfNo('Tiene demasiadas letras distintas.');
        $nom = ltrim((string)$this->o($d['BaseFont'] ?? ''), '/'); $sub = $this->o($d['Subtype'] ?? '');
        $x = ['n' => 1, 'c' => [], 'u' => [], 'r' => [], 'e' => [], 'w' => [], 'wr' => [], 'dw' => .5, 'std' => '', 'vin' => (bool)preg_match('/symbol|dingbat|wingding|webding|marlett/i', $nom)];
        $x['t3'] = $sub === '/Type3' && $this->tipo3Raro($d); $tu = $this->dic($d['ToUnicode'] ?? null); $largo = isset($tu["\0s"]) ? $this->traduccion($this->flujo($tu) ?? '', $x) : 0;
        if ($sub === '/Type0') {
            $h = $this->dic($this->dic($d['DescendantFonts'] ?? null)[0] ?? null); $e = $this->o($d['Encoding'] ?? null); $x['n'] = $largo === 1 ? 1 : 2; $x['dw'] = $this->num($h['DW'] ?? 1000, 1000) / 1000;
            if (is_string($e) && str_ends_with($e, 'V')) $x['u'] = $x['r'] = [];                    // de arriba abajo: no es de por aquí
            $w = $this->dic($h['W'] ?? null); for ($i = 0, $m = count($w); $i < $m;) {
                $c = (int)$this->num($w[$i]); $q = $this->o($w[$i + 1] ?? null);
                if (is_array($q)) { foreach ($q as $j => $z) $x['w'][$c + $j] = $this->num($z) / 1000; $i += 2; } else { if (count($x['wr']) < 5000) $x['wr'][] = [$c, (int)$q, $this->num($w[$i + 2] ?? 0) / 1000]; $i += 3; }
            }
        } else {
            $e = $this->o($d['Encoding'] ?? null); $ds = $this->dic($d['FontDescriptor'] ?? null); $bas = is_array($e) ? $this->o($e['BaseEncoding'] ?? null) : $e; $inc = isset($ds['FontFile']) || isset($ds['FontFile2']) || isset($ds['FontFile3']); $simb = ((int)$this->num($ds['Flags'] ?? 0) & 36) === 4;
            if ($bas === '/WinAnsiEncoding' || $bas === '/MacRomanEncoding' || $bas === '/StandardEncoding') $x['e'] = self::alfabeto(['/W' => 'win', '/M' => 'mac', '/S' => 'std'][substr($bas, 0, 2)]);
            elseif ($sub !== '/Type3' && !$largo) $x['e'] = self::alfabeto($inc && $simb ? 'win' : 'std');       // con letras propias y sin decir cuáles se suponen las normales: lo comprueban después el NSS, la CURP y el título del total
            if (is_array($e)) { $c = 0; foreach ($this->dic($e['Differences'] ?? null) as $z) { $z = $this->o($z); if (is_int($z)) $c = $z; elseif (is_string($z) && ($z[0] ?? '') === '/') $x['e'][$c++] = self::porNombre(substr($z, 1)); } }
            $f = (int)$this->num($d['FirstChar'] ?? 0); $esc = $sub === '/Type3' ? abs($this->num($this->dic($d['FontMatrix'] ?? null)[0] ?? .001, .001)) : .001; foreach (array_slice($this->dic($d['Widths'] ?? null), 0, 256) as $i => $z) $x['w'][$f + $i] = $this->num($z) * $esc;
            if (isset($ds['MissingWidth'])) $x['dw'] = $this->num($ds['MissingWidth']) / 1000;
            if (!$x['w']) $x['std'] = preg_match('/courier|mono|consol/i', $nom) ? 'c' : (preg_match('/times|roman|serif|georgia|garamond/i', $nom) ? 't' : 'h') . (preg_match('/bold|black|heavy/i', $nom) ? 'b' : '');
        }
        $this->fu[] = $x; return $this->idF[$k] = count($this->fu) - 1;
    }
    private function tipo3Raro(array $d): bool {
        $e = $this->dic($d['Encoding'] ?? null); $n = 0;
        foreach ($this->dic($d['CharProcs'] ?? null) as $k => $v) { if ($k === '.notdef' || ++$n > 300) continue; $f = $this->dic($v); $t = $f ? (string)$this->flujo($f) : ''; $pinta = (bool)preg_match('/(?<![A-Za-z])(?:f\*?|F|B\*?|b\*?|S|s|Do|BI|sh|T[jJ])(?![A-Za-z])/', $t); if (self::porNombre((string)$k) === ' ') { if ($pinta) { $this->avisos['danado'] = true; return true; } } elseif (!$pinta && !preg_match('/^(space|nbspace|uni00A0|g?0+|g[13]|)$/i', (string)$k)) return true; }
        return false;
    }
    /** La tabla que dice qué letra es cada código (ToUnicode). Regresa de cuántos bytes son los códigos (0 si no trae nada) */
    private function traduccion(string $s, array &$x): int {
        $n = 0; $l = 0; if (preg_match('/begincodespacerange\s*<([0-9A-Fa-f]+)>/', $s, $m)) $l = strlen($m[1]) >> 1;
        $txt = static function (string $h): string { $h = (string)preg_replace('/\s+/', '', $h); if ($h === '') return ''; if (strlen($h) <= 2) return self::limpia((string)mb_chr(hexdec($h))); return self::limpia(mb_convert_encoding((string)hex2bin(strlen($h) % 2 ? '0' . $h : $h), 'UTF-8', 'UTF-16BE')); };
        for ($p = 0; ($p = strpos($s, 'beginbf', $p)) !== false;) {
            $ran = substr($s, $p + 7, 5) === 'range'; $f = strpos($s, 'endbf', $p); if ($f === false) $f = strlen($s); $q = $p + 7; $p = $f;
            while ($q < $f && preg_match($ran ? '/\G[^<\[]*<([0-9A-Fa-f\s]{1,16})>\s*<([0-9A-Fa-f\s]{1,16})>\s*(?:<([0-9A-Fa-f\s]{0,80})>|\[([^\]]{0,20000})\])/A' : '/\G[^<]*<([0-9A-Fa-f\s]{1,16})>\s*<([0-9A-Fa-f\s]{0,80})>/A', $s, $m, 0, $q) && ($q += strlen($m[0])) <= $f + 1) {
                if (++$n > 70000) throw new LectorPdfNo('El archivo está mal hecho.'); if (($n & 1023) === 0) $this->reloj();
                $a = hexdec(preg_replace('/\s+/', '', $m[1])); if (!$l) $l = strlen(trim($m[1])) >> 1;
                if (!$ran) { $x['u'][$a] = $txt($m[2]); continue; }
                $b = hexdec(preg_replace('/\s+/', '', $m[2])); if ($b < $a) continue;
                if (isset($m[4])) { if (preg_match_all('/<([0-9A-Fa-f\s]{0,80})>/', $m[4], $z)) foreach ($z[1] as $j => $h) { if ($a + $j > $b) break; $x['u'][$a + $j] = $txt($h); } }
                elseif (strlen($h = (string)preg_replace('/\s+/', '', $m[3])) <= 4) { if (count($x['r']) < 5000) $x['r'][] = [$a, $b, hexdec($h)]; }
                else for ($j = 0, $u = (string)hex2bin(strlen($h) % 2 ? '0' . $h : $h); $j <= min($b - $a, 255); $j++) $x['u'][$a + $j] = self::limpia(mb_convert_encoding(substr($u, 0, -1) . chr(ord($u[-1]) + $j & 255), 'UTF-8', 'UTF-16BE'));
            }
        }
        return $n ? max(1, min(2, $l)) : 0;
    }
    /** [qué letra es, cuánto mide] un código */
    private function letra(int $id, int $k): array {
        $f = &$this->fu[$id]; $u = $f['u'][$k] ?? null;
        if ($u === null) foreach ($f['r'] as [$a, $b, $c]) if ($k >= $a && $k <= $b) { $u = $c + $k - $a > 31 ? self::limpia((string)mb_chr($c + $k - $a)) : self::NADA; break; }
        if ($u !== null && ($e = $f['e'][$k] ?? null) !== null && $f['n'] === 1 && preg_match('/^[\p{L}\d]/u', $e . $u) && self::clave($u) !== self::clave($e)) { $u = self::NADA; $this->avisos['otra'] = true; }      // su alfabeto dice una letra (la que se ve) y su traducción otra
        $u ??= $f['e'][$k] ?? null; if ($f['vin'] && $u !== ' ') $u = '•'; if ($u === null || $u === '') $u = self::NADA;
        $w = $f['w'][$k] ?? null; if ($w === null) foreach ($f['wr'] as [$a, $b, $c]) if ($k >= $a && $k <= $b) { $w = $c; break; }
        if ($w === null) $w = $f['std'] === '' ? $f['dw'] : ($f['std'][0] === 'c' ? .6 : ($k > 31 && $k < 256 ? base_convert(substr(self::ANCHOS[$f['std']], 2 * $k - 64, 2), 36, 10) / 1000 : .5));
        return $f['c'][$k] = [$u, $w];
    }

    /* ══ Las hojas ══ */

    private function paginas(): array {
        $r = $this->dic($this->cola['Root'] ?? null); $oc = $this->dic($r['OCProperties'] ?? null);
        if ($oc) { $d = $this->dic($oc['D'] ?? null); foreach ($this->dic($d['OFF'] ?? null) as $x) $this->apagadas[(string)$x] = true; if ($this->o($d['BaseState'] ?? null) === '/OFF') { foreach ($this->dic($oc['OCGs'] ?? null) as $x) $this->apagadas[(string)$x] = true; foreach ($this->dic($d['ON'] ?? null) as $x) unset($this->apagadas[(string)$x]); } }
        $pila = [[$r['Pages'] ?? null, [], 0]]; $ya = []; $H = [];
        while ($pila) {
            [$v, $her, $h] = array_pop($pila); $k = is_string($v) ? $v : ''; $d = $this->dic($v);
            if (!$d) { $this->avisos['falta'] = true; continue; }
            if ($h > self::MAX_HONDO || ($k !== '' && isset($ya[$k]))) throw new LectorPdfNo('El archivo está mal hecho.');
            $ya[$k] = true; foreach (['Resources', 'MediaBox', 'CropBox', 'Rotate'] as $c) if (isset($d[$c])) $her[$c] = $d[$c];
            if (isset($d['Kids'])) { $hi = $this->dic($d['Kids']); if (count($hi) + count($pila) > 5000) throw new LectorPdfNo('Tiene demasiadas hojas.'); foreach (array_reverse($hi) as $x) $pila[] = [$x, $her, $h + 1]; continue; }
            $H[] = $d + $her; if (count($H) > self::MAX_PAGINAS) throw new LectorPdfNo('Tiene demasiadas hojas.');
        }
        if (!$H) throw new LectorPdfNo('El archivo no trae hojas.');
        if ((int)$this->num($this->dic($r['Pages'] ?? null)['Count'] ?? 0) !== count($H)) $this->avisos['falta'] = true;
        return array_map(fn($d) => $this->pagina($d), $H);
    }
    private function pagina(array $d): array {
        $caja = function ($v): ?array { $v = array_map(fn($x) => $this->num($x), array_values($this->dic($v))); return count($v) === 4 && $v[0] != $v[2] && $v[1] != $v[3] ? [min($v[0], $v[2]), min($v[1], $v[3]), max($v[0], $v[2]), max($v[1], $v[3])] : null; };
        $m = $caja($d['MediaBox'] ?? null) ?? [0., 0., 612., 792.]; $c = $caja($d['CropBox'] ?? null); if ($c) { $c = [max($m[0], $c[0]), max($m[1], $c[1]), min($m[2], $c[2]), min($m[3], $c[3])]; if ($c[2] > $c[0] && $c[3] > $c[1]) $m = $c; }
        [$x0, $y0, $x1, $y1] = $m; $g = ((int)$this->num($d['Rotate'] ?? 0) % 360 + 360) % 360; [$an, $al] = $g % 180 ? [$y1 - $y0, $x1 - $x0] : [$x1 - $x0, $y1 - $y0];
        // De los puntos del PDF a la hoja como se ve: desde arriba a la izquierda y ya girada
        $ctm = [0 => [1., 0., 0., -1., -$x0, $y1], 90 => [0., 1., 1., 0., -$y0, -$x0], 180 => [-1., 0., 0., 1., $x1, -$y0], 270 => [0., -1., -1., 0., $y1, $x1]][$g] ?? [1., 0., 0., -1., -$x0, $y1];
        $this->pal = $this->cajas = $this->imgs = []; $this->ult = null; $this->oculto = $this->seq = $this->trazos = $this->malas = 0; $this->hoja = [0., 0., $an, $al];
        $e = ['m' => $ctm, 'lum' => 0., 'sep' => false, 'alfa' => 1., 'lumS' => 0., 'alfaS' => 1., 'alfa0' => 1., 'grueso' => 1., 'rara' => false, 'mez' => false, 'mas' => false, 'colorR' => false, 'clip' => $this->hoja, 'f' => -1, 't' => 0., 'tc' => 0., 'tw' => 0., 'tz' => 1., 'tl' => 0., 'ts' => 0., 'tr' => 0];
        $c = $this->o($d['Contents'] ?? null); $s = '';
        if (is_array($c)) foreach (isset($c["\0s"]) || !array_is_list($c) ? [$c] : $c as $x) { $x = $this->dic($x); $q = $x ? $this->flujo($x) : null; if ($q === null) $this->avisos['falta'] = true; else $s .= $q . "\n"; if (strlen($s) > self::MAX_FLUJO) throw new LectorPdfNo('Crece demasiado al abrirlo.'); } elseif (isset($d['Contents'])) $this->avisos['falta'] = true;
        $this->pintar($s, $this->dic($d['Resources'] ?? null), $e, 0); unset($s);
        $notas = []; if (count($this->dic($d['Annots'] ?? null)) > 2000) $this->avisos['falta'] = true; foreach (array_slice($this->dic($d['Annots'] ?? null), 0, 2000) as $x) { $x = $this->dic($x); $f = (int)$this->num($x['F'] ?? 0); if ($x && !($f & 2) && !($f & 32)) { $t = substr((string)$this->o($x['Subtype'] ?? '/?'), 1); $fi = ($x['FT'] ?? '') === '/Sig'; $ap = $this->dic($this->dic($x['AP'] ?? null)['N'] ?? null); $c = $caja($x['Rect'] ?? null);
            if ($ap && $c && $t !== 'Popup' && ($t !== 'Highlight' || preg_match('/(?<![A-Za-z])(?:T[jJ]|Do|sh|BI)(?![A-Za-z])/', $this->flujo($ap) ?? 'Do') || !array_filter($this->dic($this->dic($ap['Resources'] ?? null)['ExtGState'] ?? null), fn($g) => $this->o($this->dic($g)['BM'] ?? '') === '/Multiply'))) { $a = []; foreach ([[0, 1], [2, 3]] as [$i, $j]) { $a[] = $c[$i] * $ctm[0] + $c[$j] * $ctm[2] + $ctm[4]; $a[] = $c[$i] * $ctm[1] + $c[$j] * $ctm[3] + $ctm[5]; } $this->cajas[] = [min($a[0], $a[2]), min($a[1], $a[3]), max($a[0], $a[2]), max($a[1], $a[3]), .5, PHP_INT_MAX, 1.]; }
            $notas[] = $t . ($fi ? 'Firma' : ''); } }
        return $this->armar($an, $al, $notas);
    }

    /** Dibuja el contenido (sin pintar nada): sólo sigue dónde va cada letra, cada imagen y cada rectángulo */
    private function pintar(string $s, array $rec, array $e, int $h): void {
        if ($h > 14) throw new LectorPdfNo('El archivo está mal hecho.');
        $n = strlen($s); $p = $k = 0; $v = $pila = $cam = $marcas = []; $sub = null; $rco = false; $tm = $tl = [1., 0., 0., 1., 0., 0.]; $oc = $this->oculto; $fn = $this->dic($rec['Font'] ?? null); $xo = $this->dic($rec['XObject'] ?? null);
        while (true) {
            $p += strspn($s, self::WS, $p); if ($p >= $n) break;
            if ((++$k & 1023) === 0) $this->reloj();
            $c = $s[$p];
            if (($c >= '0' && $c <= '9') || $c === '-' || $c === '.' || $c === '+') { $l = strspn($s, '0123456789.-+', $p); $v[] = (float)substr($s, $p, $l); $p += $l; if (isset($v[3000])) throw new LectorPdfNo('El archivo está mal hecho.'); continue; }
            if ($c === '/' || $c === '(' || $c === '[' || $c === '<') { $v[] = $this->valor($s, $p, 0, false); if (isset($v[3000])) throw new LectorPdfNo('El archivo está mal hecho.'); continue; }
            if ($c === '%') { $p += strcspn($s, "\r\n", $p); continue; }
            $l = strcspn($s, self::DEL, $p); if ($l === 0) { $p++; continue; }
            $op = substr($s, $p, $l); $p += $l;
            switch ($op) {
                // ── el texto ──
                case 'Tj': $this->texto((string)end($v), $tm, $e); break;
                case 'TJ': foreach ((array)end($v) as $i => $x) if (is_string($x)) $this->texto($x, $tm, $e, $i > 0); elseif ($x) { $x = -$x / 1000 * $e['t'] * $e['tz']; $tm[4] += $x * $tm[0]; $tm[5] += $x * $tm[1]; } break;
                case 'Tm': if (count($v) > 5) $tm = $tl = array_slice($v, -6); break;
                case 'Td': case 'TD': if (count($v) > 1) { [$x, $y] = array_slice($v, -2); if ($op === 'TD') $e['tl'] = -$y; $tl[4] += $x * $tl[0] + $y * $tl[2]; $tl[5] += $x * $tl[1] + $y * $tl[3]; $tm = $tl; } break;
                case "'": case '"': if ($op === '"' && count($v) > 2) { $e['tw'] = (float)$v[0]; $e['tc'] = (float)$v[1]; } $tl[4] -= $e['tl'] * $tl[2]; $tl[5] -= $e['tl'] * $tl[3]; $tm = $tl; $this->texto((string)end($v), $tm, $e); break;
                case 'T*': $tl[4] -= $e['tl'] * $tl[2]; $tl[5] -= $e['tl'] * $tl[3]; $tm = $tl; break;
                case 'BT': $tm = $tl = [1., 0., 0., 1., 0., 0.]; break;
                case 'Tf': if (count($v) > 1) { $e['t'] = (float)end($v); $e['f'] = $this->fuente($fn[substr((string)$v[count($v) - 2], 1)] ?? null); } break;
                case 'Tc': $e['tc'] = (float)end($v); break;
                case 'Tw': $e['tw'] = (float)end($v); break;
                case 'Tz': $e['tz'] = (float)end($v) / 100; break;
                case 'TL': $e['tl'] = (float)end($v); break;
                case 'Ts': $e['ts'] = (float)end($v); break;
                case 'Tr': $e['tr'] = (int)end($v); break;
                case 'ET': if ($this->rec7) { $e['rara'] = true; $this->rec7 = false; } break;                    // las letras se volvieron un recorte: de ahí en adelante no se sabe qué se ve
                // ── dónde y con qué color ──
                case 'q': $pila[] = $e; if (count($pila) > 2000) throw new LectorPdfNo('El archivo está mal hecho.'); break;
                case 'Q': if ($pila) $e = array_pop($pila); break;
                case 'cm': if (count($v) > 5) $e['m'] = self::por(array_slice($v, -6), $e['m']); break;
                case 'g': $e['lum'] = (float)end($v); $e['sep'] = $e['colorR'] = false; break;
                case 'G': $e['lumS'] = (float)end($v); break;
                case 'RG': if (count($v) > 2) $e['lumS'] = array_sum(array_slice($v, -3)) / 3; break;
                case 'K': if (count($v) > 3) $e['lumS'] = self::cmyk($v); break;
                case 'CS': case 'SC': case 'SCN': $x = array_values(array_filter($v, 'is_float')); $e['lumS'] = count($x) === 1 ? .5 : (count($x) === 3 ? array_sum($x) / 3 : (count($x) === 4 ? self::cmyk($x) : .5)); break;
                case 'w': $e['grueso'] = (float)end($v); break;
                case 'rg': if (count($v) > 2) $e['lum'] = array_sum(array_slice($v, -3)) / 3; $e['sep'] = $e['colorR'] = false; break;
                case 'k': if (count($v) > 3) $e['lum'] = self::cmyk($v); $e['sep'] = $e['colorR'] = false; break;
                case 'cs': $x = $y = $this->o($this->dic($rec['ColorSpace'] ?? null)[substr((string)end($v), 1)] ?? null); $x = is_array($x) ? $this->o($x[0] ?? '') : end($v); $e['colorR'] = in_array($x, ['/DeviceN', '/Indexed', '/Pattern'], true) || ($x === '/Separation' && !in_array($this->o($y[1] ?? ''), ['/Black', '/All'], true)); $e['sep'] = $x === '/Separation' || $x === '/DeviceN' || $x === '/Indexed' || $x === '/Pattern' ? $x : false; $e['lum'] = 0.; break;
                case 'sc': case 'scn': $x = array_values(array_filter($v, 'is_float')); $c = count($x); $e['lum'] = !$c || $e['sep'] === '/Pattern' || $e['sep'] === '/Indexed' ? .5 : ($e['sep'] ? 1 - max($x) : ($c === 1 ? $x[0] : ($c === 3 ? array_sum($x) / 3 : self::cmyk($x)))); break;
                case 'gs': $x = $this->dic($this->dic($rec['ExtGState'] ?? null)[substr((string)end($v), 1)] ?? null); if (isset($x['ca'])) $e['alfa'] = $this->num($x['ca'], 1); if (isset($x['CA'])) $e['alfaS'] = $this->num($x['CA'], 1); if (isset($x['LW'])) $e['grueso'] = $this->num($x['LW']); if (isset($x['BM'])) $e['mez'] = $this->o($x['BM']); if (isset($x['SMask'])) $e['mas'] = $this->o($x['SMask']) !== '/None'; if (isset($x['Font'])) { $x = $this->dic($x['Font']); $e['f'] = $this->fuente($x[0] ?? null); $e['t'] = $this->num($x[1] ?? 0); } break;
                // ── rectángulos y figuras: lo que puede tapar o recortar ──
                case 're': if (count($v) > 3) { [$x, $y, $w, $l] = array_slice($v, -4); $m = $e['m']; $a = $x * $m[0] + $y * $m[2] + $m[4]; $b = $x * $m[1] + $y * $m[3] + $m[5]; $c = $a + $w * $m[0] + $l * $m[2]; $d = $b + $w * $m[1] + $l * $m[3]; $cam[] = [min($a, $c), min($b, $d), max($a, $c), max($b, $d), abs($m[0]) + abs($m[3]) < 1e-6 || abs($m[1]) + abs($m[2]) < 1e-6]; } break;
                case 'm': case 'l': case 'c': case 'v': case 'y':
                    $this->trazos++; $m = $e['m'];
                    for ($i = 0, $c = count($v) & ~1; $i < $c; $i += 2) {
                        $x = $v[$i] * $m[0] + $v[$i + 1] * $m[2] + $m[4]; $y = $v[$i] * $m[1] + $v[$i + 1] * $m[3] + $m[5];
                        if ($op === 'm' || $sub === null) { if ($sub) $cam[] = self::llena($sub); $sub = [$x, $y, $x, $y, true, $x, $y, 1, 0., $x, $y]; continue; }
                        $sub = [min($sub[0], $x), min($sub[1], $y), max($sub[2], $x), max($sub[3], $y), $sub[4] && $op === 'l' && (abs($x - $sub[5]) <= .01 || abs($y - $sub[6]) <= .01), $x, $y, $sub[7] + 1, $sub[8] + $sub[5] * $y - $x * $sub[6], $sub[9], $sub[10]];
                    }
                    if (count($cam) > 50000) $cam = []; break;
                case 'W': case 'W*': $rco = true; break;
                case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'S': case 's': case 'n':
                    if ($sub) $cam[] = self::llena($sub); $sub = null; $this->seq++;
                    if ($op !== 'S' && $op !== 's' && $op !== 'n') { $x = $e['colorR'] ? [] : self::sueltas($cam); foreach ($cam as $i => $y) if ($y[2] > $y[0] && $y[3] > $y[1]) $this->caja($y, $e, $e['colorR'] ? .5 : $e['lum'], $e['alfa0'] * $e['alfa'], $x[$i] ?? false); }
                    if ($op !== 'f' && $op !== 'F' && $op !== 'f*' && $op !== 'n' && ($g = $e['grueso'] * sqrt(abs($e['m'][0] * $e['m'][3] - $e['m'][1] * $e['m'][2]))) > .8) foreach ($cam as $x) if ($g > 3 || min($x[2] - $x[0], $x[3] - $x[1]) < $g) $this->caja([$x[0] - $g / 2, $x[1] - $g / 2, $x[2] + $g / 2, $x[3] + $g / 2], $e, $e['lumS'], $e['alfa0'] * $e['alfaS'], min($x[2] - $x[0], $x[3] - $x[1]) < $g);
                    if ($rco && (count($cam) !== 1 || !$cam[0][4])) $e['rara'] = $e['rara'] || count($cam) !== 1 || !$cam; if ($rco && $cam) { $a = [INF, INF, -INF, -INF]; foreach ($cam as $x) $a = [min($a[0], $x[0]), min($a[1], $x[1]), max($a[2], $x[2]), max($a[3], $x[3])]; $b = $e['clip']; $e['clip'] = [max($a[0], $b[0]), max($a[1], $b[1]), min($a[2], $b[2]), min($a[3], $b[3])]; }
                    $cam = []; $rco = false; break;
                case 'sh': $this->seq++; $this->caja($e['clip'], $e, .5, 1., false); break;
                // ── imágenes y dibujos guardados aparte ──
                case 'Do':
                    $r = $xo[substr((string)end($v), 1)] ?? null; $x = $this->dic($r); if (!$x) { $this->avisos['falta'] = true; break; }
                    if (isset($x['OC']) && $this->apagada($x['OC'])) break;
                    if (($t = $this->o($x['Subtype'] ?? '')) === '/Image') { $this->imagen($e, isset($x['SMask']) || isset($x['Mask']) || $this->o($x['ImageMask'] ?? false) === true); break; }
                    if ($t !== '/Form') break;
                    if (++$this->formas > self::MAX_FORMAS) throw new LectorPdfNo('El archivo está mal hecho.');
                    $c = is_string($r) && isset($this->cacheF[$r]) ? $this->cacheF[$r] : ($this->flujo($x) ?? ''); if (is_string($r) && strlen($c) < 65536 && count($this->cacheF) < 200) $this->cacheF[$r] = $c;
                    $f = $e; $m = array_map(fn($z) => $this->num($z), array_values($this->dic($x['Matrix'] ?? null))); if (count($m) === 6) $f['m'] = self::por($m, $f['m']);
                    if (isset($x['Group'])) { $f['alfa0'] *= $f['alfa']; $f['alfa'] = $f['alfaS'] = 1.; $f['rara'] = $f['rara'] || $f['mas'] || self::mezclaRara($f['mez']); $f['mas'] = $f['mez'] = false; }
                    $m = array_map(fn($z) => $this->num($z), array_values($this->dic($x['BBox'] ?? null))); if (count($m) === 4) { $q = $f['m']; $a = $b = []; foreach ([[0, 1], [2, 1], [0, 3], [2, 3]] as [$i, $j]) { $a[] = $m[$i] * $q[0] + $m[$j] * $q[2] + $q[4]; $b[] = $m[$i] * $q[1] + $m[$j] * $q[3] + $q[5]; } $q = $f['clip']; $f['clip'] = [max($q[0], min($a)), max($q[1], min($b)), min($q[2], max($a)), min($q[3], max($b))]; }      // de un dibujo guardado sólo se ve lo que cabe en su caja
                    $this->pintar($c, isset($x['Resources']) ? $this->dic($x['Resources']) : $rec, $f, $h + 1); break;
                case 'BI':
                    $c = []; while (($x = $this->valor($s, $p, 0, false)) !== 'ID' && $x !== self::FIN) $c[] = $x;
                    $this->imagen($e, in_array('/IM', $c, true) || in_array('/ImageMask', $c, true)); $p++; $d = []; for ($i = 0; $i + 1 < count($c); $i += 2) if (is_string($c[$i])) $d[substr($c[$i], 1)] = $c[$i + 1];
                    if (!isset($d['F']) && !isset($d['Filter'])) { $x = $d['CS'] ?? $d['ColorSpace'] ?? '/G'; $l = (int)ceil((float)($d['W'] ?? $d['Width'] ?? 0) * (float)($d['BPC'] ?? $d['BitsPerComponent'] ?? 1) * ($x === '/RGB' || $x === '/DeviceRGB' ? 3 : ($x === '/CMYK' || $x === '/DeviceCMYK' ? 4 : 1)) / 8) * (int)($d['H'] ?? $d['Height'] ?? 0); if (!preg_match('/\G\s*EI(?![A-Za-z])/A', $s, $m, 0, $p + $l)) $this->avisos['danado'] = true; else { $p += $l + strlen($m[0]); break; } }
                    if (preg_match('/[\s]EI(?=[\s\/]|$)(?=[\x09-\x7E]{0,12})/', $s, $m, PREG_OFFSET_CAPTURE, max(0, $p - 1))) $p = $m[0][1] + 3; else $p = $n; break;
                // ── capas ──
                case 'BDC': case 'BMC': $x = 0; if ($op === 'BDC' && ($v[0] ?? '') === '/OC' && $this->apagada($this->dic($rec['Properties'] ?? null)[substr((string)end($v), 1)] ?? null)) { $x = 1; $this->oculto++; } $marcas[] = $x; if (count($marcas) > 5000) throw new LectorPdfNo('El archivo está mal hecho.'); break;
                case 'EMC': if ($marcas && array_pop($marcas)) $this->oculto--; break;
            }
            $v = [];
        }
        $this->oculto = $oc;
    }
    private static function por(array $a, array $b): array { return [$a[0] * $b[0] + $a[1] * $b[2], $a[0] * $b[1] + $a[1] * $b[3], $a[2] * $b[0] + $a[3] * $b[2], $a[2] * $b[1] + $a[3] * $b[3], $a[4] * $b[0] + $a[5] * $b[2] + $b[4], $a[4] * $b[1] + $a[5] * $b[3] + $b[5]]; }
    private static function cmyk(array $v): float { [$c, $m, $y, $k] = array_slice($v, -4); return max(0., 1 - ($c + $m + $y) / 3 - $k); }
    private function apagada($v): bool {
        $d = $this->dic($v); if (isset($d['VE']) || !in_array($this->o($d['P'] ?? '/AnyOn'), ['/AnyOn', null], true)) return true;                    // una condición: no se sabe si se ve
        $u = $this->dic($this->dic($d['Usage'] ?? null)['View'] ?? null); if ($this->o($u['ViewState'] ?? '') === '/OFF') return true;
        if (!$this->apagadas) return false; if (is_string($v) && isset($this->apagadas[$v])) return true;
        $x = $this->o($this->dic($v)['OCGs'] ?? null); foreach (is_array($x) && array_is_list($x) ? $x : [$this->dic($v)['OCGs'] ?? null] as $y) if (is_string($y) && isset($this->apagadas[$y])) return true;
        return false;
    }
    private static function mezclaRara($m): bool { return is_string($m) && !in_array($m, ['/Normal', '/Compatible', '/Multiply', '/Darken'], true) || is_array($m); }
    /** Una figura hecha con líneas, ya cerrada: ¿es un rectángulo derecho? Si no, no llena su marco */
    private static function llena(array $s): array { $a = abs($s[8] + $s[5] * $s[10] - $s[9] * $s[6]) / 2; return [$s[0], $s[1], $s[2], $s[3], $s[4] && $s[7] <= 5 && ($a >= .98 * ($s[2] - $s[0]) * ($s[3] - $s[1]))]; }
    /** De las figuras de un mismo trazo, cuáles llenan su marco: donde se enciman dos puede quedar un hueco (con «f*», siempre) */
    private static function sueltas(array $c): array {
        $r = array_column($c, 4); $n = count($c); if ($n < 2) return $r; if ($n > 300) return [];
        for ($i = 0; $i < $n; $i++) for ($j = $i + 1; $j < $n; $j++) if (min($c[$i][2], $c[$j][2]) - max($c[$i][0], $c[$j][0]) > .5 && min($c[$i][3], $c[$j][3]) - max($c[$i][1], $c[$j][1]) > .5) $r[$i] = $r[$j] = false;
        return $r;
    }
    /** Lo que se pinta. $recta: llena su marco, y con un color que se sabe. Si no (un degradado, una trama, un círculo), a una letra de encima no se le conoce el fondo: como sobre una imagen */
    private function caja(array $x, array $e, float $lum, float $alfa, bool $recta): void {
        if ($this->oculto) return; $q = $e['clip']; $a = [max($x[0], $q[0]), max($x[1], $q[1]), min($x[2], $q[2]), min($x[3], $q[3])]; if ($a[2] <= $a[0] || $a[3] <= $a[1]) return;
        if ($e['mez'] === '/Multiply' || $e['mez'] === '/Darken') { if ($lum > .5) return; } elseif (self::mezclaRara($e['mez'])) $alfa = 1.;
        $this->cajas[] = [...$a, $alfa < .9 ? 1 - $alfa * (1 - $lum) : $lum, $this->seq, $alfa, !$recta]; if (count($this->cajas) > 60000) throw new LectorPdfNo('Tiene demasiados dibujos.');
    }
    private function imagen(array $e, bool $clara): void {
        if ($this->oculto || count($this->imgs) > 20000) return;
        $m = $e['m']; $x = [$m[4], $m[4] + $m[0], $m[4] + $m[2], $m[4] + $m[0] + $m[2]]; $y = [$m[5], $m[5] + $m[1], $m[5] + $m[3], $m[5] + $m[1] + $m[3]]; $c = $e['clip'];
        $a = [max(min($x), $c[0]), max(min($y), $c[1]), min(max($x), $c[2]), min(max($y), $c[3])]; if ($a[2] > $a[0] && $a[3] > $a[1]) $this->imgs[] = [...$a, .5, ++$this->seq, $e['alfa0'] * $e['alfa']];
    }

    /** Una cadena de texto: sus palabras con su lugar en la hoja. Las que siguen pegadas a la anterior (letra por letra) se juntan */
    private function texto(string $s, array &$tm, array $e, bool $sigue = false): void {
        $n = strlen($s) - 1; if ($n < 1 || $s[0] !== '(') return;
        if (($this->letras += $n) > self::MAX_LETRAS) throw new LectorPdfNo('Trae demasiado texto.');
        if ($e['f'] < 0) $e['f'] = $this->fuente(null);
        $f = &$this->fu[$e['f']]; $t = $e['t']; $tz = $e['tz']; $tc = $e['tc']; $dos = $f['n'] === 2; $ma = $e['m']; [$a, $b, $c, $d, $x, $y] = $tm;
        $A = $a * $ma[0] + $b * $ma[2]; $B = $a * $ma[1] + $b * $ma[3]; $C = $c * $ma[0] + $d * $ma[2]; $D = $c * $ma[1] + $d * $ma[3]; $X = $x * $ma[0] + $y * $ma[2] + $ma[4]; $Y = $x * $ma[1] + $y * $ma[3] + $ma[5]; if ($e['ts']) { $X += $e['ts'] * $C; $Y += $e['ts'] * $D; }
        $pos = $ini = 0.; $w = ''; $pp = []; $malas = 0;
        for ($i = 1; $i <= $n; $i += $dos ? 2 : 1) {
            $k = $dos ? ord($s[$i]) << 8 | ord($s[$i + 1] ?? "\0") : ord($s[$i]); [$u, $g] = $f['c'][$k] ?? $this->letra($e['f'], $k);
            if ($u === ' ') { if ($w !== '') { $pp[] = [$w, $ini, $pos]; $w = ''; } } else { if ($w === '') $ini = $pos; $w .= $u; if ($u === self::NADA) $malas++; }
            $pos += ($g * $t + $tc + ($k === 32 && !$dos ? $e['tw'] : 0.)) * $tz;
        }
        $abierta = $w !== ''; if ($abierta) $pp[] = [$w, $ini, $pos];
        $tm[4] += $pos * $a; $tm[5] += $pos * $b; $es = sqrt($A * $A + $B * $B); $cd = sqrt($C * $C + $D * $D); $al = abs($t) * $cd; if ($es < 1e-9 || $al < 1e-9) return;
        $sg = $t < 0 ? -1 : 1; $ux = $A / $es * $sg; $uy = $B / $es * $sg;
        $dir = $ux > .9995 ? 0 : ($uy > .9995 ? 1 : ($ux < -.9995 ? 2 : ($uy < -.9995 ? 3 : 4)));        // hacia dónde se lee: derecha, abajo, izquierda, arriba, inclinado
        $x0 = $X * $ux + $Y * $uy; $y0 = $Y * $ux - $X * $uy; $es *= $sg; $ul = &$this->ult;
        if (!$pp) { if ($ul) $ul['ab'] = false; return; }
        $ce = min(.3 * $al, .45 * abs($pos * $es)); if ($ul && $ul['s'] === $s && $ul['dir'] === $dir && abs($ul['x0'] - $x0) < $ce && abs($ul['y'] - $y0) < $ce) return;      // la misma encima: así fingen las negritas
        $q = $e['clip']; $sc = $e['tr'] === 1 || $e['tr'] === 5; $tin = $sc ? $e['lumS'] : $e['lum']; $alf = $e['alfa0'] * ($sc ? $e['alfaS'] : $e['alfa']); $tin = 1 - $alf * (1 - $tin); if ($e['tr'] > 3) $this->rec7 = true;
        $no = ($e['tr'] === 3 || $e['tr'] === 7 || $alf < .15 ? self::INVISIBLE : 0) | ($e['rara'] || $e['mas'] || self::mezclaRara($e['mez']) || ($e['colorR'] && !$sc) || !empty($f['t3']) || (($e['tr'] === 2 || $e['tr'] === 6) && abs($e['lum'] - $e['lumS']) > .3) ? self::RARA : 0) | ($al < 3 || $al < max($this->hoja[2], $this->hoja[3]) / 450 || abs($es * $tz) < .3 * $cd ? self::MINUSCULA : 0) | ($this->oculto ? self::CAPA : 0) | ($A * $D - $B * $C > 0 ? self::ESPEJO : 0)
            | ($X < $q[0] - 1.5 && $X + $pos * $es * $ux < $q[0] || $X > $q[2] + 1 || $Y < $q[1] - 1 || $Y > $q[3] + $al ? self::RECORTADA : 0);
        // Letras claras encima de otras también tapan (cuadritos blancos de una fuente de símbolos). No son el fondo de nada: por eso van aparte
        $this->seq++; if ($tin > .6 && !($no & (self::INVISIBLE | self::CAPA))) { $u = $pp[0][1]; $this->cajas[] = [...self::marco($X + $u * $A, $Y + $u * $B, $X + $pos * $A, $Y + $pos * $B, $C / $cd * $sg * .66 * $al, $D / $cd * $sg * .66 * $al), 1., $this->seq, $alf, false, true]; if (count($this->cajas) > 60000) throw new LectorPdfNo('Tiene demasiados dibujos.'); }
        if (!$no) $this->malas += $malas; $var = $n > ($dos ? 2 : 1);                 // si son varias letras se recuerda dónde se unió con la anterior: pueden ser dos columnas que se tocan
        foreach ($pp as $j => [$w, $i0, $i1]) {
            $xa = $x0 + $i0 * $es; $xb = $x0 + $i1 * $es;
            if ($j === 0 && $i0 === 0. && $ul && $ul['ab'] && $ul['q'] === $q && $ul['dir'] === $dir && $ul['no'] === $no && abs($ul['y'] - $y0) < .12 * $al && abs($ul['al'] - $al) < .1 * $al && ($g = $xa - $ul['x1']) > ($sigue ? -.4 : -.2) * $al && $g < .13 * $al) {
                $z = &$this->pal[$dir][$ul['i']]; $z[12][3][$e['f']] = ($z[12][3][$e['f']] ?? 0) + mb_strlen($w); $z[12][1] = self::union($z[12][1], self::marco($X + $i0 * $A, $Y + $i0 * $B, $X + $i1 * $A, $Y + $i1 * $B, $C / $cd * $sg * .66 * $al, $D / $cd * $sg * .66 * $al)); if ($var && $ul['var']) $z[11][] = [$xa, strlen($z[4])]; $z[2] = $xb; $z[4] .= $w; $z[7] += ($xb - $z[0]) / 2 * $ux - $z[10] * $ux; $z[8] += ($xb - $z[0]) / 2 * $uy - $z[10] * $uy; $z[10] = ($xb - $z[0]) / 2; unset($z); continue;
            }
            if (++$this->npal > self::MAX_PALABRAS) throw new LectorPdfNo('Trae demasiado texto.'); if (($this->npal & 4095) === 0) $this->reloj();
            $me = ($xb - $xa) / 2; $px = $X + $i0 * $A; $py = $Y + $i0 * $B;
            $this->pal[$dir][] = [$xa, $y0, $xb, $al, $w, $no, $this->seq, $px + $me * $ux + $C / $cd * $sg * .3 * $al, $py + $me * $uy + $D / $cd * $sg * .3 * $al, $i0 > 0. || ($j === 0 && $ul && !$ul['ab']), $me, [], [$tin, self::marco($px, $py, $X + $i1 * $A, $Y + $i1 * $B, $C / $cd * $sg * .66 * $al, $D / $cd * $sg * .66 * $al), $q, [$e['f'] => mb_strlen($w)]]];
        }
        $ul = ['dir' => $dir, 'i' => count($this->pal[$dir]) - 1, 'x1' => $x0 + $pos * $es, 'x0' => $x0, 'y' => $y0, 'al' => $al, 'ab' => $abierta, 's' => $s, 'no' => $no, 'var' => $var, 'q' => $q];
    }

    private static function marco(float $x, float $y, float $x2, float $y2, float $u, float $v): array { return [min($x, $x2, $x + $u, $x2 + $u), min($y, $y2, $y + $v, $y2 + $v), max($x, $x2, $x + $u, $x2 + $u), max($y, $y2, $y + $v, $y2 + $v)]; }
    private static function union(array $a, array $b): array { return [min($a[0], $b[0]), min($a[1], $b[1]), max($a[2], $b[2]), max($a[3], $b[3])]; }
    /** Con todo dibujado: qué se ve y qué no, y los renglones */
    private function armar(float $an, float $al, array $notas): array {
        // Lo que se dibujó DESPUÉS y encima tapa; una letra blanca sobre algo oscuro sí se ve, y una gris sobre gris no. $T: cada figura e imagen, por su orden; $por: cuáles tocan cada franja de 16 puntos
        $T = [...$this->cajas, ...array_map(static fn($c) => [...$c, true], $this->imgs)]; usort($T, static fn($a, $b) => $a[5] <=> $b[5]); $por = []; $k = 0;
        foreach ($T as $n => $c) for ($i = max(0, (int)($c[1] / 16)), $f = min(400, (int)($c[3] / 16)); $i <= $f; $i++) { $por[$i][] = $n; if ((++$k & 4095) === 0) { $this->reloj(); if ($k > 1500000) throw new LectorPdfNo('Tiene demasiados dibujos.'); } }
        $let = $ocu = 0; $de = []; $k = 0;
        foreach ($this->pal as $dir => $l) foreach ($l as $i => $w) {
            if (($i & 4095) === 0) $this->reloj();
            [$cx, $cy, $sq] = [$w[7], $w[8], $w[6]]; $no = $w[5]; $sobre = 0; $piso = 1.; [$tin, $m, $q] = $w[12]; $an1 = $m[2] - $m[0]; $al1 = $m[3] - $m[1];
            // Nueve puntos de la palabra: ¿caben en el recorte?, ¿los tapa lo que se pintó después?
            $pt = []; foreach ([.08, .3, .5, .7, .92] as $x) foreach ([.2, .5, .8] as $y) $pt[] = [$m[0] + $x * $an1, $m[1] + $y * $al1, 1.]; $n = count($pt); $fu = 0; foreach ($pt as [$x, $y]) if ($x < $q[0] - .5 || $x > $q[2] + .5 || $y < $q[1] - .5 || $y > $q[3] + .5) $fu++; if ($fu > .4 * $n) $no |= self::RECORTADA;
            foreach ($por[min(400, max(0, (int)($cy / 16)))] ?? [] as $j) {
                if ((++$k & 16383) === 0) $this->reloj(); $c = $T[$j]; if ($c[0] > $m[2] || $c[2] < $m[0] || $c[1] > $m[3] || $c[3] < $m[1]) continue;
                $den = $cx >= $c[0] && $cx <= $c[2] && $cy >= $c[1] && $cy <= $c[3]; if ($c[7] && $den) $sobre = 1;
                if ($c[5] > $sq) { foreach ($pt as $z => $r) if ($r[0] >= $c[0] && $r[0] <= $c[2] && $r[1] >= $c[1] && $r[1] <= $c[3]) $pt[$z][2] *= 1 - $c[6]; } elseif ($den && !isset($c[8])) $piso = $c[7] ? null : $c[4];
            }
            $ta = 0; foreach ($pt as $r) if ($r[2] < .4) $ta++; if ($ta > .4 * $n) $no |= self::TAPADA; if ($piso !== null && abs($tin - $piso) < .12) $no |= self::BLANCA;
            if ($cx < 0 || $cy < 0 || $cx > $an || $cy > $al) $no |= self::FUERA;
            $x = mb_strlen($w[4]); if ($no) $ocu += $x; else { $let += $x; $de[$dir] = ($de[$dir] ?? 0) + $x; }
            $this->pal[$dir][$i][5] = $no; $this->pal[$dir][$i][9] = [$w[9], $sobre];
        }
        arsort($de); $prin = $de ? array_key_first($de) : 0; $R = []; $otras = 0;
        foreach ($this->pal as $dir => $l) {
            $ver = array_filter($l, static fn($w) => !$w[5]); $r = self::renglones($ver, true); if ($dir === $prin) $R = array_merge($r, $R); else { $otras += $de[$dir] ?? 0; $R = array_merge($R, array_map(static fn($x) => ['de_lado' => true] + $x, $r)); }
            if (count($ver) < count($l)) $R = array_merge($R, self::renglones(array_filter($l, static fn($w) => (bool)$w[5]), false));
        }
        // Cuánto de la hoja es imagen: en cuadritos, porque un escaneo puede venir partido en tiras
        $ce = []; if ($this->imgs) foreach ($this->imgs as $c) for ($i = (int)ceil($c[0] / $an * 40 - .5), $i1 = min(39, (int)floor($c[2] / $an * 40 - .5)); $i <= $i1; $i++) for ($j = (int)ceil($c[1] / $al * 40 - .5), $j1 = min(39, (int)floor($c[3] / $al * 40 - .5)); $j <= $j1; $j++) $ce[$i * 40 + $j] = true;
        $x = ['ancho' => round($an, 1), 'alto' => round($al, 1), 'letras' => $let, 'ocultas' => $ocu, 'sin_traducir' => $this->malas, 'imagen' => round(count($ce) / 1600, 3), 'imagenes' => count($this->imgs), 'trazos' => $this->trazos, 'notas' => $notas, 'de_lado' => $prin !== 0, 'otras' => $otras, 'renglones' => $R];
        $this->pal = $this->cajas = $this->imgs = []; $this->ult = null; $this->reloj(); return $x;
    }
    /** Las palabras de la misma altura, de izquierda a derecha */
    private static function renglones(array $l, bool $ver): array {
        usort($l, static fn($a, $b) => $a[1] <=> $b[1]); $R = []; $f = []; $y = $t = 0.;
        foreach ([...$l, null] as $w) {
            if ($w && $f && $w[1] - $y <= .45 * min($t, $w[3])) { $f[] = $w; $t = min($t, $w[3]); continue; }
            if ($f) {
                usort($f, static fn($a, $b) => $a[0] <=> $b[0]); $o = []; $im = 0; $u = -1;
                foreach ($f as $x) {
                    if ($u >= 0) {
                        $m = min($o[$u][3], $x[3]); $g = $x[0] - $o[$u][1];
                        if ($x[4] === $o[$u][2] && abs($x[0] - $o[$u][0]) < min(.3 * $m, .45 * ($x[2] - $x[0]))) continue;                             // dibujada dos veces
                        if (!$x[9][0] && $g < .13 * $m && $g > -.2 * $m) { $l = strlen($o[$u][2]); $o[$u][4][] = [$x[0], $l]; foreach ($x[11] as $z) $o[$u][4][] = [$z[0], $z[1] + $l]; $o[$u][2] .= $x[4]; $o[$u][1] = max($o[$u][1], $x[2]); foreach ($x[12][3] as $q => $k) $o[$u][5][$q] = ($o[$u][5][$q] ?? 0) + $k; continue; }      // sin hueco: es la misma palabra (se recuerda dónde se unió)
                    }
                    $o[] = [$x[0], $x[2], $x[4], $x[3], $x[11], $x[12][3]]; $u++; $im += $x[9][1];
                }
                $c = []; foreach ($o as $i => $x) { if ($i && $x[0] - $o[$i - 1][1] <= max($x[3], $o[$i - 1][3])) { $k = count($c) - 1; $c[$k][1] = round($x[1], 2); $c[$k][2] .= ' ' . $x[2]; } else $c[] = [round($x[0], 2), round($x[1], 2), $x[2]]; }
                $R[] = ['y' => round($y, 2), 'x' => round($o[0][0], 2), 'tam' => round($t, 2), 'texto' => implode('  ', array_column($c, 2)), 'celdas' => $c, 'visible' => $ver, 'imagen' => round($im / count($o), 2), 'pal' => $o];
            }
            if ($w) { $f = [$w]; $y = $w[1]; $t = $w[3]; }
        }
        return $R;
    }

    /* ══ La lista del personal ══ */

    /**
     * La lista de un SUA o una EMA que trae texto. ['ok' => ¿es seguro que está completa y bien leída?, 'por_que' => si no, por qué, 'personas' => [[nombre, nss, curp]…] (también si no es seguro: lo que se alcanzó a leer),
     * 'total' => cuántas dice el documento que son (o null), 'encabezado' => lo que dice arriba de la lista, 'claro' => ¿lo que dicen las letras es lo que se ve? (aunque no traiga lista), 'texto' => todo lo que dice, con \f entre hoja y hoja, 'imagen' => en la hoja que más trae, cuánto es imagen (de 0 a 1), 'empresas' => [RFC => [encabezado, personas]], 'escondidos' => ¿trae letras que no se ven, o no se sabe si se ven?].
     * Con ok en falso NO se usa la lista: se manda a Gemini.
     */
    public static function lista(string $ruta): array {
        $t = self::textoDe($ruta); if (!$t['ok']) return ['ok' => false, 'por_que' => $t['por_que'], 'personas' => [], 'total' => null, 'encabezado' => '', 'empresas' => [], 'claro' => false, 'texto' => '', 'imagen' => 0.];
        set_error_handler(static fn() => true);
        try { $r = self::personas($t['paginas']); } catch (\Throwable $e) { $r = ['personas' => [], 'total' => null, 'encabezado' => '', 'mal' => ['No se pudo armar la lista.']]; } finally { restore_error_handler(); }
        $feo = self::confiable($t); $no = array_values(array_unique(array_merge($feo, $r['mal']))); $x = '';
        foreach ($t['paginas'] as $p) { foreach ($p['renglones'] as $f) if ($f['visible'] && strlen($x) < 400000) $x .= $f['texto'] . "\n"; $x .= "\f"; }
        // Al modelo también le llegan las letras de adentro del PDF: si alguna no se ve, o no se sabe si se ve, hay que decirlo (un escaneo con sus letras debajo es otra cosa)
        $es = array_intersect([self::OTRA_LETRA, self::SOBRE_IMAGEN], $r['mal']) || in_array('otra', $t['avisos'], true) || array_filter($t['paginas'], static fn($p) => $p['imagen'] < .5 && self::sospechoso($p['renglones']));
        return ['ok' => !$no, 'por_que' => implode(' ', array_slice($no, 0, 3)), 'personas' => $r['personas'], 'total' => $r['total'], 'encabezado' => $r['encabezado'], 'empresas' => $r['empresas'] ?? [], 'claro' => !$feo, 'escondidos' => $es, 'texto' => $x, 'imagen' => (float)max([0., ...array_column($t['paginas'], 'imagen')])];
    }

    private const OTRA_LETRA = 'Los datos de una persona están escritos con otra letra.', SOBRE_IMAGEN = 'Hay personas escritas sobre una imagen.';
    /** Lo que hace desconfiar del archivo o de alguna de sus hojas, antes de ver la lista */
    private static function confiable(array $t): array {
        $no = []; $n = count($t['paginas']);
        foreach (['reparado' => 'El archivo está dañado.', 'danado' => 'El archivo tiene partes dañadas.', 'cortado' => 'El archivo llegó incompleto.', 'falta' => 'Al archivo le faltan partes.', 'circulo' => 'El archivo está mal hecho.'] as $k => $x) if (in_array($k, $t['avisos'], true)) $no[] = $x;
        foreach ($t['paginas'] as $i => $p) {
            $h = $n > 1 ? 'La hoja ' . ($i + 1) : 'La hoja';
            if ($p['imagen'] >= .5) $no[] = $h . ' es una imagen (un escaneo o una foto).';
            elseif ($p['letras'] < 1 && ($p['imagenes'] || $p['trazos'] > 40)) $no[] = $h . ' no trae texto.';
            if ($p['sin_traducir'] > .05 * max(20, $p['letras'])) $no[] = $h . ' trae letras que por dentro no dicen cuáles son.';
            if ($p['ocultas'] > 80 || self::sospechoso($p['renglones'])) $no[] = $h . ' trae texto que no se ve.';
            if (array_diff($p['notas'], ['Link', 'Popup', 'Highlight', 'WidgetFirma'])) $no[] = $h . ' trae notas o campos encima.';
            if ($p['otras'] > .2 * $p['letras'] || self::nssEn(implode("\n", array_map(static fn($r) => isset($r['de_lado']) ? $r['texto'] : '', $p['renglones'])))) $no[] = $h . ' trae texto en varios sentidos.';
        }
        return $no;
    }

    /** ¿Entre lo que no se ve hay algo como una persona o un número? (la firma del programa, «Powered by TCPDF», no cuenta) */
    private static function sospechoso(array $r): bool {
        foreach ($r as $x) if (!$x['visible'] && (preg_match('~\d.*\d.*\d.*\d~', $x['texto']) || preg_match_all('~\p{Lu}{3}~u', $x['texto']) > 1 && mb_strtoupper($x['texto']) === $x['texto'])) return true;
        return false;
    }

    private const NSS = '~(?<![\d.,/$-])(\d\d)([- ]?)(\d\d)([- ]?)(\d\d)([- ]?)(\d{4})([- ]?)(\d)(?![\d-]|[.,/]\d)~';
    private const CURP = '~(?<![A-Z0-9])[A-Z][AEIOUX][A-Z]{2}\d{6}[HMX][A-Z]{5}[A-Z0-9]\d(?![A-Z0-9])~';
    private const RFC = '~(?<![A-Z0-9])[A-ZÑ&/#¥]{4}[- ]?\d{6}(?:[- ]?[A-Z0-9]{3})?(?![A-Z0-9])~u';
    /** ¿Es un NSS? Su último dígito sale de los otros diez */
    public static function nssBien(string $n): bool { if (strlen($n) !== 11 || !ctype_digit($n)) return false; $s = 0; for ($i = 0; $i < 11; $i++) { $d = (int)$n[$i] * ($i % 2 + 1); $s += $d > 9 ? $d - 9 : $d; } return $s % 10 === 0; }
    private static function nssEn(string $t): bool { return (bool)preg_match(self::NSS, $t); }
    private static function curpBien(string $c): bool { $s = 0; for ($i = 0; $i < 17; $i++) { $v = strpos('0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ', $c[$i]); $s += (int)$v * (18 - $i); } return (int)$c[17] === (10 - $s % 10) % 10; }
    /** En mayúsculas, sin acentos y con la Ñ como N */
    private static function clave(string $t): string { return strtr(mb_strtoupper($t, 'UTF-8'), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U', 'Ñ' => 'N', '¥' => 'N', '¤' => 'N']); }

    /** Qué es una palabra: L letras (de un nombre), S sólo signos, C un RFC o una CURP, N lo demás */
    private static function clase(string $w): string {
        if (preg_match('~^(?=.*\p{L})[\p{L}\p{M}¥¤/#&?][\p{L}\p{M}.,\'`´¨°\-/#&¥¤$*_\~^|\\\\?]*$~u', $w)) return 'L';
        return preg_match('~^[/#&.,;:\-·•\'"*_$|()+=]+$~u', $w) ? 'S' : (preg_match(self::RFC, mb_strtoupper($w)) ? 'C' : 'N');
    }
    /** ¿Dónde se tocan dos columnas dentro de esta palabra? 0 si es una sola cosa */
    private static function junta(string $t, array $co): int {
        if (preg_match('~^[\p{L}.,\'\-]*$|^[\d.,/-]*$~u', $t)) return 0;
        if (preg_match('~^(\d{11}|\d\d-\d\d-\d\d-\d{4}-\d)(?=\p{L})~u', $t, $m)) return strlen($m[1]);
        if (preg_match('~^(\p{L}[\p{L}./#&\'-]*?)(?=[A-ZÑ&]{4}\d{6}[A-Z0-9]{2,8})~u', $t, $m)) return strlen($m[1]);
        if (preg_match('~^(?:.*/)?[A-Z][AEIOUX][A-Z]{2}\d{6}[HMX][A-Z]{5}[A-Z0-9]\d(?=\p{L}{3})~u', $t, $m) && self::curpBien(substr($m[0], -18))) return strlen($m[0]);
        foreach ($co as [, $c]) { $a = substr($t, 0, $c); $b = substr($t, $c); if ((preg_match('~^[A-ZÑ&]{4}-?\d{6}-?[A-Z0-9]{3}$|^[A-Z]{4}\d{6}[HMX][A-Z]{5}[A-Z0-9]\d$~u', $a) && self::clase($b) === 'L') || (self::clase($a) === 'L' && self::nssEn($b))) return $c; }
        return 0;
    }
    /** Un renglón listo para buscar en él. 'w' => [[x0, x1, texto, tamaño, clase, uniones]…], 't' => su texto (un espacio entre palabras, un tabulador donde hay un hueco de columna), 'de' => dónde empieza cada palabra en ese texto */
    private static function fila(array $r): array {
        $w = [];
        foreach ($r['pal'] as [$a, $b, $t, $z, $co]) {
            // Dos columnas que se tocan: «…901VILLARREAL», «ESTEBAVIDR900101AB1» o «…HCLLRM09OFICINA» son dos cosas
            while (($c = self::junta($t, $co)) > 0) { $x = null; foreach ($co as $u) if ($u[1] === $c) $x = $u[0]; $x ??= $a + ($b - $a) * mb_strlen(substr($t, 0, $c)) / mb_strlen($t); $w[] = [$a, $x, substr($t, 0, $c), $z, self::clase(substr($t, 0, $c)), array_filter($co, static fn($u) => $u[1] < $c)]; $a = $x; $t = substr($t, $c); $co = array_map(static fn($u) => [$u[0], $u[1] - $c], array_filter($co, static fn($u) => $u[1] > $c)); }
            $w[] = [$a, $b, $t, $z, self::clase($t), $co];
        }
        $t = ''; $de = []; foreach ($w as $i => $p) { if ($i) $t .= self::hueco($w[$i - 1], $p) ? "\t" : ' '; $de[$i] = strlen($t); $t .= $p[2]; }
        $fu = []; foreach ($r['pal'] as $p) foreach ($p[5] ?? [] as $k => $x) $fu[$k] = ($fu[$k] ?? 0) + $x; return ['w' => $w, 't' => $t, 'de' => $de, 'y' => $r['y'], 'tam' => $r['tam'], 'fu' => $fu, 'im' => $r['imagen']];
    }
    private static function hueco(array $a, array $b): bool { return $b[0] - $a[1] > max($a[3], $b[3]); }

    /** Junta los números que están casi en el mismo lugar: [[el lugar, cuántos]…], del que más tiene al que menos */
    private static function grupos(array $x, float $tol): array {
        sort($x); $g = []; foreach ($x as $v) { $k = count($g) - 1; if ($k >= 0 && $v - $g[$k][2] <= $tol) { $g[$k][3][] = $v; $g[$k][2] = $v; } else $g[] = [$v, 0, $v, [$v]]; }
        foreach ($g as &$q) $q = [$q[3][intdiv(count($q[3]), 2)], count($q[3])]; unset($q);
        usort($g, static fn($a, $b) => $b[1] <=> $a[1]); return $g;
    }

    /** ['personas', 'total', 'encabezado', 'mal' => [por qué no es seguro…]] */
    private static function personas(array $paginas): array {
        $mal = []; $H = []; $A = [];                                  // $A: cada NSS que aparece: [hoja, renglón, palabra, última palabra, NSS, ¿bien?, x]
        foreach ($paginas as $h => $p) {
            $H[$h] = array_map([self::class, 'fila'], array_values(array_filter($p['renglones'], static fn($r) => $r['visible'] && !isset($r['de_lado']))));
            foreach ($H[$h] as $r => $f) if (preg_match_all(self::NSS, $f['t'], $m, PREG_SET_ORDER | PREG_OFFSET_CAPTURE)) foreach ($m as $q) {
                $s = array_unique([$q[2][0], $q[4][0], $q[6][0], $q[8][0]]); if (count($s) > 1 && in_array(' ', $s, true)) continue;       // «31 12 3456…» no es un NSS
                $i = array_search($q[0][1], $f['de'], true); if ($i === false) continue; $j = $i; $fin = $q[0][1] + strlen($q[0][0]); while (isset($f['de'][$j + 1]) && $f['de'][$j + 1] < $fin) $j++;
                if ($f['de'][$j] + strlen($f['w'][$j][2]) !== $fin) continue;
                $n = $q[1][0] . $q[3][0] . $q[5][0] . $q[7][0] . $q[9][0]; $A[] = [$h, $r, $i, $j, $n, self::nssBien($n), $f['w'][$i][0]];
            }
        }
        $r = ['personas' => [], 'total' => null, 'encabezado' => '', 'mal' => &$mal];
        if (!array_filter($A, static fn($a) => $a[5])) { $mal[] = 'No trae personas con su número de seguridad social.'; [$ev] = self::totales($H); if ($ev) $r['total'] = $ev[0][2]; return $r; }

        // ── ¿El nombre va a la derecha o a la izquierda del NSS? Se ve en la orilla de los renglones ──
        $por = []; foreach ($A as $k => $a) $por[$a[0] . '|' . $a[1]][] = $k;
        $der = $izq = 0; foreach ($por as $ks) { $a = $A[$ks[0]]; $z = $A[end($ks)]; $w = $H[$a[0]][$a[1]]['w']; if (($w[$z[3] + 1][4] ?? '') === 'L') $der++; if (($w[$a[2] - 1][4] ?? '') === 'L') $izq++; }
        $n = count($por); $lado = $der >= .9 * $n && $izq <= .1 * $n ? 1 : ($izq >= .9 * $n && $der <= .1 * $n ? -1 : 0);
        if (!$lado && $der + $izq > 0) $lado = self::ladoPorTitulo($H, $A);
        if (!$lado) { $mal[] = 'No se distingue cuál es el nombre de cada persona.'; $lado = $der >= $izq ? 1 : -1; }

        // ── Cada columna de NSS, con la columna de su nombre ──
        $col = []; foreach (self::grupos(array_column($A, 6), 4) as [$x, $c]) $col[] = $x; $de = static function (float $x) use ($col): int { $k = 0; foreach ($col as $i => $c) if (abs($c - $x) < abs($col[$k] - $x)) $k = $i; return $k; };
        $C = []; foreach ($A as $k => $a) $C[$de($a[6])][] = $k;
        $nom = $sin = []; $pegado = $encima = 0; $hayT = false;
        foreach ($C as $c => $ks) {
            // Dónde empieza el nombre y dónde empieza lo que sigue (la clave de ubicación, el puesto…): lo dicen los demás renglones
            $ini = $sig = []; $corre = [];
            foreach ($ks as $k) {
                [$h, $f, $i, $j] = $A[$k]; $w = $H[$h][$f]['w']; $l = [];
                if ($lado > 0) for ($q = $j + 1; isset($w[$q]) && ($w[$q][4] === 'L' || $w[$q][4] === 'S') && !self::empiezaNss($A, $por, $h, $f, $q); $q++) $l[] = $q;
                else for ($q = $i - 1; $q >= 0 && ($w[$q][4] === 'L' || $w[$q][4] === 'S') && ($q === $i - 1 || !self::hueco($w[$q], $w[$q + 1])); $q--) array_unshift($l, $q);
                while ($l && $w[$l[0]][4] === 'S') array_shift($l);
                $corre[$k] = $l; if (!$l) continue; $ini[] = $w[$l[0]][0];
                if ($lado > 0) for ($q = 1; $q < count($l); $q++) if (self::hueco($w[$l[$q - 1]], $w[$l[$q]])) { $sig[] = $w[$l[$q]][0]; break; }
            }
            $xn = $ini ? self::grupos($ini, 1.5)[0][0] : 0.; $topes = []; foreach ($sig ? self::grupos($sig, 1.2) : [] as [$x, $cu]) if ($cu >= max(2, .04 * count($ks)) && $x > $xn + 20) $topes[] = $x;
            if ($lado > 0) foreach (self::titulos($H, $A, $ks) as $x) if ($x > $xn + 20) $topes[] = $x;
            $fuera = 0;
            foreach ($ks as $k) {
                [$h, $f, $i, $j] = $A[$k]; $w = $H[$h][$f]['w']; $t = ''; $ant = null; $x1 = 0.; if ($corre[$k] && abs($w[$corre[$k][0]][0] - $xn) > 2.5) $fuera++;
                foreach ($corre[$k] as $q) {
                    $p = $w[$q]; if ($ant !== null && self::hueco($w[$ant], $p)) break; if ($ant !== null && $p[0] < $w[$ant][1] - .2 * $p[3]) $encima++;
                    if ($ant !== null) foreach ($topes as $x) if (abs($p[0] - $x) < 1.) break 2;             // ahí empieza la otra columna, aunque quede pegada
                    foreach ($p[5] as [$x, $co]) foreach ($topes as $y) if (abs($x - $y) < 1.) { $t .= ($t === '' ? '' : ' ') . substr($p[2], 0, $co); $x1 = $x; $ant = $q; break 3; }
                    $t .= ($t === '' ? '' : ' ') . $p[2]; $ant = $q; $x1 = $p[1];
                }
                if ($ant !== null && isset($w[$ant + 1]) && $w[$ant + 1][0] < $w[$ant][1] - .2 * $w[$ant][3]) $encima++;
                // Pegado al nombre sigue algo con números: una letra mal leída («ESTEB4N»)
                if ($ant !== null && $lado > 0 && isset($w[$ant + 1]) && $w[$ant + 1][4] === 'N' && !self::hueco($w[$ant], $w[$ant + 1]) && !array_filter($topes, static fn($x) => abs($w[$ant + 1][0] - $x) < 1.)) $pegado++;
                if ($ant !== null && $lado < 0 && ($q = $corre[$k][0] - 1) >= 0 && $w[$q][4] === 'N' && !self::hueco($w[$q], $w[$q + 1]) && !ctype_digit(rtrim($w[$q][2], '.)-'))) $pegado++;
                $nom[$k] = [(string)preg_replace('~^[\s,;:.\-/]+|[\s,;:\-/]+$|(?<!\p{L})\.+$~u', '', (string)preg_replace('~\s+~u', ' ', $t)), $x1];
            }
            $con = count(array_filter($ks, static fn($k) => $nom[$k][0] !== ''));
            if (!$con) { foreach ($ks as $k) unset($nom[$k]); continue; }                       // un número suelto (una autorización, un folio): no es la columna de los NSS
            // Arriba de la columna tiene que decir NOMBRE: si no, lo que está junto al NSS puede ser el puesto o la obra
            $x1 = max(array_map(static fn($k) => $nom[$k][1], $ks)); $ti = false; $v = []; foreach ($ks as $k) if (!isset($v[$A[$k][0]])) { $v[$A[$k][0]] = true; foreach (self::encabezados($H, $A[$k])[0] as $n) if ($n[0] > $xn - 30 && $n[0] < $x1) { $ti = true; break 2; } }
            if (!$ti) { $sin[] = $ks; continue; }
            $hayT = true; $a = self::encabezados($H, $A[$ks[0]])[0]; $aparte = false; foreach ($a as $i => $n1) foreach ($a as $j => $n2) if ($j > $i && $n1[1] !== null && $n1[1] <= $n2[0] + .5 && ($n1[2] === 'A' || $n2[2] === 'A') && $n1[2] !== $n2[2]) $aparte = true; if ($aparte) $mal[] = 'Los apellidos y el nombre vienen en columnas separadas.';
            foreach ($ks as $k) if (!$A[$k][5]) { $mal[] = 'Hay un número de seguridad social que no es válido (' . $A[$k][4] . ').'; break; }
            if ($con < count($ks)) $mal[] = 'Hay un número de seguridad social sin su nombre junto.'; elseif ($fuera) $mal[] = 'Hay un nombre fuera de su columna.';
            if (self::colgados($H, $A, $ks, $xn, $topes ? min($topes) : max(array_map(static fn($k) => $nom[$k][1], $ks)) + 1)) $mal[] = 'Hay nombres partidos en dos renglones.';
        }
        // Sin ese título en ninguna, no es seguro. Si otra columna sí lo tiene, ésta no es la lista (una autorización, un folio): si fuera gente, el total no cuadraría
        if ($sin && !$hayT) $mal[] = 'Arriba de la lista no dice cuál es la columna del nombre.'; elseif ($sin) foreach ($sin as $ks) foreach ($ks as $k) unset($nom[$k]);
        if ($encima) $mal[] = 'Hay textos encimados en los nombres.';
        if ($pegado) $mal[] = 'Hay números pegados a los nombres.';

        // Una letra sin traducir entre la primera y la última persona de la hoja (arriba o abajo no estorba: lo que importa se comprueba)
        foreach ($H as $h => $rs) { $f = array_map(static fn($a) => $a[1], array_filter($A, static fn($a) => $a[0] === $h)); if ($f) for ($i = min($f), $z = min(count($rs) - 1, max($f) + 1); $i <= $z; $i++) if (str_contains($rs[$i]['t'], self::NADA)) { $mal[] = 'En la lista hay letras que por dentro no dicen cuáles son.'; break 2; } }

        // ── El RFC y la CURP de cada quien: en su renglón o en los de abajo, antes de la siguiente persona ──
        $ks = array_values(array_filter(array_keys($A), static fn($k) => isset($nom[$k]) && $A[$k][5])); $cod = self::codigos($H, $A, $ks, $C, $de); $P = []; $cu = $noCu = $mc = $cc = 0; $lm = max(array_map(static fn($k) => mb_strlen($nom[$k][0]), $ks) ?: [0]);
        foreach ($ks as $k) {
            [$no, $nss] = [$nom[$k][0], $A[$k][4]]; [$curp, $rfc, $dos] = $cod[$k]; $pa = preg_split('~[^\p{L}¥¤/#&?]+~u', $no, -1, PREG_SPLIT_NO_EMPTY);
            if ($dos) $mal[] = 'A una persona le tocan dos CURP: falta un renglón.';
            if (count($pa) < 2 || mb_strlen($no) > 70 || count($pa) > 10 || mb_strlen(implode('', $pa)) < 4) $mal[] = 'Hay un nombre que no parece completo (' . mb_substr($no, 0, 40) . ').';
            if (preg_match('~^(\S+ .{2,}) ?\1$~u', $no)) $mal[] = 'Hay un nombre escrito dos veces (' . mb_substr($no, 0, 40) . ').';
            if (preg_match('~\p{Lu}{2}\p{Ll}\p{Lu}|\p{Lu}\p{Ll}\p{Lu}{2}~u', $no)) $mal[] = 'Hay un nombre con letras revueltas (' . mb_substr($no, 0, 40) . ').';
            if ($curp !== '') { $cc++; if (!self::curpBien($curp)) $mc++; }
            if (($x = $curp !== '' ? $curp : $rfc) !== '') { if (self::cuadra($no, $x, mb_strlen($no) >= max(20, $lm - 1))) $cu++; else $noCu++; }
            if (!isset($P[$nss])) $P[$nss] = [$no, $nss, $curp];
            else { $a = self::clave($P[$nss][0]); $b = self::clave($no); if ($a !== $b && !str_starts_with($a, $b) && !str_starts_with($b, $a)) $mal[] = 'El mismo número de seguridad social viene con dos nombres distintos (' . $nss . ').'; if (strlen($b) > strlen($a)) $P[$nss][0] = $no; if ($P[$nss][2] === '') $P[$nss][2] = $curp; elseif ($curp !== '' && $curp !== $P[$nss][2]) $mal[] = 'La misma persona viene con dos CURP distintas (' . $nss . ').'; }
        }
        if ($noCu > max($cu + $noCu > 3 ? 1 : 0, .1 * ($cu + $noCu))) $mal[] = 'El RFC o la CURP no son de los nombres junto a los que se leyeron.';
        if ($mc > max($cc > 5 ? 1 : 0, .1 * $cc)) $mal[] = 'Las CURP no cuadran con su dígito verificador.';
        // La misma palabra al final de muchos nombres: se les pegó otra columna
        if (count($P) > 9) { $u = array_count_values(array_map(static fn($p) => (string)preg_replace('~^.*\s~u', '', $p[0]), $P)); if (max($u) > max(4, .2 * count($P))) $mal[] = 'A los nombres se les pegó otra columna.'; }

        // ── Las letras de cada persona salen de las mismas fuentes que las de las demás: una fuente sólo para ella puede dibujar otra cosa ──
        $ku = array_filter($ks, static fn($k) => $paginas[$A[$k][0]]['imagen'] < .5); $de1 = $ho = []; foreach ($ku as $k) { $ho[$A[$k][0]][$A[$k][4]] = true; foreach ($H[$A[$k][0]][$A[$k][1]]['fu'] as $f => $x) if ($x > 3) { $de1[$f][-1][$A[$k][4]] = true; $de1[$f][$A[$k][0]][$A[$k][4]] = true; } }
        if (count($ku) > 2) foreach ($de1 as $l) foreach ($l as $h => $x) if ($h < 0 ? count($x) === 1 : count($x) <= .2 * count($ho[$h])) { $mal[] = self::OTRA_LETRA; break 2; }
        foreach ($ku as $k) if ($H[$A[$k][0]][$A[$k][1]]['im'] > 0) { $mal[] = self::SOBRE_IMAGEN; break; }      // no se sabe si se distinguen
        // ── ¿Son todos? Lo dice el propio documento ──
        [$ev, $per] = self::totales($H); foreach ($ks as $k) $ev[] = [$A[$k][0], $A[$k][1], $A[$k][4], true]; usort($ev, static fn($a, $b) => [$a[0], $a[1], isset($b[3])] <=> [$b[0], $b[1], isset($a[3])]);
        $act = $sec = $sue = []; foreach ($ev as $e) { if (isset($e[3])) $act[$e[2]] = true; elseif ($act) { $sec[] = [count($act), $e[2], $act]; $act = []; } else $sue[] = $e[2]; }
        if ($act && !$sec && count(array_unique($sue)) === 1) { $sec[] = [count($act), $sue[0], $act]; $act = $sue = []; }
        if (!$sec) $mal[] = 'No dice cuántas personas son: no hay con qué comprobar que está completa.'; elseif ($act) $mal[] = 'Después del total siguen viniendo personas.';
        $su = array_sum(array_column($sec, 1)); foreach ($sec as [$l, $d]) if ($l !== $d) $mal[] = "El documento dice que son $d y se leyeron $l."; foreach ($sue as $d) if ($d !== $su && $d !== count($P) && !in_array($d, array_column($sec, 1), true)) $mal[] = "Trae otro total distinto ($d).";
        foreach ($sec as $i => $a) foreach (array_slice($sec, 0, $i) as $b) if (($k = count(array_intersect_key($a[2], $b[2]))) > .5 * min($a[0], $b[0]) && ($k < $a[0] || $k < $b[0])) { $mal[] = 'Trae dos listas parecidas pero no iguales.'; break 2; }
        if (count($per) > 1) $mal[] = 'Trae más de un mes (' . implode(', ', array_slice($per, 0, 3)) . ').';
        $r['total'] = $sec ? ($su > count($P) && array_column($sec, 0) === array_column($sec, 1) ? count($P) : $su) : null; $r['personas'] = array_values($P);
        // El encabezado: lo de arriba de la primera persona, en su hoja
        $a = $A[$ks[0] ?? 0]; $r['encabezado'] = mb_substr(implode("\n", array_map(static fn($f) => str_replace("\t", '  ', $f['t']), array_slice($H[$a[0]], 0, $a[1]))), 0, 2500);
        // Cada empresa con su gente: el RFC que dice arriba de la persona (si no lo dice, el de la anterior; el del banco, en la del pago, no cuenta, ni el de una persona de la lista). [RFC => [encabezado, personas]]
        $u = ''; $v = $suyo = []; foreach ($cod as $c) foreach ([$c[0], $c[1]] as $x) if ($x !== '') $suyo[substr($x, 0, 10)] = true;
        usort($ks, static fn($a, $b) => [$A[$a][0], $A[$a][1]] <=> [$A[$b][0], $A[$b][1]]);
        foreach ($ks as $k) {
            [$h, $f] = $A[$k]; $n = $A[$k][4]; $i = $v[$h] ?? 0;
            if ($f > $i || !$i) {      // lo que dice arriba de esta persona, desde la anterior: a media hoja puede empezar otra empresa
                $t = implode("\n", array_map(static fn($x) => str_replace("\t", '  ', $x['t']), array_slice($H[$h], $i, max(0, $f - $i)))); $T = mb_strtoupper($t);
                if (preg_match_all('~\bR\.?F\.?C\.?(?: DEL PATRON)?\s*:\s*([A-ZÑ&]{3,4})[- ]?(\d{6})[- ]?([A-Z0-9]{3})(?![A-Z0-9])~u', $T, $m, PREG_SET_ORDER)) foreach ($i ? array_reverse($m) : $m as $q) if (!isset($suyo[$q[1] . $q[2]]) && (!$i || mb_strlen($q[1]) === 3 || preg_match('~REGISTRO PATRONAL|RAZ[OÓ]N SOCIAL~u', $T))) { $u = $q[1] . $q[2] . $q[3]; break; }
                $r['empresas'][$u]['encabezado'] ??= mb_substr($t, 0, 2500);
            }
            $v[$h] = max($i, $f + 1); $r['empresas'][$u]['personas'][$n] = $P[$n];
        }
        if (count($r['empresas'] ?? []) > 1 && isset($r['empresas'][''])) { $x = $r['empresas']['']; unset($r['empresas']['']); $k = array_key_first($r['empresas']); $r['empresas'][$k]['personas'] = $x['personas'] + $r['empresas'][$k]['personas']; }      // las primeras hojas no lo decían: son de la que dice la siguiente
        return $r;
    }
    private static function empiezaNss(array $A, array $por, int $h, int $f, int $q): bool { foreach ($por[$h . '|' . $f] ?? [] as $k) if ($A[$k][2] === $q) return true; return false; }

    /** Los títulos de arriba de la lista: [[[x de NOMBRE («N O M B R E»), x del título que le sigue]…], x del título del NSS] */
    private static function encabezados(array $H, array $a): array {
        for ($f = $a[1] - 1; $f >= max(0, $a[1] - 9); $f--) {
            $r = $H[$a[0]][$f]; $t = self::clave($r['t']); $de = array_map(static fn($d) => strlen(self::clave(substr($r['t'], 0, $d))), $r['de']); $en = static function (int $p) use ($de): int { $k = 0; foreach ($de as $i => $d) if ($d <= $p) $k = $i; return $k; };
            if (!preg_match_all('~(?<![A-Z])(?:N ?O ?M ?B ?R ?E(?: ?S)?|APELLIDOS?|TRABAJADOR|ASEGURADO)(?![A-Z])(?!\s*,?\s*(?:O RAZON|DENOMINACION|COMERCIAL|(?:DE LA|DEL) (?:EMPRESA|PATRON|OBRA)))~', $t, $m, PREG_OFFSET_CAPTURE)) continue;
            $n = []; $s = preg_match('~SEG(?:URIDAD|\.)? ?SOC|(?<![A-Z])N\.? ?S\.? ?S\.?(?![A-Z])|(?<![A-Z])IMSS|AFILIACION~', $t, $q, PREG_OFFSET_CAPTURE) ? $r['w'][$en($q[0][1])][0] : null; $w = $r['w'];
            foreach ($m[0] as [$x, $p]) { $k = $en($p); $z = null; for ($i = $en($p + strlen($x) - 1) + 1; isset($w[$i]); $i++) if (self::hueco($w[$i - 1], $w[$i]) || preg_match('~^(R\.?F\.?C|CURP|CLAVE|N\.?S\.?S|NO\.)~', self::clave($w[$i][2]))) { $z = $w[$i][0]; break; } $n[] = [$w[$k][0], $z, str_starts_with($x, 'APE') ? 'A' : 'N']; }
            return [$n, $s];
        }
        return [[], null];
    }
    private static function ladoPorTitulo(array $H, array $A): int {
        [$n, $s] = self::encabezados($H, $A[0]); if (!$n) return 0;
        $x = $s ?? $A[0][6]; return $n[0][0] > $x + 5 ? 1 : ($n[0][0] < $x - 5 ? -1 : 0);
    }
    /** Dónde empiezan los títulos a la derecha de NOMBRE: ahí empieza la siguiente columna */
    private static function titulos(array $H, array $A, array $ks): array {
        $x = []; foreach (array_slice($ks, 0, 1) as $k) foreach (self::encabezados($H, $A[$k])[0] as $n) if ($n[1] !== null && $n[0] >= $A[$k][6] - 5) $x[] = $n[1];
        return $x;
    }
    /** ¿Hay pedazos de nombre en un renglón sin NSS, dentro de la columna de los nombres? */
    private static function colgados(array $H, array $A, array $ks, float $x0, float $x1): bool {
        $por = []; foreach ($ks as $k) $por[$A[$k][0]][] = $A[$k][1];
        foreach ($por as $h => $fs) {
            $fs = array_flip($fs); $a = min(array_keys($fs)); $z = max(array_keys($fs)); $n = count($H[$h]);
            for ($f = max(0, $a - 1); $f <= min($n - 1, $z + 1); $f++) {
                if (isset($fs[$f])) continue; $r = $H[$h][$f]; $ref = $H[$h][$f < $a ? $a : $z]; if (($f < $a || $f > $z) && abs($r['y'] - $ref['y']) > 1.8 * $ref['tam']) continue;
                $t = self::clave($r['t']); if (preg_match('~N ?O ?M ?B ?R ?E|TOTAL|SUBTOTAL|\bHOJA\b|\bPAGINA\b~', $t)) continue;
                $num = 0; $l = $ini = []; foreach ($r['w'] as $w) { if ($w[4] === 'N' || $w[4] === 'C') $num++; elseif ($w[4] === 'L' && $w[0] >= $x0 - 1.5 && $w[0] < $x1 && mb_strlen($w[2]) > 1) { $l[] = $w[2]; if ($w[0] < $x0 + 2) $ini[] = $w[2]; } }
                if (($ini || ($l && !$num)) && !preg_match('~^(BAJA|ALTA|REINGRESO|MOD|MODIFICACION|INCAPACIDAD|AUSENTISMO|INFONAVIT|CREDITO|VIVIENDA|AMORTIZACION|DESCUENTO|SUSPENSION|REINICIO|INICIO|SALARIO|LICENCIA|FECHA|TIPO)\b~', self::clave(($ini ?: $l)[0]))) return true;
            }
        }
        return false;
    }
    /** El RFC y la CURP de cada persona. [k => [curp, rfc, ¿le tocan dos distintas?]] */
    private static function codigos(array $H, array $A, array $ks, array $C, callable $de): array {
        $o = []; $por = []; $cx = []; foreach ($C as $c => $q) $cx[$c] = $A[$q[0]][6]; asort($cx); $or = array_keys($cx);
        foreach ($ks as $k) $por[$de($A[$k][6])][] = $k;
        foreach ($por as $c => $q) {
            $i = array_search($c, $or, true); $x0 = $i ? $cx[$c] - 6 : -INF; $x1 = isset($or[$i + 1]) && isset($por[$or[$i + 1]]) ? $cx[$or[$i + 1]] - 6 : INF;
            foreach ($q as $n => $k) {
                [$h, $f] = $A[$k]; $s = $q[$n + 1] ?? null; $cu = $rf = []; $van = 0;
                for ($a = $h, $b = $f; $van < 12; $van++) {
                    if ($s !== null && $a === $A[$s][0] && $b === $A[$s][1]) break;
                    $t = ''; foreach ($H[$a][$b]['w'] ?? [] as $w) if ($w[0] >= $x0 && $w[0] < $x1) $t .= ' ' . $w[2]; $t = mb_strtoupper($t);
                    if ($van && preg_match('~TOTAL|REGISTRO PATRONAL|SEGURIDAD SOCIAL|RAZ[OÓ]N SOCIAL~u', $t) && $a === $h) break;
                    if (preg_match_all(self::CURP, $t, $m)) $cu += array_flip($m[0]); if (preg_match_all(self::RFC, $t, $m)) foreach ($m[0] as $x) $rf[strtr($x, [' ' => '', '-' => ''])] = true;
                    if ($cu || (!$cu && $rf && $van)) break;
                    if (++$b >= count($H[$a])) { if ($s === null || $A[$s][0] !== $a + 1 || !isset($H[$a + 1])) break; $a++; $b = 0; for ($z = 0; $z < min($A[$s][1], 14); $z++) if (preg_match('~N ?O ?M ?B ?R ?E\b|SEGURIDAD SOCIAL~', self::clave($H[$a][$z]['t']))) $b = $z + 1; }
                }
                $o[$k] = [(string)(array_key_first($cu) ?? ''), (string)(array_key_first($rf) ?? ''), count($cu) > 1];
            }
        }
        return $o;
    }
    /** ¿Las iniciales del RFC o de la CURP son de este nombre? (apellido, apellido, nombre; la Ñ va como X). $cortado: es de los más largos y le puede faltar el nombre de pila */
    private static function cuadra(string $nom, string $c, bool $cortado = false): bool {
        $i = []; foreach (preg_split('~[^\p{L}¥¤/#&?]+~u', mb_strtoupper($nom), -1, PREG_SPLIT_NO_EMPTY) as $w) { $x = mb_substr($w, 0, 1); $i[self::clave($x)] = true; if (in_array($x, ['Ñ', '/', '#', '&', '¥', '¤', '?'], true)) $i['X'] = $i['N'] = true; if (preg_match('~[/#&]~', $w)) foreach (preg_split('~[/#&]~', $w) as $z) if ($z !== '') $i[self::clave(mb_substr($z, 0, 1))] = true; }
        $c = self::clave(mb_substr($c, 0, 4)); return isset($i[$c[0]]) && ($c[2] === 'X' || isset($i[$c[2]])) && ($cortado || isset($i[$c[3]]) || $c[3] === 'X');
    }
    /** Los «Total de Cotizantes: 300» del documento, en su lugar [[hoja, renglón, cuántos]…], y los meses que dice */
    private static function totales(array $H): array {
        $ev = []; $per = [];
        foreach ($H as $h => $rs) foreach ($rs as $f => $r) {
            $t = self::clave($r['t']);
            if (preg_match('~PERIODO(?: DE PROCESO)?\s*:?\s*([A-Z]{3,10}[ /-]+(?:DE )?20\d\d|\d{1,2}[/-]20\d\d)~', $t, $m)) { $x = preg_split('~[^A-Z0-9]+~', str_replace(' DE ', ' ', $m[1])); $me = ctype_digit($x[0]) ? (int)$x[0] : (int)(strpos('ENEFEBMARABRMAYJUNJULAGOSEPOCTNOVDIC', substr($x[0], 0, 3)) / 3) + 1; $per[end($x) . '-' . sprintf('%02d', $me)] = true; }
            if (!preg_match('~(?:(?:TOTAL|NUMERO|NUM\.?|NO\.?|CANTIDAD)(?: GENERAL)?(?: DE)?(?: LOS)? (?:COTIZANTES|TRABAJADORES|ASEGURADOS)|(?<![A-Z] )(?<![A-Z])COTIZANTES(?= ?:))(?: COTIZANTES| COTIZADOS)?~', $t, $m, PREG_OFFSET_CAPTURE)) continue;
            $res = substr($t, $m[0][1] + strlen($m[0][0]));
            if (preg_match('~^\s*[:.=]*\s*(\d{1,3}(?:,\d{3})+|\d{1,6})(?![\d.,]*\d)~', $res, $q)) { $ev[] = [$h, $f, (int)str_replace(',', '', $q[1])]; continue; }
            if (!preg_match('~^\s*[:.=]*\s*(\t|$)~', $res)) continue;
            // El número va abajo de su título
            $i = 0; foreach ($r['de'] as $k => $d) if (strlen(self::clave(substr($r['t'], 0, $d))) <= $m[0][1]) $i = $k; $a = $r['w'][$i][0]; $b = $a; for ($k = $i; isset($r['w'][$k]) && ($k === $i || !self::hueco($r['w'][$k - 1], $r['w'][$k])); $k++) $b = $r['w'][$k][1];
            foreach ($rs[$f + 1]['w'] ?? [] as $w) if ($w[1] > $a - 5 && $w[0] < $b + 5 && preg_match('~^\d{1,3}(,\d{3})*$|^\d{1,6}$~', $w[2])) { $ev[] = [$h, $f + 1, (int)str_replace(',', '', $w[2])]; break; }
        }
        return [$ev, array_map('strval', array_keys($per))];
    }
}
