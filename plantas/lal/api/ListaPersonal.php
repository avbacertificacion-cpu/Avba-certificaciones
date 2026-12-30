<?php
/* ══════════════════════════════════════════════════════════════
   LA LISTA DEL PERSONAL en los documentos de la empresa (cuidado 64; sólo LAL)

   Pedido del usuario (29/12/2026): «suba, repse y carta responsiva los podemos asignar directo a la empresa, ya que ahí es un documento general. De ahí, de
   esos documentos vamos a analizar que el nombre de las personas que estén asignadas a esa empresa estén dentro de esos documentos».

   Un documento de la empresa puede traer la lista de su personal (el SUA, la carta responsiva). Gemini sólo COPIA los nombres que ve, con su NSS y su CURP
   si vienen (nunca se le dice a quién se busca); aquí se guardan y el servidor busca en ellos a cada persona registrada. Se busca cada vez que se mira, no una
   vez: a quien se registra después se le busca en el SUA que ya estaba, sin volver a leerlo.

   doc_tipos_lista: qué documentos la traen. S: tiene que venir cada persona (quien no viene, no entra); O: si trae nombres, se avisa quién falta, sin detener
   a nadie (el REPSE casi nunca los trae: es de la empresa).  doc_lista: lo que se leyó.  doc_lista_si: «sí está cubierta», lo que marcó una persona de AVBA o
   de la planta en ese documento (la lectura se equivocó, o acaba de entrar y trae su alta del IMSS). doc_lista_no: lo contrario, «no está» (la buscó en la hoja y no
   viene). Con el siguiente documento se vuelve a buscar.

   SIN LECTURA AUTOMÁTICA (Gemini apagado, o no pudo) la lista se compara a mano: al aprobar, quien no se marque «No está» queda cubierto. A quien la empresa
   registra DESPUÉS nadie la buscó todavía: queda «por ver» y no entra hasta que alguien toque «Sí está» o «No está» (cuidado 64).
   ══════════════════════════════════════════════════════════════ */
final class ListaPersonal {
    public const MODOS = ['S', 'O'];
    public const MAX = 2000;                     // nombres por documento

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_tipos_lista (tipo_id INT NOT NULL PRIMARY KEY, modo CHAR(1) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_lista (
            documento_id INT NOT NULL, n SMALLINT NOT NULL, nombre VARCHAR(150) NOT NULL DEFAULT '', nss VARCHAR(11) NOT NULL DEFAULT '', curp VARCHAR(18) NOT NULL DEFAULT '',
            PRIMARY KEY (documento_id, n)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_lista_si (
            documento_id INT NOT NULL, persona_id INT NOT NULL, cuando DATETIME NOT NULL, por VARCHAR(150) NOT NULL DEFAULT '',
            PRIMARY KEY (documento_id, persona_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_lista_no (
            documento_id INT NOT NULL, persona_id INT NOT NULL, cuando DATETIME NOT NULL, por VARCHAR(150) NOT NULL DEFAULT '',
            PRIMARY KEY (documento_id, persona_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }

    /** [tipo_id => S | O] */
    public static function modos(PDO $pdo): array { return array_map('strval', $pdo->query("SELECT tipo_id, modo FROM doc_tipos_lista")->fetchAll(PDO::FETCH_KEY_PAIR)); }
    public static function ponerModo(PDO $pdo, int $tipoId, string $modo): void {
        if (in_array($modo, self::MODOS, true)) $pdo->prepare("INSERT INTO doc_tipos_lista (tipo_id, modo) VALUES (?, ?) ON DUPLICATE KEY UPDATE modo = VALUES(modo)")->execute([$tipoId, $modo]);
        else $pdo->prepare("DELETE FROM doc_tipos_lista WHERE tipo_id = ?")->execute([$tipoId]);
    }

    /**
     * Lo que se le pide a Gemini además, y su lugar en la respuesta. Cada persona en UN solo texto (cuidado 73): con «nombre», «nss» y «curp» por separado, las etiquetas repetidas eran la mitad de
     * lo que contestaba, y lo que contesta es la parte cara: un SUA de 300 personas salía al doble
     */
    public const PREGUNTA = "\n- personas: TODAS las personas trabajadoras que nombra el documento, en todas sus hojas, sin saltarte ninguna y sin repetir. Cada una en un solo texto: primero su NSS (los 11 dígitos, sin guiones) si viene en "
        . "su renglón o, si no viene, su CURP; después un espacio y su nombre completo, copiado tal cual (aunque los apellidos vayan primero). Si no trae ninguno de los dos números, sólo el nombre. No pongas a quien firma, al "
        . "representante legal ni a la empresa, a menos que también vengan en la lista de trabajadores. Si el documento no trae nombres de trabajadores, una lista vacía.";
    public static function esquema(): array { return ['type' => 'ARRAY', 'items' => ['type' => 'STRING']]; }
    /** Sólo la lista, cuando lo demás ya se leyó: [pregunta, esquema] */
    public static function soloLista(string $documento): array {
        return ["Este documento de una empresa es: «{$documento}». Revisa todas las hojas y responde sólo con un objeto JSON con este campo:" . self::PREGUNTA, ['type' => 'OBJECT', 'properties' => ['personas' => self::esquema()], 'required' => ['personas']]];
    }
    /** La copia del preciso, sin perder a quien ya se había encontrado en la del económico */
    public static function juntar(array $nueva, array $antes, array $personas): array {
        foreach ($personas as $p) if (self::buscar($p, $nueva)[0] !== 'si') { [$e, , $i] = self::buscar($p, $antes); if ($e === 'si') $nueva[] = $antes[$i]; }
        return $nueva;
    }
    /** Lo que copió el lector de las hojas que la plataforma no pudo leer, más lo que ella ya había sacado de las otras (deTexto): todos, sin repetir */
    public static function sumar(array $a, array $b): array { return self::limpiar(array_map(fn($x) => ['nombre' => $x[0], 'nss' => $x[1], 'curp' => $x[2]], array_merge($a, $b))); }
    /**
     * La lista de un PDF con letras (el SUA como lo exporta el programa del IMSS): la lee la plataforma, exacta y sin costo (api/LectorPdf.php, cuidado 73). ['personas', 'arriba' => lo que dice antes de la
     * lista, de cada archivo, 'resto' => las hojas de las que no salió así: la foto del comprobante de pago, un escaneo…]. null si no salió de ninguna: la copia el lector. $no: por qué no se confió en uno
     * que sí traía personas (sin datos de nadie), para ajustarlo con los primeros SUA de verdad
     */
    public static function deTexto(array $hojas, string &$no = ''): ?array {
        $l = $resto = $arriba = [];
        foreach ($hojas as $h) {
            $r = null;
            if (($h['tipo'] ?? '') === 'pdf') try { $r = LectorPdf::lista((string)$h['ruta']); } catch (\Throwable $e) { error_log('[LectorPdf] ' . $e->getMessage()); }
            if ($r && $r['ok']) { $l = array_merge($l, $r['personas']); $arriba[] = (string)$r['encabezado']; } else { $resto[] = $h; if ($r && $r['personas']) $no = mb_substr((string)preg_replace('/\s*\([^)]*\)/u', '', (string)$r['por_que']), 0, 200); }
        }
        $l = $arriba ? self::sumar($l, []) : [];
        return $l ? ['personas' => $l, 'arriba' => $arriba, 'resto' => $resto] : null;
    }
    /** Un renglón en un solo texto → sus tres partes, vengan en el orden que vengan y con los guiones que traigan */
    public static function partir(string $t): array {
        $nss = $curp = '';
        if (preg_match('/(?<![0-9A-Za-zÑñ])[A-Z]{4}\d{6}[HMX][A-Z]{5}[A-Z\d]\d(?![0-9A-Za-zÑñ])/iu', $t, $x)) { $curp = $x[0]; $t = str_replace($x[0], ' ', $t); }
        if (preg_match('/(?<!\d)\d(?:[ .\-]{0,2}\d){10}(?!\d)/', $t, $x)) { $nss = $x[0]; $t = str_replace($x[0], ' ', $t); }
        return ['nombre' => trim((string)preg_replace('/\b(NSS|CURP|RFC)\b:?|\d+/iu', ' ', $t), " \t|,;:.-–—"), 'nss' => $nss, 'curp' => $curp];
    }
    /** Lo que contestó, limpio. [[nombre, nss, curp]…] sin repetidos */
    public static function limpiar($l): array {
        $out = []; $ya = [];
        foreach (is_array($l) ? $l : [] as $x) {
            if (!is_array($x)) $x = self::partir(is_scalar($x) ? (string)$x : '');
            $t = fn($k) => is_scalar($x[$k] ?? '') ? (string)($x[$k] ?? '') : '';
            $nom = mb_substr(trim((string)preg_replace('/\s+/u', ' ', strtr(textoLibre($t('nombre'), 150), ['$' => ' ', '*' => ' ', '_' => ' ']))), 0, 150);
            $nss = (string)preg_replace('/\D+/', '', $t('nss')); if (strlen($nss) !== 11) $nss = '';
            $curp = strtoupper((string)preg_replace('/[^A-Za-z0-9]+/', '', $t('curp'))); if (strlen($curp) !== 18) $curp = '';
            if (count(self::palabras($nom)) < 2 && $nss === '' && $curp === '') continue;
            $k = $nss . '|' . $curp . '|' . implode(' ', self::palabras($nom)); if (isset($ya[$k])) continue; $ya[$k] = true;
            $out[] = [$nom, $nss, $curp];
            if (count($out) >= self::MAX) break;
        }
        return $out;
    }
    public static function guardar(PDO $pdo, int $documentoId, array $l): void {
        $pdo->prepare("DELETE FROM doc_lista WHERE documento_id = ?")->execute([$documentoId]);
        $n = 0;
        foreach (array_chunk($l, 200) as $parte) {
            $v = []; foreach ($parte as $x) array_push($v, $documentoId, ++$n, $x[0], $x[1], $x[2]);
            $pdo->prepare("INSERT INTO doc_lista (documento_id, n, nombre, nss, curp) VALUES " . implode(',', array_fill(0, count($parte), '(?,?,?,?,?)')))->execute($v);
        }
    }
    /** Lo leído y lo marcado de unos documentos: [documento_id => [renglones], …] y [documento_id => [persona_id => [por, cuando, si | no]]] */
    public static function de(PDO $pdo, array $ids): array {
        $l = []; $si = [];
        foreach (array_chunk(array_values(array_unique(array_map('intval', $ids))), 300) as $p) {
            $q = implode(',', array_fill(0, count($p), '?'));
            $st = $pdo->prepare("SELECT documento_id, nombre, nss, curp FROM doc_lista WHERE documento_id IN ($q) ORDER BY documento_id, n"); $st->execute($p);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $x) $l[(int)$x['documento_id']][] = [(string)$x['nombre'], (string)$x['nss'], (string)$x['curp']];
            foreach (['si', 'no'] as $que) {
                $st = $pdo->prepare("SELECT documento_id, persona_id, por, cuando FROM doc_lista_$que WHERE documento_id IN ($q)"); $st->execute($p);
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $x) $si[(int)$x['documento_id']][(int)$x['persona_id']] = [(string)$x['por'], (string)$x['cuando'], $que];
            }
        }
        return [$l, $si];
    }
    /** $que: si (está cubierta) | no (no viene) | '' (quitar la marca) */
    public static function marcar(PDO $pdo, int $documentoId, int $personaId, string $que, string $por, string $cuando): void {
        foreach (['si', 'no'] as $x) if ($x !== $que) $pdo->prepare("DELETE FROM doc_lista_$x WHERE documento_id = ? AND persona_id = ?")->execute([$documentoId, $personaId]);
        if ($que === 'si' || $que === 'no') $pdo->prepare("INSERT INTO doc_lista_$que (documento_id, persona_id, cuando, por) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE cuando = VALUES(cuando), por = VALUES(por)")->execute([$documentoId, $personaId, $cuando, mb_substr($por, 0, 150)]);
    }

    /* ── ¿Está esta persona en la lista? ── */
    /** Las abreviaturas de las nóminas y del IMSS, por su palabra: «PEÑA RUIZ MA GUADALUPE» es «María Guadalupe Peña Ruiz». Sólo las que no pueden ser otra cosa */
    private const ABREVIADAS = ['MA' => 'MARIA', 'GPE' => 'GUADALUPE', 'GUAD' => 'GUADALUPE', 'FCO' => 'FRANCISCO', 'FRCO' => 'FRANCISCO', 'FCA' => 'FRANCISCA', 'ANTO' => 'ANTONIO', 'EDO' => 'EDUARDO', 'FDO' => 'FERNANDO',
        'GDO' => 'GERARDO', 'GMO' => 'GUILLERMO', 'RBTO' => 'ROBERTO', 'ALBTO' => 'ALBERTO', 'ENRQ' => 'ENRIQUE', 'STGO' => 'SANTIAGO', 'STA' => 'SANTA', 'STO' => 'SANTO',
        'HDZ' => 'HERNANDEZ', 'HDEZ' => 'HERNANDEZ', 'HNDZ' => 'HERNANDEZ', 'HNDEZ' => 'HERNANDEZ', 'HRDZ' => 'HERNANDEZ', 'MTZ' => 'MARTINEZ', 'MTNZ' => 'MARTINEZ', 'MRTZ' => 'MARTINEZ', 'MTEZ' => 'MARTINEZ', 'MARTZ' => 'MARTINEZ',
        'GZZ' => 'GONZALEZ', 'GLZ' => 'GONZALEZ', 'GLEZ' => 'GONZALEZ', 'GNZ' => 'GONZALEZ', 'GONZ' => 'GONZALEZ', 'GZLZ' => 'GONZALEZ', 'GTZ' => 'GUTIERREZ', 'GTRZ' => 'GUTIERREZ', 'GUTZ' => 'GUTIERREZ', 'GMZ' => 'GOMEZ',
        'GCIA' => 'GARCIA', 'GRCIA' => 'GARCIA', 'RDZ' => 'RODRIGUEZ', 'RDGZ' => 'RODRIGUEZ', 'RDRZ' => 'RODRIGUEZ', 'RGUEZ' => 'RODRIGUEZ', 'RODZ' => 'RODRIGUEZ', 'RMZ' => 'RAMIREZ', 'RMRZ' => 'RAMIREZ', 'RAMZ' => 'RAMIREZ',
        'LPZ' => 'LOPEZ', 'PRZ' => 'PEREZ', 'SCHZ' => 'SANCHEZ', 'SNCHZ' => 'SANCHEZ', 'SANCHZ' => 'SANCHEZ', 'DGZ' => 'DOMINGUEZ', 'DGUEZ' => 'DOMINGUEZ', 'DMGZ' => 'DOMINGUEZ', 'VZQ' => 'VAZQUEZ', 'VZQZ' => 'VAZQUEZ',
        'VAZQ' => 'VAZQUEZ', 'JMZ' => 'JIMENEZ', 'JMNZ' => 'JIMENEZ', 'MDZ' => 'MENDEZ', 'MNDZ' => 'MENDEZ', 'FDZ' => 'FERNANDEZ', 'FDEZ' => 'FERNANDEZ', 'FNDZ' => 'FERNANDEZ', 'ALVZ' => 'ALVAREZ'];
    /** En mayúsculas y sin acentos. La Ñ es una N, también como la escriben los programas viejos (¥, ¤, Ð), mal convertida (Ã‘) o en dos piezas (N + ~) */
    private static function sinAcentos(string $t): string {
        $t = strtr($t, ['Ã‘' => 'N', 'Ã±' => 'n', '¥' => 'N', '¤' => 'N', 'Ð' => 'N', 'ð' => 'N']);
        return (string)preg_replace('/\p{M}+/u', '', strtr(mb_strtoupper($t, 'UTF-8'), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U', 'À' => 'A', 'È' => 'E', 'Ì' => 'I', 'Ò' => 'O', 'Ù' => 'U', 'Ñ' => 'N']));
    }
    /** Las palabras de un nombre, sin acentos ni signos y en orden alfabético: «OCHOA MIRELES LUCIA» y «Lucía Ochoa Mireles» son lo mismo. Sin el «C.» o el «ING.» de adelante */
    private static function palabras(string $t): array {
        $p = array_values(array_filter(explode(' ', (string)preg_replace('/[^A-Z]+/', ' ', self::sinAcentos($t))), 'strlen'));
        if (count($p) > 2 && in_array($p[0], ['C', 'SR', 'SRA', 'SRTA', 'ING', 'LIC', 'ARQ', 'DR', 'DRA', 'TEC', 'MTRO', 'MTRA', 'PROF'], true)) array_shift($p);
        $p = array_map(fn($x) => self::ABREVIADAS[$x] ?? $x, array_values(array_filter($p, fn($x) => !in_array($x, ['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y'], true))));
        sort($p);
        return $p;
    }
    /** Un signo entre letras puede ser la Ñ (así la escribe el SUA: «TREVI/O»; en otros, «TREVI#O», «TREVI&O» o «TREVI?O») o sólo la separación («OLVERA/TREVI#O/BRENDA»): el texto de cada una de las formas */
    public static function formas(string $t): array {
        $q = preg_split('/(?<=\p{L})[\/#&?|~^\\\\\x{FFFD}](?=\p{L})/u', $t) ?: [$t]; $n = min(count($q) - 1, 5); $f = [];
        for ($m = 0; $m < 1 << $n; $m++) {
            $x = $q[0]; foreach (array_slice($q, 1) as $i => $w) $x .= ($i < $n && $m >> $i & 1 ? 'Ñ' : ' ') . $w;
            $f[] = $x;
        }
        return $f;
    }
    private static function lecturas(string $t): array {
        static $ya = []; if (isset($ya[$t])) return $ya[$t]; if (count($ya) > 5000) $ya = [];
        return $ya[$t] = array_map([self::class, 'palabras'], self::formas($t));
    }
    /** Un nombre registrado, como puede venir en la hoja: sus palabras y, si lleva Ñ, también con un hueco en su lugar («TREVI O») o sin ella («TREVIO») */
    private static function nombres(string $t): array {
        $r = [self::palabras($t)];
        foreach ([' ', ''] as $x) if (($h = (string)preg_replace('/[Ññ]|[Nn]\x{0303}/u', $x, $t)) !== $t) $r[] = self::palabras($h);
        return $r;
    }
    /** Cómo suena una palabra: LUIZ y LUIS, ERICK y ERIK, YVAN e IVAN, MATTA y MATA, HELENA y ELENA */
    private static function suena(string $w): string {
        static $ya = []; if (isset($ya[$w])) return $ya[$w]; if (count($ya) > 5000) $ya = [];
        return $ya[$w] = (string)preg_replace('/(.)\1+/', '$1', strtr(preg_replace(['/^(DELA|DELOS|DELAS|DEL|DE)(?=[A-Z]{4})/', '/CK/', '/PH/', '/CH/', '/H/'], ['', 'C', 'F', '#', ''], $w), ['Z' => 'S', 'V' => 'B', 'Y' => 'I', 'K' => 'C', 'W' => 'U']));
    }
    /** ¿Dos palabras son la misma con un error? Suenan igual, una es el principio de la otra (un nombre cortado: «ESTEB») o les cambia una letra (si alguna tiene cinco o más) */
    private static function casi(string $x, string $y): bool {
        $a = strlen($x); $b = strlen($y); if ($a < 2 || $b < 2) return false;
        return self::suena($x) === self::suena($y) || (min($a, $b) >= 3 && (str_starts_with($x, $y) || str_starts_with($y, $x))) || (max($a, $b) >= 5 && abs($a - $b) < 2 && levenshtein($x, $y) <= 1);
    }
    /** igual | parecido | ''. $nom: lo que da nombres() */
    private static function como(array $nom, string $t): string {
        $r = '';
        foreach (self::lecturas($t) as $x) { if ($nom[0] && in_array($x, $nom, true)) return 'igual'; if (self::parecidos($nom[0], $x)) $r = 'parecido'; }
        // Un nombre largo pudo quedar cortado a media palabra («…JOSE MARIA D», «…PERLA YA»): se prueba sin ese pedazo
        if ($r === '' && preg_match('/^(.{15,})\s\S{1,2}$/u', trim($t), $m)) foreach (self::lecturas($m[1]) as $x) if (self::parecidos($nom[0], $x)) $r = 'parecido';
        return $r;
    }
    /** ¿Los dos nombres son de la misma persona? igual | parecido | '' : lo mismo que en la lista, para el nombre de un documento (Documental::mismoNombre) */
    public static function comparar(string $registrado, string $leido): string { return self::como(self::nombres($registrado), $leido); }
    /** ¿Se parecen? Cada palabra del nombre más corto (dos o más) está en el otro, igual o casi (casi: «OCHOA» y «OCHOAS», «LUIS» y «LUIZ»); una inicial vale por la palabra que empieza así («RAMIRO E») */
    private static function parecidos(array $a, array $b): bool {
        [$c, $l] = count($a) <= count($b) ? [$a, $b] : [$b, $a];
        if (count($l) - count($c) > 2) return false;
        usort($c, fn($x, $y) => strlen($y) <=> strlen($x)); $n = 0;            // las palabras completas primero; las iniciales, con lo que sobre
        foreach ($c as $x) {
            $k = array_search($x, $l, true); $completa = strlen($x) > 1;
            if ($k === false) foreach ($l as $i => $y) if (self::casi($x, $y)) { $k = $i; break; }
            if ($k === false) { $completa = false; foreach ($l as $i => $y) if ((strlen($x) === 1 || strlen($y) === 1) && $x[0] === $y[0]) { $k = $i; break; } }
            if ($k === false) return false;
            unset($l[$k]); if ($completa) $n++;
        }
        if ($n < 2) return false;
        return true;
    }
    /** El nombre en una sola forma, para comparar muchos: dos que se escriben igual (sin acentos, en otro orden) dan lo mismo */
    public static function clave(string $nombre): string { return implode(' ', self::palabras($nombre)); }
    /**
     * [e, texto, renglón]: si (está) | duda (se parece, o el nombre es igual y el NSS no) | no. $p: nombre, nss, curp. $l: los renglones leídos. $usados: los que ya son de alguien más.
     * Con su NSS o su CURP también se pide que el nombre sea el suyo («VILLARREAL DUARTE RAMIRO E.» sí): dos hermanos comparten los apellidos, y la empresa puede escribirle a uno el NSS del otro.
     */
    public static function buscar(array $p, array $l, array $usados = []): array {
        $nss = (string)($p['nss'] ?? ''); $curp = (string)($p['curp'] ?? ''); $nom = self::nombres((string)$p['nombre']); $ajeno = $otro = ''; $dos = false;
        foreach ($l as $i => $x) {
            $por = $nss !== '' && $x[1] === $nss ? 'NSS' : ($curp !== '' && $x[2] === $curp ? 'CURP' : ''); if ($por === '') continue;
            if ($x[0] === '' || self::como($nom, $x[0]) !== '') { if (isset($usados[$i])) { $dos = true; continue; } return ['si', 'Con su ' . $por, $i]; }
            $ajeno = $ajeno ?: 'Su ' . $por . ' viene a nombre de «' . $x[0] . '»';      // es el de alguien más: no dice que venga esta persona
        }
        foreach ($l as $i => $x) if (self::como($nom, $x[0]) === 'igual') {
            // (un número que no cuadra con su dígito verificador está mal copiado: no dice que sea otra persona)
            $on = $nss !== '' && $x[1] !== '' && $x[1] !== $nss && Documental::nssValido($x[1]);
            if ($on || ($curp !== '' && $x[2] !== '' && $x[2] !== $curp && Documental::problemaCurp($x[2]) === '')) { $otro = $on ? 'Su nombre viene con otro NSS (termina en ' . substr($x[1], -4) . ')' : 'Su nombre viene con otra CURP'; continue; }
            if (isset($usados[$i])) { $dos = true; continue; }
            return ['si', 'Con su nombre', $i];
        }
        if ($dos) return ['duda', 'Hay otra persona registrada con su nombre y aquí sólo viene una', -1];
        if ($otro !== '') return ['duda', $otro, -1];
        foreach ($l as $i => $x) if (self::como($nom, $x[0]) === 'parecido') return ['duda', 'Viene como «' . $x[0] . '»', $i];
        return ['no', $ajeno !== '' ? $ajeno : 'No aparece', -1];
    }
    /**
     * Todo el personal contra un documento. $ia: su análisis (o null); $aprobado: cuándo se aprobó ('' si todavía no). ['modo', 'leida' (¿se leyó la lista?), 'lista'
     * (cuántos trae), 'total', 'estan', 'filas' => [{id, nombre, e: si | marca | duda | no | ver (se registró después de aprobarlo a mano: falta buscarla) | '' (sin leer),
     * tx, m: lo marcó una persona}], 'otros' (cuántos trae que no están registrados)]
     */
    public static function cruce(string $modo, ?array $ia, array $personas, array $l, array $si, string $aprobado = ''): array {
        $leida = $ia !== null && ($ia['estado'] ?? '') === 'ok' && isset($ia['datos']['lista']);
        $r = ['modo' => $modo, 'leida' => $leida, 'lista' => $leida ? count($l) : 0, 'total' => count($personas), 'estan' => 0, 'filas' => [], 'otros' => 0];
        // Cada renglón cubre a UNA persona: primero, a quien viene con su NSS o su CURP; luego, por el nombre, a la que se registró antes
        $desde = fn($p) => max((string)($p['creado'] ?? ''), (string)($p['regreso'] ?? '')); $usados = [];
        $nssL = array_flip(array_filter(array_column($l, 1), 'strlen')); $curpL = array_flip(array_filter(array_column($l, 2), 'strlen'));
        $num = fn($p) => isset($nssL[(string)($p['nss'] ?? '')]) || isset($curpL[(string)($p['curp'] ?? '')]) ? 0 : 1;
        usort($personas, fn($a, $b) => [$num($a), $desde($a), (int)$a['id']] <=> [$num($b), $desde($b), (int)$b['id']]);
        foreach ($personas as $p) {
            $m = $si[(int)$p['id']] ?? null;
            [$e, $tx, $i] = $leida && $l ? self::buscar($p, $l, $usados) : ['', '', -1];
            if ($e === 'si') $usados[$i] = true;
            if ($m && $m[2] === 'no') { $e = 'no'; $tx = 'No está: lo marcó ' . $m[0]; }
            elseif ($m && $e !== 'si') { $e = 'marca'; $tx = 'Lo marcó ' . $m[0]; }
            else $m = null;
            // Quien aprobó tuvo a la vista a los que ya estaban. A quien llegó (o regresó) después no lo vio nadie: si no viene claro, espera a que alguien la busque
            if ($modo === 'S' && $aprobado !== '' && $desde($p) > $aprobado && ($e === 'duda' || $e === '')) { $tx = 'Se registró después de aprobarlo' . ($e === 'duda' ? ' · ' . $tx : ''); $e = 'ver'; }
            if (!in_array($e, ['', 'no', 'ver'], true)) $r['estan']++;
            $r['filas'][] = ['id' => (int)$p['id'], 'nombre' => (string)$p['nombre'], 'e' => $e, 'tx' => $tx, 'm' => $m !== null];
        }
        if ($leida && $l) $r['otros'] = max(0, count($l) - count(array_filter($r['filas'], fn($f) => $f['e'] === 'si' || $f['e'] === 'duda')));
        // Primero quien falta: es lo que hay que ver
        $o = ['no' => 0, 'ver' => 1, 'duda' => 2, '' => 3, 'marca' => 4, 'si' => 5];
        usort($r['filas'], fn($a, $b) => [$o[$a['e']], $a['nombre']] <=> [$o[$b['e']], $b['nombre']]);
        return $r;
    }
    /** Lo que dice el cruce, como un hallazgo más de la lectura. [[nivel, texto]…] */
    public static function hallazgos(array $c): array {
        if (!$c['leida']) return [];
        if (!$c['lista']) return $c['modo'] === 'S' ? [['mal', 'No trae la lista del personal: sube el documento donde vienen los nombres.']] : [['bien', 'No trae nombres del personal.']];
        if (!$c['total']) return [['bien', 'Trae ' . $c['lista'] . ($c['lista'] === 1 ? ' persona' : ' personas') . '. Todavía no hay nadie registrado.']];
        $de = fn($e) => array_values(array_map(fn($f) => $f['nombre'], array_filter($c['filas'], fn($f) => $f['e'] === $e)));
        $no = $de('no'); $du = array_values(array_filter($c['filas'], fn($f) => $f['e'] === 'duda')); $h = [];
        $lista = fn(array $x) => implode(', ', array_slice($x, 0, 6)) . (count($x) > 6 ? ' y ' . (count($x) - 6) . ' más' : '');
        if ($no) $h[] = count($no) === $c['total'] ? [$c['modo'] === 'S' ? 'mal' : 'duda', $c['total'] === 1 ? 'No aparece ' . $no[0] . '.' : 'No aparece ninguna de las ' . $c['total'] . ' personas registradas.']
                                                   : ['duda', 'No ' . (count($no) === 1 ? 'aparece' : 'aparecen') . ' ' . count($no) . ' de ' . $c['total'] . ': ' . $lista($no) . '.'];
        // (cuidado 65) de quien viene en el de otra empresa de su cadena, en cuál
        foreach (array_slice(array_filter($c['filas'], fn($f) => ($f['otra'] ?? '') !== ''), 0, 4) as $f) $h[] = ['duda', $f['nombre'] . ' viene en el de «' . $f['otra'] . '»: regístrala con esa empresa.'];
        foreach (array_slice($du, 0, 4) as $f) $h[] = ['duda', $f['nombre'] . ': ' . mb_strtolower(mb_substr($f['tx'], 0, 1)) . mb_substr($f['tx'], 1) . '.'];
        $ver = $de('ver'); if ($ver) $h[] = ['duda', 'Falta buscar a ' . $lista($ver) . ': se ' . (count($ver) === 1 ? 'registró' : 'registraron') . ' después de aprobarlo.'];
        if (!$no && !$du && !$ver) $h[] = ['bien', $c['total'] === 1 ? 'Aparece la persona registrada.' : 'Aparecen las ' . $c['total'] . ' personas registradas.'];
        return $h;
    }
    /** El análisis con lo del personal de este momento: sus hallazgos y su dictamen */
    public static function enIa(?array $ia, ?array $c): ?array {
        if (!$ia || !$c || ($ia['estado'] ?? '') !== 'ok') return $ia;
        $h = array_merge(self::hallazgos($c), $ia['hallazgos']); $o = ['mal' => 0, 'duda' => 1, 'bien' => 2];
        usort($h, fn($a, $b) => $o[$a[0]] <=> $o[$b[0]]);
        $n = array_column($h, 0);
        $ia['hallazgos'] = $h;
        $ia['veredicto'] = in_array('mal', $n, true) ? 'mal' : (in_array('duda', $n, true) ? 'duda' : 'bien');
        $ia['texto'] = Documental::VEREDICTOS[$ia['veredicto']];
        return $ia;
    }
}
