<?php
/* ══════════════════════════════════════════════════════════════
   EL PERSONAL EXTRANJERO (cuidado 74; sólo LAL)

   Pedido del usuario (30/12/2026): «Recuerda que puede haber personal extranjero. Ese personal, por lo tanto, no va a aparecer en el SUA ni va a aparecer registrado ante el IMSS o el ISSSTE. Lo que necesitamos es
   una póliza de seguro vigente para esa persona en específico, y el documento de identidad pues no va a ser la INE, puede ser un pasaporte, una visa, entre otros. Por eso debe haber una casilla de marcar a alguien
   como personal extranjero para que no aplique lo mismo que los demás.»

   Dos cosas, cada una en su tabla (el hosting no deja agregar columnas):
     · doc_extranjeros: quién está marcado como extranjero, desde cuándo y quién lo marcó. Al quitarle la marca el renglón se queda (si = 0); «dejo» es desde cuándo hay que volver a buscarla en el SUA: sólo si se aprobó uno
       mientras la tenía, porque en ése nadie la buscó.
     · doc_tipos_quien: a quién se le pide cada documento de la lista: '' a todos, 'N' a todos menos a los extranjeros (la INE, el SUA) o 'X' sólo a los extranjeros (su pasaporte o visa, su póliza). En uno de la
       empresa, como el SUA, 'N' quiere decir que al extranjero no se le busca ahí ni lo detiene que falte o que esté vencido.
   La casilla sola no abre la puerta: cambia qué se le pide, y eso también lo aprueba AVBA. Todo lo demás (la carta responsiva, el REPSE, el certificado, el antidoping, el DC-3) es igual para todos.
   ══════════════════════════════════════════════════════════════ */
final class Extranjeros {
    /** A quién se le pide un documento: '' a todos | NO a todos menos a los extranjeros | SOLO sólo a los extranjeros */
    public const NO = 'N', SOLO = 'X';
    /** Con quién viene la persona en las consultas: … FROM doc_personas p UNE, y la columna «extranjero» */
    public const COLUMNA = 'COALESCE(ext.si, 0) AS extranjero, IF(ext.si = 1, NULL, ext.dejo) AS dejo', UNE = 'LEFT JOIN doc_extranjeros ext ON ext.persona_id = p.id';
    /** Los nombres que se copian de una póliza que asegura a varios */
    public const MAX_ASEGURADOS = 60;

    public static function asegurar(PDO $pdo): void {
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_extranjeros (persona_id INT NOT NULL PRIMARY KEY, si TINYINT NOT NULL DEFAULT 1, cuando DATETIME NOT NULL, dejo DATETIME NULL, por VARCHAR(150) NOT NULL DEFAULT '') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_tipos_quien (tipo_id INT NOT NULL PRIMARY KEY, quien CHAR(1) NOT NULL DEFAULT '') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    }

    /* ── Los documentos de la lista ── */
    /** A quién se le pide: lo que eligió Administración ($t['quien'], de doc_tipos_quien) o, si nadie lo ha dicho, por su nombre: ni la INE ni lo del IMSS se le piden a un extranjero, ni se le busca en el SUA */
    public static function quien(array $t): string {
        $q = $t['quien'] ?? null; if ($q !== null) return in_array($q, [self::NO, self::SOLO], true) ? $q : '';
        $n = self::clave((string)($t['nombre'] ?? '')); if (preg_match('/\b(PASAPORTE|VISA|EXTRANJER[OA]S?)\b/', $n)) return '';
        return preg_match(($t['ambito'] ?? '') === 'E' ? '/\bSUA\b/' : '/\b(INE|IFE|CREDENCIAL PARA VOTAR|IMSS|ISSSTE|SEGURO SOCIAL|NSS)\b/', $n) ? self::NO : '';
    }
    /** ¿Ese documento cuenta para esta persona? */
    public static function aplica(array $t, bool $extranjero): bool { $q = self::quien($t); return $q === '' || ($q === self::SOLO) === $extranjero; }
    /** De los documentos (o los requisitos) de su empresa, los que cuentan para esta persona: al extranjero no lo detiene el SUA */
    public static function losSuyos(array $l, bool $extranjero): array { return array_values(array_filter($l, fn($t) => self::aplica($t, $extranjero))); }
    /** De los documentos de una empresa con esa gente activa: ¿hace falta? El SUA, no si todo su personal es extranjero; uno sólo para extranjeros, si tiene alguno */
    public static function haceFalta(array $t, int $extranjeros, int $demas): bool { $q = self::quien($t); return $q === self::NO ? !($extranjeros > 0 && $demas === 0) : ($q !== self::SOLO || $extranjeros > 0); }
    /** La póliza de seguro de una persona (la de responsabilidad civil es de la empresa). No el «Manejo seguro de montacargas» ni el «Seguro social» */
    public static function esPoliza(array $t): bool {
        return ($t['ambito'] ?? '') === 'P' && preg_match('/\b(POLIZA|GASTOS MEDICOS)\b|(^|\b(DE|DEL|EL|SU|UN|CON) )SEGUROS?\b/', $n = self::clave((string)($t['nombre'] ?? ''))) === 1 && !preg_match('/\b(SEGURO SOCIAL|CURSO|CAPACITACION|DC 3)\b/', $n);
    }
    /** La identificación de un extranjero: uno sólo de ellos, con ese nombre */
    public static function esIdentidad(array $t): bool { return ($t['ambito'] ?? '') === 'P' && self::quien($t) === self::SOLO && !self::esPoliza($t) && preg_match('/\b(PASAPORTE|VISA|IDENTIFICACION|IDENTIDAD|RESIDENTE|RESIDENCIA)\b/', self::clave((string)($t['nombre'] ?? ''))) === 1; }
    /** Lo que nadie les pide y sin lo que no entran: su póliza y su identificación (Administración los quitó de la lista). Se busca cada uno por lo que es: otro documento sólo para ellos («Permiso de trabajo») no los cubre */
    public static function sinPedir(array $tipos): array {
        $l = array_filter($tipos, fn($t) => ($t['ambito'] ?? '') === 'P' && trim((string)($t['actividad'] ?? '')) === '' && self::aplica($t, true));
        return array_merge(array_filter($l, [self::class, 'esPoliza']) ? [] : ['Póliza de seguro'], array_filter($l, fn($t) => self::esIdentidad(['quien' => self::SOLO] + $t)) ? [] : ['Pasaporte o visa']);
    }
    private static function clave(string $t): string { return trim((string)preg_replace('/[^A-Z0-9]+/', ' ', strtr(textoEstandar($t), ['Ñ' => 'N']))); }
    public static function poner(PDO $pdo, int $tipoId, string $quien): void {
        $pdo->prepare("INSERT INTO doc_tipos_quien (tipo_id, quien) VALUES (?, ?) ON DUPLICATE KEY UPDATE quien = VALUES(quien)")->execute([$tipoId, in_array($quien, [self::NO, self::SOLO], true) ? $quien : '']);
    }
    /** Para una consulta con d (doc_documentos) y ext: fuera lo que ya no se le pide a esa persona (la INE de quien después se marcó como extranjero). '' si no hay ninguno */
    public static function sqlLoQueLeToca(PDO $pdo): string {
        $x = [self::NO => [], self::SOLO => []];
        foreach ($pdo->query("SELECT t.id, t.ambito, t.nombre, q.quien FROM doc_tipos t LEFT JOIN doc_tipos_quien q ON q.tipo_id = t.id WHERE t.ambito = 'P'")->fetchAll(PDO::FETCH_ASSOC) as $t) if (($q = self::quien($t)) !== '') $x[$q][] = (int)$t['id'];
        return ($x[self::NO] ? ' AND NOT (d.persona_id > 0 AND COALESCE(ext.si, 0) = 1 AND d.tipo_id IN (' . implode(',', $x[self::NO]) . '))' : '')
             . ($x[self::SOLO] ? ' AND NOT (d.persona_id > 0 AND COALESCE(ext.si, 0) = 0 AND d.tipo_id IN (' . implode(',', $x[self::SOLO]) . '))' : '');
    }

    /* ── Las personas ── */
    /** Marca a la persona (o le quita la marca) y anota cuándo y quién. Regresa si cambió */
    public static function marcar(PDO $pdo, int $personaId, bool $si, string $por, string $cuando): bool {
        $st = $pdo->prepare("SELECT si, cuando, dejo FROM doc_extranjeros WHERE persona_id = ?"); $st->execute([$personaId]); $x = $st->fetch(PDO::FETCH_ASSOC) ?: ['si' => 0, 'cuando' => '', 'dejo' => null];
        if (((int)$x['si'] === 1) === $si) return false;
        // Al volver a marcarla «dejo» no se borra: con poner y quitar la casilla otra vez se perdía que nadie la buscó
        $pdo->prepare("REPLACE INTO doc_extranjeros (persona_id, si, cuando, dejo, por) VALUES (?, ?, ?, ?, ?)")
            ->execute([$personaId, $si ? 1 : 0, $cuando, !$si && self::nadieLaBusco($pdo, $personaId, (string)$x['cuando']) ? $cuando : $x['dejo'], mb_substr($por, 0, 150)]);
        return true;
    }
    /** ¿Mientras tuvo la marca se aprobó un documento de su empresa donde a los extranjeros no se les busca (el SUA)? Si no, quien lo aprobó ya la tuvo a la vista: un toque por error no la deja afuera */
    private static function nadieLaBusco(PDO $pdo, int $personaId, string $desde): bool {
        $st = $pdo->prepare("SELECT t.nombre, t.ambito, q.quien FROM doc_personas p JOIN doc_documentos d ON d.empresa_id = p.empresa_id AND d.persona_id = 0 AND d.estado = 'A' AND d.revisado >= ?
                               JOIN doc_tipos t ON t.id = d.tipo_id LEFT JOIN doc_tipos_quien q ON q.tipo_id = t.id WHERE p.id = ?"); $st->execute([$desde, $personaId]);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $t) if (self::quien($t) === self::NO) return true;
        return false;
    }
    /** Para quien revisa: quién le puso la marca y cuándo, y si antes alguien había dicho que no está en el SUA de su empresa (la casilla pudo ser para brincárselo). [persona_id => ['por', 'cuando', 'no_estaba' ('SUA' | '')]] */
    public static function deQuienes(PDO $pdo, array $ids): array {
        if (!$ids) return []; $en = implode(',', array_map('intval', $ids)); $r = [];
        foreach ($pdo->query("SELECT persona_id, por, cuando FROM doc_extranjeros WHERE si = 1 AND persona_id IN ($en)")->fetchAll(PDO::FETCH_ASSOC) as $x) $r[(int)$x['persona_id']] = ['por' => (string)$x['por'], 'cuando' => (string)$x['cuando'], 'no_estaba' => ''];
        foreach ($pdo->query("SELECT n.persona_id, t.nombre, t.ambito, q.quien FROM doc_lista_no n JOIN doc_documentos d ON d.id = n.documento_id AND d.estado IN ('P', 'A') JOIN doc_tipos t ON t.id = d.tipo_id LEFT JOIN doc_tipos_quien q ON q.tipo_id = t.id
                               WHERE n.persona_id IN ($en)")->fetchAll(PDO::FETCH_ASSOC) as $x) if (isset($r[(int)$x['persona_id']]) && self::quien($x) === self::NO) $r[(int)$x['persona_id']]['no_estaba'] = (string)$x['nombre'];
        return $r;
    }
    /** De unas personas: [cuántos extranjeros activos, cuántos de los demás] */
    public static function cuantos(array $personas): array {
        $x = $n = 0; foreach ($personas as $p) if ((int)$p['activo']) { if ($p['extranjero']) $x++; else $n++; }
        return [$x, $n];
    }
    /**
     * Para saber qué se le pide a su empresa (haceFalta): los mismos o, si hoy no tiene a nadie, como quien se fue al último. Si no, al dar de baja a su único extranjero se le pedía un SUA sin a quién poner en él, y la gente
     * de la que subcontrató se quedaba afuera. A la que nunca ha registrado a nadie se le pide todo
     */
    public static function paraPedir(array $personas): array {
        [$x, $n] = self::cuantos($personas); if ($x + $n || !$personas) return [$x, $n];
        usort($personas, fn($a, $b) => [(string)$b['baja'], (int)$b['id']] <=> [(string)$a['baja'], (int)$a['id']]);
        return [$personas[0]['extranjero'] ? 1 : 0, 0];
    }
    /** Lo mismo, de una empresa */
    public static function deEmpresa(PDO $pdo, int $empresaId): array {
        $st = $pdo->prepare("SELECT COALESCE(SUM(ext.si = 1), 0), COUNT(*) FROM doc_personas p " . self::UNE . " WHERE p.empresa_id = ? AND p.activo = 1"); $st->execute([$empresaId]);
        [$x, $n] = array_map('intval', $st->fetch(PDO::FETCH_NUM)); if ($n) return [$x, $n - $x];
        $st = $pdo->prepare("SELECT p.id, p.activo, p.baja, COALESCE(ext.si, 0) AS extranjero FROM doc_personas p " . self::UNE . " WHERE p.empresa_id = ? ORDER BY p.baja DESC, p.id DESC LIMIT 1"); $st->execute([$empresaId]);
        return self::paraPedir($st->fetchAll(PDO::FETCH_ASSOC));
    }
    /**
     * A quién se le busca en la lista de ese documento: en el SUA, a todos menos a los extranjeros. A quien se le quitó la marca y nadie buscó en el que se aprobó cuenta desde entonces («dejo»), como quien se registró ese
     * día: falta buscarlo (ListaPersonal::cruce). «extranjero» se lee tal cual, sin «empty»: si una consulta no lo trae, que se note en las pruebas y no que cuente como de aquí
     */
    public static function aQuienBuscar(string $quien, array $personas): array {
        if ($quien === '') return $personas;
        return array_map(fn($p) => ['regreso' => max((string)($p['regreso'] ?? ''), (string)($p['dejo'] ?? ''))] + $p, array_values(array_filter($personas, fn($p) => (bool)$p['extranjero'] === ($quien === self::SOLO))));
    }
    /** Los nombres de lo que cambia, para decirlo: lo que no se le pide a un extranjero, en qué documentos de la empresa no se le busca y en cuáles sí (la carta), lo que se le pide en su lugar y lo que falta que AVBA pida */
    public static function cambia(array $tipos): array {
        $de = fn(string $a, string $q) => array_values(array_map(fn($t) => (string)$t['nombre'], array_filter($tipos, fn($t) => $t['ambito'] === $a && trim((string)$t['actividad']) === '' && self::quien($t) === $q)));
        $en = array_values(array_map(fn($t) => (string)$t['nombre'], array_filter($tipos, fn($t) => $t['ambito'] === 'E' && ($t['lista'] ?? '') === 'S' && self::aplica($t, true))));
        return ['no' => $de('P', self::NO), 'lista' => $de('E', self::NO), 'en' => $en, 'si' => $de('P', self::SOLO), 'faltan' => self::sinPedir($tipos)];
    }
    /** «INE», «SUA» → «INE» y «SUA» */
    public static function juntos(array $l): string { $l = array_map(fn($x) => '«' . $x . '»', $l); $u = array_pop($l); return $l ? implode(', ', $l) . ' y ' . $u : (string)$u; }
    /** Quien nació en México es mexicano, diga lo que diga la casilla: la entidad de su CURP (la de quien nació fuera es NE) */
    public static function nacioEnMexico(string $curp): bool { return $curp !== '' && Documental::problemaCurp($curp) === '' && substr($curp, 11, 2) !== 'NE'; }

    /* ── Lo que se lee de sus documentos ── */
    /** Lo que se le agrega a la pregunta: quiénes están asegurados; de qué país es la persona. (La de los demás documentos no cambia: con otro texto, cada hoja ya leída se volvería a pagar) */
    public static function pregunta(array $t): string {
        if (self::esPoliza($t)) return "\n- asegurados: lista con el nombre completo de cada persona asegurada, tal como está escrito y con nuestras letras (los primeros " . self::MAX_ASEGURADOS . "). Sólo personas aseguradas: no el contratante, la aseguradora, el agente ni los beneficiarios."
            . "\nEs el seguro de una persona: uno de auto, de casa o de responsabilidad civil no es lo pedido; una cotización, una solicitud o un recibo de pago, tampoco. En «completo» no pongas «no» porque falten las condiciones generales, ni en «firmado» porque falte la firma del asegurado."
            . " Si asegura a un grupo sin nombrar a cada quien («todos los empleados»), deja vacía la lista de asegurados. Si dice que no vale en México, que no cubre accidentes de trabajo o que es sólo un seguro de viaje, dilo en «observaciones»; que venga en otro idioma, no."
            . " En «resultado» pon «desfavorable» si dice que la póliza está cancelada, suspendida o sin pagar; si no, «no_aplica». Escribe «resultado_texto» en español."
            . ' En «nss» no pongas el número de la póliza. No copies nada de la salud de nadie (padecimientos, exclusiones, cuestionarios) ni nombres a otros asegurados en «observaciones».';
        if (self::esIdentidad($t)) return "\n- nacionalidad: la de la persona, tal como está escrita («USA», «Canadiense»). No es el país que expide el documento: una visa o una tarjeta de residente de México son de alguien de otro país. Vacía si no lo dice."
            . "\nEn «nss» no pongas el número del pasaporte. En «titular», con nuestras letras: si arriba sólo viene en otro alfabeto (ruso, chino, árabe), tómalo de los renglones de abajo, sin los signos «<». A un pasaporte o a una visa no les falta el reverso."
            . " Si vienen varios documentos, la fecha de vencimiento es la del pasaporte. Una forma migratoria (FMM) sola no es lo pedido. Que venga en otro idioma, o que la persona sea extranjera, no lo pongas en «observaciones».";
        return '';
    }
    public static function esquema(array $t): array { return self::esPoliza($t) ? ['asegurados' => ['type' => 'ARRAY', 'items' => ['type' => 'STRING']]] : (self::esIdentidad($t) ? ['nacionalidad' => ['type' => 'STRING']] : []); }
    /**
     * Lo que contestó, comparado con la persona. De una póliza con varios asegurados quedan cuántos son y sólo el nombre de ella ('' si no viene): de los demás no se guarda nada. De la nacionalidad, sólo si dice que es de
     * México ('mx'), que no ('otro') o que no lo dice ('').
     */
    public static function leido(array $datos, array $r, array $t, string $persona): array {
        if (self::esIdentidad($t)) { $n = textoLibre(is_scalar($r['nacionalidad'] ?? '') ? (string)($r['nacionalidad'] ?? '') : '', 80); if (Documental::relleno($n) || preg_match('/^NO (LO |LA )?(DICE|VIENE|SE|ESTA|APARECE|INDICA|MENCIONA)\b/', self::clave($n))) $n = ''; $datos['pais'] = self::esMexicana($n) ? 'mx' : (preg_match('/\p{L}{2}/u', $n) ? 'otro' : ''); }
        if (!self::esPoliza($t)) return $datos;
        $l = []; $lee = is_array($r['asegurados'] ?? null) ? $r['asegurados'] : []; $llena = count($lee) >= self::MAX_ASEGURADOS - 5;      // cerca del tope no se sabe si la lista seguía
        foreach ($lee as $x) { $x = textoLibre(is_scalar($x) ? (string)$x : '', 160); if (preg_match('/\p{L}{2}/u', $x) && !Documental::relleno($x)) $l[ListaPersonal::clave($x) ?: $x] ??= $x; }
        // El titular sólo cuenta si no copió a nadie más o si es la persona que se busca: a veces pone ahí a quien contrató la póliza, y se decía «entre los 2 asegurados» de una que asegura a uno
        $x = (string)($datos['titular'] ?? ''); if (preg_match('/\p{L}{2}/u', $x) && (!$l || ListaPersonal::comparar($persona, $x, true) === 'igual')) $l[ListaPersonal::clave($x) ?: $x] ??= $x;
        $l = array_values($l); $datos = self::sinAjenos($datos, $l, $persona); $datos['asegurados'] = $llena ? self::MAX_ASEGURADOS : count($l); if (count($l) < 2) { $datos['titular'] = $l[0] ?? ''; return $datos; }
        $es = ''; foreach ($l as $x) { $c = ListaPersonal::comparar($persona, $x, true); if ($c === 'igual') { $es = $x; break; } if ($c === 'parecido' && $es === '') $es = $x; }
        if ($es === '' && array_filter($l, [self::class, 'otroAlfabeto'])) $datos['asegurados'] = 0;      // no se puede decir que no viene: hay nombres que no se pueden comparar
        return ['titular' => $es, 'curp' => '', 'nss' => '', 'rfc' => ''] + $datos;      // la CURP que se haya leído puede ser de otro asegurado
    }
    /** Lo que se lee de una póliza no lleva nada de la salud de nadie ni el nombre de otro asegurado, aunque el lector lo haya puesto */
    private static function sinAjenos(array $datos, array $l, string $persona): array {
        $otros = array_filter($l, fn($x) => ListaPersonal::comparar($persona, $x, true) === ''); $w = fn(string $t): array => array_filter(explode(' ', self::clave($t)), fn($x) => strlen($x) > 2);
        $nombra = fn(string $t): bool => (bool)array_filter($otros, fn($x) => count(array_intersect($w($x), $w($t))) >= min(2, max(1, count($w($x)))));
        $salud = fn(string $t): bool => preg_match('/\b(PADECIMIENTOS?|PREEXISTENT\w*|ENFERMEDAD\w*|ENFERM[OA]S?|DIAGNOSTIC\w*|DIABET\w*|CANCER|TUMOR\w*|EMBARAZ\w*|VIH|SIDA|HIPERTENS\w*|CARDIAC\w*|CIRUGIAS?|TRATAMIENTOS?|LESION\w*|EPILEP\w*|ASMA|DISCAPACI\w*)\b/', self::clave($t)) === 1;
        $datos['observaciones'] = array_values(array_filter($datos['observaciones'] ?? [], fn($o) => !$nombra((string)$o) && !$salud((string)$o)));
        if ($nombra((string)($datos['que_es'] ?? ''))) $datos['que_es'] = '';      // («Póliza de accidentes y enfermedades» sí es lo que es)
        if ($nombra((string)($datos['resultado_texto'] ?? '')) || $salud((string)($datos['resultado_texto'] ?? ''))) $datos['resultado_texto'] = '';
        return $datos;
    }
    /** ¿Está escrito sólo en otro alfabeto? («Иван Петров», «王伟»): no se puede comparar */
    public static function otroAlfabeto(string $t): bool { return preg_match('/\p{L}/u', $t) === 1 && !preg_match('/[A-Z]{2}/', letrasLatinas(mb_strtoupper($t))); }
    /** ¿Lo que dice de nacionalidad es México? («MEX», «MEXICANA / MEXICAN», «Estados Unidos Mexicanos»; «Nuevo México», no) */
    public static function esMexicana(string $n): bool { return preg_match('/\bMEX(ICAN[AO]?S?)?\b|^(MEXICO|MX)$/', self::clave($n)) === 1; }
    private const DE_AQUI = 'a quien es de México se le pide su INE y venir en el SUA. Revisa si va la marca de extranjero.';
    private const RE_INE = '/\b(INE|IFE|CREDENCIAL PARA VOTAR|INSTITUTO NACIONAL ELECTORAL)\b/', RE_VISA = '/\b(VISA|RESIDENTE|RESIDENCIA|RESIDENT|MIGRATORI[OA])\b/', RE_PASAPORTE = '/\b(PASAPORTE|PASSPORT|EXTRANJER[OA])\b/';
    /**
     * Lo que hace dudar de la marca, en su identificación y en su póliza: [[nivel, texto]…]. Sin esto, un mexicano que no viene en el SUA entraba con su pasaporte. En una visa o una tarjeta de residente, que las expide México,
     * se pudo leer el país que la expide: sólo es duda
     */
    public static function hallazgos(array $datos, array $t, array $pe): array {
        $n = self::clave((string)($datos['que_es'] ?? '')); $h = []; $pide = ($datos['es_lo_pedido'] ?? '') !== 'no';
        // «Cotización de seguro», «Recibo de la póliza»: lo que va adelante es lo que es. «Póliza y recibo de pago» sí la trae; de «Seguro de accidentes con factura» no se sabe
        $no = '(COTIZACION|QUOTE|QUOTATION|SOLICITUD|APPLICATION|PROPUESTA|RECIBO|RECEIPT|FACTURA|INVOICE)';
        if (self::esPoliza($t) && $pide && preg_match("/\\b$no\\b/", $n) && !preg_match("/\\b(POLIZA|CARATULA|CERTIFICADO|POLICY|CERTIFICATE)\\b.*\\b$no\\b/", $n)) $h[] = preg_match("/^((UNA?|EL|LA) )?$no\\b/", $n)
            ? ['mal', 'Parece ser ' . textoLibre($datos['que_es'], 80) . ', no la póliza: hace falta la que dio la aseguradora.'] : ['duda', 'Parece ser ' . textoLibre($datos['que_es'], 80) . ': revisa que venga la póliza que dio la aseguradora.'];
        if (self::esPoliza($t) && preg_match('/\b(VIAJES?|VIAJERO|TRAVEL)\b/', $n)) $h[] = ['duda', 'Es un seguro de viaje: revisa que cubra accidentes mientras trabaja.'];
        if (self::esIdentidad($t) && $pide && preg_match('/\b(FMM|FORMA MIGRATORIA)\b/', $n)) $h[] = ['duda', 'Es su permiso de entrada al país, que no trae fotografía: hace falta su pasaporte.'];
        if (self::esIdentidad($t) && $pide) {
            if (preg_match(self::RE_INE, $n)) return [['mal', 'Es una INE, que sólo tienen los mexicanos: quítale la marca de extranjero con «Editar» y súbela en su lugar.']];
            if (($datos['pais'] ?? '') === 'mx') return [[preg_match(self::RE_VISA, $n) ? 'duda' : 'mal', 'Dice que la persona es mexicana: ' . self::DE_AQUI]];
            if (isset($datos['pais']) && $datos['pais'] === '') $h[] = ['duda', 'No se encontró de qué país es la persona: revísalo en la hoja.'];
        }
        if (self::nacioEnMexico((string)$pe['curp']) || self::nacioEnMexico((string)($datos['curp'] ?? ''))) $h[] = ['duda', 'Su CURP dice que nació en México: ' . self::DE_AQUI];
        return $h;
    }
    /** Qué hacer si se subió el documento del otro: un pasaporte en el lugar de la INE, o una INE en el de la identificación de un extranjero */
    public static function pista(array $t, ?array $pe, string $queEs): string {
        if (!$pe) return ''; $n = self::clave($queEs);
        if (!empty($pe['extranjero'])) return self::esIdentidad($t) && preg_match(self::RE_INE, $n) ? ' La INE sólo la tienen los mexicanos: si es de México, quítale la marca de extranjero con «Editar».' : '';
        return ($t['ambito'] ?? '') === 'P' && self::quien($t) === self::NO && (preg_match(self::RE_PASAPORTE, $n) || preg_match(self::RE_VISA, $n)) ? ' Si es personal extranjero sin IMSS, márcalo con «Editar», en su tarjeta: en lugar de éste se le piden los suyos.' : '';
    }
}
