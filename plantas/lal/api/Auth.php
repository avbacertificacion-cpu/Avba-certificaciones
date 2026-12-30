<?php
/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — cuentas y sesiones

   Cuentas PROPIAS de esta plataforma (no son las del Sistema de Gestión),
   con los tres perfiles de la maqueta («Quién ve qué»):

     ADMIN    Administración AVBA: todo, incluidas las cuentas.
     PLANTA   Administrador de accesos de la planta: registros, En planta,
              PDF y dar salida.
     ACCESOS  Guardia de caseta: sólo registra entradas y salidas en el acceso,
              en su turno (día o noche), desde cualquier teléfono. Una cuenta de
              guardia puede ser de un EQUIPO FIJO (modo E: sólo entradas; S: sólo
              salidas): lee las credenciales sin botones y va por el turno del reloj.
     CLIENTE  El cliente (la planta): sólo consulta el tablero con gráficas y
              descarga el Excel y el PDF. No registra ni cambia nada.
     MEDICO   Servicio médico: sólo toma la tensión arterial (Medico.php).
     NOMINA   Control de asistencia AVBA, administración: plantas, colaboradores,
              cuentas de pase de lista y resumen de la semana (Asistencia.php).
     ASISTENCIA  Control de asistencia AVBA, pase de lista: asistió / no asistió.
     AVBA     Personal de AVBA: el tablero de entradas y salidas, pero sólo de la gente
              de AVBA (empresa AVBA en la base del cliente o credencial ligada a un
              colaborador del control de asistencia). Como el cliente, sólo consulta.
     SUPERVISOR  Sólo en la planta que lo tiene en su archivo (perfiles; CDU): escanea el QR
              del carnet y ve los cursos DC-3 vigentes de la persona (supervisor.html).
              No registra nada ni ve nada más.
     AUXILIAR Sólo en la planta que lo tiene en su archivo (perfiles; CDU): sólo sube el Excel de
              la base del personal (cargar-base.html: SharePoint y «Cargar Excel» con su revisión), imprime los
              carnets de ingreso y da permisos de dispositivos electrónicos (Personal::auxiliarPermisos).
              No ve la lista del personal, la caseta ni el tablero (en la revisión de la carga sí ve nombres, empresas y su color).
     DISPOSITIVOS  Permisos de dispositivos electrónicos (en las dos plantas): sólo busca a una persona y le da o le quita
              permisos de celular, computadora o tablet, radio u otro dispositivo electrónico (dispositivos.html;
              Personal::dispositivosPermisos). Nada más: ni la caseta, ni la base, ni el tablero.
     INDUCCION  El encargado de los cursos de inducción (en las dos plantas): sólo manda su reporte de inducciones
              (inducciones.html: de un día, cuántas personas tomaron la inducción y la foto de las listas;
              api/ReportesInduccion.php). Nada más: ni la caseta, ni la base, ni el tablero.
     REVISOR  Sólo en la planta con el control documental (perfiles; TMZ): la revisión documental de AVBA. Revisa los
              documentos que suben las empresas (aprobar, observar, rechazar con su motivo) y ve las empresas y su personal
              (documental.html; api/Documental.php).
     PROVEEDOR  Sólo en la planta con el control documental (TMZ): la cuenta de una empresa (proveedor o contratista), ligada
              a ella (doc_cuentas). Registra a su personal y sube los documentos de la empresa y de cada persona
              (proveedor.html). Nada más. Su cuenta la crea Administración AVBA en el control documental, no en Cuentas.
     MEDICOQUANTUM  (LAL, cuidado 67) El servicio médico de Quantum: valida los documentos médicos del personal de las empresas (documental.html;
              api/DocMedicos.php) y es el único que los abre. Nada más. No es MEDICO, que toma la tensión arterial.

   Tomado del Sistema de Gestión (api/Auth.php de la rama principal):
   contraseña con password_hash, una sesión por equipo (sesiones_usuario) y
   la espera que crece con los intentos fallidos.
   Una cuenta del cliente, del personal de AVBA, del administrador de la planta o de Administración AVBA puede ver VARIAS
   plantas con el mismo usuario y la misma contraseña («Plantas que puede ver» en Cuentas): api/CuentasPlantas.php.
   ══════════════════════════════════════════════════════════════ */
require_once __DIR__ . '/CuentasPlantas.php';
require_once __DIR__ . '/Descansos.php';     // (ATC) la casilla «Puede programar descansos» del cliente
require_once __DIR__ . '/CuentasCaseta.php'; // (TMZ, cuidado 58) la casilla «También es la caseta» del administrador de la planta

class Auth {
    private PDO $pdo;

    public const ROLES = ['ADMIN', 'PLANTA', 'ACCESOS', 'CLIENTE', 'MEDICO', 'NOMINA', 'ASISTENCIA', 'AVBA', 'SUPERVISOR', 'AUXILIAR', 'DISPOSITIVOS', 'INDUCCION', 'REVISOR', 'PROVEEDOR', 'MEDICOQUANTUM'];
    public const NOMBRES_ROL = [
        'ADMIN'   => 'Administración AVBA',
        'PLANTA'  => 'Administrador de accesos de la planta',
        'ACCESOS' => 'Guardia de caseta',
        'CLIENTE' => 'Cliente (tablero y reportes)',
        'MEDICO'  => 'Servicio médico',
        'NOMINA'     => 'Control de asistencia AVBA · administración',
        'ASISTENCIA' => 'Control de asistencia AVBA · pase de lista',
        'AVBA'    => 'Personal de AVBA · entradas y salidas',
        'SUPERVISOR' => 'Supervisor · cursos DC-3',
        'AUXILIAR'   => 'Auxiliar · carga de la base del personal',
        'DISPOSITIVOS' => 'Permisos de dispositivos electrónicos',
        'INDUCCION'  => 'Inducciones · reporte de los cursos',
        'REVISOR'    => 'Revisión documental (AVBA)',
        'PROVEEDOR'  => 'Proveedor · control documental',
        'MEDICOQUANTUM' => 'Servicio médico de Quantum · documentos médicos',
    ];
    /** Los perfiles que sólo existen en la planta que los tiene en su archivo (Planta::perfiles; CDU: el supervisor y el auxiliar; TMZ
     *  también la revisión documental y el proveedor del control documental). */
    public const ROLES_DE_PLANTA = ['SUPERVISOR', 'AUXILIAR', 'REVISOR', 'PROVEEDOR', 'MEDICOQUANTUM'];
    /** ¿Se puede crear una cuenta con ese perfil en esta planta? (ATC no tiene los perfiles de otras plantas: no cambia) */
    public static function perfilDisponible(string $rol): bool {
        if (!in_array($rol, self::ROLES, true)) return false;
        return !in_array($rol, self::ROLES_DE_PLANTA, true) || (class_exists('Planta') && in_array($rol, Planta::perfiles(), true));
    }
    private const MIN_CONTRASENA = 8;
    /** El turno de la cuenta del guardia que trabaja de día y de noche (pedido del usuario, 23/12/2026: «Con un mismo usuario se
        gestionará todo»): se guarda vacío y lo que registra va al turno del reloj (ControlAccesos::turnoDe). */
    private const POR_HORA = 'R';
    private const MAX_INTENTOS = 5;
    private const OLVIDO_MIN = 15;          // minutos sin fallos y la cuenta vuelve a empezar

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        self::asegurarTablas($pdo);
    }

    /* ── Tablas (se crean solas al primer uso; ver sql/esquema-inicial.sql) ── */
    public static function asegurarTablas(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS usuarios (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               usuario        VARCHAR(50)  NOT NULL UNIQUE,
               password_hash  VARCHAR(255) NOT NULL,
               rol            VARCHAR(30)  NOT NULL,
               nombre         VARCHAR(150) NOT NULL,
               activo         TINYINT(1)   NOT NULL DEFAULT 1,
               fecha_alta     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
               ultimo_acceso  DATETIME     NULL
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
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
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS login_intentos (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               usuario         VARCHAR(50) NOT NULL,
               intentos        TINYINT UNSIGNED NOT NULL DEFAULT 0,
               bloqueado_hasta DATETIME NULL,
               ultima_vez      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
               UNIQUE KEY uk_usuario (usuario)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Turno de las cuentas de guardia (D | N), en usuarios.turno
        if (class_exists('ControlAccesos')) { ControlAccesos::asegurarTurnoCuentas($pdo); ControlAccesos::asegurarModoCuentas($pdo); }
        // Llave de subida: una por cada inicio de sesión (ver llaveNueva)
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS ca_llaves_envio (
               llave       CHAR(64)    NOT NULL PRIMARY KEY,
               usuario_id  INT         NOT NULL,
               creado      DATETIME    NOT NULL,
               ultimo_uso  DATETIME    NULL,
               KEY idx_usuario (usuario_id),
               KEY idx_creado (creado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        // Las cuentas que ven varias plantas y sus espejos (api/CuentasPlantas.php)
        CuentasPlantas::asegurar($pdo);
        $hecho[$k] = true;
    }

    /** El modo de una cuenta de equipo fijo ('E' | 'S' | ''), tolerando que la columna no exista. */
    private function modoDe(int $id): string {
        try {
            $st = $this->pdo->prepare("SELECT modo FROM usuarios WHERE id = ?");
            $st->execute([$id]);
            $m = strtoupper((string)$st->fetchColumn());
            return isset(ControlAccesos::MODOS[$m]) ? $m : '';
        } catch (\Throwable $e) { return ''; }
    }

    /** El turno guardado de una cuenta ('D' | 'N' | ''), tolerando que la columna no exista. */
    private function turnoDe(int $id): string {
        try {
            $st = $this->pdo->prepare("SELECT turno FROM usuarios WHERE id = ?");
            $st->execute([$id]);
            $t = (string)$st->fetchColumn();
            return in_array($t, ['D', 'N'], true) ? $t : '';
        } catch (\Throwable $e) { return ''; }
    }

    /** Una contraseña pegada del correo con un espacio de más, con la primera en mayúscula (el teclado del teléfono) o sin sus guiones: como la generó el sistema (Documental::claveAlAzar). Otra con
     *  espacios a los lados, sin ellos. '' si no hay otra forma de escribirla */
    private static function comoSeGenero(string $p): string {
        $x = trim((string)preg_replace('/[\s\x{00A0}\x{200B}-\x{200D}\x{FEFF}]+/u', ' ', $p));
        if (preg_match('/^([a-z2-9]{4})[\s\-\x{2010}-\x{2015}]*([a-z2-9]{4})[\s\-\x{2010}-\x{2015}]*([a-z2-9]{4})$/iu', $x, $m)) $x = strtolower($m[1] . '-' . $m[2] . '-' . $m[3]);
        return $x === $p ? '' : $x;
    }
    /** Lo que se le dice a una contraseña que se adivina fácil; '' si está bien. Con la cuenta de una empresa se abren identificaciones y documentos médicos */
    private static function facil(string $p, string $usuario, string $nombre = ''): string {
        $llano = fn(string $t): string => strtr(mb_strtolower($t), ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n']);
        $k = mb_strtolower($p); $l = (string)preg_replace('/[^a-z0-9]+/', '', strtr($llano($p), ['@' => 'a', '$' => 's'])); $u = (string)preg_replace('/[^a-z0-9]+/', '', strtolower($usuario));
        $sec = '01234567890123456789 98765432109876543210 abcdefghijklmnopqrstuvwxyz qwertyuiop asdfghjkl zxcvbnm';
        $suyas = array_filter(preg_split('/[^a-z0-9]+/', $llano($usuario . ' ' . $nombre . ' ' . str_replace('.', '', $nombre))), fn($x) => strlen($x) >= 2 && !ctype_digit($x));      // (también «S.A.» como «sa»)
        usort($suyas, fn($x, $y) => strlen($y) <=> strlen($x));      // de la más larga a la más corta: que «mar» no parta «martinez»
        $queda = str_replace($suyas, '', $l);
        $mala = preg_match('/^(.)\1*$/u', $k) || str_contains($sec, $l) || preg_match('/^(\d{2,4})\1+$/', $l) || ($u !== '' && strlen($u) >= 3 && preg_match('/^' . preg_quote($u, '/') . '\d{0,4}$/', $l))
            || ($queda !== $l && preg_match('/^\d{0,6}$/', $queda))      // sólo palabras de su usuario o de su nombre, con o sin un número: «cerroalto1», «montajesdelnazas2026»
            || preg_match('/^(password|passw0rd|contrasena|clave|qwerty\w{0,4}|admin|administrador|usuario|bienvenido|mexico|avba|quantum|laguna|lalaguna|planta|acceso|accesos|caseta|guardia)\d{0,6}$/', $l);
        return $mala ? 'Esa contraseña se adivina fácil: usa otra (por ejemplo, tres palabras con un número).' : '';
    }

    /* ── Entrar ─────────────────────────────────────────────────────────── */
    public function login(array $p): array {
        $pass = (string)($p['password'] ?? '');
        if (trim((string)($p['usuario'] ?? '')) === '' || $pass === '') return ['status' => 'error', 'message' => 'Escribe tu usuario y tu contraseña.'];
        if (str_contains((string)$p['usuario'], '@')) return ['status' => 'error', 'message' => 'Tu usuario no es tu correo: es el que viene en tu invitación, una palabra corta (por ejemplo, «montajes»).'];
        $usuario = self::comoSeGuarda((string)$p['usuario']);
        if ($usuario === '') return ['status' => 'error', 'message' => 'Usuario o contraseña incorrectos.'];
        if (($restan = $this->enEspera($usuario)) > 0) return ['status' => 'error', 'espera' => $restan, 'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($restan) . '.'];

        $st = $this->pdo->prepare("SELECT id, usuario, password_hash, rol, nombre, activo FROM usuarios WHERE usuario = ?");
        $st->execute([$usuario]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        // ¿Es el espejo de una cuenta de otra planta que también ve ésta (el cliente, Administración AVBA…)? Decide su planta: la
        // contraseña, si sigue activa y si todavía puede ver ésta (api/CuentasPlantas.php). La cuenta de Administración que ya había
        // aquí y en ATC le marcaron esta planta se une a la de allá la primera vez que entra con esa contraseña (unirSiToca)
        $esp = $row && in_array((string)$row['rol'], CuentasPlantas::ROLES, true)
            ? CuentasPlantas::espejoDe($this->pdo, (int)$row['id']) ?? CuentasPlantas::unirSiToca($this->pdo, $row, $pass) : null;
        if ($esp) {
            $v = CuentasPlantas::alEntrar($this->pdo, $row, $esp, $pass);
            $st->execute([$usuario]);
            $row = $st->fetch(PDO::FETCH_ASSOC);
            $valido = $v === 'ok' && $row && (int)$row['activo'] === 1;
            if ($v === 'fuera') {             // la contraseña es la suya, pero ya no puede ver esta planta: que entre a la suya
                $nom = CuentasPlantas::nombreDe($esp['origen']);
                return ['status' => 'error', 'codigo' => 'OTRA_PLANTA', 'planta' => $esp['origen'], 'planta_nombre' => $nom, 'message' => 'Tu cuenta es de la planta ' . $nom . '.'];
            }
            $hash = '';
        } else {
            // Siempre se verifica (aunque no exista la cuenta) para no delatar cuáles existen por el tiempo: contra una huella de mentira, del
            // mismo costo que las guardadas
            $hash = $row['password_hash'] ?? sprintf('$2y$%02d$', PASSWORD_BCRYPT_DEFAULT_COST) . substr(strtr(base64_encode(random_bytes(40)), '+', '.'), 0, 53);
            $bien = password_verify($pass, $hash);
            if (!$bien && ($otra = self::comoSeGenero($pass)) !== '' && password_verify($otra, $hash)) { $bien = true; $pass = $otra; }      // (si no era ésa, sigue la que escribió: con ella se busca en las otras plantas)
            $valido = $bien && $row && (int)$row['activo'] === 1;
            // Sólo a quien puso su contraseña bien: si no, se sabría qué cuentas existen
            if ($bien && $row && !$valido) return ['status' => 'error', 'message' => 'Tu cuenta está desactivada. Si es un error, avísale a AVBA: certificaciones@avba.com.mx.'];
        }
        if (!$valido) {
            // ¿La cuenta es de otra planta? Cada quien entra a la suya sin elegir: login.html entra ahí. No es un intento
            // fallido aquí (si alguien de aquí se llama igual, no se le bloquea la cuenta)
            if (!$esp && ($o = CuentasPlantas::plantaDeLaCuenta($usuario, $pass)) !== null) {
                $clave = $o['clave'];
                // La cuenta de allá también puede ver esta planta («Plantas que puede ver»): entra aquí con su espejo
                if (!$row && CuentasPlantas::veAqui($c = CuentasPlantas::enSuPlanta($clave, $usuario))
                    && ($nuevo = CuentasPlantas::crearEspejo($this->pdo, $usuario, $c)) !== null) {
                    $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$usuario]);
                    return $this->abrirSesion($nuevo, 'contraseña', (string)($p['dispositivo_desc'] ?? ''));
                }
                return ['status' => 'error', 'codigo' => 'OTRA_PLANTA', 'planta' => $clave,
                        'planta_nombre' => $o['nombre'], 'message' => 'Tu cuenta es de la planta ' . $o['nombre'] . '.'];
            }
            $espera = $this->anotarFallo($usuario);
            if ($espera > 0) return ['status' => 'error', 'espera' => $espera, 'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($espera) . '.'];
            return ['status' => 'error', 'message' => 'Usuario o contraseña incorrectos.'];
        }
        $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$usuario]);
        // (la contraseña del espejo es la huella de la de su planta: no se vuelve a cifrar aquí, o dejaría de coincidir)
        if ($hash !== '' && password_needs_rehash($hash, PASSWORD_DEFAULT)) {
            $this->pdo->prepare("UPDATE usuarios SET password_hash = ? WHERE id = ?")->execute([$row['password_hash'] = password_hash($pass, PASSWORD_DEFAULT), $row['id']]);
        }
        return $this->abrirSesion($row, 'contraseña', (string)($p['dispositivo_desc'] ?? ''));
    }

    /** Abre una sesión para este equipo y regresa lo que la pantalla guarda (ca_sesion). */
    private function abrirSesion(array $row, string $origen, string $dispositivo): array {
        $token = generarToken();
        $ahora = date('Y-m-d H:i:s');
        $ttl = defined('TOKEN_TTL') ? (int)TOKEN_TTL : 43200;
        $expira = date('Y-m-d H:i:s', time() + max(600, $ttl));
        $this->pdo->prepare("DELETE FROM sesiones_usuario WHERE expira < ?")->execute([$ahora]);
        $this->pdo->prepare(
            "INSERT INTO sesiones_usuario (token, usuario_id, origen, dispositivo, ip, rol_activo, creado, expira) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        )->execute([$token, (int)$row['id'], $origen, mb_substr(trim(strip_tags($dispositivo)), 0, 120),
                    mb_substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45), (string)$row['rol'], $ahora, $expira]);
        // ¿Le cambiaron la contraseña (o la desactivaron) mientras se revisaba? Quien la cambió ya cerró las demás sesiones: ésta tampoco vale
        if (isset($row['password_hash'])) {
            $st = $this->pdo->prepare("SELECT password_hash FROM usuarios WHERE id = ? AND activo = 1");
            $st->execute([(int)$row['id']]);
            if ((string)$st->fetchColumn() !== (string)$row['password_hash']) { $this->cerrarSesion($token); return ['status' => 'error', 'message' => 'Usuario o contraseña incorrectos.']; }
        }
        $this->pdo->prepare("UPDATE usuarios SET ultimo_acceso = ? WHERE id = ?")->execute([$ahora, (int)$row['id']]);
        return ['status' => 'success', 'token' => $token, 'usuario' => (string)$row['usuario'],
                'nombre' => (string)$row['nombre'], 'rol' => (string)$row['rol'], 'expira' => $expira,
                'turno' => $row['rol'] === 'ACCESOS' ? $this->turnoDe((int)$row['id']) : '',
                'modo' => $row['rol'] === 'ACCESOS' ? $this->modoDe((int)$row['id']) : '',
                // El cliente, el personal de AVBA y el supervisor sólo consultan: no capturan nada que deba subirse después (el auxiliar
                // y el de permisos de dispositivos electrónicos guardan con internet, al momento: tampoco dejan nada en una cola)
                'llave_envio' => in_array($row['rol'], ['CLIENTE', 'AVBA', 'SUPERVISOR', 'AUXILIAR', 'DISPOSITIVOS', 'REVISOR', 'PROVEEDOR', 'MEDICOQUANTUM'], true) ? '' : self::llaveNueva($this->pdo, (int)$row['id']),
                // ¿Esta planta baja la base local al iniciar sesión («Preparando este equipo»: regla baseLocal, sólo CDU)? ATC no
                'base_local' => class_exists('Planta') && Planta::baseLocal(),
                // La cuenta que también ve otras plantas («Plantas que puede ver»): login.html abre su sesión en ellas con el mismo
                // usuario y contraseña, y el tablero y el menú ofrecen cada una (api/CuentasPlantas.php)
                'plantas' => CuentasPlantas::deSesion($this->pdo, $row),
                // (ATC) El cliente con la casilla «Puede programar descansos» (y Administración): su menú y su tablero ofrecen descansos.html
                'descansos' => class_exists('Descansos') && Descansos::puede($this->pdo, $row)]
                // (TMZ, cuidado 58) El administrador de la planta que también registra como la caseta
                + (CuentasCaseta::es($this->pdo, $row) ? ['caseta' => true] : []);
    }

    /* ── Llave de subida ─────────────────────────────────────────────────
       Lo que un teléfono guarda sin señal debe llegar al servidor aunque la sesión de quien lo
       capturó ya se haya cerrado o vencido, o aunque en el teléfono haya entrado otra cuenta. Al
       iniciar sesión el teléfono recibe una llave (sólo la conoce ese teléfono; aquí se guarda su
       huella) y cada registro la lleva consigo: con ella el registro se sube a nombre de la cuenta
       que lo capturó, con su turno, y sólo sirve para subir registros (ver api/index.php). Dura
       DIAS_LLAVE días y no se borra al cerrar la sesión. (LAL) Los días cuentan desde su último
       uso, no desde que se dio: la sesión de la caseta se alarga sola mientras se usa (api/index.php,
       ACCESOS_ALERTAS_16H) y a los 30 días de entrar la tableta seguía en verde sin que nada subiera. */
    public const DIAS_LLAVE = 30;

    public static function llaveNueva(PDO $pdo, int $usuarioId): string {
        $llave = 'L' . bin2hex(random_bytes(24));
        $ahora = date('Y-m-d H:i:s');
        $pdo->prepare("DELETE FROM ca_llaves_envio WHERE COALESCE(ultimo_uso, creado) < ?")->execute([date('Y-m-d H:i:s', time() - self::DIAS_LLAVE * 86400)]);
        $pdo->prepare("INSERT INTO ca_llaves_envio (llave, usuario_id, creado) VALUES (?, ?, ?)")->execute([hash('sha256', $llave), $usuarioId, $ahora]);
        return $llave;
    }

    /** La cuenta (activa) de una llave de subida, como validarToken; null si no existe o ya venció. */
    public static function usuarioDeLlave(PDO $pdo, string $llave): ?array {
        $llave = trim($llave);
        if (!preg_match('/^L[0-9a-f]{48}$/', $llave)) return null;
        self::asegurarTablas($pdo);
        $h = hash('sha256', $llave);
        foreach (['u.turno, u.modo', 'u.turno, NULL AS modo', 'NULL AS turno, NULL AS modo'] as $col) {
            try {
                $st = $pdo->prepare("SELECT u.id, u.usuario, u.rol, u.nombre, $col FROM ca_llaves_envio l INNER JOIN usuarios u ON u.id = l.usuario_id
                                      WHERE l.llave = ? AND COALESCE(l.ultimo_uso, l.creado) >= ? AND u.activo = 1");
                $st->execute([$h, date('Y-m-d H:i:s', time() - self::DIAS_LLAVE * 86400)]);
                $u = $st->fetch(PDO::FETCH_ASSOC);
                if (!$u) return null;
                $pdo->prepare("UPDATE ca_llaves_envio SET ultimo_uso = ? WHERE llave = ?")->execute([date('Y-m-d H:i:s'), $h]);
                return $u;
            } catch (\Throwable $e) { /* base vieja sin la columna: se intenta sin ella */ }
        }
        return null;
    }

    public function cerrarSesion(?string $token): array {
        if ($token) $this->pdo->prepare("DELETE FROM sesiones_usuario WHERE token = ?")->execute([$token]);
        return ['status' => 'success', 'message' => 'Sesión cerrada.'];
    }

    private static function cerrarSesionesDe(PDO $pdo, int $id, ?string $menos = null): void {
        if ($menos) $pdo->prepare("DELETE FROM sesiones_usuario WHERE usuario_id = ? AND token <> ?")->execute([$id, $menos]);
        else $pdo->prepare("DELETE FROM sesiones_usuario WHERE usuario_id = ?")->execute([$id]);
    }

    /* La espera crece: los primeros bloqueos cuestan segundos y sólo quien
       insiste llega a los minutos (10 s · 30 s · 2 min · 5 min · 15 min). */
    private static function segundosDeBloqueo(int $intentos): int {
        $ronda = max(1, $intentos - self::MAX_INTENTOS + 1);
        $escalera = [10, 30, 120, 300, 900];
        return $escalera[min($ronda, count($escalera)) - 1];
    }
    private static function textoEspera(int $s): string {
        if ($s < 60) return "Espera $s segundo" . ($s === 1 ? '' : 's');
        $m = (int)ceil($s / 60);
        return "Espera $m minuto" . ($m === 1 ? '' : 's');
    }
    /** El usuario que se escribió, como está en las cuentas: minúsculas y sin acentos ni caracteres que no se ven ('' si trae algo que ninguna
     *  lleva). Para MySQL «cámara» y «camara» son iguales: si aquí contaran como dos, cada forma de escribirlo daría otros cinco intentos. */
    private static function comoSeGuarda(string $u): string {
        $u = strtr(mb_strtolower(trim($u), 'UTF-8'), ['á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n']);
        $u = (string)preg_replace('/[\p{Mn}\p{Cf}]+/u', '', $u);
        return preg_match('/^[a-z0-9._-]{1,50}$/D', $u) ? $u : '';
    }
    /** Los segundos que le faltan a ese usuario para poder intentar otra vez (0: ya puede). */
    private function enEspera(string $usuario): int {
        $st = $this->pdo->prepare("SELECT bloqueado_hasta FROM login_intentos WHERE usuario = ?");
        $st->execute([$usuario]);
        $b = (string)($st->fetchColumn() ?: '');
        return $b !== '' ? max(0, strtotime($b) - time()) : 0;
    }
    /** ¿Ese usuario se puede usar aquí? (válido y que no exista en esta planta ni en otra: el usuario automático de una empresa, api/Documental.php) */
    public function usuarioLibre(string $usuario): bool {
        if (!self::usuarioValido($usuario)) return false;
        $st = $this->pdo->prepare("SELECT 1 FROM usuarios WHERE usuario = ?");
        $st->execute([$usuario]);
        return !$st->fetchColumn() && CuentasPlantas::usuarioEnOtraPlanta($usuario) === null;
    }

    private function anotarFallo(string $usuario): int {
        $this->pdo->prepare(
            "DELETE FROM login_intentos WHERE usuario = ? AND (bloqueado_hasta IS NULL OR bloqueado_hasta < NOW())
                AND ultima_vez < DATE_SUB(NOW(), INTERVAL " . self::OLVIDO_MIN . " MINUTE)"
        )->execute([$usuario]);
        $st = $this->pdo->prepare("SELECT intentos FROM login_intentos WHERE usuario = ?");
        $st->execute([$usuario]);
        $n = (int)($st->fetchColumn() ?: 0) + 1;
        $seg = $n >= self::MAX_INTENTOS ? self::segundosDeBloqueo($n) : 0;
        $this->pdo->prepare(
            "INSERT INTO login_intentos (usuario, intentos, bloqueado_hasta) VALUES (?, 1, IF(? > 0, DATE_ADD(NOW(), INTERVAL ? SECOND), NULL))
             ON DUPLICATE KEY UPDATE intentos = LEAST(intentos + 1, 250), bloqueado_hasta = IF(? > 0, DATE_ADD(NOW(), INTERVAL ? SECOND), NULL)"
        )->execute([$usuario, $seg, $seg, $seg, $seg]);
        return $seg;
    }

    /* ── Primera cuenta de Administración ───────────────────────────────────
       Sólo funciona mientras no hay ninguna cuenta y con la clave de
       instalación que se escribió en config/config.php (CLAVE_INSTALACION):
       así nadie más puede adelantarse a crearla al publicar. */
    public function estadoInstalacion(): array {
        $hay = (int)$this->pdo->query("SELECT COUNT(*) FROM usuarios")->fetchColumn();
        return ['status' => 'success', 'instalar' => $hay === 0,
                // ¿Una cuenta de Administración AVBA de ATC ya puede entrar aquí? Entonces no hace falta crear la primera: se entra con ella
                'conectada' => $hay === 0 && CuentasPlantas::administradaDesdeAtc(),
                // La de la plantilla no vale: el repositorio es público
                'con_clave' => defined('CLAVE_INSTALACION') && strlen((string)CLAVE_INSTALACION) >= 8
                               && CLAVE_INSTALACION !== 'cambia-esta-clave'];
    }

    public function instalar(array $p): array {
        $est = $this->estadoInstalacion();
        if (!$est['instalar']) return ['status' => 'error', 'message' => 'La plataforma ya tiene cuentas: entra con la tuya.'];
        if (!$est['con_clave']) return ['status' => 'error', 'message' => 'Falta una clave de instalación propia (CLAVE_INSTALACION, no la de la plantilla) en config/config.php del servidor.'];
        // Los intentos con la clave también se cuentan y hacen esperar (con un nombre que ningún usuario puede llevar)
        if (($restan = $this->enEspera('*instalacion*')) > 0) return ['status' => 'error', 'espera' => $restan, 'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($restan) . '.'];
        if (!hash_equals((string)CLAVE_INSTALACION, (string)($p['clave'] ?? ''))) {
            $this->anotarFallo('*instalacion*');
            return ['status' => 'error', 'message' => 'La clave de instalación no coincide con la de config/config.php.'];
        }
        $r = $this->crear(['usuario' => $p['usuario'] ?? '', 'nombre' => $p['nombre'] ?? '', 'password' => $p['password'] ?? '', 'rol' => 'ADMIN']);
        if ($r['status'] !== 'success') return $r;
        $st = $this->pdo->prepare("SELECT id, usuario, rol, nombre FROM usuarios WHERE id = ?");
        $st->execute([$r['id']]);
        return $this->abrirSesion($st->fetch(PDO::FETCH_ASSOC), 'instalacion', (string)($p['dispositivo_desc'] ?? '')) + ['instalada' => true];
    }

    /* ── Cuentas (sólo ADMIN) ───────────────────────────────────────────── */
    private static function usuarioValido(string $u): bool {
        return (bool)preg_match('/^[a-z0-9][a-z0-9._-]{2,49}$/', $u);
    }
    private static function sinPerfilAqui(string $rol): string {
        return 'El perfil «' . (self::NOMBRES_ROL[$rol] ?? $rol) . '» no existe en la planta ' . (class_exists('Planta') ? Planta::nombre() : '') . '.';
    }

    public function listar(array $yo = []): array {
        $conTurno = ControlAccesos::asegurarTurnoCuentas($this->pdo);
        $conModo = ControlAccesos::asegurarModoCuentas($this->pdo);
        $filas = $this->pdo->query(
            "SELECT id, usuario, rol, nombre, activo, fecha_alta, ultimo_acceso" . ($conTurno ? ", turno" : ", NULL AS turno") . ($conModo ? ", modo" : ", NULL AS modo") . "
               FROM usuarios ORDER BY FIELD(rol, 'ADMIN', 'PLANTA', 'CLIENTE', 'AVBA', 'MEDICO', 'NOMINA', 'ASISTENCIA', 'SUPERVISOR', 'AUXILIAR', 'DISPOSITIVOS', 'INDUCCION', 'REVISOR', 'MEDICOQUANTUM', 'PROVEEDOR', 'ACCESOS'), FIELD(turno, 'D', 'N'), usuario"
        )->fetchAll(PDO::FETCH_ASSOC);
        $sesiones = [];
        foreach ($this->pdo->query("SELECT usuario_id, COUNT(*) n FROM sesiones_usuario WHERE expira > NOW() GROUP BY usuario_id")->fetchAll(PDO::FETCH_ASSOC) as $f) {
            $sesiones[(int)$f['usuario_id']] = (int)$f['n'];
        }
        $repetidos = CuentasPlantas::repetidosEnOtrasPlantas();
        // Varias plantas con la misma cuenta (api/CuentasPlantas.php): las de aquí que ven otras, los espejos de cuentas de otra
        // planta y las de otra planta que pueden ver ésta y todavía no han entrado aquí
        $vePlantas = CuentasPlantas::todasDeAqui($this->pdo);
        $espejos = CuentasPlantas::espejos($this->pdo);
        $vienen = CuentasPlantas::queVenEsta();
        $desc = Descansos::cuentas($this->pdo);              // (ATC) las del cliente con «Puede programar descansos»
        $enCaseta = CuentasCaseta::cuentas($this->pdo);      // (TMZ) las del administrador de la planta que también son la caseta
        $cuentas = array_map(fn($f) => [
            'otra_planta' => isset($vePlantas[(int)$f['id']]) || isset($espejos[(int)$f['id']]) ? '' : ($repetidos[(string)$f['usuario']] ?? ''),
            'id' => (int)$f['id'], 'usuario' => $f['usuario'], 'rol' => $f['rol'], 'nombre' => $f['nombre'],
            'activo' => (bool)$f['activo'], 'fecha_alta' => $f['fecha_alta'], 'ultimo_acceso' => $f['ultimo_acceso'],
            'turno' => $f['rol'] === 'ACCESOS' && in_array((string)$f['turno'], ['D', 'N'], true) ? (string)$f['turno'] : '',
            'modo' => $f['rol'] === 'ACCESOS' && in_array((string)$f['modo'], ['E', 'S'], true) ? (string)$f['modo'] : '',
            'sesiones' => $sesiones[(int)$f['id']] ?? 0,
            'plantas' => $vePlantas[(int)$f['id']] ?? [],
            'descansos' => $f['rol'] === 'CLIENTE' && isset($desc[(int)$f['id']]),
            'caseta' => $f['rol'] === CuentasCaseta::ROL && isset($enCaseta[(int)$f['id']]),
            'espejo' => isset($espejos[(int)$f['id']]) ? ['clave' => $espejos[(int)$f['id']], 'nombre' => CuentasPlantas::nombreDe($espejos[(int)$f['id']]),
                                                          // ¿la cuenta de allá todavía puede ver ésta? (si esa planta no respondió, no se sabe: null)
                                                          've' => $vienen === null ? null : isset($vienen[(string)$f['usuario']]),
                                                          'retirada' => !CuentasPlantas::instalada($espejos[(int)$f['id']])] : null,
        ], $filas);
        $hay = array_flip(array_map(fn($f) => (string)$f['usuario'], $filas));
        foreach ($vienen ?? [] as $u => $v) {
            if (isset($hay[$u])) continue;
            $cuentas[] = ['otra_planta' => '', 'id' => 0, 'usuario' => $u, 'rol' => $v['rol'], 'nombre' => $v['nombre'], 'activo' => $v['activo'],
                          'fecha_alta' => null, 'ultimo_acceso' => null, 'turno' => '', 'modo' => '', 'sesiones' => 0, 'plantas' => [],
                          'espejo' => ['clave' => $v['planta'], 'nombre' => $v['planta_nombre'], 've' => true], 'pendiente' => true];
        }
        return ['status' => 'success', 'roles' => self::NOMBRES_ROL, 'planta' => class_exists('Planta') ? Planta::nombre() : '',
                'planta_clave' => CuentasPlantas::aqui(),
                // Las otras plantas instaladas (casillas «Plantas que puede ver»), cuáles puede dar quien está aquí (las que él ve) y a qué
                // perfiles: Administración AVBA que ve varias plantas vive en ATC
                'plantas_otras' => CuentasPlantas::otras(),
                'mis_plantas' => array_column(CuentasPlantas::deSesion($this->pdo, $yo), 'clave'), 'veo_todas' => CuentasPlantas::veTodas($this->pdo, $yo),
                'roles_plantas' => array_values(array_diff(CuentasPlantas::ROLES, CuentasPlantas::aqui() === CuentasPlantas::CASA_ADMIN ? [] : ['ADMIN'])),
                'casa_admin' => CuentasPlantas::nombreDe(CuentasPlantas::CASA_ADMIN),
                // Los perfiles que sólo existen en esta planta (CDU: el supervisor de cursos DC-3): Cuentas los ofrece sólo aquí
                'perfiles_planta' => array_values(array_filter(self::ROLES_DE_PLANTA, fn($r) => self::perfilDisponible($r))),
                // ¿Cómo registra cada tableta lo decide el guardia? (CDU: regla modoEquipo): lo de Cuentas es con lo que empieza
                'modo_equipo' => class_exists('Planta') && Planta::modoEquipo(),
                // (ATC) ¿Esta planta tiene los descansos programados? Cuentas ofrece al cliente la casilla «Puede programar descansos»
                'descansos_disponible' => Descansos::disponible(),
                'caseta_disponible' => CuentasCaseta::disponible(),          // (TMZ, cuidado 58) la casilla «También es la caseta»
                'cuentas' => $cuentas];
    }

    public function crear(array $p, array $yo = []): array {
        $usuario = strtolower(trim((string)($p['usuario'] ?? '')));
        $nombre = mb_substr(textoEstandar($p['nombre'] ?? ''), 0, 150);
        $rol = strtoupper(trim((string)($p['rol'] ?? '')));
        $pass = (string)($p['password'] ?? '');
        if (!self::usuarioValido($usuario)) return ['status' => 'error', 'message' => 'El usuario lleva de 3 a 50 letras minúsculas, números, punto, guion o guion bajo (sin espacios ni acentos).'];
        if ($nombre === '') return ['status' => 'error', 'message' => 'Escribe el nombre de la cuenta.'];
        if (!in_array($rol, self::ROLES, true)) return ['status' => 'error', 'message' => 'Elige el perfil de la cuenta.'];
        if (!self::perfilDisponible($rol)) return ['status' => 'error', 'message' => self::sinPerfilAqui($rol)];
        if (mb_strlen($pass) < self::MIN_CONTRASENA) return ['status' => 'error', 'message' => 'La contraseña debe tener al menos ' . self::MIN_CONTRASENA . ' caracteres.'];
        if (($m = self::facil($pass, $usuario, $nombre)) !== '') return ['status' => 'error', 'message' => $m];
        // Guardia de caseta: su turno (día o noche) decide el turno de todo lo que registra.
        // Equipo fijo (sólo entradas o sólo salidas): sin turno, va por el reloj. En la planta donde cómo registra cada tableta lo
        // decide el guardia en la caseta (CDU, regla modoEquipo; pedido del usuario: «que ya no pida el cómo registra, que sea
        // decisión del guardia desde su perfil»), la cuenta no lo tiene: siempre lleva su turno.
        $modo = $rol === 'ACCESOS' && !self::modoPorTableta() ? strtoupper(trim((string)($p['modo'] ?? ''))) : '';
        if ($modo !== '' && !isset(ControlAccesos::MODOS[$modo])) return ['status' => 'error', 'message' => 'Elige cómo registra la cuenta.'];
        $turno = strtoupper(trim((string)($p['turno'] ?? '')));
        if ($rol === 'ACCESOS' && $modo === '' && !in_array($turno, ['D', 'N', self::POR_HORA], true)) return ['status' => 'error', 'message' => 'Elige el turno del guardia: día y noche (según la hora), sólo día o sólo noche.'];
        $porHora = $rol === 'ACCESOS' && $turno === self::POR_HORA;
        if ($rol !== 'ACCESOS' || $modo !== '' || $porHora) $turno = '';
        $st = $this->pdo->prepare("SELECT id FROM usuarios WHERE usuario = ?");
        $st->execute([$usuario]);
        if ($st->fetchColumn()) return ['status' => 'error', 'message' => "Ya existe la cuenta «{$usuario}»."];
        // La cuenta que también ve otras plantas (casillas «Plantas que puede ver»): se revisa antes de crearla
        [$plantas, $errPlantas, $codigo] = CuentasPlantas::revisar($this->pdo, $yo, $usuario, $rol, $p['plantas'] ?? [], [], !empty($p['unir']));
        if ($errPlantas) return ['status' => 'error', 'codigo' => $codigo, 'message' => $errPlantas];
        // Un usuario no se repite entre plantas: al entrar, el sistema lleva a cada quien a la suya sin preguntar. Sólo Administración
        // AVBA en ATC, si es la misma persona: se le marca esa planta y se unen
        if (($o = CuentasPlantas::usuarioEnOtraPlanta($usuario, $plantas)) !== null) {
            if ($rol === 'ADMIN' && $o['rol'] === 'ADMIN') return ['status' => 'error', 'message' => CuentasPlantas::aqui() === CuentasPlantas::CASA_ADMIN
                ? "En la planta {$o['nombre']} ya hay una cuenta de Administración «{$usuario}». Si es la misma persona, marca también la planta {$o['nombre']} en «Plantas que puede ver»: se unen y entra a las dos con una sola contraseña. Si es otra persona, usa otro usuario."
                : "«{$usuario}» ya es una cuenta de Administración en la planta {$o['nombre']}. Si es la misma persona no hace falta crearla aquí: en Cuentas de la planta " . CuentasPlantas::nombreDe(CuentasPlantas::CASA_ADMIN) . ' márcale esta planta y entra con la misma contraseña. Si es otra persona, usa otro usuario.'];
            $sug = self::usuarioValido(CuentasPlantas::aqui() . '.' . $usuario) ? ' (por ejemplo «' . CuentasPlantas::aqui() . '.' . $usuario . '»)' : '';
            return ['status' => 'error', 'message' => "Ya existe la cuenta «{$usuario}» en la planta {$o['nombre']}. Cada persona entra con su usuario y el sistema la lleva a su planta, así que un usuario no se repite entre plantas: usa otro{$sug}."];
        }
        $this->pdo->prepare("INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo) VALUES (?, ?, ?, ?, 1)")
                  ->execute([$usuario, password_hash($pass, PASSWORD_DEFAULT), $rol, $nombre]);
        $id = (int)$this->pdo->lastInsertId();
        $msg = "Cuenta «{$usuario}» creada.";
        if ($plantas) {
            CuentasPlantas::guardar($this->pdo, $id, $plantas, (string)($yo['usuario'] ?? ''));
            $msg .= ' También ve ' . CuentasPlantas::textoPlantas($plantas) . ': con el mismo usuario y contraseña entra a todas.';
        }
        // (ATC) El cliente que programa descansos (la casilla de Cuentas; api/Descansos.php)
        if ($rol === 'CLIENTE' && !empty($p['descansos']) && Descansos::disponible()) {
            Descansos::ponerCuenta($this->pdo, $id, true, (string)($yo['usuario'] ?? ''));
            $msg .= ' Puede programar descansos.';
        }
        if ($rol === CuentasCaseta::ROL && !empty($p['caseta']) && CuentasCaseta::disponible()) {      // (TMZ, cuidado 58)
            CuentasCaseta::poner($this->pdo, $id, true, (string)($yo['usuario'] ?? ''));
            $msg .= ' También registra entradas y salidas, como la caseta.';
        }
        if ($turno !== '') {
            if (!ControlAccesos::asegurarTurnoCuentas($this->pdo)) return ['status' => 'success', 'id' => $id, 'message' => $msg . ' El servidor no pudo guardar su turno: avisa a AVBA.'];
            $this->pdo->prepare("UPDATE usuarios SET turno = ? WHERE id = ?")->execute([$turno, $id]);
            $msg .= ' ' . ucfirst(ControlAccesos::TURNOS[$turno]) . '.';
        }
        if ($porHora) $msg .= ' Día y noche: el turno va por la hora.';
        if ($modo !== '') {
            if (!ControlAccesos::asegurarModoCuentas($this->pdo)) return ['status' => 'success', 'id' => $id, 'message' => $msg . ' El servidor no pudo guardar su modo: avisa a AVBA.'];
            $this->pdo->prepare("UPDATE usuarios SET modo = ? WHERE id = ?")->execute([$modo, $id]);
            $msg .= ' Equipo fijo de ' . ControlAccesos::MODOS[$modo] . 's.';
        }
        return ['status' => 'success', 'id' => $id, 'message' => $msg];
    }

    /** ¿Cómo registra cada tableta lo decide el guardia en la caseta (CDU, regla modoEquipo)? Entonces la cuenta no lo tiene. */
    private static function modoPorTableta(): bool { return class_exists('Planta') && Planta::modoEquipo(); }

    /** Cambia nombre, perfil, contraseña o si está activa. No deja la plataforma sin Administración. */
    public function editar(array $p, array $yo): array {
        $id = (int)($p['id'] ?? 0);
        $st = $this->pdo->prepare("SELECT id, usuario, rol, nombre, activo FROM usuarios WHERE id = ?");
        $st->execute([$id]);
        $c = $st->fetch(PDO::FETCH_ASSOC);
        if (!$c) return ['status' => 'error', 'message' => 'Esa cuenta no existe.'];
        // La copia de una cuenta de otra planta que también ve ésta: se cambia en su planta (aquí sólo la sigue)
        if ($esp = CuentasPlantas::espejoDe($this->pdo, $id)) {
            $n = CuentasPlantas::nombreDe($esp['origen']);
            if (array_key_exists('activo', $p) && empty($p['activo']) && CuentasPlantas::apagarSinPlanta($this->pdo, $id, $esp['origen'])) {
                return ['status' => 'success', 'message' => "Cuenta «{$c['usuario']}» desactivada (su planta, {$n}, ya no está instalada)."];
            }
            return ['status' => 'error', 'message' => "La cuenta «{$c['usuario']}» es de la planta {$n} (también ve esta planta): su nombre, su perfil, su contraseña y las plantas que ve se cambian en Cuentas de la planta {$n}."];
        }
        $sets = []; $args = []; $cerrar = false;

        if (array_key_exists('nombre', $p)) {
            $n = mb_substr(textoEstandar($p['nombre']), 0, 150);
            if ($n === '') return ['status' => 'error', 'message' => 'El nombre no puede quedar vacío.'];
            $sets[] = 'nombre = ?'; $args[] = $n;
        }
        $rol = $c['rol'];
        if (array_key_exists('rol', $p)) {
            $rol = strtoupper(trim((string)$p['rol']));
            if (!in_array($rol, self::ROLES, true)) return ['status' => 'error', 'message' => 'Elige el perfil de la cuenta.'];
            if ($rol !== $c['rol'] && !self::perfilDisponible($rol)) return ['status' => 'error', 'message' => self::sinPerfilAqui($rol)];
            if ($rol !== $c['rol']) { $sets[] = 'rol = ?'; $args[] = $rol; $cerrar = true; }
        }
        $activo = (int)$c['activo'];
        if (array_key_exists('activo', $p)) {
            $activo = !empty($p['activo']) ? 1 : 0;
            if ($activo !== (int)$c['activo']) { $sets[] = 'activo = ?'; $args[] = $activo; if (!$activo) $cerrar = true; }
        }
        if (!empty($p['password'])) {
            if (mb_strlen((string)$p['password']) < self::MIN_CONTRASENA) return ['status' => 'error', 'message' => 'La contraseña debe tener al menos ' . self::MIN_CONTRASENA . ' caracteres.'];
            if (($m = self::facil((string)$p['password'], (string)$c['usuario'], (string)($p['nombre'] ?? $c['nombre'] ?? ''))) !== '') return ['status' => 'error', 'message' => $m];
            $sets[] = 'password_hash = ?'; $args[] = password_hash((string)$p['password'], PASSWORD_DEFAULT); $cerrar = true;
        }
        // Modo (equipo fijo de entradas o de salidas) y turno del guardia. En CDU (regla modoEquipo) la cuenta no lo tiene: lo
        // decide el guardia en cada tableta; al editar una cuenta de antes que lo tenía, se le quita (y ya se le puede poner turno)
        $porTableta = self::modoPorTableta();
        $modoAntes = $this->modoDe($id);
        $modo = $rol === 'ACCESOS' && !$porTableta ? $modoAntes : '';
        if ($rol === 'ACCESOS' && !$porTableta && array_key_exists('modo', $p)) {
            $modo = strtoupper(trim((string)$p['modo']));
            if ($modo !== '' && !isset(ControlAccesos::MODOS[$modo])) return ['status' => 'error', 'message' => 'Elige cómo registra la cuenta.'];
        }
        if ($modo !== $modoAntes) {
            if (!ControlAccesos::asegurarModoCuentas($this->pdo)) return ['status' => 'error', 'message' => 'El servidor no pudo guardar el modo: avisa a AVBA.'];
            $sets[] = 'modo = ?'; $args[] = $modo !== '' ? $modo : null;
        }
        $turnoAntes = $this->turnoDe($id);
        $turno = $rol === 'ACCESOS' ? $turnoAntes : '';
        if ($rol === 'ACCESOS' && $modo === '' && array_key_exists('turno', $p)) {
            $turno = strtoupper(trim((string)$p['turno']));
            if (!in_array($turno, ['D', 'N', self::POR_HORA], true)) return ['status' => 'error', 'message' => 'Elige el turno del guardia: día y noche (según la hora), sólo día o sólo noche.'];
            if ($turno === self::POR_HORA) $turno = '';
        }
        if ($modo !== '') $turno = '';                                   // equipo fijo: turno del reloj
        if ($turno !== $turnoAntes) {
            if (!ControlAccesos::asegurarTurnoCuentas($this->pdo)) return ['status' => 'error', 'message' => 'El servidor no pudo guardar el turno: avisa a AVBA.'];
            $sets[] = 'turno = ?'; $args[] = $turno !== '' ? $turno : null;
        }
        // Las otras plantas que ve: se quitan si cambia a un perfil que sólo es de su planta
        $plantasAntes = CuentasPlantas::plantasDe($this->pdo, $id);
        $plantas = $plantasAntes;
        if (array_key_exists('plantas', $p) || !in_array($rol, CuentasPlantas::ROLES, true)) {
            [$plantas, $errPlantas, $codigo] = CuentasPlantas::revisar($this->pdo, $yo, (string)$c['usuario'], $rol,
                in_array($rol, CuentasPlantas::ROLES, true) ? ($p['plantas'] ?? []) : [], $plantasAntes, !empty($p['unir']));
            if ($errPlantas) return ['status' => 'error', 'codigo' => $codigo, 'message' => $errPlantas];
        } elseif ($plantas && $rol !== $c['rol'] && in_array('ADMIN', [$rol, $c['rol']], true)) {
            return ['status' => 'error', 'message' => 'Esta cuenta ve varias plantas: al cambiarle el perfil elige también qué plantas ve.'];
        }
        $cambianPlantas = $plantas !== $plantasAntes;
        // (ATC) «Puede programar descansos»: sólo el cliente; si deja de serlo, se le quita
        $descAntes = Descansos::cuentaPuede($this->pdo, $id);
        $desc = $rol === 'CLIENTE' && Descansos::disponible() ? (array_key_exists('descansos', $p) ? !empty($p['descansos']) : $descAntes) : false;
        $cambiaDesc = $desc !== $descAntes;
        // (TMZ, cuidado 58) «También es la caseta»: sólo el administrador de la planta; si deja de serlo, se le quita
        $casAntes = isset(CuentasCaseta::cuentas($this->pdo)[$id]);
        $cas = $rol === CuentasCaseta::ROL && CuentasCaseta::disponible() ? (array_key_exists('caseta', $p) ? !empty($p['caseta']) : $casAntes) : false;
        $cambiaCas = $cas !== $casAntes;
        if (!$sets && !$cambianPlantas && !$cambiaDesc && !$cambiaCas) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $esYo = (int)$c['id'] === (int)($yo['id'] ?? 0);
        if ($esYo && ($rol !== 'ADMIN' || !$activo)) return ['status' => 'error', 'message' => 'No puedes quitarte el perfil de Administración ni desactivar tu propia cuenta.'];
        if ($esYo && $cambianPlantas) return ['status' => 'error', 'message' => 'Las plantas de tu propia cuenta las cambia otra cuenta de Administración.'];
        // La cuenta que ve varias plantas: su contraseña y su perfil sirven en todas, así que los cambia quien también las ve. Quien no,
        // puede quitarle esas plantas o desactivarla (menos si es de Administración)
        if ($ajenas = CuentasPlantas::fueraDeAlcance($this->pdo, $yo, $c['rol'] === 'ADMIN' ? $plantasAntes : $plantas)) {
            if ($c['rol'] === 'ADMIN' || !empty($p['password']) || $rol !== $c['rol'] || ($activo && !(int)$c['activo'])) {
                return ['status' => 'error', 'message' => "La cuenta «{$c['usuario']}» ve " . CuentasPlantas::textoPlantas($ajenas) . ', que tu cuenta no ve: la cambia una cuenta de Administración AVBA que también '
                        . (count($ajenas) > 1 || in_array(CuentasPlantas::TODAS, $ajenas, true) ? 'las' : 'la') . ' vea.' . ($c['rol'] === 'ADMIN' ? '' : ' Tú puedes desactivarla o quitarle esa planta.')];
            }
        }
        if ($c['rol'] === 'ADMIN' && (int)$c['activo'] && ($rol !== 'ADMIN' || !$activo)) {
            $n = (int)$this->pdo->query("SELECT COUNT(*) FROM usuarios WHERE rol = 'ADMIN' AND activo = 1")->fetchColumn();
            if ($n <= 1) return ['status' => 'error', 'message' => 'Tiene que quedar al menos una cuenta de Administración activa.'];
        }

        $args[] = $id;
        if ($sets) $this->pdo->prepare("UPDATE usuarios SET " . implode(', ', $sets) . " WHERE id = ?")->execute($args);
        if ($cambianPlantas) CuentasPlantas::guardar($this->pdo, $id, $plantas, (string)($yo['usuario'] ?? ''));
        if ($cambiaDesc) Descansos::ponerCuenta($this->pdo, $id, $desc, (string)($yo['usuario'] ?? ''));
        if ($cambiaCas) { CuentasCaseta::poner($this->pdo, $id, $cas, (string)($yo['usuario'] ?? '')); $cerrar = true; }   // su pantalla cambia: que vuelva a entrar
        // Con contraseña nueva, perfil nuevo o desactivada: se cierran sus sesiones abiertas
        // (las mías, menos la de este equipo).
        if ($cerrar) self::cerrarSesionesDe($this->pdo, $id, $esYo ? ($yo['token'] ?? null) : null);
        if (!empty($p['password'])) $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$c['usuario']]);
        return ['status' => 'success', 'message' => "Cuenta «{$c['usuario']}» actualizada."
                . ($modo !== $modoAntes ? ($modo !== '' ? ' Ahora es un equipo fijo de ' . ControlAccesos::MODOS[$modo] . 's.'
                                         : ($porTableta ? ' Cómo registra cada tableta lo decide el guardia en la caseta.' : ' Ahora registra con botones.')) : '')
                . ($turno !== $turnoAntes && $rol === 'ACCESOS' && $modo === '' ? ($turno !== '' ? ' Ahora es del ' . ControlAccesos::TURNOS[$turno] . '.' : ' Ahora es de día y de noche: el turno va por la hora.') : '')
                . ($cambianPlantas ? ($plantas ? ' Ve también ' . CuentasPlantas::textoPlantas($plantas) . ': con el mismo usuario y contraseña entra a todas.'
                                               : ' Ya sólo ve esta planta.') : '')
                . ($cambiaDesc ? ($desc ? ' Ya puede programar descansos.' : ' Ya no programa descansos.') : '')
                . ($cambiaCas ? ($cas ? ' También registra entradas y salidas, como la caseta: que vuelva a iniciar sesión.' : ' Ya no registra entradas ni salidas.') : '')];
    }

    /** Cualquier cuenta cambia su propia contraseña (con la actual). */
    public function cambiarMiContrasena(array $p, array $yo): array {
        // La copia de una cuenta de otra planta: su contraseña es la de su planta y se cambia allá (index.html lleva ahí)
        if ($esp = CuentasPlantas::espejoDe($this->pdo, (int)$yo['id'])) {
            $n = CuentasPlantas::nombreDe($esp['origen']);
            return ['status' => 'error', 'codigo' => 'EN_SU_PLANTA', 'planta' => $esp['origen'], 'planta_nombre' => $n,
                    'message' => "Tu cuenta es de la planta {$n}: tu contraseña se cambia allá (es la misma para todas tus plantas)."];
        }
        // Equivocarse en la actual también cuenta y hace esperar: en una sesión abierta en otro equipo no se puede adivinar sin límite
        $usuario = (string)($yo['usuario'] ?? '');
        if (($restan = $this->enEspera($usuario)) > 0) return ['status' => 'error', 'espera' => $restan, 'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($restan) . '.'];
        $st = $this->pdo->prepare("SELECT password_hash FROM usuarios WHERE id = ?");
        $st->execute([(int)$yo['id']]); $hash = (string)$st->fetchColumn(); $act = (string)($p['actual'] ?? '');
        if (!password_verify($act, $hash) && (($otra = self::comoSeGenero($act)) === '' || !password_verify($otra, $hash))) {
            $espera = $this->anotarFallo($usuario);
            return ['status' => 'error', 'message' => $espera > 0 ? 'Demasiados intentos fallidos. ' . self::textoEspera($espera) . '.' : 'La contraseña actual no es correcta.'] + ($espera > 0 ? ['espera' => $espera] : []);
        }
        $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$usuario]);
        $nueva = trim((string)($p['nueva'] ?? ''));      // pegada con un espacio al final, después no entraría
        if (mb_strlen($nueva) < self::MIN_CONTRASENA) return ['status' => 'error', 'message' => 'La contraseña nueva debe tener al menos ' . self::MIN_CONTRASENA . ' caracteres.'];
        if (($m = self::facil($nueva, (string)($yo['usuario'] ?? ''), (string)($yo['nombre'] ?? ''))) !== '') return ['status' => 'error', 'message' => $m];
        $this->pdo->prepare("UPDATE usuarios SET password_hash = ? WHERE id = ?")->execute([password_hash($nueva, PASSWORD_DEFAULT), (int)$yo['id']]);
        self::cerrarSesionesDe($this->pdo, (int)$yo['id'], $yo['token'] ?? null);
        $otras = CuentasPlantas::deSesion($this->pdo, $yo);
        return ['status' => 'success', 'message' => 'Contraseña cambiada. Las sesiones de tus otros equipos se cerraron.'
                . ($otras ? ' En ' . CuentasPlantas::textoPlantas(array_column($otras, 'clave')) . ' entra con la contraseña nueva.' : '')];
    }

    /**
     * VERIFICAR_MI_CONTRASENA (CDU, regla modoEquipo): quien está en la tableta confirma con su contraseña que es el guardia, para
     * quitar «Siempre ENTRADA/SALIDA» (en la tableta sola cualquiera que pase podría tocarla). Con el mismo límite de intentos del
     * inicio de sesión: los fallos cuentan para esa cuenta y, después de varios, hay que esperar.
     */
    public function verificarMiContrasena(array $p, array $yo): array {
        $usuario = (string)($yo['usuario'] ?? '');
        $pass = (string)($p['password'] ?? '');
        if ($pass === '') return ['status' => 'error', 'message' => 'Escribe tu contraseña.'];
        $st = $this->pdo->prepare("SELECT bloqueado_hasta FROM login_intentos WHERE usuario = ?");
        $st->execute([$usuario]);
        $hasta = (string)($st->fetchColumn() ?: '');
        if ($hasta !== '' && strtotime($hasta) > time()) {
            $restan = max(1, strtotime($hasta) - time());
            return ['status' => 'error', 'espera' => $restan, 'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($restan) . '.'];
        }
        $st = $this->pdo->prepare("SELECT password_hash FROM usuarios WHERE id = ? AND activo = 1");
        $st->execute([(int)($yo['id'] ?? 0)]);
        if (!password_verify($pass, (string)($st->fetchColumn() ?: ''))) {
            $espera = $this->anotarFallo($usuario);
            if ($espera > 0) return ['status' => 'error', 'espera' => $espera, 'message' => 'Demasiados intentos fallidos. ' . self::textoEspera($espera) . '.'];
            return ['status' => 'error', 'message' => 'La contraseña no es correcta.'];
        }
        $this->pdo->prepare("DELETE FROM login_intentos WHERE usuario = ?")->execute([$usuario]);
        return ['status' => 'success'];
    }
}
