<?php
/**
 * AVBA Certificaciones — Módulo de Autenticación
 * Migración de Auth.gs → PHP + MySQL
 */

class Auth {
    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        // Las columnas y tablas de las cuentas se aseguran una vez por petición
        // (y por base), y nunca a media transacción: todo DDL —ALTER y CREATE
        // aunque no cambien nada— confirma en silencio la transacción abierta.
        // Antes corrían en cada `new Auth`, también en el que hace Dispositivos
        // para confirmar la contraseña.
        static $listo = [];
        $k = spl_object_id($pdo);
        if (!isset($listo[$k]) && !$pdo->inTransaction()) {
            $listo[$k] = true;
            $this->ensureFirmaColumn();
            $this->ensureRolAdministrativo();
            $this->ensureMultiRol();
        }
    }

    /**
     * La columna usuarios.rol es un ENUM que originalmente no incluía
     * 'ADMINISTRATIVO'. Sin este valor, MySQL rechaza el INSERT/UPDATE al
     * crear un usuario con ese rol (aunque el backend ya lo acepte), lo que
     * el panel mostraba como "rol no reconocido". Se amplía el ENUM una sola
     * vez (solo si falta el valor).
     */
    private function ensureRolAdministrativo(): void {
        // También ACCESOS (la cuenta de caseta del control de accesos). Se
        // agregan los que falten conservando todos los que ya tiene el ENUM.
        try {
            $col = $this->pdo->query("SHOW COLUMNS FROM usuarios LIKE 'rol'")->fetch(PDO::FETCH_ASSOC);
            $tipo = (string)($col['Type'] ?? '');
            if (stripos($tipo, 'enum(') !== 0) return;          // no es ENUM: no hay nada que ampliar
            preg_match_all("/'([^']*)'/", $tipo, $m);
            $valores = $m[1] ?? [];
            $faltan = array_values(array_diff(['ADMINISTRATIVO', 'ACCESOS'], $valores));
            if (!$valores || !$faltan) return;
            $lista = implode(',', array_map(fn($v) => $this->pdo->quote($v), array_merge($valores, $faltan)));
            $nulo = (($col['Null'] ?? 'NO') === 'YES') ? 'NULL' : 'NOT NULL';
            $def  = isset($col['Default']) && $col['Default'] !== null ? ' DEFAULT ' . $this->pdo->quote((string)$col['Default']) : '';
            $this->pdo->exec("ALTER TABLE usuarios MODIFY `rol` ENUM($lista) $nulo$def");
        } catch (\Throwable $e) {
            error_log('[Auth] ensureRolAdministrativo: ' . $e->getMessage());
        }
    }

    /**
     * Una cuenta de cliente puede ver varias empresas: sus claves se guardan
     * separadas por comas en usuarios.id_cliente. La columna nació de 10
     * caracteres, donde sólo cabe una clave; al asignar la segunda, la base
     * rechazaba el cambio y el panel mostraba «Error interno del servidor».
     * Se ensancha una sola vez y sólo cuando hace falta: con una empresa por
     * cuenta, que es lo común, esto ni siquiera consulta la base.
     */
    private function asegurarAnchoIdCliente(string $valor): void {
        if (strlen($valor) <= 10) return;
        try {
            $col  = $this->pdo->query("SHOW COLUMNS FROM usuarios LIKE 'id_cliente'")->fetch(PDO::FETCH_ASSOC);
            $tipo = (string)($col['Type'] ?? '');
            if (!preg_match('/^varchar\((\d+)\)/i', $tipo, $m)) return;   // ya es TEXT u otro tipo: cabe
            if ((int)$m[1] >= 255) return;
            $this->pdo->exec("ALTER TABLE usuarios MODIFY `id_cliente` VARCHAR(255) NULL DEFAULT NULL");
        } catch (\Throwable $e) {
            error_log('[Auth] asegurarAnchoIdCliente: ' . $e->getMessage());
        }
    }

    /**
     * Deja la lista de empresas de una cuenta en su forma única: claves sin
     * espacios, sin repetir y separadas por una coma.
     */
    private function normalizarIdCliente($valor): string {
        $claves = [];
        foreach (explode(',', (string)$valor) as $c) {
            $c = trim($c);
            if ($c !== '' && !in_array($c, $claves, true)) $claves[] = $c;
        }
        return implode(',', $claves);
    }

    /** Roles válidos (constante de config + roles nuevos garantizados). */
    private function rolesValidos(): array {
        $base = defined('ROLES_VALIDOS') ? ROLES_VALIDOS : ['ADMIN','INSPECTOR','CALIDAD','CERTIFICACIONES','CLIENTE'];
        return array_values(array_unique(array_merge($base, ['ADMINISTRATIVO', 'ACCESOS'])));
    }

    /**
     * Roles que una misma persona puede acumular y entre los que puede cambiar.
     *
     * CLIENTE y PARTICIPANTE quedan fuera a propósito: no son otro módulo del
     * mismo sistema, son gente de fuera mirando sus propios documentos. Una
     * cuenta de personal que pudiera volverse CLIENTE entraría al portal de
     * cualquier empresa, y eso no es un permiso, es otra frontera.
     */
    public function rolesConmutables(): array {
        // ACCESOS tampoco: es la cuenta de la caseta, que sólo toma las fotos de
        // entradas y salidas; nadie del personal necesita "cambiarse" a ella.
        return array_values(array_diff($this->rolesValidos(), ['CLIENTE', 'PARTICIPANTE', 'ACCESOS']));
    }

    /**
     * Todos los roles de una cuenta: el principal más los adicionales.
     *
     * El principal va siempre primero y nunca se pierde, de modo que una lista
     * de adicionales vacía, corrupta o con un rol que ya no existe deja a la
     * persona exactamente donde estaba.
     */
    public function rolesDe(array $row): array {
        $principal = strtoupper(trim((string)($row['rol'] ?? '')));
        $roles     = $principal !== '' ? [$principal] : [];
        // Cuentas de fuera y la de caseta no acumulan nada, diga lo que diga la
        // columna (igual que resolverRolActivo en helpers.php).
        if (in_array($principal, ['CLIENTE', 'PARTICIPANTE', 'ACCESOS'], true)) return $roles;

        $extra = trim((string)($row['roles_extra'] ?? ''));
        if ($extra !== '') {
            $validos = $this->rolesConmutables();
            foreach (explode(',', $extra) as $r) {
                $r = strtoupper(trim($r));
                // El principal puede ser CLIENTE; los adicionales nunca.
                if ($r !== '' && in_array($r, $validos, true) && !in_array($r, $roles, true)) {
                    $roles[] = $r;
                }
            }
        }
        return $roles;
    }

    /**
     * Convierte lo que llega del panel en la cadena que se guarda.
     *
     * Devuelve null —no cadena vacía— cuando no queda ninguno, para que la
     * columna diga "sin roles adicionales" y no "una lista vacía". El rol
     * principal se descarta si viene repetido: ya lo tiene por otro lado.
     */
    private function normalizarRolesExtra($valor, string $principal): ?string {
        if (is_string($valor)) $valor = $valor === '' ? [] : explode(',', $valor);
        if (!is_array($valor)) return null;

        $validos = $this->rolesConmutables();
        $fuera   = [];
        foreach ($valor as $r) {
            $r = strtoupper(trim((string)$r));
            if ($r === '' || $r === strtoupper($principal)) continue;
            if (!in_array($r, $validos, true)) continue;
            if (!in_array($r, $fuera, true)) $fuera[] = $r;
        }
        return $fuera ? implode(',', $fuera) : null;
    }

    /** Columnas del multi-rol y la bitácora de cambios. */
    private function ensureMultiRol(): void {
        foreach ([
            "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS roles_extra VARCHAR(200) NULL",
            "ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS rol_activo  VARCHAR(30)  NULL",
        ] as $ddl) {
            try { $this->pdo->exec($ddl); } catch (\Throwable $e) { /* ya existe */ }
        }
        try {
            $this->pdo->exec(
                "CREATE TABLE IF NOT EXISTS bitacora_roles (
                   id         INT AUTO_INCREMENT PRIMARY KEY,
                   usuario_id INT          NULL,
                   usuario    VARCHAR(50)  NOT NULL,
                   nombre     VARCHAR(150) NULL,
                   rol_desde  VARCHAR(30)  NULL,
                   rol_hacia  VARCHAR(30)  NOT NULL,
                   evento     VARCHAR(20)  NOT NULL DEFAULT 'cambio',
                   ip         VARCHAR(45)  NULL,
                   fecha      DATETIME     DEFAULT CURRENT_TIMESTAMP,
                   INDEX idx_usuario (usuario),
                   INDEX idx_fecha (fecha)
                 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
            );
        } catch (\Throwable $e) {
            error_log('[Auth] bitacora_roles: ' . $e->getMessage());
        }
    }

    /**
     * Deja constancia de con qué rol entró alguien y cuándo.
     *
     * Los módulos ya registran QUIÉN hace cada cosa; lo que faltaba era con qué
     * sombrero. Nunca puede tumbar el cambio de rol: si no se puede anotar, se
     * anota en el log del servidor y se sigue.
     */
    private function anotarRol(array $row, ?string $desde, string $hacia, string $evento): void {
        try {
            $this->pdo->prepare(
                "INSERT INTO bitacora_roles (usuario_id, usuario, nombre, rol_desde, rol_hacia, evento, ip)
                 VALUES (?,?,?,?,?,?,?)"
            )->execute([
                (int)($row['id'] ?? 0) ?: null,
                mb_substr((string)($row['usuario'] ?? ''), 0, 50),
                mb_substr((string)($row['nombre']  ?? ''), 0, 150) ?: null,
                $desde, $hacia, $evento,
                mb_substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45) ?: null,
            ]);
        } catch (\Throwable $e) {
            error_log('[Auth] anotarRol: ' . $e->getMessage());
        }
    }

    private function ensureFirmaColumn(): void {
        try {
            $this->pdo->exec("ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS firma_imagen VARCHAR(500) NULL");
        } catch (\PDOException $e) {}
    }

    // ── TABLAS PARTICIPANTE ────────────────────────────────
    private function ensureParticipanteTables(): void {
        // validarTokenParticipante llama aquí en cada petición de un
        // participante: diez sentencias DDL cada vez. Basta una vez por
        // petición (y por base), y nunca a media transacción (ver el
        // constructor): las tablas existen desde el primer curso.
        static $listo = [];
        $k = spl_object_id($this->pdo);
        if (isset($listo[$k]) || $this->pdo->inTransaction()) return;
        $listo[$k] = true;
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS curso_sesiones_acceso (
                  id            INT AUTO_INCREMENT PRIMARY KEY,
                  sesion_nombre VARCHAR(200) NOT NULL,
                  identificador VARCHAR(100) NOT NULL,
                  password_hash VARCHAR(255) NOT NULL,
                  inspector_id  INT NOT NULL,
                  fecha_curso   DATE NULL,
                  activa        TINYINT UNSIGNED NOT NULL DEFAULT 1,
                  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  UNIQUE KEY uk_ident (identificador)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            // Añadir fecha_curso si la tabla ya existía sin esa columna
            try { $this->pdo->exec("ALTER TABLE curso_sesiones_acceso ADD COLUMN IF NOT EXISTS fecha_curso DATE NULL"); } catch (\PDOException $e) {}

            /*
             * Modalidad de la sesión. El valor por omisión es PRESENCIAL a
             * propósito: todas las sesiones que ya existen son de curso
             * presencial, y no deben empezar a ofrecer un examen en línea
             * porque se agregó la columna.
             */
            try {
                $this->pdo->exec(
                    "ALTER TABLE curso_sesiones_acceso
                     ADD COLUMN IF NOT EXISTS modalidad VARCHAR(12) NOT NULL DEFAULT 'PRESENCIAL'"
                );
            } catch (\PDOException $e) {}

            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS sesion_acceso_participantes (
                  sesion_acceso_id INT NOT NULL,
                  participante_id  INT NOT NULL,
                  PRIMARY KEY (sesion_acceso_id, participante_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            // Huella (sha256) del token del curso con que el participante se
            // registró desde su teléfono. Es para que sólo ese teléfono pueda
            // corregir su nombre o su CURP (PARTICIPANTE_GUARDAR): todo el
            // grupo comparte el código de la sesión, y con él se podía editar
            // a un compañero. La llena y la revisa Personal.php.
            try {
                $this->pdo->exec("ALTER TABLE sesion_acceso_participantes ADD COLUMN IF NOT EXISTS token_registro CHAR(64) NULL");
            } catch (\PDOException $e) {}
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS sesion_acceso_tokens (
                  token            CHAR(64) NOT NULL PRIMARY KEY,
                  sesion_acceso_id INT NOT NULL,
                  expires_at       DATETIME NOT NULL,
                  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            // Cursos disponibles en la sesión
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS sesion_cursos (
                  sesion_acceso_id INT NOT NULL,
                  curso_id         INT NOT NULL,
                  PRIMARY KEY (sesion_acceso_id, curso_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            // Empresas configuradas en la sesión
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS sesion_empresas (
                  id               INT AUTO_INCREMENT PRIMARY KEY,
                  sesion_acceso_id INT NOT NULL,
                  nombre_empresa   VARCHAR(300) NOT NULL,
                  primera_parte    VARCHAR(10)  NULL,
                  rfc              VARCHAR(20)  NULL,
                  representante    VARCHAR(200) NULL,
                  direccion        VARCHAR(500) NULL,
                  KEY idx_sa (sesion_acceso_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\PDOException $e) {}
    }

    // ── CREAR SESIÓN DE ACCESO PARA PARTICIPANTES ──────────
    public function crearSesionAcceso(array $payload, int $inspectorId): array {
        $this->ensureParticipanteTables();

        $nombre    = trim($payload['sesion_nombre'] ?? '');
        $password  = trim($payload['password'] ?? '');
        $fecha     = trim($payload['fecha_curso'] ?? '');
        $cursoIds  = array_filter(array_map('intval', $payload['curso_ids']  ?? []), fn($v) => $v > 0);
        $empresas  = $payload['empresas'] ?? [];

        if (!$nombre || !$password) {
            return ['status' => 'error', 'message' => 'Nombre de sesión y contraseña son obligatorios.'];
        }

        // Generar identificador único tipo CUR-XXXXXX
        $identificador = '';
        for ($i = 0; $i < 10; $i++) {
            $candidato = 'CUR-' . strtoupper(substr(base_convert(bin2hex(random_bytes(3)), 16, 36), 0, 6));
            $chk = $this->pdo->prepare("SELECT id FROM curso_sesiones_acceso WHERE identificador = ?");
            $chk->execute([$candidato]);
            if (!$chk->fetch()) { $identificador = $candidato; break; }
        }
        if (!$identificador) return ['status' => 'error', 'message' => 'No se pudo generar identificador.'];

        // Sólo una sesión en línea despliega examen. Cualquier valor que no
        // sea EN_LINEA se trata como presencial: ante la duda, no se le pone
        // un examen enfrente a un grupo que está en el aula.
        $modalidad = strtoupper(trim((string)($payload['modalidad'] ?? '')));
        if ($modalidad !== 'EN_LINEA') $modalidad = 'PRESENCIAL';

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $this->pdo->prepare(
            "INSERT INTO curso_sesiones_acceso
               (sesion_nombre, identificador, password_hash, inspector_id, fecha_curso, modalidad)
             VALUES (?, ?, ?, ?, ?, ?)"
        )->execute([$nombre, $identificador, $hash, $inspectorId, $fecha ?: null, $modalidad]);

        $sesionId = (int)$this->pdo->lastInsertId();

        // Registrar cursos habilitados
        if ($cursoIds) {
            $insCurso = $this->pdo->prepare(
                "INSERT IGNORE INTO sesion_cursos (sesion_acceso_id, curso_id) VALUES (?, ?)"
            );
            foreach ($cursoIds as $cId) $insCurso->execute([$sesionId, $cId]);
        }

        // Registrar empresas configuradas
        if ($empresas) {
            $insEmp = $this->pdo->prepare(
                "INSERT INTO sesion_empresas (sesion_acceso_id, nombre_empresa, primera_parte, rfc, representante, direccion)
                 VALUES (?, ?, ?, ?, ?, ?)"
            );
            foreach ($empresas as $emp) {
                $insEmp->execute([
                    $sesionId,
                    trim($emp['nombre_empresa'] ?? ''),
                    trim($emp['primera_parte']  ?? '') ?: null,
                    trim($emp['rfc']            ?? '') ?: null,
                    trim($emp['representante']  ?? '') ?: null,
                    trim($emp['direccion']      ?? '') ?: null,
                ]);
            }
        }

        return ['status' => 'success', 'id' => $sesionId, 'identificador' => $identificador];
    }

    // ── AGREGAR EMPRESA A SESIÓN ABIERTA ──────────────────
    public function agregarEmpresaSesion(array $payload, int $inspectorId): array {
        $this->ensureParticipanteTables();
        $sesionId = (int)($payload['sesion_id'] ?? 0);
        $nombre   = trim($payload['nombre_empresa'] ?? '');
        if (!$sesionId || !$nombre) return ['status' => 'error', 'message' => 'Datos incompletos.'];

        // Verificar que la sesión pertenece al inspector y está activa
        $stmt = $this->pdo->prepare(
            "SELECT id FROM curso_sesiones_acceso WHERE id = ? AND inspector_id = ? AND activa = 1"
        );
        $stmt->execute([$sesionId, $inspectorId]);
        if (!$stmt->fetch()) return ['status' => 'error', 'message' => 'Sesión no encontrada o cerrada.'];

        $this->pdo->prepare(
            "INSERT INTO sesion_empresas (sesion_acceso_id, nombre_empresa, primera_parte, rfc, representante, direccion)
             VALUES (?, ?, ?, ?, ?, ?)"
        )->execute([
            $sesionId,
            $nombre,
            trim($payload['primera_parte'] ?? '') ?: null,
            trim($payload['rfc']           ?? '') ?: null,
            trim($payload['representante'] ?? '') ?: null,
            trim($payload['direccion']     ?? '') ?: null,
        ]);

        $id = (int)$this->pdo->lastInsertId();
        return ['status' => 'success', 'id' => $id, 'message' => 'Empresa agregada.'];
    }

    // ── INFO DE SESIÓN PARA PARTICIPANTE ──────────────────
    public function getSesionInfo(int $sesionId): array {
        $this->ensureParticipanteTables();

        $stmt = $this->pdo->prepare(
            "SELECT sesion_nombre, fecha_curso, COALESCE(modalidad,'PRESENCIAL') AS modalidad
               FROM curso_sesiones_acceso WHERE id = ? AND activa = 1"
        );
        $stmt->execute([$sesionId]);
        $sesion = $stmt->fetch();
        if (!$sesion) return ['status' => 'error', 'message' => 'Sesión no encontrada o cerrada.'];

        // Cursos habilitados
        $cursos = $this->pdo->prepare(
            "SELECT c.id, c.nombre FROM sesion_cursos sc
             JOIN cursos c ON c.id = sc.curso_id
             WHERE sc.sesion_acceso_id = ? ORDER BY c.nombre"
        );
        $cursos->execute([$sesionId]);

        // Empresas configuradas
        $empresas = $this->pdo->prepare(
            "SELECT id, nombre_empresa, primera_parte, rfc FROM sesion_empresas
             WHERE sesion_acceso_id = ? ORDER BY nombre_empresa"
        );
        $empresas->execute([$sesionId]);

        return [
            'status'        => 'success',
            'sesion_nombre' => $sesion['sesion_nombre'],
            'fecha_curso'   => $sesion['fecha_curso'],
            'cursos'        => $cursos->fetchAll(),
            'empresas'      => $empresas->fetchAll(),
        ];
    }

    // ── CERRAR SESIÓN DE ACCESO ────────────────────────────
    public function cerrarSesionAcceso(int $sesionId, int $inspectorId): array {
        $this->ensureParticipanteTables();
        $stmt = $this->pdo->prepare(
            "UPDATE curso_sesiones_acceso SET activa = 0 WHERE id = ? AND inspector_id = ?"
        );
        $stmt->execute([$sesionId, $inspectorId]);
        if ($stmt->rowCount() === 0) return ['status' => 'error', 'message' => 'Sesión no encontrada.'];
        return ['status' => 'success', 'message' => 'Acceso cerrado.'];
    }

    // ── LOGIN DE PARTICIPANTE (desde curso_sesiones_acceso) ─
    public function loginParticipante(string $identificador, string $password): ?array {
        $this->ensureParticipanteTables();
        $ident = strtoupper(trim($identificador));

        $stmt = $this->pdo->prepare(
            "SELECT id, sesion_nombre, password_hash, fecha_curso, created_at,
                    COALESCE(modalidad,'PRESENCIAL') AS modalidad
               FROM curso_sesiones_acceso WHERE identificador = ? AND activa = 1"
        );
        $stmt->execute([$ident]);
        $sesion = $stmt->fetch();

        if (!$sesion || !password_verify($password, $sesion['password_hash'])) return null;

        // Ya cerró sola (accesoCursoVigente). Se dice con todas sus letras, y
        // sólo a quien trae la contraseña del grupo: con «credenciales
        // inválidas» el participante creería que la escribió mal.
        if (!$this->accesoCursoVigente($sesion)) {
            return ['status' => 'error', 'message' =>
                'El acceso de esta sesión de curso ya cerró. Si aún necesitas registrarte, pide a tu instructor un acceso nuevo.'];
        }

        $token   = generarToken();
        $expires = date('Y-m-d H:i:s', time() + 7200);
        $this->pdo->prepare(
            "INSERT INTO sesion_acceso_tokens (token, sesion_acceso_id, expires_at) VALUES (?, ?, ?)"
        )->execute([$token, $sesion['id'], $expires]);

        return [
            'status'    => 'success',
            'rol'       => 'PARTICIPANTE',
            'nombre'    => $sesion['sesion_nombre'],
            'usuario'   => $ident,
            'sesion_id' => $sesion['id'],
            'token'     => $token,
        ];
    }

    /**
     * ¿La sesión de acceso de un curso sigue abierta para los participantes?
     *
     * Además de que el inspector no la haya cerrado (activa = 1), cierra sola
     * unos días después del curso: PARTICIPANTE_ACCESO_DIAS (7) en las
     * presenciales y PARTICIPANTE_ACCESO_DIAS_EN_LINEA (30) en las en línea,
     * donde cada quien presenta la evaluación a su ritmo. Antes seguía
     * abierta hasta que el inspector la cerraba; si se le olvidaba, o perdía
     * la pantalla (sólo ahí queda cuál abrió), el código y la contraseña que
     * se anotaron en el pizarrón servían para siempre: registrar gente o ver
     * los nombres del grupo días o meses después.
     *
     * Se cuenta desde la fecha del curso o desde que se abrió la sesión, la
     * que sea más tarde: una sesión que se abre hoy para un curso de la
     * semana pasada no nace cerrada. Con 0 en la configuración no hay cierre
     * automático (como antes). Lo usan el LOGIN y validarTokenParticipante,
     * así que los tokens de 2 h ya entregados también dejan de valer.
     */
    private function accesoCursoVigente(array $s): bool {
        $enLinea = strtoupper(trim((string)($s['modalidad'] ?? ''))) === 'EN_LINEA';
        $dias = $enLinea
            ? (defined('PARTICIPANTE_ACCESO_DIAS_EN_LINEA') ? (int)PARTICIPANTE_ACCESO_DIAS_EN_LINEA : 30)
            : (defined('PARTICIPANTE_ACCESO_DIAS') ? (int)PARTICIPANTE_ACCESO_DIAS : 7);
        if ($dias <= 0) return true;

        $desde = '';
        foreach ([(string)($s['fecha_curso'] ?? ''), substr((string)($s['created_at'] ?? ''), 0, 10)] as $f) {
            if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $f, $m)
                && checkdate((int)$m[2], (int)$m[3], (int)$m[1]) && $f > $desde) {
                $desde = $f;
            }
        }
        // Sin ninguna fecha válida no hay desde cuándo contar: se queda como
        // antes, abierta hasta que el inspector la cierre.
        if ($desde === '') return true;
        // Fechas de la base y de PHP en la misma zona (index.php la fija).
        return date('Y-m-d') <= date('Y-m-d', strtotime($desde . ' +' . $dias . ' days'));
    }

    // ── VALIDAR TOKEN DE PARTICIPANTE ─────────────────────
    public function validarTokenParticipante(string $token): ?array {
        $this->ensureParticipanteTables();
        $stmt = $this->pdo->prepare(
            "SELECT t.sesion_acceso_id, a.sesion_nombre, a.activa, a.fecha_curso, a.created_at,
                    COALESCE(a.modalidad,'PRESENCIAL') AS modalidad
             FROM sesion_acceso_tokens t
             JOIN curso_sesiones_acceso a ON a.id = t.sesion_acceso_id
             WHERE t.token = ? AND t.expires_at > NOW()"
        );
        $stmt->execute([$token]);
        $row = $stmt->fetch();
        if (!$row || !$row['activa'] || !$this->accesoCursoVigente($row)) return null;
        return [
            'id'            => (int)$row['sesion_acceso_id'],
            'rol'           => 'PARTICIPANTE',
            'sesion_nombre' => $row['sesion_nombre'],
            'modalidad'     => (string)($row['modalidad'] ?? 'PRESENCIAL'),
        ];
    }

    // ── OBTENER PARTICIPANTES EN SESIÓN ───────────────────
    /**
     * Quiénes ya se registraron en una sesión de curso: id, nombre, empresa y
     * curso. Nada más, a propósito.
     *
     * Lo piden PARTICIPANTE_MIS_DATOS —con la contraseña del grupo, que
     * comparten todos los asistentes— y la lista del inspector
     * (OBTENER_PARTICIPANTES_SESION). Antes devolvía también la CURP y la
     * identificación de todos: cualquiera del grupo veía los datos personales
     * de sus compañeros. Ninguna pantalla los usaba; la revisión de cada
     * participante sigue en Calidad, que sí tiene permiso de verlos.
     */
    public function getParticipantesEnSesion(int $sesionId): array {
        $this->ensureParticipanteTables();
        $stmt = $this->pdo->prepare(
            "SELECT p.id, p.nombre_completo,
                    p.empresa_nombre, c.nombre AS curso_nombre
             FROM sesion_acceso_participantes s
             JOIN participantes_cursos p ON p.id = s.participante_id
             LEFT JOIN cursos c ON c.id = p.curso_id
             WHERE s.sesion_acceso_id = ?
             ORDER BY p.nombre_completo"
        );
        $stmt->execute([$sesionId]);
        return $stmt->fetchAll();
    }

    // ── LOGIN ─────────────────────────────────────────────
    public function login(array $payload): array {
        $usuario = strtolower(trim($payload['usuario'] ?? ''));
        $pass    = trim($payload['password'] ?? '');
        $ip      = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';

        if (!$usuario || !$pass) {
            return ['status' => 'error', 'message' => 'Usuario y contraseña requeridos.'];
        }

        // ── Rate limiting ──────────────────────────────
        $this->ensureLoginIntentosTable();
        $blk = $this->pdo->prepare(
            "SELECT intentos, bloqueado_hasta FROM login_intentos WHERE usuario = ? LIMIT 1"
        );
        $blk->execute([$usuario]);
        $intento = $blk->fetch();
        if ($intento && $intento['bloqueado_hasta'] && $intento['bloqueado_hasta'] > date('Y-m-d H:i:s')) {
            $restan = strtotime($intento['bloqueado_hasta']) - time();
            // Se recorta a lo que marca la política actual. Así un bloqueo
            // guardado con la regla anterior —quince minutos de golpe— no deja
            // fuera un cuarto de hora a quien sólo escribió mal la contraseña:
            // en cuanto se despliega este cambio, la espera pasa a ser la nueva.
            $restan = max(1, min($restan, self::segundosDeBloqueo((int)$intento['intentos'])));
            return ['status' => 'error',
                'espera'  => $restan,
                'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($restan) . '.'];
        }

        try {
            // padre_activo: un sub-usuario sólo entra si la cuenta principal
            // de su cliente existe y está activa (SQL_PADRE_ACTIVO, helpers.php).
            $stmt = $this->pdo->prepare(
                "SELECT u.id, u.usuario, u.password_hash, u.rol, u.nombre, u.id_cliente, u.activo,
                        u.usuario_padre_id, u.permiso_sub, u.permiso_mantenimiento, u.permiso_rh,
                        u.roles_extra, COALESCE(" . SQL_PADRE_ACTIVO . ", 0) AS padre_activo
                 FROM usuarios u
                 LEFT JOIN usuarios p ON p.id = u.usuario_padre_id
                 WHERE u.usuario = ?"
            );
            $stmt->execute([$usuario]);
            $row = $stmt->fetch();
        } catch (\PDOException $e) {
            // Compatibilidad: columnas de sub-usuario aún no migradas
            $stmt = $this->pdo->prepare(
                "SELECT id, usuario, password_hash, rol, nombre, id_cliente, activo
                 FROM usuarios WHERE usuario = ?"
            );
            $stmt->execute([$usuario]);
            $row = $stmt->fetch();
        }

        // La contraseña se comprueba SIEMPRE y primero, exista o no la cuenta.
        // Antes el «&&» cortaba antes de password_verify cuando la cuenta no
        // existía o estaba inactiva, y la respuesta llegaba ~50 ms antes: por
        // el tiempo se sabía qué usuarios existen. El hash de relleno cuesta lo
        // mismo que uno real (hashRelleno).
        $hashVerificar = (string)($row['password_hash'] ?? '') ?: self::hashRelleno();
        $claveOk = password_verify($pass, $hashVerificar);
        $cuentaOk = $row && $row['activo'] && (int)($row['padre_activo'] ?? 1) === 1;
        $valido = $cuentaOk && $claveOk;

        // Migración silenciosa de MD5 heredado al primer login exitoso
        if (!$valido && $cuentaOk && strlen($row['password_hash']) === 32
            && $row['password_hash'] === md5($pass)) {
            $nuevoHash = password_hash($pass, PASSWORD_BCRYPT);
            $this->pdo->prepare("UPDATE usuarios SET password_hash = ? WHERE id = ?")->execute([$nuevoHash, $row['id']]);
            $valido = true;
        }

        if (!$valido) {
            // Si no existe usuario regular, intentar como sesión de participante
            if (!$row) {
                $partResult = $this->loginParticipante($usuario, $pass);
                if ($partResult) return $partResult;
            }
            // Si este fallo es el que activa la espera, se dice aquí mismo. Antes
            // había que volver a intentar para enterarse: el usuario veía
            // "credenciales inválidas", pulsaba otra vez y recién entonces le
            // aparecía el bloqueo.
            $espera = $this->registrarIntento($usuario, $ip, false);
            if ($espera > 0) {
                return ['status' => 'error', 'espera' => $espera,
                    'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($espera) . '.'];
            }
            return ['status' => 'error', 'message' => 'Credenciales inválidas.'];
        }

        $this->registrarIntento($usuario, $ip, true);
        return $this->abrirSesion($row, 'contraseña', (string)($payload['dispositivo'] ?? ''));
    }

    /**
     * Hash bcrypt de relleno para cuando la cuenta no existe, del mismo costo
     * que los que guarda password_hash() en esta instalación (10 hasta PHP 8.3,
     * 12 desde PHP 8.4): verificarlo tarda lo mismo que verificar uno real.
     */
    private static function hashRelleno(): string {
        $costo = defined('PASSWORD_BCRYPT_DEFAULT_COST') ? (int)PASSWORD_BCRYPT_DEFAULT_COST : 10;
        return $costo >= 12
            ? '$2y$12$xZaEEZNym40OnFvZ51ZTPeQoL/z3dm8s6GgszUdvgNHz3y/reeMOa'
            : '$2y$10$4.RjoFaHEwyvJ02qY9PWiO237kXDVf2DSiTJe/iFtiDkQwfNBVEvu';
    }

    /**
     * Comprueba la contraseña de la cuenta de una sesión ya abierta. La pide el
     * alta de un acceso con huella, rostro o Windows Hello (Dispositivos.php):
     * ese acceso no vence y abre sesiones nuevas, así que no basta con tener
     * un token —que pudo robarse— para crearlo.
     *
     * Cuenta como intento de inicio de sesión: un fallo suma a la misma espera
     * por intentos que el LOGIN, y con la espera vigente ni se revisa. Así no
     * sirve para tantear contraseñas con un token en la mano.
     *
     * @return array ['ok' => bool, 'message' => …, 'espera' => segundos]
     */
    public function verificarClaveCuenta(array $usr, string $password): array {
        $pass    = trim($password);                       // igual que el LOGIN
        $usuario = strtolower(trim((string)($usr['usuario'] ?? '')));
        $id      = (int)($usr['id'] ?? 0);
        if ($pass === '') return ['ok' => false, 'message' => 'Escribe tu contraseña.'];
        if ($usuario === '' || $id <= 0) return ['ok' => false, 'message' => 'Sesión no válida.'];
        $ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';

        $this->ensureLoginIntentosTable();
        $blk = $this->pdo->prepare("SELECT intentos, bloqueado_hasta FROM login_intentos WHERE usuario = ? LIMIT 1");
        $blk->execute([$usuario]);
        $intento = $blk->fetch();
        if ($intento && $intento['bloqueado_hasta'] && $intento['bloqueado_hasta'] > date('Y-m-d H:i:s')) {
            $restan = max(1, min(strtotime($intento['bloqueado_hasta']) - time(),
                                 self::segundosDeBloqueo((int)$intento['intentos'])));
            return ['ok' => false, 'espera' => $restan,
                    'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($restan) . '.'];
        }

        $st = $this->pdo->prepare("SELECT password_hash FROM usuarios WHERE id = ? AND activo = 1");
        $st->execute([$id]);
        $hash = (string)($st->fetchColumn() ?: '');
        $ok = password_verify($pass, $hash !== '' ? $hash : self::hashRelleno());
        // Cuentas con el MD5 heredado (se migran al entrar por el LOGIN).
        if (!$ok && strlen($hash) === 32 && hash_equals($hash, md5($pass))) $ok = true;

        if (!$ok) {
            $espera = $this->registrarIntento($usuario, $ip, false);
            return $espera > 0
                ? ['ok' => false, 'espera' => $espera,
                   'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($espera) . '.']
                : ['ok' => false, 'message' => 'La contraseña no es correcta.'];
        }
        $this->registrarIntento($usuario, $ip, true);
        return ['ok' => true];
    }

    /**
     * La cuenta, con lo que hace falta para abrirle sesión, si está activa.
     * La usa el acceso con huella, rostro o Windows Hello (Dispositivos.php),
     * que ya comprobó la identidad por su lado.
     */
    public function filaParaSesion(int $id): ?array {
        try {
            // Un sub-usuario cuyo cliente se dio de baja tampoco entra por aquí.
            $st = $this->pdo->prepare(
                "SELECT u.id, u.usuario, u.rol, u.nombre, u.id_cliente, u.activo, u.usuario_padre_id, u.permiso_sub,
                        u.permiso_mantenimiento, u.permiso_rh, u.roles_extra
                 FROM usuarios u
                 LEFT JOIN usuarios p ON p.id = u.usuario_padre_id
                 WHERE u.id = ? AND u.activo = 1 AND " . SQL_PADRE_ACTIVO
            );
            $st->execute([$id]);
        } catch (\PDOException $e) {
            $st = $this->pdo->prepare("SELECT id, usuario, rol, nombre, id_cliente, activo FROM usuarios WHERE id = ? AND activo = 1");
            $st->execute([$id]);
        }
        $row = $st->fetch();
        return $row ?: null;
    }

    /**
     * Abre una sesión para la cuenta y devuelve lo que la pantalla guarda.
     *
     * Cada sesión queda además en sesiones_usuario, con su propio vencimiento.
     * Antes la cuenta tenía un solo token: entrar en la computadora cerraba la
     * sesión del teléfono, y lo que el inspector tenía por enviar desde campo
     * se quedaba atorado. Ahora cada dispositivo conserva la suya.
     */
    public function abrirSesion(array $row, string $origen = 'contraseña', string $dispositivo = ''): array {
        $usuario = strtolower(trim((string)$row['usuario']));
        // Generar token y guardarlo
        $token   = generarToken();
        $expires = date('Y-m-d H:i:s', time() + TOKEN_TTL);

        // Cada sesión empieza con el rol principal. Si no se reiniciara, quien
        // cerró sesión trabajando como CERTIFICACIONES volvería a entrar ahí sin
        // haberlo pedido, y el rol con el que trabaja dejaría de ser una
        // decisión suya.
        $roles = $this->rolesDe($row);
        try {
            $this->pdo->prepare(
                "UPDATE usuarios SET session_token = ?, token_expires = ?, ultimo_acceso = NOW(),
                                     rol_activo = ? WHERE id = ?"
            )->execute([$token, $expires, $row['rol'], $row['id']]);
        } catch (\Throwable $e) {
            // La columna puede no existir todavía: el acceso no se detiene por eso.
            $this->pdo->prepare(
                "UPDATE usuarios SET session_token = ?, token_expires = ?, ultimo_acceso = NOW() WHERE id = ?"
            )->execute([$token, $expires, $row['id']]);
        }
        if (count($roles) > 1) $this->anotarRol($row, null, (string)$row['rol'], 'ingreso');
        self::anotarSesion($this->pdo, $token, (int)$row['id'], $origen, $dispositivo, $expires, (string)$row['rol']);

        $esSub = !empty($row['usuario_padre_id']);
        return [
            'status'        => 'success',
            'rol'           => $row['rol'],
            'roles'         => $roles,
            'nombre'        => $row['nombre'],
            'usuario'       => $usuario,
            'id_cliente'    => $row['id_cliente'] ?? '',
            'token'         => $token,
            'es_subusuario' => $esSub,
            'permiso_sub'   => $esSub ? ($row['permiso_sub'] ?? 'gestion') : null,
            'permiso_mantenimiento' => $esSub ? (int)($row['permiso_mantenimiento'] ?? 0) : 1,
            // Cuenta principal: siempre ve RH. Sub-usuario: solo si se le dio el permiso.
            'permiso_rh'    => $esSub ? (int)($row['permiso_rh'] ?? 0) : 1,
        ];
    }


    /* ── Sesiones por dispositivo ─────────────────────────────── */
    public static function asegurarTablaSesiones(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        // cerrarSesiones puede llamarse con una transacción abierta (baja o
        // cambio de clave dentro de otra operación): ahí sólo se comprueba que
        // la tabla exista, porque crearla confirmaría esa transacción.
        if ($pdo->inTransaction()) {
            $pdo->query("SELECT 1 FROM sesiones_usuario LIMIT 0");
            $hecho[$k] = true;
            return;
        }
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS sesiones_usuario (
               token       VARCHAR(100) NOT NULL PRIMARY KEY,
               usuario_id  INT          NOT NULL,
               origen      VARCHAR(20)  NOT NULL DEFAULT '',
               dispositivo VARCHAR(120) NOT NULL DEFAULT '',
               ip          VARCHAR(45)  NULL,
               rol_activo  VARCHAR(30)  NULL,
               creado      DATETIME     NOT NULL,
               expira      DATETIME     NOT NULL,
               KEY idx_usuario (usuario_id),
               KEY idx_expira (expira)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        $hecho[$k] = true;
    }

    private static function anotarSesion(PDO $pdo, string $token, int $usuarioId, string $origen, string $dispositivo, string $expira, string $rol): void {
        try {
            self::asegurarTablaSesiones($pdo);
            $pdo->prepare("DELETE FROM sesiones_usuario WHERE expira < ?")->execute([date('Y-m-d H:i:s')]);
            $pdo->prepare(
                "INSERT INTO sesiones_usuario (token, usuario_id, origen, dispositivo, ip, rol_activo, creado, expira) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$token, $usuarioId, mb_substr($origen, 0, 20), mb_substr(trim(strip_tags($dispositivo)), 0, 120),
                        mb_substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45), $rol, date('Y-m-d H:i:s'), $expira]);
        } catch (\Throwable $e) {
            // Sin la tabla, la sesión sigue valiendo por usuarios.session_token.
            error_log('[Auth] sesiones_usuario: ' . $e->getMessage());
        }
    }

    /**
     * Cierra todas las sesiones abiertas de la cuenta (contraseña nueva, baja,
     * eliminación) y le retira los accesos con huella, rostro o Windows Hello.
     *
     * Los accesos de dispositivo no dependen de la contraseña: sin retirarlos,
     * quien hubiera activado uno con una sesión robada seguía entrando después
     * del cambio de clave, y al reactivar una cuenta dada de baja volvían a
     * servir solos. La persona los activa otra vez tras entrar con su clave.
     *
     * $conservar: el token de la sesión que hace el cambio, para no sacar al
     * administrador que se cambia su propia contraseña (sus otras sesiones sí
     * se cierran).
     *
     * Cada paso va por separado: una tabla que todavía no existe en esta base
     * no impide cerrar lo demás.
     */
    public static function cerrarSesiones(PDO $pdo, int $usuarioId, ?string $conservar = null): void {
        if ($usuarioId <= 0) return;
        $conservar = trim((string)$conservar);
        $c = $conservar !== '';
        try { self::asegurarTablaSesiones($pdo); } catch (\Throwable $e) { /* se intenta igual */ }
        $pasos = [
            $c ? ["UPDATE usuarios SET session_token = NULL, token_expires = NULL
                    WHERE id = ? AND (session_token IS NULL OR session_token <> ?)", [$usuarioId, $conservar]]
               : ["UPDATE usuarios SET session_token = NULL, token_expires = NULL WHERE id = ?", [$usuarioId]],
            $c ? ["DELETE FROM sesiones_usuario WHERE usuario_id = ? AND token <> ?", [$usuarioId, $conservar]]
               : ["DELETE FROM sesiones_usuario WHERE usuario_id = ?", [$usuarioId]],
            // Enlaces de descarga ya firmados por esas sesiones.
            $c ? ["DELETE FROM tickets_descarga WHERE usuario_id = ? AND token <> ?", [$usuarioId, $conservar]]
               : ["DELETE FROM tickets_descarga WHERE usuario_id = ?", [$usuarioId]],
            // Vistas del portal abiertas desde Administración sobre esta cuenta.
            ["DELETE FROM sesiones_vista WHERE usuario_id = ?", [$usuarioId]],
            ["UPDATE accesos_dispositivo SET activo = 0 WHERE usuario_id = ? AND activo = 1", [$usuarioId]],
        ];
        // Y las que ESTA cuenta abrió como administrador sobre el portal de un
        // cliente (sesiones_vista.admin guarda su usuario). Quien le robó la
        // sesión pudo abrir una; con la clave cambiada o la cuenta dada de
        // baja ya no debe seguir viendo ese portal hasta que la vista venza.
        // Si el administrador se cambia su propia clave, sus vistas también
        // se cierran: la tabla no dice desde qué sesión se abrió cada una, y
        // volver a abrirla es un clic. El usuario se busca aparte y va como
        // parámetro: las dos tablas no tienen la misma intercalación.
        try {
            $st = $pdo->prepare("SELECT usuario FROM usuarios WHERE id = ?");
            $st->execute([$usuarioId]);
            $nombreCuenta = (string)($st->fetchColumn() ?: '');
            if ($nombreCuenta !== '') $pasos[] = ["DELETE FROM sesiones_vista WHERE admin = ?", [$nombreCuenta]];
        } catch (\Throwable $e) {
            error_log('[Auth] cerrarSesiones (vistas abiertas): ' . $e->getMessage());
        }
        foreach ($pasos as [$sql, $params]) {
            try {
                $pdo->prepare($sql)->execute($params);
            } catch (\Throwable $e) {
                // Tabla todavía no creada en esta base (42S02): ahí no hay nada
                // que cerrar. Cualquier otra falla se anota.
                if (!($e instanceof \PDOException && (string)$e->getCode() === '42S02')) {
                    error_log('[Auth] cerrarSesiones: ' . $e->getMessage());
                }
            }
        }
    }

    /**
     * Cuánto hay que esperar tras el enésimo fallo.
     *
     * Antes era un valor fijo de quince minutos. Castigaba igual a quien
     * escribió mal su contraseña que a quien está tanteando, y en la práctica
     * lo que hacía era dejar a la gente fuera de su propio sistema a media
     * jornada.
     *
     * La espera ahora crece: los primeros fallos cuestan segundos, y sólo
     * quien insiste llega a los minutos. Para una persona que se equivocó es
     * un tropiezo; para quien prueba contraseñas en serie, cada ronda de cinco
     * intentos le cuesta más que la anterior, que es lo que vuelve inviable
     * tantear. El tope lo fija LOGIN_BLOQUEO_MIN.
     */
    private static function segundosDeBloqueo(int $intentos): int {
        $max = defined('LOGIN_MAX_INTENTOS') ? (int)LOGIN_MAX_INTENTOS : 5;
        $max = max(1, $max);
        // Cuántos bloqueos lleva: el primero al llegar a $max fallos.
        $ronda = max(1, $intentos - $max + 1);

        $escalera = [10, 30, 120, 300, 900];   // 10s · 30s · 2min · 5min · 15min
        $seg = $escalera[min($ronda, count($escalera)) - 1];

        $topeMin = defined('LOGIN_BLOQUEO_MIN') ? (int)LOGIN_BLOQUEO_MIN : 15;
        $tope    = max(5, $topeMin * 60);
        return min($seg, $tope);
    }

    /** "Espera 10 segundos" / "Espera 2 minutos", sin decir "1 minuto(s)". */
    private static function textoEspera(int $segundos): string {
        if ($segundos < 60) return "Espera $segundos segundo" . ($segundos === 1 ? '' : 's');
        $min = (int)ceil($segundos / 60);
        return "Espera $min minuto" . ($min === 1 ? '' : 's');
    }

    private function ensureLoginIntentosTable(): void {
        $this->pdo->exec("
            CREATE TABLE IF NOT EXISTS login_intentos (
              id              INT AUTO_INCREMENT PRIMARY KEY,
              usuario         VARCHAR(50) NOT NULL,
              intentos        TINYINT UNSIGNED NOT NULL DEFAULT 0,
              bloqueado_hasta DATETIME NULL,
              ultima_vez      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              UNIQUE KEY uk_usuario (usuario)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
    }

    /** Minutos de calma tras los cuales la cuenta de fallos vuelve a empezar. */
    private const OLVIDO_MIN = 15;

    /** @return int Segundos de espera que deja este intento; 0 si no bloquea. */
    private function registrarIntento(string $usuario, string $ip, bool $exitoso): int {
        if ($exitoso) {
            $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$usuario]);
            return 0;
        }
        $maxIntentos = defined('LOGIN_MAX_INTENTOS') ? (int)LOGIN_MAX_INTENTOS : 5;

        // Los fallos se olvidan tras un rato sin intentos. Sin esto, la cuenta
        // nunca bajaba: cuatro errores sueltos en semanas distintas dejaban a
        // la persona a un tropiezo del bloqueo, sin que nada lo justificara.
        // No se borra un bloqueo que siga vigente.
        $this->pdo->prepare(
            "DELETE FROM login_intentos
              WHERE usuario = ?
                AND (bloqueado_hasta IS NULL OR bloqueado_hasta < NOW())
                AND ultima_vez < DATE_SUB(NOW(), INTERVAL " . self::OLVIDO_MIN . " MINUTE)"
        )->execute([$usuario]);

        // Cuántos fallos van a quedar tras este, para saber qué espera toca.
        $st = $this->pdo->prepare("SELECT intentos FROM login_intentos WHERE usuario = ? LIMIT 1");
        $st->execute([$usuario]);
        $intentos = (int)($st->fetchColumn() ?: 0) + 1;

        $segundos = $intentos >= $maxIntentos ? self::segundosDeBloqueo($intentos) : 0;

        $this->pdo->prepare("
            INSERT INTO login_intentos (usuario, intentos, bloqueado_hasta)
            VALUES (?, 1, NULL)
            ON DUPLICATE KEY UPDATE
              intentos        = intentos + 1,
              bloqueado_hasta = IF(? > 0, DATE_ADD(NOW(), INTERVAL ? SECOND), NULL)
        ")->execute([$usuario, $segundos, $segundos]);

        return $segundos;
    }

    // ── CREAR USUARIO ──────────────────────────────────────
    public function crearUsuario(array $payload): array {
        $usuario    = strtolower(trim($payload['usuario']    ?? ''));
        $password   = trim($payload['password']  ?? '');
        $rol        = strtoupper(trim($payload['rol']       ?? ''));
        $nombre     = trim($payload['nombre']    ?? '');
        $idCliente  = $this->normalizarIdCliente($payload['id_cliente'] ?? '');

        if (!$usuario || !$password || !$rol || !$nombre) {
            return ['status' => 'error', 'message' => 'Todos los campos son obligatorios.'];
        }
        if (!in_array($rol, $this->rolesValidos(), true)) {
            return ['status' => 'error', 'message' => 'Rol inválido.'];
        }
        if ($rol === 'CLIENTE' && !$idCliente) {
            return ['status' => 'error', 'message' => 'id_cliente obligatorio para rol CLIENTE.'];
        }

        // Verificar duplicado
        $stmt = $this->pdo->prepare("SELECT id FROM usuarios WHERE usuario = ?");
        $stmt->execute([$usuario]);
        if ($stmt->fetch()) {
            return ['status' => 'error', 'message' => "El usuario '{$usuario}' ya existe."];
        }

        $registroStps = trim($payload['registro_stps'] ?? '');
        $hash = password_hash($password, PASSWORD_BCRYPT);
        $this->asegurarAnchoIdCliente($idCliente);
        // Una cuenta de cliente no acumula roles del personal: es otra frontera.
        // Tampoco la de control de accesos: sólo toma fotos en la caseta.
        $extra = in_array($rol, ['CLIENTE', 'ACCESOS'], true) ? null
               : $this->normalizarRolesExtra($payload['roles_extra'] ?? [], $rol);
        try {
            $this->pdo->prepare(
                "INSERT INTO usuarios (usuario, password_hash, rol, nombre, id_cliente, activo, registro_stps, roles_extra)
                 VALUES (?, ?, ?, ?, ?, 1, ?, ?)"
            )->execute([$usuario, $hash, $rol, $nombre, $idCliente ?: null, $registroStps ?: null, $extra]);
        } catch (\Throwable $e) {
            // La columna puede no existir todavía: vale más dar de alta la
            // cuenta sin sus roles adicionales que no darla de alta.
            $this->pdo->prepare(
                "INSERT INTO usuarios (usuario, password_hash, rol, nombre, id_cliente, activo, registro_stps)
                 VALUES (?, ?, ?, ?, ?, 1, ?)"
            )->execute([$usuario, $hash, $rol, $nombre, $idCliente ?: null, $registroStps ?: null]);
            error_log('[Auth] crearUsuario roles_extra: ' . $e->getMessage());
        }

        return ['status' => 'success', 'message' => 'Usuario creado correctamente.'];
    }

    // ── EDITAR USUARIO ─────────────────────────────────────
    public function editarUsuario(array $payload, string $usuarioEditor): array {
        // Aceptar búsqueda por id o por usuario
        $row = $this->cuentaPorIdOUsuario($payload);
        if ($row === null) return ['status' => 'error', 'message' => 'id o usuario requerido.'];
        if (!$row) return ['status' => 'error', 'message' => 'Usuario no encontrado.'];

        $rolActual = (string)($row['rol'] ?? '');

        // La contraseña se recorta igual que en el LOGIN y en el alta: con un
        // espacio pegado al final (copiada de un mensaje) se guardaba un hash
        // que ninguna forma de escribirla podía igualar, y la cuenta quedaba
        // sin acceso. El mínimo es el mismo que ya pide el panel.
        $clave = is_scalar($payload['password'] ?? null) ? trim((string)$payload['password']) : '';
        if ($clave !== '' && mb_strlen($clave) < 6) {
            return ['status' => 'error', 'message' => 'La contraseña debe tener al menos 6 caracteres.'];
        }

        // Cómo queda la cuenta después de esta edición.
        $rolFinal    = isset($payload['rol']) ? strtoupper(trim((string)$payload['rol'])) : $rolActual;
        $activoAntes = (int)($row['activo'] ?? 1) === 1;
        $activoFinal = isset($payload['activo']) ? (bool)$payload['activo'] : $activoAntes;
        $extraFinal  = array_key_exists('roles_extra', $payload)
            ? (in_array($rolFinal, ['CLIENTE', 'ACCESOS'], true) ? null
               : $this->normalizarRolesExtra($payload['roles_extra'], $rolFinal))
            : ($row['roles_extra'] ?? null);

        // Que nunca quede el sistema sin quien lo administre, ni un
        // administrador se deje fuera a sí mismo por un clic.
        $eraAdmin  = $activoAntes && $this->tieneRolAdmin($rolActual, $row['roles_extra'] ?? null);
        $seraAdmin = $activoFinal && $this->tieneRolAdmin($rolFinal, $extraFinal);
        if ($eraAdmin && !$seraAdmin) {
            $negativa = $this->negativaQuitarAdmin($row, $usuarioEditor);
            if ($negativa) return $negativa;
        }

        $sets   = [];
        $params = [];

        if (isset($payload['nombre'])) {
            $sets[] = 'nombre = ?';
            $params[] = trim($payload['nombre']);
        }
        if (isset($payload['rol'])) {
            $rol = strtoupper(trim($payload['rol']));
            if (!in_array($rol, $this->rolesValidos(), true)) return ['status' => 'error', 'message' => 'Rol inválido.'];
            $sets[] = 'rol = ?';
            $params[] = $rol;
        }
        if (isset($payload['id_cliente'])) {
            $idCliente = $this->normalizarIdCliente($payload['id_cliente']);
            $this->asegurarAnchoIdCliente($idCliente);
            $sets[] = 'id_cliente = ?';
            $params[] = $idCliente !== '' ? $idCliente : null;
        }
        if (isset($payload['activo'])) {
            $sets[] = 'activo = ?';
            $params[] = $payload['activo'] ? 1 : 0;
        }
        if ($clave !== '') {
            $sets[] = 'password_hash = ?';
            $params[] = password_hash($clave, PASSWORD_BCRYPT);
        }
        if (array_key_exists('registro_stps', $payload)) {
            $sets[] = 'registro_stps = ?';
            $params[] = trim($payload['registro_stps']) ?: null;
        }
        if (array_key_exists('roles_extra', $payload)) {
            // Contra el rol que quede, no contra el que tenía: si en la misma
            // edición se le cambia el principal, el adicional repetido sobra.
            $sets[]   = 'roles_extra = ?';
            $params[] = $extraFinal;
            // El rol en uso tiene que seguir siendo uno de los suyos. Sin esto,
            // quitarle un rol adicional dejaría trabajando en ese módulo a quien
            // ya lo tuviera puesto hasta que cerrara sesión.
            $sets[]   = 'rol_activo = NULL';
        }

        if (empty($sets)) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $params[] = $row['id'];
        $sql = "UPDATE usuarios SET " . implode(', ', $sets) . " WHERE id = ?";
        $this->pdo->prepare($sql)->execute($params);

        if ($clave !== '') {
            // Contraseña nueva: se cierran las sesiones abiertas con la anterior
            // y se retiran los accesos de dispositivo. Antes el token viejo
            // seguía valiendo hasta 8 horas —el teléfono perdido seguía
            // entrando—, aunque cerrarSesiones existía justo para esto. Si el
            // administrador se cambia la suya, conserva la sesión desde la que
            // lo hace.
            $propia = $this->esLaMismaCuenta($row, $usuarioEditor);
            self::cerrarSesiones($this->pdo, (int)$row['id'],
                $propia && function_exists('avbaTokenSesionActual') ? avbaTokenSesionActual() : null);

            // Con contraseña nueva, la cuenta deja de estar bloqueada por los
            // intentos fallidos con la anterior: quien la tenía mal no tiene por
            // qué esperar a que se le pase el castigo para entrar con la buena.
            try {
                $nom = strtolower(trim((string)($row['usuario'] ?? '')));
                if ($nom !== '') {
                    $this->ensureLoginIntentosTable();
                    $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$nom]);
                }
            } catch (\Throwable $e) { /* el bloqueo vence solo */ }
        }
        if ($activoAntes && !$activoFinal) {
            // Baja desde «Editar»: igual que desactivarUsuario.
            self::cerrarSesiones($this->pdo, (int)$row['id']);
        }

        return ['status' => 'success', 'message' => 'Usuario actualizado.'];
    }

    /**
     * La cuenta que indica el panel, por id o por nombre de usuario: id,
     * usuario, rol, activo y roles_extra. null si no se indicó ninguna; false
     * si no existe.
     */
    private function cuentaPorIdOUsuario(array $payload) {
        if (!empty($payload['id'])) {
            $donde = 'id = ?';
            $valor = (int)$payload['id'];
        } else {
            $valor = strtolower(trim((string)($payload['usuario'] ?? '')));
            if ($valor === '') return null;
            $donde = 'usuario = ?';
        }
        try {
            $st = $this->pdo->prepare("SELECT id, usuario, rol, activo, roles_extra FROM usuarios WHERE $donde");
            $st->execute([$valor]);
        } catch (\PDOException $e) {
            // Sin la columna del multi-rol todavía.
            $st = $this->pdo->prepare("SELECT id, usuario, rol, activo FROM usuarios WHERE $donde");
            $st->execute([$valor]);
        }
        return $st->fetch() ?: false;
    }

    /** ¿Tiene la cuenta el rol ADMIN, como principal o como adicional? */
    private function tieneRolAdmin(string $rol, ?string $rolesExtra): bool {
        return in_array('ADMIN', $this->rolesDe(['rol' => $rol, 'roles_extra' => $rolesExtra]), true);
    }

    /** ¿Es $row la cuenta de quien hace la petición? */
    private function esLaMismaCuenta(array $row, ?string $usuarioActual): bool {
        $u = strtolower(trim((string)$usuarioActual));
        return $u !== '' && $u === strtolower(trim((string)($row['usuario'] ?? '')));
    }

    /**
     * La negativa a dejar a $row sin rol de administrador (baja o cambio de
     * rol), o null si se puede. No se permite sobre la propia cuenta —el
     * administrador quedaba fuera al instante— ni si es la última cuenta
     * activa con ADMIN: nadie podría reactivarla sin entrar a la base.
     */
    private function negativaQuitarAdmin(array $row, ?string $usuarioActual): ?array {
        if ($this->esLaMismaCuenta($row, $usuarioActual)) {
            return ['status' => 'error', 'message' =>
                'No puedes desactivar tu propia cuenta ni quitarte el rol de administrador. Pídeselo a otro administrador.'];
        }
        if ($this->otrosAdminsActivos((int)$row['id']) === 0) {
            return ['status' => 'error', 'message' =>
                'Es la única cuenta de administrador activa: sin ella nadie podría administrar el sistema. '
                . 'Da primero el rol de administrador a otra cuenta.'];
        }
        return null;
    }

    /** Cuántas cuentas activas, además de $exceptoId, tienen el rol ADMIN. */
    private function otrosAdminsActivos(int $exceptoId): int {
        try {
            // LIKE es sólo un primer filtro (también trae ADMINISTRATIVO); el
            // rol exacto lo decide rolesDe, igual que al entrar.
            $st = $this->pdo->prepare(
                "SELECT rol, roles_extra FROM usuarios
                 WHERE activo = 1 AND id <> ? AND (rol = 'ADMIN' OR roles_extra LIKE '%ADMIN%')"
            );
            $st->execute([$exceptoId]);
            $n = 0;
            foreach ($st->fetchAll() as $r) {
                if ($this->tieneRolAdmin((string)$r['rol'], $r['roles_extra'] ?? null)) $n++;
            }
            return $n;
        } catch (\PDOException $e) {
            $st = $this->pdo->prepare("SELECT COUNT(*) FROM usuarios WHERE activo = 1 AND id <> ? AND rol = 'ADMIN'");
            $st->execute([$exceptoId]);
            return (int)$st->fetchColumn();
        }
    }

    /**
     * Quién hace la petición en curso, por el token con que llegó
     * (avbaTokenSesionActual). Para los métodos a los que el router todavía
     * no les pasa la cuenta.
     */
    private function usuarioDeLaPeticion(): ?array {
        $tok = function_exists('avbaTokenSesionActual') ? avbaTokenSesionActual() : null;
        if (!$tok) return null;
        try {
            return validarToken($this->pdo, $tok);
        } catch (\Throwable $e) {
            return null;
        }
    }

    /**
     * Cambia el rol con el que la sesión está trabajando.
     *
     * No da permisos: sólo elige cuál de los que la cuenta YA tiene está en uso.
     * Un rol que no esté en su lista se rechaza, de modo que manipular la
     * petición no sirve de nada.
     */
    public function cambiarRol(array $usr, string $destino, ?string $token = null): array {
        $destino = strtoupper(trim($destino));
        if ($destino === '') return ['status' => 'error', 'message' => 'Indica el módulo.'];

        $st = $this->pdo->prepare(
            "SELECT id, usuario, nombre, rol, roles_extra, rol_activo FROM usuarios WHERE id = ?"
        );
        $st->execute([(int)($usr['id'] ?? 0)]);
        $row = $st->fetch();
        if (!$row) return ['status' => 'error', 'message' => 'Sesión no válida.'];

        $roles = $this->rolesDe($row);
        if (!in_array($destino, $roles, true)) {
            return ['status' => 'error', 'message' => 'Tu cuenta no tiene acceso a ese módulo.'];
        }

        // El rol de ESTA sesión: con varias abiertas (teléfono y computadora),
        // cambiar de módulo en una no cambia la otra.
        $desde = (string)($usr['rol'] ?? '') ?: (string)($row['rol_activo'] ?: $row['rol']);
        if ($desde !== $destino) {
            $this->pdo->prepare("UPDATE usuarios SET rol_activo = ? WHERE id = ?")
                ->execute([$destino, $row['id']]);
            if ($token) {
                try {
                    $this->pdo->prepare("UPDATE sesiones_usuario SET rol_activo = ? WHERE token = ? AND usuario_id = ?")
                        ->execute([$destino, $token, $row['id']]);
                } catch (\Throwable $e) { /* sin tabla de sesiones: vale el de la cuenta */ }
            }
            $this->anotarRol($row, $desde, $destino, 'cambio');
        }

        return [
            'status'  => 'success',
            'rol'     => $destino,
            'roles'   => $roles,
            'message' => 'Ahora trabajas como ' . $destino . '.',
        ];
    }

    /**
     * Bitácora de con qué rol ha entrado cada quien.
     *
     * Responde la pregunta que el registro de cada módulo no contesta: los
     * módulos guardan QUIÉN hizo cada cosa, esto guarda con qué sombrero.
     */
    public function bitacoraRoles(array $filtros = []): array {
        $where  = [];
        $params = [];

        $u = trim((string)($filtros['usuario'] ?? ''));
        if ($u !== '') { $where[] = 'usuario LIKE ?'; $params[] = '%' . $u . '%'; }

        $r = strtoupper(trim((string)($filtros['rol'] ?? '')));
        if ($r !== '') { $where[] = 'rol_hacia = ?'; $params[] = $r; }

        $desde = trim((string)($filtros['desde'] ?? ''));
        if ($desde !== '') { $where[] = 'fecha >= ?'; $params[] = $desde . ' 00:00:00'; }

        $hasta = trim((string)($filtros['hasta'] ?? ''));
        if ($hasta !== '') { $where[] = 'fecha <= ?'; $params[] = $hasta . ' 23:59:59'; }

        $limite = min(500, max(1, (int)($filtros['limite'] ?? 100)));
        $sql = "SELECT id, usuario, nombre, rol_desde, rol_hacia, evento, ip,
                       DATE_FORMAT(fecha, '%d/%m/%Y %H:%i') AS fecha_fmt
                FROM bitacora_roles"
             . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
             . " ORDER BY fecha DESC, id DESC LIMIT " . $limite;

        try {
            $st = $this->pdo->prepare($sql);
            $st->execute($params);
            return ['status' => 'success', 'data' => $st->fetchAll(PDO::FETCH_ASSOC)];
        } catch (\Throwable $e) {
            return ['status' => 'error', 'message' => 'No se pudo leer la bitácora de accesos.'];
        }
    }

    // ── DESACTIVAR USUARIO ─────────────────────────────────
    /**
     * Da de baja una cuenta: deja de poder entrar y se le cierran en el acto
     * las sesiones abiertas y los accesos de dispositivo (cerrarSesiones).
     * Antes sólo se marcaba inactiva: el token abierto dejaba de validar, pero
     * los accesos con huella volvían a servir en cuanto se reactivaba.
     *
     * No se permite desactivar la propia cuenta ni la última de administrador
     * (negativaQuitarAdmin). $usuarioActual es quien lo pide; si el router no
     * lo pasa, se toma de la sesión de la petición.
     */
    public function desactivarUsuario(array $payload, ?string $usuarioActual = null): array {
        $row = $this->cuentaPorIdOUsuario($payload);
        if ($row === null) return ['status' => 'error', 'message' => 'id o usuario requerido.'];
        if (!$row) return ['status' => 'error', 'message' => 'Usuario no encontrado.'];

        if ($usuarioActual === null) {
            $quien = $this->usuarioDeLaPeticion();
            $usuarioActual = $quien['usuario'] ?? null;
        }
        if ((int)($row['activo'] ?? 1) === 1) {
            // Nadie se desactiva a sí mismo, aunque no sea administrador.
            if ($this->esLaMismaCuenta($row, $usuarioActual)
                || $this->tieneRolAdmin((string)($row['rol'] ?? ''), $row['roles_extra'] ?? null)) {
                $negativa = $this->negativaQuitarAdmin($row, $usuarioActual);
                if ($negativa) return $negativa;
            }
            $this->pdo->prepare("UPDATE usuarios SET activo = 0 WHERE id = ?")->execute([(int)$row['id']]);
        }
        // También si ya estaba inactiva: así una baja repetida termina de
        // cerrar lo que hubiera quedado abierto.
        self::cerrarSesiones($this->pdo, (int)$row['id']);
        return ['status' => 'success', 'message' => 'Usuario desactivado.'];
    }

    // ── LISTAR USUARIOS ────────────────────────────────────
    public function listarUsuarios(): array {
        $base = "SELECT id, usuario, rol, nombre, id_cliente, activo,
                        DATE_FORMAT(fecha_alta, '%d/%m/%Y %H:%i') AS fecha_alta,
                        DATE_FORMAT(ultimo_acceso, '%d/%m/%Y %H:%i') AS ultimo_acceso,
                        firma_imagen,
                        COALESCE(registro_stps,'') AS registro_stps";
        try {
            $stmt = $this->pdo->query($base . ", COALESCE(roles_extra,'') AS roles_extra
                                       FROM usuarios ORDER BY id");
        } catch (\Throwable $e) {
            // Si la migración no corrió, la lista de usuarios no puede quedarse
            // en blanco: se devuelve sin la columna nueva.
            $stmt = $this->pdo->query($base . " FROM usuarios ORDER BY id");
        }
        $rows = $stmt->fetchAll();
        // Cuántos dispositivos entran a cada cuenta con huella, rostro o Windows Hello
        $disp = class_exists('Dispositivos') ? (new Dispositivos($this->pdo))->conteos() : [];
        foreach ($rows as &$r) {
            $r['dispositivos'] = $disp[(int)$r['id']] ?? 0;
            // uploads/firmas es carpeta protegida (AVBA_CARPETAS_PROTEGIDAS):
            // la miniatura sale por descargar.php con el ticket de esta sesión,
            // y admin.html la vuelve a firmar con avbaUrlDescarga. firma_imagen
            // (la ruta cruda) se queda igual: de ahí la leen los PDF.
            $r['firma_url'] = ($r['firma_imagen'] ?? null)
                ? $this->urlFirma((string)$r['firma_imagen'])
                : null;
        }
        return $rows;
    }

    /**
     * URL para mostrar una firma en pantalla: descargar.php con ticket si cae
     * en uploads/firmas (urlArchivoProtegido); si no, la de siempre, con el
     * dominio delante. Nunca para guardar ni para los PDF: el ticket caduca.
     */
    private function urlFirma(string $ruta): string {
        $url = rtrim(SITE_URL, '/') . '/' . ltrim($ruta, '/');
        return function_exists('urlArchivoProtegido') ? (string)urlArchivoProtegido($this->pdo, $url) : $url;
    }

    // ── SUBIR FIRMA ────────────────────────────────────────
    /**
     * Archivo fijo de la firma del Director Técnico titular, el mismo que
     * Certificaciones::FIRMANTE_TITULAR['firma'] usa de respaldo en el
     * dictamen. Si cambia allá, cambiarlo aquí.
     */
    private const FIRMA_TITULAR_ARCHIVO = 'uploads/firmas/firma_jose_marcos.jpg';
    /** Cómo se reconoce la cuenta del titular por su nombre (FIRMANTE_TITULAR['clave']). */
    private const FIRMA_TITULAR_CLAVE = 'JOSE MARCOS';

    /**
     * Si la imagen subida es, byte por byte, la firma que ya tiene otra cuenta
     * o el archivo fijo del titular, el nombre de a quién pertenece; si no,
     * null. Se compara el contenido (sha1), no el nombre del archivo: la
     * copia de la firma del titular que estaba en el perfil de la sustituta
     * tenía otro nombre.
     *
     * El titular sí puede tener en su cuenta su propio archivo fijo. Un
     * archivo que no se puede leer no detiene la carga: esto es una revisión,
     * no un candado.
     */
    private function duenaDeFirmaIdentica(string $tmp, int $usuarioId): ?string {
        $huella = $tmp !== '' ? @sha1_file($tmp) : false;
        if (!$huella) return null;
        $raiz = realpath(__DIR__ . '/..');
        $mismo = function (string $rel) use ($huella, $raiz): bool {
            $abs = realpath(__DIR__ . '/../' . ltrim($rel, '/'));
            return $abs !== false && $raiz !== false && str_starts_with($abs, $raiz . DIRECTORY_SEPARATOR)
                && is_file($abs) && @sha1_file($abs) === $huella;
        };

        $esTitular = false;
        try {
            $st = $this->pdo->prepare("SELECT id, usuario, nombre, firma_imagen FROM usuarios");
            $st->execute();
            foreach ($st->fetchAll() as $r) {
                $nombre = trim((string)($r['nombre'] ?? '')) ?: (string)($r['usuario'] ?? '');
                if ((int)$r['id'] === $usuarioId) {
                    $esTitular = str_contains(textoEstandar($nombre), self::FIRMA_TITULAR_CLAVE);
                    continue;
                }
                if (!empty($r['firma_imagen']) && $mismo((string)$r['firma_imagen'])) {
                    return 'la cuenta de ' . $nombre;
                }
            }
        } catch (\Throwable $e) {
            error_log('[Auth] duenaDeFirmaIdentica: ' . $e->getMessage());
        }
        if (!$esTitular && $mismo(self::FIRMA_TITULAR_ARCHIVO)) {
            return 'el Director Técnico titular';
        }
        return null;
    }

    public function subirFirma(int $usuarioId, array $file): array {
        $stmt = $this->pdo->prepare("SELECT id, firma_imagen FROM usuarios WHERE id = ?");
        $stmt->execute([$usuarioId]);
        $u = $stmt->fetch();
        if (!$u) return ['status' => 'error', 'message' => 'Usuario no encontrado.'];

        if (empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return ['status' => 'error', 'message' => 'Archivo inválido.'];
        }

        $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
        if (!in_array($ext, ['png', 'jpg', 'jpeg', 'gif', 'webp'], true)) {
            return ['status' => 'error', 'message' => 'Formato no permitido. Use PNG, JPG, GIF o WEBP.'];
        }

        // La firma de una cuenta es la rúbrica de esa persona. Si la imagen es
        // idéntica a la que ya tiene otra cuenta —o al archivo del Director
        // Técnico titular—, es una copia: así llegó al perfil de la sustituta
        // la firma del titular y los dictámenes salían con una rúbrica que no
        // era de quien firmaba. Certificaciones ya no la estampa al generar
        // (esFirmaDelTitular), pero aquí se ataja antes, con un aviso claro.
        $duena = $this->duenaDeFirmaIdentica((string)$file['tmp_name'], (int)$u['id']);
        if ($duena !== null) {
            return ['status' => 'error', 'message' =>
                'Esa imagen es la misma firma que ya tiene ' . $duena . '. '
                . 'Cada cuenta lleva la firma de su propia persona: carga la imagen de la firma de este usuario.'];
        }

        $dir = __DIR__ . '/../uploads/firmas/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        // Nombre que no se puede adivinar: con «firma_<id>» bastaba contar
        // del 1 en adelante para bajar la firma de todo el personal. La ruta
        // queda guardada en firma_imagen, que es de donde la leen los PDF.
        $nombre  = 'firma_' . $usuarioId . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
        $destino = $dir . $nombre;

        if (!move_uploaded_file($file['tmp_name'], $destino)) {
            return ['status' => 'error', 'message' => 'Error al guardar la firma.'];
        }

        $ruta = 'uploads/firmas/' . $nombre;
        $this->pdo->prepare("UPDATE usuarios SET firma_imagen = ? WHERE id = ?")->execute([$ruta, $usuarioId]);

        // La anterior se borra hasta que la nueva quedó guardada: antes se
        // borraba primero, y si la nueva no se podía guardar la cuenta se
        // quedaba sin firma. Nunca se borra el archivo fijo del titular, que
        // los PDF usan de respaldo aunque una cuenta lo tuviera asignado.
        $anterior = trim((string)($u['firma_imagen'] ?? ''));
        if ($anterior !== '' && $anterior !== $ruta && basename($anterior) !== basename(self::FIRMA_TITULAR_ARCHIVO)) {
            $old = __DIR__ . '/../' . ltrim($anterior, '/');
            if (file_exists($old)) @unlink($old);
        }

        return [
            'status'    => 'success',
            'message'   => 'Firma actualizada.',
            'firma_url' => $this->urlFirma($ruta),
        ];
    }

    // ── ELIMINAR FIRMA ─────────────────────────────────────
    public function eliminarFirma(int $usuarioId): array {
        $stmt = $this->pdo->prepare("SELECT firma_imagen FROM usuarios WHERE id = ?");
        $stmt->execute([$usuarioId]);
        $u = $stmt->fetch();
        if (!$u) return ['status' => 'error', 'message' => 'Usuario no encontrado.'];

        if ($u['firma_imagen']) {
            // El archivo fijo del titular nunca se borra (igual que en
            // subirFirma): los dictámenes lo usan de respaldo, y con
            // uploads/firmas fuera del repositorio la copia del servidor es
            // la única. A la cuenta sólo se le quita la referencia.
            if (basename((string)$u['firma_imagen']) !== basename(self::FIRMA_TITULAR_ARCHIVO)) {
                $path = __DIR__ . '/../' . $u['firma_imagen'];
                if (file_exists($path)) @unlink($path);
            }
            $this->pdo->prepare("UPDATE usuarios SET firma_imagen = NULL WHERE id = ?")->execute([$usuarioId]);
        }
        return ['status' => 'success', 'message' => 'Firma eliminada.'];
    }

    // ── ELIMINAR USUARIO ──────────────────────────────────
    public function eliminarUsuario(int $id, string $usuarioActual): array {
        $stmt = $this->pdo->prepare("SELECT id, usuario, firma_imagen FROM usuarios WHERE id = ?");
        $stmt->execute([$id]);
        $u = $stmt->fetch();
        if (!$u) return ['status' => 'error', 'message' => 'Usuario no encontrado.'];
        if ($u['usuario'] === $usuarioActual)
            return ['status' => 'error', 'message' => 'No puedes eliminar tu propia cuenta.'];

        // Su firma se borra con la cuenta, salvo el archivo fijo del titular
        // (ver eliminarFirma).
        if ($u['firma_imagen'] && basename((string)$u['firma_imagen']) !== basename(self::FIRMA_TITULAR_ARCHIVO)) {
            $path = __DIR__ . '/../' . $u['firma_imagen'];
            if (file_exists($path)) @unlink($path);
        }

        // Primero se cierra todo lo que tenía abierto. Si no, sus sesiones y
        // sus accesos de dispositivo quedaban apuntando a un id que la base
        // puede volver a asignar a otra cuenta nueva.
        self::cerrarSesiones($this->pdo, (int)$id);
        $this->pdo->prepare("DELETE FROM usuarios WHERE id = ?")->execute([$id]);
        return ['status' => 'success', 'message' => 'Usuario eliminado.'];
    }

    // ── PORTAL CLIENTE ─────────────────────────────────────
    /**
     * @param ?array $certIds  null = cuenta principal (sin restricción).
     *                         Array de equipos.id = sub-usuario; solo verá esas
     *                         certificaciones y NO los demás módulos (accesorios,
     *                         personal de cursos, PND), que no son asignables.
     */
    public function obtenerDatosCliente(string $idCliente, ?array $certIds = null): array {
        $idCliente = trim($idCliente);
        if (!$idCliente) return ['status' => 'error', 'message' => 'id_cliente requerido.'];

        // Normalizar a 5 dígitos con ceros (el control se almacena como 00042-00001)
        if (ctype_digit($idCliente)) {
            $idCliente = str_pad($idCliente, 5, '0', STR_PAD_LEFT);
        }

        ensurePublicado($this->pdo);
        $like = $idCliente . '-%';

        // ── Equipos ──────────────────────────────────────
        // Un equipo NO CONFORME con su dictamen publicado también se enseña:
        // el cliente necesita el documento que dice qué hay que corregir. Las
        // columnas pueden no existir todavía en una base sin migrar.
        // El sustituido a mano manda sobre el generado: es el que Calidad
        // decidió que vale.
        $colNc = columnaExiste($this->pdo, 'equipos', 'dictamen_nc_manual_url')
            ? "COALESCE(NULLIF(dictamen_nc_manual_url,''), dictamen_nc_url) AS dictamen_nc_url"
            : (columnaExiste($this->pdo, 'equipos', 'dictamen_nc_url')
                ? 'dictamen_nc_url' : "'' AS dictamen_nc_url");
        $colNcPub = columnaExiste($this->pdo, 'equipos', 'nc_publicado')
            ? 'nc_publicado' : '0 AS nc_publicado';
        $condNc = columnaExiste($this->pdo, 'equipos', 'nc_publicado')
            ? " OR (nc_publicado = 1 AND estado = 'NO CONFORME')" : '';

        $stmt = $this->pdo->prepare(
            "SELECT id, cliente, maquinaria, marca, modelo, serie, id_equipo,
                    DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y') AS fecha,
                    control, estado, qr_codigo, certificado_url, dictamen_url,
                    {$colNc}, {$colNcPub}
             FROM equipos
             WHERE control LIKE ? AND (publicado = 1 OR estado = 'ENVIADO'{$condNc})
             ORDER BY fecha_inspeccion DESC"
        );
        $stmt->execute([$like]);
        $rows = $stmt->fetchAll();

        $equipos = [];
        $nombreCliente = '';

        $certIdsInt = $certIds === null ? null : array_map('intval', $certIds);
        foreach ($rows as $r) {
            // Sub-usuario: solo certificaciones asignadas
            if ($certIdsInt !== null && !in_array((int)$r['id'], $certIdsInt, true)) continue;
            if (!$nombreCliente) $nombreCliente = $r['cliente'];
            $fechaParaVigencia = null;
            if ($r['fecha']) {
                $parts = explode('/', $r['fecha']);
                if (count($parts) === 3) $fechaParaVigencia = "{$parts[2]}-{$parts[1]}-{$parts[0]}";
            }
            $vigencia = calcularVigencia($fechaParaVigencia);
            $equipos[] = [
                'id'          => (int)$r['id'],
                'folio'       => $r['control'],
                'maquinaria'  => $r['maquinaria'],
                'marca'       => $r['marca'],
                'modelo'      => $r['modelo'],
                'serie'       => $r['serie'],
                'id_equipo'   => $r['id_equipo'],
                'fecha'       => $r['fecha'],
                'vencimiento' => $vigencia['vencimiento'],
                'dias'        => $vigencia['dias'],
                'vigente'     => $vigencia['vigente'],
                // Un equipo no conforme no tiene certificado que ofrecer: lo
                // que tiene es el dictamen que dice por qué no lo tiene.
                'no_conforme' => $r['estado'] === 'NO CONFORME',
                'link_cert'   => $r['estado'] === 'NO CONFORME' ? '' : $r['certificado_url'],
                'link_dict'   => $r['estado'] === 'NO CONFORME' ? '' : $r['dictamen_url'],
                'link_nc'     => ((int)($r['nc_publicado'] ?? 0) === 1)
                    ? (string)($r['dictamen_nc_url'] ?? '') : '',
                'qr_url'      => $r['qr_codigo'] ? urlQR($r['qr_codigo']) : '',
            ];
        }

        // ── Accesorios ────────────────────────────────────
        // Certificaciones puede retirar del portal un documento sin tocar los
        // otros dos: el certificado puede estar disponible mientras el informe
        // con no cumple se resuelve. Lo retirado no se borra, sólo deja de
        // entregarse aquí.
        $accesorios = [];
        try {
            $ocultosCol = columnaExiste($this->pdo, 'accesorios_sesiones', 'docs_ocultos')
                ? 's.docs_ocultos' : "'' AS docs_ocultos";
            $stmt = $this->pdo->prepare(
                "SELECT s.id, s.cliente, s.control,
                        DATE_FORMAT(s.fecha, '%d/%m/%Y') AS fecha,
                        s.qr_codigo, s.cert_url, s.informe_url, s.informe_cumple_url,
                        $ocultosCol,
                        COUNT(a.id)             AS total,
                        SUM(a.estado='CUMPLE')  AS cumple,
                        SUM(a.estado!='CUMPLE') AS no_cumple
                 FROM accesorios_sesiones s
                 LEFT JOIN accesorios_izaje a ON a.sesion_id = s.id
                 WHERE s.control LIKE ? AND (s.publicado = 1 OR s.estatus = 'EMITIDO')
                 GROUP BY s.id, s.qr_codigo, s.cert_url, s.informe_url, s.informe_cumple_url
                 ORDER BY s.fecha DESC"
            );
            $stmt->execute([$like]);
            $filasAcc = $stmt->fetchAll();

            // Las piezas de la sesión, con el certificado propio de cada una.
            // Se piden aparte porque la consulta de arriba viene agrupada por
            // sesión: ahí sólo caben los totales, no una fila por accesorio.
            // Sólo de piezas que cumplen, como el buscador de accesorios del
            // portal (Accesorios.php): una que pasó a NO CUMPLE antes de que
            // la edición y la reemisión retiraran el certificado conservaba
            // en la base el de la emisión anterior, y aquí se seguía
            // ofreciendo hasta la siguiente reemisión.
            $colCertPieza = columnaExiste($this->pdo, 'accesorios_izaje', 'cert_url')
                ? "CASE WHEN a.estado = 'CUMPLE' THEN a.cert_url ELSE '' END AS cert_url" : "'' AS cert_url";
            $stPiezasAcc = $this->pdo->prepare(
                "SELECT a.id, a.id_accesorio, a.marca, a.modelo, a.serie, a.capacidad,
                        a.estado, a.qr_codigo, {$colCertPieza},
                        COALESCE(t.nombre,'') AS tipo_nombre
                 FROM accesorios_izaje a
                 LEFT JOIN accesorios_tipos t ON t.id = a.tipo_id
                 WHERE a.sesion_id = ? ORDER BY a.orden, a.id"
            );

            foreach ($filasAcc as $r) {
                $ocultos = array_filter(array_map('trim', explode(',', (string)($r['docs_ocultos'] ?? ''))));
                $doc = fn(string $clave, string $col) => in_array($clave, $ocultos, true) ? '' : ($r[$col] ?? '');

                $urls = [
                    'cert_url'           => $doc('cert',    'cert_url'),
                    'informe_url'        => $doc('informe', 'informe_url'),
                    'informe_cumple_url' => $doc('cumple',  'informe_cumple_url'),
                ];
                // El certificado de la pieza sólo se ofrece si los certificados
                // por accesorio están publicados, igual que los otros tres: si
                // Certificaciones los retira, dejan de verse.
                $verPiezas = !in_array('piezas', $ocultos, true);
                $stPiezasAcc->execute([(int)$r['id']]);
                $piezas = array_map(fn($p) => [
                    'id'        => (int)$p['id'],
                    'tipo'      => $p['tipo_nombre'],
                    'etiqueta'  => $p['id_accesorio'] ?? '',
                    'marca'     => trim(($p['marca'] ?? '') . ' ' . ($p['modelo'] ?? '')),
                    'serie'     => $p['serie'] ?? '',
                    'capacidad' => $p['capacidad'] ?? '',
                    'estado'    => $p['estado'] ?? '',
                    'cert_url'  => $verPiezas ? (string)($p['cert_url'] ?? '') : '',
                    // El folio va en el nombre del archivo, que lo pone siempre
                    // el mismo generador: CERT_ACC_AVBA_<folio>_<fecha>.pdf. Se
                    // saca de ahí para no guardar dos veces el mismo dato, y si
                    // algún día cambia el nombre, la ficha se queda sin folio
                    // pero el certificado se sigue abriendo igual.
                    'cert_folio' => $verPiezas && preg_match(
                        '/CERT_ACC_AVBA_(.+)_\d{8}_\d{6}\.pdf$/', (string)($p['cert_url'] ?? ''), $m
                    ) ? $m[1] : '',
                    'qr_url'    => $p['qr_codigo'] ? urlQR($p['qr_codigo']) : '',
                ], $stPiezasAcc->fetchAll());

                $habiaAlgo = ($r['cert_url'] ?? '') || ($r['informe_url'] ?? '') || ($r['informe_cumple_url'] ?? '');
                // Si se retiraron todos los documentos que había, la sesión no
                // se anuncia: una fila sin nada que descargar sólo confunde.
                // Salvo que sus piezas conserven certificado publicado: ahí el
                // cliente sigue teniendo qué descargar.
                $hayCertPieza = (bool)array_filter(array_column($piezas, 'cert_url'));
                if ($habiaAlgo && !array_filter($urls) && !$hayCertPieza) continue;

                if (!$nombreCliente) $nombreCliente = $r['cliente'];

                $accesorios[] = [
                    'id'        => (int)$r['id'],
                    'folio'     => $r['control'],
                    'fecha'     => $r['fecha'],
                    'total'     => (int)$r['total'],
                    'cumple'    => (int)$r['cumple'],
                    'no_cumple' => (int)$r['no_cumple'],
                    'qr_url'    => $r['qr_codigo'] ? urlQR($r['qr_codigo']) : '',
                    'piezas'    => $piezas,
                ] + $urls;
            }
        } catch (\PDOException $e) { /* tabla o columna aún no existe */ }

        // ── Arneses y líneas de vida ──────────────────────
        // Cada pieza lleva su propio certificado, así que se devuelven las
        // piezas además del dictamen que ampara la inspección completa.
        $arneses = [];
        try {
            $stmt = $this->pdo->prepare(
                "SELECT s.id, s.cliente, s.control, s.qr_codigo, s.dictamen_url,
                        DATE_FORMAT(s.fecha, '%d/%m/%Y') AS fecha,
                        COUNT(i.id)                       AS total,
                        SUM(i.resultado = 'APTO')         AS aptos,
                        SUM(i.resultado = 'NO APTO')      AS no_aptos
                 FROM arneses_sesiones s
                 LEFT JOIN arneses_items i ON i.sesion_id = s.id
                 WHERE s.control LIKE ? AND (s.publicado = 1 OR s.estatus = 'EMITIDO')
                 GROUP BY s.id, s.cliente, s.control, s.qr_codigo, s.dictamen_url, s.fecha
                 ORDER BY s.fecha DESC"
            );
            $stmt->execute([$like]);
            $sesionesArn = $stmt->fetchAll();

            // El certificado, sólo de piezas que no quedaron NO APTO: el mismo
            // criterio con que Arneses lo retira al editar y al reemitir, para
            // las que cambiaron de resultado antes de esa corrección.
            $stPiezas = $this->pdo->prepare(
                "SELECT i.id, i.id_arnes, i.marca, i.modelo, i.serie, i.resultado,
                        i.qr_codigo, CASE WHEN i.resultado <> 'NO APTO' THEN i.cert_url ELSE '' END AS cert_url,
                        DATE_FORMAT(i.vigencia,'%d/%m/%Y')     AS vigencia,
                        DATE_FORMAT(i.fecha_retiro,'%d/%m/%Y') AS retiro,
                        COALESCE(t.nombre,'') AS tipo_nombre
                 FROM arneses_items i
                 LEFT JOIN arneses_tipos t ON t.id = i.tipo_id
                 WHERE i.sesion_id = ? ORDER BY i.orden, i.id"
            );
            foreach ($sesionesArn as $r) {
                if (!$nombreCliente) $nombreCliente = $r['cliente'];
                $stPiezas->execute([$r['id']]);
                $piezas = array_map(fn($p) => [
                    'id'        => (int)$p['id'],
                    'tipo'      => $p['tipo_nombre'],
                    'id_arnes'  => $p['id_arnes'] ?? '',
                    'marca'     => trim(($p['marca'] ?? '') . ' ' . ($p['modelo'] ?? '')),
                    'serie'     => $p['serie'] ?? '',
                    'resultado' => $p['resultado'],
                    'vigencia'  => $p['vigencia'] ?? '',
                    'retiro'    => $p['retiro'] ?? '',
                    'cert_url'  => $p['cert_url'] ?? '',
                    'qr_url'    => $p['qr_codigo'] ? urlQR($p['qr_codigo']) : '',
                ], $stPiezas->fetchAll());

                $arneses[] = [
                    'id'           => (int)$r['id'],
                    'folio'        => $r['control'],
                    'fecha'        => $r['fecha'],
                    'total'        => (int)$r['total'],
                    'aptos'        => (int)$r['aptos'],
                    'no_aptos'     => (int)$r['no_aptos'],
                    'qr_url'       => $r['qr_codigo'] ? urlQR($r['qr_codigo']) : '',
                    'dictamen_url' => $r['dictamen_url'] ?? '',
                    'piezas'       => $piezas,
                ];
            }
        } catch (\PDOException $e) { /* el módulo aún no se ha usado */ }

        // ── Personal (cursos) ─────────────────────────────
        $personal = [];
        try {
            $stmt = $this->pdo->prepare(
                "SELECT p.id, p.nombre_completo, p.control, p.empresa_nombre, p.qr_codigo,
                        DATE_FORMAT(p.fecha_curso, '%d/%m/%Y') AS fecha_curso,
                        c.nombre AS curso_nombre,
                        -- Sólo lo publicado. Un documento despublicado sigue
                        -- emitido y su QR sigue validando; simplemente deja de
                        -- aparecer en el portal del cliente.
                        MAX(CASE WHEN pd.tipo_doc='CERTIFICADO' AND COALESCE(pd.publicado,1)=1 THEN pd.url END) AS url_certificado,
                        MAX(CASE WHEN pd.tipo_doc='DIPLOMA'     AND COALESCE(pd.publicado,1)=1 THEN pd.url END) AS url_diploma,
                        MAX(CASE WHEN pd.tipo_doc='DC3'         AND COALESCE(pd.publicado,1)=1 THEN pd.url END) AS url_dc3
                 FROM participantes_cursos p
                 LEFT JOIN cursos c ON c.id = p.curso_id
                 LEFT JOIN participantes_documentos pd ON pd.participante_id = p.id
                 WHERE p.control LIKE ? AND (p.publicado = 1 OR p.estatus = 'EMITIDO')
                 GROUP BY p.id, p.nombre_completo, p.control, p.empresa_nombre,
                          p.qr_codigo, p.fecha_curso, c.nombre
                 ORDER BY p.fecha_curso DESC"
            );
            $stmt->execute([$like]);
            foreach ($stmt->fetchAll() as $r) {
                if (!$nombreCliente && $r['empresa_nombre']) $nombreCliente = $r['empresa_nombre'];
                $personal[] = [
                    'id'              => (int)$r['id'],
                    'nombre'          => $r['nombre_completo'],
                    'folio'           => $r['control'],
                    'curso'           => $r['curso_nombre'],
                    'empresa'         => $r['empresa_nombre'],
                    'fecha_curso'     => $r['fecha_curso'],
                    'qr_url'          => $r['qr_codigo'] ? urlQR($r['qr_codigo']) : '',
                    'url_certificado' => $r['url_certificado'],
                    'url_diploma'     => $r['url_diploma'],
                    'url_dc3'         => $r['url_dc3'],
                ];
            }
        } catch (\PDOException $e) { /* tabla aún no existe */ }

        // ── PND (Pruebas No Destructivas) ────────────────────
        $pnd = [];
        try {
            $stmt = $this->pdo->prepare(
                "SELECT id, control, cliente,
                        DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y') AS fecha,
                        componente, identificacion, resultado, reporte_url
                 FROM pnd_inspecciones
                 WHERE control LIKE ? AND (publicado = 1 OR estado = 'APROBADO')
                 ORDER BY fecha_inspeccion DESC"
            );
            $stmt->execute([$like]);
            foreach ($stmt->fetchAll() as $r) {
                if (!$nombreCliente) $nombreCliente = $r['cliente'];
                $pnd[] = [
                    // El id hacía falta: sin él el portal no puede colgarle
                    // sus recomendaciones ni pedir su hoja.
                    'id'           => (int)$r['id'],
                    'folio'        => $r['control'],
                    'componente'   => $r['componente'],
                    'identificacion' => $r['identificacion'],
                    'fecha'        => $r['fecha'],
                    'resultado'    => $r['resultado'],
                    'reporte_url'  => $r['reporte_url'] ?? '',
                ];
            }
        } catch (\PDOException $e) { /* tabla aún no existe */ }

        // Sub-usuario: los módulos no asignables se ocultan por completo
        if ($certIds !== null) {
            $accesorios = [];
            $personal   = [];
            $pnd        = [];
            $arneses    = [];
        }

        // Recomendaciones del inspector. Se piden una sola vez, para los cuatro
        // módulos, y se reparten aquí: pedirlas registro por registro serían
        // decenas de consultas en una pantalla que ya hace varias.
        if (class_exists('Recomendaciones')) {
            try {
                $recom = (new Recomendaciones($this->pdo))->paraCliente($idCliente);
                $pegar = function (array &$lista, string $origen) use ($recom) {
                    foreach ($lista as &$x) {
                        $x['recomendaciones'] = $recom[$origen][(int)($x['id'] ?? 0)] ?? [];
                    }
                    unset($x);
                };
                $pegar($equipos,    'equipo');
                $pegar($accesorios, 'accesorio');
                $pegar($arneses,    'arnes');
                $pegar($pnd,        'pnd');
            } catch (\Throwable $e) {
                error_log('[Auth] recomendaciones: ' . $e->getMessage());
            }
        }

        return [
            'status'         => 'success',
            'nombre_cliente' => $nombreCliente,
            'equipos'        => $equipos,
            'accesorios'     => $accesorios,
            'arneses'        => $arneses,
            'personal'       => $personal,
            'pnd'            => $pnd,
        ];
    }
}
