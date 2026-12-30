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
    public const MAX = 5000;                     // nombres por documento (de un PDF con letras se leen, a lo más, unos 4,000: LectorPdf::MAX_LETRAS; cortada, a los demás se les diría «no aparece»)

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
    /**
     * La copia del preciso, sin perder a quien sólo vio el económico: cada uno se puede saltar un renglón distinto, y quien se registre después se busca aquí. De los que traen un número bueno, los que no estén; de los demás,
     * los que no se parezcan a ninguno (el mismo renglón mal copiado contaría dos veces). El mismo número con OTRO nombre no es el mismo renglón: al preciso también se le cruzan (30/12/2026: se perdía a quien ya aparecía)
     */
    public static function juntar(array $nueva, array $antes): array {
        $ya = []; foreach ($nueva as $i => $x) foreach ([1, 2] as $k) if ($x[$k] !== '') $ya[$x[$k]][] = $i;
        $mas = [];
        foreach ($antes as $x) {
            $n = self::nombres((string)$x[0]);
            foreach ([1, 2] as $k) foreach ($x[$k] !== '' ? $ya[$x[$k]] ?? [] : [] as $i) {
                if (trim((string)$nueva[$i][0]) === '') $nueva[$i][0] = $x[0];                    // vino sólo el número: el nombre, de la otra copia
                if (self::como($n, (string)$nueva[$i][0]) !== '') continue 3;
            }
            if (!Documental::nssValido((string)$x[1]) && ($x[2] === '' || Documental::problemaCurp((string)$x[2]) !== '')) foreach ($nueva as $y) if (self::como($n, (string)$y[0]) !== '') continue 2;
            $mas[] = $x;
        }
        return array_merge($nueva, $mas);
    }
    /** Las listas de varios PDF en una, sin renglones iguales */
    private static function sumar(array $l): array { return self::limpiar(array_map(fn($x) => ['nombre' => $x[0], 'nss' => $x[1], 'curp' => $x[2]], $l)); }
    /** Con esto empieza $no (deTexto) si el PDF trae letras que en la hoja no se ven, o no se sabe: al modelo también le llegan */
    public const ESCONDIDOS = 'Trae letras que no se ven bien.';
    /**
     * La lista de un PDF con letras (el SUA como lo exporta el programa del IMSS): la lee la plataforma, exacta y sin costo (api/LectorPdf.php, cuidado 73). ['personas', 'arriba' => lo que dice antes de la
     * lista, de cada archivo, 'pago' => el comprobante de pago (lo que da pago(); '' si no se ve), 'resto' => las hojas de las que no salió así: la foto del comprobante, un escaneo…]. null si no salió de ninguna: la copia el lector. $no: por qué no se confió en uno
     * que sí traía personas (sin datos de nadie), para ajustarlo con los primeros SUA de verdad. $rfc: el de la empresa registrada; 'ajenos' => los de otras empresas, cuya gente no cuenta
     */
    public static function deTexto(array $hojas, string &$no = '', string $rfc = ''): ?array {
        $l = $resto = $arriba = $solos = $dentro = $listas = []; $esc = false;
        foreach ($hojas as $h) {
            $r = null;
            if (($h['tipo'] ?? '') === 'pdf') try { $r = LectorPdf::lista((string)$h['ruta']); } catch (\Throwable $e) { error_log('[LectorPdf] ' . $e->getMessage()); }
            if ($r && $r['ok']) foreach ($r['empresas'] as $x => $q) $listas[(string)$x][] = [$h, ['encabezado' => $q['encabezado'], 'personas' => array_values($q['personas'])] + $r];      // un mismo PDF puede traer el SUA de dos empresas
            elseif ($r && $r['claro'] && !$r['personas'] && self::dicePago($r['texto'])) $solos[] = [$h, $r['texto']];
            else { $resto[] = $h; if ($r && $r['personas']) $no = mb_substr((string)preg_replace('/\s*\([^)]*\)/u', '', (string)$r['por_que']), 0, 160); $esc = $esc || !empty($r['escondidos']); }
        }
        if ($esc) $no = trim(self::ESCONDIDOS . ' ' . $no);
        // La gente de OTRA empresa no cuenta aquí (el contratista juntó su SUA y el de su subcontratada): vale la de la empresa registrada o, si no se sabe su RFC, la del primer archivo
        // (de una que no dice su RFC no se sabe que sea de otra: cuenta. Si ninguna es la registrada, y su RFC sí se sabe, es la que no lo dice)
        $rfc = mb_strtoupper((string)preg_replace('/[^A-Za-z0-9Ññ&]+/u', '', $rfc)); $de = $rfc !== '' && isset($listas[$rfc]) ? $rfc : ($rfc !== '' && isset($listas['']) ? '' : (string)(array_values(array_filter(array_map('strval', array_keys($listas))))[0] ?? ''));
        foreach (array_merge($listas[$de] ?? [], $de !== '' ? $listas[''] ?? [] : []) as [$h, $r]) {
            $l = array_merge($l, $r['personas']); $arriba[] = (string)$r['encabezado']; foreach (explode("\f", $r['texto']) as $p) if (self::dicePago($p)) $dentro[] = $p;
            if ($r['imagen'] >= .05) $resto[] = $h;      // trae algo pegado como imagen (el alta de alguien nuevo, la foto del pago): la lista vale, pero lo pegado lo ve el lector
        }
        $ajenos = array_values(array_filter(array_diff(array_map('strval', array_keys($listas)), [$de])));
        // El comprobante de pago, en el mismo PDF o aparte, también con letras: tiene que ser de esa empresa y de ese mes. Uno aparte del que no se puede saber, lo ve el lector
        $c = implode("\n", $arriba); $pagos = []; foreach ($dentro as $p) $pagos[] = self::pago($p, $c);
        foreach ($solos as [$h, $t]) if (($x = self::pago($t, $c)) === 'duda') $resto[] = $h; else $pagos[] = $x;
        $pago = in_array('si', $pagos, true) ? 'si' : (in_array('duda', $pagos, true) ? 'duda' : ($pagos[0] ?? ''));
        $l = $arriba ? self::sumar($l) : [];
        return $l ? ['personas' => $l, 'arriba' => $arriba, 'pago' => $pago, 'resto' => $resto, 'ajenos' => $ajenos] : null;
    }
    /** Lo que sólo pasa cuando ya se pagó */
    private const PAGADO = '/IMPORTE PAGADO|\bPAGAD[AO]S?\b|PAGO (?:REALIZADO|EXITOSO|APLICADO|RECIBIDO)|FECHA Y HORA DEL? PAGO/';
    /** En mayúsculas, sin acentos y sin lo que sólo MENCIONA un pago: «no es un comprobante de pago», «al pagar, su banco le entregará un comprobante de pago», «una vez pagado…». No lo prueba: lo dice la hoja para ir a pagar */
    private static function sinPromesas(string $t): string {
        $t = (string)preg_replace('/\b(UNA?|SU|EL|LA|DEL?|COMO)[ \t]*\n\s*/', '$1 ', self::sinAcentos($t));      // un renglón cortado a media frase
        return (string)preg_replace(['/\b(?:NO (?:ES|SIRVE|VALE|CONSTITUYE|REPRESENTA|EQUIVALE|SUSTITUYE)|CONSERVE|GUARDE|PRESENTE|SOLICITE|ENTREGUE|IMPRIMA|ADJUNTE|ANEXE|OBTENGA|SUBA|EXIJA|PIDA|RECOJA|DESCARGUE|(?:ENTREGA|RECIBI|EMITI|GENERA|OBTEND|DEBE|POD|TEND)RAN?)\b[^.\n]{0,60}?(?:COMPROBANTE|RECIBO)(?: BANCARIO)? DE PAGO/',
            '/\b(?:SER|SEA|HAYA|HABER|UNA VEZ|DESPUES DE|CUANDO ESTE)(?: SIDO)? PAGAD[AO]S?\b/'], ' ', $t);
    }
    /** ¿El texto es, o trae, el comprobante de que se pagó? («total a pagar», la línea para ir a pagar o una «fecha de pago» sola no lo son: también las puede traer el resumen de la cédula) */
    private static function dicePago(string $t): bool {
        $t = self::sinPromesas($t);
        // Rechazado, programado, pendiente de aplicarse: no se ha pagado
        if (preg_match('/\b(?:RECHAZAD[AO]|DECLINAD[AO]|CANCELAD[AO]|DEVUELT[AO]|PROGRAMAD[AO]|FONDOS INSUFICIENTES|NO (?:SE )?(?:REALIZ|PROCES|APLIC)\w*|(?:NO|SIN)(?: HAN?(?: SIDO)?)? PAGA(?:R|D[AO]S?)|(?:PENDIENTE|EN ESPERA|POR) (?:DE |POR )?(?:PAG|APLIC|PROCES|AUTORIZ|CONFIRM|LIQUID)\w*)\b/', $t) || preg_match('/IMPORTE PAGADO\s*:?\s*\$?\s*0(?:[.,]0+)?(?![\d.,])/', $t)) return false;
        return preg_match('/(?:COMPROBANTE|RECIBO)(?: BANCARIO)? DE PAGO/', $t) === 1 || preg_match(self::PAGADO, $t) === 1;
    }
    /**
     * El comprobante de pago que trae ese texto, ¿es el de la cédula? ($c: lo que ella dice arriba de la lista) 'si' | 'duda' (se pagó algo, pero no se puede saber de quién o de qué mes) | 'otra' (de otro registro patronal) |
     * «AAAA-MM» (es de ese otro mes) | «AAAA-MM-DD» (se pagó ese día, antes de que terminara el mes de la cédula). (30/12/2026: con uno viejo, siempre el mismo, salía «todo cuadra» sin haber pagado). A la duda la ve el lector, por
     * dos centavos, o AVBA: aquí sólo se dice que sí cuando es claro
     */
    private static function pago(string $t, string $c): string {
        $t = self::sinPromesas($t); $c = self::sinAcentos($c); $mes = Documental::periodoDe($c);
        $son = fn(string $r, string $x): array => preg_match_all($r, $x, $m) ? array_unique(array_map(fn($y) => str_replace(['-', ' '], '', $y), $m[0])) : [];
        $reg = '/(?<![A-Z0-9])[A-Z]\d{2}[- ]?\d{5}[- ]?\d{2}[- ]?\d(?![A-Z0-9])/'; $rfc = '/(?<![A-Z0-9])[A-Z&]{3,4}[- ]?\d{6}[- ]?[A-Z0-9]{3}(?![A-Z0-9])/';
        $otros = array_diff($son($reg, $t), $son($reg, $c)); $mio = array_intersect($son($reg, $t), $son($reg, $c)) || array_intersect($son($rfc, $t), $son($rfc, $c));
        if ($otros) return $mio ? 'duda' : 'otra';
        if (!$mio || $mes === '') return 'duda';
        // De qué mes dice que es («Periodo de pago: Febrero-2026», «2026-02»); el de la propia cédula («Periodo de Proceso») no cuenta. Un «06-2026» puede ser el sexto bimestre: para decir que es de otro mes, sólo el nombre es seguro
        $per = preg_match_all('/PERIODO(?! DE PROCESO)[^\n:\d]{0,28}:?\s*((?:DE )?[A-Z]{3,10}[-\/ ]+(?:DE )?20\d\d|20\d\d[-\/ ]?\d{2}(?!\d)|\d{1,2}[-\/ ]20\d\d)/', $t, $m) ? array_values(array_unique(array_filter(array_map(fn($x) => Documental::mesDe((string)preg_replace(['/^DE /', '/^(20\d\d)(\d\d)$/'], ['', '$1-$2'], $x)), $m[1])))) : [];
        $nombre = array_values(array_filter($per, fn($x) => $x !== $mes && preg_match('/PERIODO(?! DE PROCESO)[^\n:\d]{0,28}:?\s*(?:DE )?[A-Z]{3,10}[-\/ ]+(?:DE )?20\d\d/', $t))); if ($nombre && !in_array($mes, $per, true)) return $nombre[0];
        if ($per && !array_intersect($per, [$mes, sprintf('%s-%02d', substr($mes, 0, 4), (int)ceil((int)substr($mes, 5) / 2))])) return 'duda';
        // Cuándo se pagó: después de que terminó ese mes, y no en el futuro. Sólo las fechas que dicen ser del pago: una «Fecha:» suelta puede ser la de impresión (uno viejo, vuelto a imprimir hoy)
        $d = preg_match_all('/FECHA(?: Y HORA)? (?:DEL? |DE LA )?(?:PAGO|OPERACION|APLICACION|TRANSACCION|MOVIMIENTO|COBRO|CARGO)\s*:?\s*(\d{1,2}\s*[-\/. ]\s*(?:DE )?(?:\d{1,2}|[A-Z]{3,10})\s*[-\/. ]\s*(?:DEL? )?20\d\d|20\d\d-\d\d-\d\d)/', $t, $m) ? array_values(array_filter(array_map(fn($x) => Documental::diaDe($x), $m[1]))) : [];
        // Cuánto se pagó, y que no sea cero. Nombrar el mes no prueba nada: también lo dice la hoja para ir a pagar, aunque hable de un «periodo pagado», de un «saldo pagado» o de «si ya fue pagado»
        $ya = preg_match('/\b(?:IMPORTE|MONTO|TOTAL|CANTIDAD) PAGAD[OA]\s*:?\s*(?:MXN|M\.?N\.?)?\s*\$?\s*(?=[\d.,]*[1-9])\d/', $t) === 1; if (!$d) return $ya && in_array($mes, $per, true) ? 'si' : 'duda';
        if (max($d) > date('Y-m-d', ControlAccesos::ahora())) return 'duda';
        if (substr(max($d), 0, 7) <= $mes) return max($d);
        return substr(min($d), 0, 7) > $mes && ($ya || !preg_match('/\bLIMITE\b|\bA PAGAR\b|\bPAGUE\b|\bVENCE\b|\bVENCIMIENTO\b|\bVIGEN(?:TE|CIA)\b/', $t)) ? 'si' : 'duda';
    }
    /** Un renglón en un solo texto → sus tres partes, vengan en el orden que vengan y con los guiones que traigan */
    public static function partir(string $t): array {
        $nss = $curp = '';
        if (preg_match('/(?<![0-9A-Za-zÑñ])([A-Z]{4})[ \-]?(\d{6})[ \-]?([HMX][A-Z]{5})[ \-]?([A-Z\d]\d)(?![0-9A-Za-zÑñ])/iu', $t, $x)) { $curp = $x[1] . $x[2] . $x[3] . $x[4]; $t = str_replace($x[0], ' ', $t); }
        if (preg_match('/(?<!\d)\d(?:[ .\-]{0,2}\d){10}(?!\d)/', $t, $x)) { $nss = $x[0]; $t = str_replace($x[0], ' ', $t); }
        // Lo demás que traiga números no es parte del nombre: una CURP mal escrita («SICO9OO214HDGFRM05»), un RFC, una clave. Se quita la palabra completa, no sólo los números (dejaba sus letras en el nombre y la persona «no aparecía»);
        // de «1.PEREZ» o «PEREZ2», sólo el número
        $t = (string)preg_replace_callback('/\S*\d\S*/u', fn($m) => preg_match('/^(?:\d{1,3}[.)\-]*)?(\p{L}[\p{L}.\'’´-]{2,}?)[.,(]*\d{0,2}[).]*$/u', $m[0], $y) ? $y[1] : ' ', $t);
        return ['nombre' => trim((string)preg_replace(['/\b(NSS|CURP|RFC)\b:?/iu', '/\s+/u'], ' ', $t), " \t|,;:.-–—"), 'nss' => $nss, 'curp' => $curp];
    }
    /** Lo que contestó, limpio. [[nombre, nss, curp]…] sin repetidos. $solos: los que se registraron con un solo nombre, porque así dice su pasaporte (cuidado 74) */
    public static function limpiar($l, array $solos = []): array {
        $out = []; $ya = []; $solos = array_map([self::class, 'clave'], $solos);
        foreach (is_array($l) ? $l : [] as $x) {
            if (!is_array($x)) $x = self::partir(is_scalar($x) ? (string)$x : '');
            $t = fn($k) => is_scalar($x[$k] ?? '') ? (string)($x[$k] ?? '') : '';
            $nom = mb_substr(trim((string)preg_replace('/\s+/u', ' ', strtr(textoLibre($t('nombre'), 150), ['$' => ' ', '*' => ' ', '_' => ' ']))), 0, 150);
            $nss = (string)preg_replace('/\D+/', '', $t('nss')); if (strlen($nss) !== 11) $nss = '';
            $curp = strtoupper((string)preg_replace('/[^A-Za-z0-9]+/', '', $t('curp'))); if (strlen($curp) !== 18) $curp = '';
            // Un renglón de una sola palabra es un encabezado o un puesto («SOLDADOR»), salvo que alguien se haya registrado así. Un «no aplica» tampoco es nadie
            if ($nss === '' && $curp === '' && (Documental::relleno($nom) || (count(self::palabras($nom)) < 2 && !in_array(self::clave($nom), $solos, true)))) continue;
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
    private static function sinAcentos(string $t, bool $deFuera = false): string {
        $t = strtr($t, ($deFuera ? [] : ['Ã' => ' ', 'ã' => ' ']) + ['Ã‘' => 'N', 'Ã±' => 'n', '¥' => 'N', '¤' => 'N', 'Ð' => 'N', 'ð' => 'N']);
        // También las letras de otros países (cuidado 74): «GONÇALVES», «WÓJCIK». Una «Ã» sola es casi siempre una Ñ mal convertida («MUÃ OZ»): un hueco, salvo al comparar a un extranjero («JOÃO»)
        return letrasLatinas(strtr(mb_strtoupper($t, 'UTF-8'), ['Ñ' => 'N']));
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
        static $ya = []; if (isset($ya[$t])) return $ya[$t]; if (count($ya) > 12000) $ya = [];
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
    public static function comparar(string $registrado, string $leido, bool $extranjero = false): string {
        $r = self::como(self::nombres($registrado), $leido); if (!$extranjero || $r === 'igual') return $r;
        // De otros países, el mismo nombre viene junto o separado («Al-Fayed», «ALFAYED»; «Xiao Ming», «XIAOMING») y con dos letras por una («Müller», «MUELLER»; «Åkesson», «AAKESSON»). Sólo para los extranjeros (cuidado 74)
        $a = self::escrituras($registrado); $b = self::escrituras($leido); if (!$a || !$b) return $r;
        foreach ($a as $x) if ($x && in_array($x, $b, true)) return 'igual';
        // Un solo nombre: «SUHARTO SUHARTO» y «FNU SUHARTO» son él; de «BUDI SUHARTO» no se sabe
        $u = fn(array $x): array => array_values(array_unique($x)); if ($r === '' && min(count($u($a[0])), count($u($b[0]))) < 2) return $a[0] && $u($a[0]) === $u($b[0]) ? 'igual' : '';
        // Juntar dos palabras sólo sirve para decir que es IGUAL: con el principio de una pegada, «JAN VAN DER BERG» se parecía a «PIET VAN DER BERG» y entraba con la carta del otro. Un pasaporte con más nombres de los que
        // se registraron sí se parece
        [$c, $l] = count($a[0]) <= count($b[0]) ? [$a[0], $b[0]] : [$b[0], $a[0]];
        return $r === '' && (self::parecidos($c, $l) || !array_diff($c, $l)) ? 'parecido' : $r;
    }
    /** Lo que en una visa o en una lista de asegurados acompaña al nombre («Mr.», «Herr», «Titular», «DOB»; FNU y LNU quieren decir «sin nombre» y «sin apellido») */
    private const NO_ES_NOMBRE = ['MR', 'MRS', 'MS', 'MISS', 'HERR', 'FRAU', 'SR', 'SRA', 'DR', 'ING', 'DIPL', 'TITULAR', 'ASEGURADO', 'ASEGURADA', 'INSURED', 'EMPLOYEE', 'NAME', 'DOB', 'PASSPORT', 'PASAPORTE', 'FNU', 'LNU'];
    /** Las otras maneras de escribir un nombre de otro país: con cada par de palabras seguidas junto, y sin las letras dobles */
    private static function escrituras(string $t): array {
        $t = (string)preg_replace('/^\s*[PVIAC][A-Z<][A-Z<]{3}(?=[A-Z<]+<<)/', '', $t);      // el renglón de abajo de un pasaporte tal cual: «P<USASMITH<<JOHN<MICHAEL<<<<»
        $w = array_values(array_filter(explode(' ', (string)preg_replace('/[^A-Z]+/', ' ', self::sinAcentos($t, true))), 'strlen')); $w = array_slice(array_values(array_diff($w, self::NO_ES_NOMBRE)) ?: $w, 0, 8); $r = [];
        for ($i = -1; $i < count($w) - 1; $i++) {
            $x = $w; if ($i >= 0) array_splice($x, $i, 2, [$w[$i] . $w[$i + 1]]);
            $r[] = self::palabras(strtr(implode(' ', $x), ['AE' => 'A', 'OE' => 'O', 'UE' => 'U', 'AA' => 'A']));
        }
        return $r;
    }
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
     * [e, texto, renglón]: si (está) | duda (se parece, o el nombre es igual y el NSS no) | no. $p: nombre, nss, curp y si es extranjero. $l: los renglones leídos. $usados: los que ya son de alguien más.
     * Con su NSS o su CURP también se pide que el nombre sea el suyo («VILLARREAL DUARTE RAMIRO E.» sí): dos hermanos comparten los apellidos, y la empresa puede escribirle a uno el NSS del otro.
     */
    public static function buscar(array $p, array $l, array $usados = []): array {
        $nss = (string)($p['nss'] ?? ''); $curp = (string)($p['curp'] ?? ''); $nom = self::nombres((string)$p['nombre']); $ajeno = $otro = ''; $dos = false;
        $como = !empty($p['extranjero']) ? fn(string $t): string => self::comparar((string)$p['nombre'], $t, true) : fn(string $t): string => self::como($nom, $t);
        foreach ($l as $i => $x) {
            $por = $nss !== '' && $x[1] === $nss ? 'NSS' : ($curp !== '' && $x[2] === $curp ? 'CURP' : ''); if ($por === '') continue;
            if ($x[0] === '' || $como($x[0]) !== '') { if (isset($usados[$i])) { $dos = true; continue; } return ['si', 'Con su ' . $por, $i]; }
            $ajeno = $ajeno ?: 'Su ' . $por . ' viene a nombre de «' . $x[0] . '»';      // es el de alguien más: no dice que venga esta persona
        }
        foreach ($l as $i => $x) if ($como($x[0]) === 'igual') {
            // (un número que no cuadra con su dígito verificador está mal copiado: no dice que sea otra persona)
            $on = $nss !== '' && $x[1] !== '' && $x[1] !== $nss && Documental::nssValido($x[1]);
            if ($on || ($curp !== '' && $x[2] !== '' && $x[2] !== $curp && Documental::problemaCurp($x[2]) === '')) { $otro = $on ? 'Su nombre viene con otro NSS (termina en ' . substr($x[1], -4) . ')' : 'Su nombre viene con otra CURP'; continue; }
            if (isset($usados[$i])) { $dos = true; continue; }
            return ['si', 'Con su nombre', $i];
        }
        if ($dos) return ['duda', 'Hay otra persona registrada con su nombre y aquí sólo viene una', -1];
        if ($otro !== '') return ['duda', $otro, -1];
        foreach ($l as $i => $x) if ($como($x[0]) === 'parecido') return ['duda', 'Viene como «' . $x[0] . '»', $i];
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
    /** (cuidado 73) Falta volver a buscar a quien no aparece, porque la lista la copió la lectura sencilla: se está haciendo ('segunda') o se hace en cuanto se pueda ('luego'). Mientras, nadie «no viene» */
    public static function pendiente(array $c): bool { return !empty($c['segunda']) || !empty($c['luego']); }
    /** Lo que dice el cruce, como un hallazgo más de la lectura. [[nivel, texto]…] */
    public static function hallazgos(array $c): array {
        if (!$c['leida'] || !empty($c['callar'])) return [];      // (está mal por otra cosa, o ya se regresó: no se busca mejor, y lo que no vio la lectura barata no se afirma)
        if (!$c['total'] && !empty($c['extranjeros'])) return [['bien', 'Todo el personal registrado es extranjero: no se le busca aquí.']];      // (cuidado 74)
        $busca = self::pendiente($c);
        if (!$c['lista'] && $busca) return [['duda', 'Falta volver a buscar la lista del personal, con más cuidado.']];
        if (!$c['lista'] && !empty($c['sencilla'])) return [['duda', 'No se vio la lista del personal: hay que buscarla en la hoja. Si no la trae, sube el documento donde vienen los nombres.']];
        if (!$c['lista'] && $c['total'] && $c['estan'] === $c['total']) return [['bien', $c['total'] === 1 ? 'La persona registrada se buscó en la hoja: sí está.' : 'Las ' . $c['total'] . ' personas registradas se buscaron en la hoja: sí están.']];
        if (!$c['lista']) return $c['modo'] === 'S' ? [['mal', 'No trae la lista del personal: sube el documento donde vienen los nombres.']] : [['bien', 'No trae nombres del personal.']];
        if (!$c['total']) return [['bien', 'Trae ' . $c['lista'] . ($c['lista'] === 1 ? ' persona' : ' personas') . '. Todavía no hay nadie registrado.']];
        $de = fn($e) => array_values(array_map(fn($f) => $f['nombre'], array_filter($c['filas'], fn($f) => $f['e'] === $e && (!$busca || $f['m']))));      // si falta volver a buscar, sólo lo que marcó una persona
        $no = $de('no'); $du = array_values(array_filter($c['filas'], fn($f) => $f['e'] === 'duda')); $h = [];
        $lista = fn(array $x) => implode(', ', array_slice($x, 0, 6)) . (count($x) > 6 ? ' y ' . (count($x) - 6) . ' más' : '');
        if ($no) $h[] = count($no) === $c['total'] ? [$c['modo'] === 'S' && empty($c['sencilla']) ? 'mal' : 'duda', $c['total'] === 1 ? 'No aparece ' . $no[0] . '.' : 'No aparece ninguna de las ' . $c['total'] . ' personas registradas.']
                                                   : ['duda', 'No ' . (count($no) === 1 ? 'aparece' : 'aparecen') . ' ' . count($no) . ' de ' . $c['total'] . ': ' . $lista($no) . '.'];
        // (cuidado 65) de quien viene en el de otra empresa de su cadena, en cuál
        if (!$busca) foreach (array_slice(array_filter($c['filas'], fn($f) => ($f['otra'] ?? '') !== ''), 0, 4) as $f) $h[] = ['duda', $f['nombre'] . ' viene en el de «' . $f['otra'] . '»: regístrala con esa empresa.'];
        foreach (array_slice($du, 0, 4) as $f) $h[] = ['duda', $f['nombre'] . ': ' . mb_strtolower(mb_substr($f['tx'], 0, 1)) . mb_substr($f['tx'], 1) . '.'];
        $ver = $de('ver'); if ($ver) $h[] = ['duda', 'Falta buscar a ' . $lista($ver) . ': se ' . (count($ver) === 1 ? 'registró' : 'registraron') . ' después de aprobarlo.'];
        if ($busca) $h[] = ['duda', 'Falta volver a buscar, con más cuidado, a ' . $lista(array_values(array_map(fn($f) => $f['nombre'], array_filter($c['filas'], fn($f) => in_array($f['e'], ['no', 'ver'], true) && !$f['m'])))) . '.'];
        if (!$no && !$du && !$ver && !$busca) $h[] = ['bien', $c['total'] === 1 ? 'Aparece la persona registrada.' : 'Aparecen las ' . $c['total'] . ' personas registradas.'];
        return $h;
    }
    /** El análisis con lo del personal de este momento: sus hallazgos y su dictamen */
    public static function enIa(?array $ia, ?array $c): ?array {
        if (!$ia || !$c || ($ia['estado'] ?? '') !== 'ok') return $ia;
        $h = array_merge(!$c['lista'] && ($ia['datos']['legible'] ?? '') === 'no' ? [] : self::hallazgos($c), $ia['hallazgos']); $o = ['mal' => 0, 'duda' => 1, 'bien' => 2];      // (borroso: que no diga «no trae la lista», sino que no se lee)
        usort($h, fn($a, $b) => $o[$a[0]] <=> $o[$b[0]]);
        $n = array_column($h, 0);
        $ia['hallazgos'] = $h;
        $ia['veredicto'] = in_array('mal', $n, true) ? 'mal' : (in_array('duda', $n, true) ? 'duda' : 'bien');
        $ia['texto'] = Documental::VEREDICTOS[$ia['veredicto']];
        return $ia;
    }
}
