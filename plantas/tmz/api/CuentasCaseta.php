<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — LA CUENTA DEL ADMINISTRADOR DE LA PLANTA QUE TAMBIÉN ES LA CASETA (TMZ, cuidado 58)

   Pedido del usuario (24/12/2026), para las cuentas de la caseta: «ellos podrán autorizar accesos o negarlos así como ver las
   estadísticas, algo como administrador de planta».

   Es el perfil PLANTA, completo, con una casilla que marca Administración AVBA en Cuentas: además escanea y registra entradas y
   salidas con las reglas del guardia (ControlAccesos::operaCaseta). Sin la casilla, el administrador de la planta sigue sin registrar.

   · Sólo en la planta con la regla «cuentaCaseta» (api/plantas/<clave>.json): disponible().
   · La casilla: tabla cuentas_caseta (la tabla usuarios no se puede cambiar en el hosting). Se quita sola si la cuenta cambia a otro perfil.
   ══════════════════════════════════════════════════════════════ */
final class CuentasCaseta {
    public const ROL = 'PLANTA';

    public static function disponible(): bool { return (Planta::datos()['cuentaCaseta'] ?? false) === true; }

    private static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec("CREATE TABLE IF NOT EXISTS cuentas_caseta (
               usuario_id  INT          NOT NULL PRIMARY KEY,
               cambiado    DATETIME     NOT NULL,
               por         VARCHAR(60)  NOT NULL DEFAULT ''
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }
    /** Las cuentas con la casilla: [id => true] */
    public static function cuentas(PDO $pdo): array {
        if (!self::disponible()) return [];
        try {
            self::asegurar($pdo);
            return array_fill_keys(array_map('intval', $pdo->query("SELECT usuario_id FROM cuentas_caseta")->fetchAll(PDO::FETCH_COLUMN)), true);
        } catch (\Throwable $e) { error_log('[CuentasCaseta] ' . $e->getMessage()); return []; }       // sin saberlo, no registra
    }
    /** ¿Esta cuenta (con su perfil de ahora) es también la caseta? */
    public static function es(PDO $pdo, ?array $usr): bool {
        return ($usr['rol'] ?? '') === self::ROL && (int)($usr['id'] ?? 0) > 0 && self::disponible() && isset(self::cuentas($pdo)[(int)$usr['id']]);
    }
    public static function poner(PDO $pdo, int $id, bool $si, string $por): void {
        self::asegurar($pdo);
        if ($si) $pdo->prepare("REPLACE INTO cuentas_caseta (usuario_id, cambiado, por) VALUES (?, ?, ?)")->execute([$id, date('Y-m-d H:i:s'), mb_substr($por, 0, 60)]);
        else $pdo->prepare("DELETE FROM cuentas_caseta WHERE usuario_id = ?")->execute([$id]);
    }
}
