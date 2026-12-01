<?php
/**
 * Diagnóstico de la app de la caseta.
 *
 * Cuando la pantalla de una tableta se traba («AVBA Control de Accesos no responde») o Android cierra la app, la app
 * anota en qué estaba (Vigilante.java: la pila del hilo principal, la memoria, el equipo) y la página lo manda aquí
 * (APP_DIAGNOSTICO, con la sesión de cualquier cuenta; LectorTarjeta.diagnosticos → diagnosticosEnviados).
 * Administración AVBA lo lee en diagnostico.html (APP_DIAGNOSTICOS). No guarda datos de personas: sólo pilas de
 * código, la versión de la app, el modelo del equipo y la memoria.
 */
final class Diagnostico {
    private PDO $pdo;
    public const TIPOS = ['anr', 'watchdog', 'crash', 'otro'];
    private const MAX_POR_LLAMADA = 20, MAX_TEXTO = 60000, CONSERVAR = 2000;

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

    /** Se conservan los últimos CONSERVAR reportes. */
    private function podar(): void {
        try {
            $n = (int)$this->pdo->query("SELECT COUNT(*) FROM app_diagnosticos")->fetchColumn();
            if ($n <= self::CONSERVAR) return;
            $st = $this->pdo->prepare("DELETE FROM app_diagnosticos ORDER BY recibido ASC, id ASC LIMIT ?");
            $st->bindValue(1, $n - self::CONSERVAR, PDO::PARAM_INT);
            $st->execute();
        } catch (\Throwable $e) {
            error_log('[diagnostico] podar: ' . $e->getMessage());
        }
    }

    /** Los reportes, lo más reciente primero (sólo Administración AVBA): {reportes, total}. */
    public function listar(array $p, array $usr): array {
        if (($usr['rol'] ?? '') !== 'ADMIN') return ['status' => 'error', 'message' => 'Sólo Administración AVBA ve el diagnóstico de la app.'];
        self::asegurar($this->pdo);
        $limite = max(1, min(500, (int)($p['limite'] ?? 100)));
        $st = $this->pdo->prepare("SELECT id, uid, cuenta, rol, equipo, version, tipo, pantalla, cuando, recibido, texto
                                     FROM app_diagnosticos ORDER BY recibido DESC, id DESC LIMIT ?");
        $st->bindValue(1, $limite, PDO::PARAM_INT);
        $st->execute();
        $r = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $f['id'] = (int)$f['id'];
            $f['version'] = (int)$f['version'];
            $r[] = $f;
        }
        $total = (int)$this->pdo->query("SELECT COUNT(*) FROM app_diagnosticos")->fetchColumn();
        return ['status' => 'success', 'reportes' => $r, 'total' => $total];
    }
}
