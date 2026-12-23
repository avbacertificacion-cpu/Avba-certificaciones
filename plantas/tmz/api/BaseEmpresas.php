<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — la base de personal POR EMPRESA de la planta (sólo TMZ; cuidado 54)

   Pedido del usuario (23/12/2026): «necesito crear un archivo de Excel donde el usuario pueda ver toda esta información… un apartado
   que diga apto, no apto, es decir, si aparece que puede ingresar, sí… el sistema detecte que está en condiciones, y si dice no, solo
   no lo deje entrar. Y si no aparece en la base de datos, obviamente no va a entrar… tiene que venir organizada por empresa: en la
   primera fila, diga empresa… enseguida venga su correo electrónico. Y todas las personas que vienen con ellos desglosados abajo…
   Al momento de enviar los QRs y yo darle enviar por empresa, que tome el correo que está frente a esa empresa y envíe todos los QRs».

   El archivo (una hoja de Google en la cuenta de AVBA que edita la persona de la planta): TIPO | EMPRESA / NOMBRE | CORREO / ÁREA |
   ¿APTO? | OBSERVACIONES. Un renglón con TIPO = EMPRESA abre el bloque de una empresa (su nombre y su correo) y los de abajo son su
   gente. Llega solo con la copia automática de Drive (api/Drive.php) o se sube a mano en base-empresas.html, y MANDA: lo que dice la
   hoja es lo que hace la caseta.
     - ¿APTO? SÍ: entra. NO: rojo con lo que diga OBSERVACIONES. Vacío: rojo, todavía no lo revisan (nunca entra por omisión).
     - Quien ya no viene: rojo («ya no está en la base»). Conserva su QR, sus registros y su foto: si regresa, es el mismo.
     - Un QR nunca pasa a otra persona (cuidado 51): el número es de la persona, no del renglón. Corregir su nombre lo conserva; el
       nombre de otra persona recibe otro número.
   La caseta usa lo que ya sabía hacer con «ACCESO DENEGADO» (cuidado 46): aquí sólo se escribe el motivo (q.dn) o que es apto (q.ap).
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/Personal.php';

final class BaseEmpresas {
    public const QUIEN = 'BASE DE LA PLANTA';
    public const SIN_REVISAR = 'LA PLANTA TODAVÍA NO LA REVISA (¿APTO? ESTÁ VACÍO)';
    public const YA_NO_VIENE = 'YA NO ESTÁ EN LA BASE DE PERSONAL DE LA PLANTA';
    public const NO_ESTA = 'NO ESTÁ EN LA BASE DE PERSONAL DE LA PLANTA';
    /** Con esta gente o más, una copia que trae menos de la mitad no se aplica sola: casi siempre es un borrado por error */
    private const MIN_GUARDA = 10;
    private PDO $pdo;

    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }
    /** Sólo la planta con la regla `basePorEmpresa` (TMZ) */
    public static function disponible(): bool { return (Planta::datos()['basePorEmpresa'] ?? false) === true; }
    public static function puede(?array $usr): bool { return self::disponible() && in_array((string)($usr['rol'] ?? ''), ['ADMIN', 'PLANTA'], true); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        Personal::asegurarTablas($pdo);
        Requisitos::asegurar($pdo);
        $pdo->exec("CREATE TABLE IF NOT EXISTS base_empresas (
            clave       VARCHAR(150) NOT NULL PRIMARY KEY,
            nombre      VARCHAR(150) NOT NULL,
            correos     VARCHAR(500) NOT NULL DEFAULT '',
            vigente     TINYINT(1)   NOT NULL DEFAULT 1,
            enviado     DATETIME     NULL,
            enviado_a   VARCHAR(500) NOT NULL DEFAULT '',
            enviado_n   INT UNSIGNED NOT NULL DEFAULT 0,
            enviado_por VARCHAR(150) NOT NULL DEFAULT ''
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS base_personas (
            clave       VARCHAR(32)  NOT NULL PRIMARY KEY,
            codigo      VARCHAR(32)  NOT NULL,
            nombre      VARCHAR(150) NOT NULL,
            empresa     VARCHAR(150) NOT NULL,
            tipo        VARCHAR(40)  NOT NULL DEFAULT '',
            area        VARCHAR(150) NOT NULL DEFAULT '',
            apto        CHAR(2)      NOT NULL DEFAULT '',
            nota        VARCHAR(300) NOT NULL DEFAULT '',
            vigente     TINYINT(1)   NOT NULL DEFAULT 1,
            enviado     DATETIME     NULL,
            KEY k_empresa (empresa)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }

    /* ── Leer la hoja ─────────────────────────────────────────── */

    private static function plano($v): string {
        $s = strtr(mb_strtoupper(trim((string)preg_replace('/\s+/u', ' ', (string)$v)), 'UTF-8'), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U']);
        return trim($s, " \t.:;*¿?¡!");
    }
    private static function limpio($v, int $max): string {
        return mb_substr(trim((string)preg_replace('/[\x00-\x1F\x7F\s]+/u', ' ', (string)$v)), 0, $max);
    }
    /** Las columnas de esta base (por sus títulos; las llaves de $filas son los renglones de Excel), o null si el archivo no es de éstos: ['fila', 'tipo', 'nombre', 'correo', 'apto', 'nota'] */
    public static function columnas(array $filas): ?array {
        foreach (array_slice($filas, 0, 15, true) as $i => $r) {
            $c = ['fila' => $i];
            foreach ($r as $j => $v) {
                $t = self::plano($v);
                if ($t === '') continue;
                if (!isset($c['tipo']) && $t === 'TIPO') $c['tipo'] = $j;
                elseif (!isset($c['apto']) && preg_match('/^(ES )?APT[OA]/', $t)) $c['apto'] = $j;
                elseif (!isset($c['nota']) && preg_match('/OBSERVACION|MOTIVO/', $t)) $c['nota'] = $j;
                elseif (!isset($c['correo']) && preg_match('/CORREO|E-?MAIL/', $t)) $c['correo'] = $j;
                elseif (!isset($c['nombre']) && preg_match('/NOMBRE/', $t)) $c['nombre'] = $j;
            }
            if (isset($c['tipo'], $c['apto'], $c['nombre'], $c['correo'])) return $c;
        }
        return null;
    }
    /** ¿Ese archivo es la base por empresa? Las filas de su hoja, o null (también si no se puede leer) */
    public static function filasDe(string $ruta, string $nombre): ?array {
        require_once __DIR__ . '/lib/xlsx_lector.php';
        try { $h = LectorTabla::leerHojas($ruta, $nombre); } catch (\Throwable $e) { return null; }
        foreach (!empty($h['ok']) ? $h['hojas'] : [] as $hoja) if (self::columnas($hoja['renglones'])) return $hoja['renglones'];
        return null;
    }
    /** SI | NO | '' (vacío, o algo que no se entiende: no entra hasta que lo aclaren) */
    private static function apto($v): string {
        $t = self::plano($v);
        if (in_array($t, ['SI', 'S', 'APTO', 'APTA', 'SI APTO', 'SI APTA'], true)) return 'SI';
        return in_array($t, ['NO', 'N', 'NO APTO', 'NO APTA'], true) ? 'NO' : '';
    }
    /** Lo que dice la hoja: ['empresas' => [clave => [nombre, correos]], 'personas' => […], 'avisos' => [texto…]] */
    public static function leer(array $filas): array {
        $c = self::columnas($filas);
        $emps = []; $per = []; $avisos = []; $e = '';
        foreach ($filas as $i => $r) {
            if ($i <= $c['fila']) continue;
            $n = $i;
            $tipo = self::limpio($r[$c['tipo']] ?? '', 40); $nom = self::limpio($r[$c['nombre']] ?? '', 150); $cor = self::limpio($r[$c['correo']] ?? '', 500);
            if (preg_match('/^EMPRESA/', self::plano($tipo))) {
                $e = Personal::claveEmpresa($nom);
                if ($e === '') { $avisos[] = "Renglón $n: dice EMPRESA pero no trae su nombre; su gente no se leyó."; continue; }
                [$bien, $mal] = self::correosDe($cor);
                if ($mal) $avisos[] = "$nom: «" . implode(', ', $mal) . '» no es un correo válido.';
                if (isset($emps[$e])) $avisos[] = "$nom viene dos veces: se juntaron sus personas y sus correos.";
                $emps[$e] = ['nombre' => $emps[$e]['nombre'] ?? $nom, 'correos' => array_values(array_unique(array_merge($emps[$e]['correos'] ?? [], $bien)))];
                continue;
            }
            if ($nom === '') continue;
            if ($e === '') { $avisos[] = "Renglón $n ($nom): no está debajo de una empresa; no se leyó."; continue; }
            $a = self::apto($r[$c['apto']] ?? '');
            $crudo = self::limpio($r[$c['apto']] ?? '', 30);
            if ($a === '' && $crudo !== '') $avisos[] = "$nom: en ¿APTO? dice «{$crudo}»; se toma como sin revisar.";
            $x = ['nombre' => $nom, 'empresa' => $e, 'tipo' => $tipo, 'area' => mb_substr($cor, 0, 150), 'apto' => $a, 'nota' => isset($c['nota']) ? self::limpio($r[$c['nota']] ?? '', 300) : ''];
            $k = self::llave($nom, $e);
            if (isset($per[$k])) {
                // Repetida en su empresa: una sola, y con lo más estricto que digan sus renglones (NO, después sin revisar)
                $avisos[] = "$nom viene dos veces en {$emps[$e]['nombre']}: queda una sola vez" . ($per[$k]['apto'] !== $a ? ', con lo más estricto que dicen sus renglones.' : '.');
                $peso = ['NO' => 0, '' => 1, 'SI' => 2];
                if ($peso[$a] < $peso[$per[$k]['apto']]) $per[$k] = $x;
                continue;
            }
            $per[$k] = $x;
        }
        return ['empresas' => $emps, 'personas' => $per, 'avisos' => $avisos];
    }
    /** Los correos de la celda (separados por coma, punto y coma o espacio): [los buenos, los que no son correos] */
    private static function correosDe(string $t): array {
        require_once __DIR__ . '/Correo.php';
        $bien = $mal = [];
        foreach (preg_split('/[\s,;\/]+/u', $t, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $x) {
            $x = mb_strtolower(trim($x, "<>\"'()"), 'UTF-8');
            if ($x === '') continue;
            if (mb_strlen($x) <= 190 && filter_var($x, FILTER_VALIDATE_EMAIL)) $bien[$x] = $x; else $mal[] = mb_substr($x, 0, 60);
        }
        return [array_slice(array_values($bien), 0, Correo::MAX_DESTINOS), $mal];
    }
    private static function letras(string $s): string {
        return (string)preg_replace('/[^A-Z]+/', '', strtr(self::plano($s), ['Ñ' => 'N']));
    }
    private static function llave(string $nombre, string $empresa): string { return self::letras($nombre) . '|' . $empresa; }

    /* ── Aplicarla ────────────────────────────────────────────── */

    /**
     * Deja la base igual que la hoja. $forzar: también si trae menos de la mitad de la gente que había.
     * ['resultado' => cargada | retenida | error, 'mensaje', 'cifras', 'avisos']
     */
    public function cargar(array $filas, string $quien, bool $forzar = false): array {
        $l = self::leer($filas);
        if (!$l['personas']) return ['resultado' => 'error', 'mensaje' => 'La hoja no trae a ninguna persona debajo de una empresa: no se cambió nada.', 'cifras' => [], 'avisos' => $l['avisos']];
        $candado = 'ca_base_emp_' . substr(sha1((string)$this->pdo->query('SELECT DATABASE()')->fetchColumn()), 0, 12);
        if ((int)$this->pdo->query('SELECT GET_LOCK(' . $this->pdo->quote($candado) . ', 15)')->fetchColumn() !== 1)
            return ['resultado' => 'error', 'mensaje' => 'Se está cargando otra copia en este momento: vuelve a intentarlo.', 'cifras' => [], 'avisos' => []];
        try { return $this->aplicar($l, $quien, $forzar); }
        finally { $this->pdo->query('SELECT RELEASE_LOCK(' . $this->pdo->quote($candado) . ')'); }
    }
    private function aplicar(array $l, string $quien, bool $forzar): array {
        $hay = [];
        foreach ($this->pdo->query("SELECT * FROM base_personas")->fetchAll(PDO::FETCH_ASSOC) as $f) $hay[(string)$f['clave']] = $f;
        $antes = count(array_filter($hay, fn($f) => (int)$f['vigente'] === 1));
        $total = count($l['personas']);
        if (!$forzar && $antes >= self::MIN_GUARDA && $total * 2 < $antes)
            return ['resultado' => 'retenida', 'cifras' => ['personas' => $total, 'antes' => $antes], 'avisos' => $l['avisos'],
                    'mensaje' => "La hoja trae $total personas y había $antes: parece que se borraron renglones por error. No se cambió nada; si está bien así, cárgala a mano en «Personal por empresa»."];
        $de = $this->quienEsQuien($l['personas'], $hay);          // llave de la hoja → su clave de siempre
        $nuevos = array_values(array_filter(array_keys($l['personas']), fn($k) => !isset($de[$k])));
        $nomEmp = fn(string $e): string => $l['empresas'][$e]['nombre'];
        $ins = $this->pdo->prepare("INSERT INTO base_personas (clave, codigo, nombre, empresa) VALUES (?, ?, ?, ?)");
        if ($nuevos) {
            $r = (new Personal($this->pdo))->agregarConIdsNuevos(
                array_map(fn($k) => ['nombre' => $l['personas'][$k]['nombre'], 'empresa' => $nomEmp($l['personas'][$k]['empresa']), 'cargo' => $l['personas'][$k]['area']], $nuevos), $quien,
                function (int $i, string $clave) use ($nuevos, $l, &$de, $ins) {
                    $p = $l['personas'][$nuevos[$i]];
                    $ins->execute([$clave, Personal::idMostrado($clave), $p['nombre'], $p['empresa']]);
                    $de[$nuevos[$i]] = $clave;
                });
            if (isset($r['error'])) return ['resultado' => 'error', 'mensaje' => $r['error'], 'cifras' => [], 'avisos' => $l['avisos']];
        }
        // Lo que dice la hoja, en su lista y en la base de la caseta
        $upd = $this->pdo->prepare("UPDATE base_personas SET nombre = ?, empresa = ?, tipo = ?, area = ?, apto = ?, nota = ?, vigente = 1 WHERE clave = ?");
        $enBase = $this->pdo->prepare("SELECT nombre, empresa, cargo FROM personal WHERE clave = ?");
        $updB = $this->pdo->prepare("UPDATE personal SET nombre = ?, empresa = ?, cargo = ?, actualizado = NOW(), actualizado_por = ? WHERE clave = ?");
        $insB = $this->pdo->prepare("INSERT INTO personal (nombre, empresa, cargo, actualizado_por, clave, codigo, creado, actualizado) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())");
        $cambio = false; $reqs = []; $vienen = []; $cuenta = ['SI' => 0, 'NO' => 0, '' => 0]; $corregidos = [];
        foreach ($l['personas'] as $k => $p) {
            $clave = (string)$de[$k]; $vienen[$clave] = true; $cuenta[$p['apto']]++;
            $era = $hay[$clave] ?? null;
            if ($era && self::letras((string)$era['nombre']) !== self::letras($p['nombre'])) $corregidos[] = $era['nombre'] . ' → ' . $p['nombre'];
            $upd->execute([$p['nombre'], $p['empresa'], $p['tipo'], $p['area'], $p['apto'], $p['nota'], $clave]);
            $b = array_map(fn($x) => mb_substr(textoEstandar($x), 0, 150), [$p['nombre'], $nomEmp($p['empresa']), $p['area']]);
            $enBase->execute([$clave]);
            $ya = $enBase->fetch(PDO::FETCH_NUM);
            if (!$ya) { $insB->execute([...$b, $quien, $clave, Personal::idMostrado($clave)]); $cambio = true; }
            elseif ($ya !== $b) { $updB->execute([...$b, $quien, $clave]); $cambio = true; }
            $reqs[$clave] = [Personal::idMostrado($clave), self::q($p['apto'], $p['nota'])];
        }
        $fuera = 0;
        foreach ($hay as $clave => $f) {
            if (isset($vienen[$clave])) continue;
            if ((int)$f['vigente'] === 1) $fuera++;
            $reqs[$clave] = [(string)$f['codigo'], ['k' => [], 'dn' => self::YA_NO_VIENE]];
        }
        if ($fuera) {
            $st = $this->pdo->prepare("UPDATE base_personas SET vigente = 0 WHERE clave = ?");
            foreach ($hay as $clave => $f) if (!isset($vienen[$clave])) $st->execute([$clave]);
        }
        if (Requisitos::guardar($this->pdo, $reqs, $quien) > 0) $cambio = true;
        $this->pdo->exec("UPDATE base_empresas SET vigente = 0");
        $em = $this->pdo->prepare("INSERT INTO base_empresas (clave, nombre, correos, vigente) VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE nombre = VALUES(nombre), correos = VALUES(correos), vigente = 1");
        foreach ($l['empresas'] as $e => $x) $em->execute([$e, $x['nombre'], implode(', ', $x['correos'])]);
        if ($cambio) Personal::tocarBase($this->pdo);
        $sinCorreo = count(array_filter($l['empresas'], fn($x) => !$x['correos']));
        $cifras = ['personas' => $total, 'empresas' => count($l['empresas']), 'aptas' => $cuenta['SI'], 'no_aptas' => $cuenta['NO'], 'sin_revisar' => $cuenta[''],
                   'nuevas' => count($nuevos), 'fuera' => $fuera, 'corregidas' => count($corregidos), 'sin_correo' => $sinCorreo];
        $dice = ["$total personas de " . count($l['empresas']) . ' empresas', 'aptas: ' . $cuenta['SI'], 'no aptas: ' . $cuenta['NO'], 'sin revisar: ' . $cuenta['']];
        if ($nuevos) $dice[] = 'con QR nuevo: ' . count($nuevos);
        if ($fuera) $dice[] = 'ya no vienen: ' . $fuera;
        return ['resultado' => 'cargada', 'mensaje' => 'La base quedó igual que la hoja: ' . implode(' · ', $dice) . '.', 'cifras' => $cifras,
                'avisos' => array_merge($l['avisos'], array_map(fn($t) => "Nombre corregido, con su mismo QR: $t.", $corregidos))];
    }
    /** Lo que la caseta sabe de esa persona: apta (q.ap) o por qué no entra (q.dn) */
    private static function q(string $apto, string $nota): array {
        if ($apto === 'SI') return ['k' => [], 'ap' => 1];
        return ['k' => [], 'dn' => $apto === 'NO' ? 'NO APTO' . ($nota !== '' ? ' · ' . mb_strtoupper($nota, 'UTF-8') : '') : self::SIN_REVISAR];
    }
    /**
     * A quién de la base corresponde cada persona de la hoja (lo demás es gente nueva): 1) el mismo nombre en la misma empresa —también
     * quien se había ido y regresa—; 2) el nombre corregido («HERNNADEZ» → «HERNANDEZ») de alguien de esa empresa que ya no viene con el
     * de antes, si no hay duda; 3) el mismo nombre, que cambió de empresa; 4) el mismo nombre de quien ya no venía y regresa con otra.
     */
    private function quienEsQuien(array $personas, array $hay): array {
        $de = []; $libre = $hay; $porLlave = [];
        foreach ($hay as $c => $f) $porLlave[self::llave((string)$f['nombre'], (string)$f['empresa'])][] = (string)$c;
        foreach ($personas as $k => $p) if (!empty($porLlave[$k])) { $c = $porLlave[$k][0]; $de[$k] = $c; unset($libre[$c]); }
        $faltan = array_filter(array_keys($personas), fn($k) => !isset($de[$k]));
        $parejas = function (int $vigente, callable $igual) use (&$faltan, &$libre, &$de, $personas) {
            $a = $b = [];
            foreach ($faltan as $k) foreach ($libre as $c => $f)
                if ((int)$f['vigente'] === $vigente && $igual($personas[$k], $f)) { $a[$k][] = (string)$c; $b[(string)$c][] = $k; }
            foreach ($a as $k => $cs) if (count($cs) === 1 && count($b[$cs[0]]) === 1) { $de[$k] = $cs[0]; unset($libre[$cs[0]]); }
            $faltan = array_filter($faltan, fn($k) => !isset($de[$k]));
        };
        $mismo = fn($p, $f) => self::letras((string)$f['nombre']) === self::letras($p['nombre']);
        $parejas(1, fn($p, $f) => (string)$f['empresa'] === $p['empresa'] && Personal::correccionDeNombre((string)$f['nombre'], $p['nombre']));
        $parejas(1, $mismo);
        $parejas(0, $mismo);
        return $de;
    }
    /** (carnets.html) ¿Esta clave es de alguien que ya no viene en la hoja? */
    public static function clavesFuera(PDO $pdo): array {
        if (!self::disponible()) return [];
        self::asegurar($pdo);
        return array_fill_keys(array_map('strval', $pdo->query("SELECT clave FROM base_personas WHERE vigente = 0")->fetchAll(PDO::FETCH_COLUMN)), true);
    }

    /* ── La pantalla «Personal por empresa» (base-empresas.html) ── */

    private static function error(string $t): array { return ['status' => 'error', 'message' => $t]; }
    /** BASE_EMPRESAS: cada empresa con su correo, su gente y cuándo se le mandaron sus QR; y cómo va la hoja */
    public function lista(array $usr): array {
        if (!self::puede($usr)) return self::error('Sólo Administración AVBA y el administrador de la planta.');
        $em = [];
        foreach ($this->pdo->query("SELECT * FROM base_empresas WHERE vigente = 1 ORDER BY nombre")->fetchAll(PDO::FETCH_ASSOC) as $e)
            $em[(string)$e['clave']] = ['clave' => $e['clave'], 'nombre' => $e['nombre'], 'correos' => $e['correos'], 'enviado' => (string)($e['enviado'] ?? ''), 'enviado_a' => $e['enviado_a'],
                                        'enviado_n' => (int)$e['enviado_n'], 'aptas' => 0, 'no_aptas' => 0, 'sin_revisar' => 0, 'sin_enviar' => 0, 'personas' => []];
        foreach ($this->pdo->query("SELECT * FROM base_personas WHERE vigente = 1 ORDER BY nombre")->fetchAll(PDO::FETCH_ASSOC) as $p) {
            $e = (string)$p['empresa'];
            if (!isset($em[$e])) continue;
            $em[$e][['SI' => 'aptas', 'NO' => 'no_aptas', '' => 'sin_revisar'][$p['apto']]]++;
            if ($p['enviado'] === null) $em[$e]['sin_enviar']++;
            $em[$e]['personas'][] = ['qr' => Planta::textoCarnet((string)$p['codigo']), 'nombre' => $p['nombre'], 'area' => $p['area'], 'apto' => $p['apto'], 'nota' => $p['nota'], 'enviado' => $p['enviado'] !== null];
        }
        require_once __DIR__ . '/Drive.php';
        $d = (new CopiaDrive($this->pdo))->estado($usr);
        return ['status' => 'success', 'empresas' => array_values($em), 'planta' => Planta::nombre(), 'escribe' => empty($usr['vista_previa']),
                'drive' => ['activa' => $d['activa'], 'pausa' => $d['pausa'], 'revisado' => $d['revisado'], 'sin_noticias' => $d['sin_noticias'], 'ahora' => $d['ahora'], 'enlace' => $d['enlace'],
                            'ultima' => $d['copias'][0] ?? null, 'puede_configurar' => $d['puede_configurar']]];
    }
    /** BASE_EMPRESAS_CARGAR (archivo; forzar): la hoja descargada, a mano. Sin forzar, una que perdió a media gente pregunta antes */
    public function subir(array $p, array $archivo, array $usr): array {
        if (!self::puede($usr)) return self::error('Sólo Administración AVBA y el administrador de la planta cargan la base.');
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        if ((int)($archivo['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || empty($archivo['tmp_name'])) return self::error('El archivo no llegó completo: vuelve a elegirlo.');
        $filas = self::filasDe((string)$archivo['tmp_name'], (string)($archivo['name'] ?? ''));
        if ($filas === null) return self::error('No es la base por empresa: debe traer los títulos TIPO, EMPRESA / NOMBRE, CORREO y ¿APTO?. Descárgala de Google: Archivo → Descargar → Microsoft Excel.');
        $r = $this->cargar($filas, mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? self::QUIEN), 0, 150), !empty($p['forzar']) && $p['forzar'] !== '0');
        return ['status' => $r['resultado'] === 'error' ? 'error' : 'success', 'message' => $r['mensaje']] + $r;
    }
    /** La gente de una empresa como la dibuja CarnetsPdf ($soloNuevos: a quien no se le ha mandado su QR), o null si la empresa no está */
    public function gente(string $empresa, bool $soloNuevos = false): ?array {
        $st = $this->pdo->prepare("SELECT nombre, correos FROM base_empresas WHERE clave = ? AND vigente = 1");
        $st->execute([$empresa]);
        $e = $st->fetch(PDO::FETCH_ASSOC);
        if (!$e) return null;
        $st = $this->pdo->prepare("SELECT codigo, nombre FROM base_personas WHERE empresa = ? AND vigente = 1" . ($soloNuevos ? ' AND enviado IS NULL' : '') . " ORDER BY nombre");
        $st->execute([$empresa]);
        $gente = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $p) {
            $t = Planta::textoCarnet((string)$p['codigo']);
            $gente[] = ['codigo' => (string)$p['codigo'], 'texto' => $t, 'nombre' => textoEstandar((string)$p['nombre']), 'empresa' => textoEstandar((string)$e['nombre'])] + Personal::caminoQr($t);
        }
        return ['nombre' => (string)$e['nombre'], 'correos' => array_values(array_filter(array_map('trim', explode(',', (string)$e['correos'])))), 'gente' => $gente];
    }
    /** Se le mandaron sus QR: a la empresa y a cada persona de ese envío */
    public function anotarEnvio(string $empresa, array $codigos, array $para, array $usr): void {
        $hora = date('Y-m-d H:i:s', ControlAccesos::ahora());
        $this->pdo->prepare("UPDATE base_empresas SET enviado = ?, enviado_a = ?, enviado_n = ?, enviado_por = ? WHERE clave = ?")
                  ->execute([$hora, mb_substr(implode(', ', $para), 0, 500), count($codigos), mb_substr((string)($usr['nombre'] ?? ''), 0, 150), $empresa]);
        $st = $this->pdo->prepare("UPDATE base_personas SET enviado = ? WHERE clave = ?");
        foreach ($codigos as $c) $st->execute([$hora, ControlAccesos::claveId((string)$c)]);
    }
}
