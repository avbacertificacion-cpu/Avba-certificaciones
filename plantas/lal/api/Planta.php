<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — ¿de qué planta es esta instalación?

   Cada planta es una copia del mismo sistema en su propia carpeta del hosting, con su propia base de datos
   (su config/config.php) y sus propias cuentas:
     public_html/controlaccesos/       → ATC (la primera)
     public_html/controlaccesos-cdu/   → CDU (lee el QR de la credencial)
   La carpeta dice cuál es (la página decide igual: js/planta.js). config.php puede fijarla con
   define('PLANTA', 'cdu') —las pruebas lo hacen—. ATC no tiene archivo de reglas propio: todo queda como
   siempre. Las demás, api/plantas/<clave>.json: su nombre, cómo se lee su credencial y las reglas del lector
   que cambian (van encima de api/accesos-tarjeta.json).
   ══════════════════════════════════════════════════════════════ */
final class Planta {
    private static ?string $clave = null;
    private static ?array $datos = null;

    /** '' (ATC) | 'cdu' | … */
    public static function clave(): string {
        if (self::$clave !== null) return self::$clave;
        $c = '';
        if (defined('PLANTA')) $c = (string)PLANTA;
        elseif (preg_match('/^controlaccesos-([a-z0-9]{1,20})$/i', basename(dirname(__DIR__)), $m)) $c = $m[1];
        elseif (preg_match('#/controlaccesos-([a-z0-9]{1,20})/#i', (string)($_SERVER['SCRIPT_NAME'] ?? ''), $m)) $c = $m[1];
        $c = strtolower(preg_replace('/[^a-z0-9]/i', '', $c));
        return self::$clave = ($c === 'atc' ? '' : $c);
    }

    /** Lo de su archivo api/plantas/<clave>.json ([] para ATC o si no existe). */
    public static function datos(): array {
        if (self::$datos !== null) return self::$datos;
        $c = self::clave();
        $d = [];
        if ($c !== '') {
            $j = @file_get_contents(__DIR__ . '/plantas/' . $c . '.json');
            $d = is_string($j) ? json_decode($j, true) : null;
            if (!is_array($d)) $d = [];
        }
        return self::$datos = $d;
    }

    /** ¿Tiene sus reglas? Sin su archivo (o con uno que no se entiende, p. ej. a media publicación) trabajaría con las de ATC sin avisar: sin
     *  sus vetos, sin su IMSS… Entonces no contesta (503): las tabletas esperan y lo vuelven a intentar, no se pierde nada. ATC no tiene archivo. */
    public static function completa(): bool { return self::clave() === '' || trim((string)(self::datos()['nombre'] ?? '')) !== ''; }
    /** Con las reglas incompletas, contesta 503 en texto (no JSON: así nada lo toma por una respuesta) y termina. */
    public static function exigirCompleta(): void {
        if (self::completa()) return;
        error_log('[planta] faltan las reglas de la planta ' . self::clave() . ' (api/plantas/' . self::clave() . '.json)');
        while (ob_get_level()) ob_end_clean();
        http_response_code(503);
        header('Content-Type: text/plain; charset=utf-8'); header('Retry-After: 30'); header('Cache-Control: no-store');
        exit('La planta ' . strtoupper(self::clave()) . ' no está completa en el servidor: inténtalo en un momento.');
    }

    /** Los puestos del personal de AVBA de la planta (regla puestosAvba; CDU: «Control de acceso», «Supervisores de seguridad»…): la lista
        desplegable al aprobar un registro por enlace. [] sin la regla. */
    public static function puestosAvba(): array {
        $l = self::datos()['puestosAvba'] ?? [];
        $out = [];
        foreach (is_array($l) ? $l : [] as $x) {
            $x = trim((string)preg_replace('/\s+/u', ' ', (string)$x));
            if ($x !== '' && !in_array($x, $out, true)) $out[] = mb_substr($x, 0, 100);
        }
        return $out;
    }

    /** Los puestos del personal de AVBA que trabajan en turno de día o de noche (regla puestosConTurno; CDU: «Control de acceso»,
        «Paramédicos», «Médicos»; cuidado 37). Los demás, un solo turno. [] sin la regla: nadie tiene turno (ATC). */
    public static function puestosConTurno(): array {
        $l = self::datos()['puestosConTurno'] ?? [];
        $out = [];
        foreach (is_array($l) ? $l : [] as $x) {
            $x = trim((string)preg_replace('/\s+/u', ' ', (string)$x));
            if ($x !== '' && !in_array($x, $out, true)) $out[] = mb_substr($x, 0, 100);
        }
        return $out;
    }

    /** «ATC», «CDU». */
    public static function nombre(): string {
        $n = trim((string)(self::datos()['nombre'] ?? ''));
        return $n !== '' ? mb_substr($n, 0, 40) : (self::clave() === '' ? 'ATC' : strtoupper(self::clave()));
    }

    /** Como la conocen las empresas: «La Laguna (Gómez Palacio, Durango)», o sólo «La Laguna» (sin el lugar: para un título). En los correos y en el portal
        de los proveedores las siglas no dicen nada (cuidado 61; reglas nombreCompleto y lugar). Sin ellas, el nombre corto. */
    public static function nombrePublico(bool $conLugar = true): string {
        $n = trim((string)(self::datos()['nombreCompleto'] ?? '')); $l = trim((string)(self::datos()['lugar'] ?? ''));
        return $n === '' ? self::nombre() : mb_substr($n, 0, 60) . ($conLugar && $l !== '' ? ' (' . mb_substr($l, 0, 60) . ')' : '');
    }

    /** Cómo se lee la credencial de acceso: 'ocr' (el texto impreso, con la app) | 'qr'. */
    public static function lector(): string {
        return (self::datos()['lector'] ?? '') === 'qr' ? 'qr' : 'ocr';
    }

    /** La planta donde trabaja el personal de AVBA de este acceso (control de asistencia; ver Asistencia::plantaDelPersonal). */
    public static function plantaDelPersonal(string $porOmision): string {
        $n = trim((string)(self::datos()['plantaDelPersonal'] ?? ''));
        return $n !== '' ? mb_substr($n, 0, 80) : $porOmision;
    }

    /**
     * La FICHA de cada persona en la caseta (cuidado 20: su fotografía —se pide la primera vez y después se enseña—, sus
     * incidencias en amarillo al leer su credencial, los vetos —rojo, «ACCESO NEGADO»— y la salida en azul): sólo en la planta que
     * la tiene (tarjeta.fichaPersona de api/plantas/<clave>.json: CDU). ATC no la tiene: su caseta sigue como siempre (pedido del
     * usuario: «en ATC esos cambios no debieron suceder, por eso separamos las plantas»).
     */
    public static function fichaPersona(): bool { return (self::datos()['tarjeta']['fichaPersona'] ?? false) === true; }
    /**
     * ¿La caseta toma y enseña la fotografía de las personas? (TMZ, cuidado 59; pedido del usuario, 24/12/2026: «vamos a quitar el tema de las
     * fotografías. No va a tomar fotografías»: tarjeta.fotoPersona en false.)
     */
    public static function fotografias(): bool { return (self::datos()['tarjeta']['fotoPersona'] ?? true) !== false; }

    /**
     * La BASE LOCAL del equipo (cuidado 22: «Preparando este equipo» al iniciar sesión, que baja la base, los avisos y las
     * fotografías, y las fotos que se enseñan desde el equipo): sólo en la planta que la tiene (tarjeta.baseLocal: CDU). En ATC,
     * como siempre: se entra directo y la caseta baja la base al abrir.
     */
    public static function baseLocal(): bool { return (self::datos()['tarjeta']['baseLocal'] ?? false) === true; }

    /**
     * La CONSULTA EN LÍNEA (cuidado 25; tarjeta.consultaEnLinea: CDU). Pedido del usuario: «Si el equipo está conectado al internet,
     * las consultas deben de ser a la base de datos. Si el equipo no tiene internet, las consultas deben de ser locales». Al leer
     * una credencial (y en «Buscar persona», la pantalla del supervisor y el servicio médico) el equipo con internet le pregunta al
     * servidor por esa persona (PERSONA_EN_LINEA, CURSOS_PERSONA) y enseña lo de la base de datos; sin internet, o si el servidor
     * no contesta a tiempo, la copia del equipo (la base local). ATC no la tiene: sus consultas siguen con la copia del equipo.
     */
    public static function consultaEnLinea(): bool { return (self::datos()['tarjeta']['consultaEnLinea'] ?? false) === true; }

    /**
     * ¿Cómo registra cada tableta lo decide el guardia? (tarjeta.modoEquipo: CDU). Normal, Siempre ENTRADA o Siempre SALIDA se
     * elige en la caseta después de iniciar sesión y cada tableta recuerda el suyo (pedido del usuario: «Esta opción se deberá
     * poder cambiar aún cuando ya se inició sesión, eso lo decide el guardia»); lo de Cuentas es con lo que empieza. ATC no la
     * tiene: lo decide la cuenta, como siempre.
     */
    public static function modoEquipo(): bool { return (self::datos()['tarjeta']['modoEquipo'] ?? false) === true; }

    /**
     * ¿La misma tableta registra las entradas y las salidas? (tarjeta.entradaSalidaAuto: TMZ). Pedido del usuario: «Necesito que en
     * TMZ la misma tablet funcione para entradas y salidas, ya que va a haber menos personal. Si alguien ya checó entrada, se debe
     * marcar como salida la próxima vez que escanee». Lo decide la tableta con lo último de la persona (accesos.html, ultimaAuto);
     * aquí, una tableta en ese modo (modo_equipo A) registra los dos tipos, con el turno del reloj. ATC y CDU no la tienen.
     */
    public static function entradaSalidaAuto(): bool { return self::modoEquipo() && (self::datos()['tarjeta']['entradaSalidaAuto'] ?? false) === true; }

    /**
     * ¿Se entra con un documento oficial —la INE, la licencia o el pasaporte— y el QR queda de respaldo? (tarjeta.documentoOficial:
     * TMZ; pedido del usuario: «validamos la entrada con documentos oficiales el principal es ine o licencia, de ahí pasaporte, con eso
     * evitamos generar qr»; api/DocumentoOficial.php, cuidado 53). ATC y CDU no la tienen.
     */
    public static function documentoOficial(): bool { return (self::datos()['tarjeta']['documentoOficial'] ?? false) === true; }

    /**
     * Los perfiles que sólo existen en esta planta (su archivo: perfiles). CDU: SUPERVISOR, el supervisor que escanea el QR del
     * carnet y ve los cursos DC-3 vigentes de la persona (supervisor.html), y AUXILIAR, que sólo sube el Excel de la base del
     * personal (cargar-base.html). ATC no tiene: su lista de perfiles no cambia.
     */
    public static function perfiles(): array {
        $p = self::datos()['perfiles'] ?? [];
        return is_array($p) ? array_values(array_unique(array_filter(array_map(fn($x) => strtoupper(trim((string)$x)), $p), fn($x) => $x !== ''))) : [];
    }

    /**
     * La vista previa de los perfiles (vistaPerfiles: CDU): Administración AVBA ve el sistema como lo ve cada perfil —el guardia, el
     * administrador de la planta, el cliente…—, sólo para ver (api/VistaPrevia.php, perfiles.html). ATC no la tiene.
     */
    public static function vistaPerfiles(): bool { return (self::datos()['vistaPerfiles'] ?? false) === true; }

    /**
     * «Días omitidos» con la opción «Todo el día y su turno de noche» (omitirTurnoNoche): hasta las 06:30 del día siguiente,
     * también de hoy hacia adelante (api/Omitidos.php, omitidos.html). ATC no la tiene: es otro sistema y sigue como siempre.
     */
    public static function omitirTurnoNoche(): bool { return (self::datos()['omitirTurnoNoche'] ?? false) === true; }

    /**
     * Actualizar la base desde el SharePoint del cliente (sharepoint: CDU; api/SharePoint.php): en «Personal y permisos», el
     * enlace del archivo (se pega cada vez que cambia), «Abrir en SharePoint» y «Cargar el archivo descargado» con la revisión de
     * siempre; y la revisión avisa si el Excel es más viejo que el último que se cargó. ATC no la tiene y sigue como siempre.
     */
    public static function sharepoint(): bool { return (self::datos()['sharepoint'] ?? false) === true; }

    /**
     * El control documental de contratistas (documental: TMZ; api/Documental.php, cuidado 51): las empresas suben los documentos de
     * la empresa y de su personal y la revisión documental de AVBA los aprueba, observa o rechaza. Las demás plantas no lo tienen.
     */
    public static function documental(): bool { return (self::datos()['documental'] ?? false) === true; }
    /** (LAL, cuidado 64) Lo que se le pide a alguien por su puesto aunque no se marque: {«Segurista o paramédico»: expresión que reconoce el puesto, en mayúsculas y sin acentos}. '' si nada */
    public static function actividadPorPuesto(string $puesto): string {
        if ($puesto === '') return '';
        foreach ((array)(self::datos()['actividadPorPuesto'] ?? []) as $a => $re) if (is_string($re) && $re !== '' && @preg_match('/' . $re . '/', $puesto) === 1) return (string)$a;
        return '';
    }
    /**
     * (TMZ, fase 2 del control documental) ¿Ese ID es un carnet que da el control documental? En la planta con la regla, los números del
     * carnet de ingreso (del 1 al 9999 con «TMZ-0001») los da Documental al registrar a cada persona: «Cargar Excel» y Personal y permisos
     * no los ponen, no los cambian ni los quitan (los IDs del sistema, 30001…, y el QR propio de AVBA, 70001…, siguen como siempre).
     */
    public static function idDocumental(string $clave): bool {
        if (!self::documental() || !ctype_digit($clave)) return false;
        $c = self::carnet();
        $n = (int)$clave;
        return $c !== null && $n >= 1 && $n < 10 ** $c['digitos'];
    }

    /**
     * Los IDs los pone el sistema (la planta que controla sus credenciales: CDU). `automaticos`: al cargar el Excel, quien
     * viene sin ID recibe el siguiente; al agregar a alguien, el ID puede quedar vacío. `desde`: el primer número (10001:
     * siempre 5 números, sin ceros a la izquierda). `fijos`: un ID nunca cambia de persona (su carnet ya está impreso): al
     * cargar el Excel, el renglón con un ID de la base y el nombre de otra persona no se carga (Personal::importar,
     * correccionDeNombre). En ATC el ID es el de la credencial del cliente: nada de esto.
     */
    public static function ids(): array {
        $i = self::datos()['ids'] ?? null;
        $desde = is_array($i) ? (int)($i['desde'] ?? 0) : 0;
        $desde = $desde >= 1 && $desde <= 99999 ? $desde : 10001;
        // ids.propios (CDU): los IDs del QR propio del personal de AVBA (Control de asistencia → Colaboradores), aparte de los del
        // cliente y de los que pone el sistema: desde ese número hasta el 99998 (el 99999 es el código de prueba del supervisor)
        $pd = is_array($i) && is_array($i['propios'] ?? null) ? (int)($i['propios']['desde'] ?? 0) : 0;
        $propios = !empty($i['automaticos']) && $pd > $desde && $pd < 99998 ? ['desde' => $pd, 'hasta' => 99998] : null;
        return ['automaticos' => is_array($i) && !empty($i['automaticos']), 'desde' => $desde,
                'fijos' => is_array($i) && !empty($i['fijos']), 'propios' => $propios];
    }
    /**
     * (TMZ, cuidado 60) ¿El personal de AVBA de la nómina es el de «Personal por empresa», con el MISMO QR que ya tiene? (regla avbaDeLaBase.) Un solo
     * QR por persona: con dos, en CDU siguieron pasando con el de antes y la nómina no les contó sus días.
     */
    public static function avbaDeLaBase(): bool { return (self::datos()['avbaDeLaBase'] ?? false) === true && (self::datos()['basePorEmpresa'] ?? false) === true; }
    /** ¿Ese ID (la clave, sin ceros) es del QR propio del personal de AVBA (ids.propios: CDU)? Siempre false sin la regla (ATC). */
    public static function idPropio(string $clave): bool {
        $p = self::ids()['propios'];
        return $p !== null && ctype_digit($clave) && strlen($clave) <= 6 && (int)$clave >= $p['desde'] && (int)$clave <= $p['hasta'];
    }

    /**
     * El carnet de ingreso (tarjeta.qr.carnet de la planta; CDU: «AVBA-0001»): las letras que lleva impresas antes del número
     * y cuántos dígitos trae el número. El ID en el sistema es el número: «AVBA-0001» es el ID 00001. null sin la regla (ATC).
     */
    public static function carnet(): ?array {
        static $c = false;
        if ($c !== false) return $c;
        $r = self::datos()['tarjeta']['qr']['carnet'] ?? null;
        $pre = is_array($r) ? strtoupper((string)preg_replace('/[^A-Za-z]/', '', (string)($r['prefijo'] ?? ''))) : '';
        $dig = is_array($r) ? (int)($r['digitos'] ?? 4) : 0;
        return $c = ($pre !== '' && strlen($pre) <= 8 ? ['prefijo' => $pre, 'digitos' => max(1, min(9, $dig ?: 4))] : null);
    }

    /** El número como va impreso en el carnet y en su QR («00001» → «AVBA-0001»); un ID que no cabe en sus dígitos (10001,
     *  de los que pone el sistema) o con letras va tal cual. Sin la regla, el ID tal cual. */
    public static function textoCarnet(string $codigo): string {
        $c = self::carnet();
        if (!$c || !ctype_digit($codigo)) return $codigo;
        $n = ltrim($codigo, '0');
        if ($n === '' || strlen($n) > $c['digitos']) return $codigo;
        return $c['prefijo'] . '-' . str_pad($n, $c['digitos'], '0', STR_PAD_LEFT);
    }

    /** « · Planta CDU» para los títulos de los reportes de otra planta ('' en ATC: sus reportes no cambian). */
    public static function enTitulo(): string {
        return self::clave() === '' ? '' : ' · Planta ' . self::nombre();
    }

    /**
     * Las reglas del lector (api/accesos-tarjeta.json) con las de esta planta encima (`tarjeta` de su archivo). Las
     * secciones (temporal, observaciones, qr) se mezclan llave por llave. Agrega `planta` {clave, nombre, lector}.
     */
    /** Lo de la planta encima de lo general: una sección {…} se mezcla clave por clave (también las de adentro: ingreso.induccion
     *  con su maxMeses conserva meses y avisoDias); una lista o un valor, se reemplaza. */
    private static function encima($a, $v) {
        $obj = fn($x) => is_array($x) && $x && array_keys($x) !== range(0, count($x) - 1);    // {…}, no una lista
        if (!$obj($v) || !$obj($a)) return $v;
        foreach ($v as $kk => $vv) $a[$kk] = self::encima($a[$kk] ?? null, $vv);
        return $a;
    }
    public static function conReglas(array $r): array {
        $t = self::datos()['tarjeta'] ?? null;
        if (is_array($t)) {
            foreach ($t as $k => $v) {
                if (!is_string($k) || $k === '' || $k[0] === '_') continue;
                $r[$k] = self::encima($r[$k] ?? null, $v);
            }
        }
        $r['planta'] = ['clave' => self::clave(), 'nombre' => self::nombre(), 'lector' => self::lector()];
        return $r;
    }

    /** Las define('X', 'texto') de un config.php, sin ejecutarlo (con el analizador de PHP: sólo textos fijos y, como texto, números
     *  enteros: el puerto del correo, MAIL_PORT, del config.php del Sistema de Gestión; api/Correo.php). Y su hora, la de
     *  date_default_timezone_set('…'), como ZONA_HORARIA (api/CuentasPlantas.php). */
    private static function datosDeConfig(string $archivo): array {
        $src = $archivo !== '' && is_file($archivo) ? @file_get_contents($archivo) : false;
        if (!is_string($src) || $src === '') return [];
        $t = array_values(array_filter(token_get_all($src), fn($x) => !is_array($x) || !in_array($x[0], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)));
        $txt = fn($x) => is_array($x) && $x[0] === T_CONSTANT_ENCAPSED_STRING;
        $r = [];
        for ($i = 0, $n = count($t); $i + 3 < $n; $i++) {
            if (!is_array($t[$i]) || $t[$i][0] !== T_STRING || $t[$i + 1] !== '(' || !$txt($t[$i + 2])) continue;
            $f = strtolower($t[$i][1]);
            if ($f === 'date_default_timezone_set' && $t[$i + 3] === ')') $r['ZONA_HORARIA'] = self::literal($t[$i + 2][1]);
            if ($f !== 'define' || $t[$i + 3] !== ',' || ($t[$i + 5] ?? '') !== ')') continue;
            if ($txt($t[$i + 4])) $r[self::literal($t[$i + 2][1])] = self::literal($t[$i + 4][1]);
            elseif (is_array($t[$i + 4]) && $t[$i + 4][0] === T_LNUMBER) $r[self::literal($t[$i + 2][1])] = (string)(int)$t[$i + 4][1];
        }
        return $r;
    }
    /** Las define de un config.php ajeno, leídas sin ejecutarlo: el del Sistema de Gestión (el correo que ya funciona: api/Correo.php) y el de
     *  las otras plantas (sólo para consultar sus cuentas: api/CuentasPlantas.php). */
    public static function definesDe(string $archivo): array { return self::datosDeConfig($archivo); }
    private static function literal(string $s): string {
        $c = substr($s, 1, -1);
        return $s[0] === "'" ? strtr($c, ['\\\\' => '\\', "\\'" => "'"]) : stripcslashes($c);
    }

    /** Sólo para las pruebas (php/*.php): olvidar lo calculado. */
    public static function reiniciar(): void { self::$clave = null; self::$datos = null; }
}
