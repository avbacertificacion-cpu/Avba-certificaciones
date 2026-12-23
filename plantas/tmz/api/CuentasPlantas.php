<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — LO QUE UNE A LAS PLANTAS: una misma cuenta que ve varias

   ESTE ARCHIVO ES EL MISMO EN TODAS LAS PLANTAS (conexion/iguales.txt; el contrato, conexion/LEEME.md): se cambia en una y se copia a las
   demás con herramientas/conexion.mjs. Lo propio de una planta va en otro lado.

   Pedidos del usuario: «desde un perfil del cliente… que con una misma cuenta pueda revisar ATC y CDU… habilitar algunas casillas y decir
   qué plantas puede ver» y «necesito que dividas los 3 proyectos… Lo que vamos a seguir manejando igual es la interconexión con algunas
   cuentas de usuario, que son los clientes, quienes sí tengan permitido ver todas las plantas al mismo tiempo, y administradores, que
   también pueden ir brincando de una planta a otra, tal vez utilizando el mismo usuario y la misma contraseña».

   Cada planta es un proyecto con su base y sus cuentas. La cuenta se crea en UNA planta (su casa: ahí se cambia su contraseña, su perfil
   o se desactiva) y en Cuentas se marca qué otras plantas ve. Cada planta escribe sólo en SU base: de las otras sólo LEE sus cuentas
   (usuarios, login_intentos y cuentas_plantas). Cuando la cuenta entra a la otra planta (con su mismo usuario y contraseña), esa planta le
   pregunta a la casa si la contraseña es la suya, si sigue activa y si puede verla; si sí, se hace ahí una COPIA (su «espejo»: el mismo
   usuario, la huella de su contraseña, su perfil y su nombre) y le abre sesión. El espejo nunca decide solo: al entrar y cada tanto (con
   sesión) se vuelve a preguntar a la casa; si ya no puede ver esta planta, se desactivó, o cambió su contraseña o su perfil, se cierran
   sus sesiones de aquí. Si la casa no contesta, sigue con lo último que se supo (pero nada delicado: confirmaAhora).

   Quién puede qué:
     · el cliente, el personal de AVBA y el administrador de accesos de la planta: la planta donde se creó y las que se le marquen, una por una;
     · Administración AVBA: sólo si su cuenta vive en ATC (CASA_ADMIN; una cuenta de Administración de otra planta es sólo de ésa); puede ver
       «todas», también las plantas que se agreguen después;
     · nadie da una planta que no ve, ni le cambia la contraseña a una cuenta que ve plantas que él no ve (con ella entraría ahí). A una de
       Administración no le cambia nada: así, quien le quita una planta siempre la ve, y ninguna planta se queda sin Administración.

   Tabla cuentas_plantas (en cada planta; nace completa: el hosting no deja agregarle columnas):
     · la cuenta de AQUÍ que ve otras plantas: origen '' y plantas «cdu,tmz» (las claves) o «todas»;
     · el espejo de una cuenta de otra planta: origen «atc» (su casa), origen_id (su id allá), plantas (las que ve, según su casa: así se
       arman los botones sin preguntar) y revisado (la última vez que se le preguntó a su casa).
   ══════════════════════════════════════════════════════════════ */
final class CuentasPlantas {
    /** Los perfiles que pueden ver varias plantas con la misma cuenta (en cada una hacen lo mismo que en la suya, con las reglas de ésa). */
    public const ROLES = ['CLIENTE', 'AVBA', 'PLANTA', 'ADMIN'];
    /** Cada cuánto (con sesión abierta) el espejo le pregunta a su casa si todo sigue igual; Administración AVBA, cada minuto. */
    public const REVISAR_MIN = 10;
    public const REVISAR_ADMIN_SEG = 60;
    /** La planta donde viven las cuentas de Administración AVBA que ven varias, y la marca de «todas, también las que se agreguen después». */
    public const CASA_ADMIN = 'atc';
    public const TODAS = 'todas';

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        try {
            $pdo->exec(
                "CREATE TABLE IF NOT EXISTS cuentas_plantas (
                   usuario_id  INT          NOT NULL PRIMARY KEY,
                   plantas     VARCHAR(120) NOT NULL DEFAULT '',
                   origen      VARCHAR(20)  NOT NULL DEFAULT '',
                   origen_id   INT          NULL,
                   revisado    DATETIME     NULL,
                   actualizado DATETIME     NOT NULL,
                   por         VARCHAR(60)  NOT NULL DEFAULT ''
                 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
            );
        } catch (\Throwable $e) { error_log('[cuentas_plantas] ' . $e->getMessage()); }
        $hecho[$k] = true;
    }

    /* ── Las plantas instaladas junto a ésta ────────────────────────────── */

    /** La clave de ESTA planta como se escribe en la tabla: «atc» | «cdu». */
    public static function aqui(): string { return Planta::clave() !== '' ? Planta::clave() : 'atc'; }

    /**
     * Las otras plantas del mismo hosting: clave => {clave, nombre, carpeta, config}, ATC primero. Se descubren solas (agregar una planta no
     * obliga a tocar las demás): cada carpeta hermana «controlaccesos» o «controlaccesos-<clave>» con su config.php y, salvo ATC, con SU
     * archivo de reglas (api/plantas/<clave>.json, de donde sale su nombre). Una copia guardada en otra carpeta no cuenta.
     */
    private static function instaladas(): array {
        static $r = null;
        if ($r !== null) return $r;
        $r = [];
        $raiz = dirname(__DIR__, 2);
        $mio = realpath(dirname(__DIR__) . '/config/config.php') ?: '';
        foreach (@scandir($raiz) ?: [] as $carpeta) {
            if (!preg_match('/^controlaccesos(?:-([a-z0-9]{1,20}))?$/', $carpeta, $m)) continue;
            $clave = $m[1] ?? 'atc';
            if ($clave === self::aqui() || $clave === self::TODAS || $carpeta === 'controlaccesos-atc') continue;
            $config = "$raiz/$carpeta/config/config.php";
            if (!is_file($config) || realpath($config) === $mio) continue;
            $nombre = 'ATC';
            if ($clave !== 'atc') {
                $j = json_decode((string)@file_get_contents("$raiz/$carpeta/api/plantas/$clave.json"), true);
                $nombre = is_array($j) ? trim((string)($j['nombre'] ?? '')) : '';
                if ($nombre === '') continue;
            }
            $r[$clave] = ['clave' => $clave, 'nombre' => mb_substr($nombre, 0, 40), 'carpeta' => $carpeta, 'config' => $config];
        }
        uksort($r, fn($a, $b) => ($b === 'atc') <=> ($a === 'atc') ?: strcmp((string)$a, (string)$b));
        return $r;
    }
    /** [{clave «atc» | «cdu», nombre}] de las otras plantas instaladas. Sin ellas, nada de esto sale. */
    public static function otras(): array {
        return array_values(array_map(fn($o) => ['clave' => $o['clave'], 'nombre' => $o['nombre']], self::instaladas()));
    }
    /** «ATC», «CDU». */
    public static function nombreDe(string $clave): string {
        if ($clave === self::aqui()) return Planta::nombre();
        return self::instaladas()[$clave]['nombre'] ?? strtoupper($clave);
    }

    /** La conexión a la base de otra planta (sus datos, de su config.php: se lee sin ejecutarlo), o null si no se puede. Sólo para leer sus cuentas. */
    private static function conexionDe(string $clave): ?PDO {
        static $cache = [];
        if (array_key_exists($clave, $cache)) return $cache[$clave];
        $o = self::instaladas()[$clave] ?? null;
        $d = $o ? Planta::definesDe($o['config']) : [];
        $host = (string)($d['DB_HOST'] ?? ''); $base = (string)($d['DB_NAME'] ?? '');
        if (!preg_match('/^[A-Za-z0-9_.-]{1,100}$/', $host) || !preg_match('/^[A-Za-z0-9_]{1,64}$/', $base)) return $cache[$clave] = null;
        // Nunca la base de esta misma planta (una copia mal configurada)
        if (defined('DB_NAME') && strcasecmp($base, (string)DB_NAME) === 0) return $cache[$clave] = null;
        // Con la hora de ESA planta (la de su config.php): sus fechas («en espera hasta…») están en la suya
        try { $hora = (new DateTime('now', new DateTimeZone((string)($d['ZONA_HORARIA'] ?? ''))))->format('P'); } catch (\Throwable $e) { $hora = date('P'); }
        for ($n = 0; ; $n++) {
            try {
                return $cache[$clave] = new PDO('mysql:host=' . $host . ';dbname=' . $base . ';charset=utf8mb4', (string)($d['DB_USER'] ?? ''), (string)($d['DB_PASS'] ?? ''),
                    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false, PDO::ATTR_TIMEOUT => 3,
                     PDO::MYSQL_ATTR_INIT_COMMAND => "SET time_zone = '$hora'"]);
            } catch (\Throwable $e) {
                // El hosting rechaza por un instante cuando van muchas conexiones en ese segundo (api/helpers.php, Database): una vez más
                if ($n === 0 && preg_match('/\[2002\] Operation not permitted|\[(?:1040|1203|1226)\]/', $e->getMessage())) { usleep(random_int(400, 1000) * 1000); continue; }
                error_log('[cuentas_plantas] no se pudo abrir la base de la planta ' . $o['nombre'] . ': ' . $e->getMessage());
                return $cache[$clave] = null;
            }
        }
    }

    private static function lista(string $s): array {
        $r = array_values(array_unique(array_filter(array_map('trim', explode(',', strtolower($s))), fn($x) => preg_match('/^[a-z0-9]{1,20}$/', $x))));
        sort($r);
        return $r;
    }
    private static function ahora(): string { return date('Y-m-d H:i:s'); }
    /** ¿Con esa lista de plantas (de una cuenta con ese perfil, que vive en $casa) se ve la planta $clave? */
    private static function ve(array $plantas, string $clave, string $rol, string $casa): bool {
        if (!in_array($rol, self::ROLES, true) || ($rol === 'ADMIN' && $casa !== self::CASA_ADMIN)) return false;
        return in_array($clave, $plantas, true) || ($rol === 'ADMIN' && in_array(self::TODAS, $plantas, true));
    }

    /* ── La cuenta de AQUÍ que ve otras plantas ─────────────────────────── */

    /** Las otras plantas que ve una cuenta de aquí (claves, o «todas»), [] si ninguna o si es el espejo de otra planta. */
    public static function plantasDe(PDO $pdo, int $id): array {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT plantas FROM cuentas_plantas WHERE usuario_id = ? AND origen = ''");
        $st->execute([$id]);
        return self::lista((string)($st->fetchColumn() ?: ''));
    }
    /** id → plantas de todas las cuentas de aquí que ven otras plantas (Cuentas). */
    public static function todasDeAqui(PDO $pdo): array {
        self::asegurar($pdo);
        $r = [];
        foreach ($pdo->query("SELECT usuario_id, plantas FROM cuentas_plantas WHERE origen = '' AND plantas <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $r[(int)$f['usuario_id']] = self::lista((string)$f['plantas']);
        }
        return $r;
    }
    /** ¿Quien administra las cuentas (Administración AVBA) ve todas las plantas, también las que se agreguen después? */
    public static function veTodas(PDO $pdo, array $yo): bool {
        if (($yo['rol'] ?? '') !== 'ADMIN') return false;
        $esp = self::espejoDe($pdo, (int)($yo['id'] ?? 0));
        return $esp ? $esp['origen'] === self::CASA_ADMIN && in_array(self::TODAS, $esp['plantas'], true)
                    : self::aqui() === self::CASA_ADMIN && in_array(self::TODAS, self::plantasDe($pdo, (int)($yo['id'] ?? 0)), true);
    }
    /** De esas plantas, las que NO ve quien está cambiando la cuenta: no las puede dar ni cambiar la contraseña con la que se entra ahí. */
    public static function fueraDeAlcance(PDO $pdo, array $yo, array $plantas): array {
        if (!$plantas || self::veTodas($pdo, $yo)) return [];      // quien ve todas, también las que hoy no están instaladas (una que se retiró)
        return array_values(array_diff($plantas, array_column(self::deSesion($pdo, $yo), 'clave')));
    }

    /**
     * Revisa las plantas que se quieren para una cuenta de aquí (crear o editar en Cuentas): su perfil, que quien la cambia las vea, que
     * estén instaladas y que en ninguna haya OTRA cuenta con ese usuario. Sólo se pregunta por las que no veía ($antes): quitar plantas o
     * cambiar otra cosa nunca depende de otra base. Regresa [claves, error|null, codigo]: con el código UNIR, lo único que estorba es que en
     * esa planta ya hay una cuenta de Administración con ese usuario; si es la misma persona ($unir), se unen al entrar (unirSiToca).
     */
    public static function revisar(PDO $pdo, array $yo, string $usuario, string $rol, $plantas, array $antes = [], bool $unir = false): array {
        $quiere = is_array($plantas) ? self::lista(implode(',', array_map('strval', $plantas))) : [];
        $quiere = array_values(array_diff($quiere, [self::aqui()]));
        if (!$quiere) return [[], null, ''];
        $mal = fn(string $m, string $codigo = '') => [[], $m, $codigo];
        if (!in_array($rol, self::ROLES, true)) return $mal('Sólo el cliente, el personal de AVBA, el administrador de accesos de la planta y Administración AVBA ven varias plantas con la misma cuenta (los demás perfiles son de su planta).');
        if ($rol === 'ADMIN' && self::aqui() !== self::CASA_ADMIN) return $mal('Una cuenta de Administración AVBA que ve varias plantas se crea en la planta ' . self::nombreDe(self::CASA_ADMIN) . ': las de aquí son sólo de esta planta.');
        if (in_array(self::TODAS, $quiere, true)) {
            if ($rol !== 'ADMIN') return $mal('«Todas las plantas» es sólo para Administración AVBA: a las demás cuentas se les marca cada planta.');
            $quiere = [self::TODAS];
        }
        $nuevas = in_array(self::TODAS, $antes, true) ? [] : array_values(array_diff($quiere, $antes));
        foreach ($nuevas as $c) if ($c !== self::TODAS && !isset(self::instaladas()[$c])) return $mal('La planta ' . strtoupper((string)$c) . ' no está instalada.');
        if ($fuera = self::fueraDeAlcance($pdo, $yo, $nuevas)) {
            return $mal('Tu cuenta no ve ' . self::textoPlantas($fuera) . ', así que no puede ' . (count($fuera) > 1 ? 'darlas' : 'darla') . ': eso lo hace una cuenta de Administración AVBA que también ' . (count($fuera) > 1 ? 'las' : 'la') . ' vea.');
        }
        $unen = [];
        foreach ($nuevas === [self::TODAS] ? array_keys(self::instaladas()) : $nuevas as $c) {
            $n = self::nombreDe($c = (string)$c);
            $otra = self::cuentaEn($c, $usuario);
            if ($otra === null) return $mal("No se pudo revisar la planta {$n} (su base no respondió): inténtalo en un momento.");
            if (!$otra || (string)$otra['origen'] === self::aqui()) continue;
            if ($rol === 'ADMIN' && $otra['rol'] === 'ADMIN' && (string)$otra['origen'] === '') { $unen[] = $n; continue; }
            return $mal("En la planta {$n} ya hay otra cuenta «{$usuario}» (de esa planta), así que ésta no puede verla con el mismo usuario. Crea aquí una cuenta con otro usuario y márcale la planta {$n}.");
        }
        if ($unen && !$unir) {
            return $mal('En la planta ' . implode(' y ', $unen) . " ya hay una cuenta de Administración «{$usuario}». Si es la misma persona, se unen: entrará a todas con la contraseña de aquí, y la que tenía allá deja de servir la primera vez que entre con ésta. Si es otra persona, usa otro usuario.", 'UNIR');
        }
        if (strlen(implode(',', $quiere)) > 120) return $mal('Son demasiadas plantas para una cuenta: avisa a AVBA.');
        return [$quiere, null, ''];
    }
    /** La cuenta con ese usuario en otra planta: {id, rol, origen} ('' si es de esa planta), [] si no hay o null si esa planta no contestó. */
    private static function cuentaEn(string $clave, string $usuario): ?array {
        $pdo = self::conexionDe($clave);
        if (!$pdo) return null;
        foreach (["SELECT u.id, u.rol, IFNULL(c.origen, '') AS origen FROM usuarios u LEFT JOIN cuentas_plantas c ON c.usuario_id = u.id WHERE u.usuario = ?",
                  "SELECT id, rol, '' AS origen FROM usuarios WHERE usuario = ?"] as $sql) {      // una planta que todavía no tiene la tabla: todas sus cuentas son suyas
            try {
                $st = $pdo->prepare($sql);
                $st->execute([$usuario]);
                return $st->fetch(PDO::FETCH_ASSOC) ?: [];
            } catch (\Throwable $e) {}
        }
        return null;
    }

    /** Guarda las otras plantas que ve una cuenta de aquí ([] las quita). */
    public static function guardar(PDO $pdo, int $id, array $plantas, string $por): void {
        self::asegurar($pdo);
        if (!$plantas) { $pdo->prepare("DELETE FROM cuentas_plantas WHERE usuario_id = ? AND origen = ''")->execute([$id]); return; }
        $pdo->prepare("INSERT INTO cuentas_plantas (usuario_id, plantas, origen, actualizado, por) VALUES (?, ?, '', ?, ?)
                       ON DUPLICATE KEY UPDATE plantas = VALUES(plantas), actualizado = VALUES(actualizado), por = VALUES(por)")
            ->execute([$id, implode(',', $plantas), self::ahora(), mb_substr($por, 0, 60)]);
    }
    public static function textoPlantas(array $plantas): string {
        if (in_array(self::TODAS, $plantas, true)) return 'todas las plantas, también las que se agreguen después';
        $n = array_map(fn($c) => self::nombreDe((string)$c), array_values($plantas));
        if (count($n) === 1) return 'la planta ' . $n[0];
        $ultima = array_pop($n);
        return 'las plantas ' . implode(', ', $n) . ' y ' . $ultima;          // «las plantas CDU, TRES y CUATRO»
    }

    /* ── El espejo de una cuenta de otra planta ─────────────────────────── */

    /** ¿Esta cuenta de aquí es el espejo de una de otra planta? {origen, origen_id, plantas, revisado} o null. (Si la base falla, falla: decir
     *  «no es un espejo» dejaría entrar a una cuenta que su casa ya desactivó.) */
    public static function espejoDe(PDO $pdo, int $id): ?array {
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT origen, origen_id, plantas, revisado FROM cuentas_plantas WHERE usuario_id = ? AND origen <> ''");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        return $f ? ['origen' => (string)$f['origen'], 'origen_id' => (int)$f['origen_id'], 'plantas' => self::lista((string)$f['plantas']), 'revisado' => $f['revisado']] : null;
    }
    /** id → planta de la cuenta, de los espejos de aquí (Cuentas). */
    public static function espejos(PDO $pdo): array {
        self::asegurar($pdo);
        $r = [];
        foreach ($pdo->query("SELECT usuario_id, origen FROM cuentas_plantas WHERE origen <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) $r[(int)$f['usuario_id']] = (string)$f['origen'];
        return $r;
    }

    /**
     * La cuenta tal como está en su planta (sólo lectura): null si esa planta no respondió; ['existe' => false] si allá no está;
     * si no, {clave, id, hash, rol, nombre, activo, plantas, bloqueada}. Una cuenta que allá es a su vez espejo no cuenta.
     */
    public static function enSuPlanta(string $clave, string $usuario): ?array {
        $pdo = self::conexionDe($clave);
        if (!$pdo) return null;
        try {
            try {
                $st = $pdo->prepare("SELECT u.id, u.password_hash, u.rol, u.nombre, u.activo, c.plantas, c.origen
                                       FROM usuarios u LEFT JOIN cuentas_plantas c ON c.usuario_id = u.id WHERE u.usuario = ?");
                $st->execute([$usuario]);
                $f = $st->fetch(PDO::FETCH_ASSOC);
            } catch (\Throwable $e) {           // esa planta todavía no tiene la tabla: nadie ve varias plantas
                $st = $pdo->prepare("SELECT id, password_hash, rol, nombre, activo, NULL AS plantas, NULL AS origen FROM usuarios WHERE usuario = ?");
                $st->execute([$usuario]);
                $f = $st->fetch(PDO::FETCH_ASSOC);
            }
            if (!$f || (string)($f['origen'] ?? '') !== '') return ['existe' => false];
            return ['existe' => true, 'clave' => $clave, 'id' => (int)$f['id'], 'hash' => (string)$f['password_hash'], 'rol' => (string)$f['rol'],
                    'nombre' => (string)$f['nombre'], 'activo' => (int)$f['activo'] === 1, 'plantas' => self::lista((string)($f['plantas'] ?? '')),
                    'bloqueada' => self::bloqueadaEn($pdo, $usuario)];
        } catch (\Throwable $e) {
            error_log('[cuentas_plantas] no se pudo leer la cuenta en la planta ' . self::nombreDe($clave) . ': ' . $e->getMessage());
            return null;
        }
    }
    /** ¿Está en espera allá por intentos fallidos? (aquí no se salta su espera) */
    private static function bloqueadaEn(PDO $pdo, string $usuario): bool {
        try {
            $st = $pdo->prepare("SELECT 1 FROM login_intentos WHERE usuario = ? AND bloqueado_hasta > NOW()");
            $st->execute([$usuario]);
            return (bool)$st->fetchColumn();
        } catch (\Throwable $e) { return false; }
    }
    /** ¿Esa cuenta (de su planta) puede ver ésta? */
    public static function veAqui(?array $c): bool {
        return $c && !empty($c['existe']) && $c['activo'] && self::ve($c['plantas'], self::aqui(), $c['rol'], $c['clave']);
    }

    /** Crea aquí el espejo de una cuenta de otra planta que puede ver ésta. Regresa su renglón de usuarios (null si ese usuario ya es de otra cuenta). */
    public static function crearEspejo(PDO $pdo, string $usuario, array $c): ?array {
        self::asegurar($pdo);                    // antes de la transacción: crear una tabla la cerraría
        try {
            // Los dos renglones o ninguno: una cuenta a medias, sin su casa, no se podría apagar desde allá
            $pdo->beginTransaction();
            $pdo->prepare("INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo) VALUES (?, ?, ?, ?, 1)")
                ->execute([$usuario, $c['hash'], $c['rol'], mb_substr($c['nombre'], 0, 150)]);
            self::ligar($pdo, $id = (int)$pdo->lastInsertId(), $c);
            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            // Otra petición la creó al mismo tiempo: sólo si es un espejo de esa planta
            $st = $pdo->prepare("SELECT id FROM usuarios WHERE usuario = ?");
            $st->execute([$usuario]);
            $id = (int)($st->fetchColumn() ?: 0);
            $esp = $id ? self::espejoDe($pdo, $id) : null;
            if (!$esp || $esp['origen'] !== $c['clave']) return null;
            self::alDia($pdo, $id, $c);
        }
        $st = $pdo->prepare("SELECT id, usuario, password_hash, rol, nombre, activo FROM usuarios WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    private static function ligar(PDO $pdo, int $id, array $c): void {
        $pdo->prepare("INSERT INTO cuentas_plantas (usuario_id, plantas, origen, origen_id, revisado, actualizado, por) VALUES (?, ?, ?, ?, ?, ?, '')
                       ON DUPLICATE KEY UPDATE plantas = VALUES(plantas), origen = VALUES(origen), origen_id = VALUES(origen_id), revisado = VALUES(revisado), actualizado = VALUES(actualizado)")
            ->execute([$id, implode(',', $c['plantas']), $c['clave'], $c['id'], self::ahora(), self::ahora()]);
    }

    /**
     * Administración AVBA: aquí ya había una cuenta de Administración con ese usuario y en ATC le marcaron esta planta (allá se confirmó
     * que es la misma persona). Cuando entra con la contraseña de ATC, la cuenta de aquí pasa a ser su espejo: conserva su número, así que
     * lo que registró sigue siendo suyo; la contraseña que tenía aquí deja de servir. Mientras no entre con ella, la de aquí sigue como estaba,
     * salvo que en ATC la desactiven: entonces se une (y se apaga) sin esperar. Regresa su espejo, o null si no toca.
     */
    public static function unirSiToca(PDO $pdo, array $row, string $pass): ?array {
        if ((string)$row['rol'] !== 'ADMIN' || self::aqui() === self::CASA_ADMIN) return null;
        $c = self::enSuPlanta(self::CASA_ADMIN, (string)$row['usuario']);
        if (empty($c['existe']) || $c['rol'] !== 'ADMIN' || !self::ve($c['plantas'], self::aqui(), 'ADMIN', self::CASA_ADMIN)) return null;
        if ($c['activo'] && ($c['bloqueada'] || !password_verify($pass, $c['hash']))) return null;
        self::ligar($pdo, (int)$row['id'], $c);
        if (!$c['activo']) self::apagar($pdo, (int)$row['id']);
        return self::espejoDe($pdo, (int)$row['id']);
    }

    /** El espejo se pone como la cuenta de su planta (contraseña, perfil, nombre) y queda activo. Si cambió la contraseña o el perfil, se
     *  cierran las sesiones que tenía abiertas (true). */
    private static function alDia(PDO $pdo, int $id, array $c): bool {
        $st = $pdo->prepare("SELECT password_hash, rol FROM usuarios WHERE id = ?");
        $st->execute([$id]);
        $u = $st->fetch(PDO::FETCH_ASSOC) ?: [];
        $cambio = !hash_equals($c['hash'], (string)($u['password_hash'] ?? '')) || $c['rol'] !== (string)($u['rol'] ?? '');
        $pdo->prepare("UPDATE usuarios SET password_hash = ?, rol = ?, nombre = ?, activo = 1 WHERE id = ?")->execute([$c['hash'], $c['rol'], mb_substr($c['nombre'], 0, 150), $id]);
        if ($cambio) $pdo->prepare("DELETE FROM sesiones_usuario WHERE usuario_id = ?")->execute([$id]);      // después: la que se esté abriendo con la anterior (Auth::abrirSesion) ya ve la nueva
        self::ligar($pdo, $id, $c);
        return $cambio;
    }
    /** ¿Está instalada esa planta? Si se retiró del hosting, sus cuentas que ven ésta ya no se pueden administrar allá: se apagan aquí. */
    public static function instalada(string $clave): bool { return isset(self::instaladas()[$clave]); }
    public static function apagarSinPlanta(PDO $pdo, int $id, string $origen): bool {
        if (self::instalada($origen)) return false;
        self::apagar($pdo, $id);
        return true;
    }
    /** Ya no puede ver esta planta (o se desactivó allá): el espejo se desactiva y se cierran sus sesiones. */
    private static function apagar(PDO $pdo, int $id): void {
        $pdo->prepare("UPDATE usuarios SET activo = 0 WHERE id = ?")->execute([$id]);
        $pdo->prepare("DELETE FROM sesiones_usuario WHERE usuario_id = ?")->execute([$id]);
        $pdo->prepare("UPDATE cuentas_plantas SET revisado = ? WHERE usuario_id = ?")->execute([self::ahora(), $id]);
    }

    /**
     * Al entrar con el usuario de un espejo: decide su planta. 'ok' (entra: el espejo queda al día), 'mal' (contraseña equivocada,
     * desactivada o bloqueada allá) o 'fuera' (la contraseña es la suya pero ya no puede ver esta planta: que entre a la suya).
     * Si su planta no responde, la contraseña y el estado que se supieron la última vez.
     */
    public static function alEntrar(PDO $pdo, array $row, array $esp, string $pass): string {
        $c = self::enSuPlanta($esp['origen'], (string)$row['usuario']);
        if ($c === null) return password_verify($pass, (string)$row['password_hash']) && (int)$row['activo'] === 1 ? 'ok' : 'mal';
        if (empty($c['existe'])) { self::apagar($pdo, (int)$row['id']); return 'mal'; }
        if ($c['bloqueada'] || !password_verify($pass, $c['hash'])) return 'mal';
        if (!$c['activo']) { self::apagar($pdo, (int)$row['id']); return 'mal'; }
        if (!self::veAqui($c)) { self::apagar($pdo, (int)$row['id']); return 'fuera'; }
        self::alDia($pdo, (int)$row['id'], $c);
        return 'ok';
    }

    /**
     * Con sesión (api/index.php y descargar.php): ¿el espejo sigue valiendo? Cada REVISAR_MIN minutos (Administración, cada minuto) se le
     * pregunta a su planta: si ya no puede ver ésta, se desactivó, cambió de perfil o le cambiaron la contraseña, se cierran sus sesiones
     * de aquí (false: que vuelva a entrar). Una cuenta de aquí, o si su planta no responde: true.
     */
    public static function sigueValiendo(PDO $pdo, array $usr): bool { return self::preguntar($pdo, $usr, false) !== false; }
    /**
     * Antes de algo delicado (crear o cambiar cuentas, dar enlaces o claves) se le pregunta a su planta en ese momento: true (sigue
     * valiendo, o es una cuenta de aquí), false (ya no: su sesión se cerró) o null (su planta no contestó: que no se haga).
     */
    public static function confirmaAhora(PDO $pdo, array $usr): ?bool { return self::preguntar($pdo, $usr, true); }

    private static function preguntar(PDO $pdo, array $usr, bool $ya): ?bool {
        $id = (int)($usr['id'] ?? 0);
        $esp = $id ? self::espejoDe($pdo, $id) : null;
        if (!$esp) return true;
        $cada = ($usr['rol'] ?? '') === 'ADMIN' ? self::REVISAR_ADMIN_SEG : self::REVISAR_MIN * 60;
        if (!$ya && $esp['revisado'] && strtotime((string)$esp['revisado']) > time() - $cada) return true;
        $c = self::enSuPlanta($esp['origen'], (string)$usr['usuario']);
        if ($c === null) {
            // Su planta no respondió: sigue con lo último que se supo y no se vuelve a esperar a esa base en cada petición
            $pdo->prepare("UPDATE cuentas_plantas SET revisado = ? WHERE usuario_id = ?")->execute([self::ahora(), $id]);
            return null;
        }
        if (!self::veAqui($c)) { self::apagar($pdo, $id); return false; }
        return !self::alDia($pdo, $id, $c);
    }

    /* ── Para la sesión (LOGIN y SESION): las otras plantas que ve, para sus botones ── */

    /** [{clave, nombre}] de las OTRAS plantas que ve esta cuenta ([] si su perfil no ve varias o si sólo ve ésta). */
    public static function deSesion(PDO $pdo, array $usr): array {
        $rol = (string)($usr['rol'] ?? '');
        if (!in_array($rol, self::ROLES, true) || !self::instaladas()) return [];
        $id = (int)($usr['id'] ?? 0);
        $esp = self::espejoDe($pdo, $id);
        $casa = $esp ? $esp['origen'] : self::aqui();
        $plantas = $esp ? $esp['plantas'] : self::plantasDe($pdo, $id);
        return array_values(array_filter(self::otras(), fn($o) => ($esp && $o['clave'] === $casa) || self::ve($plantas, $o['clave'], $rol, $casa)));
    }
    /** La planta de la cuenta si es un espejo ({clave, nombre}), o null. */
    public static function suPlanta(PDO $pdo, array $usr): ?array {
        if (!in_array((string)($usr['rol'] ?? ''), self::ROLES, true)) return null;
        $esp = self::espejoDe($pdo, (int)($usr['id'] ?? 0));
        return $esp ? ['clave' => $esp['origen'], 'nombre' => self::nombreDe($esp['origen'])] : null;
    }

    /**
     * Para Cuentas de aquí: las cuentas de las otras plantas que pueden ver ésta (sólo lectura): usuario → {planta, nombre, rol,
     * activo}. Así Administración ve también las que todavía no han entrado aquí. null si ninguna otra planta respondió (no se sabe).
     */
    public static function queVenEsta(): ?array {
        $r = []; $leidas = 0;
        foreach (self::otras() as $o) {
            $pdo = self::conexionDe($o['clave']);
            if (!$pdo) continue;
            $leidas++;
            try {
                foreach ($pdo->query("SELECT u.usuario, u.nombre, u.rol, u.activo, c.plantas FROM cuentas_plantas c INNER JOIN usuarios u ON u.id = c.usuario_id
                                       WHERE c.origen = '' AND c.plantas <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) {
                    if (!self::ve(self::lista((string)$f['plantas']), self::aqui(), (string)$f['rol'], $o['clave'])) continue;
                    $r[(string)$f['usuario']] = ['planta' => $o['clave'], 'planta_nombre' => $o['nombre'], 'nombre' => (string)$f['nombre'],
                                                 'rol' => (string)$f['rol'], 'activo' => (int)$f['activo'] === 1];
                }
            } catch (\Throwable $e) {}         // esa planta todavía no tiene la tabla: nadie de allá ve ésta
        }
        return $leidas ? $r : null;
    }
    /** ¿Alguna cuenta de Administración AVBA de ATC puede entrar aquí? Una planta recién instalada, todavía sin cuentas, se abre con ella. */
    public static function administradaDesdeAtc(): bool {
        foreach (self::queVenEsta() ?? [] as $v) if ($v['rol'] === 'ADMIN' && $v['activo']) return true;
        return false;
    }

    /* ── Cada quien a su planta (al entrar) y un usuario no se repite entre plantas ──
       La cuenta se crea en su planta: ésa es su asignación. Pedido del usuario: «Ellos no tienen por qué seleccionar una». */

    /** La planta donde esta cuenta existe (no como espejo), está activa y su contraseña es ésta: {clave, nombre}, o null. Respeta su bloqueo. */
    public static function plantaDeLaCuenta(string $usuario, string $pass): ?array {
        foreach (self::otras() as $o) {
            $c = self::enSuPlanta($o['clave'], $usuario);
            if ($c && !empty($c['existe']) && $c['activo'] && !$c['bloqueada'] && password_verify($pass, $c['hash'])) return $o;
        }
        return null;
    }
    /** ¿Ya hay una cuenta con este usuario en otra planta? {clave, nombre, rol, origen} (o null). Sin las que va a ver ($menos): ésas ya las revisó revisar. */
    public static function usuarioEnOtraPlanta(string $usuario, array $menos = []): ?array {
        foreach (self::otras() as $o) {
            if (in_array($o['clave'], $menos, true) || in_array(self::TODAS, $menos, true)) continue;
            if ($c = self::cuentaEn($o['clave'], $usuario)) return $o + ['rol' => (string)$c['rol'], 'origen' => (string)$c['origen']];
        }
        return null;
    }
    /** usuario → nombre de la otra planta donde también existe, para avisarlo en Cuentas (sin los espejos de allá: no son «otra cuenta»). */
    public static function repetidosEnOtrasPlantas(): array {
        $r = [];
        foreach (self::otras() as $o) {
            $pdo = self::conexionDe($o['clave']);
            if (!$pdo) continue;
            try { $us = $pdo->query("SELECT u.usuario FROM usuarios u LEFT JOIN cuentas_plantas c ON c.usuario_id = u.id AND c.origen <> '' WHERE c.usuario_id IS NULL")->fetchAll(PDO::FETCH_COLUMN); }
            catch (\Throwable $e) { try { $us = $pdo->query("SELECT usuario FROM usuarios")->fetchAll(PDO::FETCH_COLUMN); } catch (\Throwable $e2) { $us = []; } }
            foreach ($us as $u) $r[(string)$u] = $r[(string)$u] ?? $o['nombre'];
        }
        return $r;
    }
}
