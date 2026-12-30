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
   gente. La caseta hace lo que diga esta base.

   La hoja y la plataforma conviven (pedido del usuario, el mismo día: «lo del Excel y lo de la plataforma deben convivir. Yo puedo agregar
   cosas a la plataforma y se agregan al Excel, o yo puedo agregar cosas al Excel y puedo consultar desde la plataforma»): en
   base-empresas.html se agregan empresas y personas y se dice quién es apto; un script que vive en la hoja manda lo que tiene (hoja()) y
   escribe en ella lo que se cambió aquí. De cada empresa y cada persona se guarda lo último que se vio en la hoja (h_…): lo que ahora es
   distinto en la hoja lo cambió alguien allá; lo que es distinto en la base, alguien aquí. Si los dos cambiaron lo mismo, gana la hoja,
   salvo ¿APTO?: gana lo más estricto.
     - ¿APTO? SÍ: entra. NO: rojo con lo que diga OBSERVACIONES. Vacío: rojo, todavía no lo revisan (nunca entra por omisión).
     - Quien ya no viene: rojo («ya no está en la base»). Conserva su QR, sus registros y su foto: si regresa, es el mismo.
     - Un QR nunca pasa a otra persona (cuidado 51): el número es de la persona, no del renglón. Corregir su nombre lo conserva; el
       nombre de otra persona recibe otro número.
   La caseta usa lo que ya sabía hacer con «ACCESO DENEGADO» (cuidado 46): aquí sólo se escribe el motivo (q.dn) o que es apto (q.ap).
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/Personal.php';

final class BaseEmpresas {
    public const QUIEN = 'BASE DE LA PLANTA';
    /** Quien marcó el ¿APTO? cuando el cambio vino de la hoja */
    public const LA_HOJA = 'LA HOJA';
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
    /** ¿Autoriza o niega entradas desde la caseta? El guardia y quien registra como él (regla tarjeta.guardiaAutoriza; cuidado 57). Sólo eso: no cambia
        nada más de la base */
    public static function puedeCaseta(?array $usr): bool {
        return self::disponible() && empty($usr['vista_previa']) && ControlAccesos::operaCaseta($usr) && (ControlAccesos::reglasTarjeta()['reglas']['guardiaAutoriza'] ?? false) === true;
    }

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
            enviado_por VARCHAR(150) NOT NULL DEFAULT '',
            h_nombre    VARCHAR(150) NOT NULL DEFAULT '',
            h_correos   VARCHAR(500) NOT NULL DEFAULT '',
            en_hoja     TINYINT(1)   NOT NULL DEFAULT 0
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
            reviso      VARCHAR(150) NOT NULL DEFAULT '',
            revisado    DATETIME     NULL,
            h_nombre    VARCHAR(150) NOT NULL DEFAULT '',
            h_empresa   VARCHAR(150) NOT NULL DEFAULT '',
            h_area      VARCHAR(150) NOT NULL DEFAULT '',
            h_apto      CHAR(2)      NOT NULL DEFAULT '',
            h_nota      VARCHAR(300) NOT NULL DEFAULT '',
            en_hoja     TINYINT(1)   NOT NULL DEFAULT 0,
            KEY k_empresa (empresa)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // La conexión con la hoja (un renglón): la huella de su clave y cómo le fue la última vez
        $pdo->exec("CREATE TABLE IF NOT EXISTS base_hoja (
            id        TINYINT      NOT NULL PRIMARY KEY,
            clave     CHAR(64)     NOT NULL DEFAULT '',
            enlace    VARCHAR(255) NOT NULL DEFAULT '',
            revisado  DATETIME     NULL,
            resultado VARCHAR(12)  NOT NULL DEFAULT '',
            mensaje   VARCHAR(600) NOT NULL DEFAULT '',
            avisos    MEDIUMTEXT   NULL,
            forzar    DATETIME     NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // Las tablas de antes de que la plataforma también escribiera: lo que tenían vino todo de la hoja
        if (!$pdo->query("SHOW COLUMNS FROM base_personas LIKE 'en_hoja'")->fetch()) {
            try {
                $pdo->exec("ALTER TABLE base_empresas ADD COLUMN h_nombre VARCHAR(150) NOT NULL DEFAULT '', ADD COLUMN h_correos VARCHAR(500) NOT NULL DEFAULT '', ADD COLUMN en_hoja TINYINT(1) NOT NULL DEFAULT 0");
                $pdo->exec("UPDATE base_empresas SET h_nombre = nombre, h_correos = correos, en_hoja = 1 WHERE vigente = 1");
                $pdo->exec("ALTER TABLE base_personas ADD COLUMN reviso VARCHAR(150) NOT NULL DEFAULT '', ADD COLUMN revisado DATETIME NULL, ADD COLUMN h_nombre VARCHAR(150) NOT NULL DEFAULT '',
                            ADD COLUMN h_empresa VARCHAR(150) NOT NULL DEFAULT '', ADD COLUMN h_area VARCHAR(150) NOT NULL DEFAULT '', ADD COLUMN h_apto CHAR(2) NOT NULL DEFAULT '',
                            ADD COLUMN h_nota VARCHAR(300) NOT NULL DEFAULT '', ADD COLUMN en_hoja TINYINT(1) NOT NULL DEFAULT 0");
                $pdo->exec("UPDATE base_personas SET h_nombre = nombre, h_empresa = empresa, h_area = area, h_apto = apto, h_nota = nota, en_hoja = 1 WHERE vigente = 1");
            } catch (\Throwable $e) { error_log('[base por empresa] columnas: ' . $e->getMessage()); }
        }
        $hecho[$k] = true;
    }

    /* ── Leer la hoja ─────────────────────────────────────────── */

    private static function plano($v): string {
        $s = strtr(mb_strtoupper(trim((string)preg_replace('/\s+/u', ' ', (string)$v)), 'UTF-8'), ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U']);
        return trim($s, " \t.:;*¿?¡!");
    }
    private static function limpio($v, int $max): string {
        return mb_substr(trim((string)preg_replace('/[\x00-\x1F\x7F\s\x{A0}]+/u', ' ', (string)$v)), 0, $max);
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
        $emps = []; $per = []; $avisos = []; $e = ''; $ultima = $c['fila'];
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
                $emps[$e] = ['nombre' => $emps[$e]['nombre'] ?? $nom, 'correos' => array_values(array_unique(array_merge($emps[$e]['correos'] ?? [], $bien))),
                             'filas' => array_merge($emps[$e]['filas'] ?? [], [$n]), 'fin' => [$n, $nom]];
                $ultima = $n;
                continue;
            }
            if ($nom === '') continue;
            $ultima = $n;
            if ($e === '') { $avisos[] = "Renglón $n ($nom): no está debajo de una empresa; no se leyó."; continue; }
            $a = self::apto($r[$c['apto']] ?? '');
            $crudo = self::limpio($r[$c['apto']] ?? '', 30);
            if ($a === '' && $crudo !== '') $avisos[] = "$nom: en ¿APTO? dice «{$crudo}»; se toma como sin revisar.";
            $x = ['nombre' => $nom, 'empresa' => $e, 'tipo' => $tipo, 'area' => mb_substr($cor, 0, 150), 'apto' => $a, 'nota' => isset($c['nota']) ? self::limpio($r[$c['nota']] ?? '', 300) : '', 'filas' => [$n]];
            $emps[$e]['fin'] = [$n, $nom];
            $k = self::llave($nom, $e);
            if (isset($per[$k])) {
                // Repetida en su empresa: una sola, y con lo más estricto que digan sus renglones (NO, después sin revisar)
                $avisos[] = "$nom viene dos veces en {$emps[$e]['nombre']}: queda una sola vez" . ($per[$k]['apto'] !== $a ? ', con lo más estricto que dicen sus renglones.' : '.');
                $x['filas'] = array_merge($per[$k]['filas'], [$n]);
                $per[$k] = array_merge(self::estricto($a, $per[$k]['apto']) === $per[$k]['apto'] ? $per[$k] : $x, ['filas' => $x['filas']]);
                continue;
            }
            $per[$k] = $x;
        }
        return ['empresas' => $emps, 'personas' => $per, 'avisos' => $avisos, 'col' => $c, 'ultima' => $ultima];
    }
    /** De dos ¿APTO? distintos, el más estricto: NO, después sin revisar */
    private static function estricto(string $a, string $b): string {
        $peso = ['NO' => 0, '' => 1, 'SI' => 2];
        return $peso[$a] < $peso[$b] ? $a : $b;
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
     * Junta la hoja con lo que se cambió en la plataforma. $forzar: también si trae menos de la mitad de la gente que había.
     * ['resultado' => cargada | retenida | error, 'mensaje', 'cifras', 'avisos', 'cambios' => lo que falta escribir en la hoja]
     */
    public function cargar(array $filas, string $quien, bool $forzar = false): array {
        $l = self::leer($filas);
        $nada = ['resultado' => 'error', 'cifras' => [], 'avisos' => $l['avisos'], 'cambios' => []];
        if (!$l['personas']) return ['mensaje' => 'La hoja no trae a ninguna persona debajo de una empresa: no se cambió nada.'] + $nada;
        return $this->conCandado(fn() => $this->aplicar($l, $quien, $forzar)) ?? ['mensaje' => 'Se está guardando otro cambio en este momento: vuelve a intentarlo.', 'avisos' => []] + $nada;
    }
    /** Un cambio a la vez: la hoja y la plataforma nunca escriben al mismo tiempo. null: no se pudo */
    private function conCandado(callable $f): ?array {
        $candado = $this->pdo->quote('ca_base_emp_' . substr(sha1((string)$this->pdo->query('SELECT DATABASE()')->fetchColumn()), 0, 12));
        if ((int)$this->pdo->query("SELECT GET_LOCK($candado, 15)")->fetchColumn() !== 1) return null;
        try { return $f(); } finally { $this->pdo->query("SELECT RELEASE_LOCK($candado)"); }
    }
    private static function ahora(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }
    private const SIN_HOJA = ['h_nombre' => '', 'h_empresa' => '', 'h_area' => '', 'h_apto' => '', 'h_nota' => '', 'en_hoja' => 0];
    /** Toda la tabla por su clave, con sus números como números */
    private function todas(string $tabla): array {
        $r = [];
        foreach ($this->pdo->query("SELECT * FROM $tabla")->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $f['vigente'] = (int)$f['vigente']; $f['en_hoja'] = (int)$f['en_hoja'];
            $r[(string)$f['clave']] = $f;
        }
        return $r;
    }
    /** Escribe en la tabla lo que cambió de cada renglón ($antes: como estaban) */
    private function guardarFilas(string $tabla, array $filas, array $antes): void {
        foreach ($filas as $clave => $f) {
            $a = $antes[$clave] ?? null;
            $c = $a === null ? $f : array_filter($f, fn($v, $k) => $v !== ($a[$k] ?? null), ARRAY_FILTER_USE_BOTH);
            if (!$c) continue;
            $cols = array_keys($c);
            if ($a === null) $this->pdo->prepare("INSERT INTO $tabla (" . implode(', ', $cols) . ") VALUES (" . implode(', ', array_fill(0, count($cols), '?')) . ")")->execute(array_values($c));
            else $this->pdo->prepare("UPDATE $tabla SET " . implode(' = ?, ', $cols) . " = ? WHERE clave = ?")->execute([...array_values($c), $clave]);
        }
    }
    private function aplicar(array $l, string $quien, bool $forzar): array {
        $E = $E0 = $this->todas('base_empresas'); $P = $P0 = $this->todas('base_personas');
        $antes = count(array_filter($P, fn($f) => $f['vigente'] && $f['en_hoja']));
        $total = count($l['personas']);
        if (!$forzar && $antes >= self::MIN_GUARDA && $total * 2 < $antes)
            return ['resultado' => 'retenida', 'cifras' => ['personas' => $total, 'antes' => $antes], 'avisos' => $l['avisos'], 'cambios' => [],
                    'mensaje' => "La hoja trae $total personas y había $antes: parece que se borraron renglones por error. No se cambió nada; si está bien así, dilo en «Personal por empresa»."];
        $avisos = $l['avisos']; $cambios = []; $agregar = []; $corregidos = []; $hoy = self::ahora();
        $celda = function (int $fila, string $es, string $col, string $valor) use (&$cambios, $l) {
            if (isset($l['col'][$col])) $cambios[] = ['op' => 'celda', 'fila' => $fila, 'es' => $es, 'col' => $l['col'][$col] + 1, 'valor' => $valor];
        };

        // ── Las empresas: cuál es cada una (por el nombre que tenía en la hoja o por el de ahora) y qué cambió ──
        $por = [];
        foreach ($E as $c => $e) if ($e['en_hoja'] && $e['h_nombre'] !== '') $por[Personal::claveEmpresa($e['h_nombre'])] ??= (string)$c;
        foreach ([1, 0] as $v) foreach ($E as $c => $e) if ($e['vigente'] === $v) $por[Personal::claveEmpresa($e['nombre'])] ??= (string)$c;
        $cual = []; $porQuitar = [];
        foreach ($l['empresas'] as $k => $x) {
            $s = ['nombre' => $x['nombre'], 'correos' => implode(', ', $x['correos'])];
            $c = $por[$k] ?? null;
            if ($c === null || in_array($c, $cual, true)) { $c = self::claveLibre($k, $E); $E[$c] = ['clave' => $c, 'vigente' => 0, 'en_hoja' => 0, 'h_nombre' => '', 'h_correos' => ''] + $s; }
            $cual[$k] = $c;
            $e = &$E[$c];
            if (!$e['vigente'] && $e['en_hoja']) { $porQuitar[$k] = $c; unset($e); continue; }      // se quitó en la plataforma: abajo, ya que se sabe si le quedó gente
            foreach ($s as $campo => $v) if (!$e['vigente'] || $v !== $e["h_$campo"]) $e[$campo] = $v;     // la hoja cambió: vale lo suyo
            foreach (['nombre' => 'nombre', 'correos' => 'correo'] as $campo => $col)
                if ($e[$campo] !== $s[$campo]) foreach ($x['filas'] as $f) $celda($f, $x['nombre'], $col, $e[$campo]);
            $e = ['vigente' => 1, 'en_hoja' => 1, 'h_nombre' => $s['nombre'], 'h_correos' => $s['correos']] + $e;
            unset($e);
        }

        // ── Las personas ──
        $S = array_map(fn($p) => ['empresa' => $cual[$p['empresa']]] + $p, $l['personas']);
        $de = $this->quienEsQuien($S, $P);
        // (LAL, cuidado 61) Quien es de Control documental no llega por la hoja, ni nueva ni de regreso: con otro QR entraría sin documentos. Tampoco si allá se dio de
        // baja (la hoja se revisa sola cada 5 minutos: la volvería a dejar entrar). Sólo se avisa: agregarla la decide alguien, con «+ Agregar persona»
        $conDoc = 0; $deContratista = [];
        foreach ($S as $k => $s) {
            $f = isset($de[$k]) ? $P[$de[$k]] : null;
            if (($f && ($f['vigente'] || $f['en_hoja'])) || !($d = $this->enDocumental($s['nombre'], true))) continue;
            $avisos[] = $d[3] ? "{$s['nombre']} ya está en Control documental, en {$d[2]}, con el QR {$d[1]}: entra con sus documentos y no se agregó aquí. Si es otra persona que se llama igual, agrégala con «+ Agregar persona»."
                : "{$s['nombre']} era de {$d[2]} en Control documental y se dio de baja: no se agregó aquí. Si ahora es de AVBA o de la planta, agrégala con «+ Agregar persona».";
            unset($S[$k], $de[$k]); $conDoc++; $deContratista[$s['empresa']] = true;
        }
        foreach (array_keys($deContratista) as $c)                                       // si en la hoja sólo venían ellos, su empresa (nueva) tampoco se agrega
            if (!isset($E0[$c]) && !in_array((string)$c, array_column($S, 'empresa'), true)) { unset($E[$c]); $cual = array_diff($cual, [(string)$c]); }
        $nuevos = array_values(array_filter(array_keys($S), fn($k) => !isset($de[$k])));
        if ($nuevos) {
            $this->guardarFilas('base_empresas', $E, $E0); $E0 = $E;
            $r = (new Personal($this->pdo))->agregarConIdsNuevos(
                array_map(fn($k) => ['nombre' => $S[$k]['nombre'], 'empresa' => $E[$S[$k]['empresa']]['nombre'], 'cargo' => $S[$k]['area']], $nuevos), $quien,
                function (int $i, string $clave) use ($nuevos, $S, &$de, &$P, &$P0) {
                    $P[$clave] = $P0[$clave] = $this->insertar($clave, $S[$nuevos[$i]]);
                    $de[$nuevos[$i]] = $clave;
                });
            if (isset($r['error'])) return ['resultado' => 'error', 'mensaje' => $r['error'], 'cifras' => [], 'avisos' => $avisos, 'cambios' => []];
        }
        $vienen = [];
        foreach ($S as $k => $s) {
            $clave = (string)$de[$k]; $vienen[$clave] = true; $f = &$P[$clave];
            if (!$f['vigente'] && $f['en_hoja']) {                                       // se quitó en la plataforma: se quita de la hoja
                foreach ($s['filas'] as $n) $cambios[] = ['op' => 'quitar', 'fila' => $n, 'es' => $s['nombre']];
                unset($f); continue;
            }
            $era = $f['apto']; $eraNombre = $f['nombre'];
            if (!$f['vigente']) { foreach (['nombre', 'empresa', 'area', 'apto', 'nota'] as $campo) $f[$campo] = $s[$campo]; }    // nueva o que regresa
            else {
                foreach (['nombre', 'empresa', 'area', 'nota'] as $campo) if ($s[$campo] !== $f["h_$campo"]) $f[$campo] = $s[$campo];
                if ($s['apto'] !== $f['h_apto']) $f['apto'] = $f['apto'] === $f['h_apto'] ? $s['apto'] : self::estricto($s['apto'], $f['apto']);
            }
            if ($f['tipo'] !== $s['tipo'] && $s['tipo'] !== '') $f['tipo'] = $s['tipo'];
            if ($f['apto'] !== $era || !isset($P0[$clave]) || !$P0[$clave]['vigente']) { $f['reviso'] = $f['apto'] === '' ? '' : self::LA_HOJA; $f['revisado'] = $f['apto'] === '' ? null : $hoy; }
            if (self::letras($eraNombre) !== self::letras($f['nombre']) && $f['vigente']) $corregidos[] = "$eraNombre → {$f['nombre']}";
            $h = ['h_nombre' => $s['nombre'], 'h_empresa' => $s['empresa'], 'h_area' => $s['area'], 'h_apto' => $s['apto'], 'h_nota' => $s['nota'], 'en_hoja' => 1];
            if ($f['empresa'] !== $s['empresa']) {                                       // la plataforma la pasó a otra empresa: sale de ese bloque y entra al otro
                foreach ($s['filas'] as $n) $cambios[] = ['op' => 'quitar', 'fila' => $n, 'es' => $s['nombre']];
                $agregar[$f['empresa']][] = $clave;
            } else foreach (['area' => 'correo', 'apto' => 'apto', 'nota' => 'nota', 'nombre' => 'nombre'] as $campo => $col)
                if ($f[$campo] !== $s[$campo]) foreach ($s['filas'] as $n) $celda($n, $s['nombre'], $col, $campo === 'apto' ? self::aptoHoja($f['apto']) : $f[$campo]);
            $f = ['vigente' => 1] + $h + $f;
            unset($f);
        }
        foreach ($porQuitar as $k => $c) {                                              // sin gente, se quita de la hoja; si allá le agregaron a alguien, se queda
            $x = $l['empresas'][$k];
            if (array_filter($S, fn($s, $n) => $s['empresa'] === $c && $P[$de[$n]]['vigente'], ARRAY_FILTER_USE_BOTH))
                $E[$c] = ['vigente' => 1, 'nombre' => $x['nombre'], 'correos' => implode(', ', $x['correos']), 'h_nombre' => $x['nombre'], 'h_correos' => implode(', ', $x['correos'])] + $E[$c];
            else foreach ($x['filas'] as $f) $cambios[] = ['op' => 'quitar', 'fila' => $f, 'es' => $x['nombre']];
        }
        // ── Quien no está en la hoja: la borraron allá (deja de entrar) o se agregó aquí y todavía no llega (se escribe) ──
        $fuera = 0;
        foreach ($P as $clave => $f) {
            if (isset($vienen[(string)$clave])) continue;
            if ($f['vigente'] && !$f['en_hoja']) {                                        // (h_: lo que se le manda escribir; si aquí cambia antes de que llegue, se nota)
                $agregar[$f['empresa']][] = (string)$clave;
                foreach (['nombre', 'empresa', 'area', 'apto', 'nota'] as $campo) $P[$clave]["h_$campo"] = $f[$campo];
                continue;
            }
            if ($f['vigente']) $fuera++;
            $P[$clave] = ['vigente' => 0] + self::SIN_HOJA + $f;
        }
        $deEmpresa = array_flip($cual);
        $renglon = fn(string $c) => [$P[$c]['tipo'], $P[$c]['nombre'], $P[$c]['area'], self::aptoHoja($P[$c]['apto']), $P[$c]['nota']];
        foreach ($E as $c => $e) {
            $gente = array_map($renglon, $agregar[$c] ?? []);
            if (isset($deEmpresa[$c])) {
                $fin = $l['empresas'][$deEmpresa[$c]]['fin'];
                if ($gente) $cambios[] = ['op' => 'personas', 'fila' => $fin[0], 'es' => $fin[1], 'gente' => $gente];
                continue;
            }
            if ($e['vigente'] && $e['en_hoja'] && !$gente) { $E[$c] = ['vigente' => 0, 'en_hoja' => 0, 'h_nombre' => '', 'h_correos' => ''] + $e; continue; }
            if (!$e['vigente']) { $E[$c] = ['en_hoja' => 0, 'h_nombre' => '', 'h_correos' => ''] + $e; continue; }
            $E[$c] = ['en_hoja' => 0, 'h_nombre' => '', 'h_correos' => ''] + $e;
            $cambios[] = ['op' => 'empresa', 'empresa' => ['EMPRESA', $e['nombre'], $e['correos'], '', ''], 'gente' => $gente];
        }
        $this->guardarFilas('base_empresas', $E, $E0);
        $this->guardarFilas('base_personas', $P, $P0);
        $this->ponerEnCaseta($P, $E, $quien);

        $v = array_filter($P, fn($f) => $f['vigente']); $em = array_filter($E, fn($e) => $e['vigente']);
        $n = array_count_values(array_column($v, 'apto')) + ['SI' => 0, 'NO' => 0, '' => 0];
        $cifras = ['personas' => count($v), 'empresas' => count($em), 'aptas' => $n['SI'], 'no_aptas' => $n['NO'], 'sin_revisar' => $n[''], 'nuevas' => count($nuevos), 'fuera' => $fuera,
                   'corregidas' => count($corregidos), 'con_documentos' => $conDoc, 'sin_correo' => count(array_filter($em, fn($e) => $e['correos'] === ''))];
        $dice = [count($v) . ' personas de ' . count($em) . ' empresas', 'aptas: ' . $n['SI'], 'no aptas: ' . $n['NO'], 'sin revisar: ' . $n['']];
        if ($nuevos) $dice[] = 'con QR nuevo: ' . count($nuevos);
        if ($fuera) $dice[] = 'ya no vienen: ' . $fuera;
        if ($conDoc) $dice[] = 'no se agregaron: ' . $conDoc . ' (de Control documental)';
        return ['resultado' => 'cargada', 'mensaje' => 'Al día: ' . implode(' · ', $dice) . '.', 'cifras' => $cifras, 'cambios' => $cambios,
                'avisos' => array_merge($avisos, array_map(fn($t) => "Nombre corregido, con su mismo QR: $t.", $corregidos))];
    }
    private static function aptoHoja(string $a): string { return $a === 'SI' ? 'SÍ' : $a; }
    /** Una clave para una empresa nueva: su nombre o, si ya la usa otra, con un número */
    private static function claveLibre(string $k, array $E): string {
        for ($c = mb_substr($k, 0, 140), $n = 2; isset($E[$c]); $n++) $c = mb_substr($k, 0, 140) . '~' . $n;
        return $c;
    }
    /** Una persona nueva con el ID que acaba de recibir; entra con sus datos cuando se junta (vigente 0 hasta entonces) */
    private function insertar(string $clave, array $s, int $vigente = 0): array {
        $f = ['clave' => $clave, 'codigo' => Personal::idMostrado($clave), 'nombre' => $s['nombre'], 'empresa' => $s['empresa'], 'tipo' => $s['tipo'], 'area' => $s['area'], 'apto' => $s['apto'],
              'nota' => $s['nota'], 'vigente' => $vigente, 'enviado' => null, 'reviso' => $s['reviso'] ?? '', 'revisado' => $s['revisado'] ?? null] + self::SIN_HOJA;
        $this->guardarFilas('base_personas', [$clave => $f], []);
        return $f;
    }
    /** Lo de esas personas en la base de la caseta: su nombre, su empresa, su área y si puede entrar. Las tabletas sólo bajan la base si algo cambió */
    private function ponerEnCaseta(array $P, array $E, string $quien): void {
        $hay = []; $cambio = false; $reqs = [];
        foreach (array_chunk(array_map('strval', array_keys($P)), 500) as $l) {
            $st = $this->pdo->prepare("SELECT clave, nombre, empresa, cargo FROM personal WHERE clave IN (" . implode(',', array_fill(0, count($l), '?')) . ")");
            $st->execute($l);
            foreach ($st->fetchAll(PDO::FETCH_NUM) as $f) $hay[(string)$f[0]] = array_slice($f, 1);
        }
        $upd = $this->pdo->prepare("UPDATE personal SET nombre = ?, empresa = ?, cargo = ?, actualizado = NOW(), actualizado_por = ? WHERE clave = ?");
        $ins = $this->pdo->prepare("INSERT INTO personal (nombre, empresa, cargo, actualizado_por, clave, codigo, creado, actualizado) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())");
        foreach ($P as $clave => $f) {
            $clave = (string)$clave;
            $reqs[$clave] = [(string)$f['codigo'], $f['vigente'] ? self::q($f['apto'], $f['nota']) : ['k' => [], 'dn' => self::YA_NO_VIENE]];
            if (!$f['vigente']) continue;
            $b = array_map(fn($x) => mb_substr(textoEstandar($x), 0, 150), [$f['nombre'], $E[$f['empresa']]['nombre'] ?? '', $f['area']]);
            if (!isset($hay[$clave])) { $ins->execute([...$b, $quien, $clave, $f['codigo']]); $cambio = true; }
            elseif ($hay[$clave] !== $b) { $upd->execute([...$b, $quien, $clave]); $cambio = true; }
        }
        if (Requisitos::guardar($this->pdo, $reqs, $quien) > 0) $cambio = true;
        if ($cambio) Personal::tocarBase($this->pdo);
    }
    /** Lo que la caseta sabe de esa persona: apta (q.ap) o por qué no entra (q.dn) */
    private static function q(string $apto, string $nota): array {
        if ($apto === 'SI') return ['k' => [], 'ap' => 1];
        return ['k' => [], 'dn' => $apto === 'NO' ? 'NO APTO' . ($nota !== '' ? ' · ' . mb_strtoupper($nota, 'UTF-8') : '') : self::SIN_REVISAR];
    }
    /**
     * A quién de la base corresponde cada persona de la hoja (lo demás es gente nueva): 1) la que en la hoja tenía ese nombre en esa empresa
     * o lo tiene ahora —también quien se había ido y regresa—; 2) el nombre corregido («HERNNADEZ» → «HERNANDEZ») de alguien de esa empresa
     * que ya no viene con el de antes, si no hay duda; 3) el mismo nombre, que cambió de empresa; 4) el mismo nombre de quien ya no venía y
     * regresa con otra.
     */
    private function quienEsQuien(array $personas, array $hay): array {
        $de = []; $libre = $hay; $por = [];
        foreach ($hay as $c => $f) if ($f['en_hoja']) $por[self::llave($f['h_nombre'], $f['h_empresa'])] ??= (string)$c;
        foreach ([1, 0] as $v) foreach ($hay as $c => $f) if ($f['vigente'] === $v) $por[self::llave($f['nombre'], $f['empresa'])] ??= (string)$c;
        foreach ($personas as $k => $p) {
            $c = $por[self::llave($p['nombre'], $p['empresa'])] ?? null;
            if ($c !== null && isset($libre[$c])) { $de[$k] = $c; unset($libre[$c]); }
        }
        $faltan = array_filter(array_keys($personas), fn($k) => !isset($de[$k]));
        $parejas = function (int $vigente, callable $igual) use (&$faltan, &$libre, &$de, $personas) {
            $a = $b = [];
            foreach ($faltan as $k) foreach ($libre as $c => $f)
                if ($f['vigente'] === $vigente && $igual($personas[$k], $f)) { $a[$k][] = (string)$c; $b[(string)$c][] = $k; }
            foreach ($a as $k => $cs) if (count($cs) === 1 && count($b[$cs[0]]) === 1) { $de[$k] = $cs[0]; unset($libre[$cs[0]]); }
            $faltan = array_filter($faltan, fn($k) => !isset($de[$k]));
        };
        $mismo = fn($p, $f) => self::letras($f['nombre']) === self::letras($p['nombre']);
        $parejas(1, fn($p, $f) => $f['en_hoja'] && $f['empresa'] === $p['empresa'] && Personal::correccionDeNombre($f['h_nombre'], $p['nombre']));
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

    /** (personal.html) De esas claves, las que siguen en esta base: [clave => true]. Lo suyo se cambia y se quita aquí (Personal::guardar, eliminar) */
    public static function clavesVigentes(PDO $pdo, array $claves): array {
        if (!self::disponible() || !$claves) return [];
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT clave FROM base_personas WHERE vigente = 1 AND clave IN (" . implode(',', array_fill(0, count($claves), '?')) . ")");
        $st->execute(array_map('strval', array_values($claves)));
        return array_fill_keys(array_map('strval', $st->fetchAll(PDO::FETCH_COLUMN)), true);
    }

    /* ── La hoja de Google (el script que vive en ella; lo arma base-empresas.html) ── */

    private const MAX_FILAS = 5000;
    /** Sin noticias de la hoja en estos minutos, la pantalla avisa (lo normal: cada 5) */
    private const SIN_NOTICIAS_MIN = 30;
    private function conexion(): array {
        return $this->pdo->query("SELECT * FROM base_hoja WHERE id = 1")->fetch(PDO::FETCH_ASSOC) ?: ['clave' => '', 'enlace' => '', 'revisado' => null, 'resultado' => '', 'mensaje' => '', 'avisos' => null, 'forzar' => null];
    }
    private function anotarHoja(array $c): void {
        $this->pdo->exec("INSERT IGNORE INTO base_hoja (id) VALUES (1)");
        $this->pdo->prepare("UPDATE base_hoja SET " . implode(' = ?, ', array_keys($c)) . " = ? WHERE id = 1")->execute(array_values($c));
    }
    /**
     * BASE_HOJA (sin sesión, sólo POST, con la clave que va en el script): {clave, enlace, filas} — la hoja tal como está. Responde lo que hay
     * que escribir en ella (`cambios`; `col`, en qué columna va cada cosa): el script lo escribe y la vuelve a mandar.
     */
    public function hoja(array $p): array {
        $con = $this->conexion();
        $clave = is_string($p['clave'] ?? null) ? trim($p['clave']) : '';
        if ($con['clave'] === '' || $clave === '' || !hash_equals((string)$con['clave'], hash('sha256', $clave))) {
            usleep(400000);                                                              // frena a quien quiera adivinar la clave
            return ['status' => 'error', 'codigo' => 'CLAVE', 'message' => 'La clave no es la de esta planta (o la cambiaron): copia el script otra vez desde «Personal por empresa» → Conectar la hoja.'];
        }
        $filas = [];
        foreach (array_slice(is_array($p['filas'] ?? null) ? array_values($p['filas']) : [], 0, self::MAX_FILAS) as $i => $r)
            $filas[$i + 1] = array_map(fn($x) => is_scalar($x) ? mb_substr((string)$x, 0, 600) : '', array_slice(is_array($r) ? array_values($r) : [], 0, 30));
        $c = self::columnas($filas);
        $forzar = $con['forzar'] !== null && strtotime((string)$con['forzar']) > ControlAccesos::ahora() - 3600;
        $r = $c ? $this->cargar($filas, self::QUIEN, $forzar)
                : ['resultado' => 'error', 'mensaje' => 'La hoja ya no trae sus títulos (TIPO, EMPRESA / NOMBRE, CORREO, ¿APTO?): ponlos otra vez en el primer renglón. No se cambió nada.', 'avisos' => [], 'cambios' => []];
        $enlace = (string)($p['enlace'] ?? '');
        $this->anotarHoja(['revisado' => self::ahora(), 'resultado' => $r['resultado'], 'mensaje' => mb_substr($r['mensaje'], 0, 600), 'avisos' => json_encode(array_slice($r['avisos'], 0, 100), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)]
                          + ($r['resultado'] === 'cargada' && $forzar ? ['forzar' => null] : []) + (preg_match('#^https://docs\.google\.com/[\w\-./?=&%\#]{10,200}$#', $enlace) ? ['enlace' => $enlace] : []));
        return ['status' => 'success', 'resultado' => $r['resultado'], 'message' => $r['mensaje'], 'cambios' => $r['cambios'],
                'col' => $c ? array_map(fn($x) => $x + 1, array_diff_key($c, ['fila' => 0])) : null];
    }
    /** BASE_HOJA_CLAVE (Administración): una clave nueva para el script; la anterior deja de servir. Sólo se ve ahora: aquí queda su huella */
    public function claveHoja(array $usr): array {
        if (!self::disponible() || ($usr['rol'] ?? '') !== 'ADMIN') return self::error('Sólo Administración AVBA conecta la hoja.');
        $clave = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
        $this->anotarHoja(['clave' => hash('sha256', $clave), 'revisado' => null, 'resultado' => '', 'mensaje' => '', 'avisos' => null]);
        return ['status' => 'success', 'clave' => $clave, 'planta' => Planta::nombre()];
    }
    /** BASE_HOJA_FORZAR: la hoja que perdió a media gente sí está bien así: la siguiente vez (una hora) se aplica */
    public function forzarHoja(array $usr): array {
        if (!self::puede($usr)) return self::error('Sólo Administración AVBA y el administrador de la planta.');
        $this->anotarHoja(['forzar' => self::ahora()]);
        return ['status' => 'success', 'message' => 'Listo: se aplica en cuanto la hoja se vuelva a revisar (unos 5 minutos, o al abrirla).'];
    }

    /* ── Lo que se cambia desde la plataforma (base-empresas.html): Administración AVBA y el administrador de la planta ── */

    private static function error(string $t, string $codigo = ''): array { return ['status' => 'error', 'message' => $t] + ($codigo !== '' ? ['codigo' => $codigo] : []); }
    /** Lo que se escribió en un campo: en la hoja nunca queda como una fórmula */
    private static function campo($v, int $max): string { return ltrim(self::limpio(is_scalar($v) ? $v : '', $max), "=+-@ \t"); }
    /** Con permiso y de uno en uno. $f recibe las empresas y las personas de ahora y responde el mensaje (o un error) */
    private function cambiar(array $usr, callable $f, bool $caseta = false): array {
        if (!($caseta ? self::puedeCaseta($usr) : self::puede($usr))) return self::error('Sólo Administración AVBA y el administrador de la planta cambian la base.');
        $r = $this->conCandado(function () use ($usr, $f) {
            $E = $E0 = $this->todas('base_empresas'); $P = $P0 = $this->todas('base_personas');
            $r = $f($E, $P, mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150));
            if ($r['status'] !== 'success') return $r;
            $this->guardarFilas('base_empresas', $E, $E0);
            $this->guardarFilas('base_personas', $P, $P0);
            $this->ponerEnCaseta(array_filter($P, fn($x, $c) => $x !== ($P0[$c] ?? null) || $E[$x['empresa']]['nombre'] !== ($E0[$x['empresa']]['nombre'] ?? null), ARRAY_FILTER_USE_BOTH), $E,
                                 mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? self::QUIEN), 0, 150));
            return $r;
        });
        return $r ?? self::error('Se está guardando otro cambio en este momento: vuelve a intentarlo.');
    }
    /** BASE_EMPRESA_GUARDAR {clave (vacía: nueva), nombre, correos}: su correo es a donde se mandan los QR de su gente */
    public function guardarEmpresa(array $p, array $usr): array {
        $clave = (string)($p['clave'] ?? ''); $nombre = self::campo($p['nombre'] ?? '', 150);
        [$bien, $mal] = self::correosDe(self::limpio(is_scalar($p['correos'] ?? '') ? $p['correos'] ?? '' : '', 500));
        if (mb_strlen(Personal::claveEmpresa($nombre)) < 2) return self::error('Escribe el nombre de la empresa.');
        if ($mal) return self::error('«' . implode(', ', $mal) . '» no es un correo válido.');
        if (!$bien) return self::error('Escribe el correo de la empresa: ahí se mandan los QR de su gente.');
        return $this->cambiar($usr, function (array &$E, array &$P) use ($clave, $nombre, $bien) {
            $k = Personal::claveEmpresa($nombre); $correos = implode(', ', $bien);
            $otra = null;
            foreach ($E as $c => $e) if ((string)$c !== $clave && Personal::claveEmpresa($e['nombre']) === $k && ($e['vigente'] || $otra === null)) { $otra = (string)$c; if ($e['vigente']) return self::error("«{$e['nombre']}» ya está en la lista."); }
            if ($clave === '') {
                $c = $otra ?? self::claveLibre($k, $E);
                $E[$c] = ['clave' => $c, 'nombre' => $nombre, 'correos' => $correos, 'vigente' => 1] + ($E[$c] ?? ['h_nombre' => '', 'h_correos' => '', 'en_hoja' => 0]);
                return ['status' => 'success', 'clave' => $c, 'message' => "Se agregó $nombre."];
            }
            if (empty($E[$clave]['vigente'])) return self::error('Esa empresa ya no está en la lista.');
            $E[$clave] = ['nombre' => $nombre, 'correos' => $correos] + $E[$clave];
            return ['status' => 'success', 'clave' => $clave, 'message' => "Se guardó $nombre."];
        });
    }
    /** BASE_EMPRESA_QUITAR {clave}: sólo una que ya no tiene gente */
    public function quitarEmpresa(array $p, array $usr): array {
        return $this->cambiar($usr, function (array &$E, array &$P) use ($p) {
            $c = (string)($p['clave'] ?? '');
            if (empty($E[$c]['vigente'])) return self::error('Esa empresa ya no está en la lista.');
            if ($n = count(array_filter($P, fn($f) => $f['vigente'] && $f['empresa'] === $c))) return self::error("Todavía tiene $n " . ($n === 1 ? 'persona' : 'personas') . ': quítalas antes.');
            $E[$c]['vigente'] = 0;
            return ['status' => 'success', 'message' => "Se quitó {$E[$c]['nombre']}."];
        });
    }
    /** Marca a una persona como apta, no apta o sin revisar, con quién lo dijo. El motivo es del NO: al cambiarlo por un SÍ se borra */
    private static function marcar(array $f, string $apto, ?string $nota, string $quien): array {
        if ($nota === null && $apto === 'SI' && $f['apto'] === 'NO') $nota = '';
        if ($f['apto'] !== $apto) { $f['reviso'] = $apto === '' ? '' : $quien; $f['revisado'] = $apto === '' ? null : self::ahora(); }
        return ['apto' => $apto, 'nota' => $nota ?? $f['nota']] + $f;
    }
    /* Lo que alguien dejó anotado por confirmar («Confirmar nombre: ¿HERNANDEZ?»). Pedido del usuario: «lo de la corrección de datos de observaciones en
       nombres también debe aparecer en la plataforma… no tengo que acceder al Excel». La página lo pone a la vista, con el nombre ya corregido si la
       nota dice cómo va */
    private const POR_CONFIRMAR = '/^\s*¿?\s*(confirmar|corregir|verificar|revisar)\b/iu';
    /** El nombre como quedaría según la nota: cambia la palabra que más se le parece. '' si la nota no dice cómo va o no está claro */
    private static function sugerido(string $nombre, string $nota): string {
        if (!preg_match('/¿\s*([^¿?]{2,120}?)\s*\?/u', $nota, $m)) return '';
        $va = self::campo($m[1], 150); $junto = self::letras($va); $pal = explode(' ', $nombre); $cual = null; $d = 3;
        if (str_word_count(self::plano($va)) >= 3) $queda = $va;
        else {
            foreach ($pal as $i => $w) if (self::plano($w) !== self::plano($va) && ($x = levenshtein(self::letras($w), $junto)) < $d) { $d = $x; $cual = $i; }
            if ($cual === null) return '';
            $pal[$cual] = $va; $queda = implode(' ', $pal);
        }
        return $queda !== $nombre && Personal::correccionDeNombre($nombre, $queda) ? $queda : '';
    }
    /**
     * (LAL, cuidado 61) ¿Esa persona ya está en el control documental, con su QR? Aquí quien decide son sus documentos: con otro QR de esta lista entraría sin
     * ellos. [su nombre, su QR, su empresa, si sigue activa] o null. Sólo quien sigue activa en una empresa activa ($bajas: también quien ya no); se compara el
     * nombre completo.
     */
    private function enDocumental(string $nombre, bool $bajas = false): ?array {
        if ($this->docs === null) {
            $this->docs = [];
            if (Planta::documental()) {
                Documental::asegurar($this->pdo);
                foreach ($this->pdo->query("SELECT p.nombre, p.codigo, e.nombre AS empresa, (p.activo = 1 AND e.activo = 1) AS activa FROM doc_personas p JOIN doc_empresas e ON e.id = p.empresa_id ORDER BY activa DESC, p.id DESC")->fetchAll(PDO::FETCH_ASSOC) as $f)
                    $this->docs[self::letras((string)$f['nombre'])] ??= [(string)$f['nombre'], Planta::textoCarnet((string)$f['codigo']), (string)$f['empresa'], (bool)$f['activa']];
            }
        }
        $d = $this->docs[self::letras($nombre)] ?? null;
        return $d && ($d[3] || $bajas) ? $d : null;
    }
    private ?array $docs = null;                                                     // la lista de arriba, leída una vez: [letras de su nombre => …]
    /** Quien la agregó o la revisó dijo que no es la del control documental (es otra que se llama igual): se recuerda para no volver a avisar (lista) */
    private function esOtra(string $clave, string $nombre): void {
        if ($d = $this->enDocumental($nombre)) $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")->execute([self::OTRA . $clave, $d[1]]);
    }
    private const OTRA = 'base_otra_';
    /** (La ficha del control documental: Documental::otrosQr) Quien aquí tiene un QR que entra sin documentos: [nombre, su QR, el QR del control documental del que se dijo «es otra persona» o ''] */
    public static function conQrSinDocumentos(PDO $pdo): array {
        if (!self::disponible()) return [];
        try {
            $otra = $pdo->query("SELECT clave, valor FROM ca_ajustes WHERE clave LIKE '" . self::OTRA . "%'")->fetchAll(PDO::FETCH_KEY_PAIR);
            return array_map(fn($f) => [(string)$f[1], Planta::textoCarnet((string)$f[2]), (string)($otra[self::OTRA . $f[0]] ?? '')], $pdo->query("SELECT clave, nombre, codigo FROM base_personas WHERE vigente = 1 AND apto = 'SI'")->fetchAll(PDO::FETCH_NUM));
        } catch (\Throwable $e) { return []; }                                       // esa base todavía no existe (aquí no se crea: quien pregunta puede estar a media transacción)
    }
    /**
     * BASE_PERSONA_GUARDAR {id (vacío: nueva), empresa, nombre, area, tipo, apto, nota, aunque, otra (no es la del control documental)}. Una nueva recibe su QR; quien ya había estado regresa con
     * el suyo. Cambiar el nombre es corregirlo: otra persona se agrega aparte, para que no use el QR de la anterior.
     */
    public function guardarPersona(array $p, array $usr): array {
        $id = ControlAccesos::claveId((string)($p['id'] ?? '')); $nombre = self::campo($p['nombre'] ?? '', 150); $em = (string)($p['empresa'] ?? '');
        $area = self::campo($p['area'] ?? '', 150); $nota = self::campo($p['nota'] ?? '', 300); $apto = self::apto($p['apto'] ?? ''); $tipo = self::campo($p['tipo'] ?? '', 40);
        if (preg_match('/^EMPRESA/', self::plano($tipo))) $tipo = '';                  // (en la hoja, ese tipo abre el bloque de una empresa)
        if (strlen(self::letras($nombre)) < 5 || !str_contains($nombre, ' ')) return self::error('Escribe el nombre completo de la persona.');
        return $this->cambiar($usr, function (array &$E, array &$P, string $quien) use ($p, $id, $nombre, $em, $area, $nota, $apto, $tipo) {
            if (empty($E[$em]['vigente'])) return self::error('Elige su empresa.');
            $llave = self::letras($nombre);
            $iguales = array_filter($P, fn($f, $c) => (string)$c !== $id && self::letras($f['nombre']) === $llave, ARRAY_FILTER_USE_BOTH);
            foreach ($iguales as $f) if ($f['vigente'] && $f['empresa'] === $em) return self::error("$nombre ya está en {$E[$em]['nombre']}.");
            if ($id !== '') {
                if (empty($P[$id]['vigente'])) return self::error('Esa persona ya no está en la lista.');
                if (!Personal::correccionDeNombre($P[$id]['nombre'], $nombre)) return self::error("Su QR es de {$P[$id]['nombre']}. Si es otra persona, agrégala como nueva y quita a ésta.");
                if ($nombre !== $P[$id]['nombre'] && $nota === $P[$id]['nota'] && preg_match(self::POR_CONFIRMAR, $nota)) $nota = '';       // ya se corrigió
                $P[$id] = ['nombre' => $nombre, 'empresa' => $em, 'area' => $area, 'tipo' => $tipo !== '' ? $tipo : $P[$id]['tipo']] + self::marcar($P[$id], $apto, $nota, $quien);
                if (!empty($p['otra'])) $this->esOtra($id, $nombre);
                return ['status' => 'success', 'id' => $id, 'message' => "Se guardó $nombre."];
            }
            // Quien ya sube sus documentos no lleva otro QR (con «aunque», es otra persona que se llama igual)
            if (empty($p['aunque']) && ($d = $this->enDocumental($nombre)))
                return self::error("{$d[0]} ya está en Control documental, en {$d[2]}, con el QR {$d[1]}: entra cuando sus documentos estén aprobados. Agrégala aquí sólo si es otra persona que se llama igual.", 'YA_ESTA');
            foreach ($iguales as $f) if ($f['vigente'] && empty($p['aunque'])) return self::error("Ya hay alguien con ese nombre en {$E[$f['empresa']]['nombre']}, con el QR " . Planta::textoCarnet($f['codigo']) . '.', 'YA_ESTA');
            $tipos = array_count_values(array_filter(array_column($P, 'tipo'))); arsort($tipos);
            $datos = ['nombre' => $nombre, 'empresa' => $em, 'area' => $area, 'tipo' => $tipo !== '' ? $tipo : (string)(array_key_first($tipos) ?? 'TEMPORAL')];
            $antes = array_filter($iguales, fn($f) => !$f['vigente']);
            $suya = array_key_first(array_filter($antes, fn($f) => $f['empresa'] === $em)) ?? (count($antes) === 1 && empty($p['aunque']) ? array_key_first($antes) : null);
            if ($suya !== null) {
                $P[$suya] = $datos + ['vigente' => 1] + self::marcar($P[$suya], $apto, $nota, $quien);
                if (!empty($p['otra'])) $this->esOtra((string)$suya, $nombre);
                return ['status' => 'success', 'id' => (string)$suya, 'message' => "$nombre ya había estado: regresa con su mismo QR, " . Planta::textoCarnet($P[$suya]['codigo']) . '.'];
            }
            $clave = '';
            $r = (new Personal($this->pdo))->agregarConIdsNuevos([['nombre' => $nombre, 'empresa' => $E[$em]['nombre'], 'cargo' => $area]], $quien, function (int $i, string $c) use (&$clave) { $clave = $c; });
            if (isset($r['error'])) return self::error($r['error']);
            if (!empty($p['otra'])) $this->esOtra($clave, $nombre);
            $P[$clave] = $datos + ['vigente' => 1] + self::marcar(['clave' => $clave, 'codigo' => Personal::idMostrado($clave), 'apto' => '', 'nota' => '', 'enviado' => null, 'reviso' => '', 'revisado' => null] + self::SIN_HOJA, $apto, $nota, $quien);
            return ['status' => 'success', 'id' => $clave, 'message' => "Se agregó $nombre con el QR " . Planta::textoCarnet($P[$clave]['codigo']) . '.'];
        });
    }
    /* ── El personal de AVBA de la nómina (cuidado 60): es el de su empresa en esta base ── */

    /** Quiénes son de AVBA en la base: [clave => nombre], los que siguen en ella */
    public function deAvba(): array {
        $E = $this->todas('base_empresas'); $r = [];
        foreach ($this->todas('base_personas') as $c => $f) if ($f['vigente'] && Asistencia::esEmpresaPropia((string)($E[$f['empresa']]['nombre'] ?? ''))) $r[(string)$c] = (string)$f['nombre'];
        return $r;
    }
    /** Agrega a la empresa AVBA a quien Nómina da de alta: apto SÍ y con su QR. ['id' => clave] o ['status' => 'error', …] */
    public function agregarAvba(string $nombre, array $usr): array {
        $em = ''; $n = -1; $cuantos = array_count_values(array_column(array_filter($this->todas('base_personas'), fn($f) => $f['vigente']), 'empresa'));
        foreach ($this->todas('base_empresas') as $c => $e) if ($e['vigente'] && Asistencia::esEmpresaPropia((string)$e['nombre']) && ($cuantos[$c] ?? 0) > $n) { $em = (string)$c; $n = $cuantos[$c] ?? 0; }
        if ($em === '') return self::error('Falta la empresa de AVBA en «Personal por empresa»: agrégala ahí primero.');
        // (Nómina también da de alta: aquí sólo se agrega a alguien de AVBA; lo demás de la base lo cambian Administración y la planta)
        return $this->guardarPersona(['nombre' => $nombre, 'empresa' => $em, 'apto' => 'SI', 'aunque' => 1], ['rol' => 'ADMIN'] + $usr);
    }

    /** BASE_PERSONA_APTO {ids: [...], apto: SI | NO | vacío, nota}: revisar a una o a varias */
    public function revisar(array $p, array $usr): array {
        $ids = array_filter(array_map(fn($x) => ControlAccesos::claveId(is_scalar($x) ? (string)$x : ''), array_slice((array)($p['ids'] ?? []), 0, 2000)));
        $apto = self::apto($p['apto'] ?? ''); $nota = array_key_exists('nota', $p) ? self::campo($p['nota'], 300) : null;
        return $this->cambiar($usr, function (array &$E, array &$P, string $quien) use ($ids, $apto, $nota) {
            $n = 0; $ult = '';
            foreach ($ids as $c) if (!empty($P[$c]['vigente'])) { $P[$c] = self::marcar($P[$c], $apto, $nota, $quien); $n++; $ult = $P[$c]['nombre']; }
            if (!$n) return self::error('Esa persona ya no está en la lista.');
            $q = ['SI' => ['puede entrar', 'pueden entrar'], 'NO' => ['no puede entrar', 'no pueden entrar'], '' => ['queda sin revisar: no entra', 'quedan sin revisar: no entran']][$apto];
            return ['status' => 'success', 'n' => $n, 'message' => $n === 1 ? "$ult {$q[0]}." : "$n personas {$q[1]}."];
        });
    }
    /**
     * CASETA_APTO {codigo, apto: SI | NO, motivo, password}: la caseta autoriza la entrada de alguien o se la niega (cuidado 57). Es el mismo ¿APTO? que
     * marca el administrador de la planta, así que vale desde ese momento, en todas las tabletas, hasta que alguien lo cambie; queda a nombre de la
     * cuenta. Para AUTORIZAR se confirma la contraseña: la tableta está a la mano de quien pasa. Para NEGAR se dice por qué. Sólo a quien ya está en la
     * base: agregar gente es de la planta. No quita un veto ni lo que le falte de otra cosa.
     */
    public function deCaseta(array $p, array $usr): array {
        if (!self::puedeCaseta($usr)) return self::error('Esta cuenta no autoriza entradas.');
        $c = ControlAccesos::claveId(is_scalar($p['codigo'] ?? null) ? (string)$p['codigo'] : '');
        $apto = (string)($p['apto'] ?? ''); $motivo = self::campo($p['motivo'] ?? '', 200);
        if ($c === '' || !in_array($apto, ['SI', 'NO'], true)) return self::error('No se entendió a quién ni qué: vuelve a intentarlo.');
        if ($apto === 'NO' && mb_strlen($motivo) < 3) return self::error('Escribe por qué no puede entrar (lo verán la caseta y la planta).');
        if ($apto === 'SI') {
            $v = (new Auth($this->pdo))->verificarMiContrasena(['password' => is_scalar($p['password'] ?? null) ? (string)$p['password'] : ''], $usr);
            if ($v['status'] !== 'success') return $v + ['codigo' => 'CONTRASENA'];
        }
        return $this->cambiar($usr, function (array &$E, array &$P, string $quien) use ($c, $apto, $motivo) {
            if (empty($P[$c]['vigente'])) return self::error('No está en la base de personal de la planta: la agrega el administrador de la planta en «Personal por empresa».', 'NO_ESTA');
            $x = $P[$c]; $nota = $motivo;
            if ($apto === 'SI') {                                  // que la planta vea qué decía antes; una nota por confirmar no se pierde
                $antes = $x['apto'] === 'NO' ? ' (estaba NO APTO' . ($x['nota'] !== '' ? ': ' . $x['nota'] : '') . ')' : '';
                $nota = $x['apto'] === 'SI' || ($motivo === '' && $antes === '') ? null
                    : mb_substr(($antes === '' && $x['nota'] !== '' ? $x['nota'] . ' · ' : '') . 'Autorizó la caseta' . ($motivo !== '' ? ': ' . $motivo : '') . $antes, 0, 300);
            }
            $P[$c] = self::marcar($x, $apto, $nota, $quien);
            $q = self::q($P[$c]['apto'], $P[$c]['nota']);
            return ['status' => 'success', 'apto' => $apto, 'dn' => $q['dn'] ?? null, 'message' => $x['nombre'] . ($apto === 'SI' ? ' ya puede entrar.' : ' ya no puede entrar.')];
        }, true);
    }
    /** BASE_PERSONA_QUITAR {id}: deja de poder entrar; conserva su QR por si regresa */
    public function quitarPersona(array $p, array $usr): array {
        return $this->cambiar($usr, function (array &$E, array &$P) use ($p) {
            $c = ControlAccesos::claveId((string)($p['id'] ?? ''));
            if (empty($P[$c]['vigente'])) return self::error('Esa persona ya no está en la lista.');
            $P[$c]['vigente'] = 0;
            return ['status' => 'success', 'message' => "Se quitó {$P[$c]['nombre']}: ya no puede entrar."];
        });
    }

    /* ── La pantalla «Personal por empresa» (base-empresas.html) ── */

    /** BASE_EMPRESAS: cada empresa con su correo, su gente y cuándo se le mandaron sus QR; y cómo va la hoja */
    public function lista(array $usr): array {
        if (!self::puede($usr)) return self::error('Sólo Administración AVBA y el administrador de la planta.');
        $em = []; $faltan = 0;                                                         // $faltan: lo que se cambió aquí y todavía no está en la hoja
        $P = $this->todas('base_personas'); $E = $this->todas('base_empresas');
        $otras = $this->pdo->query("SELECT clave, valor FROM ca_ajustes WHERE clave LIKE '" . self::OTRA . "%'")->fetchAll(PDO::FETCH_KEY_PAIR);
        uasort($P, fn($a, $b) => strcoll(self::plano($a['nombre']), self::plano($b['nombre']))); uasort($E, fn($a, $b) => strcoll(self::plano($a['nombre']), self::plano($b['nombre'])));
        foreach ($E as $c => $e) {
            if ($e['vigente'] ? !$e['en_hoja'] || $e['nombre'] !== $e['h_nombre'] || $e['correos'] !== $e['h_correos'] : $e['en_hoja']) $faltan++;
            if ($e['vigente']) $em[(string)$c] = ['clave' => (string)$c, 'nombre' => $e['nombre'], 'correos' => $e['correos'], 'enviado' => (string)($e['enviado'] ?? ''), 'enviado_a' => (string)($e['enviado_a'] ?? ''),
                                                  'enviado_n' => (int)($e['enviado_n'] ?? 0), 'aptas' => 0, 'no_aptas' => 0, 'sin_revisar' => 0, 'sin_enviar' => 0, 'personas' => []];
        }
        foreach ($P as $p) {
            if ($p['vigente'] ? !$p['en_hoja'] || array_filter(['nombre', 'empresa', 'area', 'apto', 'nota'], fn($x) => $p[$x] !== $p["h_$x"]) : $p['en_hoja']) $faltan++;
            $e = $p['empresa'];
            if (!$p['vigente'] || !isset($em[$e])) continue;
            $em[$e][['SI' => 'aptas', 'NO' => 'no_aptas', '' => 'sin_revisar'][$p['apto']]]++;
            if ($p['enviado'] === null) $em[$e]['sin_enviar']++;
            $d = $this->enDocumental($p['nombre']); if ($d && ($otras[self::OTRA . $p['clave']] ?? '') === $d[1]) $d = null;       // (LAL) su empresa ya la registró: tiene dos QR y éste no pide documentos
            $em[$e]['personas'][] = ['id' => $p['clave'], 'qr' => Planta::textoCarnet($p['codigo']), 'nombre' => $p['nombre'], 'area' => $p['area'], 'tipo' => $p['tipo'], 'apto' => $p['apto'], 'nota' => $p['nota'],
                                     'confirmar' => $p['apto'] !== 'NO' && preg_match(self::POR_CONFIRMAR, $p['nota']) === 1, 'sugerido' => $p['apto'] !== 'NO' ? self::sugerido($p['nombre'], $p['nota']) : '',
                                     'enviado' => $p['enviado'] !== null, 'reviso' => $p['reviso'], 'revisado' => (string)($p['revisado'] ?? '')] + ($d ? ['documental' => ['qr' => $d[1], 'empresa' => $d[2]]] : []);
        }
        $h = $this->conexion(); $activa = $h['clave'] !== '';
        $st = $this->pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'drive_enlace'");
        return ['status' => 'success', 'empresas' => array_values($em), 'planta' => Planta::nombre(), 'escribe' => empty($usr['vista_previa']), 'ahora' => self::ahora(),
                'hoja' => ['activa' => $activa, 'enlace' => $h['enlace'] ?: (string)($st->fetchColumn() ?: ''), 'revisado' => (string)($h['revisado'] ?? ''), 'resultado' => $h['resultado'], 'mensaje' => $h['mensaje'],
                           'avisos' => json_decode((string)$h['avisos'], true) ?: [], 'faltan' => $faltan, 'puede_conectar' => ($usr['rol'] ?? '') === 'ADMIN' && empty($usr['vista_previa']),
                           'sin_noticias' => $activa && $h['revisado'] !== null && strtotime((string)$h['revisado']) < ControlAccesos::ahora() - self::SIN_NOTICIAS_MIN * 60]];
    }
    /** BASE_EMPRESAS_CARGAR (archivo; forzar): la hoja descargada, a mano. Sin forzar, una que perdió a media gente pregunta antes */
    public function subir(array $p, array $archivo, array $usr): array {
        if (!self::puede($usr)) return self::error('Sólo Administración AVBA y el administrador de la planta cargan la base.');
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        if ((int)($archivo['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || empty($archivo['tmp_name'])) return self::error('El archivo no llegó completo: vuelve a elegirlo.');
        $filas = self::filasDe((string)$archivo['tmp_name'], (string)($archivo['name'] ?? ''));
        if ($filas === null) return self::error('No es la base por empresa: debe traer los títulos TIPO, EMPRESA / NOMBRE, CORREO y ¿APTO?. Descárgala de Google: Archivo → Descargar → Microsoft Excel.');
        $r = $this->cargar($filas, mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? self::QUIEN), 0, 150), !empty($p['forzar']) && $p['forzar'] !== '0');
        unset($r['cambios']);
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
