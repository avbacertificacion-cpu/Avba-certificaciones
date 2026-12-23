<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — una misma cuenta que ve VARIAS plantas (el cliente y el personal de AVBA)

   Pedido del usuario: «desde un perfil del cliente… que con una misma cuenta pueda revisar ATC y CDU, que le aparezcan ambas
   plantas en su perfil… O habría alguna manera de vincular, de habilitar algunas casillas y decir qué plantas puede ver».

   Cada planta tiene su base y sus cuentas (cuidado 18). La cuenta se crea en UNA planta (la suya: ahí se cambia su contraseña, su
   perfil o se desactiva) y en Cuentas se marca qué otras plantas puede ver («Plantas que puede ver»; sólo el cliente y el
   personal de AVBA, que sólo consultan el tablero). Cada planta escribe sólo en SU base: la otra nunca recibe nada de ésta.
   Cuando la cuenta entra a la otra planta (con su mismo usuario y su misma contraseña), esa planta le pregunta a la de la cuenta
   (sólo lectura, como Auth::plantaDeLaCuenta) si la contraseña es la suya, si sigue activa y si puede verla; si sí, se hace ahí
   una COPIA de la cuenta (su «espejo»: el mismo usuario, la misma contraseña —su huella—, su perfil y su nombre) y le abre sesión.
   El espejo nunca decide solo: al entrar y cada REVISAR_MIN minutos (con sesión) se vuelve a preguntar a la planta de la cuenta; si
   ya no puede verla, se desactivó o le cambiaron la contraseña, se cierran sus sesiones de aquí. Si esa planta no responde, sigue
   con lo último que se supo.

   Tabla cuentas_plantas (en cada planta; nace completa):
     · la cuenta de AQUÍ que ve otras plantas: origen '' y plantas «cdu» (las claves de las otras, separadas por coma);
     · el espejo de una cuenta de otra planta: origen «atc» (de dónde es), origen_id (su id allá), plantas (las que ve, según su
       planta: así se arman los botones sin preguntar) y revisado (la última vez que se le preguntó a su planta).
   ══════════════════════════════════════════════════════════════ */
final class CuentasPlantas {
    /** Los perfiles que pueden ver varias plantas con la misma cuenta: el cliente y el personal de AVBA (sólo consultan el tablero) y
     *  el administrador de accesos de la planta (pedido del usuario: «También debe funcionar para administrador de accesos de planta»:
     *  en cada planta que ve hace lo mismo que en la suya —la caseta, Personal y permisos, el tablero—, con las reglas de esa planta). */
    public const ROLES = ['CLIENTE', 'AVBA', 'PLANTA'];
    /** Cada cuánto (con sesión abierta) el espejo le pregunta a la planta de la cuenta si todo sigue igual. */
    public const REVISAR_MIN = 10;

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

    /** La clave de ESTA planta como se escribe en la tabla: «atc» | «cdu». */
    public static function aqui(): string { return class_exists('Planta') && Planta::clave() !== '' ? Planta::clave() : 'atc'; }
    private static function clave(array $o): string { return ($o['clave'] ?? '') === '' ? 'atc' : (string)$o['clave']; }

    /** Las otras plantas instaladas junto a ésta: [{clave «atc» | «cdu», nombre}]. Sin ellas, nada de esto sale. */
    public static function otras(): array {
        if (!class_exists('Planta')) return [];
        return array_map(fn($o) => ['clave' => self::clave($o), 'nombre' => $o['nombre']], Planta::otras());
    }
    /** La planta (de Planta::otras) con esa clave, o null si no está instalada. */
    private static function planta(string $clave): ?array {
        if (!class_exists('Planta')) return null;
        foreach (Planta::otras() as $o) if (self::clave($o) === $clave) return $o;
        return null;
    }
    /** «ATC», «CDU». */
    public static function nombreDe(string $clave): string {
        if ($clave === self::aqui()) return class_exists('Planta') ? Planta::nombre() : strtoupper($clave);
        $o = self::planta($clave);
        return $o ? (string)$o['nombre'] : strtoupper($clave);
    }
    private static function lista(string $s): array {
        $r = array_values(array_unique(array_filter(array_map('trim', explode(',', strtolower($s))), fn($x) => preg_match('/^[a-z0-9]{1,20}$/', $x))));
        sort($r);
        return $r;
    }
    private static function ahora(): string { return date('Y-m-d H:i:s'); }

    /* ── La cuenta de AQUÍ ─────────────────────────────────────────────── */

    /** Las otras plantas que ve una cuenta de aquí (claves), [] si ninguna o si es el espejo de otra planta. */
    public static function plantasDe(PDO $pdo, int $id): array {
        self::asegurar($pdo);
        try {
            $st = $pdo->prepare("SELECT plantas FROM cuentas_plantas WHERE usuario_id = ? AND origen = ''");
            $st->execute([$id]);
            return self::lista((string)($st->fetchColumn() ?: ''));
        } catch (\Throwable $e) { return []; }
    }
    /** id → plantas de todas las cuentas de aquí que ven otras plantas (Cuentas). */
    public static function todasDeAqui(PDO $pdo): array {
        self::asegurar($pdo);
        $r = [];
        try {
            foreach ($pdo->query("SELECT usuario_id, plantas FROM cuentas_plantas WHERE origen = '' AND plantas <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) {
                $r[(int)$f['usuario_id']] = self::lista((string)$f['plantas']);
            }
        } catch (\Throwable $e) {}
        return $r;
    }

    /**
     * Revisa las plantas que se quieren para una cuenta de aquí (crear o editar en Cuentas): sólo el cliente y el personal de AVBA,
     * sólo plantas instaladas y que en ninguna haya OTRA cuenta con ese usuario (una de esa planta: el espejo no podría crearse).
     * Regresa [claves, error|null].
     */
    public static function revisar(string $usuario, string $rol, $plantas): array {
        $quiere = is_array($plantas) ? self::lista(implode(',', array_map('strval', $plantas))) : [];
        $quiere = array_values(array_filter($quiere, fn($c) => $c !== self::aqui()));
        if (!$quiere) return [[], null];
        if (!in_array($rol, self::ROLES, true)) return [[], 'Sólo el cliente, el personal de AVBA y el administrador de accesos de la planta ven varias plantas con la misma cuenta (los demás perfiles son de su planta).'];
        foreach ($quiere as $c) {
            $o = self::planta($c);
            if (!$o) return [[], 'La planta ' . strtoupper($c) . ' no está instalada.'];
            $pdo = Planta::conexionDe($o);
            if (!$pdo) return [[], 'No se pudo revisar la planta ' . $o['nombre'] . ' (su base no respondió): inténtalo en un momento.'];
            $otra = null;
            try {
                $st = $pdo->prepare("SELECT u.id, c.origen FROM usuarios u LEFT JOIN cuentas_plantas c ON c.usuario_id = u.id WHERE u.usuario = ?");
                $st->execute([$usuario]);
                $otra = $st->fetch(PDO::FETCH_ASSOC) ?: null;
            } catch (\Throwable $e) {
                // Esa planta todavía no tiene la tabla: cualquier cuenta con ese usuario es suya
                try { $st = $pdo->prepare("SELECT id, NULL AS origen FROM usuarios WHERE usuario = ?"); $st->execute([$usuario]); $otra = $st->fetch(PDO::FETCH_ASSOC) ?: null; }
                catch (\Throwable $e2) { return [[], 'No se pudo revisar la planta ' . $o['nombre'] . ': inténtalo en un momento.']; }
            }
            if ($otra && (string)($otra['origen'] ?? '') !== self::aqui()) {
                return [[], "En la planta {$o['nombre']} ya hay otra cuenta «{$usuario}» (de esa planta), así que ésta no puede verla con el mismo usuario. " .
                            "Crea aquí una cuenta con otro usuario y márcale la planta {$o['nombre']}."];
            }
        }
        return [$quiere, null];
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
        $n = array_map(fn($c) => self::nombreDe($c), $plantas);
        if (count($n) === 1) return 'la planta ' . $n[0];
        $ultima = array_pop($n);
        return 'las plantas ' . implode(', ', $n) . ' y ' . $ultima;          // «las plantas CDU, TRES y CUATRO»
    }

    /* ── El espejo de una cuenta de otra planta ─────────────────────────── */

    /** ¿Esta cuenta de aquí es el espejo de una de otra planta? {origen, origen_id, plantas, revisado} o null. */
    public static function espejoDe(PDO $pdo, int $id): ?array {
        self::asegurar($pdo);
        try {
            $st = $pdo->prepare("SELECT origen, origen_id, plantas, revisado FROM cuentas_plantas WHERE usuario_id = ? AND origen <> ''");
            $st->execute([$id]);
            $f = $st->fetch(PDO::FETCH_ASSOC);
            return $f ? ['origen' => (string)$f['origen'], 'origen_id' => (int)$f['origen_id'], 'plantas' => self::lista((string)$f['plantas']), 'revisado' => $f['revisado']] : null;
        } catch (\Throwable $e) { return null; }
    }
    /** id → planta de la cuenta, de los espejos de aquí (Cuentas). */
    public static function espejos(PDO $pdo): array {
        self::asegurar($pdo);
        $r = [];
        try { foreach ($pdo->query("SELECT usuario_id, origen FROM cuentas_plantas WHERE origen <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) $r[(int)$f['usuario_id']] = (string)$f['origen']; }
        catch (\Throwable $e) {}
        return $r;
    }

    /**
     * La cuenta tal como está en su planta (sólo lectura): null si esa planta no respondió; ['existe' => false] si allá no está;
     * si no, {id, hash, rol, nombre, activo, plantas, bloqueada}. Una cuenta que allá es a su vez espejo no cuenta.
     */
    public static function enSuPlanta(string $clave, string $usuario): ?array {
        $o = self::planta($clave);
        $pdo = $o ? Planta::conexionDe($o) : null;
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
            $bloq = false;
            try {
                $st = $pdo->prepare("SELECT bloqueado_hasta FROM login_intentos WHERE usuario = ?");
                $st->execute([$usuario]);
                $b = (string)($st->fetchColumn() ?: '');
                $bloq = $b !== '' && strtotime($b) > time();
            } catch (\Throwable $e) {}
            return ['existe' => true, 'clave' => $clave, 'id' => (int)$f['id'], 'hash' => (string)$f['password_hash'], 'rol' => (string)$f['rol'],
                    'nombre' => (string)$f['nombre'], 'activo' => (int)$f['activo'] === 1, 'plantas' => self::lista((string)($f['plantas'] ?? '')), 'bloqueada' => $bloq];
        } catch (\Throwable $e) {
            error_log('[cuentas_plantas] no se pudo leer la cuenta en la planta ' . $o['nombre'] . ': ' . $e->getMessage());
            return null;
        }
    }
    /** ¿Esa cuenta (de su planta) puede ver ésta? */
    public static function veAqui(?array $c): bool {
        return $c && !empty($c['existe']) && $c['activo'] && in_array($c['rol'], self::ROLES, true) && in_array(self::aqui(), $c['plantas'], true);
    }

    /** Crea (o reactiva) aquí el espejo de una cuenta de otra planta que puede ver ésta. Regresa su renglón de usuarios. */
    public static function crearEspejo(PDO $pdo, string $usuario, array $c): ?array {
        self::asegurar($pdo);
        $ahora = self::ahora();
        try {
            $pdo->prepare("INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo) VALUES (?, ?, ?, ?, 1)")
                ->execute([$usuario, $c['hash'], $c['rol'], mb_substr($c['nombre'], 0, 150)]);
            $id = (int)$pdo->lastInsertId();
        } catch (\Throwable $e) {
            // Otra petición la creó al mismo tiempo: sólo si es un espejo de esa planta
            $st = $pdo->prepare("SELECT id FROM usuarios WHERE usuario = ?");
            $st->execute([$usuario]);
            $id = (int)($st->fetchColumn() ?: 0);
            $esp = $id ? self::espejoDe($pdo, $id) : null;
            if (!$esp || $esp['origen'] !== $c['clave']) return null;
        }
        $pdo->prepare("INSERT INTO cuentas_plantas (usuario_id, plantas, origen, origen_id, revisado, actualizado, por) VALUES (?, ?, ?, ?, ?, ?, '')
                       ON DUPLICATE KEY UPDATE plantas = VALUES(plantas), origen = VALUES(origen), origen_id = VALUES(origen_id), revisado = VALUES(revisado), actualizado = VALUES(actualizado)")
            ->execute([$id, implode(',', $c['plantas']), $c['clave'], $c['id'], $ahora, $ahora]);
        $st = $pdo->prepare("SELECT id, usuario, password_hash, rol, nombre, activo FROM usuarios WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    /** El espejo se pone como la cuenta de su planta (contraseña, perfil, nombre) y queda activo. */
    private static function alDia(PDO $pdo, int $id, array $c): void {
        $pdo->prepare("UPDATE usuarios SET password_hash = ?, rol = ?, nombre = ?, activo = 1 WHERE id = ?")->execute([$c['hash'], $c['rol'], mb_substr($c['nombre'], 0, 150), $id]);
        $pdo->prepare("UPDATE cuentas_plantas SET plantas = ?, origen_id = ?, revisado = ?, actualizado = ? WHERE usuario_id = ?")
            ->execute([implode(',', $c['plantas']), $c['id'], self::ahora(), self::ahora(), $id]);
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
        if ($c['rol'] !== (string)$row['rol']) $pdo->prepare("DELETE FROM sesiones_usuario WHERE usuario_id = ?")->execute([(int)$row['id']]);
        self::alDia($pdo, (int)$row['id'], $c);
        return 'ok';
    }

    /**
     * Con sesión (api/index.php, el cliente y el personal de AVBA): ¿el espejo sigue valiendo? Cada REVISAR_MIN minutos se le
     * pregunta a su planta: si ya no puede ver ésta, se desactivó, cambió de perfil o le cambiaron la contraseña, se cierran sus
     * sesiones de aquí (false: que vuelva a entrar). Una cuenta de aquí, o si su planta no responde: true.
     */
    public static function sigueValiendo(PDO $pdo, array $usr): bool {
        $id = (int)($usr['id'] ?? 0);
        $esp = $id ? self::espejoDe($pdo, $id) : null;
        if (!$esp) return true;
        if ($esp['revisado'] && strtotime((string)$esp['revisado']) > time() - self::REVISAR_MIN * 60) return true;
        $c = self::enSuPlanta($esp['origen'], (string)$usr['usuario']);
        if ($c === null) {
            // Su planta no respondió: sigue con lo último que se supo y no se vuelve a esperar a esa base en cada petición
            $pdo->prepare("UPDATE cuentas_plantas SET revisado = ? WHERE usuario_id = ?")->execute([self::ahora(), $id]);
            return true;
        }
        if (!self::veAqui($c)) { self::apagar($pdo, $id); return false; }
        $st = $pdo->prepare("SELECT password_hash, rol FROM usuarios WHERE id = ?");
        $st->execute([$id]);
        $u = $st->fetch(PDO::FETCH_ASSOC) ?: [];
        $cambio = !hash_equals($c['hash'], (string)($u['password_hash'] ?? '')) || $c['rol'] !== (string)($u['rol'] ?? '');
        self::alDia($pdo, $id, $c);
        if ($cambio) { $pdo->prepare("DELETE FROM sesiones_usuario WHERE usuario_id = ?")->execute([$id]); return false; }
        return true;
    }

    /* ── Para la sesión (LOGIN y SESION): las otras plantas que ve, para sus botones ── */

    /** [{clave, nombre}] de las OTRAS plantas que ve esta cuenta ([] si no es cliente ni personal de AVBA, o si sólo ve ésta). */
    public static function deSesion(PDO $pdo, array $usr): array {
        if (!in_array((string)($usr['rol'] ?? ''), self::ROLES, true)) return [];
        $id = (int)($usr['id'] ?? 0);
        $esp = self::espejoDe($pdo, $id);
        $claves = $esp ? array_merge([$esp['origen']], $esp['plantas']) : self::plantasDe($pdo, $id);
        $r = [];
        foreach (array_unique($claves) as $c) {
            if ($c === self::aqui() || !self::planta($c)) continue;
            $r[] = ['clave' => $c, 'nombre' => self::nombreDe($c)];
        }
        return $r;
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
        foreach (class_exists('Planta') ? Planta::otras() : [] as $o) {
            $pdo = Planta::conexionDe($o);
            if (!$pdo) continue;
            $leidas++;
            try {
                foreach ($pdo->query("SELECT u.usuario, u.nombre, u.rol, u.activo, c.plantas FROM cuentas_plantas c INNER JOIN usuarios u ON u.id = c.usuario_id
                                       WHERE c.origen = '' AND c.plantas <> ''")->fetchAll(PDO::FETCH_ASSOC) as $f) {
                    if (!in_array(self::aqui(), self::lista((string)$f['plantas']), true) || !in_array((string)$f['rol'], self::ROLES, true)) continue;
                    $r[(string)$f['usuario']] = ['planta' => self::clave($o), 'planta_nombre' => $o['nombre'], 'nombre' => (string)$f['nombre'],
                                                 'rol' => (string)$f['rol'], 'activo' => (int)$f['activo'] === 1];
                }
            } catch (\Throwable $e) {}         // esa planta todavía no tiene la tabla: nadie de allá ve ésta
        }
        return $leidas ? $r : null;
    }
}
