<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — «Puede subir el Excel de la base» (ATC)

   Pedido del usuario (22/12/2026): «necesito que habilites la opción de subir Excel en el perfil de…», para dos cuentas de ATC:
   una cuenta del cliente (CLIENTE) y una de permisos de dispositivos (DISPOSITIVOS): su perfil no cambia y,
   con la casilla que les marca Administración AVBA en Cuentas, además suben el Excel de la base del personal (con la fecha límite
   del IMSS: Requisitos::limiteImss) en cargar-base.html.

   · Sólo en la planta con la regla «cargaPorCuenta» (api/accesos-tarjeta.json: true; CDU y TMZ la apagan en su tarjeta: allá lo
     hace el perfil Auxiliar, cuidado 30): disponible().
   · La casilla: tabla cuentas_carga (la tabla usuarios no se puede cambiar en el hosting). Se la quita sola la cuenta que cambia a
     un perfil que no es de ROLES.
   · Qué abre: SÓLO PADRON_IMPORTAR (api/index.php), con la revisión de siempre. Ni la lista del personal, ni las copias de Drive,
     ni «Sustituir» o «Reemplazar» la base. Personal::importar no le deja cargar la primera base (vacía) ni la de otra planta.
   · Cada carga queda en «Últimas cargas de la base» (Personal y permisos) con quién la hizo.
   ══════════════════════════════════════════════════════════════ */
final class CuentasCarga {
    /** Los perfiles a los que Administración les puede marcar la casilla (Administración y la planta ya cargan desde Personal y permisos) */
    public const ROLES = ['CLIENTE', 'DISPOSITIVOS'];

    public static function disponible(): bool {
        static $si = null;
        if ($si === null) $si = (ControlAccesos::reglasTarjeta()['reglas']['cargaPorCuenta'] ?? false) === true;
        return $si;
    }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS cuentas_carga (
               usuario_id  INT          NOT NULL PRIMARY KEY,
               activo      TINYINT      NOT NULL DEFAULT 1,
               cambiado    DATETIME     NOT NULL,
               por         VARCHAR(50)  NOT NULL DEFAULT ''
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /** ¿Esta cuenta (de aquí) tiene la casilla? */
    public static function cuentaPuede(PDO $pdo, int $id): bool {
        if ($id <= 0 || !self::disponible()) return false;
        try {
            self::asegurar($pdo);
            $st = $pdo->prepare("SELECT activo FROM cuentas_carga WHERE usuario_id = ?");
            $st->execute([$id]);
            return (int)$st->fetchColumn() === 1;
        } catch (\Throwable $e) { error_log('[CuentasCarga] cuentaPuede: ' . $e->getMessage()); return false; }
    }
    /** Las cuentas con la casilla: [id => true] (para la lista de Cuentas) */
    public static function cuentas(PDO $pdo): array {
        if (!self::disponible()) return [];
        try {
            self::asegurar($pdo);
            return array_fill_keys(array_map('intval', $pdo->query("SELECT usuario_id FROM cuentas_carga WHERE activo = 1")->fetchAll(PDO::FETCH_COLUMN)), true);
        } catch (\Throwable $e) { error_log('[CuentasCarga] cuentas: ' . $e->getMessage()); return []; }
    }
    /** Pone o quita la casilla (sólo si cambia). Regresa true si cambió. */
    public static function ponerCuenta(PDO $pdo, int $id, bool $si, string $por): bool {
        if ($id <= 0 || !self::disponible()) return false;
        if (self::cuentaPuede($pdo, $id) === $si) return false;
        self::asegurar($pdo);
        $pdo->prepare("INSERT INTO cuentas_carga (usuario_id, activo, cambiado, por) VALUES (?, ?, ?, ?)
                       ON DUPLICATE KEY UPDATE activo = VALUES(activo), cambiado = VALUES(cambiado), por = VALUES(por)")
            ->execute([$id, $si ? 1 : 0, date('Y-m-d H:i:s', ControlAccesos::ahora()), mb_substr($por, 0, 50)]);
        return true;
    }

    /** ¿Esta sesión sube el Excel de la base por su casilla? (no en una vista previa) */
    public static function puede(PDO $pdo, ?array $usr): bool {
        if (!$usr || !self::disponible() || !empty($usr['vista_previa'])) return false;
        return in_array((string)($usr['rol'] ?? ''), self::ROLES, true) && self::cuentaPuede($pdo, (int)($usr['id'] ?? 0));
    }
}
