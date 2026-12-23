<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — el ENLACE ESPECIAL de los supervisores (sólo en la planta que tiene el perfil SUPERVISOR: CDU)

   Pedido del usuario: «Para los supervisores no será necesario iniciar sesión, solo debe ser una URL especial».
   Administración AVBA crea el enlace en Cuentas (supervisor.html#k=<clave>) y se lo manda a los supervisores: quien lo abre
   ve la pantalla del supervisor (un botón muy grande: escanea el QR del carnet y ve los cursos DC-3 vigentes de la persona)
   sin usuario ni contraseña.
   · La clave (32 caracteres al azar) va en el FRAGMENTO de la dirección (#k=…): el navegador no la manda al servidor al abrir
     la página ni en el «Referer»; la página la manda sólo en el encabezado X-Enlace de sus consultas (no queda en la dirección
     de ninguna petición ni en los registros del servidor).
   · Con el enlace sólo se puede CURSOS_CAJA (la copia del supervisor: de cada persona su ID, nombre, empresa y cursos; sin
     permisos ni la salud), CURSOS_PERSONA (con internet, lo mismo de UNA persona al momento: la consulta en línea, cuidado 25) y
     ACCESOS_TARJETA_REGLAS (cómo leer el QR del carnet), y sus incidencias. Nada más: lo demás pide sesión.
   · Se guarda tal cual en ca_ajustes (sup_enlace), así Administración lo vuelve a copiar cuando lo necesite. «Cambiar el enlace»
     pone uno nuevo y el anterior deja de servir (el teléfono que lo tenía borra su copia de los cursos en cuanto tiene señal:
     supervisor.html); «Desactivar» lo quita.
   El código de prueba (regla qr.prueba de api/plantas/cdu.json, «99999»): su QR para probar la pantalla del supervisor sin el
   carnet de nadie; la pantalla enseña una persona de prueba con cursos de ejemplo y el lector de las demás pantallas no lo
   registra (js/lector-qr.js).
   ══════════════════════════════════════════════════════════════ */

require_once __DIR__ . '/Planta.php';
require_once __DIR__ . '/Personal.php';

final class EnlaceSupervisor {
    public const PERFIL = 'SUPERVISOR';
    /** Lo único que se puede pedir con el enlace (sin sesión): su copia de los cursos, las reglas del lector de QR y levantar
        (o quitar, lo anotado por error) una incidencia (api/IncidenciasSupervisor.php; pedido del usuario: «desde la aplicación de
        los supervisores, el link que se habilita, ellos puedan levantar incidencias») */
    public const ACCIONES = ['CURSOS_CAJA', 'CURSOS_PERSONA', 'ACCESOS_TARJETA_REGLAS', 'SUP_INCIDENCIA', 'SUP_INCIDENCIA_QUITAR'];

    /** ¿Esta planta tiene supervisores? (el perfil de su archivo: api/plantas/cdu.json → perfiles; ATC no) */
    public static function disponible(): bool { return in_array(self::PERFIL, Planta::perfiles(), true); }

    /** La clave que trae la petición: el encabezado X-Enlace (vacío si no lo trae) */
    public static function dePeticion(): string {
        return mb_substr(trim((string)($_SERVER['HTTP_X_ENLACE'] ?? '')), 0, 100);
    }

    /** ¿La clave es la del enlace de esta planta? (comparada sin dejar ver por el tiempo cuánto se acertó) */
    public static function valida(PDO $pdo, string $k): bool {
        if (!self::disponible() || !preg_match('/^[A-Za-z0-9_-]{20,64}$/', $k)) return false;
        $g = self::ajuste($pdo, 'sup_enlace');
        return $g !== '' && hash_equals($g, $k);
    }

    /** El código de prueba de la planta (regla tarjeta.qr.prueba): sólo números; '' si la planta no tiene */
    public static function codigoPrueba(): string {
        $q = Planta::datos()['tarjeta']['qr']['prueba'] ?? '';
        $q = is_scalar($q) ? trim((string)$q) : '';
        return preg_match('/^[0-9]{1,9}$/', $q) ? $q : '';
    }

    /* ── Administración AVBA (Cuentas): ver, crear o cambiar, y desactivar ─────────────────── */

    /**
     * El estado para la tarjeta de Cuentas: si hay enlace, la dirección completa (`base`: la carpeta de la planta como la ve la
     * página, «https://…/controlaccesos-cdu/»; si no viene, SITE_URL de config.php) con su QR, cuándo y quién lo creó; y el QR del
     * código de prueba.
     */
    public static function estado(PDO $pdo, array $p): array {
        Personal::asegurarTablas($pdo);                                  // ca_ajustes
        $k = self::ajuste($pdo, 'sup_enlace');
        $r = ['status' => 'success', 'activo' => $k !== '', 'planta' => Planta::nombre()];
        if ($k !== '') {
            $url = self::base((string)($p['base'] ?? '')) . 'supervisor.html#k=' . $k;
            $r += ['url' => $url, 'qr' => Personal::caminoQr($url, 'M'), 'fecha' => self::ajuste($pdo, 'sup_enlace_fecha'), 'por' => self::ajuste($pdo, 'sup_enlace_por')];
        }
        $prueba = self::codigoPrueba();
        if ($prueba !== '') $r['prueba'] = ['texto' => $prueba, 'qr' => Personal::caminoQr($prueba)];
        return $r;
    }

    /** Un enlace nuevo (o el primero): el anterior deja de servir en todos los teléfonos */
    public static function nuevo(PDO $pdo, array $usr, array $p): array {
        Personal::asegurarTablas($pdo);
        $k = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');          // 32 caracteres al azar
        $habia = self::ajuste($pdo, 'sup_enlace') !== '';
        self::poner($pdo, 'sup_enlace', $k);
        self::poner($pdo, 'sup_enlace_fecha', date('Y-m-d H:i:s', ControlAccesos::ahora()));
        self::poner($pdo, 'sup_enlace_por', (string)($usr['nombre'] ?? $usr['usuario'] ?? ''));
        return ['message' => $habia ? 'Enlace nuevo listo: el anterior ya no sirve. Manda este a los supervisores.' : 'Enlace listo: cópialo y mándalo a los supervisores.']
               + self::estado($pdo, $p);
    }

    /** Desactivar: nadie entra con el enlace hasta que se cree otro */
    public static function quitar(PDO $pdo, array $p): array {
        Personal::asegurarTablas($pdo);
        $pdo->prepare("DELETE FROM ca_ajustes WHERE clave IN ('sup_enlace', 'sup_enlace_fecha', 'sup_enlace_por')")->execute();
        return ['message' => 'Enlace desactivado: los supervisores ya no pueden entrar con él.'] + self::estado($pdo, $p);
    }

    /** La carpeta de la planta para armar la dirección: la que manda la página (si parece una dirección de este sitio) o SITE_URL */
    private static function base(string $b): string {
        if (preg_match('#^https?://[A-Za-z0-9.\-]+(:[0-9]{1,5})?/[A-Za-z0-9._~/\-]*/$#', $b)) return $b;
        return defined('SITE_URL') ? rtrim((string)SITE_URL, '/') . '/' : '';
    }

    private static function ajuste(PDO $pdo, string $k): string {
        try {
            $st = $pdo->prepare("SELECT valor FROM ca_ajustes WHERE clave = ?");
            $st->execute([$k]);
            return (string)($st->fetchColumn() ?: '');
        } catch (\Throwable $e) { return ''; }                          // (una base recién instalada: todavía sin ca_ajustes)
    }
    private static function poner(PDO $pdo, string $k, string $v): void {
        $pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor), actualizado = NOW()")
            ->execute([$k, mb_substr($v, 0, 255)]);
    }
}
