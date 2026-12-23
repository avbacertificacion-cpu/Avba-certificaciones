<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — requisitos de ingreso de cada persona

   La base de ingreso del cliente (CDU: «GE Y SUS CONTRATISTAS») trae, junto al carnet, el nombre y la empresa, la SALUD
   (certificado médico y antidoping), la INDUCCIÓN de ingreso (fecha, calificación y vigencia), los CURSOS DC-3 de cada
   persona con su vigencia (alturas, espacio confinado, izaje, montacargas, andamiero, LOTO…) y sus SANCIONES. Se leen al
   cargar el Excel en «Personal y permisos» (Personal::importar; también la copia automática de Drive) por el título de cada
   columna —y, para el nombre del grupo de un curso, el renglón de arriba («IZAJE», «OTROS»)—, se guardan por persona
   (tabla personal_requisitos: una fila por clave, los datos en JSON) y viajan a los teléfonos con la copia de la base
   (PADRON_CAJA): la caseta avisa SIN SEÑAL al leer la credencial en una ENTRADA (lo vencido o lo que falta, lo que vence
   pronto y lo vigente). Lo que viene sólo con su fecha dura lo que dice la regla `ingreso` de api/accesos-tarjeta.json
   (cada planta la puede cambiar en su archivo: tarjeta.ingreso). El teléfono no se lee.

   LA RUTA CRÍTICA: el N° IMSS y el SUA (sólo la planta con la regla `ingreso.rutaCritica`: CDU; en las demás no se leen).
   Pedido del usuario: «La validación de la plataforma debe tomar como ruta crítica el IMSS y el SUA que vienen en las bases… Si
   no los tienen, ya debe marcar en rojo porque es la ruta crítica». Quien no tiene el IMSS o el SUA NO ENTRA: la caseta lo
   enseña en rojo, «ACCESO NEGADO», no registra su entrada y el intento queda en las incidencias (como un veto); su salida sí se
   registra. Las respuestas del usuario: la PRE ALTA (en el IMSS o en el SUA) cuenta como que tiene los dos y entra en verde; una
   PÓLIZA DE SEGURO privada en lugar del IMSS (ACE, «PÓLIZA DE GASTOS MÉDICOS»; su vencimiento viene en la columna del SUA, «VENCE
   01-02-27») vale mientras no venza. ACE es la del EXTRANJERO (respuesta del usuario: «cuando les aparece que es ACE, es porque es
   extranjero… si tienen esa leyenda, debería de estar correcto. Ellos no cuentan con IMSS ni con SUA»): la leyenda en la columna
   del SUA («ACE VENCE 01-02-27») también es su póliza, con su vencimiento, aunque la del IMSS venga vacía (polizaEnSua).
   Del N° IMSS NUNCA se guarda el número: sólo si lo tiene. El SUA viene en una columna por
   mes («SUA OCTUBRE 2026»…): de cada persona cuenta la de más a la derecha que trae algo (la más reciente; así, una columna del
   mes nuevo que el cliente apenas empieza a llenar no deja fuera a los demás).

   LAS EMPRESAS EXENTAS (sólo la planta con la regla `ingreso.exentas`: CDU, ["AVBA"]). Pedido del usuario: «En el ingreso, los que
   vengan con la compañía Avba deben aparecer en verde aún cuando les falte algo, solo los de Avba». El personal de esa empresa (la
   palabra completa en la empresa de la base: «AVBA», «AVBA INSPECTIONS»; «AVBAR» no, la regla de Asistencia::esEmpresaPropia) entra
   en VERDE aunque le falte algo: en la caseta no se le revisan los requisitos de ingreso ni la ruta crítica (sin antidoping o sin
   IMSS ni SUA entra y se registra). Lo que no es algo que le falte sigue igual: un veto (rojo) y sus incidencias, observaciones o un
   permiso vencido (amarillo). «Buscar persona» sigue enseñando sus requisitos, sin el rojo: exentaDe, exentoDe.

   LA FECHA LÍMITE DEL IMSS (sólo la planta con la regla `ingreso.limiteImss`: ATC). Pedido del usuario: «En ATC tenemos en la base que
   subimos… una columna que es fecha límite de IMSS… la columna P. Esa va a ser la fecha límite para ingreso, es decir, si ahí dice 20
   de enero, ese día ya no se le podrá dar acceso». En el registro de inducciones del cliente es la P: «ALTA DE SEGURO (IMSS)» arriba y
   «FECHA VENC.» en el renglón de abajo (columnaLimite). Se guarda como `vi`; desde ese día (inclusive) la caseta NO la deja entrar.

   Los datos de una persona (`q`, también en el teléfono):
     vi (ATC) «AAAA-MM-DD»: la fecha límite de su IMSS; desde ese día ya no entra (sin ella, sin límite)
     k  qué requisitos trae el archivo: 'in' inducción, 'me' certificado médico, 'ad' antidoping (sin la columna, no se avisa);
        con la ruta crítica, 'im' IMSS y 'su' SUA
     in {f: fecha, c: calificación, v: vigencia}   me / ad {f: fecha} o {t: texto, p. ej. «VENCIDO»}
        (CDU, regla fechasMesDia: me / ad también con md —se leyó mes/día—, fu —la fecha es posterior al día en que se guardó el
        Excel: ese día— y r —la celda tal cual, para decidir cada fecha dudosa UNA vez: salud—; r no viaja al teléfono: paraTelefono)
     nv (CDU) «AAAA-MM-DD»: desde ese día ya NO VIENE en la base de ingreso que se carga (Personal::importar la marca a quien tiene
        requisitos y deja de venir; se quita sola cuando vuelve a venir): la caseta lo avisa en amarillo (estado)
     cu [[nombre, grupo, fecha, vigencia]]          sa sanciones (texto)          hs calificación del examen HSE (texto)
     im {e: s (lo tiene) | pa (pre alta) | p (póliza de seguro, t: de quién) | no (dice que no) | x (otro texto, t)}
     su {e: ok | alta | fecha | vence | pre | falta | vencido | x, f: su fecha, t: el texto}      (sin dígitos en ningún texto)
   ══════════════════════════════════════════════════════════════ */
require_once __DIR__ . '/Planta.php';

final class Requisitos {
    public const MAX_CURSOS = 40;

    public static function asegurar(PDO $pdo): void {
        static $hecho = false;
        if ($hecho) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS personal_requisitos (
            clave VARCHAR(40) NOT NULL PRIMARY KEY,
            codigo VARCHAR(40) NOT NULL DEFAULT '',
            datos MEDIUMTEXT NOT NULL,
            huella CHAR(40) NOT NULL DEFAULT '',
            actualizado DATETIME NOT NULL,
            actualizado_por VARCHAR(150) NOT NULL DEFAULT ''
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $hecho = true;
    }

    /**
     * Las reglas: cuántos meses dura lo que viene sólo con su fecha y con cuántos días antes se avisa que vence (`seguro`: la
     * póliza de seguro y el SUA que vencen); `rutaCritica` (sólo si la planta la pone en true): el IMSS y el SUA (ver arriba);
     * `exentas` (sólo si la planta la pone: CDU, ["AVBA"]): las empresas cuyo personal entra en verde aunque le falte algo, cada una
     * como la compara claveEmpresa (ver arriba); `calificacionEstricta` (sólo si la planta la pone en true: CDU): la calificación de
     * la inducción que dice que no pasó («NO APROBADO», «DESAPROBADO», «REPROBADO VENCIDO») es ✖ y «VENCIDO» se revisa con la vigencia
     * (ver estado; en ATC, como siempre). `induccion.maxMeses` (sólo si la planta lo pone: CDU, 6; 0 = sin tope): cuánto puede durar
     * la inducción aunque el Excel diga más (ver vigenciaInduccion).
     */
    public static function reglas(): array {
        static $r = null;
        if ($r !== null) return $r;
        $r = ['induccion' => ['meses' => 6, 'avisoDias' => 15, 'maxMeses' => 0], 'certificadoMedico' => ['meses' => 12, 'avisoDias' => 15],
              'antidoping' => ['meses' => 6, 'avisoDias' => 15], 'cursos' => ['meses' => 12, 'avisoDias' => 30], 'seguro' => ['avisoDias' => 15]];
        $j = @file_get_contents(__DIR__ . '/accesos-tarjeta.json');
        $g = is_string($j) ? json_decode($j, true) : null;
        $capas = [$g['ingreso'] ?? null, Planta::datos()['tarjeta']['ingreso'] ?? null];
        foreach ($capas as $capa) {
            if (!is_array($capa)) continue;
            foreach ($r as $k => $v) foreach ($v as $kk => $_)
                if (isset($capa[$k][$kk]) && is_numeric($capa[$k][$kk])) $r[$k][$kk] = max(0, min(120, (int)$capa[$k][$kk]));
        }
        $r['rutaCritica'] = false; $r['calificacionEstricta'] = false; $r['condiciones'] = false; $r['accesoDenegado'] = false; $r['limiteImss'] = false;
        foreach ($capas as $capa) if (is_array($capa)) foreach (['rutaCritica', 'calificacionEstricta', 'condiciones', 'accesoDenegado', 'limiteImss'] as $b)
            if (array_key_exists($b, $capa)) $r[$b] = $capa[$b] === true;
        $r['exentas'] = [];
        foreach ($capas as $capa) if (is_array($capa) && array_key_exists('exentas', $capa)) {
            $r['exentas'] = [];
            foreach (is_array($capa['exentas']) ? $capa['exentas'] : [] as $w) {
                $w = is_string($w) ? self::claveEmpresa($w) : '';
                if ($w !== '' && mb_strlen($w) <= 60 && !in_array($w, $r['exentas'], true) && count($r['exentas']) < 10) $r['exentas'][] = $w;
            }
        }
        return $r;
    }
    /** ¿La planta revisa la ruta crítica (el IMSS y el SUA)? Sólo CDU (tarjeta.ingreso.rutaCritica de api/plantas/cdu.json). */
    public static function rutaCritica(): bool { return self::reglas()['rutaCritica'] === true; }
    /**
     * ¿La planta lee las CONDICIONES DE TRABAJO de cada persona? Sólo CDU (tarjeta.ingreso.condiciones de api/plantas/cdu.json). Pedido
     * del usuario: «para CDU en la columna BS vamos a encontrar unas leyendas. Ahí se van a poner las condiciones de trabajo. Por
     * ejemplo, no apto para alturas. Cuando el supervisor escanee o cuando los del ingreso escaneen, deberá aparecer esa leyenda… O en
     * su defecto cualquier otra observación que se tenga». La columna se reconoce por su título (esCondicion: «CONDICIONES DE TRABAJO»,
     * «RESTRICCIONES», «OBSERVACIONES»…, en cualquier hoja y letra) o, si no hay ninguna con título, es la columna BS sin título
     * (COLUMNA_BS). Lo que dice se guarda con los requisitos (`ct`, en mayúsculas) y viaja a la caseta y al supervisor. No cambia los
     * requisitos ni su color: la caseta la enseña aparte, como una observación.
     */
    public static function condiciones(): bool { return self::reglas()['condiciones'] === true; }
    /** La columna BS (A = 0): en la 3_41, en PARO la primera libre después de «TIEMPO DE SUSPENSIÓN» (en GE es el curso «DC3 SGA»: tiene título, no se toma). */
    public const COLUMNA_BS = 70;
    /**
     * ¿La planta lee la leyenda «ACCESO DENEGADO: <motivo>» de la base de ingreso? Sólo CDU (tarjeta.ingreso.accesoDenegado de
     * api/plantas/cdu.json). Pedido del usuario: «Si en la columna CN aparece una leyenda "acceso denegado: después de los dos puntos debe
     * existir una justificación" se debe negar el acceso a esa persona y mostrar el por qué, la leyenda de acceso denegado siempre va al
     * inicio y puede ser en mayúsculas o minúsculas». Cuenta cualquier celda del renglón que EMPIECE con la leyenda (en la hoja «GE Y SUS
     * CONTRATISTAS» es la columna CN, la primera libre después de «TIEMPO DE SUSPENSIÓN»; en EMERSON y PARO la hoja ni llega a la CN):
     * así no importa si la columna se mueve. Se guarda con los requisitos (`dn`: el motivo, en mayúsculas; '' si no trae) y estado() lo
     * pone primero como critico: la caseta NO deja entrar, también al personal de una empresa exenta (no es algo que le falte: es una
     * decisión). La caseta usa la MISMA regla (estadoRequisitos de accesos.html).
     */
    public static function accesoDenegado(): bool { return self::reglas()['accesoDenegado'] === true; }
    /**
     * Si la celda es la leyenda «ACCESO DENEGADO…», su motivo (lo que va después; '' si no trae); si no, null. Al inicio de la celda, en
     * mayúsculas o minúsculas, con o sin acentos («ACCESO DENEGADO: …», «Acceso denegado - …», «ACCESO DENEGADO POR …»); también «ACCESO
     * NEGADO». Antes sólo puede haber espacios o símbolos (un «*», un «-», un «⛔»): «NO ACCESO DENEGADO» o «SIN ACCESO DENEGADO» no son.
     */
    public static function denegado($v): ?string {
        if (stripos((string)$v, 'negad') === false) return null;          // (rápido: casi ninguna celda la trae)
        $t = trim((string)preg_replace('/\s+/u', ' ', (string)$v));
        if ($t === '' || !preg_match('/^[^\p{L}\p{N}]*ACCESO[\s_\-]+(?:DE)?NEGAD[OA](?![\p{L}\p{N}])\s*(.*)$/isu', self::sinAcentos($t), $m)) return null;
        // el motivo, como viene (en mayúsculas): lo de después de la leyenda sin el separador («:», «-», «.», «;», «=», «>»)
        $resto = mb_substr($t, mb_strlen($t, 'UTF-8') - mb_strlen($m[1], 'UTF-8'), null, 'UTF-8');
        $resto = trim((string)preg_replace('/^[\s:;.,\-–—=>|]+/u', '', $resto));
        // sin letras ni números no es un motivo («ACCESO DENEGADO: -»)
        return preg_match('/[\p{L}\p{N}]/u', $resto) ? mb_substr(mb_strtoupper($resto, 'UTF-8'), 0, 300) : '';
    }
    /** ¿La planta usa la FECHA LÍMITE DEL IMSS (ver arriba)? Sólo ATC (ingreso.limiteImss de api/accesos-tarjeta.json; CDU y TMZ la apagan). */
    public static function limiteImss(): bool { return self::reglas()['limiteImss'] === true; }
    /**
     * (ATC) Cuál es la columna de la fecha límite del IMSS, o -1. Sus títulos pueden venir en dos renglones: el de los títulos y el de
     * arriba o el de abajo (en el registro del cliente, «ALTA DE SEGURO (IMSS)» abarca de la N a la Q y abajo dice «FECHA INIC», «VIGENCIA
     * (MESES)», «FECHA VENC.» y «STATUS»), o en uno solo («FECHA LÍMITE IMSS»). Tiene que decir IMSS (o seguro social, o alta de seguro) y,
     * en su propio título, que es un vencimiento; no los meses ni el estatus. Regresa [columna, título para enseñar].
     */
    public static function columnaLimite(array $titulos, array $arriba = [], array $abajo = []): array {
        $n = $titulos || $abajo ? max(array_merge([-1], array_keys($titulos), array_keys($abajo))) + 1 : 0;
        $cel = fn(array $l, int $i) => trim((string)preg_replace('/\s+/u', ' ', (string)($l[$i] ?? '')));
        $mejor = [-1, '']; $puntos = 0; $ga = ''; $gt = '';
        for ($i = 0; $i < $n; $i++) {
            $a = $cel($arriba, $i); $t = $cel($titulos, $i); $b = $cel($abajo, $i);
            if ($a !== '') $ga = $a;
            if ($t !== '') $gt = $t;
            // el grupo (una celda combinada: el título va en su primera columna) y el título propio de la columna
            $opciones = [[$ga, $t]];                                      // el de arriba es el grupo
            if ($b !== '') $opciones[] = [$gt, $b];                       // el de los títulos es el grupo y el propio va abajo
            foreach ($opciones as [$grupo, $propio]) {
                $p = ' ' . self::norma($propio) . ' ';
                if ($propio === '' || !preg_match('/ (IMSS|SEGURO SOCIAL|ALTA DE SEGURO) /', ' ' . self::norma($grupo) . ' ' . $p)) continue;
                if (preg_match('/ (MESES|MES|DIAS|STATUS\d*|ESTATUS\d*|INICIO|INIC\d*) /', $p)) continue;
                $x = preg_match('/ (LIMITE|LIM) /', $p) ? 4 : (preg_match('/ (VENC\w*|EXPIRA|CADUCA|CADUCIDAD) /', $p) ? 3 : (preg_match('/ (VIGENCIA|VIGENTE|HASTA|VALIDO|VALIDA|VALIDEZ) /', $p) ? 2 : 0));
                if ($x > $puntos) {
                    $puntos = $x;
                    $propio = trim((string)preg_replace('/(?<=[\p{L}.)])\s*\d{1,2}$/u', '', $propio));   // (una tabla de Excel numera los títulos repetidos: «FECHA VENC.5»)
                    $mejor = [$i, self::norma($grupo) !== '' && $grupo !== $propio && strpos(self::norma($propio), 'IMSS') === false ? $grupo . ' · ' . $propio : $propio];
                }
            }
        }
        return $mejor;
    }
    /** (ATC) La fecha límite de una celda («AAAA-MM-DD») o null: la de Excel, «dd/mm/aaaa» o «mm/dd/aaaa» si sólo así se entiende. Un año
     *  que no puede ser (antes de 2020 o más de 3 años después de hoy: un error de dedo) no es una fecha: la revisión lo dice. */
    public static function fechaLimite($v, string $hoy): ?string {
        $f = self::fecha($v) ?? self::fechaMesDia((string)$v);
        return $f !== null && $f >= '2020-01-01' && (int)substr($f, 0, 4) <= (int)substr($hoy, 0, 4) + 3 ? $f : null;
    }
    /** (ATC) Los requisitos de una persona que se guardan con una carga: $q, los del archivo (o null si no trae más que la fecha del
     *  IMSS); $antes, los guardados; $trae: ¿el archivo trae la columna del IMSS? Si no la trae, se queda la que tenía. null: nada que guardar. */
    public static function conLimite(?array $q, ?array $antes, bool $trae): ?array {
        $solo = !$q || !array_diff(array_keys($q), ['k', 'vi']) && empty($q['k']);
        $r = $solo ? ($antes ?? ['k' => []]) : $q;
        $vi = $trae ? (string)($q['vi'] ?? '') : (string)($antes['vi'] ?? '');
        unset($r['vi']);
        if ($vi !== '') $r['vi'] = $vi;
        return $antes === null && $r === ['k' => []] ? null : $r;
    }
    /** (ATC) ¿Ya no puede entrar por la fecha límite de su IMSS? Ese día ya no («si ahí dice 20 de enero, ese día ya no»). */
    public static function imssVencido(?array $q, string $hoy): bool { return self::limiteImss() && !empty($q['vi']) && $hoy >= (string)$q['vi']; }
    /** El texto de la caseta (la MISMA en accesos.html: textoLimite). */
    public static function textoLimite(string $vi, string $hoy): string {
        return $hoy >= $vi ? 'IMSS VENCIDO: no puede entrar desde el ' . self::dmy($vi)
                           : 'IMSS vigente: puede entrar hasta el ' . self::dmy((new DateTime($vi))->modify('-1 day')->format('Y-m-d'));
    }
    /** (ATC) El texto de su IMSS vencido el día $hoy, por su clave, o '' (para el servidor: una ENTRADA de un teléfono que no lo sabía). */
    public static function limiteVencidoDe(PDO $pdo, string $clave, ?string $hoy = null): string {
        if (!self::limiteImss() || $clave === '') return '';
        $q = self::de($pdo, [$clave])[$clave] ?? null;
        $hoy = $hoy ?? date('Y-m-d', class_exists('ControlAccesos') ? ControlAccesos::ahora() : time());
        return self::imssVencido($q, $hoy) ? self::textoLimite((string)$q['vi'], $hoy) : '';
    }
    /** El texto sin acentos (mismo largo: una letra por letra), para reconocer la leyenda «ACCESO DENEGADO» */
    private static function sinAcentos(string $t): string {
        return strtr($t, ['Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'Ü' => 'U', 'ü' => 'u']);
    }
    /** ¿Ese título (ya normalizado) es el de la columna de las condiciones de trabajo u observaciones? */
    private static function esCondicion(string $t): bool {
        return (bool)preg_match('/^(CONDICION|RESTRICCION|LIMITACION|LEYENDA|APTITUD|NO APTO|OBSERVACION|COMENTARIO|NOTAS?( |$))/', $t)
            || strpos($t, 'CONDICIONES DE TRABAJO') !== false || strpos($t, 'RESTRICCION') !== false;
    }

    /** La empresa para compararla, la misma regla de Personal::claveEmpresa: mayúsculas, sin acentos, sin puntos ni comas. */
    private static function claveEmpresa(string $e): string {
        $s = strtr(mb_strtoupper(trim($e), 'UTF-8'), ['Á' => 'A', 'À' => 'A', 'Â' => 'A', 'Ä' => 'A', 'Ã' => 'A', 'É' => 'E', 'È' => 'E', 'Ê' => 'E',
                   'Ë' => 'E', 'Í' => 'I', 'Ì' => 'I', 'Î' => 'I', 'Ï' => 'I', 'Ó' => 'O', 'Ò' => 'O', 'Ô' => 'O', 'Ö' => 'O', 'Õ' => 'O', 'Ú' => 'U',
                   'Ù' => 'U', 'Û' => 'U', 'Ü' => 'U', 'Ñ' => 'N', 'Ç' => 'C']);
        return trim((string)preg_replace('/\s+/u', ' ', (string)preg_replace('/[.,]+/u', '', $s)));
    }
    /**
     * ¿Esa empresa es de las exentas (regla ingreso.exentas; CDU: AVBA)? Regresa la que coincide («AVBA») o ''. Cuenta la palabra
     * completa, sin acentos ni puntos: «AVBA», «AVBA INSPECTIONS», «A.V.B.A.»; «AVBAR» no.
     */
    public static function exentaDe(string $empresa, ?array $reglas = null): string {
        $l = ($reglas ?? self::reglas())['exentas'] ?? [];
        $e = $l ? self::claveEmpresa($empresa) : '';
        if ($e === '') return '';
        foreach ($l as $w) if (preg_match('/(^|[^A-Z0-9])' . preg_quote($w, '/') . '([^A-Z0-9]|$)/u', $e)) return $w;
        return '';
    }
    /** La empresa exenta de esa persona (por su clave, con la empresa de la base del personal), o ''. */
    public static function exentoDe(PDO $pdo, string $clave): string {
        if (!self::reglas()['exentas'] || $clave === '') return '';
        try {
            $st = $pdo->prepare("SELECT empresa FROM personal WHERE clave = ?");
            $st->execute([$clave]);
            $e = $st->fetchColumn();
            return $e === false ? '' : self::exentaDe((string)$e);
        } catch (\Throwable $e) { return ''; }
    }

    private static function norma($t): string {
        return trim((string)preg_replace('/\s+/', ' ', (string)preg_replace('/[^A-Z0-9Ñ ]+/u', ' ', textoEstandar((string)$t))));
    }
    /** El nombre de un curso como se enseña: el título de su columna sin «DC-3» y en mayúsculas («DC-3 ALTURAS» → «ALTURAS»). */
    private static function nombreCurso(string $t): string {
        $t = trim((string)preg_replace('/\s+/u', ' ', $t));
        $t = trim((string)preg_replace('/(^|\s)DC\s*-?\s*3(?=\s|$)/iu', ' ', $t));
        // (CDU: hasta 100; el título más largo de su base, «…PARA SERVICIOS DE CAMPO», tiene 81 sin «DC3». ATC, como siempre)
        return mb_substr(mb_strtoupper(trim((string)preg_replace('/\s+/u', ' ', $t)), 'UTF-8'), 0, self::fechasMesDia() ? 100 : 80);
    }

    /**
     * Qué columna es qué, por su título ($titulos) y el renglón de arriba ($grupos: el nombre de cada grupo va en la primera
     * columna del grupo, como en una celda combinada). [] si el archivo no trae requisitos de ingreso.
     */
    public static function columnas(array $titulos, array $grupos = []): array {
        $ruta = self::rutaCritica();
        $c = ['in' => [], 'me' => -1, 'ad' => -1, 'sa' => [], 'hs' => -1, 'cu' => []];
        if ($ruta) $c += ['im' => -1, 'su' => []];        // la ruta crítica (CDU): el N° IMSS y las columnas del SUA (una por mes)
        $cond = self::condiciones();
        if ($cond) $c['ct'] = [];                           // (CDU) las condiciones de trabajo u observaciones (ver condiciones)
        $den = self::accesoDenegado();                      // (CDU) la leyenda «ACCESO DENEGADO: …» (ver accesoDenegado)
        $grupo = ''; $despues = false;
        foreach ($titulos as $i => $t0) {
            $g = trim((string)preg_replace('/\s+/u', ' ', (string)($grupos[$i] ?? '')));
            if ($g !== '') $grupo = $g;
            $t = self::norma($t0);
            if ($t === '') {
                // (CDU) sin título, pero con el de su grupo arriba («CONDICIONES DE TRABAJO» en el renglón de los grupos)
                if ($cond && $g !== '' && self::esCondicion(self::norma($g))) $c['ct'][] = $i;
                continue;
            }
            $p = ' ' . $t . ' ';
            // (ATC) «TIPO DE INDUCCIÓN» no es la fecha de la inducción (el registro del cliente trae el tipo: «Inducción de seguridad»)
            if (preg_match('/^TIPO /', $t)) continue;
            // (CDU) antes que todo lo demás: una columna de observaciones después de la salud no es un curso
            if ($cond && self::esCondicion($t)) { $c['ct'][] = $i; continue; }
            // (CDU) la columna de la leyenda «ACCESO DENEGADO» (si le ponen título: «ACCESO», «ACCESO DENEGADO») no es un curso; la leyenda
            // se busca en todas las celdas del renglón (deRenglon)
            if ($den && preg_match('/^ACCESO( |$)/', $t)) continue;
            // (el registro patronal de la empresa no es el número del trabajador)
            if ($ruta && $c['im'] < 0 && strpos($t, 'PATRONAL') === false && preg_match('/ (IMSS|NSS|SEGURO SOCIAL|AFILIACION) /', $p)) { $c['im'] = $i; continue; }
            if ($ruta && preg_match('/^SUA( |$)/', $t)) { $c['su'][] = $i; continue; }
            if (preg_match('/ (NSS|IMSS|SEGURO SOCIAL|CURP|RFC|TELEFONO|CELULAR|CORREO|SUA|NOMBRE|EMPRESA|PUESTO|CARGO|CARNET|GAFETE|CREDENCIAL) /', $p)) continue;
            if (strpos($t, 'INDUCCION') !== false) {
                if (strpos($t, 'VIGENCIA') !== false || strpos($t, 'VENCE') !== false) $c['in']['v'] = $i;
                elseif (strpos($t, 'CALIFICACION') !== false || strpos($t, 'RESULTADO') !== false) $c['in']['c'] = $i;
                else $c['in']['f'] = $i;
                $despues = true;
                continue;
            }
            if (preg_match('/ANTI ?DOPING|DOPING/', $t)) { $c['ad'] = $i; $despues = true; continue; }
            $gn = self::norma($grupo);
            if ((strpos($gn, 'SALUD') !== false || strpos($gn, 'MEDIC') !== false) && preg_match('/CERTIFICADO|EXAMEN|MEDIC|APROBADO/', $t)
                || preg_match('/^(CERTIFICADO MEDICO|EXAMEN MEDICO)/', $t)) { $c['me'] = $i; $despues = true; continue; }
            if (strpos($t, 'SANCION') !== false || strpos($t, 'SUSPENSION') !== false) { $c['sa'][] = $i; continue; }
            if (strpos($t, 'EXAMEN HSE') !== false || strpos($t, 'CALIFICACION DE EXAMEN') !== false) { $c['hs'] = $i; continue; }
            if (strpos($t, 'VIGENCIA') === 0 || strpos($t, 'VENCIMIENTO') === 0) {         // la vigencia del curso de la columna anterior
                $u = count($c['cu']) - 1;
                if ($u >= 0 && $c['cu'][$u][2] === $i - 1 && $c['cu'][$u][3] < 0) $c['cu'][$u][3] = $i;
                continue;
            }
            if (preg_match('/^(OBSERVACIONES|COMENTARIOS|NOTAS|ESTATUS|STATUS|FIRMA|FOTO|TIPO DE TRABAJO|AREA|DEPARTAMENTO)/', $t)) continue;
            // Un curso: un DC-3, una NOM, un certificado o cualquier columna después de la salud y la inducción
            if ($despues || preg_match('/(^| )(DC ?3|NOM \d|CURSO|CERTIFICADO|CAPACITACION)( |$)/', $t))
                $c['cu'][] = [self::nombreCurso((string)$t0), mb_strtoupper(mb_substr($grupo, 0, 60), 'UTF-8'), $i, -1];
        }
        // (CDU) sin una columna de condiciones con título, la columna BS si no tiene título (pedido del usuario: «en la columna BS vamos a
        // encontrar unas leyendas»); con título (en GE la BS es el curso «DC3 SGA») no se toma
        if ($cond && !$c['ct'] && trim((string)($titulos[self::COLUMNA_BS] ?? '')) === '' && trim((string)($grupos[self::COLUMNA_BS] ?? '')) === '')
            $c['ct'][] = self::COLUMNA_BS;
        // Una lista que sólo trae el NSS (cualquier lista de RR. HH.) no es la base de ingreso: guardarla borraría la inducción, la salud
        // y los cursos de esas personas. Sin la salud ni la inducción, hace falta el SUA.
        $hay = $c['in'] || $c['me'] >= 0 || $c['ad'] >= 0 || ($ruta && $c['su']);
        return $hay ? $c : [];
    }

    /** «AAAA-MM-DD» de una fecha de Excel (número de serie), «dd/mm/aaaa» (también «23.08-26») o «aaaa-mm-dd»; null si no es. */
    public static function fecha($v): ?string {
        $v = trim((string)$v);
        if ($v === '') return null;
        if (preg_match('/^\d{5}(\.\d+)?$/', $v)) {
            $n = (int)floor((float)$v);
            if ($n < 20000 || $n > 80000) return null;
            return (new DateTime('1899-12-30'))->modify('+' . $n . ' days')->format('Y-m-d');
        }
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $v, $m)) return checkdate((int)$m[2], (int)$m[3], (int)$m[1]) ? sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]) : null;
        if (preg_match('/^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2}|\d{4})$/', $v, $m)) {
            $a = strlen($m[3]) === 2 ? 2000 + (int)$m[3] : (int)$m[3];
            return checkdate((int)$m[2], (int)$m[1], $a) ? sprintf('%04d-%02d-%02d', $a, $m[2], $m[1]) : null;
        }
        return null;
    }
    /**
     * ¿El resultado dice que NO pasó? (el antidoping «DENEGADO» o «POSITIVO», el certificado «NO APTO», «RECHAZADO»…): cuenta como
     * vencido (✖, la entrada en amarillo). «APTO CONDICIONADO» o «NEGATIVO» no: se enseñan como aviso. La caseta usa la misma regla
     * (negativoSalud de accesos.html). En la base de ingreso de CDU hay quien trae «DENEGADO» en las dos columnas. $estricta (la
     * calificación de la inducción con la regla calificacionEstricta: CDU): también «DESAPROBADO» y «NO APROBÓ».
     */
    public static function negativo(string $t, bool $estricta = false): bool {
        return (bool)preg_match('/DENEGAD|NEGADO|NO ?APTO|RECHAZAD|POSITIV|REPROBAD|NO ?APROBAD' . ($estricta ? '|DESAPROBAD|NO ?APROB[OÓ]' : '') . '/u',
                                mb_strtoupper($t, 'UTF-8'));
    }
    /**
     * Lo que dice una celda de salud con «NA», «N/A» o «NO APLICA»: a esa persona no se le pide (respuesta del usuario: «NA» significa
     * «No aplica»; en la base de CDU, la gente de la ambulancia). La caseta no lo avisa: «Antidoping: no aplica».
     */
    public const NO_APLICA = 'NO APLICA';
    /**
     * Fechas de salud escritas MES/DÍA (sólo la planta con la regla `fechasMesDia`: CDU). En la base de ingreso del cliente el
     * certificado médico y el antidoping vienen mezclados: unos «dd/mm/aaaa» y otros «mm/dd/aaaa» (también en la misma columna y la
     * misma empresa), y Excel convierte «12/03/2026» (3 de diciembre) en el 12 de marzo: la caseta los daba por VENCIDOS (pedido del
     * usuario: «necesito que sean las fechas correctas y en efecto están vigentes… me está marcando muchos vencimientos»).
     *  1) Un texto «a/b/aaaa» con b > 12 sólo puede ser mes/día: se lee así (antes no se entendía y salía como aviso).
     *  2) CADA FECHA DUDOSA SE DECIDE UNA SOLA VEZ: la celda se guarda tal cual (`r`, el texto o el número de serie de Excel; no es un
     *     dato sensible) y, mientras no cambie, conserva la fecha que se le dio la primera vez que se cargó (salud con $antes; en la
     *     carga, Personal::importar → conAntes). Antes se decidía en cada carga contra el día en que se GUARDÓ ese Excel y 5 celdas reales
     *     cambiaron de fecha entre una versión y otra sin que nadie las tocara, siempre hacia una fecha más tardía (un falso vigente).
     *     Una base que se cargó antes de esto (sin `r`) se decide de nuevo una vez. Vale igual para la copia de Drive y para un .csv.
     *  3) Una fecha nueva que se puede leer de las dos formas (día y mes de 1 a 12 y distintos) se decide contra $ref, el día en que
     *     se guardó el Excel (el que anota el propio archivo; sin él, el día de la carga), nunca contra la vigencia del requisito. En orden:
     *     a) si como viene es posterior a $ref y al revés no, al revés (un examen no puede ser de después de que se guardó el archivo);
     *     b) si al revés es posterior a $ref, como viene;
     *     c) cómo se escribió ESE renglón (comoSeEscribio): si otra fecha de salud del renglón es un texto que sólo se entiende
     *        mes/día («5/18/2026»), al revés; si sólo se entiende día/mes («15/01/2026»), como viene;
     *     d) si no hay pista, la más reciente de las dos (en la base del cliente las fechas pegadas en mes/día son la mayoría de las
     *        que se pueden leer de dos formas: con el 12 como día hay 104 certificados y 171 antidopings, contra ~8 de cualquier otro
     *        día: eran del 1 al 9 de diciembre), salvo que así el certificado y el antidoping del renglón queden leídos de formas
     *        distintas (uno como viene y el otro al revés): entonces la lectura CONJUNTA (los dos como vienen o los dos al revés) que
     *        deja sus fechas a DIAS_JUNTOS (30) días o menos, la más cercana. Medido en la base 3_32: de los renglones con las dos fechas
     *        sin duda, 172 de 173 escriben las dos igual y la mitad son del mismo día (83 % a 30 días o menos). La otra celda puede ser
     *        dudosa y también estar decidida (la de una carga anterior, o por a o b): su lectura cuenta igual. Elegir siempre la lectura
     *        más cercana, sin ver la más reciente, leía 8 antidopings «12/01/2026»… de la ola de diciembre como de enero (vencidos).
     * Se marca `md` (la revisión de la carga dice cuántas se leyeron así). Una fecha posterior a $ref (las dos lecturas, o la única)
     * no se da por buena: {f, fu: el día en que se guardó el Excel} y la caseta la enseña como aviso (⚠ «… es posterior a cuando se
     * guardó el Excel (…): revisa»), nunca ✔ vigente; sigue así mientras la celda no cambie. ATC no la tiene: sus fechas se leen como siempre.
     */
    public static function fechasMesDia(): bool { return (Planta::datos()['fechasMesDia'] ?? false) === true; }
    private const FECHA_TEXTO = '/^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2}|\d{4})$/';
    /** d) la lectura conjunta del certificado y el antidoping sólo si deja sus fechas a esto o menos (días; ver arriba) */
    private const DIAS_JUNTOS = 30;
    /**
     * (CDU) La versión de la regla con la que se decidió cada fecha de salud (`rv` de la celda guardada). La celda guardada con otra
     * versión se decide de nuevo UNA vez en la siguiente carga (después, como siempre, conserva su decisión mientras no cambie).
     * 2 (base 3_37): la inducción del renglón como ancla de las fechas dudosas, la fecha posterior a cuando se guardó el Excel como
     * su vencimiento y el año mal escrito que repite otra fecha del renglón.
     */
    public const VERSION_FECHAS = 2;
    /** Días de más que puede traer una fecha de vencimiento escrita en la columna de un examen (más allá de lo que dura el examen). */
    private const TOLERANCIA_VENCE = 10;
    /**
     * (CDU) Una fecha con un error de dedo que se entiende sin duda (base 3_37): «06-1226» (le falta el guion: 06/12/26) y el año con
     * un dígito de más («06-11-226», «11-11-126»: 2026; sólo si sus dos últimos dígitos son de 20 a 40). null si no.
     */
    private static function fechaConErrorDeDedo(string $v): ?string {
        $v = trim($v);
        if (preg_match('/^(\d{1,2})\s*[\/.\-]\s*(\d{2})(\d{2})$/', $v, $m)) return self::fecha($m[1] . '/' . $m[2] . '/' . $m[3]);
        if (preg_match('/^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*\d(\d{2})$/', $v, $m) && (int)$m[3] >= 20 && (int)$m[3] <= 40)
            return self::fecha($m[1] . '/' . $m[2] . '/' . $m[3]);
        return null;
    }
    /**
     * (CDU) Una celda de SALUD con un error de dedo que se entiende sin duda (pedido del usuario, 15/12/2026: «las columnas que llena el
     * médico no están estandarizadas, pone cualquier cosa»; en su base del 15/12, «31/1072026» y el 20/09/2826). null si la celda ya se
     * lee con un año posible, si no es una fecha o si se puede entender de dos formas. Si no:
     *  - «/» escrito como «7» (en el teclado en español, «/» es Mayúsculas + 7), con el año de 4 dígitos: «31/1072026» → «31/10/2026»;
     *  - le falta un separador: «06-1226» → «06/12/26» (como en la inducción y los cursos) y «31102026» → «31/10/2026»;
     *  - el año con un dígito de más: «06-11-226» → «06/11/26» (sus dos últimos dígitos, de 20 a 40);
     *    → ['v' => la celda corregida, un texto: el día y el mes se deciden como siempre; 'ed' => la celda como viene], con un año de 10
     *      antes a 2 después del año en que se guardó el Excel;
     *  - un año IMPOSIBLE (más de 2 después del año en que se guardó el Excel), en un número de serie de Excel o en un texto, con UN dígito
     *    equivocado o dos dígitos seguidos al revés, que sólo así es uno de los 3 años hasta el del Excel (anioCercano) y no queda después
     *    del día en que se guardó: el 20/09/2826 o el 20/09/2062 → 20/09/2026
     *    → ['v' => la celda con el año corregido, 'fx' => la fecha como la trae el Excel] (la caseta: «el año venía mal escrito»).
     * Lo que no se entiende así sigue como antes (un texto: aviso; posterior a cuando se guardó el Excel: «revisa»). La caseta no lee
     * las celdas: le llega la fecha ya decidida con su nota (`ed` o `fx`).
     */
    private static function sinErrorDeDedo(string $v, string $ref): ?array {
        $v = self::crudo($v);
        if ($v === '' || preg_match(self::NA, $v)) return null;
        $anio = (int)substr($ref, 0, 4);
        $lee = function (string $x): array { $f = self::fechaMesDia($x); return $f ? [$f] : self::lecturas($x); };
        $l = $lee($v);
        if ($l) {
            // ya se lee: sólo el año imposible (el mismo número de serie o el mismo texto con el año corregido)
            if ((int)substr($l[0], 0, 4) <= $anio + 2 || ($c = self::anioCercano((int)substr($l[0], 0, 4), $anio)) === null) return null;
            if (preg_match('/^\d{5}(\.\d+)?$/', $v)) $nv = self::serieDe($c . substr($l[0], 4));
            elseif (preg_match('/^\d{4}(-\d{1,2}-\d{1,2})$/', $v, $m)) $nv = $c . $m[1];
            elseif (preg_match(self::FECHA_TEXTO, $v, $m)) $nv = $m[1] . '/' . $m[2] . '/' . $c;
            else return null;
            $l2 = $nv !== null ? $lee($nv) : [];
            return $l2 && min($l2) <= $ref ? ['v' => $nv, 'fx' => $l[0]] : null;
        }
        // un número de serie de Excel de 6 dígitos: una fecha de un año imposible (338479 = 20/09/2826)
        if (preg_match('/^\d{6}(\.\d+)?$/', $v) && (int)$v <= 2958465) {
            $f = (new DateTime('1899-12-30'))->modify('+' . (int)$v . ' days')->format('Y-m-d');
            if (($c = self::anioCercano((int)substr($f, 0, 4), $anio)) === null || ($nv = self::serieDe($c . substr($f, 4))) === null) return null;
            $l2 = self::lecturas($nv);
            return $l2 && min($l2) <= $ref ? ['v' => $nv, 'fx' => $f] : null;
        }
        $cands = [];
        $y4 = '/^\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{4}$/';
        for ($i = strpos($v, '7'); $i !== false; $i = strpos($v, '7', $i + 1)) {          // «/» escrito como «7»
            $x = substr($v, 0, $i) . '/' . substr($v, $i + 1);
            if (preg_match($y4, $x)) $cands[] = $x;
        }
        if (preg_match('/^(\d{1,2})\s*[\/.\-]\s*(\d{2})(\d{2})$/', $v, $m)) $cands[] = $m[1] . '/' . $m[2] . '/' . $m[3];       // «06-1226»
        if (preg_match('/^(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*\d(\d{2})$/', $v, $m) && (int)$m[3] >= 20 && (int)$m[3] <= 40)
            $cands[] = $m[1] . '/' . $m[2] . '/' . $m[3];                                                                    // «06-11-226»
        if (preg_match('/^(\d{2})(\d{2})(\d{4})$/', $v, $m)) $cands[] = $m[1] . '/' . $m[2] . '/' . $m[3];                  // «31102026»
        $buenas = [];
        foreach ($cands as $x) {
            $l2 = $lee($x);
            $a = $l2 ? (int)substr($l2[0], 0, 4) : 0;
            if ($l2 && $a >= $anio - 10 && $a <= $anio + 2) $buenas[implode(',', $l2)] = $x;
        }
        return count($buenas) === 1 ? ['v' => reset($buenas), 'ed' => mb_substr($v, 0, 30)] : null;
    }
    /** (sinErrorDeDedo) El único de los 3 años hasta $anio al que se llega desde $y cambiando UN dígito o volteando dos seguidos; null si ninguno o varios. */
    private static function anioCercano(int $y, int $anio): ?int {
        $s = sprintf('%04d', $y); $out = [];
        for ($c = $anio - 2; $c <= $anio; $c++) {
            $t = sprintf('%04d', $c);
            $dif = array_keys(array_filter(str_split($s), fn($d, $i) => $d !== $t[$i], ARRAY_FILTER_USE_BOTH));
            if (count($dif) === 1 || (count($dif) === 2 && $dif[1] === $dif[0] + 1 && $s[$dif[0]] === $t[$dif[1]] && $s[$dif[1]] === $t[$dif[0]])) $out[] = $c;
        }
        return count($out) === 1 ? $out[0] : null;
    }
    /** El número de serie de Excel de una fecha «AAAA-MM-DD» (de 5 dígitos, como los que lee fecha()); null si no es una fecha. */
    private static function serieDe(string $f): ?string {
        if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $f, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) return null;
        $n = (int)round((strtotime($f . ' 12:00') - strtotime('1899-12-30 12:00')) / 86400);
        return $n >= 20000 && $n <= 80000 ? (string)$n : null;
    }
    /** Días antes de la inducción en los que se hacen los exámenes para ella (conAncla). */
    private const ANCLA_ANTES = 30;
    /**
     * (CDU) El día de la inducción del renglón: los exámenes para entrar se hacen en el mes anterior (medido en la base 3_37: de 142
     * antidopings con la fecha sin duda, 87 son de los 30 días antes de la inducción; los demás, de meses antes o renovaciones de
     * después). Sin fecha (o con el año de la fecha mal escrito: la vigencia es la fecha más 12 + 6 meses), su vigencia menos lo que
     * dura. '' sin inducción.
     */
    private static function anclaInduccion(?array $i): string {
        if (!$i) return '';
        $R = self::reglas(); $m = (int)$R['induccion']['meses'];
        $f = (string)($i['f'] ?? ''); $v = (string)($i['v'] ?? '');
        $deV = $v !== '' ? (new DateTime($v))->modify('-' . $m . ' months')->modify('+1 day')->format('Y-m-d') : '';
        if ($f !== '' && ($deV === '' || abs(self::dias($f, $deV)) <= 45)) return $f;
        return $deV !== '' ? $deV : $f;
    }
    /**
     * De las dos lecturas de una fecha de salud dudosa ([como viene, al revés]), la que queda en el mes antes de la inducción ($ancla:
     * de ANCLA_ANTES días antes hasta el mismo día): si sólo una, ésa; si las dos, la más reciente. 0: como viene; 1: al revés;
     * -1: ninguna (decide lo de siempre: cómo se escribió el renglón y la más reciente). Una lectura que queda lejos de la inducción no
     * dice nada: puede ser una renovación (en diciembre se renovaron antidopings de inducciones de meses antes). Nunca una de DESPUÉS
     * de la inducción: en las bases de CDU (3 a 3_37) ningún examen con la fecha sin duda es de los días siguientes a la inducción, y
     * con «hasta 3 días después» la 3_37 le cambiaba a tres personas el certificado que ya se había decidido en una carga anterior,
     * cuando ese día todavía no llegaba (el 12/08/2026 de un Excel guardado el 06/12 no puede ser el 8 de diciembre).
     */
    private static function conAncla(array $l, string $ancla): int {
        $en = array_values(array_filter([0, 1], fn($i) => ($d = self::dias($l[$i], $ancla)) >= 0 && $d <= self::ANCLA_ANTES));
        if (count($en) === 1) return $en[0];
        if (count($en) === 2) return $l[1] > $l[0] ? 1 : 0;
        return -1;
    }
    /** «a/b/aaaa» con b > 12: sólo puede ser mes/día («11/15/2026» → 2026-11-15); null si no. */
    private static function fechaMesDia(string $v): ?string {
        if (!preg_match(self::FECHA_TEXTO, trim($v), $m) || (int)$m[2] <= 12 || (int)$m[1] < 1 || (int)$m[1] > 12) return null;
        $a = strlen($m[3]) === 2 ? 2000 + (int)$m[3] : (int)$m[3];
        return checkdate((int)$m[1], (int)$m[2], $a) ? sprintf('%04d-%02d-%02d', $a, $m[1], $m[2]) : null;
    }
    /** Cómo se escribieron las fechas de un renglón: 'md' si alguna es un texto que sólo se entiende mes/día, 'dm' si sólo día/mes, o null. */
    private static function comoSeEscribio(array $celdas): ?string {
        $md = false; $dm = false;
        foreach ($celdas as $v) if (preg_match(self::FECHA_TEXTO, trim((string)$v), $m)) {
            if ((int)$m[2] > 12 && (int)$m[1] <= 12) $md = true;
            elseif ((int)$m[1] > 12 && (int)$m[2] <= 12) $dm = true;
        }
        return $md === $dm ? null : ($md ? 'md' : 'dm');
    }
    /** Una celda como se guarda y se compara: sin espacios de más (también los saltos de línea). */
    private static function crudo($v): string { return trim((string)preg_replace('/\s+/u', ' ', (string)$v)); }
    /** La fecha de una celda y la otra forma de leerla: [como viene, al revés] si se puede leer de las dos formas; [la fecha] si no; [] si no es fecha.
     *  «AAAA-MM-DD» sólo se lee de una forma: así entrega el lector de Excel la fecha que el libro enseña con el MES EN LETRA («05/nov/2026»:
     *  LectorTabla::estilosMesEnLetra), y nadie escribe año-día-mes. */
    private static function lecturas(string $v): array {
        $f = self::fecha($v);
        if (!$f) return [];
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', trim($v))) return [$f];
        [$a, $mes, $dia] = array_map('intval', explode('-', $f));
        return $dia > 12 || $dia === $mes ? [$f] : [$f, sprintf('%04d-%02d-%02d', $a, $dia, $mes)];
    }
    /** Una celda de salud (ATC, como siempre): {f: fecha} | {t: texto} (también {t: «NO APLICA»}) | null (vacía, «-» o «.»: no lo tiene). */
    private static function valor($v): ?array {
        $v = self::crudo($v);
        if ($v === '' || preg_match('/^(-+|\.)$/', $v)) return null;
        if (preg_match(self::NA, $v)) return ['t' => self::NO_APLICA];
        $f = self::fecha($v);
        if ($f) return ['f' => $f];
        return ['t' => preg_match('/VENCID/i', $v) ? 'VENCIDO' : mb_substr(mb_strtoupper($v, 'UTF-8'), 0, 60)];
    }
    /**
     * Las celdas de salud de un renglón ($crudos: 'me' y/o 'ad' → el texto de la celda, sólo las columnas que trae el archivo) →
     * 'me'/'ad' → null | {t, r} | {f, md?, fu?, r}. $ref null (ATC): como siempre (valor). $antes: lo que se guardó de esa persona en
     * la carga anterior: la celda que no cambió conserva su decisión (ver arriba, fechasMesDia).
     */
    private static function salud(array $crudos, ?string $ref, ?array $antes = null, string $ancla = ''): array {
        $out = [];
        if ($ref === null) { foreach ($crudos as $k => $v) $out[$k] = self::valor($v); return $out; }
        // la celda con un error de dedo que se entiende sin duda («31/1072026», el año 2826): se lee corregida y lleva su nota (`ed` o
        // `fx`); `r` sigue siendo la celda como viene
        $dedo = [];
        foreach ($crudos as $k => $v0) if (($d = self::sinErrorDeDedo((string)$v0, $ref)) !== null) $dedo[$k] = $d;
        $vale = fn(string $k, string $v) => isset($dedo[$k]) ? (string)$dedo[$k]['v'] : $v;
        $renglon = self::comoSeEscribio(array_map(fn($k) => $vale((string)$k, self::crudo($crudos[$k])), array_keys($crudos)));
        $dudas = []; $fijas = [];
        foreach ($crudos as $k => $v0) {
            $v = self::crudo($v0);
            if ($v === '' || preg_match('/^(-+|\.)$/', $v)) { $out[$k] = null; continue; }
            // 2) la misma celda que en la carga anterior, decidida con esta versión de la regla: la misma decisión (la misma fecha, o
            // el mismo aviso). Decidida con otra versión (VERSION_FECHAS), se decide de nuevo una vez. Salvo la que antes no se entendía
            // (o tenía un año imposible) y ahora se lee por su error de dedo: se decide una vez más, ya con su nota (15/12/2026)
            $prev = is_array($antes[$k] ?? null) ? $antes[$k] : null;
            if ($prev && ($prev['r'] ?? null) === $v && (int)($prev['rv'] ?? 0) === self::VERSION_FECHAS
                && !(isset($dedo[$k]) && empty($prev['ed']) && empty($prev['fx']))) { $out[$k] = $prev; $fijas[$k] = true; continue; }
            if (preg_match(self::NA, $v)) { $out[$k] = ['t' => self::NO_APLICA, 'r' => $v]; continue; }
            if ($f = self::fechaMesDia($vale($k, $v))) { $out[$k] = ['f' => $f, 'md' => 1, 'r' => $v]; continue; }   // 1) «11/20/2026»
            $l = self::lecturas($vale($k, $v));
            if (!$l) { $out[$k] = ['t' => preg_match('/VENCID/i', $v) ? 'VENCIDO' : mb_substr(mb_strtoupper($v, 'UTF-8'), 0, 60), 'r' => $v]; continue; }
            $out[$k] = ['f' => $l[0], 'r' => $v];
            if (count($l) === 1) continue;
            [$f, $alReves] = $l;
            if ($f > $ref && $alReves <= $ref) $out[$k]['md'] = 1;                         // a)
            elseif ($alReves > $ref) {}                                                    // b) como viene
            // c') la inducción del renglón: los exámenes se hacen antes de ella (versión 2, base 3_37: un antidoping «04/12/2026» con
            // la inducción del 06/12/2026 era el 12 de abril por c) y salía vencido; con el ancla, el 4 de diciembre)
            elseif ($ancla !== '' && ($a = self::conAncla($l, $ancla)) >= 0) { if ($a === 1) $out[$k]['md'] = 1; }
            // la misma celda decidida con la versión anterior y sin nada nuevo que diga otra cosa (ni a, ni b, ni la inducción): se
            // queda su decisión de antes (c y d se decidían contra el día en que se guardó AQUEL Excel; volver a decidir con el de éste
            // la podía voltear sin que nadie tocara la celda)
            elseif ($prev && ($prev['r'] ?? null) === $v && isset($prev['f']) && in_array((string)$prev['f'], $l, true)) { if ((string)$prev['f'] === $alReves) $out[$k]['md'] = 1; }
            elseif ($renglon !== null) { if ($renglon === 'md') $out[$k]['md'] = 1; }      // c) cómo se escribió el renglón
            else $dudas[$k] = $l;                                                          // d) abajo
        }
        if ($dudas) {
            // d) la más reciente de cada una ([como viene, al revés]: ¿al revés?)…
            $voltear = array_map(fn(array $l) => $l[1] > $l[0], $dudas);
            $ks = array_keys($dudas);
            if (count($ks) === 2) {
                // …salvo que así queden leídas de formas distintas: la lectura conjunta a DIAS_JUNTOS o menos (la más cercana)
                [$a, $b] = [$dudas[$ks[0]], $dudas[$ks[1]]];
                $asi = abs(self::dias($a[0], $b[0])); $rev = abs(self::dias($a[1], $b[1]));
                if ($voltear[$ks[0]] !== $voltear[$ks[1]] && $asi !== $rev && min($asi, $rev) <= self::DIAS_JUNTOS)
                    $voltear[$ks[0]] = $voltear[$ks[1]] = $rev < $asi;
            } else {
                // …o que la otra celda (dudosa y ya decidida: la de una carga anterior, o por a o b) esté leída de la otra forma y así
                // queden a DIAS_JUNTOS o menos (más cerca que con la más reciente)
                $k = $ks[0]; $l = $dudas[$k];
                foreach ($out as $ko => $o) {
                    if ($ko === $k || !isset($o['f']) || count($lo = self::lecturas($vale((string)$ko, (string)($o['r'] ?? '')))) !== 2) continue;
                    $otra = $o['f'] === $lo[1] || (!isset($fijas[$ko]) && !empty($o['md']));          // ¿la otra quedó al revés?
                    $fo = isset($fijas[$ko]) ? (string)$o['f'] : $lo[$otra ? 1 : 0];
                    $conElla = abs(self::dias($l[$otra ? 1 : 0], $fo)); $sinElla = abs(self::dias($l[$otra ? 0 : 1], $fo));
                    if ($voltear[$k] !== $otra && $conElla < $sinElla && $conElla <= self::DIAS_JUNTOS) $voltear[$k] = $otra;
                }
            }
            foreach ($voltear as $k => $si) if ($si) $out[$k]['md'] = 1;
        }
        // La fecha decidida de cada celda (al revés, si se volteó)
        $dec = [];
        foreach ($out as $k => $x) {
            if (!$x || !isset($x['f'])) continue;
            if (isset($fijas[$k])) { $dec[$k] = (string)$x['f']; continue; }
            $l = self::lecturas($vale((string)$k, (string)$x['r']));
            $dec[$k] = !empty($x['md']) && count($l) === 2 ? $l[1] : $x['f'];
        }
        $R = self::reglas();
        // …y la que es posterior al día en que se guardó el Excel: no puede ser la del examen (versión 2, base 3_37). En orden:
        //  1) el año mal escrito: con uno o dos años menos es otra fecha de salud del renglón (±7 días: el certificado y el antidoping se
        //     hacen juntos; «11/25/2028» con el certificado del «11/25/2026») → `fx`, la fecha como la trae el Excel;
        //  2) su VENCIMIENTO: si no pasa de lo que dura ese examen contado desde ese día (6 meses el antidoping, 12 el certificado; con
        //     TOLERANCIA_VENCE días) → `ve`: vigente hasta esa fecha («28/05/2027» en el antidoping);
        //  3) el año mal escrito que queda en los 60 días antes de la inducción del renglón → `fx`;
        //  4) si no, como antes: `fu` y la caseta avisa «revisa» (nunca ✔).
        // Y la nota del error de dedo (sinErrorDeDedo): `ed` (la celda como viene) o `fx` (el año imposible).
        // Orden de las llaves: f, md, ve | fx | fu, ed | fx, r, rv
        foreach ($out as $k => $x) {
            if (!$x || isset($fijas[$k])) continue;
            if (!isset($x['f'])) { $out[$k] = $x + ['rv' => self::VERSION_FECHAS]; continue; }
            $f = $dec[$k];
            $y = ['f' => $f];
            if (!empty($x['md'])) $y['md'] = 1;
            if ($f > $ref) {
                $otras = array_values(array_filter($dec, fn($o, $ko) => $ko !== $k && $o <= $ref, ARRAY_FILTER_USE_BOTH));
                $meses = (int)$R[$k === 'ad' ? 'antidoping' : 'certificadoMedico']['meses'];
                if (($c = self::anioMalEscrito($f, $ref, $otras, '')) !== '') $y = ['f' => $c] + $y + ['fx' => $f];
                elseif (self::dias($ref, $f) <= self::dias($ref, self::masMeses($ref, $meses)) + self::TOLERANCIA_VENCE) $y['ve'] = 1;
                elseif (($c = self::anioMalEscrito($f, $ref, [], $ancla)) !== '') $y = ['f' => $c] + $y + ['fx' => $f];
                else $y['fu'] = $ref;
            }
            if (isset($dedo[$k])) $y += array_diff_key($dedo[$k], ['v' => 1]);
            $out[$k] = $y + ['r' => $x['r'], 'rv' => self::VERSION_FECHAS];
        }
        return $out;
    }
    /**
     * (CDU) La fecha de un examen con el año mal escrito: con uno o dos años menos (no después de $ref) es una de $otras (±7 días) o
     * queda en los 60 días antes de la inducción ($ancla; el mismo día cuenta, uno después no: ver conAncla). '' si no.
     */
    private static function anioMalEscrito(string $f, string $ref, array $otras, string $ancla): string {
        for ($n = 1; $n <= 2; $n++) {
            $c = sprintf('%04d', (int)substr($f, 0, 4) - $n) . substr($f, 4);
            if (!checkdate((int)substr($c, 5, 2), (int)substr($c, 8, 2), (int)substr($c, 0, 4)) || $c > $ref) continue;
            foreach ($otras as $o) if (abs(self::dias($c, (string)$o)) <= 7) return $c;
            if ($ancla !== '' && self::dias($c, $ancla) >= 0 && self::dias($c, $ancla) <= 60) return $c;
        }
        return '';
    }

    /* ── La ruta crítica: el N° IMSS y el SUA de una celda (ver arriba). De ningún texto se guardan dígitos. ── */
    /** Una aseguradora o una póliza en lugar del N° IMSS (en la base de CDU: «ACE», «PÓLIZA DE SEGURO», «PÓLIZA DE GASTOS MÉDICOS») */
    private const POLIZA = '/POLIZA|SEGURO|GASTOS MEDICOS|ASEGURADORA|INSURANCE|(^| )(GMM|ACE|CHUBB|AXA|GNP|MAPFRE|METLIFE|ALLIANZ|ZURICH|BUPA|SURA|INBURSA|BANORTE|ATLAS|QUALITAS|HDI|AIG)( |$)/';
    private const NA = '/^(N ?\/ ?A|N\.? ?A\.?|NO APLICA)$/i';
    /** El texto de una celda para guardarlo: mayúsculas sin acentos ni signos, SIN DÍGITOS (un número de póliza o del IMSS nunca se guarda) */
    private static function sinDigitos(string $v): string {
        return mb_substr(trim((string)preg_replace('/\s+/', ' ', (string)preg_replace('/\d+/', ' ', self::norma($v)))), 0, 40);
    }
    /** La fecha que trae una celda: sólo la fecha (también el número de serie de Excel) o dentro de un texto («ALTA 02-12-26», «VENCE 01/02/2027»). */
    private static function fechaEn(string $v): ?string {
        if ($f = self::fecha($v)) return $f;
        if (preg_match('/(?<!\d)\d{4}-\d{1,2}-\d{1,2}(?!\d)/', $v, $m)) return self::fecha($m[0]);
        if (preg_match('/(?<!\d)(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4}|\d{2})(?!\d)/', $v, $m)) return self::fecha($m[1] . '/' . $m[2] . '/' . $m[3]);
        return null;
    }
    /**
     * El N° IMSS: {e: 's'} lo tiene (8 dígitos o más, con o sin guiones; Excel le quita el cero de adelante: el número NUNCA se
     * guarda) | {e: 'pa'} pre alta | {e: 'p', t} una póliza de seguro privada en su lugar | {e: 'no'} dice que no lo tiene («NO»,
     * «PENDIENTE», «EN TRÁMITE», «SIN SEGURO»…: se revisa ANTES que la póliza) | {e: 'x', t} otro texto (también «NA», una fecha sola o un
     * número de menos de 8 dígitos: no se sabe, se avisa) | null vacía. Con texto, una fecha («EN TRÁMITE 05/12/2026») no cuenta como el número.
     */
    public static function imss($v): ?array {
        $v = trim((string)preg_replace('/\s+/u', ' ', (string)$v));
        if ($v === '' || preg_match('/^(-+|\.+|0+)$/', $v)) return null;
        if (preg_match(self::NA, $v)) return ['e' => 'x', 't' => self::NO_APLICA];
        // Sólo un número (con guiones, puntos o espacios; o como lo deja Excel, con exponente): el NSS, si trae 8 dígitos o más
        if (preg_match('/^\d(\.\d+)?E\+?\d+$/i', $v)) return ['e' => 's'];
        if (preg_match('/^[\d\s\-.\/]+$/', $v)) {
            if (preg_match(self::FECHA_SOLA, $v)) return ['e' => 'x', 't' => 'UNA FECHA, NO EL NÚMERO'];
            return strlen((string)preg_replace('/\D/', '', $v)) >= 8 ? ['e' => 's'] : ['e' => 'x', 't' => 'NÚMERO INCOMPLETO'];
        }
        // Un texto: primero lo que dice (una fecha o el número de una póliza junto a él no son el NSS; revisión de la ruta crítica)
        $u = self::norma($v); $t = self::sinDigitos($v);
        if (preg_match('/^PRE ?ALTA/', $u)) return ['e' => 'pa'];
        if (preg_match('/^(NO|SIN|FALTA|PENDIENTE|EN TRAMITE|TRAMITE|BAJA|NINGUNO|NINGUNA)( |$)/', $u)) return ['e' => 'no'];
        // «CANCELADO» en cualquier parte («IMSS CANCELADO», «PÓLIZA CANCELADA»): no lo tiene (antes de la póliza; revisión de la base 3_32)
        if (preg_match('/(^| )CANCELAD[OA]( |$)/', $u)) return ['e' => 'no'];
        // «SEGURO SOCIAL» es el IMSS y «SEGURO POPULAR» no es una póliza privada
        if (preg_match(self::POLIZA, (string)preg_replace('/SEGURO (SOCIAL|POPULAR)/', '', $u))) return ['e' => 'p', 't' => $t];
        // «NSS 12345678901», «IMSS: 1234-56-7890-1»: lo tiene si, sin las fechas, trae 8 dígitos seguidos
        if (preg_match('/\d{8,}/', (string)preg_replace('/[\s\-.\/]+/u', '', (string)preg_replace(self::FECHA_EN, ' ', $v)))) return ['e' => 's'];
        return $t === '' ? null : ['e' => 'x', 't' => $t];
    }
    /** Una fecha sola («05/12/2026», «2026-12-05») y una fecha dentro de un texto que no es parte de un número más largo (un NSS con guiones). */
    private const FECHA_SOLA = '/^(\d{1,2}[\/.\-]\d{1,2}[\/.\-](\d{4}|\d{2})|\d{4}-\d{1,2}-\d{1,2})$/';
    private const FECHA_EN = '/(?<![\d\/.\-])(\d{1,2}[\/.\-]\d{1,2}[\/.\-](\d{4}|\d{2})|\d{4}-\d{1,2}-\d{1,2})(?![\d\/.\-])/';
    /**
     * El SUA: {e: 'ok'} («OK») | {e: 'alta', f} («ALTA 02-12-26»: la fecha de su alta) | {e: 'fecha', f} (sólo una fecha) | {e: 'vence',
     * f} («VENCE 01-02-27»: el de quien tiene póliza de seguro) | {e: 'pre', f?} («PRE ALTA») | {e: 'falta', t} («FALTA ALTA», «SIN…»,
     * «PENDIENTE») | {e: 'vencido'} | {e: 'x', t} otro texto (también «NA») | null vacía. Las fechas, día-mes-año como vienen en la base.
     */
    public static function sua($v): ?array {
        $v = trim((string)preg_replace('/\s+/u', ' ', (string)$v));
        if ($v === '' || preg_match('/^(-+|\.+)$/', $v)) return null;
        if (preg_match(self::NA, $v)) return ['e' => 'x', 't' => self::NO_APLICA];
        $f = self::fechaEn($v); $u = self::norma($v); $t = self::sinDigitos($v);
        $con = fn(array $x) => $f ? $x + ['f' => $f] : $x;
        if (preg_match('/^PRE ?ALTA/', $u)) return $con(['e' => 'pre']);
        // (con su texto: «ACE VENCIDA» es la póliza de seguro del extranjero, no su SUA; polizaEnSua)
        if (preg_match('/VENCID/', $u)) return $con(['e' => 'vencido', 't' => $t]);
        if (preg_match('/(^| )(FALTA|SIN|PENDIENTE|BAJA|NO|TRAMITE|CANCELADO|CANCELADA)( |$)/', $u)) return ['e' => 'falta', 't' => $t];
        if ($f && preg_match('/^(VENCE|VENCIMIENTO|VIGENCIA|VIGENTE HASTA|HASTA)( |$)/', $u)) return ['e' => 'vence', 'f' => $f];
        if (preg_match('/^(OK|SI|PAGADO|AL CORRIENTE|CUMPLE|VIGENTE)( |$)/', $u)) return $con(['e' => 'ok']);
        if (preg_match('/^ALTA( |$)/', $u)) return $con(['e' => 'alta']);
        if ($f && $t === '') return ['e' => 'fecha', 'f' => $f];
        return $t === '' ? null : $con(['e' => 'x', 't' => $t]);
    }

    /**
     * Los requisitos de un renglón del Excel (ver arriba). $ref: el día en que se guardó el Excel («AAAA-MM-DD», el `guardado` de
     * LectorTabla; sin él, el día de la carga): con la regla fechasMesDia (CDU) las fechas dudosas se deciden contra él. $antes: lo
     * que se guardó de esa persona (CDU: la celda de salud que no cambió conserva su decisión; ver salud y conAntes).
     */
    public static function deRenglon(array $r, array $c, ?string $ref = null, ?array $antes = null): array {
        $cel = fn(int $i) => $i >= 0 ? trim((string)($r[$i] ?? '')) : '';
        $md = self::fechasMesDia();
        $ref = $md ? ($ref ?: date('Y-m-d', class_exists('ControlAccesos') ? ControlAccesos::ahora() : time())) : null;
        $na = fn(string $v) => preg_match(self::NA, self::crudo($v)) === 1;
        // (CDU) un texto «11/15/2026» sólo puede ser mes/día (Excel no lo convirtió: esa computadora estaba en día/mes); y una fecha con
        // un error de dedo que se entiende sin duda («06-1226», «06-11-226»: fechaConErrorDeDedo; base 3_37)
        $fe = fn(string $x) => self::fecha($x) ?? ($md ? (self::fechaMesDia($x) ?? self::fechaConErrorDeDedo($x)) : null);
        $q = ['k' => []];
        if ($c['in']) {
            $q['k'][] = 'in'; $x = [];
            foreach (['f', 'v'] as $s) if (isset($c['in'][$s]) && ($f = $fe($cel($c['in'][$s])))) $x[$s] = $f;
            // (CDU) una FECHA en la columna de la calificación no es la calificación (base 3_37: 10 personas traen la fecha de la inducción
            // en las tres columnas y la caseta decía «INDUCCIÓN NO APROBADA (46365)»): no hay calificación
            if (isset($c['in']['c']) && ($t = $cel($c['in']['c'])) !== '' && !($md && ($na($t) || $fe($t)))) $x['c'] = mb_substr(mb_strtoupper($t, 'UTF-8'), 0, 40);
            if ($md) {
                // (CDU) Una vigencia ANTES de la fecha (o el MISMO día: la fecha copiada en la vigencia; base 3_37) no puede ser: un año mal
                // escrito. Si la fecha es posterior al día en que se guardó
                // el Excel, la mal escrita es la FECHA (se queda la vigencia); si no, la vigencia («13/10/2026» con vigencia «12/04/2026»:
                // la regla del cliente, la fecha más 6 meses menos un día, da 12/04/2027; sin ella, se calcula con la fecha y la regla)
                // …y se decide UNA vez, como la salud: `dr` guarda las dos fechas y cuál se quedó; mientras las celdas no cambien, conAntes
                // conserva esa decisión aunque el Excel se vuelva a guardar otro día (revisión: la misma celda daba vencida o vigente)
                if (isset($x['f'], $x['v']) && $x['v'] <= $x['f']) {
                    $q['dr']['in'] = [$x['f'], $x['v'], $x['f'] > $ref ? 'v' : 'f'];
                    if ($x['f'] > $ref) unset($x['f']); else unset($x['v']);
                }
                // (CDU) «NA», «N/A» o «NO APLICA»: no se le pide, no se toma en cuenta (pedido del usuario: «En los casos de los que no
                // aplica, pues no los debe tomar en cuenta»), sólo si lo dice la celda de la FECHA o todas las que traen algo (dos o más)
                // y ninguna trae otra cosa. Un «N/A» sólo en la vigencia o la calificación, con la fecha vacía, sigue «SIN INDUCCIÓN»
                // (es lo que se escribe cuando no hay fecha que calcular) y «PENDIENTE» en la fecha nunca es «no aplica»
                $llenas = array_values(array_filter(array_map(fn($i) => $cel($i), $c['in']), fn($v) => $v !== ''));
                $fechaNa = isset($c['in']['f']) && $na($cel($c['in']['f']));
                if ($llenas && count(array_filter($llenas, $na)) === count($llenas) && ($fechaNa || count($llenas) >= 2)) { array_pop($q['k']); $x = []; }
            }
            if ($x) $q['in'] = $x;
        }
        $crudos = [];
        foreach (['me', 'ad'] as $k) if ($c[$k] >= 0) { $q['k'][] = $k; $crudos[$k] = $cel($c[$k]); }
        foreach (self::salud($crudos, $ref, $antes, $md ? self::anclaInduccion($q['in'] ?? null) : '') as $k => $v) if ($v) $q[$k] = $v;
        foreach ($c['cu'] as [$n, $g, $i, $iv]) {
            $f = $fe($cel($i)) ?? ''; $v = $iv >= 0 ? ($fe($cel($iv)) ?? '') : '';
            if ($md && $f !== '' && $v !== '' && $v <= $f) {
                // (CDU) la vigencia no puede ser antes ni el mismo día que el curso: si la fecha es posterior a cuando se guardó el
                // archivo, la mal escrita es la FECHA (o es la vigencia copiada en la fecha) y se queda la vigencia; si no, la mal
                // escrita es la vigencia (la fecha copiada, o el año mal escrito) y se calcula con cursos.meses (sale «calculada»).
                // Se decide UNA vez (dr, como la inducción)
                $q['dr']['cu:' . $n] = [$f, $v, $f > $ref ? 'v' : 'f'];
                if ($f > $ref) $f = ''; else $v = '';
            }
            if ($f !== '' || $v !== '') $q['cu'][] = [$n, $g, $f, $v];
            if (count($q['cu'] ?? []) >= self::MAX_CURSOS) break;
        }
        // (CDU) una celda con la leyenda «ACCESO DENEGADO: …» (ver accesoDenegado y abajo) no es una sanción, una condición ni el examen HSE
        $den = self::accesoDenegado();
        $esDen = fn(string $v) => $den && self::denegado($v) !== null;
        $sa = array_values(array_filter(array_map(fn($i) => $cel($i), $c['sa']), fn($x) => $x !== '' && !preg_match('/^(N ?\/ ?A|NA|NO|NINGUNA?|-+|0)$/i', $x) && !$esDen($x)));
        if ($sa) $q['sa'] = mb_substr(mb_strtoupper(implode(' · ', $sa), 'UTF-8'), 0, 200);
        if (($h = $cel($c['hs'])) !== '' && !$esDen($h)) $q['hs'] = mb_substr(mb_strtoupper($h, 'UTF-8'), 0, 40);
        // (CDU) Las condiciones de trabajo u observaciones (ver condiciones): lo que diga, en mayúsculas; «NA», «NINGUNA», «-» o un número
        // (una fecha de Excel) no. No va en `k`: quien no trae nada se queda igual que antes (su huella no cambia)
        if (!empty($c['ct'])) {
            $ct = [];
            foreach ($c['ct'] as $i) {
                $v = self::crudo($cel($i));
                if ($v === '' || $na($v) || $esDen($v) || preg_match('/^(NO|NINGUNA?|NINGUNO|NADA|SIN (OBSERVACION(ES)?|RESTRICCION(ES)?|CONDICION(ES)?)|-+|\.+|0|\d+([.,]\d+)?)$/iu', textoEstandar($v))) continue;
                $v = mb_strtoupper($v, 'UTF-8');
                if (!in_array($v, $ct, true)) $ct[] = $v;
            }
            if ($ct) $q['ct'] = mb_substr(implode(' · ', $ct), 0, 300);
        }
        // La ruta crítica (sólo con la regla: columnas() no las da sin ella). Del IMSS sólo si lo tiene, nunca el número
        if (($c['im'] ?? -1) >= 0) {
            $q['k'][] = 'im';
            if ($v = self::imss($cel($c['im']))) $q['im'] = $v;
        }
        if (!empty($c['su'])) {
            $q['k'][] = 'su';
            // el más reciente de esa persona: de las columnas del SUA (una por mes), la de más a la derecha que trae algo
            for ($j = count($c['su']) - 1; $j >= 0; $j--) if ($v = self::sua($cel($c['su'][$j]))) { $q['su'] = $v; break; }
        }
        // (CDU) «ACCESO DENEGADO: <motivo>» en CUALQUIER celda del renglón (la CN de «GE Y SUS CONTRATISTAS»; en otra hoja, la que sea): `dn`,
        // el motivo ('' si no trae; varias celdas con motivos distintos, juntos). No va en `k`: quien no la trae se queda igual (su huella
        // no cambia)
        if ($den) {
            $hay = false; $mot = [];
            foreach ($r as $v) {
                if (!is_string($v) || ($x = self::denegado($v)) === null) continue;
                $hay = true;
                if ($x !== '' && !in_array($x, $mot, true)) $mot[] = $x;
            }
            if ($hay) $q['dn'] = mb_substr(implode(' · ', $mot), 0, 300);
        }
        return $q;
    }

    /**
     * (CDU) Los requisitos de un renglón ya leídos (deRenglon) con lo que se guardó de esa persona: cada celda de salud que no cambió
     * conserva la fecha que se le dio la primera vez (ver fechasMesDia). Lo usa Personal::importar cuando ya sabe de quién es cada
     * renglón (también quien recibe su ID por su nombre o pasa del ID del sistema a su carnet). Sin la regla o sin nada guardado, igual.
     */
    public static function conAntes(array $q, ?array $antes, ?string $ref = null): array {
        if (!$antes || !self::fechasMesDia()) return $q;
        // La inducción y los cursos con la vigencia antes de la fecha (dr): con las mismas dos fechas que la vez anterior, la misma decisión
        foreach ($q['dr'] ?? [] as $k => $d) {
            $a = $antes['dr'][$k] ?? null;
            if (!is_array($a) || count($a) !== 3 || $a[0] !== $d[0] || $a[1] !== $d[1] || $a[2] === $d[2]) continue;
            $q['dr'][$k][2] = $a[2];
            $f = $a[2] === 'f' ? $d[0] : ''; $v = $a[2] === 'v' ? $d[1] : '';
            if ($k === 'in') {
                if (!is_array($q['in'] ?? null)) continue;
                unset($q['in']['f'], $q['in']['v']);
                $q['in'] = ($f !== '' ? ['f' => $f] : ['v' => $v]) + $q['in'];
            } else foreach ($q['cu'] ?? [] as $i => $c) if ('cu:' . $c[0] === $k) { $q['cu'][$i][2] = $f; $q['cu'][$i][3] = $v; break; }
        }
        $crudos = [];
        foreach (['me', 'ad'] as $k) if (in_array($k, $q['k'] ?? [], true)) $crudos[$k] = (string)($q[$k]['r'] ?? '');
        if (!$crudos) return $q;
        $ref = $ref ?: date('Y-m-d', class_exists('ControlAccesos') ? ControlAccesos::ahora() : time());
        foreach (self::salud($crudos, $ref, $antes, self::anclaInduccion(is_array($q['in'] ?? null) ? $q['in'] : null)) as $k => $v) { if ($v) $q[$k] = $v; else unset($q[$k]); }
        return $q;
    }
    /** Lo que viaja al teléfono (la copia de la caseta, la consulta en línea, «Buscar persona»): sin la celda tal cual (`r`) ni la versión de su decisión (`rv`). */
    public static function paraTelefono(array $q): array {
        foreach (['me', 'ad'] as $k) if (is_array($q[$k] ?? null)) unset($q[$k]['r'], $q[$k]['rv']);
        unset($q['dr']);
        return $q;
    }

    /* ── El estado (la misma regla en la caseta: estadoRequisitos de accesos.html) ── */
    private static function masMeses(string $f, int $m): string { return (new DateTime($f))->modify('+' . $m . ' months')->format('Y-m-d'); }
    private static function dias(string $a, string $b): int { return (int)round((strtotime($b . ' 12:00') - strtotime($a . ' 12:00')) / 86400); }
    private static function dmy(string $f): string { return substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4); }

    /** La inducción aprobada con su vigencia ($v: la suya o la calculada con la fecha; '' sin fechas). $nota: lo que se le agrega al
     *  texto (la vigencia del Excel que se recortó: vigenciaInduccion). */
    private static function estadoInduccion(string $v, string $hoy, array $R, string $nota = ''): array {
        if ($v === '') return ['in', 'aviso', 'Inducción aprobada, sin fecha'];
        if ($v < $hoy) return ['in', 'mal', 'INDUCCIÓN VENCIDA (' . self::dmy($v) . ')' . $nota];
        if (self::dias($hoy, $v) <= $R['induccion']['avisoDias']) return ['in', 'aviso', 'Inducción: vence el ' . self::dmy($v) . $nota];
        return ['in', 'bien', 'Inducción vigente hasta ' . self::dmy($v) . $nota];
    }
    /** Días de tolerancia del tope de la inducción (vigenciaInduccion). */
    const TOLERANCIA_INDUCCION = 10;
    /**
     * La vigencia de la inducción: [vigencia, la del Excel si se recortó o '']. Sin columna de vigencia, la fecha más `meses`. (CDU, regla
     * `induccion.maxMeses`: 6; respuesta del usuario: «Son 6 meses de vigencia») Si el Excel dice más que la fecha más maxMeses menos un día
     * (la regla del cliente: 08/12/2026 → 07/06/2027) con TOLERANCIA_INDUCCION días de tolerancia, vale la fecha más maxMeses menos un día:
     * en la base 3_32, 9 personas traen 08/12/2026 → 08/12/2027 (12 meses). Salvo que la vigencia sea la fecha más 12 + maxMeses menos un
     * día (con la misma tolerancia): es el año de la FECHA el mal escrito («06/12/2025» → «05/06/2027»), y se queda la vigencia. La caseta usa
     * la MISMA regla (vigenciaInduccion de accesos.html). En ATC (sin la regla), la del Excel.
     */
    public static function vigenciaInduccion(array $i, array $R): array {
        $f = (string)($i['f'] ?? ''); $v = (string)($i['v'] ?? '');
        $m = (int)($R['induccion']['maxMeses'] ?? 0);
        // (CDU) la vigencia igual a la fecha es la fecha copiada (base 3_37): se calcula con la fecha, como sin vigencia (la carga ya no
        // la guarda así: deRenglon; esto es para lo que se guardó antes)
        if ($v !== '' && $m > 0 && $v === $f) $v = '';
        if ($v === '') return [$f !== '' ? self::masMeses($f, $R['induccion']['meses']) : '', ''];
        if ($m <= 0 || $f === '' || $v <= $f) return [$v, ''];
        $tope = self::menosUnDia(self::masMeses($f, $m));
        $tol = self::TOLERANCIA_INDUCCION;
        if (self::dias($tope, $v) <= $tol) return [$v, ''];
        if (abs(self::dias(self::menosUnDia(self::masMeses($f, 12 + $m)), $v)) <= $tol) return [$v, ''];
        return [$tope, $v];
    }
    private static function menosUnDia(string $f): string { return (new DateTime($f))->modify('-1 day')->format('Y-m-d'); }
    /**
     * La calificación de la inducción. (CDU, regla calificacionEstricta) una FECHA en esa columna no es la calificación (base 3_37:
     * «46365», el número con el que Excel guarda el 09/12/2026): ''. La carga ya no la guarda (deRenglon); esto es para lo de antes.
     * La caseta usa la MISMA regla (calificacionDe de accesos.html).
     */
    public static function calificacion(array $i, array $R): string {
        $c = (string)($i['c'] ?? '');
        if ($c === '' || empty($R['calificacionEstricta'])) return $c;
        if (preg_match('/^\d{5}(\.\d+)?$/', $c)) return (float)$c >= 20000 && (float)$c <= 80000 ? '' : $c;
        if (preg_match('/^\d{4}-\d{1,2}-\d{1,2}/', $c) || preg_match('/^\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{2,4}$/', $c)) return '';
        return $c;
    }
    /** Lo que se le agrega al texto de la inducción cuando se recortó su vigencia. */
    private static function notaInduccion(string $vx, array $R): string {
        return $vx === '' ? '' : ' (el Excel dice hasta ' . self::dmy($vx) . ': la inducción vale ' . (int)$R['induccion']['maxMeses'] . ' meses)';
    }
    /**
     * Cómo está cada requisito hoy: [[k, nivel, texto]] con nivel critico (la ruta crítica: sin IMSS, sin SUA o la póliza vencida;
     * NO ENTRA: la pantalla en rojo) | mal (vencido, falta o no aprobada: la pantalla en amarillo) | aviso (vence pronto, o un dato
     * que no se entiende) | bien. La ruta crítica va primero.
     */
    public static function estado(array $q, string $hoy, ?array $reglas = null): array {
        $R = $reglas ?? self::reglas();
        $k = $q['k'] ?? [];
        // (CDU) «ACCESO DENEGADO: <motivo>» en la base de ingreso (ver accesoDenegado): primero de todo, critico (no entra; también el
        // personal de una empresa exenta). La caseta usa la MISMA regla (estadoRequisitos de accesos.html)
        $out = !empty($R['accesoDenegado']) && isset($q['dn']) ? [['dn', 'critico', self::textoDenegado((string)$q['dn'])]] : [];
        // (ATC) la fecha límite de su IMSS: desde ese día no entra (ver arriba). La caseta usa la MISMA regla
        if (!empty($R['limiteImss']) && !empty($q['vi'])) $out[] = ['vi', $hoy >= $q['vi'] ? 'critico' : 'bien', self::textoLimite((string)$q['vi'], $hoy)];
        // (TMZ) los documentos del control documental (Documental::sincronizar): lo que falta, se revisa, se corrige o venció, critico
        if (isset($q['dc']) || isset($q['db'])) $out = array_merge($out, self::estadoDocumentos($q, $hoy));
        if (!empty($R['rutaCritica'])) $out = array_merge($out, self::estadoRuta($q, $hoy, $R));
        // (CDU) ya no viene en la última base de ingreso que se cargó (Personal::importar la marca): lo demás es de una versión anterior
        // del Excel. Amarillo (✖), nunca rojo por sí sola. La caseta usa la MISMA regla (estadoRequisitos de accesos.html)
        if (!empty($q['nv'])) $out[] = ['nv', 'mal', 'NO VIENE EN LA ÚLTIMA BASE DE INGRESO (desde el ' . self::dmy((string)$q['nv']) . '): sus datos pueden no estar al día'];
        if (in_array('in', $k, true)) {
            $i = $q['in'] ?? [];
            $c = self::calificacion($i, $R);
            [$v, $vx] = self::vigenciaInduccion($i, $R);
            $nota = self::notaInduccion($vx, $R);
            if (!$i) $out[] = ['in', 'mal', 'SIN INDUCCIÓN'];
            elseif (!empty($R['calificacionEstricta'])) {
                // (CDU, regla calificacionEstricta) una calificación que dice que no pasó es ✖ aunque traiga «APROB» o «VENCIDO» («NO
                // APROBADO», «DESAPROBADO», «NO APROBÓ», «REPROBADO VENCIDO»); «VENCIDO» solo no es una calificación: con la vigencia
                // pasada (o sin fechas), vencida; si no, que se revise. Sin fechas, otro texto («PENDIENTE LLEGADA», «VISITA») es que no
                // tiene inducción, no que la reprobó (base 3_37: 55 personas decían «INDUCCIÓN NO APROBADA (PENDIENTE LLEGADA)»). La caseta
                // usa la MISMA regla (estadoRequisitos de accesos.html)
                if ($c !== '' && !self::negativo($c, true) && !preg_match('/VENCID/i', $c) && stripos($c, 'APROB') === false && empty($i['f']) && empty($i['v']))
                    $out[] = ['in', 'mal', 'SIN INDUCCIÓN (' . $c . ')'];
                elseif ($c !== '' && (self::negativo($c, true) || (!preg_match('/VENCID/i', $c) && stripos($c, 'APROB') === false)))
                    $out[] = ['in', 'mal', 'INDUCCIÓN NO APROBADA (' . $c . ')'];
                elseif ($c !== '' && preg_match('/VENCID/i', $c)) $out[] = $v === '' || $v < $hoy ? ['in', 'mal', 'INDUCCIÓN VENCIDA' . ($v !== '' ? ' (' . self::dmy($v) . ')' . $nota : '')]
                    : ['in', 'aviso', 'Inducción: la calificación dice «' . $c . '» pero la vigencia es hasta ' . self::dmy($v) . $nota . ': revisa'];
                else $out[] = self::estadoInduccion($v, $hoy, $R, $nota);
            }
            // (ATC, como siempre: sin «APROB» en la calificación, no aprobada)
            elseif ($c !== '' && stripos($c, 'APROB') === false) $out[] = ['in', 'mal', 'INDUCCIÓN NO APROBADA (' . $c . ')'];
            else $out[] = self::estadoInduccion($v, $hoy, $R, $nota);
        }
        foreach (['me' => ['certificadoMedico', 'CERTIFICADO MÉDICO', 'Certificado médico'], 'ad' => ['antidoping', 'ANTIDOPING', 'Antidoping']] as $kk => [$rk, $T, $t]) {
            if (!in_array($kk, $k, true)) continue;
            $x = $q[$kk] ?? null;
            if (!$x) { $out[] = [$kk, 'mal', 'SIN ' . $T]; continue; }
            if (isset($x['t'])) {
                $out[] = $x['t'] === 'VENCIDO' ? [$kk, 'mal', $T . ' VENCIDO']
                       : ($x['t'] === self::NO_APLICA ? [$kk, 'bien', $t . ': no aplica']
                       : (self::negativo($x['t']) ? [$kk, 'mal', $T . ': ' . $x['t']] : [$kk, 'aviso', $t . ': «' . $x['t'] . '»']));
                continue;
            }
            // (CDU) una fecha posterior al día en que se guardó el Excel: aviso, nunca ✔ (mientras la celda no cambie; ver fechasMesDia)
            if (!empty($x['fu'])) { $out[] = [$kk, 'aviso', $t . ': la fecha ' . self::dmy($x['f']) . ' es posterior a cuando se guardó el Excel (' . self::dmy($x['fu']) . '): revisa']; continue; }
            // (CDU, versión 2 de las fechas) `ve`: el Excel trae la fecha de su VENCIMIENTO (posterior a cuando se guardó, dentro de lo que
            // dura el examen); `fx`: el año venía mal escrito (la fecha como la trae el Excel); `ed`: la celda traía un error de dedo
            // («31/1072026»: sinErrorDeDedo)
            $ve = !empty($x['ve']);
            $v = $ve ? (string)$x['f'] : self::masMeses($x['f'], $R[$rk]['meses']);
            $nota = $ve ? ' (la fecha del Excel es su vencimiento)' : (!empty($x['fx']) ? ' (el Excel dice ' . self::dmy((string)$x['fx']) . ': el año venía mal escrito)'
                  : (!empty($x['ed']) ? ' (el Excel dice «' . $x['ed'] . '»: tenía un error de dedo)' : ''));
            if ($v < $hoy) $out[] = [$kk, 'mal', $T . ' VENCIDO (' . ($ve ? 'venció el ' . self::dmy($v) : 'es del ' . self::dmy($x['f'])) . ')' . $nota];
            elseif (self::dias($hoy, $v) <= $R[$rk]['avisoDias']) $out[] = [$kk, 'aviso', $t . ': vence el ' . self::dmy($v) . $nota];
            else $out[] = [$kk, 'bien', $t . ' vigente hasta ' . self::dmy($v) . $nota];
        }
        if (($q['sa'] ?? '') !== '') $out[] = ['sa', 'mal', 'SANCIÓN: ' . $q['sa']];
        return $out;
    }
    /**
     * (TMZ, fase 2 del control documental; cuidado 51) Los documentos de una persona y de su empresa, como los dejó
     * Documental::sincronizar: q.dc = [[nombre, estado ok | falta | rev | cor | rec, vence 'AAAA-MM-DD' o '', días de aviso]] y q.db (si
     * se dio de baja ella o su empresa). Pedido del usuario (en la demo): «Desde la plataforma los clientes podrán descargar su propio
     * QR de ingreso… aun cuando no tengan la información completa, pero se les negará el acceso». Lo que falta, se revisa, se tiene que
     * corregir, se rechazó o venció es critico (NO ENTRA: la ruta crítica de la caseta); lo que vence pronto, aviso; lo vigente, un solo
     * renglón. El vencimiento se revisa con el día de hoy (sirve sin internet: viaja con la copia de la base). La caseta usa la MISMA
     * regla (estadoDocumentos de accesos.html).
     */
    public static function estadoDocumentos(array $q, string $hoy): array {
        $out = []; $avisos = []; $bien = 0;
        if (($q['db'] ?? '') !== '') $out[] = ['dc', 'critico', (string)$q['db']];
        $pre = ['falta' => 'FALTA: ', 'rev' => 'EN REVISIÓN: ', 'cor' => 'POR CORREGIR: ', 'rec' => 'RECHAZADO: '];
        foreach ((array)($q['dc'] ?? []) as $d) {
            if (!is_array($d)) continue;
            $n = (string)($d[0] ?? ''); $e = (string)($d[1] ?? ''); $v = (string)($d[2] ?? ''); $a = (int)($d[3] ?? 15);
            if ($e !== 'ok') { $out[] = ['dc', 'critico', ($pre[$e] ?? 'FALTA: ') . mb_strtoupper($n)]; continue; }
            if ($v !== '' && $v < $hoy) $out[] = ['dc', 'critico', 'VENCIDO: ' . mb_strtoupper($n) . ' (venció el ' . self::dmy($v) . ')'];
            elseif ($v !== '' && self::dias($hoy, $v) <= $a) $avisos[] = ['dc', 'aviso', $n . ': vence el ' . self::dmy($v)];
            else $bien++;
        }
        $out = array_merge($out, $avisos);
        if ($bien) $out[] = ['dc', 'bien', $bien === 1 ? 'Documentos: 1 al día' : 'Documentos: ' . $bien . ' al día'];
        return $out;
    }
    /** «Póliza de seguro (ACE)» */
    private static function nombrePoliza(string $t): string {
        // (sin las palabras de su vencimiento: «ACE VENCE 01-02-27» → «ACE»)
        $r = trim((string)preg_replace('/(^| )(VENCE|VENCIMIENTO|VIGENCIA|VIGENTE|HASTA|VENCIDA|VENCIDO)(?= |$)/', ' ', $t));
        $r = trim((string)preg_replace('/^POLIZA( DE)?( SEGURO)?( DE)?( |$)/', '', (string)preg_replace('/\s+/', ' ', $r)));
        return 'Póliza de seguro' . ($r !== '' ? ' (' . $r . ')' : '');
    }
    /**
     * ¿La columna del SUA trae la PÓLIZA DE SEGURO de un extranjero en lugar de su SUA? («ACE VENCE 01-02-27»). Pedido del usuario:
     * «cuando les aparece que es ACE, es porque es extranjero. Entonces, si tienen esa leyenda, debería de estar correcto. Ellos no
     * cuentan con IMSS ni con SUA». Su texto (sin números) nombra una póliza o una aseguradora (POLIZA; no «SEGURO SOCIAL» ni
     * «SEGURO POPULAR»). La caseta usa la MISMA regla (polizaEnSua de accesos.html).
     */
    private static function polizaEnSua(?array $su): bool {
        if (!$su || !in_array($su['e'] ?? '', ['x', 'vencido'], true)) return false;
        $t = (string)($su['t'] ?? '');
        return $t !== '' && preg_match(self::POLIZA, (string)preg_replace('/SEGURO (SOCIAL|POPULAR)/', '', $t)) === 1;
    }
    /** ¿El texto de la póliza en el SUA dice que su fecha es el VENCIMIENTO? («ACE VENCE 01-02-27»; «ACE ALTA 05-01-26» no: es otra fecha) */
    private static function conVencimiento(string $t): bool {
        return preg_match('/(^| )(VENCE|VENCIMIENTO|VIGENCIA|VIGENTE|HASTA)( |$)/', $t) === 1;
    }
    /**
     * La ruta crítica de una persona (sólo si el archivo trae las columnas: 'im' y 'su' en k). critico: no entra. La caseta usa la
     * MISMA regla (estadoRuta de accesos.html).
     */
    private static function estadoRuta(array $q, string $hoy, array $R): array {
        $k = $q['k'] ?? [];
        $hayIm = in_array('im', $k, true); $haySu = in_array('su', $k, true);
        if (!$hayIm && !$haySu) return [];
        $im = $hayIm ? ($q['im'] ?? null) : null; $su = $haySu ? ($q['su'] ?? null) : null;
        $eIm = $im['e'] ?? ''; $eSu = $su['e'] ?? ''; $f = (string)($su['f'] ?? '');
        $aviso = (int)($R['seguro']['avisoDias'] ?? 15);
        // La PRE ALTA (en el IMSS o en el SUA) cuenta como que tiene los dos (respuesta del usuario: entra en verde)
        if ($eIm === 'pa' || $eSu === 'pre') return [['im', 'bien', 'IMSS y SUA en pre alta' . ($f !== '' && $eSu === 'pre' ? ' (del ' . self::dmy($f) . ')' : '')]];
        // Una PÓLIZA DE SEGURO privada en lugar del IMSS y del SUA (la del extranjero: ACE), en la columna del IMSS o en la del SUA
        // («ACE VENCE 01-02-27», aunque el IMSS venga vacío: polizaEnSua): vale mientras no venza (su vencimiento viene en el SUA)
        $poSu = self::polizaEnSua($su);
        if ($eIm === 'p' || $poSu) {
            $nom = self::nombrePoliza($eIm === 'p' ? (string)($im['t'] ?? '') : '');
            if ($poSu && $nom === self::nombrePoliza('')) $nom = self::nombrePoliza((string)($su['t'] ?? ''));   // «Póliza de seguro (ACE)»
            if ($eSu === 'vencido') return [['im', 'critico', 'PÓLIZA DE SEGURO VENCIDA' . ($f !== '' ? ' (' . self::dmy($f) . ')' : '')]];
            // en la columna del SUA de quien tiene póliza va su vencimiento: «CANCELADO» ahí es la póliza cancelada (no entra)
            if ($eSu === 'falta' && preg_match('/CANCELAD/', (string)($su['t'] ?? ''))) return [['im', 'critico', 'PÓLIZA DE SEGURO CANCELADA']];
            $v = in_array($eSu, ['vence', 'fecha'], true) || ($poSu && self::conVencimiento((string)($su['t'] ?? ''))) ? $f : '';
            if ($v === '') return [['im', 'aviso', $nom . ' sin fecha de vencimiento: revisa que esté vigente']];
            if ($v < $hoy) return [['im', 'critico', 'PÓLIZA DE SEGURO VENCIDA (' . self::dmy($v) . ')']];
            if (self::dias($hoy, $v) <= $aviso) return [['im', 'aviso', $nom . ': vence el ' . self::dmy($v)]];
            return [['im', 'bien', $nom . ' vigente hasta ' . self::dmy($v)]];
        }
        $out = []; $bien = [];
        if ($hayIm) {
            // La celda del IMSS VACÍA con el SUA dado de alta (al corriente, una alta o su fecha): el SUA sólo existe con el IMSS, así que
            // lo tiene; falta su número en la base: aviso, entra (pedido del usuario con la base 3_37: «ajusta el sistema para que acepte
            // eso»; 3 personas). «NO», «SIN…» o «CANCELADO» en la celda del IMSS siguen siendo que no lo tiene
            if (!$im && $haySu && in_array($eSu, ['ok', 'alta', 'fecha'], true)) $out[] = ['im', 'aviso', 'IMSS: la base no trae su número (su SUA sí viene)'];
            elseif (!$im || $eIm === 'no') $out[] = ['im', 'critico', 'SIN IMSS'];
            elseif ($eIm === 'x') $out[] = ['im', 'aviso', 'IMSS: «' . ($im['t'] ?? '') . '»'];
        }
        if ($haySu) {
            if (!$su || $eSu === 'falta') $out[] = ['su', 'critico', 'SIN SUA' . ($eSu === 'falta' && ($su['t'] ?? '') !== '' ? ' (' . $su['t'] . ')' : '')];
            elseif ($eSu === 'vencido' || ($eSu === 'vence' && $f < $hoy)) $out[] = ['su', 'critico', 'SUA VENCIDO' . ($f !== '' ? ' (' . self::dmy($f) . ')' : '')];
            elseif ($eSu === 'vence' && self::dias($hoy, $f) <= $aviso) $out[] = ['su', 'aviso', 'SUA: vence el ' . self::dmy($f)];
            elseif ($eSu === 'x') $out[] = ['su', 'aviso', 'SUA: «' . ($su['t'] ?? '') . '»'];
            elseif ($eSu === 'ok') $bien[] = 'al corriente';
            elseif ($eSu === 'alta') $bien[] = 'alta' . ($f !== '' ? ' del ' . self::dmy($f) : '');
            elseif ($eSu === 'fecha') $bien[] = 'del ' . self::dmy($f);
            elseif ($eSu === 'vence') $bien[] = 'vigente hasta ' . self::dmy($f);
        }
        // Lo que está bien, en un solo renglón
        $imBien = $hayIm && $eIm === 's';
        if ($imBien && $bien) $out[] = ['su', 'bien', 'IMSS y SUA: ' . $bien[0]];
        else {
            if ($imBien) $out[] = ['im', 'bien', 'IMSS registrado'];
            if ($bien) $out[] = ['su', 'bien', 'SUA: ' . $bien[0]];
        }
        return $out;
    }
    /** Lo que le impide entrar hoy por la ruta crítica (los textos), o [] (sin la regla o si no le falta nada). (El «ACCESO DENEGADO» de
     *  la base va aparte: denegadoDe.) */
    public static function criticos(array $q, string $hoy, ?array $reglas = null): array {
        return array_values(array_map(fn($e) => $e[2], array_filter(self::estado($q, $hoy, $reglas), fn($e) => $e[1] === 'critico' && $e[0] !== 'dn' && $e[0] !== 'vi')));
    }
    /** El texto de la caseta: «ACCESO DENEGADO: <motivo>» o, sin motivo, «ACCESO DENEGADO (la base no trae el motivo)». */
    public static function textoDenegado(string $motivo): string {
        return $motivo !== '' ? 'ACCESO DENEGADO: ' . $motivo : 'ACCESO DENEGADO (la base no trae el motivo)';
    }
    /**
     * (CDU) El motivo del «ACCESO DENEGADO» de una persona por su clave ('' si la base no trae el motivo), o null si no lo tiene (o sin la
     * regla). Para el servidor: una ENTRADA que llegó de un teléfono que no lo sabía. Vale también para el personal de AVBA.
     */
    public static function denegadoDe(PDO $pdo, string $clave): ?string {
        if (!self::accesoDenegado() || $clave === '') return null;
        $q = self::de($pdo, [$clave])[$clave] ?? null;
        return is_array($q) && isset($q['dn']) ? (string)$q['dn'] : null;
    }
    /** Lo mismo de una persona por su clave (para el servidor: una ENTRADA que llegó de un teléfono que no lo sabía). */
    public static function criticosDe(PDO $pdo, string $clave, ?string $hoy = null): array {
        $docs = class_exists('Planta') && Planta::documental();          // (TMZ) los documentos del control documental
        if ((!self::rutaCritica() && !$docs) || $clave === '') return [];
        $q = self::de($pdo, [$clave])[$clave] ?? null;
        if (!$q) return [];
        // (CDU) el personal de AVBA entra en verde aunque le falte algo (sus documentos, si los tuviera, sí cuentan)
        $ex = self::exentoDe($pdo, $clave) !== '';
        if ($ex && !isset($q['dc']) && !isset($q['db'])) return [];
        // $hoy: el día en que se leyó (una entrada que llega tarde de la cola se revisa con su día, no con el de hoy)
        $l = self::estado($q, $hoy ?? date('Y-m-d', class_exists('ControlAccesos') ? ControlAccesos::ahora() : time()));
        return array_values(array_map(fn($e) => $e[2], array_filter($l, fn($e) => $e[1] === 'critico' && $e[0] !== 'dn' && $e[0] !== 'vi' && (!$ex || $e[0] === 'dc'))));
    }
    /** Un curso hoy: [nombre, grupo, fecha, vigencia (la suya o la calculada), estado vigente | por_vencer | vencido, calculada]. */
    public static function curso(array $c, string $hoy, ?array $reglas = null): array {
        $R = ($reglas ?? self::reglas())['cursos'];
        [$n, $g, $f, $v] = $c + [1 => '', 2 => '', 3 => ''];
        $calc = false;
        if ($v === '' && $f !== '') { $v = self::masMeses($f, $R['meses']); $calc = true; }
        $e = $v === '' ? 'vigente' : ($v < $hoy ? 'vencido' : (self::dias($hoy, $v) <= $R['avisoDias'] ? 'por_vencer' : 'vigente'));
        return [$n, $g, $f, $v, $e, $calc];
    }

    /* ── El color y lo que cambia (la revisión de «Cargar Excel», CDU) ── */

    /**
     * El color que dan los requisitos en la caseta al leer la credencial en una ENTRADA: rojo (la ruta crítica: no entra) | amarillo
     * (algo vencido o que falta) | verde; '' sin requisitos. El personal de una empresa exenta (CDU: AVBA) siempre verde. Sólo los
     * requisitos: un veto, una incidencia o una observación también cambian el color de la caseta.
     */
    public static function color(?array $q, string $hoy, string $empresa = ''): string {
        if (!$q) return '';
        $e = self::estado($q, $hoy);
        if (in_array('dn', array_column($e, 0), true)) return 'rojo';       // (CDU) «ACCESO DENEGADO» en la base: también al personal de AVBA
        if (self::exentaDe($empresa) !== '') return 'verde';
        $n = array_column($e, 1);
        return in_array('critico', $n, true) ? 'rojo' : (in_array('mal', $n, true) ? 'amarillo' : 'verde');
    }
    /** Por qué: los textos de lo que la pone en rojo o en amarillo («SIN IMSS · SIN SUA»), o ''. */
    public static function porQue(?array $q, string $hoy, string $empresa = ''): string {
        if (!$q) return '';
        if (self::exentaDe($empresa) !== '') {
            $dn = array_values(array_filter(self::estado($q, $hoy), fn($e) => $e[0] === 'dn'));
            return $dn ? $dn[0][2] : '';
        }
        $l = array_filter(self::estado($q, $hoy), fn($e) => $e[1] === 'critico' || $e[1] === 'mal');
        return implode(' · ', array_map(fn($e) => $e[2], array_slice(array_values($l), 0, 4)));
    }
    /**
     * ¿Se guardó con la versión anterior de la plataforma? (antes de que el certificado y el antidoping guardaran su celda tal cual,
     * `r`). Sus fechas se leyeron con la regla de antes: parte de lo que cambie en esta carga puede ser por la nueva lectura de fechas
     * y no porque el Excel haya cambiado.
     */
    public static function formatoAnterior(?array $q): bool {
        if (!$q || !self::fechasMesDia()) return false;
        // (también la celda decidida con otra versión de la regla de fechas: VERSION_FECHAS)
        foreach (['me', 'ad'] as $k) if (is_array($q[$k] ?? null) && (!isset($q[$k]['r']) || (int)($q[$k]['rv'] ?? 0) !== self::VERSION_FECHAS)) return true;
        return false;
    }
    /** Cada requisito en palabras, para comparar una carga con la anterior (lo que se ve; no la celda tal cual). */
    private static function enPalabras(array $q, string $hoy): array {
        $R = self::reglas();
        $k = $q['k'] ?? [];
        $d = fn($f) => self::dmy((string)$f);
        $o = [];
        if (in_array('im', $k, true)) {
            $x = $q['im'] ?? null; $e = $x['e'] ?? ''; $t = (string)($x['t'] ?? '');
            $o['IMSS'] = !$x ? '(vacío)' : ($e === 's' ? 'lo tiene' : ($e === 'pa' ? 'pre alta' : ($e === 'p' ? 'póliza de seguro' . ($t !== '' ? ' (' . $t . ')' : '')
                       : ($e === 'no' ? 'no lo tiene' . ($t !== '' ? ' («' . $t . '»)' : '') : '«' . $t . '»'))));
        }
        if (in_array('su', $k, true)) {
            $x = $q['su'] ?? null; $e = $x['e'] ?? ''; $t = (string)($x['t'] ?? ''); $f = (string)($x['f'] ?? '');
            $o['SUA'] = !$x ? '(vacío)' : ($e === 'ok' ? 'al corriente' : ($e === 'alta' ? 'alta' . ($f !== '' ? ' del ' . $d($f) : '')
                      : ($e === 'fecha' ? 'del ' . $d($f) : ($e === 'vence' ? 'vence el ' . $d($f) : ($e === 'pre' ? 'pre alta' . ($f !== '' ? ' del ' . $d($f) : '')
                      : ($e === 'falta' ? 'falta' . ($t !== '' ? ' («' . $t . '»)' : '') : ($e === 'vencido' ? 'vencido' . ($t !== '' ? ' («' . $t . '»)' : '') : '«' . $t . '»')))))));
        }
        if (in_array('in', $k, true)) {
            $i = $q['in'] ?? null;
            if (!$i) $o['Inducción'] = '(vacía)';
            else {
                $c = self::calificacion($i, $R);
                [$v, $vx] = self::vigenciaInduccion($i, $R);
                $sinFechas = empty($i['f']) && empty($i['v']);
                if (!empty($R['calificacionEstricta']) && $sinFechas && $c !== '' && stripos($c, 'APROB') === false && !preg_match('/VENCID/i', $c) && !self::negativo($c, true))
                    $txt = 'sin inducción («' . $c . '»)';
                elseif ($c !== '' && (stripos($c, 'APROB') === false || self::negativo($c, true))) $txt = 'no aprobada («' . $c . '»)';
                elseif ($v === '') $txt = 'aprobada, sin fecha';
                else $txt = ($v < $hoy ? 'vencida el ' : 'vigente hasta ') . $d($v) . ($vx !== '' ? ' (el Excel dice ' . $d($vx) . ')' : '');
                $o['Inducción'] = $txt . (isset($i['f']) ? ' (del ' . $d($i['f']) . ')' : '');
            }
        }
        foreach (['me' => 'Certificado médico', 'ad' => 'Antidoping'] as $kk => $t) {
            if (!in_array($kk, $k, true)) continue;
            $x = $q[$kk] ?? null;
            $o[$t] = !$x ? '(vacío)' : (isset($x['t']) ? ($x['t'] === self::NO_APLICA ? 'no aplica' : '«' . $x['t'] . '»')
                   : (!empty($x['ve']) ? 'vence el ' . $d($x['f']) . ' (la fecha del Excel es su vencimiento)'
                   : 'del ' . $d($x['f']) . (!empty($x['fx']) ? ' (el Excel dice ' . $d($x['fx']) . ')' : (!empty($x['ed']) ? ' (el Excel dice «' . $x['ed'] . '»)' : ''))
                     . (!empty($x['fu']) ? ' (posterior a cuando se guardó el Excel: revisa)' : '')));
        }
        if (($q['sa'] ?? '') !== '') $o['Sanción'] = (string)$q['sa'];
        if (isset($q['dn']) && !empty($R['accesoDenegado'])) $o['Acceso denegado'] = $q['dn'] !== '' ? '«' . $q['dn'] . '»' : 'sí, sin el motivo';
        if (($q['ct'] ?? '') !== '') $o['Condiciones de trabajo'] = (string)$q['ct'];
        if (($q['hs'] ?? '') !== '') $o['Examen HSE'] = (string)$q['hs'];
        foreach ($q['cu'] ?? [] as $c) {
            $e = self::curso($c, $hoy, $R);
            $o['Curso ' . $e[0] . ($e[1] !== '' ? ' (' . $e[1] . ')' : '')] = $e[3] === '' ? 'sin fechas' : ($e[4] === 'vencido' ? 'vencido el ' : 'vigente hasta ') . $d($e[3]);
        }
        if (!empty($q['nv'])) $o['En la base de ingreso'] = 'ya no venía (desde el ' . $d($q['nv']) . ')';
        return $o;
    }
    /**
     * Lo que cambia de los requisitos de una persona entre lo guardado y lo que trae el archivo, en palabras («SUA: (vacío) → alta del
     * 02/12/2026», «Inducción: (vacía) → vigente hasta 03/06/2027 (del 04/12/2026)»). [] si en lo que se ve no cambia nada (p. ej. sólo
     * se guarda la celda tal cual). Con muchos cursos que cambian, uno solo: «Cursos: 3 cambian».
     */
    public static function cambios(?array $antes, array $ahora, string $hoy): array {
        $a = $antes ? self::enPalabras($antes, $hoy) : [];
        $b = self::enPalabras($ahora, $hoy);
        // El mismo curso con su nombre guardado más corto (una versión anterior lo cortaba distinto: «…SERVICIOS DE CAMP» y «…SERVICIOS
        // DE CAMPO»): es el mismo si uno empieza con el otro; se compara con el nombre de ahora
        foreach (array_keys($a) as $ka) {
            if (strpos($ka, 'Curso ') !== 0 || isset($b[$ka])) continue;
            $base = (string)preg_replace('/ \([^()]*\)$/', '', $ka);
            foreach (array_keys($b) as $kb) {
                if (strpos($kb, 'Curso ') !== 0 || isset($a[$kb])) continue;
                $bb = (string)preg_replace('/ \([^()]*\)$/', '', $kb);
                if (strlen($base) >= 20 && strlen($bb) >= 20 && (strpos($bb, $base) === 0 || strpos($base, $bb) === 0)) { $a[$kb] = $a[$ka]; unset($a[$ka]); break; }
            }
        }
        $out = []; $cursos = [];
        foreach (array_unique(array_merge(array_keys($a), array_keys($b))) as $k) {
            $va = $a[$k] ?? null; $vb = $b[$k] ?? null;
            if ($va === $vb) continue;
            if ($k === 'En la base de ingreso') { $out[] = $vb === null ? 'Vuelve a venir en la base de ingreso' : 'Ya no viene en la base de ingreso'; continue; }
            $sin = fn(bool $antes) => strpos($k, 'Curso ') === 0 ? ($antes ? '(no lo tenía)' : '(ya no viene)')
                 : (in_array($k, ['Sanción', 'Condiciones de trabajo'], true) ? '(ninguna)' : ($k === 'Acceso denegado' ? '(no)' : '(sin dato)'));
            $txt = $k . ': ' . ($va ?? $sin(true)) . ' → ' . ($vb ?? $sin(false));
            if (strpos($k, 'Curso ') === 0) $cursos[] = $txt; else $out[] = $txt;
        }
        if (count($cursos) > 3) $out[] = 'Cursos: ' . count($cursos) . ' cambian (antes ' . count($antes['cu'] ?? []) . ', ahora ' . count($ahora['cu'] ?? []) . ')';
        else $out = array_merge($out, $cursos);
        return $out;
    }

    /* ── Guardar y leer ── */
    public static function huella(array $q): string { return sha1(json_encode($q, JSON_UNESCAPED_UNICODE)); }

    /** Guarda los requisitos de varias personas [clave => [codigo, q]] (sólo los que cambiaron); regresa cuántos cambiaron. */
    public static function guardar(PDO $pdo, array $porClave, string $quien): int {
        if (!$porClave) return 0;
        self::asegurar($pdo);
        $antes = [];
        foreach (array_chunk(array_map('strval', array_keys($porClave)), 500) as $parte) {
            $st = $pdo->prepare("SELECT clave, huella FROM personal_requisitos WHERE clave IN (" . implode(',', array_fill(0, count($parte), '?')) . ")");
            $st->execute($parte);
            foreach ($st->fetchAll(PDO::FETCH_KEY_PAIR) as $c => $h) $antes[(string)$c] = (string)$h;
        }
        $ins = $pdo->prepare("INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado, actualizado_por) VALUES (?, ?, ?, ?, NOW(), ?)
                              ON DUPLICATE KEY UPDATE codigo = VALUES(codigo), datos = VALUES(datos), huella = VALUES(huella), actualizado = NOW(),
                                actualizado_por = VALUES(actualizado_por)");
        $n = 0;
        foreach ($porClave as $c => [$codigo, $q]) {
            $h = self::huella($q);
            if (($antes[(string)$c] ?? '') === $h) continue;
            $ins->execute([(string)$c, (string)$codigo, json_encode($q, JSON_UNESCAPED_UNICODE), $h, mb_substr($quien, 0, 150)]);
            $n++;
        }
        return $n;
    }
    /** ¿Cambiarían? Cuántas de esas personas traen requisitos distintos a los guardados (para la revisión de la carga). */
    public static function cuantosCambian(PDO $pdo, array $porClave): int {
        if (!$porClave) return 0;
        self::asegurar($pdo);
        $antes = [];
        foreach (array_chunk(array_map('strval', array_keys($porClave)), 500) as $parte) {
            $st = $pdo->prepare("SELECT clave, huella FROM personal_requisitos WHERE clave IN (" . implode(',', array_fill(0, count($parte), '?')) . ")");
            $st->execute($parte);
            foreach ($st->fetchAll(PDO::FETCH_KEY_PAIR) as $c => $h) $antes[(string)$c] = (string)$h;
        }
        $n = 0;
        foreach ($porClave as $c => [, $q]) if (($antes[(string)$c] ?? '') !== self::huella($q)) $n++;
        return $n;
    }
    /** Los requisitos guardados: clave → q (de todas o de esas claves). */
    public static function de(PDO $pdo, ?array $claves = null): array {
        try {
            self::asegurar($pdo);
            if ($claves !== null) {
                if (!$claves) return [];
                $st = $pdo->prepare("SELECT clave, datos FROM personal_requisitos WHERE clave IN (" . implode(',', array_fill(0, count($claves), '?')) . ")");
                $st->execute(array_map('strval', array_values($claves)));
            } else $st = $pdo->query("SELECT clave, datos FROM personal_requisitos");
            $out = [];
            foreach ($st->fetchAll(PDO::FETCH_KEY_PAIR) as $c => $d) { $q = json_decode((string)$d, true); if (is_array($q)) $out[(string)$c] = $q; }
            // (ATC) EN PAUSA (limiteImss en false): la fecha límite que ya estuviera guardada no se usa, ni se borra; quien sólo tenía eso
            // queda como quien no trae nada (cuidado 54)
            if (!self::limiteImss()) foreach ($out as $c => $q) if (isset($q['vi'])) {
                unset($out[$c]['vi']);
                if (empty($q['k']) && !array_diff(array_keys($out[$c]), ['k'])) unset($out[$c]);
            }
            return $out;
        } catch (\Throwable $e) { return []; }
    }

    /**
     * Lo que dice la revisión de una carga: cuántos traen cada cosa y cómo están hoy. $empresas (opcional): la empresa de cada
     * persona, en el mismo orden que $qs; el personal de una empresa exenta (CDU: AVBA) no cuenta entre quienes NO podrán entrar
     * ni entre los que entran con aviso: `exentos` (cuántos son) y `ruta_exentos` (cuántos de ellos no tienen su ruta crítica).
     */
    public static function resumen(array $qs, string $hoy, array $empresas = []): array {
        $r = ['personas' => count($qs), 'cursos' => 0, 'induccion_vigente' => 0, 'sin_induccion' => 0, 'induccion_vencida' => 0,
              'medico_vencido' => 0, 'sin_medico' => 0, 'medico_denegado' => 0, 'antidoping_vencido' => 0, 'sin_antidoping' => 0,
              'antidoping_denegado' => 0, 'medico_no_aplica' => 0, 'antidoping_no_aplica' => 0, 'con_sancion' => 0, 'fechas_mes_dia' => 0,
              // (CDU) fechas de salud posteriores al día en que se guardó el Excel (la caseta avisa «revisa»); de la versión 2 de las
              // fechas: las que son su vencimiento (`ve`) y las del año mal escrito (`fx`); las que traían un error de dedo (`ed`:
              // «31/1072026», sinErrorDeDedo)
              'fechas_futuras' => 0, 'fechas_vencimiento' => 0, 'fechas_anio' => 0, 'fechas_dedo' => 0,
              // (CDU, regla induccion.maxMeses) inducciones con una vigencia de más de maxMeses en el Excel: se tomó la fecha más maxMeses
              // menos un día (vigenciaInduccion); induccion_max: maxMeses, para el texto
              'induccion_recortada' => 0, 'induccion_max' => (int)self::reglas()['induccion']['maxMeses'],
              // la ruta crítica (CDU): con_ruta, cuántos traen el IMSS o el SUA; ruta_critica, cuántos NO podrán entrar
              'con_ruta' => 0, 'ruta_critica' => 0, 'sin_imss' => 0, 'sin_sua' => 0, 'sua_vencido' => 0, 'poliza_vencida' => 0,
              'pre_alta' => 0, 'con_poliza' => 0, 'ruta_revisar' => 0,
              // las empresas exentas (CDU: AVBA): su personal entra en verde aunque le falte algo
              'exentas' => self::reglas()['exentas'], 'exentos' => 0, 'ruta_exentos' => 0,
              // (CDU) marcados «no viene en la última base de ingreso» (nv)
              'no_viene' => 0,
              // (CDU) con condiciones de trabajo u observaciones (ct) y hasta 3 de ellas, para el texto de la revisión
              'condiciones' => 0, 'condiciones_ej' => [],
              // (CDU) con «ACCESO DENEGADO» en la base (dn; también el personal de AVBA): cuántos, cuántos sin el motivo y hasta 3 motivos
              'denegados' => 0, 'denegados_sin_motivo' => 0, 'denegados_ej' => []];
        $conDn = self::accesoDenegado();
        $emps = array_values($empresas);
        foreach (array_values($qs) as $i => $q) {
            $ex = self::exentaDe((string)($emps[$i] ?? '')) !== '';
            if ($ex) $r['exentos']++;
            $r['cursos'] += count($q['cu'] ?? []);
            if (!empty($q['nv'])) $r['no_viene']++;
            if (($q['ct'] ?? '') !== '') {
                $r['condiciones']++;
                if (count($r['condiciones_ej']) < 3 && !in_array($q['ct'], $r['condiciones_ej'], true)) $r['condiciones_ej'][] = mb_substr((string)$q['ct'], 0, 80);
            }
            if ($conDn && isset($q['dn'])) {
                $r['denegados']++;
                if ((string)$q['dn'] === '') $r['denegados_sin_motivo']++;
                elseif (count($r['denegados_ej']) < 3 && !in_array($q['dn'], $r['denegados_ej'], true)) $r['denegados_ej'][] = mb_substr((string)$q['dn'], 0, 80);
            }
            foreach (['me', 'ad'] as $kk) {
                if (!empty($q[$kk]['md'])) $r['fechas_mes_dia']++;
                if (!empty($q[$kk]['fu'])) $r['fechas_futuras']++;
                if (!empty($q[$kk]['ve'])) $r['fechas_vencimiento']++;
                if (!empty($q[$kk]['fx'])) $r['fechas_anio']++;
                if (!empty($q[$kk]['ed'])) $r['fechas_dedo']++;
            }
            if (is_array($q['in'] ?? null) && self::vigenciaInduccion($q['in'], self::reglas())[1] !== '') $r['induccion_recortada']++;
            foreach (['me' => 'medico_no_aplica', 'ad' => 'antidoping_no_aplica'] as $kk => $nom) if (($q[$kk]['t'] ?? '') === self::NO_APLICA) $r[$nom]++;
            $critico = false; $revisar = false;
            foreach (self::estado($q, $hoy) as [$k, $nivel, $t]) {
                if ($k === 'im' || $k === 'su') {
                    if ($nivel === 'critico') {
                        $critico = true;
                        if (!$ex) $r[strpos($t, 'PÓLIZA') === 0 ? 'poliza_vencida' : (strpos($t, 'SUA VENCIDO') === 0 ? 'sua_vencido' : ($k === 'im' ? 'sin_imss' : 'sin_sua'))]++;
                    } elseif ($nivel === 'aviso' && !$ex) $revisar = true;
                }
                elseif ($k === 'in') { if ($nivel === 'mal' && strpos($t, 'SIN') === 0) $r['sin_induccion']++; elseif ($nivel === 'mal') $r['induccion_vencida']++; else $r['induccion_vigente']++; }
                elseif ($k === 'me' && $nivel === 'mal') $r[strpos($t, 'SIN') === 0 ? 'sin_medico' : (self::negativo($q['me']['t'] ?? '') ? 'medico_denegado' : 'medico_vencido')]++;
                elseif ($k === 'ad' && $nivel === 'mal') $r[strpos($t, 'SIN') === 0 ? 'sin_antidoping' : (self::negativo($q['ad']['t'] ?? '') ? 'antidoping_denegado' : 'antidoping_vencido')]++;
                elseif ($k === 'sa') $r['con_sancion']++;
            }
            if (self::rutaCritica() && array_intersect(['im', 'su'], $q['k'] ?? [])) {
                $r['con_ruta']++;
                if ($critico) $r[$ex ? 'ruta_exentos' : 'ruta_critica']++;
                if ($revisar) $r['ruta_revisar']++;
                if (($q['im']['e'] ?? '') === 'pa' || ($q['su']['e'] ?? '') === 'pre') $r['pre_alta']++;
                elseif (($q['im']['e'] ?? '') === 'p' || self::polizaEnSua($q['su'] ?? null)) $r['con_poliza']++;
            }
        }
        return $r;
    }

    /**
     * Para «Buscar persona»: sus requisitos de hoy y sus cursos (vigentes primero). null si no tiene. `exenta`: la empresa exenta de
     * la persona (CDU: «AVBA»; entra en verde aunque le falte algo) o ''.
     */
    public static function dePersona(PDO $pdo, string $clave): ?array {
        $q = self::de($pdo, [$clave])[$clave] ?? null;
        if (!$q) return null;
        $hoy = date('Y-m-d', class_exists('ControlAccesos') ? ControlAccesos::ahora() : time());
        $cursos = array_map(fn($c) => self::curso($c, $hoy), $q['cu'] ?? []);
        $orden = ['vigente' => 0, 'por_vencer' => 1, 'vencido' => 2];
        usort($cursos, fn($a, $b) => [$orden[$a[4]], $a[0]] <=> [$orden[$b[4]], $b[0]]);
        return ['q' => self::paraTelefono($q), 'estado' => self::estado($q, $hoy), 'cursos' => $cursos, 'examen_hse' => $q['hs'] ?? '', 'exenta' => self::exentoDe($pdo, $clave)];
    }
}
