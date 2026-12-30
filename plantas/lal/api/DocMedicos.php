<?php
/* ══════════════════════════════════════════════════════════════
   LOS DOCUMENTOS MÉDICOS (cuidado 67; sólo LAL)

   Pedido del usuario (29/12/2026): «El análisis de documentos médicos quedará exclusivo para servicio médico de quantum, es decir tendremos usuarios destinados para la
   validación de ese tipo de documentos, Gemini analizará si el documento pertenece a la persona que se le asignó y podrá dar recomendaciones sobre la salud de la persona
   para el análisis de el médico de quantum».

   · QUÉ es médico: un documento de cada persona marcado así en la lista (doc_tipos_medico); sin marca, por su nombre (certificado médico, antidoping…).
   · QUIÉN lo abre: el perfil MEDICOQUANTUM y la empresa que lo subió (es suyo). AVBA —también Administración—, la planta y la caseta sólo ven cómo va y hasta cuándo vale.
     Lo cierra Documental::reservar (las respuestas) y Documental::rutaHoja (el archivo).
   · QUIÉN decide: sólo ese perfil. Nunca se decide solo, no se marca «sí cumple» sin archivo y AVBA no lo aprueba.
   · LA LECTURA AUTOMÁTICA dice si es de esa persona, si se lee y su fecha (eso lo ve también la empresa) y COPIA lo que trae de salud: sólo lo ve el servicio médico.
   · LAS SUGERENCIAS NO LAS DA EL LECTOR: salen de aquí (sugerencias()), de los límites del servicio médico (api/medico.json, NOM-030) y de reglas escritas a la vista. Los
     términos de esa API (los de 2024 y 2025; los vigentes hay que confirmarlos) no dejan usarla en la práctica clínica ni para dar consejo médico; y así una sugerencia siempre es la misma y se puede revisar. No son un
     diagnóstico: decide el médico. Las reglas las tiene que revisar el médico de Quantum.
   · Lo que la ley no deja pedir para trabajar (embarazo, VIH) no se copia.
   ══════════════════════════════════════════════════════════════ */
require_once __DIR__ . '/Medico.php';

final class DocMedicos {
    public const ROL = 'MEDICOQUANTUM';
    public const QUIEN = 'el servicio médico de Quantum';
    public const ACCIONES = ['DOC_COLA', 'DOC_REVISAR', 'DOC_ANALIZAR', 'DOC_MEDICOS'];
    public const MAX_VALIDADOS = 60;
    /** Lo que más se le dice a la empresa: sin nada de la salud de la persona (el motivo lo ve la empresa y va por correo; AVBA y la planta sólo ven que se regresó) */
    public const MOTIVOS = ['No es de esta persona', 'No se lee', 'Está vencido', 'No es el documento que se pide', 'Le falta la firma o la cédula del médico', 'Está incompleto (falta una hoja)',
                            'La persona debe presentarse en el servicio médico de la planta', 'No cumple con lo que pide el servicio médico'];

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_tipos_medico (tipo_id INT NOT NULL PRIMARY KEY, medico TINYINT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // La nota del médico: sólo la ve el servicio médico
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_medico_notas (
            documento_id INT NOT NULL PRIMARY KEY, nota VARCHAR(1000) NOT NULL DEFAULT '', cuando DATETIME NOT NULL, por VARCHAR(150) NOT NULL DEFAULT '') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }
    public static function es(?array $u): bool { return ($u['rol'] ?? '') === self::ROL; }

    /* ── Qué documento es médico ── */
    private static function clave(string $t): string {
        $t = strtr(mb_strtoupper($t), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U']);
        return trim((string)preg_replace('/\s+/', ' ', (string)preg_replace('/[^A-Z0-9Ñ ]+/u', ' ', $t)));
    }
    private static function porNombre(string $n): bool {
        return (bool)preg_match('/\b(MEDIC[OA]S?|ANTIDOPING|ANTI DOPING|DOPING|TOXICOLOGIC[OA]|AUDIOMETRIA|ESPIROMETRIA|ELECTROCARDIOGRAMA|LABORATORIO|QUIMICA SANGUINEA|VACUNA(CION|S)?|OPTOMETRIA|AGUDEZA VISUAL)\b/', self::clave($n))
            && !preg_match('/\b(CEDULA|CURSO|DC 3|CV|CURRICULUM|SEGURO|POLIZA|GASTOS MEDICOS)\b/', self::clave($n));
    }
    /** ¿Este tipo de documento lo valida el servicio médico? Sólo los de cada persona. $t trae 'medico' (doc_tipos_medico; null: sin marca) */
    public static function esTipo(array $t): bool {
        if (($t['ambito'] ?? '') !== 'P') return false;
        return ($t['medico'] ?? null) !== null ? (int)$t['medico'] === 1 : self::porNombre((string)$t['nombre']);
    }
    public static function esAntidoping(string $nombre): bool { return (bool)preg_match('/\b(ANTI ?DOPING|DOPING|TOXICOLOGIC[OA])\b/', self::clave($nombre)); }
    /** Los ids de los tipos médicos, también los que ya no se piden (lo que se subió sigue reservado) */
    public static function tipos(PDO $pdo): array {
        self::asegurar($pdo);
        return array_values(array_map(fn($t) => (int)$t['id'], array_filter($pdo->query("SELECT t.id, t.ambito, t.nombre, m.medico FROM doc_tipos t LEFT JOIN doc_tipos_medico m ON m.tipo_id = t.id")->fetchAll(PDO::FETCH_ASSOC), [self::class, 'esTipo'])));
    }
    public static function poner(PDO $pdo, int $tipoId, bool $si): void {
        self::asegurar($pdo);
        $pdo->prepare("INSERT INTO doc_tipos_medico (tipo_id, medico) VALUES (?, ?) ON DUPLICATE KEY UPDATE medico = VALUES(medico)")->execute([$tipoId, $si ? 1 : 0]);
    }
    /** Cuántos documentos lo esperan y cuántas cuentas activas hay para validarlos: sin ninguna, nadie los puede validar */
    public static function comoVa(PDO $pdo): array {
        $ids = self::tipos($pdo); $n = 0;
        if ($ids) $n = (int)$pdo->query("SELECT COUNT(*) FROM doc_documentos d JOIN doc_empresas e ON e.id = d.empresa_id JOIN doc_tipos t ON t.id = d.tipo_id AND t.activo = 1 LEFT JOIN doc_personas p ON p.id = d.persona_id " . Extranjeros::UNE . " WHERE d.estado = 'P' AND e.activo = 1 AND (d.persona_id = 0 OR p.activo = 1)" . Extranjeros::sqlLoQueLeToca($pdo) . " AND d.tipo_id IN (" . implode(',', $ids) . ")")->fetchColumn();
        $st = $pdo->prepare("SELECT COUNT(*) FROM usuarios WHERE rol = ? AND activo = 1"); $st->execute([self::ROL]);
        return ['tipos' => count($ids), 'esperan' => $n, 'cuentas' => (int)$st->fetchColumn()];
    }

    /* ── La nota del médico ── */
    public static function guardarNota(PDO $pdo, int $docId, string $nota, string $por, string $ahora): void {
        if ($nota === '') return;
        $pdo->prepare("INSERT INTO doc_medico_notas (documento_id, nota, cuando, por) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE nota = VALUES(nota), cuando = VALUES(cuando), por = VALUES(por)")->execute([$docId, $nota, $ahora, $por]);
    }
    public static function notas(PDO $pdo, array $ids): array {
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids))));
        return $ids ? $pdo->query("SELECT documento_id, nota FROM doc_medico_notas WHERE documento_id IN (" . implode(',', $ids) . ")")->fetchAll(PDO::FETCH_KEY_PAIR) : [];
    }

    /* ── Lo que se le pide al lector: copiar, no opinar ── */
    private const DATOS = ['presion_arterial', 'frecuencia_cardiaca', 'saturacion_oxigeno', 'temperatura', 'glucosa', 'peso', 'talla', 'imc', 'vision_derecho', 'vision_izquierdo', 'otro'];
    private const MENCIONES = ['restriccion', 'padecimiento', 'alergia', 'medicamento', 'recomendacion'];
    public const PREGUNTA = "\nAdemás, COPIA lo que el documento trae escrito (sólo se transcribe: no interpretes, no diagnostiques y no des consejos ni recomendaciones):"
        . "\n- mediciones: cada valor medido o reportado. «que»: presion_arterial | frecuencia_cardiaca | saturacion_oxigeno | temperatura | glucosa | peso | talla | imc | vision_derecho | vision_izquierdo | otro; «nombre»: como lo llama "
        . "el documento; «valor»: tal cual está escrito, con su unidad (por ejemplo «118/76 mmHg», «20/40»); «ayuno»: si | no | no_dice (sólo en la glucosa). No calcules nada que no venga escrito."
        . "\n- sustancias: sólo en un antidoping, cada sustancia con su «nombre» y su «resultado»: negativo | positivo | no_concluyente. «No detectado» es negativo y «reactivo» es positivo."
        . "\n- menciones: lo que el documento dice de la persona, con sus palabras. «tipo»: restriccion (algo que no puede hacer o que necesita para trabajar, como lentes) | padecimiento | alergia | medicamento | recomendacion (lo que "
        . "le pidió el médico que lo revisó); «texto»: tal cual. Si dice «negado», «ninguno» o «sin datos», no lo pongas."
        . "\n- cedula: el número de cédula profesional de quien firma, si viene."
        . "\n- a_mano: si | no. «si» si las mediciones, el resultado o los datos de la persona están escritos a mano (la firma no cuenta)."
        . "\nNo copies nada sobre embarazo, VIH, otras infecciones de transmisión sexual, religión ni preferencias: no se pide para trabajar.";
    public static function esquema(): array {
        $x = ['type' => 'STRING']; $e = fn(array $l) => ['type' => 'STRING', 'enum' => $l];
        $l = fn(array $p, array $r) => ['type' => 'ARRAY', 'items' => ['type' => 'OBJECT', 'properties' => $p, 'required' => $r]];
        return ['mediciones' => $l(['que' => $e(self::DATOS), 'nombre' => $x, 'valor' => $x, 'ayuno' => $e(['si', 'no', 'no_dice'])], ['que', 'nombre', 'valor']),
                'sustancias' => $l(['nombre' => $x, 'resultado' => $e(['negativo', 'positivo', 'no_concluyente'])], ['nombre', 'resultado']),
                'menciones' => $l(['tipo' => $e(self::MENCIONES), 'texto' => $x], ['tipo', 'texto']), 'cedula' => $x, 'a_mano' => $e(['si', 'no'])];
    }
    /**
     * Del antidoping que leyó el modelo económico, ¿hay que leerlo también con el preciso? (cuidado 73) Casi siempre viene impreso y cuesta la cuarta parte, pero se le cree sólo si todo está claro y bien: impreso, de esa
     * persona, vigente y con sus sustancias negativas. Un «no», una duda o un positivo los confirma el preciso: con eso decide un médico. $x: lo que contestó; $veredicto: el dictamen con eso (Documental::juzgar)
     */
    public static function convieneOtra(array $x, string $veredicto): bool {
        $s = array_map(fn($z) => is_array($z) ? (string)($z['resultado'] ?? '') : '', is_array($x['sustancias'] ?? null) ? $x['sustancias'] : []);
        return $veredicto !== 'bien' || ($x['a_mano'] ?? 'si') !== 'no' || ($x['resultado'] ?? '') === 'desfavorable' || !$s || (bool)array_diff($s, ['negativo']);
    }
    /** Lo que no se puede pedir para trabajar: aunque el lector lo copie, aquí se quita (embarazo, VIH y otras de transmisión sexual, religión, preferencias) */
    private static function vedado(string $t): bool {
        return (bool)preg_match('/\b(EMBARAZ[A-Z]*|GESTACI[A-Z]*|GESTANTE|GRAVID[A-Z]*|ENCINTA|PRENATAL|OBSTETRIC[A-Z]*|PARTO|CESAREA|PUERPER[A-Z]*|LACTANCIA|FET(O|AL)|G ?\d ?P ?\d|FUM|FUR|ULTIMA (REGLA|MENSTRUACION)|MENSTRUA[A-Z]*'
            . '|GONADOTROPINA|HCG|GCH|ANTICONCEPTIV[A-Z]*|VIH|V I H|HIV|H I V|SIDA|INMUNODEFICIENCIA|SERO(POSITIV|NEGATIV)[A-Z]*|ANTI ?RETRO ?VIRAL[A-Z]*|VDRL|RPR|TREPONEM[A-Z]*|SIFILIS|LUES|LUETIC[A-Z]*|GONO(RREA|COCO)[A-Z]*'
            . '|VPH|HPV|PAPILOMA[A-Z]*|CL?H?LAM[IY]DIA[A-Z]*|TRICOMON[A-Z]*|HERPES (GENITAL|SIMPLE|TIPO)|VHS|HEPATITIS [BC]|VENERE[A-Z]*|TRANSMISION SEXUAL|ETS|ITS|RELIGION|JEHOVA|HOMOSEXUAL[A-Z]*|BISEXUAL[A-Z]*|HETEROSEXUAL[A-Z]*|(ORIENTACION|PREFERENCIA) SEXUAL)\b/', self::clave($t));
    }
    /** Lo general de un documento médico, sin nada de eso: es lo que ve también la empresa («parece ser …») */
    public static function sinVedado(array $datos): array {
        if (self::vedado((string)$datos['que_es'])) $datos['que_es'] = 'otro estudio médico';
        if (self::vedado((string)$datos['resultado_texto'])) $datos['resultado_texto'] = '';
        return $datos;
    }
    /** Lo que sí afirma, sin acentos ni signos. '' si todo es que NO tiene («Niega diabetes y asma», «Crónico-degenerativos: interrogados y negados», «Sin restricciones»): eso no se enseña; si algo no está negado, se enseña completo */
    private static function afirma(string $t): string {
        $no = '/^(NEGAD[OA]S?|NINGUN[OA]?|SIN DATOS|NO|N A|NA|NO APLICA|NO DICE|NO REFERID[OA]S?)$|\b(NEGAD[OA]S?|NIEGA|NO REFIERE|NO REPORTA)\b|^(NINGUN[OA]?|NO (TIENE|PADECE|PRESENTA|TOMA|CONSUME|HAY)|SIN (NINGUN[OA]? )?(RESTRICCI|ANTECEDENTE|ALERGIA|PADECIMIENTO|ENFERMEDAD|MEDICA|TRATAMIENTO|LIMITACI|PATOLOG|ALTERACI|CONTRAINDICACI|DATOS|HALLAZGO)[A-Z]*|NO ALERGIAS?|NO MEDICAMENTOS?)\b/';
        // Empieza diciendo algo que SÍ hay, aunque venga dentro de una lista de negaciones: «Niega alimentos, alérgico a la penicilina»
        // …o con un dato que sólo tiene quien la padece: «hipertensión en tratamiento, alergias negadas», «Crisis convulsivas: última hace 2 años, desmayos negados»
        $si = '/^(SI |ES |Y )?(ALERGI[CA]|TOMA|USA|CONSUME|PADECE|TIENE|PRESENTA|REFIERE|DIAGNOSTIC|TRATAD[OA]|REQUIERE|OPERAD[OA]|FUMA|BEBE)|\b(EN|BAJO) (TRATAMIENTO|CONTROL)\b|\bCONTROLAD[OA]S?\b|\bDESDE\b|\bHACE \d|\bULTIM[OA]\b/';
        $out = [];
        // Un trabajo «negado» es una restricción, no la falta de una
        if (preg_match('/\b(TRABAJ|ALTURA|CARGA|MANEJ|CONDUCI|OPERA|CONFINAD|ESFUERZO)[A-Z]*\b.*\b(NEGAD[OA]S?|NO AUTORIZAD[OA]S?|NO APT[OA]S?)$/', self::clave($t)) && !preg_match('/^(NIEGA|SIN|NO HAY|NINGUN)/', self::clave($t))) return self::clave($t);
        foreach (preg_split('/[;\n]|\.(?=\s|$)/u', $t) ?: [$t] as $o) {                      // cada oración por su lado: «Niega automedicación. Toma carbamazepina»
            $k = self::clave($o); if ($k === '') continue;
            if (preg_match('/^([^:]{4,}):\s*(?:niega|sin|no (?:toma|lleva))\s+(?:tratamiento|medicamentos?|control)\b/iu', trim($o), $x) && !preg_match('/^(ANTECEDENTE|PATOLOGI|PERSONAL|APP|CRONIC|ALERGI|MEDICAMENTO|TRATAMIENTO)/', self::clave($x[1]))) { $out[] = self::clave($x[1]); continue; }      // «Hipertensión: niega tratamiento»: la tiene
            $pero = (bool)preg_match('/\b(PERO|EXCEPTO|SALVO|SOLO|ACTUALMENTE|AUNQUE)\b/', $k);
            // La negación vale para toda la lista que sigue («Niega diabetes, asma y epilepsia»), o la que va antes, si cierra después de los dos puntos
            $toda = !$pero && (preg_match('/^(NIEGA|NIEGO|NO REFIERE)\b/', $k) || preg_match('/:[^:]*\bnegad[oa]s?\W*$/iu', $o));
            foreach (preg_split('/,|\b(?:pero|excepto|salvo|aunque)\b/iu', $o) ?: [$o] as $x) { $x = self::clave($x); if ($x !== '' && !preg_match($no, $x) && (!$toda || preg_match($si, $x))) $out[] = $x; }
        }
        return trim(implode(' ', $out));
    }
    /** Lo que copió, limpio. $x: lo que contestó; $datos: Documental::datosIa (de ahí salen el resultado y las observaciones) */
    public static function limpiar(array $x, array $datos): array {
        $t = fn($v, int $n = 120) => textoLibre(is_scalar($v ?? '') ? (string)($v ?? '') : '', $n);
        $med = []; $sus = []; $men = [];
        foreach (array_slice(is_array($x['mediciones'] ?? null) ? $x['mediciones'] : [], 0, 40) as $m) {
            if (!is_array($m) || ($v = $t($m['valor'] ?? '', 60)) === '' || self::vedado(($m['nombre'] ?? '') . ' ' . $v)) continue;
            $q = in_array($m['que'] ?? '', self::DATOS, true) ? $m['que'] : 'otro';
            $med[] = ['que' => $q, 'nombre' => $t($m['nombre'] ?? '', 60), 'valor' => $v, 'ayuno' => in_array($m['ayuno'] ?? '', ['si', 'no'], true) ? $m['ayuno'] : ''];
        }
        foreach (array_slice(is_array($x['sustancias'] ?? null) ? $x['sustancias'] : [], 0, 30) as $s)
            if (is_array($s) && ($n = $t($s['nombre'] ?? '', 60)) !== '' && !self::vedado($n)) $sus[] = ['nombre' => $n, 'resultado' => in_array($s['resultado'] ?? '', ['negativo', 'positivo'], true) ? $s['resultado'] : 'no_concluyente'];
        foreach (array_slice(is_array($x['menciones'] ?? null) ? $x['menciones'] : [], 0, 20) as $m)
            if (is_array($m) && in_array($m['tipo'] ?? '', self::MENCIONES, true) && ($v = $t($m['texto'] ?? '', 200)) !== '' && !self::vedado($v) && self::afirma($v) !== '') $men[] = ['tipo' => $m['tipo'], 'texto' => $v];
        return ['a_mano' => in_array($x['a_mano'] ?? '', ['si', 'no'], true) ? $x['a_mano'] : '',      // para contar cuántos vienen a mano de verdad, y saber si conviene empezar por el económico (cuidado 73)
                'mediciones' => $med, 'sustancias' => $sus, 'menciones' => $men, 'cedula' => $t($x['cedula'] ?? '', 40), 'resultado' => $datos['resultado'], 'resultado_texto' => $datos['resultado_texto'],
                'raro' => array_values(array_filter($datos['observaciones'], fn($o) => !self::vedado((string)$o)))];      // el resultado ya viene sin lo vedado (sinVedado)
    }
    /** Los datos generales sin nada de salud: es lo único que se guarda junto a lo que ve la empresa */
    public static function sinSalud(array $datos): array { return ['resultado' => 'no_aplica', 'resultado_texto' => '', 'observaciones' => []] + $datos; }

    /* ── Las sugerencias para el médico: de nuestras reglas, siempre las mismas ── */
    /** Los trabajos en los que un padecimiento pesa más, por su puesto y sus actividades */
    private static function riesgo(?array $pe): string {
        $k = self::clave(($pe['puesto'] ?? '') . ' ' . str_replace('|', ' ', (string)($pe['actividades'] ?? ''))); $r = [];
        foreach (['trabajo en altura' => 'ANDAMI|ALTURA|TECHUMBRE|LINIERO|ESTRUCTUR|MONTADOR|PAILER', 'equipo eléctrico' => 'ELECTRIC|INSTRUMENTI|LINIERO', 'manejo o maquinaria' => 'CHOFER|OPERADOR|MONTACARG|GRUA|GRUERO|CONDUCTOR|MANIOBR',
                  'soldadura' => 'SOLDA', 'espacios confinados' => 'CONFINAD|CALDER|TUBER'] as $que => $re) if (preg_match('/(' . $re . ')/', $k)) $r[] = $que;
        return $r ? implode(' y ', array_slice($r, 0, 2)) : '';
    }
    private static function num(string $t): ?float { return preg_match('/\d+(?:[.,]\d+)?/', $t, $m) ? (float)str_replace(',', '.', $m[0]) : null; }
    /** El número que va pegado a su unidad ($u); si no trae la unidad, el primero que no sea parte del nombre («SpO2», «2 h») ni de una fecha */
    private static function medida(string $t, string $u): ?float {
        if (preg_match('/(\d+(?:[.,]\d+)?)\s*(?:' . $u . ')/iu', $t, $m)) return (float)str_replace(',', '.', $m[1]);
        return self::num((string)preg_replace('/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\b(?:sp|sat)?\.?\s?o\s?[2₂]\b|\d+\s*(?:h|hr|hrs|horas?|min|minutos?)\b/iu', ' ', $t));
    }
    /**
     * Las presiones que trae un texto: [[sistólica, diastólica]…]. «150/95», «150 - 95», «150 sobre 95», «12/8» (en cm de mercurio: 120/80) y al revés («80/120»). Vacío: no se entiende
     */
    private static function presiones(string $t): array {
        $t = (string)preg_replace('/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/', ' ', $t); $r = [];
        preg_match_all('/(?<![\d.,])(\d{2,3})\s*(?:[\/\\\\\-\x{2010}-\x{2015}\x{2212}|]|sobre|x|entre)\s*(\d{2,3})(?![\d])/iu', $t, $m, PREG_SET_ORDER);
        foreach ($m as $x) { $a = max((int)$x[1], (int)$x[2]); $b = min((int)$x[1], (int)$x[2]); if ($a >= 60 && $a <= 280 && $b >= 30 && $b <= 160 && $a > $b) $r[] = [$a, $b]; }
        if (!$r && preg_match('/^\D*(\d{1,2})(?:[.,](\d))?\s*\/\s*(\d{1,2})(?:[.,](\d))?(?:\s*cm\s*(?:de\s*)?hg)?\D*$/iu', $t, $x)) {
            $a = (int)$x[1] * 10 + (int)($x[2] ?? 0); $b = (int)$x[3] * 10 + (int)($x[4] ?? 0); if ($a >= 70 && $a <= 260 && $b >= 40 && $b <= 160 && $a > $b) $r[] = [$a, $b];
        }
        return $r;
    }
    /** La vista de un ojo como 20/x, venga como venga: «20/40», «6/12» o «0.5». null: no se entiende */
    private static function vista(string $t): ?int {
        if (preg_match('/\b20\s*[\/\-]\s*(\d{2,3})/', $t, $x)) return (int)$x[1];
        if (preg_match('/\b6\s*\/\s*(\d{1,2}(?:[.,]\d)?)/', $t, $x)) return (int)round((float)str_replace(',', '.', $x[1]) * 20 / 6);
        if (preg_match('/^\D*([01][.,]\d{1,2})\D*$/', $t, $x) && ($n = (float)str_replace(',', '.', $x[1])) >= 0.05 && $n <= 2) return (int)round(20 / $n);
        return null;
    }
    /** Padecimiento o medicamento => qué conviene ver. Se buscan sin acentos */
    private const PADECE = [
        ['EPILEP|CONVULS', 'Valora si puede trabajar en altura, manejar u operar maquinaria. Pregunta por su última crisis y su tratamiento.'],
        ['DIABET', 'Pregunta cómo la controla y pide una glucosa reciente.'],
        ['HIPERTEN|\\bPRESION (ARTERIAL )?ALTA', 'Toma su presión el día que entre y pregunta si está tomando su medicamento.'],
        ['MARCAPASO', 'Aléjalo de soldadura y campos eléctricos fuertes hasta tener el visto bueno de su cardiólogo.'],
        ['CARDI|INFARTO|ARRITM|CORAZON', 'Pide una valoración cardiológica reciente antes de esfuerzo intenso.'],
        ['\\bASMA|\\bEPOC\\b|BRONQU', 'Valora si puede trabajar con polvo, con humos de soldadura o en espacios confinados. Que traiga su inhalador.'],
        ['VERTIGO|MAREO|SINCOPE|DESMAYO', 'Valora si puede trabajar en altura u operar maquinaria.'],
        ['CLAUSTROF', 'Valora si puede trabajar en espacios confinados.'],
        ['HERNIA|LUMBAL|COLUMNA|CIATICA', 'Valora si puede cargar peso.'],
        ['HIPOACUS|SORDER|AUDITIV', 'Revisa que oiga las alarmas y use su protección.'],
    ];
    /**
     * Los puntos para el médico: [[nivel mal | duda | info, lo que dice el documento, qué conviene ver]…], lo más importante primero, y los valores con su semáforo.
     * Nunca un diagnóstico ni «apto»: sólo qué ver antes de decidir.
     */
    public static function sugerencias(array $s, string $tipo, ?array $pe): array {
        $R = Medico::reglas(); $p = []; $val = []; $doping = self::esAntidoping($tipo); $lim = $R['minSistolica'] . '/' . $R['minDiastolica'] . ' a ' . $R['maxSistolica'] . '/' . $R['maxDiastolica'];
        $di = fn(string $n, string $dato, string $sug) => [$n, $dato, $sug];
        $rt = $s['resultado_texto'];
        if ($s['resultado'] === 'desfavorable' && !$doping) $p[] = $di('mal', 'El documento dice «' . ($rt !== '' ? $rt : 'no apto') . '».', 'Así como está, no respalda que trabaje. Pregunta por qué antes de decidir.');
        elseif ($s['resultado'] !== 'favorable' && !$doping) $p[] = $di('duda', $rt !== '' ? 'El documento dice «' . $rt . '».' : 'No dice si está apto para trabajar.', 'Confírmalo en la hoja o pide uno que lo diga con claridad.');
        elseif (!$doping && preg_match('/\bNO (ES |SE CONSIDERA )?APT[OA]\b|\bINAPT[OA]\b/', self::clave($rt))) $p[] = $di('mal', 'El documento dice «' . $rt . '».', 'Así como está, no respalda que trabaje. Pregunta por qué antes de decidir.');
        elseif (!$doping && preg_match('/\b(RESTRICC|CONDICION|TEMPORAL|LIMITA|RESERVA|SALVO|EXCEPTO|PENDIENTE)/', (string)preg_replace('/\bSIN (NINGUNA? )?(RESTRICC|LIMITA|CONDICION)[A-Z]*/', '', self::clave($rt)))) $p[] = $di('duda', 'El documento dice «' . $rt . '».', 'Ve en la hoja cuál es la condición antes de validarlo.');
        elseif ($doping && !array_filter($s['sustancias'], fn($x) => $x['resultado'] === 'positivo') && preg_match('/\bPOSITIV[OA]\b/', self::clave($rt)) && !preg_match('/\bNEGATIV|\bNO (ES )?POSITIV/', self::clave($rt))) $p[] = $di('mal', 'El resultado dice «' . $rt . '».', 'Revisa cada sustancia en la hoja antes de decidir.');
        // Antidoping
        $pos = array_filter($s['sustancias'], fn($x) => $x['resultado'] === 'positivo'); $nc = array_filter($s['sustancias'], fn($x) => $x['resultado'] === 'no_concluyente');
        foreach ($pos as $x) $p[] = $di('mal', $x['nombre'] . ': positivo.', 'Pide una prueba confirmatoria de laboratorio y pregunta si toma algún medicamento recetado antes de decidir.');
        foreach ($nc as $x) $p[] = $di('duda', $x['nombre'] . ': no concluyente.', 'Pide que repitan la prueba.');
        if ($doping && !$pos && $s['resultado'] === 'desfavorable') $p[] = $di('mal', 'El resultado no es negativo' . ($rt !== '' ? ': «' . $rt . '»' : '') . '.', 'Revisa cada sustancia en la hoja y pide una prueba confirmatoria.');
        if ($doping && !$s['sustancias'] && $s['resultado'] !== 'desfavorable') $p[] = $di('duda', 'No se encontraron las sustancias con su resultado' . ($rt !== '' ? ' (dice «' . $rt . '»)' : '') . '.', 'Compruébalas en la hoja.');
        // Mediciones
        $peso = $talla = $imc = null; $conTa = false;
        // Lo que llegó y no se entiende (o es imposible) se dice: que el médico no crea que no hay nada que ver
        $no = function (string $que, string $v) use (&$p, $di): string { $p[] = $di('duda', $que . ' viene como «' . $v . '».', 'No se pudo interpretar: compruébala en la hoja.'); return 'duda'; };
        foreach ($s['mediciones'] as $m) {
            $v = $m['valor']; $nv = '';
            if ($m['que'] === 'presion_arterial') {
                $conTa = true; $ta = self::presiones($v);
                usort($ta, fn($a, $b) => max($b[0] - $R['maxSistolica'], $b[1] - $R['maxDiastolica']) <=> max($a[0] - $R['maxSistolica'], $a[1] - $R['maxDiastolica']));      // con varias tomas cuenta la más alta
                if (!$ta) $nv = $no('La presión arterial', $v);
                else {
                    [$sis, $dia] = $ta[0]; $c = Medico::categoria($sis, $dia); $tx = 'Presión arterial ' . $sis . '/' . $dia . (count($ta) > 1 ? ' (la más alta de ' . count($ta) . ' tomas)' : '') . ': ' . mb_strtolower(Medico::CATEGORIAS[$c]) . '.';
                    $nv = Medico::aptitud($sis, $dia) === 'A' ? ($c === 'ALTA' ? 'info' : 'bien') : (in_array($c, ['HTA2', 'HTA3'], true) ? 'mal' : 'duda');
                    if ($nv === 'mal') $p[] = $di('mal', $tx, ($c === 'HTA3' ? 'Es muy alta: valora a la persona antes de que entre.' : 'Repite la toma en reposo antes de decidir.') . ' El límite de la planta va de ' . $lim . '.');
                    elseif ($nv === 'duda') $p[] = $di('duda', $tx, ($c === 'BAJA' ? 'Repite la toma y pregunta si ha tenido mareos.' : 'Repite la toma en reposo antes de decidir.') . ' El límite de la planta va de ' . $lim . '.');
                    elseif ($nv === 'info') $p[] = $di('info', $tx, 'Está dentro del límite, cerca de lo alto: conviene volver a tomarla al entrar.');
                }
            } elseif ($m['que'] === 'frecuencia_cardiaca') {
                $n = self::medida($v, 'lpm|lat|bpm|ppm|x|por\s*min');
                if ($n === null || $n < 20 || $n > 250) $nv = $no('La frecuencia cardiaca', $v);
                else {
                    $nv = $n >= $R['frecuenciaMin'] && $n <= $R['frecuenciaMax'] ? 'bien' : 'duda';
                    if ($nv === 'duda') $p[] = $di('duda', 'Frecuencia cardiaca ' . $v . '.', 'Está fuera de ' . $R['frecuenciaMin'] . ' a ' . $R['frecuenciaMax'] . ' por minuto: vuelve a tomarla en reposo.');
                }
            } elseif ($m['que'] === 'saturacion_oxigeno') {
                $n = self::medida($v, '%|por\s*ciento');
                if ($n === null || $n < 40 || $n > 100) $nv = $no('La saturación de oxígeno', $v);
                else {
                    $nv = $n < 90 ? 'mal' : ($n < 94 ? 'duda' : 'bien');
                    if ($nv !== 'bien') $p[] = $di($nv, 'Saturación de oxígeno ' . $v . '.', 'Está baja: vuelve a medirla' . ($nv === 'mal' ? ' y valora a la persona antes de que entre.' : ' y pregunta por tos o falta de aire.'));
                }
            } elseif ($m['que'] === 'temperatura') {
                $n = self::medida($v, '°|º|grados|c\b|f\b'); if ($n !== null && $n >= 93 && $n <= 110) $n = ($n - 32) / 1.8;      // en Fahrenheit
                if ($n === null || $n < 33 || $n > 43) $nv = $no('La temperatura', $v);
                else { $nv = $n >= 37.95 ? 'duda' : 'bien'; if ($nv === 'duda') $p[] = $di('duda', 'Temperatura ' . $v . '.', 'Tenía fiebre el día del examen: pregunta cómo sigue.'); }
            } elseif ($m['que'] === 'glucosa') {
                $mol = (bool)preg_match('/mmol/i', $v); $n = self::medida($v, $mol ? 'mmol' : 'mg'); if ($mol && $n !== null) $n = round($n * 18.016);
                if ($n === null || $n < 20 || $n > 800) $nv = $no('La glucosa', $v);
                else {
                    $ay = $m['ayuno']; $nv = $n < 70 || $n >= 200 ? 'mal' : ($n >= ($ay === 'no' ? 140 : 126) ? 'duda' : ($ay === 'si' && $n >= 100 ? 'info' : 'bien'));
                    $q = 'Glucosa ' . $v . ($mol ? ' (unos ' . (int)$n . ' mg/dL)' : '') . ($ay === 'si' ? ' en ayuno' : ($ay === 'no' ? ' sin ayuno' : '')) . '.';
                    if ($n < 70) $p[] = $di('mal', $q, 'Está baja: repite la medición y pregunta si usa insulina u otro medicamento.');
                    elseif ($nv === 'mal') $p[] = $di('mal', $q, 'Está muy alta: repite la medición y pregunta si tiene diabetes y cómo la controla.');
                    elseif ($nv === 'duda') $p[] = $di('duda', $q, ($ay === '' ? 'No dice si fue en ayuno: confírmalo' : 'Está alta: repítela') . ' y pregunta si tiene diabetes.');
                    elseif ($nv === 'info') $p[] = $di('info', $q, 'Un poco arriba de lo normal en ayuno: conviene repetirla en su siguiente examen.');
                }
            } elseif (in_array($m['que'], ['vision_derecho', 'vision_izquierdo'], true)) {
                $ojo = $m['que'] === 'vision_derecho' ? 'derecho' : 'izquierdo'; $n = self::vista($v);
                if ($n === null) $nv = $no('La vista del ojo ' . $ojo, $v);
                else { $nv = $n > 40 ? 'duda' : 'bien'; if ($nv === 'duda') $p[] = $di('duda', 'Vista del ojo ' . $ojo . ': 20/' . $n . '.', 'Confirma que use sus lentes y valora si puede manejar, operar maquinaria o trabajar en altura.'); }
            } elseif ($m['que'] === 'peso') {
                $lb = (bool)preg_match('/\b(lb|lbs|libras?)\b/i', $v); $n = self::medida($v, $lb ? 'lb|libra' : 'kg|kilo'); if ($lb && $n !== null) $n *= 0.4536; if ($n !== null && $n >= 30 && $n <= 300) $peso = $n;
            } elseif ($m['que'] === 'talla') { $n = self::medida($v, 'm\b|mts?\b|cms?\b|metros?'); if ($n !== null) { $talla = $n > 3 ? $n / 100 : $n; if ($talla < 1.2 || $talla > 2.3) $talla = null; } }
            elseif ($m['que'] === 'imc') { $n = self::medida($v, 'kg'); if ($n !== null && $n >= 10 && $n <= 80) $imc = $n; }
            $val[] = ['nombre' => $m['nombre'] !== '' ? $m['nombre'] : ucfirst(str_replace('_', ' ', $m['que'])), 'valor' => $v, 'n' => $nv];
        }
        $dicho = $imc !== null; if (!$dicho && $peso && $talla) $imc = $peso / ($talla * $talla);
        if ($imc !== null && $imc >= 35) $p[] = $di('duda', 'Índice de masa corporal ' . number_format($imc, 1) . ($dicho ? '' : ' (con su peso y su talla)') . '.', 'Revisa que el arnés y la escalera aguanten su peso y valora si puede trabajar en altura o en espacios confinados.');
        // Lo que dice de la persona
        foreach ($s['menciones'] as $m) {
            $k = self::afirma($m['texto']); $q = '«' . $m['texto'] . '»';      // las reglas, sólo sobre lo que sí dice
            if ($m['tipo'] === 'restriccion') $p[] = $di('duda', 'Trae una restricción: ' . $q . '.', 'Confirma que su trabajo' . (($pe['puesto'] ?? '') !== '' ? ' (' . mb_strtolower((string)$pe['puesto']) . ')' : '') . ' la permite.');
            elseif ($m['tipo'] === 'padecimiento') {
                if (preg_match('/^(ANTECEDENTES? )?(FAMILIAR|HEREDO|AHF)|\b(PADRE|MADRE|PAPA|MAMA|ABUEL[OA]S?|HERMAN[OA]S?|TI[OA]S?|HEREDOFAMILIAR(ES)?|FAMILIARES)\b/', $k)) { $p[] = $di('info', 'De su familia: ' . $q . '.', 'No es de la persona: tenlo en cuenta.'); continue; }
                $sug = 'Pregunta desde cuándo, cómo lo controla y si afecta su trabajo.';
                foreach (self::PADECE as [$re, $t]) if (preg_match('/(' . $re . ')/', $k)) { $sug = $t; break; }
                $p[] = $di('duda', 'Menciona: ' . $q . '.', $sug);
            } elseif ($m['tipo'] === 'medicamento') {
                $sueno = preg_match('/(ZEPAM|ALPRAZOLAM|ZOLPIDEM|TRAMADOL|CODEINA|MORFINA|PREGABALINA|GABAPENTINA|CARBAMAZEPINA|QUETIAPINA|DIFENHIDRAMINA|CLORFENAMINA)/', $k);
                $p[] = $di($sueno ? 'duda' : 'info', 'Toma ' . $q . '.', $sueno ? 'Puede dar sueño: valora si puede trabajar en altura, manejar u operar maquinaria. Algunos también salen en el antidoping.' : 'Pregunta para qué lo toma y si lo toma como se lo indicaron.');
            } elseif ($m['tipo'] === 'alergia') $p[] = $di('info', 'Alergia: ' . $q . '.', 'Tenla a la mano para una emergencia.');
            else $p[] = $di('info', 'El médico que lo revisó le recomendó: ' . $q . '.', 'Pregunta si ya lo hizo.');
        }
        foreach ($s['raro'] as $o) $p[] = $di('duda', $o, 'Compruébalo en la hoja.');
        if (!$doping && !$conTa && preg_match('/\b(MEDIC[OA]|SALUD|APTITUD)\b/', self::clave($tipo))) $p[] = $di('info', 'No trae la presión arterial.', 'Tómala antes de validarlo o pide que la agreguen.');
        if ($s['cedula'] === '' && !$doping) $p[] = $di('info', 'No se encontró la cédula del médico que firma.', 'Compruébala en la hoja.');
        $o = ['mal' => 0, 'duda' => 1, 'info' => 2]; usort($p, fn($a, $b) => $o[$a[0]] <=> $o[$b[0]]);
        $serio = (bool)array_filter($p, fn($x) => $x[0] !== 'info');
        return ['puntos' => array_slice($p, 0, 20), 'valores' => $val, 'riesgo' => $serio && !$doping ? self::riesgo($pe) : ''];
    }
}
