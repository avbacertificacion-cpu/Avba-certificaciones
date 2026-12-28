<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — Descansos programados (ATC)

   Pedido del usuario: «Para ATC, en el perfil de cliente, necesito poder activar un check desde administrador, y que ese check
   permita que ese cliente registre IDs para descanso. Es decir, cuando el cliente agregue un ID y programe un descanso, cuando
   el usuario pase su ID en el ingreso, mande la leyenda en rojo que diga persona no puede ingresar porque tiene descanso
   programado. Y ese descanso programado dura 24 horas, desde la hora 0 hasta el final del día.»

   · Sólo en la planta con la regla «descansos» (api/accesos-tarjeta.json: true; CDU la apaga en su tarjeta): disponible().
   · Quién los programa: Administración AVBA y la cuenta del cliente a la que Administración le marcó «Puede programar descansos»
     en Cuentas (tabla cuentas_descansos: la tabla usuarios no se puede cambiar en el hosting). puede().
   · Un descanso es un ID y un DÍA de calendario (de las 00:00 a las 23:59:59). «Del … al …» programa un descanso por cada día.
     Tabla accesos_descansos (nace completa): uno vigente por ID y día (uq_vigente: vigente 1 | NULL); quitarlo no lo borra.
   · La caseta lo sabe sin señal: viaja con la consulta de cada minuto (ACCESOS_ALERTAS_16H con desc_v: paraTelefono). Al leer la
     credencial en una ENTRADA ese día, la pantalla en rojo «PERSONA NO PUEDE INGRESAR PORQUE TIENE DESCANSO PROGRAMADO», su entrada
     no se registra y el intento queda como incidencia (INC). Su SALIDA sí se registra.
   · Si una entrada llega de un teléfono que no lo sabía (sin señal), se registra (ya entró) y responde «descanso»: deHoy().
   ══════════════════════════════════════════════════════════════ */
final class Descansos {
    public const MAX_DIAS = 31;        // lo más que se programa de una vez («del … al …»)
    public const MAX_IDS = 60;         // cuántos IDs a la vez
    public const DIAS_ADELANTE = 366;  // hasta un año adelante
    public const DIAS_ATRAS = 30;      // lo que la lista enseña de días que ya pasaron
    /** El intento de entrar en su día de descanso: lo anota la caseta sola (no es un botón), como el de un vetado */
    public const INC = 'DESCANSO';
    public const NOMBRE_INC = 'Intentó entrar con descanso programado';
    public const TEXTO = 'PERSONA NO PUEDE INGRESAR PORQUE TIENE DESCANSO PROGRAMADO';

    /** ¿Esta planta tiene los descansos programados? (la regla «descansos»: ATC sí, CDU no) */
    public static function disponible(): bool {
        static $si = null;
        if ($si === null) $si = (ControlAccesos::reglasTarjeta()['reglas']['descansos'] ?? false) === true;
        return $si;
    }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS accesos_descansos (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               clave          VARCHAR(32)  NOT NULL,
               codigo         VARCHAR(32)  NOT NULL,
               fecha          DATE         NOT NULL,
               motivo         VARCHAR(200) NOT NULL DEFAULT '',
               creado         DATETIME     NOT NULL,
               usuario        VARCHAR(50)  NOT NULL DEFAULT '',
               usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
               rol            VARCHAR(20)  NOT NULL DEFAULT '',
               vigente        TINYINT      NULL DEFAULT 1,
               quitado        DATETIME     NULL,
               quitado_por    VARCHAR(150) NOT NULL DEFAULT '',
               UNIQUE KEY uq_vigente (clave, fecha, vigente),
               KEY idx_fecha (fecha)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS cuentas_descansos (
               usuario_id  INT          NOT NULL PRIMARY KEY,
               activo      TINYINT      NOT NULL DEFAULT 1,
               cambiado    DATETIME     NOT NULL,
               por         VARCHAR(50)  NOT NULL DEFAULT ''
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    private static function hoy(): string { return date('Y-m-d', ControlAccesos::ahora()); }
    private static function ahoraTxt(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }

    /* ── La casilla de la cuenta («Puede programar descansos», Cuentas) ───────────────────────── */

    /** ¿Esta cuenta (de aquí) tiene la casilla? */
    public static function cuentaPuede(PDO $pdo, int $id): bool {
        if ($id <= 0 || !self::disponible()) return false;
        try {
            self::asegurar($pdo);
            $st = $pdo->prepare("SELECT activo FROM cuentas_descansos WHERE usuario_id = ?");
            $st->execute([$id]);
            return (int)$st->fetchColumn() === 1;
        } catch (\Throwable $e) { error_log('[Descansos] cuentaPuede: ' . $e->getMessage()); return false; }
    }
    /** Las cuentas con la casilla: [id => true] (para la lista de Cuentas) */
    public static function cuentas(PDO $pdo): array {
        if (!self::disponible()) return [];
        try {
            self::asegurar($pdo);
            return array_fill_keys(array_map('intval', $pdo->query("SELECT usuario_id FROM cuentas_descansos WHERE activo = 1")->fetchAll(PDO::FETCH_COLUMN)), true);
        } catch (\Throwable $e) { error_log('[Descansos] cuentas: ' . $e->getMessage()); return []; }
    }
    /** Pone o quita la casilla (sólo si cambia). Regresa true si cambió. */
    public static function ponerCuenta(PDO $pdo, int $id, bool $si, string $por): bool {
        if ($id <= 0 || !self::disponible()) return false;
        if (self::cuentaPuede($pdo, $id) === $si) return false;
        $pdo->prepare("INSERT INTO cuentas_descansos (usuario_id, activo, cambiado, por) VALUES (?, ?, ?, ?)
                       ON DUPLICATE KEY UPDATE activo = VALUES(activo), cambiado = VALUES(cambiado), por = VALUES(por)")
            ->execute([$id, $si ? 1 : 0, self::ahoraTxt(), mb_substr($por, 0, 50)]);
        return true;
    }

    /** ¿Esta sesión programa y quita descansos? Administración AVBA y el cliente con la casilla (no en una vista previa) */
    public static function puede(PDO $pdo, ?array $usr): bool {
        if (!$usr || !self::disponible() || !empty($usr['vista_previa'])) return false;
        $rol = (string)($usr['rol'] ?? '');
        if ($rol === 'ADMIN') return true;
        return $rol === 'CLIENTE' && self::cuentaPuede($pdo, (int)($usr['id'] ?? 0));
    }

    /* ── Los descansos ───────────────────────────────────────────────────────────────── */

    /** Los IDs escritos («287, 412 1105»): sin repetir (00287 = 287) */
    private static function ids(string $t): array {
        $out = [];
        foreach (preg_split('/[\s,;]+/u', trim($t)) ?: [] as $x) {
            $id = Personal::limpiarId($x);
            if ($id === '' || !preg_match('/[0-9]/', $id)) continue;
            $k = ControlAccesos::claveId($id);
            if ($k === '0' || isset($out[$k])) continue;
            $out[$k] = $id;
        }
        return $out;
    }
    private static function fechaValida(string $f): bool {
        if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $f, $m)) return false;
        return checkdate((int)$m[2], (int)$m[3], (int)$m[1]) && (int)$m[1] >= 2020 && (int)$m[1] <= 2100;
    }
    /** «lun 15/12/2026» */
    public static function textoFecha(string $f): string {
        $t = strtotime($f . ' 12:00:00');
        if ($t === false) return $f;
        return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][(int)date('w', $t)] . ' ' . date('d/m/Y', $t);
    }

    /** DESCANSO_AGREGAR {ids, desde, hasta?, motivo?}: un descanso por ID y por día */
    public static function agregar(PDO $pdo, array $p, array $usr): array {
        if (!self::puede($pdo, $usr)) return ['status' => 'error', 'message' => 'Tu cuenta no programa descansos: pídeselo a Administración AVBA.'];
        self::asegurar($pdo);
        $ids = self::ids((string)($p['ids'] ?? ''));
        if (!$ids) return ['status' => 'error', 'message' => 'Escribe el ID de la persona (o varios, separados por coma o espacio).'];
        if (count($ids) > self::MAX_IDS) return ['status' => 'error', 'message' => 'Son muchos IDs a la vez: a lo más ' . self::MAX_IDS . '.'];
        $desde = trim((string)($p['desde'] ?? ''));
        $hasta = trim((string)($p['hasta'] ?? '')) ?: $desde;
        if (!self::fechaValida($desde)) return ['status' => 'error', 'message' => 'Elige el día del descanso.'];
        if (!self::fechaValida($hasta)) return ['status' => 'error', 'message' => 'La fecha «hasta» no es válida.'];
        $hoy = self::hoy();
        if ($desde < $hoy) return ['status' => 'error', 'message' => 'El día del descanso ya pasó: elige hoy o un día que venga.'];
        if ($hasta < $desde) return ['status' => 'error', 'message' => 'La fecha «hasta» es antes que la del inicio.'];
        if ($desde > date('Y-m-d', strtotime($hoy . ' 12:00:00 +' . self::DIAS_ADELANTE . ' days'))) return ['status' => 'error', 'message' => 'Se programa a lo más un año adelante.'];
        $dias = [];
        for ($t = strtotime($desde . ' 12:00:00'), $fin = strtotime($hasta . ' 12:00:00'); $t <= $fin; $t = strtotime('+1 day', $t)) {
            $dias[] = date('Y-m-d', $t);
            if (count($dias) > self::MAX_DIAS) return ['status' => 'error', 'message' => 'Se programan a lo más ' . self::MAX_DIAS . ' días de una vez.'];
        }
        $motivo = mb_substr(trim((string)preg_replace('/\s+/u', ' ', (string)preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string)($p['motivo'] ?? '')))), 0, 200);

        // El ID como viene en la base («287» → «00287»); quien no está en ella también se programa (el ID es la llave)
        $base = Personal::datosDeBase($pdo, array_values($ids));
        $codBase = [];
        $st = $pdo->prepare("SELECT codigo FROM personal WHERE clave = ?");
        foreach ($ids as $k => $id) {
            $c = '';
            if (isset($base[$k])) { $st->execute([$k]); $c = (string)($st->fetchColumn() ?: ''); }
            $codBase[$k] = $c !== '' ? $c : Personal::idMostrado($id);
        }
        $ya = $pdo->prepare("SELECT 1 FROM accesos_descansos WHERE clave = ? AND fecha = ? AND vigente = 1");
        $ins = $pdo->prepare("INSERT INTO accesos_descansos (clave, codigo, fecha, motivo, creado, usuario, usuario_nombre, rol) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $nuevos = 0; $estaban = 0;
        $pdo->beginTransaction();
        try {
            foreach ($ids as $k => $id) foreach ($dias as $d) {
                $ya->execute([$k, $d]);
                if ($ya->fetchColumn()) { $estaban++; continue; }
                $ins->execute([$k, $codBase[$k], $d, $motivo, self::ahoraTxt(), mb_substr((string)($usr['usuario'] ?? ''), 0, 50),
                               mb_substr((string)($usr['nombre'] ?? ''), 0, 150), mb_substr((string)($usr['rol'] ?? ''), 0, 20)]);
                $nuevos++;
            }
            $pdo->commit();
        } catch (\Throwable $e) { $pdo->rollBack(); throw $e; }
        $fuera = array_values(array_map(fn($k) => $codBase[$k], array_filter(array_keys($ids), fn($k) => !isset($base[$k]))));
        $quien = count($ids) === 1 ? (isset($base[array_key_first($ids)]) ? $base[array_key_first($ids)]['nombre'] : 'ID ' . reset($codBase)) : count($ids) . ' personas';
        $cuando = count($dias) === 1 ? 'el ' . self::textoFecha($desde) : 'del ' . self::textoFecha($desde) . ' al ' . self::textoFecha($hasta) . ' (' . count($dias) . ' días)';
        $msg = $nuevos ? "Descanso programado: {$quien}, {$cuando}. " . (count($dias) > 1 ? 'Esos días' : 'Ese día') . ' la caseta no ' . (count($ids) > 1 ? 'les' : 'le') . ' deja entrar.'
                       : "Ya estaba programado: {$quien}, {$cuando}.";
        if ($nuevos && $estaban) $msg .= ' (' . $estaban . ($estaban === 1 ? ' día ya estaba programado.)' : ' días ya estaban programados.)');
        if ($fuera) $msg .= ' ' . (count($fuera) === 1 ? 'El ID ' . $fuera[0] . ' no está en la base del personal: se programó igual.'
                                                     : 'Los IDs ' . implode(', ', $fuera) . ' no están en la base del personal: se programaron igual.');
        return ['status' => 'success', 'message' => $msg, 'nuevos' => $nuevos, 'ya_estaban' => $estaban, 'fuera_base' => $fuera, 'dias' => count($dias)];
    }

    /** DESCANSO_QUITAR {id}: deja de contar (queda en el historial con quién lo quitó). Sólo de hoy en adelante. */
    public static function quitar(PDO $pdo, array $p, array $usr): array {
        if (!self::puede($pdo, $usr)) return ['status' => 'error', 'message' => 'Tu cuenta no programa descansos: pídeselo a Administración AVBA.'];
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT * FROM accesos_descansos WHERE id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f || (int)$f['vigente'] !== 1) return ['status' => 'error', 'message' => 'Ese descanso ya no está programado.'];
        if ((string)$f['fecha'] < self::hoy()) return ['status' => 'error', 'message' => 'Ese día ya pasó: queda en el historial.'];
        $pdo->prepare("UPDATE accesos_descansos SET vigente = NULL, quitado = ?, quitado_por = ? WHERE id = ? AND vigente = 1")
            ->execute([self::ahoraTxt(), mb_substr((string)($usr['nombre'] ?? $usr['usuario'] ?? ''), 0, 150), (int)$f['id']]);
        $n = Personal::nombreDe($pdo, (string)$f['codigo']);
        return ['status' => 'success', 'message' => 'Se quitó el descanso de ' . ($n !== '' ? $n : 'ID ' . $f['codigo']) . ' del ' . self::textoFecha((string)$f['fecha']) . ': ese día puede entrar.'];
    }

    private static function fila(array $f, array $base, string $hoy, bool $puede): array {
        $k = (string)$f['clave'];
        return ['id' => (int)$f['id'], 'codigo' => (string)$f['codigo'], 'clave' => $k, 'fecha' => (string)$f['fecha'],
                'nombre' => (string)($base[$k]['nombre'] ?? ''), 'empresa' => (string)($base[$k]['empresa'] ?? ''), 'en_base' => isset($base[$k]),
                'motivo' => (string)$f['motivo'], 'creado' => (string)$f['creado'], 'por' => (string)$f['usuario_nombre'],
                'vigente' => (int)($f['vigente'] ?? 0) === 1, 'quitado' => (string)($f['quitado'] ?? ''), 'quitado_por' => (string)$f['quitado_por'],
                'hoy' => (string)$f['fecha'] === $hoy, 'puede_quitar' => $puede && (int)($f['vigente'] ?? 0) === 1 && (string)$f['fecha'] >= $hoy];
    }

    /** DESCANSOS_LISTAR: los de hoy en adelante y los de los últimos DIAS_ATRAS días (también los quitados, para el historial) */
    public static function listar(PDO $pdo, array $p, array $usr): array {
        if (!self::puede($pdo, $usr)) return ['status' => 'error', 'message' => 'Tu cuenta no programa descansos: pídeselo a Administración AVBA.'];
        self::asegurar($pdo);
        $hoy = self::hoy();
        $st = $pdo->prepare("SELECT * FROM accesos_descansos WHERE fecha >= ? ORDER BY fecha, codigo, id");
        $st->execute([date('Y-m-d', strtotime($hoy . ' 12:00:00 -' . self::DIAS_ATRAS . ' days'))]);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC);
        $base = Personal::datosDeBase($pdo, array_column($filas, 'codigo'));
        $l = array_map(fn($f) => self::fila($f, $base, $hoy, true), $filas);
        return ['status' => 'success', 'hoy' => $hoy, 'max_dias' => self::MAX_DIAS, 'max_ids' => self::MAX_IDS, 'texto' => self::TEXTO,
                'proximos' => array_values(array_filter($l, fn($x) => $x['vigente'] && $x['fecha'] >= $hoy)),
                'pasados' => array_values(array_reverse(array_filter($l, fn($x) => $x['vigente'] && $x['fecha'] < $hoy))),
                'quitados' => array_values(array_filter($l, fn($x) => !$x['vigente']))];
    }

    /** El descanso de un ID en un día (el de la hora de la lectura), o null */
    public static function deHoy(PDO $pdo, string $clave, string $fecha): ?array {
        if ($clave === '' || !self::disponible() || !self::fechaValida($fecha)) return null;
        try {
            self::asegurar($pdo);
            $st = $pdo->prepare("SELECT * FROM accesos_descansos WHERE clave = ? AND fecha = ? AND vigente = 1 LIMIT 1");
            $st->execute([$clave, $fecha]);
            $f = $st->fetch(PDO::FETCH_ASSOC);
            return $f ? ['fecha' => (string)$f['fecha'], 'motivo' => (string)$f['motivo'], 'por' => (string)$f['usuario_nombre']] : null;
        } catch (\Throwable $e) { error_log('[Descansos] deHoy: ' . $e->getMessage()); return null; }
    }

    /** Los de una persona de hoy en adelante («Buscar persona» de la caseta: ACCESOS_PERSONA) */
    public static function dePersona(PDO $pdo, string $clave): array {
        if ($clave === '' || !self::disponible()) return [];
        try {
            self::asegurar($pdo);
            $st = $pdo->prepare("SELECT fecha, motivo, usuario_nombre FROM accesos_descansos WHERE clave = ? AND vigente = 1 AND fecha >= ? ORDER BY fecha LIMIT 60");
            $st->execute([$clave, self::hoy()]);
            return array_map(fn($f) => ['fecha' => (string)$f['fecha'], 'motivo' => (string)$f['motivo'], 'por' => (string)$f['usuario_nombre']], $st->fetchAll(PDO::FETCH_ASSOC));
        } catch (\Throwable $e) { error_log('[Descansos] dePersona: ' . $e->getMessage()); return []; }
    }

    /**
     * Para los teléfonos (ACCESOS_ALERTAS_16H, con desc_v): los vigentes desde ayer (por si el reloj del teléfono va atrasado) en
     * adelante, como [clave, fecha, motivo, quién]; sólo si cambiaron (desc_v «cuántos.mayor id.suma»).
     */
    public static function paraTelefono(PDO $pdo, string $tiene): array {
        self::asegurar($pdo);
        $desde = date('Y-m-d', strtotime(self::hoy() . ' 12:00:00 -1 day'));
        $st = $pdo->prepare("SELECT COUNT(*), COALESCE(MAX(id), 0), COALESCE(SUM(id), 0) FROM accesos_descansos WHERE vigente = 1 AND fecha >= ?");
        $st->execute([$desde]);
        $a = $st->fetch(PDO::FETCH_NUM);
        $v = (int)$a[0] . '.' . (int)$a[1] . '.' . (int)$a[2];
        if ($tiene === $v) return ['desc_v' => $v, 'desc_sin_cambios' => true];
        $st = $pdo->prepare("SELECT clave, fecha, motivo, usuario_nombre FROM accesos_descansos WHERE vigente = 1 AND fecha >= ? ORDER BY fecha, id");
        $st->execute([$desde]);
        return ['desc_v' => $v, 'descansos' => array_map(fn($f) => [(string)$f['clave'], (string)$f['fecha'], (string)$f['motivo'], (string)$f['usuario_nombre']],
                                                         $st->fetchAll(PDO::FETCH_ASSOC))];
    }
}
