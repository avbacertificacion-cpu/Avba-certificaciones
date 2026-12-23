<?php
/**
 * Diagnóstico de la app de la caseta.
 *
 * Cuando la pantalla de una tableta se traba («AVBA Control de Accesos no responde») o Android cierra la app, la app
 * anota en qué estaba (Vigilante.java: la pila del hilo principal, la memoria, el equipo) y la página lo manda aquí
 * (APP_DIAGNOSTICO, con la sesión de cualquier cuenta; LectorTarjeta.diagnosticos → diagnosticosEnviados).
 * Administración AVBA lo lee en diagnostico.html (APP_DIAGNOSTICOS). No guarda datos de personas: sólo pilas de
 * código, la versión de la app, el modelo del equipo y la memoria.
 *
 * El tipo 'medicion' es otra cosa: la MEDICIÓN DEL LECTOR DE QR en la planta (js/lector-qr.js, «QR más rápido»): sólo tiempos y
 * capacidades del equipo (cuánto tarda la cámara, cada imagen, la consulta al servidor…), nunca IDs ni nombres; cada equipo la
 * manda a lo más una vez cada 2 horas. Se guarda aparte de las fallas: diagnostico.html la enseña en su propia pestaña y se
 * conservan las últimas CONSERVAR_MEDICIONES sin que empujen a las fallas de su límite (CONSERVAR).
 */
final class Diagnostico {
    private PDO $pdo;
    public const TIPOS = ['anr', 'watchdog', 'crash', 'otro', 'medicion'];
    public const MEDICION = 'medicion';
    private const MAX_POR_LLAMADA = 20, MAX_TEXTO = 60000, CONSERVAR = 2000, CONSERVAR_MEDICIONES = 1500;

    public function __construct(PDO $pdo) { $this->pdo = $pdo; }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS app_diagnosticos (
               id        INT AUTO_INCREMENT PRIMARY KEY,
               uid       VARCHAR(64)  NOT NULL,
               cuenta    VARCHAR(50)  NOT NULL DEFAULT '',
               rol       VARCHAR(20)  NOT NULL DEFAULT '',
               equipo    VARCHAR(160) NOT NULL DEFAULT '',
               version   INT          NOT NULL DEFAULT 0,
               tipo      VARCHAR(20)  NOT NULL DEFAULT 'otro',
               pantalla  VARCHAR(60)  NOT NULL DEFAULT '',
               cuando    DATETIME     NULL,
               recibido  DATETIME     NOT NULL,
               texto     MEDIUMTEXT   NOT NULL,
               UNIQUE KEY u_uid (uid),
               KEY idx_recibido (recibido)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    /**
     * Guarda los reportes que manda la app: {reportes: [{uid, tipo, version, equipo, pantalla, cuando, texto}…]}, hasta
     * 20 por llamada. Un uid que ya llegó no se duplica, pero sí se responde entre los «uids» (el teléfono lo da por
     * entregado y lo borra). Responde {guardados, uids}.
     */
    public function recibir(array $p, array $usr): array {
        self::asegurar($this->pdo);
        $lista = is_array($p['reportes'] ?? null) ? $p['reportes'] : [];
        if (!$lista) return ['status' => 'error', 'message' => 'No hay reportes.'];
        if (count($lista) > self::MAX_POR_LLAMADA) return ['status' => 'error', 'message' => 'Son demasiados reportes a la vez (' . self::MAX_POR_LLAMADA . ' a lo más).'];
        $ahora = date('Y-m-d H:i:s', ControlAccesos::ahora());
        $ins = $this->pdo->prepare("INSERT IGNORE INTO app_diagnosticos (uid, cuenta, rol, equipo, version, tipo, pantalla, cuando, recibido, texto)
                                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $guardados = 0;
        $uids = [];
        foreach ($lista as $r) {
            if (!is_array($r)) continue;
            $uid = trim((string)($r['uid'] ?? ''));
            if (!preg_match('/^[A-Za-z0-9._-]{8,64}$/', $uid)) continue;
            $tipo = strtolower(trim((string)($r['tipo'] ?? '')));
            if (!in_array($tipo, self::TIPOS, true)) $tipo = 'otro';
            $cuando = trim((string)($r['cuando'] ?? ''));
            if (!preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $cuando) || strtotime($cuando) === false) $cuando = null;
            $texto = (string)($r['texto'] ?? '');
            if (mb_strlen($texto) > self::MAX_TEXTO) $texto = mb_substr($texto, 0, self::MAX_TEXTO);
            $ins->execute([$uid, mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['rol'] ?? ''), 0, 20),
                           mb_substr(trim((string)($r['equipo'] ?? '')), 0, 160), (int)($r['version'] ?? 0), $tipo,
                           mb_substr(trim((string)($r['pantalla'] ?? '')), 0, 60), $cuando, $ahora, $texto]);
            $guardados += $ins->rowCount();
            $uids[] = $uid;
        }
        if ($guardados) $this->podar();
        return ['status' => 'success', 'guardados' => $guardados, 'uids' => $uids];
    }

    /**
     * Un error del servidor (lo que el enrutador no esperaba: api/index.php) queda en el «Diagnóstico de la app» como tipo «otro», con
     * la acción, la cuenta, el motivo y dónde pasó. Responde una referencia corta («S-3F9A1C») que la pantalla enseña: así quien vio el
     * error puede decir cuál fue. Nunca falla (si no se puede anotar, responde '').
     */
    public static function anotarError(PDO $pdo, ?array $usr, string $accion, \Throwable $e): string {
        try {
            self::asegurar($pdo);
            $ref = 'S-' . strtoupper(bin2hex(random_bytes(3)));
            $donde = basename($e->getFile()) . ':' . $e->getLine();
            $pila = [];
            foreach (array_slice($e->getTrace(), 0, 12) as $t) $pila[] = (isset($t['class']) ? $t['class'] . ($t['type'] ?? '::') : '') . ($t['function'] ?? '') . (isset($t['file']) ? ' (' . basename($t['file']) . ':' . ($t['line'] ?? '') . ')' : '');
            $texto = 'Error del servidor · referencia ' . $ref . "\nAcción: " . $accion . "\nMotivo: " . self::motivo($e) . "\nDónde: " . $donde
                   . "\nCuenta: " . (string)($usr['usuario'] ?? '(sin sesión)') . ' (' . (string)($usr['rol'] ?? '') . ')' . "\n\nPila:\n" . implode("\n", $pila);
            $ahora = date('Y-m-d H:i:s', ControlAccesos::ahora());
            $pdo->prepare("INSERT INTO app_diagnosticos (uid, cuenta, rol, equipo, version, tipo, pantalla, cuando, recibido, texto) VALUES (?, ?, ?, ?, 0, 'otro', ?, ?, ?, ?)")
                ->execute(['srv-' . bin2hex(random_bytes(8)), mb_substr((string)($usr['usuario'] ?? ''), 0, 50), mb_substr((string)($usr['rol'] ?? ''), 0, 20),
                           mb_substr('Servidor · ' . (string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 160), mb_substr('servidor: ' . $accion, 0, 60), $ahora, $ahora,
                           mb_substr($texto, 0, self::MAX_TEXTO)]);
            return $ref;
        } catch (\Throwable $x) {
            error_log('[diagnostico] anotarError: ' . $x->getMessage());
            return '';
        }
    }
    /** El motivo de un error en una línea: su clase y su mensaje, sin el texto de la consulta (hasta 400 letras). */
    public static function motivo(\Throwable $e): string {
        $m = trim((string)preg_replace('/\s+/', ' ', $e->getMessage()));
        return mb_substr((new \ReflectionClass($e))->getShortName() . ': ' . ($m !== '' ? $m : '(sin mensaje)'), 0, 400);
    }

    /** Se conservan los últimos CONSERVAR reportes de fallas y, aparte, las últimas CONSERVAR_MEDICIONES mediciones (así las
        mediciones, que llegan solas cada 2 horas de cada equipo, no empujan a las fallas fuera de su límite). */
    private function podar(): void {
        try {
            foreach ([[self::CONSERVAR, '<>'], [self::CONSERVAR_MEDICIONES, '=']] as [$max, $op]) {
                $c = $this->pdo->prepare("SELECT COUNT(*) FROM app_diagnosticos WHERE tipo $op ?");
                $c->execute([self::MEDICION]);
                $n = (int)$c->fetchColumn();
                if ($n <= $max) continue;
                $st = $this->pdo->prepare("DELETE FROM app_diagnosticos WHERE tipo $op ? ORDER BY recibido ASC, id ASC LIMIT ?");
                $st->bindValue(1, self::MEDICION);
                $st->bindValue(2, $n - $max, PDO::PARAM_INT);
                $st->execute();
            }
        } catch (\Throwable $e) {
            error_log('[diagnostico] podar: ' . $e->getMessage());
        }
    }

    /**
     * Los reportes, lo más reciente primero (sólo Administración AVBA): {reportes, total, fallas, mediciones}. Con «tipo»:
     * 'medicion' sólo las mediciones del lector de QR; 'fallas' todo lo demás (lo que la app anotó al trabarse o cerrarse); sin
     * él, todo (como antes). «total» es de lo que se pidió; «fallas» y «mediciones», cuántos hay de cada uno.
     */
    public function listar(array $p, array $usr): array {
        if (($usr['rol'] ?? '') !== 'ADMIN') return ['status' => 'error', 'message' => 'Sólo Administración AVBA ve el diagnóstico de la app.'];
        self::asegurar($this->pdo);
        $limite = max(1, min(500, (int)($p['limite'] ?? 100)));
        $tipo = (string)($p['tipo'] ?? '');
        $donde = $tipo === 'medicion' ? 'WHERE tipo = ?' : ($tipo === 'fallas' ? 'WHERE tipo <> ?' : '');
        $st = $this->pdo->prepare("SELECT id, uid, cuenta, rol, equipo, version, tipo, pantalla, cuando, recibido, texto
                                     FROM app_diagnosticos $donde ORDER BY recibido DESC, id DESC LIMIT ?");
        $i = 1;
        if ($donde) $st->bindValue($i++, self::MEDICION);
        $st->bindValue($i, $limite, PDO::PARAM_INT);
        $st->execute();
        $r = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $f['id'] = (int)$f['id'];
            $f['version'] = (int)$f['version'];
            $r[] = $f;
        }
        $c = $this->pdo->prepare("SELECT SUM(tipo = ?), SUM(tipo <> ?) FROM app_diagnosticos");
        $c->execute([self::MEDICION, self::MEDICION]);
        [$med, $fal] = array_map('intval', $c->fetch(PDO::FETCH_NUM) ?: [0, 0]);
        $total = $tipo === 'medicion' ? $med : ($tipo === 'fallas' ? $fal : $med + $fal);
        return ['status' => 'success', 'reportes' => $r, 'total' => $total, 'fallas' => $fal, 'mediciones' => $med];
    }
}
