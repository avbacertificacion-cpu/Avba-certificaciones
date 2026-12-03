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

    /** «ATC», «CDU». */
    public static function nombre(): string {
        $n = trim((string)(self::datos()['nombre'] ?? ''));
        return $n !== '' ? mb_substr($n, 0, 40) : (self::clave() === '' ? 'ATC' : strtoupper(self::clave()));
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
     * Los IDs los pone el sistema (la planta que controla sus credenciales: CDU). `automaticos`: al cargar el Excel, quien
     * viene sin ID recibe el siguiente; al agregar a alguien, el ID puede quedar vacío. `desde`: el primer número (10001:
     * siempre 5 números, sin ceros a la izquierda). En ATC el ID es el de la credencial del cliente: nada de esto.
     */
    public static function ids(): array {
        $i = self::datos()['ids'] ?? null;
        $desde = is_array($i) ? (int)($i['desde'] ?? 0) : 0;
        return ['automaticos' => is_array($i) && !empty($i['automaticos']), 'desde' => $desde >= 1 && $desde <= 99999 ? $desde : 10001];
    }

    /** « · Planta CDU» para los títulos de los reportes de otra planta ('' en ATC: sus reportes no cambian). */
    public static function enTitulo(): string {
        return self::clave() === '' ? '' : ' · Planta ' . self::nombre();
    }

    /**
     * Las reglas del lector (api/accesos-tarjeta.json) con las de esta planta encima (`tarjeta` de su archivo). Las
     * secciones (temporal, observaciones, qr) se mezclan llave por llave. Agrega `planta` {clave, nombre, lector}.
     */
    public static function conReglas(array $r): array {
        $t = self::datos()['tarjeta'] ?? null;
        if (is_array($t)) {
            foreach ($t as $k => $v) {
                if (!is_string($k) || $k === '' || $k[0] === '_') continue;
                $seccion = is_array($v) && $v && array_keys($v) !== range(0, count($v) - 1);    // {…}, no una lista
                $r[$k] = $seccion && is_array($r[$k] ?? null) ? array_merge($r[$k], $v) : $v;
            }
        }
        $r['planta'] = ['clave' => self::clave(), 'nombre' => self::nombre(), 'lector' => self::lector()];
        return $r;
    }

    /** Sólo para las pruebas (php/*.php): olvidar lo calculado. */
    public static function reiniciar(): void { self::$clave = null; self::$datos = null; }
}
