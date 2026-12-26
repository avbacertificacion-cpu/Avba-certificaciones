<?php
/**
 * AVBA Certificaciones — Sub-usuarios del Cliente
 *
 * Permite a la cuenta principal de un cliente (usuario_padre_id IS NULL)
 * crear sub-usuarios que comparten su id_cliente pero solo ven los recursos
 * (equipos, personal, certificaciones) que se les asignen, con permiso de
 * solo-lectura ('lectura') o de gestión ('gestion').
 */
class ClienteSubusuarios {
    private PDO $pdo;

    /** Tipos de recurso asignables a un sub-usuario. */
    private const TIPOS = ['equipo', 'personal', 'certificacion'];

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->migrate();
    }

    private function migrate(): void {
        try {
            $cols = $this->pdo->query("SHOW COLUMNS FROM usuarios")->fetchAll(PDO::FETCH_COLUMN);
            if (!in_array('usuario_padre_id', $cols, true)) {
                $this->pdo->exec("ALTER TABLE usuarios ADD COLUMN usuario_padre_id INT NULL DEFAULT NULL");
            }
            if (!in_array('permiso_sub', $cols, true)) {
                $this->pdo->exec("ALTER TABLE usuarios ADD COLUMN permiso_sub VARCHAR(10) NOT NULL DEFAULT 'gestion'");
            }
            if (!in_array('permiso_mantenimiento', $cols, true)) {
                $this->pdo->exec("ALTER TABLE usuarios ADD COLUMN permiso_mantenimiento TINYINT NOT NULL DEFAULT 0");
            }
            // Permiso de RH: habilita el módulo de RH / Asistencia (faltas,
            // actas, salud laboral). Independiente del permiso de mantenimiento.
            if (!in_array('permiso_rh', $cols, true)) {
                $this->pdo->exec("ALTER TABLE usuarios ADD COLUMN permiso_rh TINYINT NOT NULL DEFAULT 0");
            }
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS cliente_subusuario_acceso (
                  id          INT AUTO_INCREMENT PRIMARY KEY,
                  usuario_id  INT         NOT NULL,
                  tipo        VARCHAR(20) NOT NULL,
                  recurso_id  INT         NOT NULL,
                  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  UNIQUE KEY uniq_acceso (usuario_id, tipo, recurso_id),
                  KEY idx_usuario (usuario_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\PDOException $e) {
            error_log('[ClienteSubusuarios] migrate: ' . $e->getMessage());
        }
    }

    private function norm(string $id): string {
        $id = trim($id);
        return (ctype_digit($id)) ? str_pad($id, 5, '0', STR_PAD_LEFT) : $id;
    }

    /** Verifica que $subId sea sub-usuario del padre indicado. Devuelve la fila o null. */
    private function subDePadre(int $subId, int $padreId): ?array {
        $s = $this->pdo->prepare(
            "SELECT id, usuario, nombre, id_cliente, activo, permiso_sub, permiso_mantenimiento, permiso_rh, usuario_padre_id
             FROM usuarios WHERE id = ? AND usuario_padre_id = ?"
        );
        $s->execute([$subId, $padreId]);
        return $s->fetch() ?: null;
    }

    /** Recursos asignados a un sub-usuario, agrupados por tipo. */
    public function accesosDe(int $usuarioId): array {
        $out = ['equipo' => [], 'personal' => [], 'certificacion' => []];
        $s = $this->pdo->prepare("SELECT tipo, recurso_id FROM cliente_subusuario_acceso WHERE usuario_id = ?");
        $s->execute([$usuarioId]);
        foreach ($s->fetchAll() as $r) {
            $t = $r['tipo'];
            if (isset($out[$t])) $out[$t][] = (int)$r['recurso_id'];
        }
        return $out;
    }

    // ════════════════════════════════════════════════════════
    //  GESTIÓN DE SUB-USUARIOS (solo cuenta principal)
    // ════════════════════════════════════════════════════════

    public function listar(int $padreId): array {
        $s = $this->pdo->prepare(
            "SELECT u.id, u.usuario, u.nombre, u.activo, u.permiso_sub, u.permiso_mantenimiento, u.permiso_rh,
                    DATE_FORMAT(u.ultimo_acceso, '%d/%m/%Y %H:%i') AS ultimo_acceso,
                    (SELECT COUNT(*) FROM cliente_subusuario_acceso a WHERE a.usuario_id = u.id AND a.tipo='equipo')        AS n_equipos,
                    (SELECT COUNT(*) FROM cliente_subusuario_acceso a WHERE a.usuario_id = u.id AND a.tipo='personal')      AS n_personal,
                    (SELECT COUNT(*) FROM cliente_subusuario_acceso a WHERE a.usuario_id = u.id AND a.tipo='certificacion') AS n_cert
             FROM usuarios u
             WHERE u.usuario_padre_id = ?
             ORDER BY u.nombre"
        );
        $s->execute([$padreId]);
        $rows = $s->fetchAll();
        return ['status' => 'success', 'subusuarios' => array_map(fn($r) => [
            'id'            => (int)$r['id'],
            'usuario'       => $r['usuario'],
            'nombre'        => $r['nombre'],
            'activo'        => (int)$r['activo'],
            'permiso'       => $r['permiso_sub'],
            'permiso_mantenimiento' => (int)$r['permiso_mantenimiento'],
            'permiso_rh'    => (int)$r['permiso_rh'],
            'ultimo_acceso' => $r['ultimo_acceso'] ?: '—',
            'n_equipos'     => (int)$r['n_equipos'],
            'n_personal'    => (int)$r['n_personal'],
            'n_cert'        => (int)$r['n_cert'],
        ], $rows)];
    }

    public function crear(array $payload, array $padre): array {
        $usuario  = strtolower(trim($payload['usuario']  ?? ''));
        $password = trim($payload['password'] ?? '');
        $nombre   = trim($payload['nombre']   ?? '');
        $permiso  = ($payload['permiso'] ?? 'gestion') === 'lectura' ? 'lectura' : 'gestion';
        $mant     = !empty($payload['permiso_mantenimiento']) ? 1 : 0;
        $rh       = !empty($payload['permiso_rh']) ? 1 : 0;

        if (!$usuario || !$password || !$nombre) {
            return ['status' => 'error', 'message' => 'Usuario, contraseña y nombre son obligatorios.'];
        }
        if (strlen($password) < 6) {
            return ['status' => 'error', 'message' => 'La contraseña debe tener al menos 6 caracteres.'];
        }
        if (!filter_var($usuario, FILTER_VALIDATE_EMAIL) && !preg_match('/^[a-z0-9._@\-]{3,60}$/', $usuario)) {
            return ['status' => 'error', 'message' => 'El usuario debe tener al menos 3 caracteres (letras, números, puntos, guiones o @).'];
        }

        $dup = $this->pdo->prepare("SELECT id FROM usuarios WHERE usuario = ?");
        $dup->execute([$usuario]);
        if ($dup->fetch()) {
            return ['status' => 'error', 'message' => "El usuario '{$usuario}' ya existe."];
        }

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $this->pdo->prepare(
            "INSERT INTO usuarios (usuario, password_hash, rol, nombre, id_cliente, activo, usuario_padre_id, permiso_sub, permiso_mantenimiento, permiso_rh)
             VALUES (?, ?, 'CLIENTE', ?, ?, 1, ?, ?, ?, ?)"
        )->execute([$usuario, $hash, $nombre, $padre['id_cliente'] ?: null, (int)$padre['id'], $permiso, $mant, $rh]);

        return ['status' => 'success', 'message' => 'Sub-usuario creado.', 'id' => (int)$this->pdo->lastInsertId()];
    }

    public function actualizar(array $payload, array $padre): array {
        $subId = (int)($payload['id'] ?? 0);
        $sub   = $this->subDePadre($subId, (int)$padre['id']);
        if (!$sub) return ['status' => 'error', 'message' => 'Sub-usuario no encontrado.'];

        $nombre  = trim($payload['nombre'] ?? $sub['nombre']);
        $permiso = ($payload['permiso'] ?? $sub['permiso_sub']) === 'lectura' ? 'lectura' : 'gestion';
        $mant    = isset($payload['permiso_mantenimiento'])
                   ? (!empty($payload['permiso_mantenimiento']) ? 1 : 0)
                   : (int)$sub['permiso_mantenimiento'];
        $rh      = isset($payload['permiso_rh'])
                   ? (!empty($payload['permiso_rh']) ? 1 : 0)
                   : (int)$sub['permiso_rh'];
        $activo  = isset($payload['activo']) ? (int)(bool)$payload['activo'] : (int)$sub['activo'];

        // La contraseña se valida ANTES de guardar nada: antes se guardaban
        // nombre, permisos y estado y después se rechazaba la contraseña corta,
        // así que el cliente veía «error» con la mitad de los cambios ya hechos.
        $password = trim($payload['password'] ?? '');
        if ($password !== '' && strlen($password) < 6) {
            return ['status' => 'error', 'message' => 'La nueva contraseña debe tener al menos 6 caracteres.'];
        }

        $this->pdo->prepare(
            "UPDATE usuarios SET nombre = ?, permiso_sub = ?, permiso_mantenimiento = ?, permiso_rh = ?, activo = ? WHERE id = ? AND usuario_padre_id = ?"
        )->execute([$nombre, $permiso, $mant, $rh, $activo, $subId, (int)$padre['id']]);

        // Desactivado: sus sesiones abiertas se cierran ya, no cuando caduquen
        // (la validación del token no siempre vuelve a revisar «activo»).
        if ((int)$sub['activo'] === 1 && $activo === 0 && method_exists('Auth', 'cerrarSesiones')) {
            Auth::cerrarSesiones($this->pdo, (int)$subId);
        }

        if ($password !== '') {
            $hash = password_hash($password, PASSWORD_BCRYPT);
            $this->pdo->prepare("UPDATE usuarios SET password_hash = ?, session_token = NULL WHERE id = ?")
                      ->execute([$hash, $subId]);
            // También las sesiones abiertas en sus otros dispositivos.
            if (method_exists('Auth', 'cerrarSesiones')) Auth::cerrarSesiones($this->pdo, (int)$subId);
            // Con contraseña nueva se levanta el bloqueo por intentos fallidos.
            try {
                $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")
                          ->execute([strtolower(trim((string)($sub['usuario'] ?? '')))]);
            } catch (\Throwable $e) { /* la tabla aún no existe o el bloqueo vence solo */ }
        }

        return ['status' => 'success', 'message' => 'Sub-usuario actualizado.'];
    }

    public function eliminar(int $subId, array $padre): array {
        $sub = $this->subDePadre($subId, (int)$padre['id']);
        if (!$sub) return ['status' => 'error', 'message' => 'Sub-usuario no encontrado.'];

        // Primero se cierran sus sesiones (las de otros dispositivos viven en
        // otra tabla y sobrevivían al borrado del usuario).
        if (method_exists('Auth', 'cerrarSesiones')) Auth::cerrarSesiones($this->pdo, (int)$subId);
        $this->pdo->prepare("DELETE FROM cliente_subusuario_acceso WHERE usuario_id = ?")->execute([$subId]);
        $this->pdo->prepare("DELETE FROM usuarios WHERE id = ? AND usuario_padre_id = ?")->execute([$subId, (int)$padre['id']]);

        return ['status' => 'success', 'message' => 'Sub-usuario eliminado.'];
    }

    // ════════════════════════════════════════════════════════
    //  ASIGNACIÓN DE RECURSOS
    // ════════════════════════════════════════════════════════

    /** Devuelve los ids válidos para el cliente de un tipo dado (filtro de seguridad). */
    private function idsValidos(string $tipo, string $idCliente, array $ids): array {
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids))));
        if (!$ids) return [];
        $ph = implode(',', array_fill(0, count($ids), '?'));

        if ($tipo === 'equipo') {
            $sql = "SELECT id FROM cliente_equipos WHERE id_cliente = ? AND id IN ($ph)";
            $params = array_merge([$idCliente], $ids);
        } elseif ($tipo === 'personal') {
            $sql = "SELECT id FROM cliente_personal WHERE id_cliente = ? AND id IN ($ph)";
            $params = array_merge([$idCliente], $ids);
        } else { // certificacion (tabla equipos legacy, ligada por control 'idc-...')
            $sql = "SELECT id FROM equipos WHERE control LIKE ? AND id IN ($ph)";
            $params = array_merge([$idCliente . '-%'], $ids);
        }
        $s = $this->pdo->prepare($sql);
        $s->execute($params);
        return array_map('intval', $s->fetchAll(PDO::FETCH_COLUMN));
    }

    /** Reemplaza por completo los accesos de un tipo para un sub-usuario. */
    public function asignar(array $payload, array $padre): array {
        $subId = (int)($payload['usuario_id'] ?? 0);
        $tipo  = trim($payload['tipo'] ?? '');
        if (!in_array($tipo, self::TIPOS, true)) {
            return ['status' => 'error', 'message' => 'Tipo de recurso inválido.'];
        }
        $sub = $this->subDePadre($subId, (int)$padre['id']);
        if (!$sub) return ['status' => 'error', 'message' => 'Sub-usuario no encontrado.'];

        $idsSolicitados = $payload['ids'] ?? [];
        if (!is_array($idsSolicitados)) $idsSolicitados = [];
        // $padre['id_cliente'] llega ya resuelto a UNA empresa: la que la cuenta
        // principal tiene a la vista (index.php). Una cuenta con varias empresas
        // traía aquí la lista completa, ningún recurso «era suyo» y la
        // asignación se guardaba vacía.
        $idCliente = $this->norm((string)$padre['id_cliente']);
        $idsOk = $this->idsValidos($tipo, $idCliente, $idsSolicitados);

        // Se reemplaza lo asignado DE ESTA EMPRESA (y lo que apunte a registros
        // que ya no existen); lo asignado de otra empresa de la misma cuenta no
        // se toca. Con una sola empresa equivale a reemplazarlo todo, como antes.
        if ($tipo === 'equipo') {
            $borrar = "DELETE a FROM cliente_subusuario_acceso a
                       LEFT JOIN cliente_equipos r ON r.id = a.recurso_id
                       WHERE a.usuario_id = ? AND a.tipo = ? AND (r.id IS NULL OR r.id_cliente = ?)";
            $cuales = [$subId, $tipo, $idCliente];
        } elseif ($tipo === 'personal') {
            $borrar = "DELETE a FROM cliente_subusuario_acceso a
                       LEFT JOIN cliente_personal r ON r.id = a.recurso_id
                       WHERE a.usuario_id = ? AND a.tipo = ? AND (r.id IS NULL OR r.id_cliente = ?)";
            $cuales = [$subId, $tipo, $idCliente];
        } else {   // certificacion: equipos certificados, ligados por el control «empresa-folio»
            $borrar = "DELETE a FROM cliente_subusuario_acceso a
                       LEFT JOIN equipos r ON r.id = a.recurso_id
                       WHERE a.usuario_id = ? AND a.tipo = ? AND (r.id IS NULL OR r.control LIKE ?)";
            $cuales = [$subId, $tipo, $idCliente . '-%'];
        }

        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare($borrar)->execute($cuales);
            if ($idsOk) {
                $ins = $this->pdo->prepare(
                    "INSERT INTO cliente_subusuario_acceso (usuario_id, tipo, recurso_id) VALUES (?, ?, ?)"
                );
                foreach ($idsOk as $rid) $ins->execute([$subId, $tipo, $rid]);
            }
            $this->pdo->commit();
        } catch (\PDOException $e) {
            $this->pdo->rollBack();
            error_log('[ClienteSubusuarios] asignar: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo guardar la asignación.'];
        }

        return ['status' => 'success', 'message' => 'Asignación guardada.', 'asignados' => count($idsOk)];
    }

    /** Accesos actuales de un sub-usuario (para precargar la UI de asignación). */
    public function obtenerAccesos(int $subId, array $padre): array {
        $sub = $this->subDePadre($subId, (int)$padre['id']);
        if (!$sub) return ['status' => 'error', 'message' => 'Sub-usuario no encontrado.'];
        return ['status' => 'success', 'accesos' => $this->accesosDe($subId)];
    }

    /** Catálogo de recursos asignables del cliente (para la UI). */
    public function recursosAsignables(string $idCliente): array {
        $idc = $this->norm($idCliente);

        $eq = $this->pdo->prepare(
            "SELECT id, nombre, tipo, serie FROM cliente_equipos WHERE id_cliente = ? ORDER BY nombre"
        );
        $eq->execute([$idc]);
        $equipos = array_map(fn($r) => [
            'id'    => (int)$r['id'],
            'label' => $r['nombre'] . ($r['serie'] ? ' · ' . $r['serie'] : ''),
            'sub'   => $r['tipo'] ?? '',
        ], $eq->fetchAll());

        $pe = $this->pdo->prepare(
            "SELECT id, nombre, puesto FROM cliente_personal WHERE id_cliente = ? ORDER BY nombre"
        );
        $pe->execute([$idc]);
        $personal = array_map(fn($r) => [
            'id'    => (int)$r['id'],
            'label' => $r['nombre'],
            'sub'   => $r['puesto'] ?? '',
        ], $pe->fetchAll());

        $ce = $this->pdo->prepare(
            "SELECT id, maquinaria, marca, serie, control
             FROM equipos WHERE control LIKE ? AND estado = 'ENVIADO'
             ORDER BY fecha_inspeccion DESC"
        );
        $ce->execute([$idc . '-%']);
        $certs = array_map(fn($r) => [
            'id'    => (int)$r['id'],
            'label' => trim(($r['maquinaria'] ?: 'Equipo') . ($r['marca'] ? ' ' . $r['marca'] : '') . ($r['serie'] ? ' · ' . $r['serie'] : '')),
            'sub'   => $r['control'] ?? '',
        ], $ce->fetchAll());

        return ['status' => 'success', 'equipo' => $equipos, 'personal' => $personal, 'certificacion' => $certs];
    }
}
