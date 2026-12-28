<?php
/*
 * Los CARNETS DE INGRESO en PDF, en el servidor (para mandarlos por correo: api/Correo.php, cuidado 43). EL MISMO dibujo de
 * carnets.html (cuidado 41), medida por medida: 4.8 × 7.96 cm, 12 por hoja carta pegados (un corte separa dos), frente y reverso a doble
 * cara volteando por el borde largo, la banda azul, la franja de tres colores, el QR de 3.3 cm, las marcas y las líneas de corte
 * punteadas, las crucecitas y la regla de 5 cm. Si carnets.html cambia, cambiar también aquí (la prueba
 * tests/referencia/pantalla/carnets_pdf_pantalla_test.js compara los dos: la página impresa por el navegador contra este PDF).
 *
 * Se dibuja con mPDF directo (no con su HTML): cada texto, rectángulo y QR en su lugar, en mm. Las letras son las de la página
 * (Inter y JetBrains Mono, licencia SIL OFL: api/lib/fuentes/LEEME.txt), en TTF; la línea base de cada renglón se pone como la pone
 * Chromium (medido: la ascendente y la descendente redondeadas a pixeles enteros y la mitad del interlineado hacia abajo: base()).
 * Cada carnet se recorta a su caja (como overflow:hidden). Sin el ajuste fino de letras (kerning) del navegador: un texto puede quedar
 * unas décimas de mm más ancho.
 */
final class CarnetsPdf {
    // Las medidas de carnets.html (mm)
    private const W = 48.0, H = 79.6, B = 2.0, PW = 215.9, PH = 279.4, COLS = 4, FILAS = 3;
    private const BANDA_Y = 13.0, BANDA_H = 4.9, FRANJA_H = 2.2;
    private const RAYA = 1.4, HUECO = 0.9;
    // Colores
    private const AZUL = [6, 64, 124], AZUL2 = [13, 113, 175], VERDE = [15, 149, 102], TINTA = [11, 37, 69], SEP = [211, 219, 230];
    private const GRIS = [94, 104, 120], TXT = [85, 85, 102], BORDE = [201, 213, 228], BLANCO85 = [219, 226, 235];
    // Las letras: ascendente y descendente (en em) como las usa el navegador (hhea)
    private const ASC = 1984 / 2048, DESC = 494 / 2048, ASC_MONO = 1.02, DESC_MONO = 0.30;
    private const MM_PT = 25.4 / 72, MM_PX = 25.4 / 96;

    private \Mpdf\Mpdf $m;
    private float $k;

    /** El archivo del PDF guardado para descargar (descargar.php?tipo=carnets) o null */
    public static function ruta(string $archivo): ?string {
        if (!preg_match('/^CARNETS_\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.pdf$/', $archivo)) return null;
        $abs = Tablero::carpetaReportes() . $archivo;
        return is_file($abs) ? $abs : null;
    }

    /**
     * Arma el PDF de los carnets ($gente: los de Personal::carnetsIngreso, cada uno con codigo, texto, nombre, empresa, n, d) en
     * hojas de 12; $porEmpresa: cada empresa empieza en una hoja nueva (como carnets.html). ['archivo', 'ruta', 'hojas', 'paginas',
     * 'bytes'] o ['error'].
     */
    public static function generar(array $gente, bool $porEmpresa): array {
        if (!$gente) return ['error' => 'No hay carnets que armar.'];
        if (!class_exists('Mpdf\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (!is_file($autoload)) return ['error' => 'No está instalado el generador de PDF.'];
            require_once $autoload;
        }
        if (function_exists('set_time_limit')) @set_time_limit(180);
        $dir = Tablero::carpetaReportes();
        foreach (glob($dir . 'CARNETS_*.pdf') ?: [] as $f) if (@filemtime($f) < time() - 86400) @unlink($f);
        try {
            $yo = new self();
            $hojas = self::enHojas($gente, $porEmpresa);
            foreach ($hojas as $i => $lote) $yo->hoja($lote, $i + 1, count($hojas));
            $archivo = 'CARNETS_' . date('Y-m-d', ControlAccesos::ahora()) . '_' . bin2hex(random_bytes(6)) . '.pdf';
            $yo->m->Output($dir . $archivo, 'F');
            return ['archivo' => $archivo, 'ruta' => $dir . $archivo, 'hojas' => count($hojas), 'paginas' => (int)$yo->m->page, 'bytes' => (int)@filesize($dir . $archivo)];
        } catch (\Throwable $e) {
            error_log('[carnets-pdf] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
            return ['error' => 'No se pudo armar el PDF de los carnets.'];
        }
    }

    private function __construct() {
        $fuentes = __DIR__ . '/lib/fuentes';
        $cfg = (new \Mpdf\Config\ConfigVariables())->getDefaults();
        $fd = (new \Mpdf\Config\FontVariables())->getDefaults();
        $this->m = new \Mpdf\Mpdf([
            'mode' => 'utf-8', 'format' => [self::PW, self::PH], 'orientation' => 'P',
            'margin_left' => 0, 'margin_right' => 0, 'margin_top' => 0, 'margin_bottom' => 0, 'margin_header' => 0, 'margin_footer' => 0,
            'tempDir' => Correo::tmpMpdf(),
            'fontDir' => array_merge($cfg['fontDir'], [$fuentes]),
            'fontdata' => $fd['fontdata'] + [
                'carnet4' => ['R' => 'Inter-400.ttf'], 'carnet6' => ['R' => 'Inter-600.ttf'], 'carnet7' => ['R' => 'Inter-700.ttf'],
                'carnet8' => ['R' => 'Inter-800.ttf'], 'carnetmono' => ['R' => 'JetBrainsMono-800.ttf'],
            ],
            'default_font' => 'carnet4',
        ]);
        $this->m->SetAutoPageBreak(false);
        $this->m->SetTitle('Carnets de ingreso' . Planta::enTitulo());
        $this->m->SetAuthor('AVBA Control de Accesos');
        $this->k = \Mpdf\Mpdf::SCALE;
    }

    /* ── Las hojas: de 12 en 12; por empresa, cada empresa empieza en una hoja nueva (enHojas de carnets.html) ── */
    private static function enHojas(array $gente, bool $porEmpresa): array {
        $hojas = []; $grupo = []; $clave = null;
        $cerrar = function () use (&$hojas, &$grupo) { foreach (array_chunk($grupo, self::COLS * self::FILAS) as $l) $hojas[] = $l; $grupo = []; };
        foreach ($gente as $p) {
            $k = $porEmpresa ? (string)$p['empresa'] : '';
            if ($clave !== null && $k !== $clave) $cerrar();
            $clave = $k; $grupo[] = $p;
        }
        $cerrar();
        return $hojas;
    }

    /* ── Dibujo de bajo nivel (mm, el origen arriba a la izquierda) ── */
    private function y(float $mm): float { return ($this->m->h - $mm) * $this->k; }
    private function rect(float $x, float $y, float $w, float $h, array $c): void {
        $this->m->_out(sprintf('q %.4F %.4F %.4F rg %.3F %.3F %.3F %.3F re f Q', $c[0] / 255, $c[1] / 255, $c[2] / 255,
                               $x * $this->k, $this->y($y + $h), $w * $this->k, $h * $this->k));
    }
    private function circulo(float $cx, float $cy, float $r, ?array $relleno, ?array $trazo = null, float $grueso = 0): void {
        $k = $this->k; $c = 0.5522847498 * $r;
        $p = fn($x, $y) => sprintf('%.3F %.3F', $x * $k, $this->y($y));
        $s = 'q ' . ($relleno ? sprintf('%.4F %.4F %.4F rg ', $relleno[0] / 255, $relleno[1] / 255, $relleno[2] / 255) : '')
           . ($trazo ? sprintf('%.4F %.4F %.4F RG %.3F w ', $trazo[0] / 255, $trazo[1] / 255, $trazo[2] / 255, $grueso * $k) : '')
           . $p($cx + $r, $cy) . ' m '
           . $p($cx + $r, $cy + $c) . ' ' . $p($cx + $c, $cy + $r) . ' ' . $p($cx, $cy + $r) . ' c '
           . $p($cx - $c, $cy + $r) . ' ' . $p($cx - $r, $cy + $c) . ' ' . $p($cx - $r, $cy) . ' c '
           . $p($cx - $r, $cy - $c) . ' ' . $p($cx - $c, $cy - $r) . ' ' . $p($cx, $cy - $r) . ' c '
           . $p($cx + $c, $cy - $r) . ' ' . $p($cx + $r, $cy - $c) . ' ' . $p($cx + $r, $cy) . ' c '
           . ($relleno && $trazo ? 'B' : ($relleno ? 'f' : 'S')) . ' Q';
        $this->m->_out($s);
    }
    private function rectRedondo(float $x, float $y, float $w, float $h, float $r, array $trazo, float $grueso): void {
        $k = $this->k; $c = 0.5522847498 * $r;
        $p = fn($a, $b) => sprintf('%.3F %.3F', $a * $k, $this->y($b));
        $this->m->_out('q ' . sprintf('%.4F %.4F %.4F RG %.3F w ', $trazo[0] / 255, $trazo[1] / 255, $trazo[2] / 255, $grueso * $k)
            . $p($x + $r, $y) . ' m ' . $p($x + $w - $r, $y) . ' l '
            . $p($x + $w - $r + $c, $y) . ' ' . $p($x + $w, $y + $r - $c) . ' ' . $p($x + $w, $y + $r) . ' c '
            . $p($x + $w, $y + $h - $r) . ' l '
            . $p($x + $w, $y + $h - $r + $c) . ' ' . $p($x + $w - $r + $c, $y + $h) . ' ' . $p($x + $w - $r, $y + $h) . ' c '
            . $p($x + $r, $y + $h) . ' l '
            . $p($x + $r - $c, $y + $h) . ' ' . $p($x, $y + $h - $r + $c) . ' ' . $p($x, $y + $h - $r) . ' c '
            . $p($x, $y + $r) . ' l '
            . $p($x, $y + $r - $c) . ' ' . $p($x + $r - $c, $y) . ' ' . $p($x + $r, $y) . ' c S Q');
    }
    /** Una raya punteada (de las de corte): del punto 1 al 2, con su fase (lo que ya se recorrió de la línea, en mm) */
    private function raya(float $x1, float $y1, float $x2, float $y2, array $c, float $grueso, float $fase): void {
        $k = $this->k;
        $this->m->_out(sprintf('q %.4F %.4F %.4F RG %.3F w [%.3F %.3F] %.3F d %.3F %.3F m %.3F %.3F l S Q', $c[0] / 255, $c[1] / 255, $c[2] / 255,
                               $grueso * $k, self::RAYA * $k, self::HUECO * $k, $fase * $k, $x1 * $k, $this->y($y1), $x2 * $k, $this->y($y2)));
    }
    /** El ancho de un texto (mm) con su espacio entre letras (pt: como letter-spacing, también después de la última) */
    private function ancho(string $t, string $fam, float $pt, float $ls = 0): float {
        $this->m->SetFont($fam, '', $pt);
        return $this->m->GetStringWidth($t) + mb_strlen($t) * $ls * self::MM_PT;
    }
    /** Un texto con su línea base en $base (mm). La letra se vuelve a escribir siempre (forcewrite): un recorte (q … Q) la regresa */
    private function texto(float $x, float $base, string $t, string $fam, float $pt, array $color, float $ls = 0): void {
        if ($t === '') return;
        $this->m->SetFont($fam, '', $pt, true, true);
        $this->m->SetTextColor($color[0], $color[1], $color[2]);
        $this->m->Text($x, $base, $t, [], 0, $ls != 0 ? sprintf('%.4F Tc ', $ls) : '');
    }
    /**
     * Dónde queda la línea base de un renglón de interlineado $lh (veces la letra; null: «normal») que empieza en $arriba (mm), como la
     * pone Chromium: la ascendente y la descendente de la letra redondeadas a pixeles enteros (96 por pulgada), lo que sobra (o falta)
     * del interlineado repartido con la mitad de arriba hacia abajo (floor) y, al imprimir, el renglón en un pixel entero de la hoja.
     * Medido en el navegador y en su PDF con cada estilo del carnet ($arriba: mm desde el borde de arriba de la hoja).
     */
    private static function base(float $arriba, float $pt, ?float $lh, bool $mono = false): float {
        $px = $pt * 96 / 72;
        [$a, $d] = $mono ? [self::ASC_MONO, self::DESC_MONO] : [self::ASC, self::DESC];
        $A = round($a * $px); $D = round($d * $px);
        $alto = $lh === null ? $A + $D : $lh * $px;
        // Al imprimir, el navegador pone cada renglón en un pixel entero de la hoja (medido en el PDF que imprime Chromium)
        return (round($arriba / self::MM_PX) + $A + floor(($alto - $A - $D) / 2)) * self::MM_PX;
    }
    /** El alto (mm) de un renglón «normal» (sin interlineado): la ascendente y la descendente redondeadas */
    private static function altoNormal(float $pt, bool $mono = false): float {
        $px = $pt * 96 / 72;
        [$a, $d] = $mono ? [self::ASC_MONO, self::DESC_MONO] : [self::ASC, self::DESC];
        return (round($a * $px) + round($d * $px)) * self::MM_PX;
    }
    /** Recorta lo que se dibuje hasta fin() al rectángulo (como overflow:hidden de cada carnet) */
    private function recorte(float $x, float $y, float $w, float $h): void {
        $this->m->_out(sprintf('q %.3F %.3F %.3F %.3F re W n', $x * $this->k, $this->y($y + $h), $w * $this->k, $h * $this->k));
    }
    private function fin(): void { $this->m->_out('Q'); }
    /** Renglones de un texto en un ancho (por palabras, como el navegador): [renglones] */
    private function partir(string $t, string $fam, float $pt, float $ls, float $ancho): array {
        $palabras = preg_split('/\s+/u', trim($t), -1, PREG_SPLIT_NO_EMPTY);
        $rs = []; $r = '';
        foreach ($palabras as $p) {
            $prueba = $r === '' ? $p : $r . ' ' . $p;
            if ($r !== '' && $this->ancho($prueba, $fam, $pt, $ls) > $ancho + 0.05) { $rs[] = $r; $r = $p; }
            else $r = $prueba;
        }
        if ($r !== '') $rs[] = $r;
        return $rs;
    }

    /* ── Una hoja: el frente y el reverso ── */
    private function hoja(array $lote, int $n, int $total): void {
        $X0 = (self::PW - self::COLS * self::W) / 2; $Y0 = (self::PH - self::FILAS * self::H) / 2;
        $ocupada = [];
        foreach ($lote as $j => $p) $ocupada[intdiv($j, self::COLS) . ',' . ($j % self::COLS)] = $p;
        $emp = count(array_unique(array_map(fn($p) => (string)$p['empresa'], $lote))) === 1 ? (string)$lote[0]['empresa'] : '';
        $de = ($emp !== '' ? $emp . ' · ' : '') . 'Hoja ' . $n . ' de ' . $total . ' · ' . $lote[0]['texto'] . (count($lote) > 1 ? ' a ' . $lote[count($lote) - 1]['texto'] : '');

        // Frente
        $this->m->AddPage();
        $this->bandas($ocupada, false, $X0, $Y0);
        foreach ($lote as $j => $p) {
            $c = $j % self::COLS; $r = intdiv($j, self::COLS); $s = $this->sangrado($ocupada, $r, $c, false);
            $x = $X0 + $c * self::W; $y = $Y0 + $r * self::H;
            $this->recorte($x - $s['l'], $y - $s['t'], self::W + $s['l'] + $s['r'], self::H + $s['t'] + $s['b']);
            $this->frente($p, $x, $y, $s);
            $this->fin();
        }
        $this->lineasCorte($ocupada, $X0, $Y0);
        $this->marcas($ocupada, $X0, $Y0);
        $this->crucecitas($X0);
        $this->regla();
        $this->pie(self::PH - 9, 'FRENTE', ' · ' . $de . ' · Corta por las líneas punteadas · Imprimir al 100 %, a doble cara, volteando por el borde largo');

        // Reverso: al voltear por el borde largo, la columna se invierte
        $this->m->AddPage();
        $this->bandas($ocupada, true, $X0, $Y0);
        foreach ($lote as $j => $p) {
            $c = $j % self::COLS; $r = intdiv($j, self::COLS); $ce = self::COLS - 1 - $c; $s = $this->sangrado($ocupada, $r, $ce, true);
            $x = $X0 + $ce * self::W; $y = $Y0 + $r * self::H;
            $this->recorte($x - $s['l'], $y - $s['t'], self::W + $s['l'] + $s['r'], self::H + $s['t'] + $s['b']);
            $this->reverso($p, $x, $y, $s);
            $this->fin();
        }
        $this->crucecitas($X0);
        $this->pie(6.4, 'REVERSO', ' · ' . $de . ' · Va detrás del frente: contra la luz, las crucecitas coinciden');
    }
    /** El sangrado de un carnet en (r, c): sólo hacia donde no tiene vecino (espejo: la columna del reverso) */
    private function sangrado(array $ocupada, int $r, int $c, bool $espejo): array {
        $hay = fn($rr, $cc) => isset($ocupada[$rr . ',' . ($espejo ? self::COLS - 1 - $cc : $cc)]);
        return ['l' => $hay($r, $c - 1) ? 0 : self::B, 'r' => $hay($r, $c + 1) ? 0 : self::B, 't' => $hay($r - 1, $c) ? 0 : self::B, 'b' => $hay($r + 1, $c) ? 0 : self::B];
    }
    /** La banda azul de cada renglón, de una pieza */
    private function bandas(array $ocupada, bool $rev, float $X0, float $Y0): void {
        for ($r = 0; $r < self::FILAS; $r++) {
            $cols = [];
            for ($c = 0; $c < self::COLS; $c++) if (isset($ocupada[$r . ',' . $c])) $cols[] = $rev ? self::COLS - 1 - $c : $c;
            if (!$cols) continue;
            $c0 = min($cols); $c1 = max($cols); $y = $Y0 + $r * self::H; $arriba = $rev && $r === 0 ? self::B : 0;
            $top = $rev ? $y - $arriba : $y + self::BANDA_Y; $alto = $rev ? 6.4 + $arriba : self::BANDA_H;
            $this->rect($X0 + $c0 * self::W - self::B, $top, ($c1 - $c0 + 1) * self::W + 2 * self::B, $alto, self::AZUL);
        }
    }
    /** La franja de abajo (tres colores, un tercio cada uno), con su sangrado */
    private function franja(float $x, float $y, array $s): void {
        $t = self::W / 3; $top = $y + self::H - self::FRANJA_H; $h = self::FRANJA_H + $s['b'];
        $this->rect($x - $s['l'], $top, $s['l'] + $t, $h, self::AZUL);
        $this->rect($x + $t, $top, $t, $h, self::AZUL2);
        $this->rect($x + 2 * $t, $top, $t + $s['r'], $h, self::VERDE);
    }
    /** El letrero de la banda: «CARNET DE INGRESO» a la izquierda y la planta a la derecha, centrados en su alto */
    private function letreroBanda(float $x, float $arriba, float $alto): void {
        $pt = 5.0; $ls = 0.1 * $pt; $fs = $pt * self::MM_PT;
        $base = self::base($arriba + ($alto - $fs) / 2, $pt, 1.0);
        $this->texto($x + 2.5, $base, 'CARNET DE INGRESO', 'carnet8', $pt, [255, 255, 255], $ls);
        $planta = 'PLANTA ' . mb_strtoupper(Planta::nombre(), 'UTF-8');
        $this->texto($x + self::W - 2.5 - $this->ancho($planta, 'carnet6', $pt, $ls), $base, $planta, 'carnet6', $pt, self::BLANCO85, $ls);
    }

    private function frente(array $p, float $x, float $y, array $s): void {
        $this->franja($x, $y, $s);
        // Los logos: AVBA (9.4 mm de alto), la rayita y Quantum (en 19.8 × 8.6), centrados en los 13 mm de arriba
        $avba = realpath(__DIR__ . '/../assets/logos/avba.png'); $qu = realpath(__DIR__ . '/../assets/logos/quantum.svg');
        $wa = 9.4 * 440 / 321; $total = $wa + 2.9 + 0.22 + 2.9 + 19.8; $lx = $x + 2.6 + (self::W - 5.2 - $total) / 2;
        if ($avba) $this->m->Image($avba, $lx, $y + (13 - 9.4) / 2, $wa, 9.4, 'png', '', true, false);
        $this->rect($lx + $wa + 2.9, $y + (13 - 7.6) / 2, 0.22, 7.6, self::SEP);
        $hq = 19.8 * 366.75 / 1164.49;
        if ($qu) $this->m->Image($qu, $lx + $wa + 2.9 + 0.22 + 2.9, $y + 2.2 + (8.6 - $hq) / 2, 19.8, $hq, 'svg', '', true, false);
        $this->letreroBanda($x, $y + self::BANDA_Y, self::BANDA_H);
        // El nombre: hasta que quepa en su caja (43.4 × 8.2 mm), de 9.2 a 6.6 pt (ajustar() de carnets.html)
        $ancho = self::W - 4.6; $alto = 8.2; $nombre = (string)$p['nombre'];
        for ($pt = 9.2; ; $pt = round($pt - 0.2, 1)) {
            $ls = -0.005 * $pt; $rs = $this->partir($nombre, 'carnet8', $pt, $ls, $ancho);
            $lh = 1.08 * $pt * self::MM_PT; $cabe = count($rs) * $lh / self::MM_PX < round($alto / self::MM_PX) + 0.5;
            foreach ($rs as $r) if ($this->ancho($r, 'carnet8', $pt, $ls) > (round($ancho / self::MM_PX) + 0.5) * self::MM_PX) $cabe = false;
            if ($cabe || $pt <= 6.6) break;
        }
        $arriba = $y + 18.9 + ($alto - count($rs) * $lh) / 2;
        foreach ($rs as $i => $r) {
            $this->texto($x + 2.3 + ($ancho - $this->ancho($r, 'carnet8', $pt, $ls)) / 2, self::base($arriba + $i * $lh, $pt, 1.08), $r, 'carnet8', $pt, self::TINTA, $ls);
        }
        // La empresa: un renglón de 6 a 4.8 pt; si ni así cabe, dos renglones desde 5.6 pt (hasta 4.4 pt, en 4.7 mm)
        $emp = (string)$p['empresa'];
        for ($pe = 6.0; $pe > 4.8 && $this->ancho($emp, 'carnet7', $pe, 0.05 * $pe) > $ancho + 0.13; $pe = round($pe - 0.2, 1));
        if ($this->ancho($emp, 'carnet7', $pe, 0.05 * $pe) <= $ancho + 0.13) {
            $this->texto($x + 2.3 + ($ancho - $this->ancho($emp, 'carnet7', $pe, 0.05 * $pe)) / 2, self::base($y + 27.6, $pe, 1.2), $emp, 'carnet7', $pe, self::AZUL2, 0.05 * $pe);
        } else {
            for ($pe = 5.6; ; $pe = round($pe - 0.2, 1)) {
                $rs = $this->partir($emp, 'carnet7', $pe, 0.05 * $pe, $ancho);
                if (round(count($rs) * 1.12 * $pe * self::MM_PT / self::MM_PX) <= 4.7 / self::MM_PX || $pe <= 4.4) break;
            }
            foreach ($rs as $i => $r) {
                $w = $this->ancho($r, 'carnet7', $pe, 0.05 * $pe);   // un renglón que no cabe empieza a la izquierda (text-align del navegador)
                $this->texto($x + 2.3 + max(0.0, ($ancho - $w) / 2), self::base($y + 27.6 + $i * 1.12 * $pe * self::MM_PT, $pe, 1.12),
                             $r, 'carnet7', $pe, self::AZUL2, 0.05 * $pe);
            }
        }
        // El QR (3.3 cm) y el número
        $this->qr((string)$p['d'], (int)$p['n'], $x + (self::W - 33) / 2, $y + 32.8, 33.0);
        $num = (string)$p['texto'];
        $this->texto($x + (self::W - $this->ancho($num, 'carnetmono', 12.8, 0.03 * 12.8)) / 2, self::base($y + 68.4, 12.8, 1.1, true), $num, 'carnetmono', 12.8, self::AZUL, 0.03 * 12.8);
    }
    /** El QR: el camino de Personal::caminoQr («M{x} {y}h{n}v1H{x}z» por cada tramo) en un cuadro de $lado mm */
    private function qr(string $d, int $n, float $x, float $y, float $lado): void {
        if ($n <= 0) return;
        $u = $lado / $n; $k = $this->k; $s = 'q 0 g ';
        if (preg_match_all('/M(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)h(\d+(?:\.\d+)?)v(\d+(?:\.\d+)?)H/', $d, $mm, PREG_SET_ORDER)) {
            foreach ($mm as $t) {
                $s .= sprintf('%.3F %.3F %.3F %.3F re ', ($x + (float)$t[1] * $u) * $k, $this->y($y + ((float)$t[2] + (float)$t[4]) * $u), (float)$t[3] * $u * $k, (float)$t[4] * $u * $k);
            }
        }
        $this->m->_out($s . 'f Q');
    }

    private function reverso(array $p, float $x, float $y, array $s): void {
        $this->franja($x, $y, $s);
        $this->letreroBanda($x, $y, 6.4);
        // Las reglas (viñeta verde y lo importante en negritas)
        $reglas = [
            [['Es ', 'carnet4'], ['personal e intransferible', 'carnet7'], ['.', 'carnet4']],
            [['Pórtalo ', 'carnet4'], ['a la vista', 'carnet7'], [' en todo momento dentro de la planta.', 'carnet4']],
            [['Muestra el ', 'carnet4'], ['código QR', 'carnet7'], [' en la caseta al ', 'carnet4'], ['entrar y al salir', 'carnet7'], ['.', 'carnet4']],
            [['Si lo pierdes, avisa de inmediato a tu supervisor.', 'carnet4']],
        ];
        $pt = 6.0; $lh = 1.32 * $pt * self::MM_PT; $arriba = $y + 10.4; $izq = $x + 3.8; $ancho = self::W - 3.8 - 3.6 - 3.1;
        foreach ($reglas as $runs) {
            $this->circulo($izq + 0.675, $arriba + 1 + 0.675, 0.675, self::VERDE);
            $rs = $this->partirRuns($runs, $pt, $ancho);
            foreach ($rs as $i => $renglon) {
                $cx = $izq + 3.1; $base = self::base($arriba + $i * $lh, $pt, 1.32);
                foreach ($renglon as [$t, $fam]) { $this->texto($cx, $base, $t, $fam, $pt, self::TINTA); $cx += $this->ancho($t, $fam, $pt); }
            }
            $arriba += count($rs) * $lh + 2.3;
        }
        // «Si encuentras este carnet…», en su recuadro
        $pe = 5.6; $le = 1.3 * $pe * self::MM_PT; $ancho = 40.6 - 2 * (2.2 + 0.28);
        $rs = $this->partir('Si encuentras este carnet, entrégalo en la caseta de acceso.', 'carnet6', $pe, 0, $ancho);
        $alto = count($rs) * $le + 2 * 2 + 2 * 0.28;
        $this->rectRedondo($x + 3.8 + 0.14, $y + 45.5 + 0.14, 40.6 - 0.28, $alto - 0.28, 1.16, self::BORDE, 0.28);
        foreach ($rs as $i => $r) {
            $this->texto($x + 3.8 + 2.48 + ($ancho - $this->ancho($r, 'carnet6', $pe)) / 2, self::base($y + 45.5 + 2.28 + $i * $le, $pe, 1.3), $r, 'carnet6', $pe, self::AZUL);
        }
        // El pie: el logo de AVBA y el número
        $avba = realpath(__DIR__ . '/../assets/logos/avba.png');
        if ($avba) $this->m->Image($avba, $x + 3.8, $y + 67.0, 7.2 * 440 / 321, 7.2, 'png', '', true, false);
        $num = (string)$p['texto']; $pm = 8.2;
        $this->texto($x + self::W - 3.8 - $this->ancho($num, 'carnetmono', $pm), self::base($y + 67.0 + (7.2 - self::altoNormal($pm, true)) / 2, $pm, null, true), $num, 'carnetmono', $pm, self::AZUL);
    }
    /** Renglones de un texto con partes en negritas: cada renglón, una lista de [texto, letra] */
    private function partirRuns(array $runs, float $pt, float $ancho): array {
        // Las palabras (un «.» pegado a la palabra anterior es parte de ella) con la letra de cada pedazo
        $palabras = []; $actual = []; $espacio = false;
        foreach ($runs as [$t, $fam]) {
            foreach (preg_split('/( )/u', $t, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY) as $pz) {
                if ($pz === ' ') { if ($actual) { $palabras[] = $actual; $actual = []; } continue; }
                $actual[] = [$pz, $fam];
            }
        }
        if ($actual) $palabras[] = $actual;
        $rs = []; $r = []; $w = 0.0;
        foreach ($palabras as $pal) {
            $wp = 0.0; foreach ($pal as [$t, $fam]) $wp += $this->ancho($t, $fam, $pt);
            $esp = $r ? $this->ancho(' ', $pal[0][1], $pt) : 0.0;
            if ($r && $w + $esp + $wp > $ancho + 0.05) { $rs[] = $r; $r = []; $w = 0.0; $esp = 0.0; }
            if ($r) { $r[] = [' ', $pal[0][1]]; $w += $esp; }
            foreach ($pal as $pz) $r[] = $pz;
            $w += $wp;
        }
        if ($r) $rs[] = $r;
        return $rs;
    }

    /** Líneas de corte punteadas (sólo en el frente): sobre lo blanco en gris y sobre la banda y la franja en blanco */
    private function lineasCorte(array $ocupada, float $X0, float $Y0): void {
        $occ = fn($r, $c) => isset($ocupada[$r . ',' . $c]);
        $periodo = self::RAYA + self::HUECO;
        for ($c = 0; $c <= self::COLS; $c++) {
            $x = $X0 + $c * self::W; $t = [];
            for ($r = 0; $r < self::FILAS; $r++) {
                if (!$occ($r, $c - 1) && !$occ($r, $c)) continue;
                $y = $Y0 + $r * self::H;
                if (!$occ($r - 1, $c - 1) && !$occ($r - 1, $c)) $t[] = [$y - self::B, $y, false];
                array_push($t, [$y, $y + self::BANDA_Y, false], [$y + self::BANDA_Y, $y + self::BANDA_Y + self::BANDA_H, true],
                           [$y + self::BANDA_Y + self::BANDA_H, $y + self::H - self::FRANJA_H, false], [$y + self::H - self::FRANJA_H, $y + self::H, true]);
                if (!$occ($r + 1, $c - 1) && !$occ($r + 1, $c)) $t[] = [$y + self::H, $y + self::H + self::B, true];
            }
            foreach ($t as $g) $this->raya($x, $g[0], $x, $g[1], $g[2] ? [255, 255, 255] : self::GRIS, $g[2] ? 0.24 : 0.2, fmod($g[0] - $t[0][0], $periodo));
        }
        for ($r = 0; $r <= self::FILAS; $r++) {
            $y = $Y0 + $r * self::H; $t = [];
            for ($c = 0; $c < self::COLS; $c++) {
                $ar = $occ($r - 1, $c); $ab = $occ($r, $c);
                if (!$ar && !$ab) continue;
                $x = $X0 + $c * self::W; $color = $ar && !$ab;
                if (!$occ($r - 1, $c - 1) && !$occ($r, $c - 1)) $t[] = [$x - self::B, $x, $color];
                $t[] = [$x, $x + self::W, $color];
                if (!$occ($r - 1, $c + 1) && !$occ($r, $c + 1)) $t[] = [$x + self::W, $x + self::W + self::B, $color];
            }
            foreach ($t as $g) $this->raya($g[0], $y, $g[1], $y, $g[2] ? [255, 255, 255] : self::GRIS, $g[2] ? 0.24 : 0.2, fmod($g[0] - $t[0][0], $periodo));
        }
    }
    /** Las marcas de corte (sólo en el frente): en el margen, una por cada línea de corte */
    private function marcas(array $ocupada, float $X0, float $Y0): void {
        $L = 5.0; $SEP = self::B + 0.8; $GR = 0.2; $cols = []; $filas = [];
        foreach (array_keys($ocupada) as $k) { [$r, $c] = array_map('intval', explode(',', $k)); $cols[$c] = 1; $cols[$c + 1] = 1; $filas[$r] = 1; $filas[$r + 1] = 1; }
        $arriba = $Y0; $abajo = $Y0 + max(array_keys($filas)) * self::H; $izq = $X0; $der = $X0 + max(array_keys($cols)) * self::W;
        foreach (array_keys($cols) as $c) {
            $x = $X0 + $c * self::W;
            $this->rect($x - $GR / 2, $arriba - $SEP - $L, $GR, $L, [0, 0, 0]);
            $this->rect($x - $GR / 2, $abajo + $SEP, $GR, $L, [0, 0, 0]);
        }
        foreach (array_keys($filas) as $r) {
            $y = $Y0 + $r * self::H;
            $this->rect($izq - $SEP - $L, $y - $GR / 2, $L, $GR, [0, 0, 0]);
            $this->rect($der + $SEP, $y - $GR / 2, $L, $GR, [0, 0, 0]);
        }
    }
    /** Las crucecitas para revisar la doble cara */
    private function crucecitas(float $X0): void {
        foreach ([$X0 + self::W / 2, self::PW - $X0 - self::W / 2] as $cx) {
            $cy = 8.0;
            $this->circulo($cx, $cy, 2.4, null, [0, 0, 0], 0.2);
            $this->rect($cx - 0.1, $cy - 3.3, 0.2, 6.6, [0, 0, 0]);
            $this->rect($cx - 3.3, $cy - 0.1, 6.6, 0.2, [0, 0, 0]);
        }
    }
    /** La regla de 5 cm, para comprobar que se imprimió al 100 % */
    private function regla(): void {
        $x = self::PW / 2 - 40; $y = 8.0;
        $this->rect($x, $y, 50, 0.25, [0, 0, 0]);
        for ($k = 0; $k <= 5; $k++) { $h = $k % 5 ? 1.0 : 1.8; $this->rect($x + $k * 10 - 0.1, $y - $h, 0.2, $h, [0, 0, 0]); }
        $base = self::base($y - 1.9, 6.4, 1.2);
        $this->texto($x + 52, $base, '←', 'dejavusans', 6.4, self::TXT);
        $this->texto($x + 52 + $this->ancho('← ', 'dejavusans', 6.4), $base, 'Esta raya mide 5 cm', 'carnet4', 6.4, self::TXT);
    }
    /** El letrero de la hoja (centrado): «FRENTE · …» o «REVERSO · …» */
    private function pie(float $arriba, string $negritas, string $resto): void {
        $pt = 6.4; $w = $this->ancho($negritas, 'carnet7', $pt) + $this->ancho($resto, 'carnet4', $pt);
        // Centrado en la hoja; el que no cabe empieza en la orilla izquierda (como el navegador: «.txt.centro» con nowrap)
        $x = max(0.0, (self::PW - $w) / 2); $base = self::base($arriba, $pt, 1.2);
        $this->texto($x, $base, $negritas, 'carnet7', $pt, self::TXT);
        $this->texto($x + $this->ancho($negritas, 'carnet7', $pt), $base, $resto, 'carnet4', $pt, self::TXT);
    }
}
