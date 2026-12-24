<?php
/* ═══════════════════════════════════════════════════════════
   CONTROL DE ACCESOS · LOS PAISAJES DEL MENÚ DE LAS PLANTAS (plantas.php)

   Pedido del usuario (24/12/2026): «necesito que ese menú donde aparecen las plantas sea extremadamente atractivo. Visualmente se vea muy
   impresionante». Cada planta sale en su tierra: el puerto de Altamira, el Cerro de la Silla, la Huasteca, el desierto de La Laguna, la
   bahía de Topolobampo, el Pacífico y los aerogeneradores de La Venta. Son dibujos (SVG) hechos aquí: nada se baja de otro lado, no hay
   fotografías y todo pesa unos cuantos KB. Las centrales son de ciclo combinado (chimeneas, calderas, condensador); La Venta III, eólica.

   Los dibujos que se repiten van una sola vez (piezas()) y cada paisaje los usa con sus colores, que son variables de CSS:
     s1 s2 s3  el cielo, de arriba al horizonte     sol  el sol o la luna     m1 m2 m3  lo lejano, lo de en medio y lo cercano
     ed ed1 ed2  la central, de adelante a atrás     filo  la orilla que ilumina el sol
   Una planta que no esté en PAISAJES toma el de «otra». El movimiento (vapor, aspas, luces rojas) está en css/plantas.css.
   ═══════════════════════════════════════════════════════════ */
declare(strict_types=1);

const PAISAJES = [
    //          cielo: arriba, medio, horizonte     el sol: color, x, y, radio            lejos      medio      cerca      central    atrás      filo      tierra
    'atc' => ['s' => ['#0b1a4a', '#7a3b6e', '#ff9d5c'], 'sol' => ['#ffe0a3', 262, 118, 25], 'm' => ['#5b3566', '#2c2450', '#0c1130'], 'ed' => ['#141539', '#38295c', '#ffb27a'], 'tierra' => 'puerto'],
    'cdu' => ['s' => ['#1a1147', '#8a3479', '#ff7e6b'], 'sol' => ['#ffd6a8', 92, 92, 20],   'm' => ['#5a2a68', '#33205a', '#110d31'], 'ed' => ['#170f3a', '#402760', '#ff9c86'], 'tierra' => 'silla'],
    'tmz' => ['s' => ['#04243a', '#0f7a72', '#ffe08a'], 'sol' => ['#fff3c4', 236, 96, 23],  'm' => ['#1f8f7c', '#0d5a56', '#04211f'], 'ed' => ['#062a2b', '#0f4d49', '#ffe9a6'], 'tierra' => 'huasteca'],
    'tmh' => ['s' => ['#071a3d', '#1d5f8f', '#a8e6c9'], 'sol' => ['#eafff2', 120, 78, 17],  'm' => ['#2f8a86', '#145260', '#051c2b'], 'ed' => ['#07223a', '#164a60', '#c4f5df'], 'tierra' => 'rio'],
    'atv' => ['s' => ['#120b3d', '#5c2a8a', '#ff6fa5'], 'sol' => ['#ffd0e1', 150, 112, 24], 'm' => ['#5a2c86', '#2c1a5e', '#0d0a2e'], 'ed' => ['#130d38', '#3a2169', '#ff9cc4'], 'tierra' => 'puerto2'],
    'etk' => ['s' => ['#030b2a', '#0d3f7d', '#5fd0ff'], 'sol' => ['#eaf8ff', 108, 58, 13],  'm' => ['#1c5c9a', '#0d3263', '#040f2c'], 'ed' => ['#07183d', '#12386b', '#a4e6ff'], 'tierra' => 'marisma'],
    'nrs' => ['s' => ['#2a0f33', '#a13c4c', '#ffc06a'], 'sol' => ['#fff0c2', 206, 104, 28], 'm' => ['#7c3148', '#4a1f3c', '#190b22'], 'ed' => ['#200e2a', '#54243f', '#ffcf8c'], 'tierra' => 'mitras'],
    'lal' => ['s' => ['#3b1030', '#d1493a', '#ffd27a'], 'sol' => ['#fff4cf', 250, 100, 40], 'm' => ['#a5403a', '#6b2734', '#230d1e'], 'ed' => ['#2b0f22', '#762c35', '#ffdf9e'], 'tierra' => 'desierto'],
    'tpd' => ['s' => ['#06233f', '#1583a0', '#ffd9a0'], 'sol' => ['#fff2d0', 104, 108, 22], 'm' => ['#2b7f94', '#12506b', '#04192c'], 'ed' => ['#072338', '#17536b', '#ffe4b8'], 'tierra' => 'bahia'],
    'tbt' => ['s' => ['#0a0f3a', '#3a3f9c', '#f59ac0'], 'sol' => ['#fdeef6', 196, 66, 16],  'm' => ['#4a4a9e', '#28296b', '#090b2a'], 'ed' => ['#0d1036', '#2d2f75', '#ffc3dc'], 'tierra' => 'bahia2'],
    'bjt' => ['s' => ['#10164a', '#6a4bb0', '#ffb08a'], 'sol' => ['#ffe7c9', 96, 116, 27],  'm' => ['#5f479c', '#332b6e', '#0d0e30'], 'ed' => ['#14143f', '#3d3379', '#ffcaa8'], 'tierra' => 'acantilado'],
    'lvt' => ['s' => ['#0a2a5e', '#3f8fd0', '#ffe6a6'], 'sol' => ['#fffbe0', 128, 112, 30], 'm' => ['#5aa0a8', '#2d6f78', '#08293a'], 'ed' => ['#0a2c40', '#2a6474', '#fff6d0'], 'tierra' => 'viento'],
    'otra' => ['s' => ['#050d2e', '#16508f', '#8fd8ff'], 'sol' => ['#eef9ff', 120, 84, 18], 'm' => ['#24639c', '#113a69', '#051230'], 'ed' => ['#081a40', '#163f72', '#b4e8ff'], 'tierra' => 'llano'],
];

/** Los dibujos que se repiten, una sola vez por página (la base de cada pieza está en su orilla de abajo). */
function piezas(): string
{
    // Las aspas: tres, giradas
    $aspa = 'M0 0C-2.4-5-2.2-13-.7-36 0-38 .8-38 1.1-36 2.2-22 2.2-8 0 0z';
    return '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>'
        . '<radialGradient id="p-vapor"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset=".55" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>'
        . '<linearGradient id="p-niebla" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".6" stop-color="#fff" stop-opacity=".34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
        . '<radialGradient id="p-fulgor"><stop offset="0" stop-color="#ffbf6b" stop-opacity=".62"/><stop offset=".5" stop-color="#ff9a4d" stop-opacity=".22"/><stop offset="1" stop-color="#ff9a4d" stop-opacity="0"/></radialGradient>'
        // Un «tren» de ciclo combinado: la chimenea, la caldera de recuperación, el ducto y la turbina de gas con su filtro de aire
        . '<symbol id="p-tren" viewBox="0 0 120 130" overflow="visible">'
        . '<path d="M9 130 11.5 0h7L21 130z"/><path d="M10.6-2h8.8v3h-8.8z"/><path d="M11.4 7h7.2l.2 7h-7.6zM11.1 21h7.8l.2 7h-8.2z" class="franja"/>'
        . '<path d="M21 66h42v64H21z"/><path d="M26 58h9v8h-9zM39 55h16v11H39z"/><path d="M41 49h3v6h-3zM49 47h3v8h-3z"/><path d="M63 74h7l13 28v28H63z"/><path d="M83 106h34v24H83z"/><path d="M88 80h27v18H88zM98 98h8v8h-8z"/>'
        . '<path d="M31 66v64M42 66v64M53 66v64M21 82h42M21 98h42M21 114h42M88 86h27M88 92h27M21 66l10 16 11-16 11 16 10-16" class="raya2"/>'
        . '<path d="M11.5 0 9 130M21 66h42M63 74h7l13 28M83 106h34M88 80h27M39 55h16" class="filo"/></symbol>'
        // La casa de la turbina de vapor
        . '<symbol id="p-casa" viewBox="0 0 64 60" overflow="visible"><path d="M0 60V14q0-3 3-3.5L28 4q4-.8 8 0l25 6.5q3 .5 3 3.5v46z"/><path d="M8 24v36M24 24v36M40 24v36M56 24v36" class="raya2"/><path d="M0 14q0-3 3-3.5L28 4q4-.8 8 0l25 6.5q3 .5 3 3.5" class="filo"/></symbol>'
        // El condensador enfriado por aire: la caja enorme sobre columnas, con sus ventiladores abajo
        . '<symbol id="p-aire" viewBox="0 0 92 84" overflow="visible"><path d="M0 8h92v24H0z"/><path d="M4 2h84v6H4z"/><path d="M5 32h3.5v52H5zM24 32h3.5v52H24zM43 32h3.5v52H43zM62 32h3.5v52H62zM82 32h3.5v52H82z"/><path d="M9 32h14l-2 4H11zM28 32h14l-2 4H30zM47 32h14l-2 4H49zM67 32h14l-2 4H69z"/>'
        . '<path d="M7 84l19-48M26 84 7 36M64 84l19-48M83 84 64 36" class="raya2"/><path d="M0 14h92M0 20h92M0 26h92M13 8v24M26 8v24M39 8v24M52 8v24M65 8v24M78 8v24" class="raya2"/><path d="M4 2h84M0 8h92" class="filo"/></symbol>'
        // La torre de enfriamiento de agua: un renglón de celdas con su ventilador
        . '<symbol id="p-celdas" viewBox="0 0 104 44" overflow="visible"><path d="M0 44V14h104v30z"/><path d="m6 14 3-10h10l3 10zM32 14l3-10h10l3 10zM58 14l3-10h10l3 10zM84 14l3-10h10l3 10z"/><path d="M26 14v30M52 14v30M78 14v30M0 22h104M0 28h104M0 34h104" class="raya2"/><path d="M0 14h104M9 4h10M35 4h10M61 4h10M87 4h10" class="filo"/></symbol>'
        . '<symbol id="p-tanque" viewBox="0 0 40 30" overflow="visible"><path d="M0 30V7C8 2 32 2 40 7v23z"/><path d="M0 14h40M0 21h40" class="raya2"/><path d="M0 7C8 2 32 2 40 7" class="filo"/></symbol>'
        // La torre de la línea de transmisión
        . '<symbol id="p-torre" viewBox="0 0 40 90" overflow="visible"><path d="m12 90 6-52V0h4v38l6 52M13 80l14-18M27 80 13 62M15 62l10-14M25 62 15 48M2 16h36M6 28h28M2 16l16-7M38 16 22 9M6 28l12-6M34 28l-12-6" fill="none" stroke="var(--ed)" stroke-width="1.5"/></symbol>'
        // El rotor de un aerogenerador (gira sobre su centro)
        . '<g id="p-aspas"><path d="' . $aspa . '"/><path d="' . $aspa . '" transform="rotate(120)"/><path d="' . $aspa . '" transform="rotate(240)"/><circle r="2"/></g>'
        // La grúa del puerto
        . '<symbol id="p-grua" viewBox="0 0 80 80" overflow="visible"><path d="M22 80V30M46 80V30M22 54h24M22 80l24-26M46 80 22 54M4 30h74M34 30V6M34 6 6 30M34 6l42 24M66 30v18M62 48h8v6h-8z" fill="none" stroke="var(--ed)" stroke-width="2.4"/></symbol>'
        . '<symbol id="p-cactus" viewBox="0 0 30 50" overflow="visible"><path d="M12 50V6a3.5 3.5 0 0 1 7 0v44zM12 30H8a5 5 0 0 1-5-5v-7a2.3 2.3 0 0 1 4.6 0v6c0 1 .7 1.5 1.5 1.5H12zM19 24h3c1 0 1.5-.6 1.5-1.5V14a2.3 2.3 0 0 1 4.6 0v9.5a5 5 0 0 1-5 5H19z"/></symbol>'
        . '<symbol id="p-palma" viewBox="0 0 50 70" overflow="visible"><path d="M23 70c1-18 0-32 3-46l3 1c-3 14-1 28-1 45z"/><path d="M27 25C20 14 9 14 2 22c9-3 16-1 25 3zM27 25c-2-13 5-21 15-22-7 6-11 12-15 22zM27 25c8-9 18-7 22 3-8-4-14-5-22-3zM27 25c-9-1-17 5-18 15 5-8 11-11 18-15zM27 25c8 1 14 8 13 17-3-8-7-13-13-17zM27 25C22 13 15 7 8 7c8 3 14 9 19 18z"/></symbol>'
        . '</defs></svg>';
}

/** El vapor que sale de una chimenea en (x, y). */
function vapor(float $x, float $y, float $r = 9): string
{
    $s = '';
    for ($i = 0; $i < 5; $i++) $s .= '<circle class="vapor v' . $i . '" cx="' . $x . '" cy="' . $y . '" r="' . ($r + $i * 1.5) . '" fill="url(#p-vapor)"/>';
    return $s;
}

/** Un renglón de ventanas encendidas. */
function luces(float $x, float $y, int $n, float $paso, float $w = 3, float $h = 2): string
{
    $s = '';
    for ($i = 0; $i < $n; $i++) $s .= '<rect class="luz" opacity="' . (.45 + (($i * 7 + (int)$y) % 4) * .18) . '" x="' . round($x + $i * $paso, 1) . '" y="' . round($y, 1) . '" width="' . round($w, 1) . '" height="' . round($h, 1) . '"/>';
    return $s;
}

/** Una central de ciclo combinado, de unos 250 × 130 y con el suelo en y = 130: «a» dos trenes y condensador de aire; «b» tres trenes y tanques;
    «c» dos trenes y torre de enfriamiento, con su vapor. Lo de atrás va más claro. Regresa [lo fijo, lo que se mueve]. */
function central(string $tipo): array
{
    $uso = fn(string $id, float $x, float $y, float $w, float $h) => '<use href="#p-' . $id . '" x="' . $x . '" y="' . $y . '" width="' . $w . '" height="' . $h . '"/>';
    $tren = fn(float $x, float $k) => $uso('tren', $x, 130 - 130 * $k, 120 * $k, 130 * $k);
    $punta = fn(float $x, float $k, string $mas = '') => vapor($x + 15 * $k, round(126 - 130 * $k, 1), 8 * $k)      // en la boca de la chimenea: su vapor y su luz roja
        . '<circle class="faro' . $mas . '" cx="' . ($x + 15 * $k) . '" cy="' . round(127 - 130 * $k, 1) . '" r="' . round(1.9 * $k, 1) . '"/>';
    $ventanas = luces(25, 90, 4, 10) . luces(25, 106, 4, 10) . luces(88, 114, 3, 9, 4, 2.5);
    $fulgor = '<ellipse cx="118" cy="126" rx="150" ry="58" fill="url(#p-fulgor)"/>';
    if ($tipo === 'b') {
        return [$fulgor . '<g fill="var(--ed2)">' . $tren(104, .82) . '</g><g fill="var(--ed1)">' . $tren(54, .92) . '</g><g fill="var(--ed)">' . $tren(0, 1)
            . $uso('casa', 150, 78, 58, 52) . $uso('tanque', 212, 106, 32, 24) . $uso('tanque', 122, 110, 26, 20) . '</g>' . $ventanas . luces(156, 100, 5, 10, 5, 3) . luces(156, 112, 5, 10, 5, 3),
            $punta(104, .82) . $punta(54, .92, ' f2') . $punta(0, 1)];
    }
    if ($tipo === 'c') {
        return [$fulgor . '<g fill="var(--ed2)">' . $tren(50, .86) . '</g><g fill="var(--ed)">' . $tren(0, 1) . $uso('celdas', 146, 86, 104, 44) . $uso('tanque', 118, 108, 26, 22) . '</g>'
            . $ventanas . luces(152, 118, 9, 11), $punta(50, .86, ' f2') . $punta(0, 1) . vapor(160, 86, 8) . vapor(212, 86, 8)];
    }
    return [$fulgor . '<g fill="var(--ed2)">' . $tren(50, .88) . $uso('aire', 164, 60, 78, 70) . '</g><g fill="var(--ed)">' . $tren(0, 1) . $uso('casa', 118, 74, 60, 56) . '</g>'
        . $ventanas . luces(124, 98, 5, 11, 5, 3) . luces(124, 111, 5, 11, 5, 3) . luces(182, 118, 5, 11, 2.5, 2), $punta(50, .88, ' f2') . $punta(0, 1)];
}

/** El reflejo del sol en el agua: rayitas que brillan bajo él. */
function brillo(int $x, int $y, int $n = 6): string
{
    $s = '';
    for ($i = 0; $i < $n; $i++) { $w = 46 - $i * 5 + ($i % 2) * 12; $s .= '<rect class="brillo" x="' . ($x - $w / 2 + ($i % 2 ? 4 : -3)) . '" y="' . ($y + $i * 6) . '" width="' . $w . '" height="1.6" rx=".8"/>'; }
    return $s;
}

/** El paisaje de una planta: un SVG de 400 × 250 con su cielo, su tierra y su central. Lo cercano se mueve más que lo lejano (--px, --py). */
function escena(string $clave): string
{
    $p = PAISAJES[$clave] ?? PAISAJES['otra'];
    [$cSol, $sx, $sy, $sr] = $p['sol'];
    // Lo que se mueve (vapor, luces rojas, aspas) va en otro dibujo, encima: así el navegador repinta sólo eso y no los edificios en cada cuadro
    $vivo = ['c1' => '', 'c2' => '', 'c3' => ''];
    // La central: su tipo, dónde va su orilla (la izquierda, o la derecha si va volteada), a qué altura el suelo y su tamaño
    $central = function (string $tipo, float $x, float $suelo, float $k = .9, bool $volteada = false) use (&$vivo): string {
        [$fijo, $mueve] = central($tipo); $g = '<g transform="translate(' . $x . ' ' . round($suelo - 130 * $k, 1) . ') scale(' . ($volteada ? -$k : $k) . ' ' . $k . ')">';
        $vivo['c3'] .= $g . $mueve . '</g>'; return $g . $fijo . '</g>';
    };
    // Un aerogenerador con el centro del rotor en (x, y): su tamaño, en qué capa va, su color y en cuánto da una vuelta
    $aero = function (float $x, float $y, float $k, string $capa, string $color, string $vuelta) use (&$vivo): string {
        $g = '<g transform="translate(' . $x . ' ' . $y . ') scale(' . $k . ')" fill="' . $color . '">';
        $vivo[$capa] .= $g . '<use href="#p-aspas" class="aspas" style="--v:' . $vuelta . '"/></g>'; return $g . '<path d="M-1.6 0h3.2L3 110h-6zM-3-2.2h8v4h-8z"/></g>';
    };
    $uso = fn(string $id, float $x, float $y, float $w, float $h, string $mas = '') => '<use href="#p-' . $id . '" x="' . $x . '" y="' . $y . '" width="' . $w . '" height="' . $h . '"' . ($mas ? ' ' . $mas : '') . '/>';
    $agua = fn(int $y, string $c = 'var(--m2)') => '<rect x="-20" y="' . $y . '" width="440" height="' . (270 - $y) . '" fill="' . $c . '"/><rect x="-20" y="' . $y . '" width="440" height="1.2" fill="var(--s3)" opacity=".55"/>';
    $niebla = fn(int $y, int $h = 46) => '<rect x="-60" y="' . $y . '" width="520" height="' . $h . '" fill="url(#p-niebla)"/>';
    $lineas = fn(string $d) => '<path d="' . $d . '" fill="none" stroke="var(--ed)" stroke-width=".9" opacity=".85"/>';

    $lejos = $medio = $cerca = '';
    switch ($p['tierra']) {
        case 'puerto':       // Altamira: el puerto industrial, con sus grúas y el Golfo
            $lejos = '<path d="M-20 146c60-7 110-3 160-6s130-8 280-2v40H-20z" fill="var(--m1)"/>' . $uso('grua', 26, 88, 62, 62) . $uso('grua', 84, 98, 50, 50, 'opacity=".7"');
            $medio = $agua(146) . brillo($sx, 151);
            $cerca = '<path d="M130 172c60-8 190-9 300-6v110H-20v-68c50-6 90-30 150-36z" fill="var(--m3)"/>' . $central('b', 152, 171, .94);
            break;
        case 'puerto2':      // Altamira V: la misma costa al anochecer, con el barco
            $lejos = '<path d="M-20 140c80-6 200-5 440-3v40H-20z" fill="var(--m1)"/>';
            $medio = $agua(142) . brillo($sx, 148, 7) . '<g fill="var(--ed)"><path d="M26 146h84l-9 13H36z"/><path d="M34 134h13v12H34zM50 138h12v8H50zM64 138h12v8H64zM78 138h12v8H78zM36 126h6v8h-6z"/></g><circle class="faro" cx="39" cy="124" r="1.5"/>';
            $cerca = '<path d="M120 176c70-12 200-12 310-8v110H-20v-62c40 0 90-30 140-40z" fill="var(--m3)"/>' . $central('c', 376, 174, .9, true) . $uso('palma', 128, 134, 34, 48, 'fill="var(--m3)"');
            break;
        case 'marisma':      // Enertek: la marisma de Altamira de noche, con luna
            $lejos = '<path d="M-20 150c70-10 150-6 220-10s140-4 220 0v50H-20z" fill="var(--m1)"/>';
            $medio = $agua(156) . brillo($sx, 162, 6);
            $cerca = '<path d="M100 176c90-10 220-10 330-6v110H-20v-58c40 2 70-30 120-46z" fill="var(--m3)"/>' . $lineas('M44 92c40 22 70 20 110 6M44 102c40 22 70 20 110 6') . $uso('torre', 24, 86, 40, 92) . $central('c', 166, 175, .84)
                . '<path d="M10 214c1-14 3-22 6-30m-1 32c2-14 6-20 10-26m2 28c1-12 4-20 9-28m40 30c1-12 4-18 8-24m-1 26c2-10 5-14 9-18" stroke="var(--m3)" stroke-width="2.2" fill="none"/>';
            break;
        case 'silla':        // Pesquería: el Cerro de la Silla
            $lejos = '<path d="M-20 164 24 138l26-14 24-28 12-22 8-7 9 9 10 24 13 7 12-5 11-17 10-3 9 13 17 25 26 13 34 18 54 14 80 6 30 8v40H-20z" fill="var(--m1)"/><path d="m94 67 9 9 10 24 13 7 12-5 11-17 10-3-6 22-16 22-20-6-14-26z" fill="var(--s3)" opacity=".2"/>';
            $medio = $niebla(124) . '<path d="M-20 172c60-16 100-18 160-12s160-8 290-2v60H-20z" fill="var(--m2)"/>';
            $cerca = '<path d="M-20 192c80-20 150-20 230-18s140-2 220-2v110H-20z" fill="var(--m3)"/>' . $central('a', 168, 176, .92);
            break;
        case 'mitras':       // El Carmen: la sierra de frente, con el sol detrás
            $lejos = '<path d="M-20 170 10 140l22-10 20-30 14-8 12 12 14-26 16-14 12 10 10 26 18 8 16-20 14-6 14 24 24 14 20-12 22 10 30 24 52 14 120 14v40H-20z" fill="var(--m1)"/><path d="m108 64 12 10 10 26 18 8-10 14-26-8-10-26z" fill="var(--s3)" opacity=".18"/>';
            $medio = $niebla(126) . '<path d="M-20 176c70-18 150-20 220-12s150-10 230-6v60H-20z" fill="var(--m2)"/>';
            $cerca = '<path d="M-20 190c90-14 200-22 450-16v110H-20z" fill="var(--m3)"/>' . $lineas('M44 92c44 24 84 22 120 14M44 102c44 24 84 22 120 14') . $uso('torre', 24, 86, 42, 96) . $central('b', 376, 176, .86, true);
            break;
        case 'huasteca':     // El Clérigo: los cerros verdes de la Huasteca, con su niebla
            $lejos = '<path d="M-20 150c24-40 44-62 66-62s30 26 44 26 22-46 46-46 34 44 52 48 28-30 50-30 36 34 58 38 40-22 62-20 42 26 72 34v60H-20z" fill="var(--m1)"/>' . $niebla(98, 60);
            $medio = '<path d="M-20 172c30-34 50-44 74-44s36 22 62 24 40-22 72-22 50 24 84 24 60-14 158 2v70H-20z" fill="var(--m2)"/>' . $niebla(132, 44);
            $cerca = '<path d="M-20 196c50-22 110-26 170-22s180-8 280 0v110H-20z" fill="var(--m3)"/>' . $central('a', 164, 176, .92) . $uso('palma', 118, 126, 42, 58, 'fill="var(--m3)"') . $uso('palma', 90, 142, 32, 44, 'fill="var(--m3)"');
            break;
        case 'rio':          // Tamazunchale I: la sierra y el río Moctezuma
            $lejos = '<path d="M-20 140c30-30 60-70 90-70s40 40 64 42 40-50 70-50 50 52 80 56 60-34 90-30 40 30 56 40v80H-20z" fill="var(--m1)"/>' . $niebla(96, 56);
            $medio = '<path d="M-20 168c60-30 110-36 160-28s110-16 170-12 80 16 120 18v80H-20z" fill="var(--m2)"/><path d="M-20 222c60-6 90-24 96-36s-14-16-6-22 40-4 50 2-6 16 4 28 60 18 100 28H-20z" fill="var(--s3)" opacity=".5"/>' . brillo(100, 182, 4);
            $cerca = '<path d="M150 180c70-14 180-14 280-10v110H-20v-58c70 0 110-30 170-42z" fill="var(--m3)"/>' . $central('b', 376, 175, .84, true);
            break;
        case 'desierto':     // La Laguna: el desierto, el sol enorme y los cactus
            $lejos = '<path d="M-20 160h30l8-26h58l10 22h36l12-34h30l6-8h26l10 38h60l10-18h60l12 22h92v40H-20z" fill="var(--m1)"/>';
            $medio = '<path d="M-20 176c60-14 120-16 190-10s150-10 260-2v60H-20z" fill="var(--m2)"/>' . $niebla(138, 36);
            $cerca = '<path d="M-20 194c80-16 180-22 450-18v110H-20z" fill="var(--m3)"/>' . $central('a', 376, 177, .9, true) . $uso('cactus', 100, 136, 32, 54, 'fill="var(--m3)"') . $uso('cactus', 62, 156, 22, 36, 'fill="var(--m3)"') . $uso('cactus', 136, 158, 18, 28, 'fill="var(--m3)"');
            break;
        case 'bahia':        // Topolobampo II: los cerros que salen del mar
            $lejos = '<path d="M-20 142c20-4 30-26 50-28s24 20 44 22 30-34 56-38 34 30 58 34 40-20 62-20 30 24 60 28 70-14 120 2v30H-20z" fill="var(--m1)"/>';
            $medio = $agua(142) . brillo($sx, 148, 7) . '<path d="m40 158 20-24v24zm22 0v-19l13 19zM36 160h44l-6 5H42z" fill="var(--s3)" opacity=".85"/>';
            $cerca = '<path d="M130 176c70-12 190-12 300-8v110H-20v-62c50 0 100-30 150-40z" fill="var(--m3)"/>' . $central('c', 158, 174, .92);
            break;
        case 'bahia2':       // Topolobampo III: la misma bahía con la luna
            $lejos = '<path d="M-20 142c30-2 40-40 72-42s34 32 58 36 36-26 60-26 40 28 66 30 40-34 70-34 60 32 114 36v30H-20z" fill="var(--m1)"/>';
            $medio = $agua(142) . brillo($sx, 148, 7);
            $cerca = '<path d="M110 178c80-14 210-14 320-10v110H-20v-60c40 0 80-30 130-40z" fill="var(--m3)"/>' . $lineas('M44 96c40 20 80 18 120 8M44 106c40 20 80 18 120 8') . $uso('torre', 24, 90, 40, 92) . $central('a', 376, 176, .88, true);
            break;
        case 'acantilado':   // Ensenada: el Pacífico y sus acantilados
            $lejos = $agua(132, 'var(--m1)') . brillo($sx, 138, 8);
            $medio = '<path d="M430 96c-60 0-90 14-130 18s-60 24-90 28-30 14-44 18-24 14-30 24h314z" fill="var(--m2)"/><path d="M-20 196c20-14 24-34 40-34s14 16 24 18 12 8 18 16z" fill="var(--m2)"/>';
            $cerca = '<path d="M150 178c80-10 190-10 280-8v110H-20v-46c30-4 40 0 70-6s60-44 100-50z" fill="var(--m3)"/>' . $central('c', 164, 176, .9) . '<path d="M22 60q6-6 12 0 6-6 12 0M52 44q5-5 10 0 5-5 10 0M66 74q4-4 8 0 4-4 8 0" stroke="var(--m3)" stroke-width="1.6" fill="none"/>';
            break;
        case 'viento':       // La Venta III: el parque eólico del Istmo
            $lejos = '<path d="M-20 154c60-26 100-30 150-20s90-22 150-20 80 22 150 26v50H-20z" fill="var(--m1)"/>' . $aero(59, 104, .47, 'c1', '#cfe6ef', '9s') . $aero(116, 101, .5, 'c1', '#d6ebf3', '8s');
            $medio = '<path d="M-20 178c90-24 180-20 250-24s120-6 200 0v60H-20z" fill="var(--m2)"/>' . $aero(186, 90, .75, 'c2', '#eaf6fb', '6.5s') . $aero(356, 80, .8, 'c2', '#eaf6fb', '7s');
            $cerca = '<path d="M-20 196c100-18 260-24 450-14v110H-20z" fill="var(--m3)"/>' . $aero(270, 58, 1.22, 'c3', '#f4fbff', '5s');
            break;
        default:             // una planta nueva que todavía no tiene su paisaje
            $lejos = '<path d="M-20 160c80-30 160-34 240-24s140-14 210-6v50H-20z" fill="var(--m1)"/>';
            $medio = '<path d="M-20 176c90-18 200-18 450-12v60H-20z" fill="var(--m2)"/>';
            $cerca = '<path d="M-20 192c90-16 200-20 450-16v110H-20z" fill="var(--m3)"/>' . $lineas('M44 92c44 24 84 22 120 14') . $uso('torre', 24, 86, 42, 96) . $central('a', 164, 175);
    }
    // Las estrellas, arriba (siempre las mismas en cada planta)
    $estrellas = '';
    for ($i = 0, $n = crc32($clave); $i < 26; $i++) { $n = ($n * 1103515245 + 12345) & 0x7fffffff; $estrellas .= '<circle class="estrella" opacity="' . (.4 + ($i % 3) * .2) . '" cx="' . ($n % 400) . '" cy="' . (int)(($n >> 9) % 84) . '" r="' . (.5 + (($n >> 17) % 7) / 10) . '"/>'; }
    $svg = '<svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" focusable="false"';
    return $svg . '>'
        . '<radialGradient id="sol-' . $clave . '"><stop offset=".12" stop-color="var(--sol)" stop-opacity=".62"/><stop offset=".4" stop-color="var(--sol)" stop-opacity=".2"/><stop offset="1" stop-color="var(--sol)" stop-opacity="0"/></radialGradient>'
        . '<g class="capa c0">' . $estrellas . '<circle cx="' . $sx . '" cy="' . $sy . '" r="' . ($sr * 4.6) . '" fill="url(#sol-' . $clave . ')"/><circle cx="' . $sx . '" cy="' . $sy . '" r="' . $sr . '" fill="var(--sol)"/></g>'
        . '<g class="capa c1">' . $lejos . '</g><g class="capa c2">' . $medio . '</g><g class="capa c3">' . $cerca . '</g></svg>'
        . $svg . ' class="vivo">' . implode('', array_map(fn($c, $d) => $d === '' ? '' : '<g class="capa ' . $c . '">' . $d . '</g>', array_keys($vivo), $vivo)) . '</svg>';
}
/** Los colores de una planta, para el style de su tarjeta. */
function colores(string $clave): string
{
    $p = PAISAJES[$clave] ?? PAISAJES['otra'];
    return "--s1:{$p['s'][0]};--s2:{$p['s'][1]};--s3:{$p['s'][2]};--sol:{$p['sol'][0]};--m1:{$p['m'][0]};--m2:{$p['m'][1]};--m3:{$p['m'][2]};--ed:{$p['ed'][0]};--ed1:color-mix(in srgb,{$p['ed'][0]} 50%,{$p['ed'][1]});--ed2:{$p['ed'][1]};--filo:{$p['ed'][2]}";
}
