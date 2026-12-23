<?php
declare(strict_types=1);
/*
 * Actualizar la base del personal desde el SharePoint del cliente (sólo la planta con la regla `sharepoint`: CDU; cuidado 27).
 *
 * Pedido del usuario: «Tengo el problema de que la base la tengo que actualizar de manera manual… Yo no tengo acceso ni para
 * dar permisos. Solo me compartieron el permiso de edición y de visualización. Me llega el código por correo… ¿Hay alguna
 * manera de tener un botón? Y que yo pueda ingresar los códigos manualmente»; «Me gustaría que fuera desde el teléfono» (un
 * iPhone); «Tal vez que yo pueda colocar la URL, ingresar los códigos manualmente, ya que la URL cambia sin que me avisen».
 *
 * El usuario es invitado del SharePoint del cliente y entra con un código que Microsoft le manda por correo (cada código vale
 * 30 minutos y la sesión 24 horas). Nuestro servidor NO entra a SharePoint por él (tendría que imitar el inicio de sesión de
 * Microsoft desde un centro de datos: frágil y contra sus términos) y una app de Microsoft 365 pide la aprobación del
 * administrador del cliente, que no tiene. Por eso: la plataforma guarda el ENLACE del archivo (se pega cada vez que cambia),
 * «Abrir en SharePoint» lo abre en el navegador del teléfono (Microsoft pide el correo y el código en su propia página: la
 * plataforma nunca los ve), el usuario descarga el Excel y «Cargar el archivo descargado» abre «Cargar Excel» con la revisión
 * de siempre (Personal::importar). Además la revisión avisa si el Excel se guardó antes que el último que se cargó
 * (Personal::importar, `excel_mas_viejo`, con la fecha que el propio Excel anota: LectorTabla::guardadoDe).
 *
 * El enlace (sólo https://…sharepoint.com, hasta 2000 caracteres: el que se copia de la barra de direcciones pasa de 255) va en
 * la tabla `sp_enlace` (un renglón, id 1; nace completa con su columna TEXT: ca_ajustes.valor es VARCHAR(255) y el hosting no
 * deja ALTER). En ca_ajustes: `sp_enlace_fecha` y `sp_enlace_por` (cuándo y quién lo guardó) y `excel_guardado_cargado`
 * (cuándo se guardó en Excel la última base de ingreso que se cargó: lo escribe Personal::importar).
 */
class SharePointBase {
    public const MAX_ENLACE = 2000;

    public static function asegurar(PDO $pdo): void {
        Personal::asegurarTablas($pdo);
        $pdo->exec("CREATE TABLE IF NOT EXISTS sp_enlace (
            id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
            enlace TEXT NOT NULL,
            actualizado DATETIME NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    }
    private static function enlace(PDO $pdo): string {
        $e = $pdo->query("SELECT enlace FROM sp_enlace WHERE id = 1")->fetchColumn();
        if ($e !== false) return (string)$e;
        return self::ajuste($pdo, 'sp_enlace');                              // el de la primera versión (en ca_ajustes, hasta 255)
    }

    private static function ajuste(PDO $pdo, string $k): string {
        $s = $pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = ?");
        $s->execute([$k]);
        return (string)($s->fetchColumn() ?: '');
    }
    private static function poner(PDO $pdo, string $k, string $v): void {
        $pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, NOW())
                       ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")->execute([$k, $v]);
    }

    /** ¿Es un enlace de SharePoint? https y el dominio del cliente en sharepoint.com (también el de su OneDrive, «-my»). */
    public static function enlaceValido(string $u): bool {
        if ($u === '' || strlen($u) > self::MAX_ENLACE || preg_match('/[\s<>"\'\\\\]/', $u)) return false;
        $p = parse_url($u);
        if (!is_array($p) || strtolower((string)($p['scheme'] ?? '')) !== 'https' || isset($p['user']) || isset($p['pass'])) return false;
        return (bool)preg_match('/^[a-z0-9][a-z0-9-]*\.sharepoint\.com$/', strtolower((string)($p['host'] ?? '')));
    }

    /** SP_ENLACE (ADMIN, PLANTA y, en CDU, AUXILIAR): el enlace guardado y cuándo se guardó en Excel el último archivo que se cargó. */
    public static function estado(PDO $pdo, array $usr): array {
        if (!Planta::sharepoint()) return ['status' => 'success', 'disponible' => false];
        if (!Personal::puedeCargar($usr)) return ['status' => 'error', 'message' => 'Sólo Administración AVBA, el administrador de la planta y el auxiliar de la carga.'];
        self::asegurar($pdo);
        $v = [];
        foreach ($pdo->query("SELECT clave, valor FROM ca_ajustes WHERE clave IN ('sp_enlace_fecha', 'sp_enlace_por', 'excel_guardado_cargado')")
                     ->fetchAll(PDO::FETCH_KEY_PAIR) as $k => $x) $v[$k] = (string)$x;
        return ['status' => 'success', 'disponible' => true, 'enlace' => self::enlace($pdo), 'max' => self::MAX_ENLACE, 'fecha' => $v['sp_enlace_fecha'] ?? '',
                'por' => $v['sp_enlace_por'] ?? '', 'ultimo_guardado' => $v['excel_guardado_cargado'] ?? ''];
    }

    /** SP_ENLACE_GUARDAR (POST; ADMIN, PLANTA y, en CDU, AUXILIAR): el enlace nuevo (vacío lo quita). */
    public static function guardar(PDO $pdo, array $p, array $usr): array {
        if (!Planta::sharepoint()) return ['status' => 'error', 'message' => 'En la planta ' . Planta::nombre() . ' la base no se actualiza desde SharePoint.'];
        if (!Personal::puedeCargar($usr)) return ['status' => 'error', 'message' => 'Sólo Administración AVBA, el administrador de la planta y el auxiliar de la carga.'];
        $u = trim((string)($p['enlace'] ?? ''));
        if (strlen($u) > self::MAX_ENLACE) {
            return ['status' => 'error', 'message' => 'El enlace es muy largo (' . strlen($u) . ' caracteres; hasta ' . self::MAX_ENLACE . '). En SharePoint usa «Compartir» → «Copiar vínculo» y pega ése.'];
        }
        if ($u !== '' && !self::enlaceValido($u)) {
            return ['status' => 'error', 'message' => 'Ese no parece un enlace de SharePoint: debe empezar con https:// y ser de …sharepoint.com. Cópialo completo del correo o de la barra de direcciones.'];
        }
        self::asegurar($pdo);
        $pdo->prepare("INSERT INTO sp_enlace (id, enlace, actualizado) VALUES (1, ?, NOW())
                       ON DUPLICATE KEY UPDATE enlace = VALUES(enlace), actualizado = NOW()")->execute([$u]);
        self::poner($pdo, 'sp_enlace_fecha', $u === '' ? '' : date('Y-m-d H:i:s', ControlAccesos::ahora()));
        self::poner($pdo, 'sp_enlace_por', $u === '' ? '' : mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 120));
        return self::estado($pdo, $usr) + ['message' => $u === '' ? 'Se quitó el enlace.' : 'Enlace guardado.'];
    }
}
