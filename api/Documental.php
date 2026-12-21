<?php
/**
 * EL CONTROL DOCUMENTAL DE CONTRATISTAS (fase 1; cuidado 51; sólo la planta con la regla documental: TMZ).
 *
 * Pedido del usuario (21/12/2026): «Necesito que prepares todo para una nueva planta, quantum tamazunchale, todo lo que ya tenemos
 * inclusive el control documental». Sus respuestas: un módulo real, por fases; la revisión la hace AVBA; la base del personal saldrá
 * del control documental (fase 2); la lista de documentos la da el cliente (mientras, se edita en la pantalla).
 *
 * Fase 1 (esto):
 *  · Administración AVBA da de alta a cada empresa (proveedor o contratista) con su cuenta (perfil PROVEEDOR, ligada a su empresa:
 *    doc_cuentas) y los correos a los que le llegan los avisos, y define la lista de documentos que se piden (doc_tipos): de la
 *    empresa (E) o de cada persona (P; también sólo para quien hace una actividad: «Trabajos en altura»), con su vigencia —no vence
 *    (N), trae su fecha de vencimiento (V) o vale N días desde su fecha (D)— y cuántas hojas trae.
 *  · El proveedor (proveedor.html) registra a su personal (nombre y CURP validada con su dígito verificador; NSS opcional, también
 *    con su dígito) y sube cada documento con la cámara del teléfono o un PDF: primero los datos (DOC_SUBIR) y después cada hoja
 *    (DOC_ARCHIVO, multipart), como el reporte del turno del servicio médico (api/ReportesMedico.php); con poca señal se vuelve a
 *    mandar sólo lo que falta. Un documento llega a la revisión cuando llegaron todas sus hojas.
 *  · La revisión documental de AVBA (perfil REVISOR, y Administración; documental.html) revisa la fila (DOC_COLA) y aprueba (con la
 *    fecha y el vencimiento que ve en el documento), observa (se puede corregir) o rechaza (no es el documento) con su motivo; al
 *    observar o rechazar, a la empresa le llega un aviso por correo (api/Correo.php, el correo de certificaciones@avba.com.mx).
 *  · Cada requisito dice cómo está: falta, se está subiendo, en revisión, observado, rechazado, vigente, por vencer o vencido; un
 *    documento aprobado sigue contando mientras su renovación se revisa.
 *
 * Las invitaciones (21/12/2026; sección «Las invitaciones», más abajo): el administrador de la planta (y Administración) escribe el
 * correo de la empresa y le llega el enlace para registrar su empresa y su cuenta y entrar a su portal (invitacion.html).
 *
 * Fases siguientes (no están aquí): la persona aprobada recibe su carnet TMZ y la caseta decide con los documentos (fase 2); la
 * revisión automática (OCR, CURP, NSS, RFC, vigencias) y el tablero del cliente (fase 3).
 *
 * Los archivos viven en uploads/accesos/documental/<empresa>/AAAA/MM/ (cerrada al acceso directo: INE, altas del IMSS…) y se ven
 * por descargar.php (tipo=doc_hoja): Administración y la revisión, cualquiera; el proveedor, sólo los de su empresa.
 */
final class Documental {
    public const PROVEEDOR = 'PROVEEDOR';
    public const REVISOR = 'REVISOR';
    public const CARPETA = 'documental';
    public const MAX_HOJAS = 10;                 // hojas (fotos o PDF) por documento
    public const LADO_FOTO = 2400;               // px: un documento se lee bien (la pantalla ya lo manda de 2000)
    public const AVISO_DIAS = 15;                // por omisión, con cuántos días antes se avisa que vence
    public const MAX_DIAS = 3660;                // la vigencia de un documento: a lo más 10 años
    public const DIAS_AVISOS = 30;               // los avisos que ve el proveedor
    public const MAX_COLA = 300;
    public const MAX_CORREOS = 6;
    /** Lo que más se observa (la pantalla de la revisión los ofrece de un toque) */
    public const MOTIVOS = ['No se lee', 'Está vencido', 'No es el documento que se pide', 'Es de otra persona', 'Le falta firma o sello',
                            'Está incompleto (falta una hoja)', 'Los datos no coinciden con los registrados'];
    public const VIGENCIAS = ['N' => 'No vence', 'V' => 'Trae su fecha de vencimiento', 'D' => 'Vale un tiempo desde su fecha'];
    public const ESTADOS = ['C' => 'Se está subiendo', 'P' => 'Por revisar', 'A' => 'Aprobado', 'O' => 'Observado', 'R' => 'Rechazado', 'X' => 'Quitado'];
    /** Las acciones del control documental (api/index.php las manda aquí) */
    public const ACCIONES = ['DOC_MIO', 'DOC_COLA', 'DOC_REVISAR', 'DOC_EMPRESAS', 'DOC_EMPRESA', 'DOC_EMPRESA_GUARDAR', 'DOC_CUENTA_CREAR',
                             'DOC_CUENTA_EDITAR', 'DOC_TIPOS', 'DOC_TIPO_GUARDAR', 'DOC_TIPO_ORDEN', 'DOC_TIPOS_TIPICOS', 'DOC_PERSONA',
                             'DOC_PERSONA_GUARDAR', 'DOC_PERSONA_BAJA', 'DOC_SUBIR', 'DOC_ARCHIVO', 'DOC_QUITAR',
                             'DOC_INVITAR', 'DOC_INVITACIONES', 'DOC_INVITACION_REENVIAR', 'DOC_INVITACION_CANCELAR'];
    /** Las invitaciones: lo único del control documental que hace el administrador de la planta (y Administración AVBA) */
    public const ACCIONES_PLANTA = ['DOC_INVITAR', 'DOC_INVITACIONES', 'DOC_INVITACION_REENVIAR', 'DOC_INVITACION_CANCELAR'];
    /** Sin sesión, con la clave de la invitación en el encabezado X-Invitacion: verla y registrar a la empresa */
    public const ACCIONES_INVITACION = ['DOC_INV_VER', 'DOC_INV_ACEPTAR'];
    public const DIAS_INVITACION = 14;          // cuánto vale una invitación (al reenviarla, otra vez)
    public const POR_HORA_INVITAR = 30;         // invitaciones por cuenta por hora
    public const MAX_INVITACIONES = 300;        // las que enseña la lista
    /** Lo único que puede pedir el proveedor (además de su sesión y su contraseña) */
    public const ACCIONES_PROVEEDOR = ['DOC_MIO', 'DOC_PERSONA', 'DOC_PERSONA_GUARDAR', 'DOC_PERSONA_BAJA', 'DOC_SUBIR', 'DOC_ARCHIVO', 'DOC_QUITAR'];
    /** Lo único que puede pedir la revisión documental: revisar, ver las empresas y su personal y subir por la empresa */
    public const ACCIONES_REVISOR = ['DOC_COLA', 'DOC_REVISAR', 'DOC_EMPRESAS', 'DOC_EMPRESA', 'DOC_PERSONA', 'DOC_PERSONA_GUARDAR',
                                     'DOC_PERSONA_BAJA', 'DOC_TIPOS', 'DOC_SUBIR', 'DOC_ARCHIVO', 'DOC_QUITAR'];
    /** Lo que cambia algo (sólo por POST) */
    public const SOLO_POST = ['DOC_REVISAR', 'DOC_EMPRESA_GUARDAR', 'DOC_CUENTA_CREAR', 'DOC_CUENTA_EDITAR', 'DOC_TIPO_GUARDAR', 'DOC_TIPO_ORDEN',
                              'DOC_TIPOS_TIPICOS', 'DOC_PERSONA_GUARDAR', 'DOC_PERSONA_BAJA', 'DOC_SUBIR', 'DOC_ARCHIVO', 'DOC_QUITAR',
                              'DOC_INVITAR', 'DOC_INVITACION_REENVIAR', 'DOC_INVITACION_CANCELAR'];

    /**
     * La lista típica de un contratista (Administración la agrega de un toque y la cambia con la del cliente): lo que suele pedir una
     * planta con REPSE. [ámbito, nombre, vigencia, días, hojas, actividad, ayuda]
     */
    public const TIPICOS = [
        ['E', 'Constancia de situación fiscal', 'D', 90, 1, '', 'La del SAT, con fecha de los últimos 3 meses.'],
        ['E', 'Opinión de cumplimiento del SAT (32-D)', 'D', 30, 1, '', 'En sentido POSITIVO, con fecha de los últimos 30 días.'],
        ['E', 'Opinión de cumplimiento del IMSS', 'D', 30, 1, '', 'En sentido POSITIVO, con fecha de los últimos 30 días.'],
        ['E', 'Opinión de cumplimiento del INFONAVIT', 'D', 30, 1, '', 'Sin adeudos, con fecha de los últimos 30 días.'],
        ['E', 'Registro REPSE', 'V', 0, 1, '', 'El aviso de registro de la STPS: escribe hasta cuándo vale (dura 3 años).'],
        ['E', 'Pago del SUA del mes', 'D', 45, 2, '', 'La cédula de determinación y el comprobante de pago del mes más reciente.'],
        ['E', 'Póliza de responsabilidad civil', 'V', 0, 1, '', 'La carátula de la póliza con su vigencia.'],
        ['E', 'Acta constitutiva', 'N', 0, 1, '', 'Basta la primera hoja y la de la inscripción en el registro público.'],
        ['P', 'Identificación oficial (INE)', 'V', 0, 2, '', 'Frente y reverso. Escribe hasta qué año vale (la vigencia que trae la credencial).'],
        ['P', 'Alta en el IMSS', 'N', 0, 1, '', 'El aviso de alta en el IMSS o la constancia de vigencia de derechos.'],
        ['P', 'Certificado médico', 'D', 365, 1, '', 'Que diga que está apto para trabajar, firmado por el médico.'],
        ['P', 'Constancia de inducción de seguridad', 'D', 180, 1, '', 'La de la inducción de seguridad de la planta.'],
        ['P', 'DC-3 Trabajos en altura', 'D', 365, 1, 'Trabajos en altura', 'La constancia DC-3 del curso (NOM-009-STPS).'],
        ['P', 'DC-3 Espacios confinados', 'D', 365, 1, 'Espacios confinados', 'La constancia DC-3 del curso (NOM-033-STPS).'],
        ['P', 'DC-3 Trabajos en caliente (soldadura y corte)', 'D', 365, 1, 'Trabajos en caliente', 'La constancia DC-3 del curso (NOM-027-STPS).'],
        ['P', 'DC-3 Izaje y maniobras', 'D', 365, 1, 'Izaje y maniobras', 'La constancia DC-3 del curso de operación de grúas e izaje.'],
    ];

    private PDO $pdo;
    public function __construct(PDO $pdo) { $this->pdo = $pdo; self::asegurar($pdo); }

    public static function asegurar(PDO $pdo): void {
        static $hecho = [];
        $k = spl_object_id($pdo);
        if (isset($hecho[$k])) return;
        // Nacen completas (el hosting no deja ALTER): con las columnas que usarán las fases siguientes
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_empresas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            nombre VARCHAR(200) NOT NULL,
            clave VARCHAR(200) NOT NULL DEFAULT '',
            rfc VARCHAR(13) NOT NULL DEFAULT '',
            contacto VARCHAR(150) NOT NULL DEFAULT '',
            correos VARCHAR(600) NOT NULL DEFAULT '',
            telefono VARCHAR(40) NOT NULL DEFAULT '',
            nota VARCHAR(500) NOT NULL DEFAULT '',
            padre_id INT NULL,
            activo TINYINT NOT NULL DEFAULT 1,
            creado DATETIME NOT NULL,
            creado_por VARCHAR(150) NOT NULL DEFAULT '',
            cambiado DATETIME NULL,
            cambiado_por VARCHAR(150) NOT NULL DEFAULT '',
            KEY idx_clave (clave)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_cuentas (
            usuario_id INT PRIMARY KEY,
            empresa_id INT NOT NULL,
            creado DATETIME NOT NULL,
            creado_por VARCHAR(150) NOT NULL DEFAULT '',
            KEY idx_empresa (empresa_id)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_tipos (
            id INT AUTO_INCREMENT PRIMARY KEY,
            ambito CHAR(1) NOT NULL,
            nombre VARCHAR(150) NOT NULL,
            ayuda VARCHAR(500) NOT NULL DEFAULT '',
            actividad VARCHAR(80) NOT NULL DEFAULT '',
            obligatorio TINYINT NOT NULL DEFAULT 1,
            vigencia CHAR(1) NOT NULL DEFAULT 'N',
            dias SMALLINT NOT NULL DEFAULT 0,
            aviso_dias SMALLINT NOT NULL DEFAULT 15,
            paginas TINYINT NOT NULL DEFAULT 1,
            orden SMALLINT NOT NULL DEFAULT 0,
            activo TINYINT NOT NULL DEFAULT 1,
            creado DATETIME NOT NULL,
            creado_por VARCHAR(150) NOT NULL DEFAULT '',
            cambiado DATETIME NULL,
            cambiado_por VARCHAR(150) NOT NULL DEFAULT '',
            KEY idx_ambito (ambito, activo, orden)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_personas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            empresa_id INT NOT NULL,
            nombre VARCHAR(150) NOT NULL,
            curp VARCHAR(18) NOT NULL,
            nss VARCHAR(11) NOT NULL DEFAULT '',
            puesto VARCHAR(100) NOT NULL DEFAULT '',
            actividades VARCHAR(600) NOT NULL DEFAULT '',
            codigo VARCHAR(20) NOT NULL DEFAULT '',
            activo TINYINT NOT NULL DEFAULT 1,
            creado DATETIME NOT NULL,
            creado_por VARCHAR(150) NOT NULL DEFAULT '',
            cambiado DATETIME NULL,
            cambiado_por VARCHAR(150) NOT NULL DEFAULT '',
            baja DATETIME NULL,
            baja_por VARCHAR(150) NOT NULL DEFAULT '',
            KEY idx_empresa (empresa_id, activo),
            KEY idx_curp (curp)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_documentos (
            id INT AUTO_INCREMENT PRIMARY KEY,
            uid VARCHAR(64) NOT NULL,
            empresa_id INT NOT NULL,
            persona_id INT NOT NULL DEFAULT 0,
            tipo_id INT NOT NULL,
            fecha DATE NULL,
            vence DATE NULL,
            esperados TINYINT NOT NULL DEFAULT 1,
            estado CHAR(1) NOT NULL DEFAULT 'C',
            nota VARCHAR(500) NOT NULL DEFAULT '',
            subido DATETIME NOT NULL,
            completo DATETIME NULL,
            usuario VARCHAR(50) NOT NULL DEFAULT '',
            usuario_nombre VARCHAR(150) NOT NULL DEFAULT '',
            rol VARCHAR(20) NOT NULL DEFAULT '',
            revisado DATETIME NULL,
            revisor VARCHAR(150) NOT NULL DEFAULT '',
            revisor_usuario VARCHAR(50) NOT NULL DEFAULT '',
            motivo VARCHAR(500) NOT NULL DEFAULT '',
            aviso VARCHAR(20) NOT NULL DEFAULT '',
            automatica VARCHAR(1000) NOT NULL DEFAULT '',
            UNIQUE KEY uk_uid (uid),
            KEY idx_titular (empresa_id, persona_id, tipo_id),
            KEY idx_estado (estado, completo)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_hojas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            documento_id INT NOT NULL,
            n TINYINT NOT NULL,
            ruta VARCHAR(255) NOT NULL,
            mini VARCHAR(255) NOT NULL DEFAULT '',
            tipo VARCHAR(8) NOT NULL,
            nombre VARCHAR(200) NOT NULL DEFAULT '',
            bytes INT NOT NULL DEFAULT 0,
            recibido DATETIME NOT NULL,
            UNIQUE KEY uk_hoja (documento_id, n)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // Las invitaciones (el administrador de la planta escribe un correo y a la empresa le llega el enlace para registrarse).
        // 'token': la huella (sha256) de la clave del enlace; la clave sólo va en el correo (y se le da a quien invita al momento).
        // estado P pendiente | A la empresa ya se registró | X cancelada (una pendiente con 'vence' pasado está vencida)
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_invitaciones (
            id INT AUTO_INCREMENT PRIMARY KEY,
            token CHAR(64) NOT NULL,
            correo VARCHAR(190) NOT NULL,
            empresa VARCHAR(200) NOT NULL DEFAULT '',
            nota VARCHAR(500) NOT NULL DEFAULT '',
            creado DATETIME NOT NULL,
            creado_por VARCHAR(150) NOT NULL DEFAULT '',
            creado_usuario VARCHAR(50) NOT NULL DEFAULT '',
            creado_rol VARCHAR(20) NOT NULL DEFAULT '',
            vence DATETIME NOT NULL,
            estado CHAR(1) NOT NULL DEFAULT 'P',
            enviado DATETIME NULL,
            envios TINYINT NOT NULL DEFAULT 0,
            envio VARCHAR(10) NOT NULL DEFAULT '',
            envio_error VARCHAR(300) NOT NULL DEFAULT '',
            abierta DATETIME NULL,
            aceptada DATETIME NULL,
            empresa_id INT NULL,
            usuario_id INT NULL,
            cancelada DATETIME NULL,
            cancelada_por VARCHAR(150) NOT NULL DEFAULT '',
            UNIQUE KEY uk_token (token),
            KEY idx_correo (correo, estado),
            KEY idx_quien (creado_usuario, creado)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $hecho[$k] = true;
    }

    /* ── Quién ──────────────────────────────────────────────────────────────────────────────────────────────────────────── */

    /** ¿Esta planta tiene el control documental? (regla documental de su archivo: TMZ) */
    public static function disponible(): bool { return class_exists('Planta') && Planta::documental(); }
    public static function noDisponible(): array {
        return ['status' => 'error', 'message' => 'En la planta ' . (class_exists('Planta') ? Planta::nombre() : '') . ' no está el control documental.'];
    }
    public static function esProveedor(?array $u): bool { return ($u['rol'] ?? '') === self::PROVEEDOR; }
    public static function esRevisor(?array $u): bool { return ($u['rol'] ?? '') === self::REVISOR; }
    /** Quien revisa: la revisión documental y Administración AVBA */
    private static function revisa(array $u): bool { return in_array((string)($u['rol'] ?? ''), ['ADMIN', self::REVISOR], true); }
    private static function administra(array $u): bool { return ($u['rol'] ?? '') === 'ADMIN'; }
    private static function error(string $m): array { return ['status' => 'error', 'message' => $m]; }
    private static function quien(array $u): string { return mb_substr((string)(($u['nombre'] ?? '') ?: ($u['usuario'] ?? '')), 0, 150); }
    private static function hoy(): string { return date('Y-m-d', ControlAccesos::ahora()); }
    private static function ahoraTxt(): string { return date('Y-m-d H:i:s', ControlAccesos::ahora()); }

    /** El que corresponde a cada acción (api/index.php ya revisó el perfil con sus listas). */
    public function accion(string $a, array $p, array $archivo, array $usr, Auth $auth): array {
        switch ($a) {
            case 'DOC_MIO':             return $this->mio($usr);
            case 'DOC_COLA':            return $this->cola($usr);
            case 'DOC_REVISAR':         return $this->revisar($p, $usr);
            case 'DOC_EMPRESAS':        return $this->empresas($usr);
            case 'DOC_EMPRESA':         return $this->empresa($p, $usr);
            case 'DOC_EMPRESA_GUARDAR': return $this->empresaGuardar($p, $usr, $auth);
            case 'DOC_CUENTA_CREAR':    return $this->cuentaCrear($p, $usr, $auth);
            case 'DOC_CUENTA_EDITAR':   return $this->cuentaEditar($p, $usr, $auth);
            case 'DOC_TIPOS':           return $this->tipos($usr);
            case 'DOC_TIPO_GUARDAR':    return $this->tipoGuardar($p, $usr);
            case 'DOC_TIPO_ORDEN':      return $this->tipoOrden($p, $usr);
            case 'DOC_TIPOS_TIPICOS':   return $this->tiposTipicos($usr);
            case 'DOC_PERSONA':         return $this->persona($p, $usr);
            case 'DOC_PERSONA_GUARDAR': return $this->personaGuardar($p, $usr);
            case 'DOC_PERSONA_BAJA':    return $this->personaBaja($p, $usr);
            case 'DOC_SUBIR':           return $this->subir($p, $usr);
            case 'DOC_ARCHIVO':         return $this->archivo($p, $archivo, $usr);
            case 'DOC_QUITAR':          return $this->quitar($p, $usr);
            case 'DOC_INVITAR':         return $this->invitar($p, $usr);
            case 'DOC_INVITACIONES':    return $this->invitaciones($usr);
            case 'DOC_INVITACION_REENVIAR': return $this->invitacionReenviar($p, $usr);
            case 'DOC_INVITACION_CANCELAR': return $this->invitacionCancelar($p, $usr);
        }
        return self::error('Acción no reconocida.');
    }

    /* ── Fechas y textos ────────────────────────────────────────────────────────────────────────────────────────────────── */

    private static function fechaValida($f): bool {
        $f = (string)$f;
        return (bool)preg_match('/^\d{4}-\d{2}-\d{2}$/', $f) && checkdate((int)substr($f, 5, 2), (int)substr($f, 8, 2), (int)substr($f, 0, 4))
               && $f >= '1990-01-01' && $f <= '2099-12-31';
    }
    private static function masDias(string $f, int $n): string { return date('Y-m-d', strtotime($f . ' 12:00:00 ' . ($n >= 0 ? '+' : '') . $n . ' days')); }
    private static function diasEntre(string $a, string $b): int { return (int)round((strtotime($b . ' 12:00:00') - strtotime($a . ' 12:00:00')) / 86400); }
    /** «12/05/2027» */
    public static function dmy(?string $f): string { return $f ? substr($f, 8, 2) . '/' . substr($f, 5, 2) . '/' . substr($f, 0, 4) : ''; }
    /** 30 → «30 días», 90 → «3 meses», 365 → «1 año» */
    public static function textoDias(int $d): string {
        if ($d > 0 && $d % 365 === 0) { $n = intdiv($d, 365); return $n . ($n === 1 ? ' año' : ' años'); }
        if ($d >= 60 && $d % 30 === 0 && $d < 365) { $n = intdiv($d, 30); return $n . ($n === 1 ? ' mes' : ' meses'); }
        return $d . ($d === 1 ? ' día' : ' días');
    }
    public static function textoVigencia(string $v, int $dias): string {
        if ($v === 'V') return 'Trae su fecha de vencimiento';
        if ($v === 'D') return 'Vale ' . self::textoDias($dias) . ' desde su fecha';
        return 'No vence';
    }
    /** La clave para comparar un nombre (de empresa, de documento o de actividad): mayúsculas, sin acentos ni signos */
    private static function claveTexto(string $t): string {
        return trim((string)preg_replace('/[^A-Z0-9Ñ]+/u', ' ', textoEstandar($t)));
    }
    /** La clave de una empresa: además, sin puntos ni comas («S.A. de C.V.» = «SA DE CV»), como Personal::claveEmpresa */
    private static function claveEmpresa(string $t): string { return self::claveTexto(str_replace(['.', ','], '', $t)); }
    private static function nombreArchivo(string $t): string {
        $s = preg_replace('/[^A-Za-z0-9]+/', '_', strtr(textoEstandar($t), ['Ñ' => 'N']));
        return trim(mb_substr((string)$s, 0, 50), '_') ?: 'DOCUMENTO';
    }

    /* ── CURP, NSS y RFC (las mismas reglas de la demo: demo/documental/js/rd-valida.js) ───────────────────────────────── */

    private const ENTIDADES = ['AS', 'BC', 'BS', 'CC', 'CL', 'CM', 'CS', 'CH', 'DF', 'DG', 'GT', 'GR', 'HG', 'JC', 'MC', 'MN', 'MS', 'NT', 'NL', 'OC',
                               'PL', 'QT', 'QR', 'SP', 'SL', 'SR', 'TC', 'TS', 'TL', 'VZ', 'YN', 'ZS', 'NE'];
    /** El dígito verificador de una CURP (sus primeros 17 caracteres) */
    public static function curpDigito(string $c17): string {
        $dic = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ';      // la Ñ va en el lugar 24 (#); una CURP nunca la trae (usa X)
        $s = 0;
        for ($i = 0; $i < 17; $i++) { $p = strpos($dic, $c17[$i]); $s += ($p === false ? 0 : $p) * (18 - $i); }
        return (string)((10 - ($s % 10)) % 10);
    }
    /** '' si la CURP es válida; si no, por qué */
    public static function problemaCurp(string $c): string {
        $re = '/^[A-Z][AEIOUX][A-Z]{2}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[HMX](' . implode('|', self::ENTIDADES) . ')[B-DF-HJ-NP-TV-Z]{3}[A-Z\d]\d$/';
        if ($c === '') return 'Escribe su CURP.';
        if (strlen($c) !== 18) return 'La CURP lleva 18 caracteres (lleva ' . strlen($c) . ').';
        if (!preg_match($re, $c)) return 'La CURP «' . $c . '» no tiene el formato de una CURP: revísala.';
        $siglo = ctype_digit($c[16]) ? 1900 : 2000;
        $a = $siglo + (int)substr($c, 4, 2); $m = (int)substr($c, 6, 2); $d = (int)substr($c, 8, 2);
        if (!checkdate($m, $d, $a)) return 'La fecha de nacimiento de la CURP «' . $c . '» no existe: revísala.';
        if (sprintf('%04d-%02d-%02d', $a, $m, $d) > self::hoy()) return 'La fecha de nacimiento de la CURP «' . $c . '» sería futura: revísala.';
        if (self::curpDigito(substr($c, 0, 17)) !== $c[17]) return 'El último número de la CURP «' . $c . '» no corresponde (su dígito verificador): revisa que esté bien escrita.';
        return '';
    }
    public static function nssValido(string $n): bool {
        if (!preg_match('/^\d{11}$/', $n)) return false;
        $s = 0;
        for ($i = 0; $i < 10; $i++) { $d = (int)$n[$i]; if ($i % 2 === 1) { $d *= 2; if ($d > 9) $d -= 9; } $s += $d; }
        return (string)((10 - ($s % 10)) % 10) === $n[10];
    }
    private static function rfcValido(string $r): bool { return (bool)preg_match('/^[A-ZÑ&]{3,4}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z0-9]{3}$/u', $r); }

    /* ── Empresas ───────────────────────────────────────────────────────────────────────────────────────────────────────── */

    private function empresaPorId(int $id): ?array {
        if ($id <= 0) return null;
        $st = $this->pdo->prepare("SELECT * FROM doc_empresas WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** La empresa de la cuenta del proveedor (o null) */
    private function empresaDe(array $usr): ?array {
        if (!self::esProveedor($usr)) return null;
        $st = $this->pdo->prepare("SELECT e.* FROM doc_cuentas c JOIN doc_empresas e ON e.id = c.empresa_id WHERE c.usuario_id = ?");
        $st->execute([(int)($usr['id'] ?? 0)]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** La empresa con la que trabaja esta petición: la del proveedor (activa) o la que pide quien revisa. [empresa, error] */
    private function empresaPara(array $p, array $usr): array {
        if (self::esProveedor($usr)) {
            $e = $this->empresaDe($usr);
            if (!$e) return [null, !empty($usr['ejemplo']) ? 'Esta es una cuenta de ejemplo sin empresa: para ver el portal de un proveedor, elige la cuenta de uno.'
                                                              : 'Tu cuenta no tiene una empresa: comunícate con AVBA.'];
            if (!(int)$e['activo']) return [null, 'Tu empresa está desactivada en el control documental: comunícate con AVBA.'];
            return [$e, ''];
        }
        if (!self::revisa($usr)) return [null, 'El control documental lo ven la revisión documental de AVBA y Administración AVBA.'];
        $e = $this->empresaPorId((int)($p['empresa_id'] ?? 0));
        return $e ? [$e, ''] : [null, 'Esa empresa no existe.'];
    }
    private static function filaEmpresa(array $e): array {
        return ['id' => (int)$e['id'], 'nombre' => (string)$e['nombre'], 'rfc' => (string)$e['rfc'], 'contacto' => (string)$e['contacto'],
                'correos' => (string)$e['correos'], 'telefono' => (string)$e['telefono'], 'nota' => (string)$e['nota'], 'activo' => (int)$e['activo'] === 1,
                'creado' => (string)$e['creado'], 'creado_por' => (string)$e['creado_por']];
    }
    /** Los correos de la empresa (los avisos le llegan ahí) */
    private static function correosDe(string $t): array {
        $out = [];
        foreach (preg_split('/[\s,;]+/', mb_strtolower($t), -1, PREG_SPLIT_NO_EMPTY) as $c) {
            $c = trim($c, " \t<>\"'");
            if ($c !== '' && filter_var($c, FILTER_VALIDATE_EMAIL)) $out[$c] = true;
        }
        return array_keys($out);
    }

    /** DOC_EMPRESAS (Administración y la revisión): todas, con cómo va cada una */
    public function empresas(array $usr): array {
        if (!self::revisa($usr)) return self::error('Las empresas las ven la revisión documental y Administración AVBA.');
        $filas = $this->pdo->query("SELECT * FROM doc_empresas ORDER BY activo DESC, nombre")->fetchAll(PDO::FETCH_ASSOC);
        $cuentas = [];
        foreach ($this->pdo->query("SELECT c.empresa_id, COUNT(*) n FROM doc_cuentas c JOIN usuarios u ON u.id = c.usuario_id WHERE u.activo = 1 GROUP BY c.empresa_id")->fetchAll(PDO::FETCH_ASSOC) as $c)
            $cuentas[(int)$c['empresa_id']] = (int)$c['n'];
        $tipos = $this->tiposActivos();
        $out = [];
        $tot = ['empresas' => 0, 'completas' => 0, 'personas' => 0, 'personas_completas' => 0, 'por_revisar' => 0];
        foreach ($filas as $e) {
            $a = $this->armar($e, $tipos, false);
            $out[] = self::filaEmpresa($e) + ['cuentas' => $cuentas[(int)$e['id']] ?? 0, 'resumen' => $a['resumen']];
            if ((int)$e['activo']) {
                $tot['empresas']++;
                if ($a['resumen']['completa']) $tot['completas']++;
                $tot['personas'] += $a['resumen']['personas'];
                $tot['personas_completas'] += $a['resumen']['completas'];
                $tot['por_revisar'] += $a['resumen']['por_revisar'];
            }
        }
        return ['status' => 'success', 'empresas' => $out, 'totales' => $tot, 'tipos' => count($tipos), 'administra' => self::administra($usr)];
    }

    /** DOC_EMPRESA {id} (Administración y la revisión): la ficha completa, con sus cuentas */
    public function empresa(array $p, array $usr): array {
        if (!self::revisa($usr)) return self::error('Las empresas las ven la revisión documental y Administración AVBA.');
        $e = $this->empresaPorId((int)($p['id'] ?? 0));
        if (!$e) return self::error('Esa empresa no existe.');
        if (empty($usr['vista_previa'])) $this->alDiaSiFalta((int)$e['id']);   // (fase 2) quien se registró antes, con su carnet
        $st = $this->pdo->prepare("SELECT u.id, u.usuario, u.nombre, u.activo, u.ultimo_acceso FROM doc_cuentas c JOIN usuarios u ON u.id = c.usuario_id
                                    WHERE c.empresa_id = ? ORDER BY u.activo DESC, u.usuario");
        $st->execute([(int)$e['id']]);
        $cuentas = array_map(fn($c) => ['id' => (int)$c['id'], 'usuario' => (string)$c['usuario'], 'nombre' => (string)$c['nombre'],
                                        'activo' => (int)$c['activo'] === 1, 'ultimo_acceso' => (string)($c['ultimo_acceso'] ?? '')], $st->fetchAll(PDO::FETCH_ASSOC));
        return ['status' => 'success', 'administra' => self::administra($usr), 'cuentas' => $cuentas] + $this->armar($e, $this->tiposActivos(), true) + self::limites();
    }

    /** DOC_EMPRESA_GUARDAR (Administración AVBA) {id?, nombre, rfc, contacto, correos, telefono, nota, activo; al darla de alta, su cuenta: usuario, password} */
    public function empresaGuardar(array $p, array $usr, Auth $auth): array {
        if (!self::administra($usr)) return self::error('Las empresas las da de alta Administración AVBA.');
        $id = (int)($p['id'] ?? 0);
        $antes = $id ? $this->empresaPorId($id) : null;
        if ($id && !$antes) return self::error('Esa empresa no existe.');
        $nombre = mb_substr(textoLibre($p['nombre'] ?? ($antes['nombre'] ?? ''), 200), 0, 200);
        if (mb_strlen($nombre) < 3) return self::error('Escribe el nombre de la empresa.');
        $clave = self::claveEmpresa($nombre);
        $st = $this->pdo->prepare("SELECT id, nombre FROM doc_empresas WHERE clave = ? AND activo = 1 AND id <> ?");
        $st->execute([$clave, $id]);
        if ($o = $st->fetch(PDO::FETCH_ASSOC)) return self::error('Ya está la empresa «' . $o['nombre'] . '».');
        $rfc = strtoupper(preg_replace('/[\s\-]+/', '', (string)($p['rfc'] ?? ($antes['rfc'] ?? ''))));
        if ($rfc !== '' && !self::rfcValido($rfc)) return self::error('El RFC «' . $rfc . '» no tiene el formato de un RFC (12 caracteres de una empresa, 13 de una persona física).');
        $correos = self::correosDe((string)($p['correos'] ?? ($antes['correos'] ?? '')));
        $crudo = trim((string)($p['correos'] ?? ''));
        if ($crudo !== '') {
            foreach (preg_split('/[\s,;]+/', $crudo, -1, PREG_SPLIT_NO_EMPTY) as $c)
                if (!filter_var(trim($c, " \t<>\"'"), FILTER_VALIDATE_EMAIL)) return self::error('«' . mb_substr($c, 0, 60) . '» no es un correo válido.');
        }
        if (count($correos) > self::MAX_CORREOS) return self::error('A lo más ' . self::MAX_CORREOS . ' correos por empresa.');
        $contacto = textoLibre($p['contacto'] ?? ($antes['contacto'] ?? ''), 150);
        $tel = textoLibre($p['telefono'] ?? ($antes['telefono'] ?? ''), 40);
        $nota = textoLibre($p['nota'] ?? ($antes['nota'] ?? ''), 500);
        $activo = array_key_exists('activo', $p) ? (!empty($p['activo']) ? 1 : 0) : (int)($antes['activo'] ?? 1);
        $ahora = self::ahoraTxt();
        if ($antes) {
            $this->pdo->prepare("UPDATE doc_empresas SET nombre = ?, clave = ?, rfc = ?, contacto = ?, correos = ?, telefono = ?, nota = ?, activo = ?, cambiado = ?, cambiado_por = ? WHERE id = ?")
                      ->execute([$nombre, $clave, $rfc, $contacto, implode(', ', $correos), $tel, $nota, $activo, $ahora, self::quien($usr), $id]);
            $msg = 'Se guardó «' . $nombre . '».' . ((int)$antes['activo'] !== $activo ? ($activo ? ' Está activa otra vez.' : ' Quedó desactivada: su cuenta ya no entra al portal y su personal ya no entra a la planta.') : '');
            $this->alDia($id);                          // (fase 2) el nombre de la empresa en la base y si su gente entra
            return ['status' => 'success', 'id' => $id, 'message' => $msg];
        }
        // Una empresa nueva, con su cuenta (si se escribió): las dos o ninguna
        $usuario = trim((string)($p['usuario'] ?? ''));
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare("INSERT INTO doc_empresas (nombre, clave, rfc, contacto, correos, telefono, nota, activo, creado, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)")
                      ->execute([$nombre, $clave, $rfc, $contacto, implode(', ', $correos), $tel, $nota, $ahora, self::quien($usr)]);
            $id = (int)$this->pdo->lastInsertId();
            $msg = 'Se dio de alta «' . $nombre . '».';
            if ($usuario !== '') {
                $r = $this->crearCuenta($id, $p, $usr, $auth);
                if (($r['status'] ?? '') !== 'success') { $this->pdo->rollBack(); return $r; }
                $msg .= ' ' . $r['message'];
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $e;
        }
        return ['status' => 'success', 'id' => $id, 'message' => $msg];
    }

    /** La cuenta del proveedor (perfil PROVEEDOR) ligada a su empresa, con Auth::crear (sus mismas reglas de usuario y contraseña) */
    private function crearCuenta(int $empresaId, array $p, array $usr, Auth $auth): array {
        $e = $this->empresaPorId($empresaId);
        $r = $auth->crear(['usuario' => $p['usuario'] ?? '', 'nombre' => trim((string)($p['cuenta_nombre'] ?? '')) ?: (string)($e['nombre'] ?? ''),
                           'rol' => self::PROVEEDOR, 'password' => $p['password'] ?? ''], $usr);
        if (($r['status'] ?? '') !== 'success') return $r;
        $this->pdo->prepare("INSERT INTO doc_cuentas (usuario_id, empresa_id, creado, creado_por) VALUES (?, ?, ?, ?)")
                  ->execute([(int)$r['id'], $empresaId, self::ahoraTxt(), self::quien($usr)]);
        return ['status' => 'success', 'id' => (int)$r['id'],
                'message' => 'Su cuenta: «' . strtolower(trim((string)$p['usuario'])) . '» (dale la contraseña en persona, no por mensaje).'];
    }
    /** DOC_CUENTA_CREAR (Administración AVBA) {empresa_id, usuario, cuenta_nombre, password}: otra cuenta para la empresa */
    public function cuentaCrear(array $p, array $usr, Auth $auth): array {
        if (!self::administra($usr)) return self::error('Las cuentas de los proveedores las crea Administración AVBA.');
        $e = $this->empresaPorId((int)($p['empresa_id'] ?? 0));
        if (!$e) return self::error('Esa empresa no existe.');
        $this->pdo->beginTransaction();
        try {
            $r = $this->crearCuenta((int)$e['id'], $p, $usr, $auth);
            if (($r['status'] ?? '') !== 'success') { $this->pdo->rollBack(); return $r; }
            $this->pdo->commit();
        } catch (\Throwable $ex) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $ex;
        }
        return $r;
    }
    /** DOC_CUENTA_EDITAR (Administración AVBA) {id, password?, activo?, nombre?}: sólo una cuenta de proveedor (su perfil no cambia) */
    public function cuentaEditar(array $p, array $usr, Auth $auth): array {
        if (!self::administra($usr)) return self::error('Las cuentas de los proveedores las cambia Administración AVBA.');
        $st = $this->pdo->prepare("SELECT c.usuario_id FROM doc_cuentas c JOIN usuarios u ON u.id = c.usuario_id WHERE c.usuario_id = ? AND u.rol = ?");
        $st->execute([(int)($p['id'] ?? 0), self::PROVEEDOR]);
        if (!$st->fetchColumn()) return self::error('Esa no es una cuenta de proveedor.');
        $q = ['id' => (int)$p['id']];
        foreach (['password', 'activo', 'nombre'] as $k) if (array_key_exists($k, $p)) $q[$k] = $p[$k];
        if (isset($q['password']) && (string)$q['password'] === '') unset($q['password']);
        return $auth->editar($q, $usr);
    }

    /* ── La lista de documentos que se piden ────────────────────────────────────────────────────────────────────────────── */

    private function tiposActivos(): array {
        return $this->pdo->query("SELECT * FROM doc_tipos WHERE activo = 1 ORDER BY ambito, orden, id")->fetchAll(PDO::FETCH_ASSOC);
    }
    private static function filaTipo(array $t): array {
        return ['id' => (int)$t['id'], 'ambito' => (string)$t['ambito'], 'nombre' => (string)$t['nombre'], 'ayuda' => (string)$t['ayuda'],
                'actividad' => (string)$t['actividad'], 'vigencia' => (string)$t['vigencia'], 'dias' => (int)$t['dias'],
                'vigencia_texto' => self::textoVigencia((string)$t['vigencia'], (int)$t['dias']), 'aviso_dias' => (int)$t['aviso_dias'],
                'paginas' => (int)$t['paginas'], 'orden' => (int)$t['orden'], 'activo' => (int)$t['activo'] === 1];
    }
    /** Las actividades que piden algún documento (para marcar qué hace cada persona) */
    private static function actividades(array $tipos): array {
        $a = [];
        foreach ($tipos as $t) if ($t['ambito'] === 'P' && (int)$t['activo'] && trim((string)$t['actividad']) !== '') $a[self::claveTexto((string)$t['actividad'])] = (string)$t['actividad'];
        ksort($a, SORT_STRING);                  // por su clave (sin acentos ni mayúsculas): «operación de montacargas» con la O
        return array_values($a);
    }

    /** DOC_TIPOS (Administración y la revisión): todos, con los inactivos */
    public function tipos(array $usr): array {
        if (!self::revisa($usr)) return self::error('La lista de documentos la ven la revisión documental y Administración AVBA.');
        $filas = $this->pdo->query("SELECT t.*, (SELECT COUNT(*) FROM doc_documentos d WHERE d.tipo_id = t.id) AS usados FROM doc_tipos t ORDER BY t.ambito, t.activo DESC, t.orden, t.id")->fetchAll(PDO::FETCH_ASSOC);
        return ['status' => 'success', 'administra' => self::administra($usr),
                'tipos' => array_map(fn($t) => self::filaTipo($t) + ['usados' => (int)$t['usados']], $filas),
                'actividades' => self::actividades($filas), 'vigencias' => self::VIGENCIAS, 'motivos' => self::MOTIVOS];
    }

    /** DOC_TIPO_GUARDAR (Administración AVBA) {id?, ambito, nombre, ayuda, actividad, vigencia, dias, aviso_dias, paginas, activo} */
    public function tipoGuardar(array $p, array $usr): array {
        if (!self::administra($usr)) return self::error('La lista de documentos la cambia Administración AVBA.');
        $id = (int)($p['id'] ?? 0);
        $antes = null;
        if ($id) {
            $st = $this->pdo->prepare("SELECT t.*, (SELECT COUNT(*) FROM doc_documentos d WHERE d.tipo_id = t.id) AS usados FROM doc_tipos t WHERE t.id = ?");
            $st->execute([$id]);
            $antes = $st->fetch(PDO::FETCH_ASSOC) ?: null;
            if (!$antes) return self::error('Ese documento ya no está en la lista.');
        }
        $ambito = strtoupper((string)($p['ambito'] ?? ($antes['ambito'] ?? '')));
        if (!in_array($ambito, ['E', 'P'], true)) return self::error('Elige si es un documento de la empresa o de cada persona.');
        if ($antes && $ambito !== $antes['ambito'] && (int)$antes['usados'] > 0) return self::error('Ya hay documentos subidos de este tipo: no puede pasar de la empresa a cada persona (crea otro).');
        $nombre = textoLibre($p['nombre'] ?? ($antes['nombre'] ?? ''), 150);
        if (mb_strlen($nombre) < 3) return self::error('Escribe el nombre del documento.');
        $activo = array_key_exists('activo', $p) ? (!empty($p['activo']) ? 1 : 0) : (int)($antes['activo'] ?? 1);
        if ($activo) {
            $clave = self::claveTexto($nombre);
            foreach ($this->pdo->query("SELECT id, ambito, nombre FROM doc_tipos WHERE activo = 1")->fetchAll(PDO::FETCH_ASSOC) as $o)
                if ((int)$o['id'] !== $id && $o['ambito'] === $ambito && self::claveTexto((string)$o['nombre']) === $clave) return self::error('Ya está «' . $o['nombre'] . '» en la lista.');
        }
        $vig = strtoupper((string)($p['vigencia'] ?? ($antes['vigencia'] ?? 'N')));
        if (!isset(self::VIGENCIAS[$vig])) return self::error('Elige si el documento vence.');
        $dias = $vig === 'D' ? (int)($p['dias'] ?? ($antes['dias'] ?? 0)) : 0;
        if ($vig === 'D' && ($dias < 1 || $dias > self::MAX_DIAS)) return self::error('Escribe cuántos días vale desde su fecha (de 1 a ' . self::MAX_DIAS . ').');
        $aviso = (int)($p['aviso_dias'] ?? ($antes['aviso_dias'] ?? self::AVISO_DIAS));
        if ($aviso < 0 || $aviso > 120) return self::error('El aviso antes de que venza va de 0 a 120 días.');
        $pag = (int)($p['paginas'] ?? ($antes['paginas'] ?? 1));
        if ($pag < 1 || $pag > self::MAX_HOJAS) return self::error('Las hojas que trae van de 1 a ' . self::MAX_HOJAS . '.');
        $act = $ambito === 'P' ? textoLibre($p['actividad'] ?? ($antes['actividad'] ?? ''), 80) : '';
        // La actividad se escribe igual que la que ya existe («trabajos en altura» → «Trabajos en altura»)
        if ($act !== '') foreach (self::actividades($this->tiposActivos()) as $ya) if (self::claveTexto($ya) === self::claveTexto($act)) { $act = $ya; break; }
        $ayuda = textoLibre($p['ayuda'] ?? ($antes['ayuda'] ?? ''), 500);
        $ahora = self::ahoraTxt();
        if ($antes) {
            $this->pdo->prepare("UPDATE doc_tipos SET ambito = ?, nombre = ?, ayuda = ?, actividad = ?, vigencia = ?, dias = ?, aviso_dias = ?, paginas = ?, activo = ?, cambiado = ?, cambiado_por = ? WHERE id = ?")
                      ->execute([$ambito, $nombre, $ayuda, $act, $vig, $dias, $aviso, $pag, $activo, $ahora, self::quien($usr), $id]);
            $this->sincronizarTodo();                   // (fase 2) lo que se le pide a cada persona en la caseta
            return ['status' => 'success', 'id' => $id, 'message' => 'Se guardó «' . $nombre . '».' . ((int)$antes['activo'] !== $activo ? ($activo ? ' Se vuelve a pedir.' : ' Ya no se pide (lo que se subió se queda).') : '')];
        }
        $orden = (int)$this->pdo->query("SELECT COALESCE(MAX(orden), 0) FROM doc_tipos")->fetchColumn() + 1;
        $this->pdo->prepare("INSERT INTO doc_tipos (ambito, nombre, ayuda, actividad, vigencia, dias, aviso_dias, paginas, orden, activo, creado, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)")
                  ->execute([$ambito, $nombre, $ayuda, $act, $vig, $dias, $aviso, $pag, $orden, $ahora, self::quien($usr)]);
        $nuevo = (int)$this->pdo->lastInsertId();
        $this->sincronizarTodo();
        return ['status' => 'success', 'id' => $nuevo, 'message' => 'Se agregó «' . $nombre . '» a la lista.'];
    }
    /** DOC_TIPO_ORDEN (Administración AVBA) {ids: [en el orden en que se piden]} */
    public function tipoOrden(array $p, array $usr): array {
        if (!self::administra($usr)) return self::error('La lista de documentos la cambia Administración AVBA.');
        $ids = array_values(array_unique(array_filter(array_map('intval', (array)($p['ids'] ?? [])))));
        if (!$ids) return self::error('Falta el orden.');
        $st = $this->pdo->prepare("UPDATE doc_tipos SET orden = ? WHERE id = ?");
        foreach ($ids as $i => $id) $st->execute([$i + 1, $id]);
        return ['status' => 'success', 'message' => 'Se guardó el orden.'];
    }
    /** DOC_TIPOS_TIPICOS (Administración AVBA): la lista típica de un contratista (sólo los que no están) */
    public function tiposTipicos(array $usr): array {
        if (!self::administra($usr)) return self::error('La lista de documentos la cambia Administración AVBA.');
        $ya = [];
        foreach ($this->pdo->query("SELECT ambito, nombre FROM doc_tipos WHERE activo = 1")->fetchAll(PDO::FETCH_ASSOC) as $t) $ya[$t['ambito'] . self::claveTexto((string)$t['nombre'])] = true;
        $orden = (int)$this->pdo->query("SELECT COALESCE(MAX(orden), 0) FROM doc_tipos")->fetchColumn();
        $st = $this->pdo->prepare("INSERT INTO doc_tipos (ambito, nombre, ayuda, actividad, vigencia, dias, aviso_dias, paginas, orden, activo, creado, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)");
        $n = 0;
        foreach (self::TIPICOS as [$amb, $nom, $vig, $dias, $pag, $act, $ayuda]) {
            if (isset($ya[$amb . self::claveTexto($nom)])) continue;
            $st->execute([$amb, $nom, $ayuda, $act, $vig, $dias, self::AVISO_DIAS, $pag, ++$orden, self::ahoraTxt(), self::quien($usr)]);
            $n++;
        }
        if ($n) $this->sincronizarTodo();
        return ['status' => 'success', 'agregados' => $n,
                'message' => $n ? 'Se agregaron ' . $n . ($n === 1 ? ' documento' : ' documentos') . ' de la lista típica: cámbialos con la lista del cliente.' : 'La lista típica ya estaba completa.'];
    }

    /* ── El estado de cada requisito ────────────────────────────────────────────────────────────────────────────────────── */

    /** Los documentos de una empresa (sin los quitados), del más nuevo al más viejo, agrupados por «persona:tipo»; y sus hojas */
    private function documentosDe(int $empresaId): array {
        $st = $this->pdo->prepare("SELECT * FROM doc_documentos WHERE empresa_id = ? AND estado <> 'X' ORDER BY id DESC");
        $st->execute([$empresaId]);
        $docs = $st->fetchAll(PDO::FETCH_ASSOC);
        $grupos = []; $ids = [];
        foreach ($docs as $d) { $grupos[(int)$d['persona_id'] . ':' . (int)$d['tipo_id']][] = $d; $ids[] = (int)$d['id']; }
        return [$grupos, $this->hojasDe($ids)];
    }
    private function hojasDe(array $ids): array {
        $h = [];
        foreach (array_chunk($ids, 500) as $parte) {
            $q = $this->pdo->prepare("SELECT id, documento_id, n, tipo, mini, nombre, bytes FROM doc_hojas WHERE documento_id IN (" . implode(',', array_fill(0, count($parte), '?')) . ") ORDER BY documento_id, n");
            $q->execute($parte);
            foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $x)
                $h[(int)$x['documento_id']][] = ['id' => (int)$x['id'], 'n' => (int)$x['n'], 'tipo' => (string)$x['tipo'], 'mini' => (string)$x['mini'] !== '',
                                                 'nombre' => (string)$x['nombre'], 'bytes' => (int)$x['bytes']];
        }
        return $h;
    }
    private static function filaDoc(array $d, array $hojas): array {
        $h = $hojas[(int)$d['id']] ?? [];
        return ['id' => (int)$d['id'], 'uid' => (string)$d['uid'], 'estado' => (string)$d['estado'], 'estado_texto' => self::ESTADOS[$d['estado']] ?? '',
                'fecha' => $d['fecha'] ? (string)$d['fecha'] : null, 'vence' => $d['vence'] ? (string)$d['vence'] : null, 'nota' => (string)$d['nota'],
                'subido' => (string)$d['subido'], 'subio' => (string)$d['usuario_nombre'], 'subio_rol' => (string)$d['rol'],
                'revisado' => $d['revisado'] ? (string)$d['revisado'] : null, 'revisor' => (string)$d['revisor'], 'motivo' => (string)$d['motivo'],
                'aviso' => (string)$d['aviso'], 'esperados' => (int)$d['esperados'], 'recibidas' => count($h), 'hojas' => $h];
    }
    /** Cómo está un requisito con sus documentos (del más nuevo al más viejo) */
    private static function req(array $t, array $docs, array $hojas, string $hoy, bool $historial): array {
        $actual = null;
        foreach ($docs as $d) if ($d['estado'] === 'A') { $actual = $d; break; }
        $ultimo = $docs[0] ?? null;
        $r = ['tipo_id' => (int)$t['id'], 'nombre' => (string)$t['nombre'], 'ayuda' => (string)$t['ayuda'], 'actividad' => (string)$t['actividad'],
              'vigencia' => (string)$t['vigencia'], 'dias' => (int)$t['dias'], 'vigencia_texto' => self::textoVigencia((string)$t['vigencia'], (int)$t['dias']),
              'paginas' => (int)$t['paginas'], 'aviso_dias' => (int)$t['aviso_dias'], 'estado' => 'falta', 'cumple' => false, 'vence' => null, 'restan' => null, 'texto' => 'Falta',
              'actual' => null, 'nuevo' => null];
        if ($actual) {
            $v = $actual['vence'] ? (string)$actual['vence'] : null;
            $r['actual'] = self::filaDoc($actual, $hojas);
            $r['vence'] = $v;
            if ($v === null || $v >= $hoy) {
                $resta = $v === null ? null : self::diasEntre($hoy, $v);
                $r['cumple'] = true; $r['restan'] = $resta;
                if ($v === null) { $r['estado'] = 'vigente'; $r['texto'] = 'Aprobado (no vence)'; }
                elseif ($resta <= (int)$t['aviso_dias']) { $r['estado'] = 'por_vencer'; $r['texto'] = 'Vence el ' . self::dmy($v) . ($resta === 0 ? ' (hoy)' : ($resta === 1 ? ' (mañana)' : ' (en ' . $resta . ' días)')); }
                else { $r['estado'] = 'vigente'; $r['texto'] = 'Vigente hasta ' . self::dmy($v); }
            } else { $r['estado'] = 'vencido'; $r['texto'] = 'Venció el ' . self::dmy($v); }
        }
        if ($ultimo && (!$actual || (int)$ultimo['id'] > (int)$actual['id'])) {
            $r['nuevo'] = self::filaDoc($ultimo, $hojas);
            $e = (string)$ultimo['estado'];
            $mot = trim((string)$ultimo['motivo']);
            if (!$r['cumple']) {
                $ant = $r['estado'] === 'vencido' ? ' (el anterior venció el ' . self::dmy($r['vence']) . ')' : '';
                if ($e === 'C') { $r['estado'] = 'cargando'; $r['texto'] = 'Se está subiendo: llegaron ' . $r['nuevo']['recibidas'] . ' de ' . (int)$ultimo['esperados'] . ($ultimo['esperados'] == 1 ? ' hoja' : ' hojas'); }
                elseif ($e === 'P') { $r['estado'] = 'revision'; $r['texto'] = 'En revisión' . $ant; }
                elseif ($e === 'O') { $r['estado'] = 'observado'; $r['texto'] = 'Observado: ' . $mot; }
                elseif ($e === 'R') { $r['estado'] = 'rechazado'; $r['texto'] = 'Rechazado: ' . $mot; }
            } else {
                $r['texto'] .= ' · ' . ['C' => 'el nuevo se está subiendo', 'P' => 'el nuevo está en revisión', 'O' => 'el nuevo fue observado: ' . $mot, 'R' => 'el nuevo fue rechazado: ' . $mot][$e];
            }
        }
        // Lo que tiene que hacer el proveedor: subirlo, corregirlo o renovarlo
        $r['accion'] = in_array($r['estado'], ['falta', 'cargando', 'observado', 'rechazado', 'vencido'], true)
                       || ($r['estado'] === 'por_vencer' && (!$r['nuevo'] || in_array($r['nuevo']['estado'], ['O', 'R'], true)));
        if ($historial) {
            $usados = array_filter([$r['actual']['id'] ?? 0, $r['nuevo']['id'] ?? 0]);
            $r['antes'] = [];
            foreach ($docs as $d) {
                if (in_array((int)$d['id'], $usados, true)) continue;
                if (count($r['antes']) >= 8) break;
                $r['antes'][] = self::filaDoc($d, $hojas);
            }
        }
        return $r;
    }
    private static function resumenReq(array $req): array {
        $c = ['total' => count($req), 'cumple' => 0, 'faltan' => 0, 'revision' => 0, 'corregir' => 0, 'vencidos' => 0, 'por_vencer' => 0];
        foreach ($req as $r) {
            if ($r['cumple']) $c['cumple']++;
            if ($r['estado'] === 'falta' || $r['estado'] === 'cargando') $c['faltan']++;
            elseif ($r['estado'] === 'revision') $c['revision']++;
            elseif ($r['estado'] === 'observado' || $r['estado'] === 'rechazado') $c['corregir']++;
            elseif ($r['estado'] === 'vencido') $c['vencidos']++;
            elseif ($r['estado'] === 'por_vencer') $c['por_vencer']++;
        }
        $c['completo'] = $c['total'] > 0 && $c['cumple'] === $c['total'];
        return $c;
    }
    /** ¿Ese documento de persona se le pide a esta persona? (los de una actividad, sólo a quien la hace) */
    private static function aplica(array $t, array $actividades): bool {
        if ($t['ambito'] !== 'P') return false;
        $a = trim((string)$t['actividad']);
        if ($a === '') return true;
        $k = self::claveTexto($a);
        foreach ($actividades as $x) if (self::claveTexto($x) === $k) return true;
        return false;
    }
    private static function actividadesDe(array $p): array {
        return array_values(array_filter(array_map('trim', explode('|', (string)$p['actividades'])), fn($x) => $x !== ''));
    }
    private function tieneAprobados(int $personaId): bool {
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM doc_documentos WHERE persona_id = ? AND estado = 'A'");
        $st->execute([$personaId]);
        return (int)$st->fetchColumn() > 0;
    }
    private static function filaPersona(array $p, array $tiposP, array $grupos, array $hojas, string $hoy, bool $historial, ?bool $aprobados = null): array {
        $acts = self::actividadesDe($p);
        $req = [];
        foreach ($tiposP as $t) if (self::aplica($t, $acts)) $req[] = self::req($t, $grupos[(int)$p['id'] . ':' . (int)$t['id']] ?? [], $hojas, $hoy, $historial);
        // ¿Tiene algún documento aprobado? (entonces el proveedor ya no le cambia el nombre ni la CURP)
        if ($aprobados === null) {
            $aprobados = false;
            foreach ($grupos as $k => $ds) if (strncmp($k, (int)$p['id'] . ':', strlen((string)(int)$p['id']) + 1) === 0)
                foreach ($ds as $d) if ($d['estado'] === 'A') { $aprobados = true; break 2; }
        }
        return ['id' => (int)$p['id'], 'nombre' => (string)$p['nombre'], 'curp' => (string)$p['curp'], 'nss' => (string)$p['nss'], 'puesto' => (string)$p['puesto'],
                'actividades' => $acts, 'activo' => (int)$p['activo'] === 1, 'creado' => (string)$p['creado'], 'creado_por' => (string)$p['creado_por'],
                'baja' => $p['baja'] ? (string)$p['baja'] : null, 'baja_por' => (string)$p['baja_por'], 'codigo' => (string)$p['codigo'],
                'carnet' => self::carnetDe((string)$p['codigo']), 'identidad_fija' => $aprobados, 'req' => $req, 'resumen' => self::resumenReq($req)];
    }
    /**
     * (fase 2) ¿Puede entrar hoy? Con la MISMA regla de la caseta (Requisitos::estadoDocumentos): sus documentos y los de su empresa.
     * ['entra' => bool, 'motivos' => [lo que se lo impide], 'avisos' => [lo que vence pronto]]
     */
    private static function acceso(array $fila, array $dcE, array $e, string $hoy): array {
        $l = Requisitos::estadoDocumentos(self::qDe($fila, $dcE, $e), $hoy);
        $mot = array_values(array_map(fn($x) => $x[2], array_filter($l, fn($x) => $x[1] === 'critico')));
        $av = array_values(array_map(fn($x) => $x[2], array_filter($l, fn($x) => $x[1] === 'aviso')));
        return ['entra' => !$mot, 'motivos' => $mot, 'avisos' => $av];
    }
    /** Sus requisitos como viajan a la caseta (q de personal_requisitos): sus documentos primero y después los de su empresa */
    private static function qDe(array $fila, array $dcE, array $e): array {
        $q = ['k' => ['dc'], 'dc' => array_merge(self::dc($fila['req']), $dcE)];
        if (!(int)$e['activo']) $q['db'] = self::BD_EMPRESA;
        elseif (!$fila['activo']) $q['db'] = self::BD_PERSONA . ($fila['baja'] ? ' (' . self::dmy(substr((string)$fila['baja'], 0, 10)) . ')' : '');
        return $q;
    }
    /** Cada documento que se pide como lo lee la caseta: [nombre, ok | falta | rev | cor | rec, vence (sólo si está aprobado), días de aviso] */
    private static function dc(array $req, string $suf = ''): array {
        $out = [];
        foreach ($req as $r) {
            $e = in_array($r['estado'], ['vigente', 'por_vencer', 'vencido'], true) ? 'ok'
               : ($r['estado'] === 'revision' ? 'rev' : ($r['estado'] === 'observado' ? 'cor' : ($r['estado'] === 'rechazado' ? 'rec' : 'falta')));
            $out[] = [$r['nombre'] . $suf, $e, $e === 'ok' ? (string)($r['vence'] ?? '') : '', (int)($r['aviso_dias'] ?? self::AVISO_DIAS)];
        }
        return $out;
    }

    /** Todo de una empresa: sus documentos, su personal y cómo va */
    private function armar(array $e, array $tipos, bool $historial): array {
        $hoy = self::hoy();
        [$grupos, $hojas] = $this->documentosDe((int)$e['id']);
        $tiposE = array_values(array_filter($tipos, fn($t) => $t['ambito'] === 'E'));
        $tiposP = array_values(array_filter($tipos, fn($t) => $t['ambito'] === 'P'));
        $reqE = [];
        foreach ($tiposE as $t) $reqE[] = self::req($t, $grupos['0:' . (int)$t['id']] ?? [], $hojas, $hoy, $historial);
        $dcE = self::dc($reqE, self::DE_LA_EMPRESA);
        $st = $this->pdo->prepare("SELECT * FROM doc_personas WHERE empresa_id = ? ORDER BY activo DESC, nombre");
        $st->execute([(int)$e['id']]);
        $personas = []; $activas = 0; $completas = 0; $corregir = 0; $faltan = 0; $entran = 0;
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $p) {
            $f = self::filaPersona($p, $tiposP, $grupos, $hojas, $hoy, $historial);
            $f['acceso'] = self::acceso($f, $dcE, $e, $hoy);         // (fase 2) ¿puede entrar hoy? (la regla de la caseta)
            if ($f['activo']) {
                $activas++;
                if ($f['acceso']['entra']) $entran++;
                if ($f['resumen']['completo']) $completas++;
                $corregir += $f['resumen']['corregir'];
                $faltan += $f['resumen']['faltan'] + $f['resumen']['vencidos'];
            }
            $personas[] = $f;
        }
        $rE = self::resumenReq($reqE);
        $porRevisar = 0;
        foreach ($grupos as $ds) foreach ($ds as $d) if ($d['estado'] === 'P') $porRevisar++;
        return ['empresa' => self::filaEmpresa($e), 'req' => $reqE, 'personas' => $personas,
                'actividades' => self::actividades($tipos), 'tipos_persona' => array_map([self::class, 'filaTipo'], $tiposP),
                'resumen' => ['documentos' => $rE, 'personas' => $activas, 'completas' => $completas, 'entran' => $entran, 'por_revisar' => $porRevisar,
                              'corregir' => $rE['corregir'] + $corregir, 'faltan' => $rE['faltan'] + $rE['vencidos'] + $faltan,
                              'completa' => ($rE['total'] === 0 || $rE['completo']) && $activas > 0 && $completas === $activas]];
    }
    private static function limites(): array {
        return ['max_hojas' => self::MAX_HOJAS, 'max_bytes' => ReportesMedico::maxBytes(), 'motivos' => self::MOTIVOS, 'hoy' => self::hoy()];
    }

    /** DOC_MIO (el proveedor): su empresa, sus documentos, su personal y los avisos de los últimos días */
    public function mio(array $usr): array {
        if (!self::esProveedor($usr)) return self::error('Esta es la página de los proveedores.');
        [$e, $mal] = $this->empresaPara([], $usr);
        if (!$e) return self::error($mal);
        if (empty($usr['vista_previa'])) $this->alDiaSiFalta((int)$e['id']);   // (fase 2) quien se registró antes, con su carnet
        $a = $this->armar($e, $this->tiposActivos(), true);
        // Los avisos: lo que se revisó en los últimos días
        $st = $this->pdo->prepare("SELECT d.id, d.estado, d.revisado, d.motivo, d.persona_id, t.nombre AS tipo, p.nombre AS persona
                                    FROM doc_documentos d JOIN doc_tipos t ON t.id = d.tipo_id LEFT JOIN doc_personas p ON p.id = d.persona_id
                                    WHERE d.empresa_id = ? AND d.revisado >= ? AND d.estado IN ('A', 'O', 'R') ORDER BY d.revisado DESC, d.id DESC LIMIT 40");
        $st->execute([(int)$e['id'], date('Y-m-d H:i:s', ControlAccesos::ahora() - self::DIAS_AVISOS * 86400)]);
        $avisos = array_map(fn($x) => ['id' => (int)$x['id'], 'estado' => (string)$x['estado'], 'estado_texto' => self::ESTADOS[$x['estado']] ?? '',
                                       'revisado' => (string)$x['revisado'], 'motivo' => (string)$x['motivo'], 'tipo' => (string)$x['tipo'],
                                       'persona_id' => (int)$x['persona_id'], 'persona' => (string)($x['persona'] ?? '')], $st->fetchAll(PDO::FETCH_ASSOC));
        return ['status' => 'success', 'avisos' => $avisos] + $a + self::limites();
    }

    /* ── Las personas ───────────────────────────────────────────────────────────────────────────────────────────────────── */

    private function personaPorId(int $id): ?array {
        $st = $this->pdo->prepare("SELECT * FROM doc_personas WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** La persona si esta cuenta la puede ver (el proveedor, sólo las de su empresa). [persona, empresa, error] */
    private function personaPara(int $id, array $usr): array {
        $p = $this->personaPorId($id);
        if (!$p) return [null, null, 'Esa persona ya no está registrada.'];
        [$e, $mal] = $this->empresaPara(['empresa_id' => (int)$p['empresa_id']], $usr);
        if (!$e) return [null, null, $mal];
        if ((int)$e['id'] !== (int)$p['empresa_id']) return [null, null, 'Esa persona es de otra empresa.'];
        return [$p, $e, ''];
    }
    /** DOC_PERSONA {id}: la persona con sus documentos y su historial */
    public function persona(array $p, array $usr): array {
        [$pe, $e, $mal] = $this->personaPara((int)($p['id'] ?? 0), $usr);
        if (!$pe) return self::error($mal);
        [$grupos, $hojas] = $this->documentosDe((int)$e['id']);
        $tipos = $this->tiposActivos();
        $tiposP = array_values(array_filter($tipos, fn($t) => $t['ambito'] === 'P'));
        $hoy = self::hoy();
        $reqE = [];
        foreach ($tipos as $t) if ($t['ambito'] === 'E') $reqE[] = self::req($t, $grupos['0:' . (int)$t['id']] ?? [], $hojas, $hoy, false);
        $f = self::filaPersona($pe, $tiposP, $grupos, $hojas, $hoy, true);
        $f['acceso'] = self::acceso($f, self::dc($reqE, self::DE_LA_EMPRESA), $e, $hoy);
        return ['status' => 'success', 'persona' => $f, 'empresa' => self::filaEmpresa($e),
                'actividades' => self::actividades($tipos)] + self::limites();
    }

    /** DOC_PERSONA_GUARDAR {id?, empresa_id (quien revisa), nombre, curp, nss, puesto, actividades[]} */
    public function personaGuardar(array $p, array $usr): array {
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        $id = (int)($p['id'] ?? 0);
        $antes = null;
        if ($id) {
            [$antes, $e, $mal] = $this->personaPara($id, $usr);
            if (!$antes) return self::error($mal);
        } else {
            [$e, $mal] = $this->empresaPara($p, $usr);
            if (!$e) return self::error($mal);
            if (!(int)$e['activo']) return self::error('La empresa está desactivada.');
        }
        $nombre = mb_substr(textoEstandar($p['nombre'] ?? ($antes['nombre'] ?? '')), 0, 150);
        $nombre = trim((string)preg_replace('/\s+/', ' ', (string)$nombre));
        if (count(explode(' ', $nombre)) < 2 || preg_match('/\d/', $nombre)) return self::error('Escribe su nombre completo (nombre y apellidos, sin números).');
        $curp = strtoupper(preg_replace('/\s+/', '', (string)($p['curp'] ?? ($antes['curp'] ?? ''))));
        if (($m = self::problemaCurp($curp)) !== '') return self::error($m);
        $nss = preg_replace('/[\s\-]+/', '', (string)($p['nss'] ?? ($antes['nss'] ?? '')));
        if ($nss !== '' && !self::nssValido($nss)) return self::error('El NSS lleva 11 números y su último número no corresponde: revísalo (o déjalo vacío).');
        $puesto = mb_substr(textoEstandar($p['puesto'] ?? ($antes['puesto'] ?? '')), 0, 100);
        // Las actividades: sólo las que piden algún documento, escritas como en la lista
        $todas = self::actividades($this->tiposActivos());
        $porClave = [];
        foreach ($todas as $a) $porClave[self::claveTexto($a)] = $a;
        $acts = [];
        $pedidas = array_key_exists('actividades', $p) ? (array)$p['actividades'] : ($antes ? self::actividadesDe($antes) : []);
        foreach ($pedidas as $a) {
            $k = self::claveTexto((string)$a);
            if ($k === '') continue;
            if (!isset($porClave[$k])) return self::error('«' . mb_substr((string)$a, 0, 60) . '» no está en las actividades que piden documentos.');
            $acts[$porClave[$k]] = true;
        }
        $acts = implode('|', array_keys($acts));
        // Quien ya tiene documentos aprobados no cambia de nombre ni de CURP desde el portal del proveedor (que no se pase lo aprobado a otra persona)
        if ($antes && self::esProveedor($usr) && ($nombre !== (string)$antes['nombre'] || $curp !== (string)$antes['curp']) && $this->tieneAprobados((int)$antes['id']))
            return self::error('Esta persona ya tiene documentos aprobados: su nombre y su CURP los corrige AVBA (pídeselo).');
        // La CURP no se repite entre las personas activas (de ninguna empresa)
        $st = $this->pdo->prepare("SELECT p.id, p.empresa_id, p.nombre, e.nombre AS empresa FROM doc_personas p JOIN doc_empresas e ON e.id = p.empresa_id WHERE p.curp = ? AND p.activo = 1 AND p.id <> ?");
        $st->execute([$curp, $id]);
        if ($o = $st->fetch(PDO::FETCH_ASSOC)) {
            if ((int)$o['empresa_id'] === (int)$e['id']) return self::error('Ya está registrada esa CURP: ' . $o['nombre'] . '.');
            return self::error(self::esProveedor($usr) ? 'Esa CURP ya está registrada con otra empresa: comunícate con AVBA.'
                                                       : 'Esa CURP ya está registrada en «' . $o['empresa'] . '» (' . $o['nombre'] . '): dala de baja allá primero.');
        }
        $ahora = self::ahoraTxt();
        if ($antes) {
            $this->pdo->prepare("UPDATE doc_personas SET nombre = ?, curp = ?, nss = ?, puesto = ?, actividades = ?, cambiado = ?, cambiado_por = ? WHERE id = ?")
                      ->execute([$nombre, $curp, $nss, $puesto, $acts, $ahora, self::quien($usr), $id]);
            $msg = 'Se guardó ' . $nombre . '.';
        } else {
            $this->pdo->prepare("INSERT INTO doc_personas (empresa_id, nombre, curp, nss, puesto, actividades, activo, creado, creado_por) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)")
                      ->execute([(int)$e['id'], $nombre, $curp, $nss, $puesto, $acts, $ahora, self::quien($usr)]);
            $id = (int)$this->pdo->lastInsertId();
            $msg = 'Se registró a ' . $nombre . ': ahora sube sus documentos.';
        }
        $this->alDia((int)$e['id'], $id);               // (fase 2) su carnet y la base del personal
        return ['message' => $msg] + $this->persona(['id' => $id], $usr);
    }
    /** DOC_PERSONA_BAJA {id, activo: 0|1}: ya no trabaja con la empresa (o regresa). Sus documentos se quedan. */
    public function personaBaja(array $p, array $usr): array {
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        [$pe, $e, $mal] = $this->personaPara((int)($p['id'] ?? 0), $usr);
        if (!$pe) return self::error($mal);
        $activo = !empty($p['activo']) ? 1 : 0;
        if ((int)$pe['activo'] === $activo) return ['status' => 'success', 'message' => 'Sin cambios.'];
        if ($activo) {
            $st = $this->pdo->prepare("SELECT COUNT(*) FROM doc_personas WHERE curp = ? AND activo = 1 AND id <> ?");
            $st->execute([(string)$pe['curp'], (int)$pe['id']]);
            if ((int)$st->fetchColumn()) return self::error('Esa CURP ya está registrada otra vez: no se puede reactivar.');
            $this->pdo->prepare("UPDATE doc_personas SET activo = 1, baja = NULL, baja_por = '', cambiado = ?, cambiado_por = ? WHERE id = ?")->execute([self::ahoraTxt(), self::quien($usr), (int)$pe['id']]);
            $this->alDia((int)$pe['empresa_id'], (int)$pe['id']);
            return ['status' => 'success', 'message' => $pe['nombre'] . ' está activa otra vez.'];
        }
        $this->pdo->prepare("UPDATE doc_personas SET activo = 0, baja = ?, baja_por = ? WHERE id = ?")->execute([self::ahoraTxt(), self::quien($usr), (int)$pe['id']]);
        $this->alDia((int)$pe['empresa_id'], (int)$pe['id']);   // (fase 2) se queda en la base con su carnet, pero ya no entra
        return ['status' => 'success', 'message' => 'Se dio de baja a ' . $pe['nombre'] . ' (sus documentos se quedan en el historial; en la caseta, su carnet ya no entra).'];
    }

    /* ── La base del personal y la caseta (fase 2) ──────────────────────────────────────────────────────────────────────────
       Respuestas del usuario: la base del personal de TMZ sale del control documental; y, de la demo: «Desde la plataforma los
       clientes podrán descargar su propio QR de ingreso… aun cuando no tengan la información completa, pero se les negará el
       acceso». Cada persona registrada recibe su carnet («TMZ-0001»: doc_personas.codigo guarda su número, «00001»; ese es su ID) y
       queda en la base del personal (su nombre, el de su empresa y su puesto) con sus documentos y los de su empresa como requisitos
       (q.dc, Requisitos::estadoDocumentos): la caseta, Buscar persona, VALIDAR PERSONA y la consulta en línea deciden con ellos,
       también sin internet (viajan con la copia de la base; el vencimiento se revisa con el día). Se pone al día cada vez que cambia
       algo de la persona, de su empresa, de sus documentos o de la lista (sincronizar). Quien se da de baja (o cuya empresa se
       desactiva) se queda en la base con su carnet, pero no entra. «Cargar Excel» y Personal y permisos no tocan esos carnets
       (Planta::idDocumental). */
    public const QUIEN_BASE = 'CONTROL DOCUMENTAL';
    public const DE_LA_EMPRESA = ' (de la empresa)';
    public const BD_PERSONA = 'DADO DE BAJA POR SU EMPRESA';
    public const BD_EMPRESA = 'SU EMPRESA ESTÁ DESACTIVADA EN EL CONTROL DOCUMENTAL';

    /** ¿Las personas van a la base del personal? (la planta con su carnet de ingreso: TMZ) */
    private static function conBase(): bool { return class_exists('Planta') && Planta::carnet() !== null; }
    /** El carnet como va impreso («TMZ-0007»), o '' si todavía no tiene */
    public static function carnetDe(string $codigo): string { return $codigo === '' || !class_exists('Planta') ? '' : Planta::textoCarnet($codigo); }

    private function candado(): bool {
        try { return (int)$this->pdo->query("SELECT GET_LOCK(CONCAT(DATABASE(), '.doc_carnets'), 10)")->fetchColumn() === 1; }
        catch (\Throwable $e) { return false; }
    }
    private function soltar(): void {
        try { $this->pdo->query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), '.doc_carnets'))"); } catch (\Throwable $e) { }
    }
    /** El siguiente número de carnet: después del más alto de la base (en el rango del carnet), del más alto que ya dio y del último anotado
     *  (un carnet nunca se le da a otra persona) */
    private function siguienteCarnet(int $max): int {
        $enBase = (int)$this->pdo->query("SELECT COALESCE(MAX(CAST(clave AS UNSIGNED)), 0) FROM personal WHERE clave REGEXP '^[0-9]{1,9}$'
                                            AND CAST(clave AS UNSIGNED) BETWEEN 1 AND " . (int)$max)->fetchColumn();
        $dados = (int)$this->pdo->query("SELECT COALESCE(MAX(CAST(codigo AS UNSIGNED)), 0) FROM doc_personas WHERE codigo REGEXP '^[0-9]{1,9}$'")->fetchColumn();
        $ult = (int)($this->pdo->query("SELECT valor FROM ca_ajustes WHERE clave = 'doc_carnet_ultimo'")->fetchColumn() ?: 0);
        return max($enBase, $dados, $ult) + 1;
    }
    /** Le da su carnet a una persona (con el candado: dos a la vez no reciben el mismo). Su número («00007») o '' si no se pudo. */
    private function darCarnet(int $personaId): string {
        $c = Planta::carnet();
        if (!$c || !$this->candado()) return '';
        try {
            $st = $this->pdo->prepare("SELECT codigo FROM doc_personas WHERE id = ?");
            $st->execute([$personaId]);
            $ya = (string)$st->fetchColumn();
            if ($ya !== '') return $ya;
            $max = 10 ** $c['digitos'] - 1;
            $n = $this->siguienteCarnet($max);
            if ($n > $max) { error_log('[documental] ya no quedan carnets libres'); return ''; }
            $codigo = Personal::idMostrado((string)$n);
            $this->pdo->prepare("UPDATE doc_personas SET codigo = ? WHERE id = ? AND codigo = ''")->execute([$codigo, $personaId]);
            $this->pdo->prepare("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('doc_carnet_ultimo', ?, NOW())
                                 ON DUPLICATE KEY UPDATE valor = GREATEST(CAST(valor AS UNSIGNED), CAST(VALUES(valor) AS UNSIGNED)), actualizado = NOW()")
                      ->execute([(string)$n]);
            return $codigo;
        } finally {
            $this->soltar();
        }
    }
    /** Pone al día en la base del personal a las personas de una empresa (o sólo a una): su carnet, sus datos y sus documentos. Las
     *  tabletas de la caseta lo saben en menos de un minuto (sube la versión de la base sólo si algo cambió). */
    public function sincronizar(int $empresaId, int $soloPersona = 0): void {
        if (!self::conBase()) return;
        $e = $this->empresaPorId($empresaId);
        if (!$e) return;
        Personal::asegurarTablas($this->pdo);
        $sql = "SELECT * FROM doc_personas WHERE empresa_id = ?" . ($soloPersona > 0 ? " AND id = " . (int)$soloPersona : '');
        $st = $this->pdo->prepare($sql);
        $st->execute([$empresaId]);
        $personas = $st->fetchAll(PDO::FETCH_ASSOC);
        if (!$personas) return;
        $tipos = $this->tiposActivos();
        [$grupos, $hojas] = $this->documentosDe($empresaId);
        $hoy = self::hoy();
        $tiposP = array_values(array_filter($tipos, fn($t) => $t['ambito'] === 'P'));
        $reqE = [];
        foreach ($tipos as $t) if ($t['ambito'] === 'E') $reqE[] = self::req($t, $grupos['0:' . (int)$t['id']] ?? [], $hojas, $hoy, false);
        $dcE = self::dc($reqE, self::DE_LA_EMPRESA);
        $empresa = mb_substr(textoEstandar((string)$e['nombre']), 0, 150);
        $sel = $this->pdo->prepare("SELECT nombre, empresa, cargo FROM personal WHERE clave = ?");
        $ins = $this->pdo->prepare("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES (?, ?, ?, ?, ?, NOW(), NOW(), ?)");
        $upd = $this->pdo->prepare("UPDATE personal SET nombre = ?, empresa = ?, cargo = ?, actualizado = NOW(), actualizado_por = ? WHERE clave = ?");
        $cambio = false; $reqs = [];
        foreach ($personas as $p) {
            $codigo = (string)$p['codigo'];
            if ($codigo === '') {
                if (!(int)$p['activo']) continue;           // nunca tuvo carnet y ya no trabaja con la empresa
                $codigo = $this->darCarnet((int)$p['id']);
                if ($codigo === '') continue;
            }
            $clave = ControlAccesos::claveId($codigo);
            $nom = mb_substr(textoEstandar((string)$p['nombre']), 0, 150);
            $cargo = mb_substr(textoEstandar((string)$p['puesto']), 0, 150);
            $sel->execute([$clave]);
            $ya = $sel->fetch(PDO::FETCH_ASSOC);
            if (!$ya) { $ins->execute([$clave, $codigo, $nom, $empresa, $cargo, self::QUIEN_BASE]); $cambio = true; }
            elseif ((string)$ya['nombre'] !== $nom || (string)$ya['empresa'] !== $empresa || (string)$ya['cargo'] !== $cargo) {
                $upd->execute([$nom, $empresa, $cargo, self::QUIEN_BASE, $clave]); $cambio = true;
            }
            $f = self::filaPersona($p, $tiposP, $grupos, $hojas, $hoy, false, false);
            $reqs[$clave] = [$codigo, self::qDe($f, $dcE, $e)];
        }
        if ($reqs && Requisitos::guardar($this->pdo, $reqs, self::QUIEN_BASE) > 0) $cambio = true;
        if ($cambio) Personal::tocarBase($this->pdo);
    }
    /** Lo mismo de todas las empresas (cambió la lista de documentos que se piden) */
    public function sincronizarTodo(): void {
        if (!self::conBase()) return;
        foreach ($this->pdo->query("SELECT id FROM doc_empresas")->fetchAll(PDO::FETCH_COLUMN) as $id) $this->alDia((int)$id);
    }
    /** sincronizar sin detener lo que se estaba haciendo (si algo falla, queda en el registro de errores y se pone al día la próxima vez) */
    private function alDia(int $empresaId, int $soloPersona = 0): void {
        try { $this->sincronizar($empresaId, $soloPersona); }
        catch (\Throwable $x) { error_log('[documental] base del personal: ' . $x->getMessage()); }
    }
    /** Al abrir la empresa: si alguien activo todavía no tiene carnet (se registró antes de la fase 2), se pone al día */
    private function alDiaSiFalta(int $empresaId): void {
        if (!self::conBase()) return;
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM doc_personas WHERE empresa_id = ? AND activo = 1 AND codigo = ''");
        $st->execute([$empresaId]);
        if ((int)$st->fetchColumn() > 0) $this->alDia($empresaId);
    }
    /** (carnets.html) Las claves de la base de la empresa del proveedor (los que tienen carnet), o null si la cuenta no tiene empresa */
    public function clavesDe(array $usr): ?array {
        $e = $this->empresaDe($usr);
        if (!$e) return null;
        $st = $this->pdo->prepare("SELECT codigo FROM doc_personas WHERE empresa_id = ? AND codigo <> ''");
        $st->execute([(int)$e['id']]);
        $out = [];
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $c) $out[ControlAccesos::claveId((string)$c)] = true;
        return $out;
    }

    /* ── Subir un documento: primero los datos, después cada hoja ───────────────────────────────────────────────────────── */

    private function tipoPorId(int $id): ?array {
        $st = $this->pdo->prepare("SELECT * FROM doc_tipos WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    private function docPorUid(string $uid): ?array {
        $st = $this->pdo->prepare("SELECT * FROM doc_documentos WHERE uid = ?");
        $st->execute([$uid]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** ¿Esta cuenta puede tocar este documento? (el proveedor, los de su empresa) */
    private function suyo(array $d, array $usr): bool {
        if (self::revisa($usr)) return true;
        $e = $this->empresaDe($usr);
        return $e && (int)$e['id'] === (int)$d['empresa_id'] && (int)$e['activo'] === 1;
    }
    /** {id, uid, esperados, recibidos, faltan [n…], completo} */
    private function estadoHojas(array $d): array {
        $st = $this->pdo->prepare("SELECT n FROM doc_hojas WHERE documento_id = ?");
        $st->execute([(int)$d['id']]);
        $hay = array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
        $faltan = array_values(array_diff(range(1, max(1, (int)$d['esperados'])), $hay));
        return ['id' => (int)$d['id'], 'uid' => (string)$d['uid'], 'esperados' => (int)$d['esperados'], 'recibidos' => count($hay), 'faltan' => $faltan, 'completo' => !$faltan];
    }

    /**
     * DOC_SUBIR {uid, empresa_id (quien revisa), persona_id (0: de la empresa), tipo_id, fecha, vence, nota, archivos (cuántas hojas)}.
     * El mismo uid otra vez responde lo que ya estaba con las hojas que faltan. Uno nuevo del mismo requisito deja sin revisar el anterior
     * que todavía no se revisaba (se quita: la revisión sólo ve el último).
     */
    public function subir(array $p, array $usr): array {
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        $uid = (string)($p['uid'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]{8,64}$/', $uid)) return self::error('Falta el identificador del documento.');
        if ($ya = $this->docPorUid($uid)) {
            if (!$this->suyo($ya, $usr)) return self::error('Ese documento es de otra empresa.');
            return ['status' => 'success', 'ya' => true, 'message' => 'El documento ya estaba guardado.'] + $this->estadoHojas($ya);
        }
        $personaId = (int)($p['persona_id'] ?? 0);
        if ($personaId > 0) {
            [$pe, $e, $mal] = $this->personaPara($personaId, $usr);
            if (!$pe) return self::error($mal);
            if (!(int)$pe['activo']) return self::error($pe['nombre'] . ' está dada de baja: reactívala para subir sus documentos.');
        } else {
            $pe = null;
            [$e, $mal] = $this->empresaPara($p, $usr);
            if (!$e) return self::error($mal);
        }
        if (!(int)$e['activo']) return self::error('La empresa está desactivada.');
        $t = $this->tipoPorId((int)($p['tipo_id'] ?? 0));
        if (!$t || !(int)$t['activo']) return self::error('Ese documento ya no está en la lista de lo que se pide.');
        if ($pe && !self::aplica($t, self::actividadesDe($pe))) return self::error('A ' . $pe['nombre'] . ' no se le pide «' . $t['nombre'] . '» (es de otra actividad).');
        if (!$pe && $t['ambito'] !== 'E') return self::error('«' . $t['nombre'] . '» es un documento de cada persona.');
        // Las fechas, según su vigencia
        $hoy = self::hoy();
        $fecha = trim((string)($p['fecha'] ?? ''));
        $vence = trim((string)($p['vence'] ?? ''));
        if ($fecha !== '' && !self::fechaValida($fecha)) return self::error('La fecha del documento no es válida.');
        if ($vence !== '' && !self::fechaValida($vence)) return self::error('La fecha de vencimiento no es válida.');
        if ($fecha !== '' && $fecha > $hoy) return self::error('La fecha del documento no puede ser después de hoy.');
        if ($t['vigencia'] === 'V') {
            if ($vence === '') return self::error('Escribe hasta cuándo vale «' . $t['nombre'] . '» (la fecha que dice el documento).');
            if ($vence < $hoy) return self::error('Ese documento ya venció el ' . self::dmy($vence) . ': sube uno vigente.');
        } elseif ($t['vigencia'] === 'D') {
            if ($fecha === '') return self::error('Escribe la fecha de «' . $t['nombre'] . '» (la que dice el documento).');
            $v = self::masDias($fecha, (int)$t['dias']);
            if ($v < $hoy) return self::error('Con fecha del ' . self::dmy($fecha) . ' ya venció (vale ' . self::textoDias((int)$t['dias']) . '): sube uno más reciente.');
            $vence = $v;
        } else $vence = '';
        $n = (int)($p['archivos'] ?? 0);
        if ($n < 1) return self::error('Agrega la foto o el PDF del documento.');
        if ($n > self::MAX_HOJAS) return self::error('Son ' . self::MAX_HOJAS . ' hojas a lo más por documento.');
        $nota = textoLibre($p['nota'] ?? '', 500);
        $ahora = self::ahoraTxt();
        try {
            $this->pdo->prepare("INSERT INTO doc_documentos (uid, empresa_id, persona_id, tipo_id, fecha, vence, esperados, estado, nota, subido, usuario, usuario_nombre, rol)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, 'C', ?, ?, ?, ?, ?)")
                      ->execute([$uid, (int)$e['id'], $pe ? (int)$pe['id'] : 0, (int)$t['id'], $fecha !== '' ? $fecha : null, $vence !== '' ? $vence : null, $n, $nota, $ahora,
                                 (string)($usr['usuario'] ?? ''), self::quien($usr), (string)($usr['rol'] ?? '')]);
        } catch (\PDOException $ex) {
            if ($ex->getCode() !== '23000') throw $ex;               // llegó dos veces a la vez: el otro ya lo guardó
            $ya = $this->docPorUid($uid);
            if (!$ya || !$this->suyo($ya, $usr)) return self::error('Ese documento es de otra empresa.');
            return ['status' => 'success', 'ya' => true, 'message' => 'El documento ya estaba guardado.'] + $this->estadoHojas($ya);
        }
        $d = $this->docPorUid($uid);
        // El que se subía o esperaba revisión de este mismo requisito queda fuera: se revisa el más nuevo
        $this->pdo->prepare("UPDATE doc_documentos SET estado = 'X', motivo = 'Se subió otro en su lugar' WHERE empresa_id = ? AND persona_id = ? AND tipo_id = ? AND id <> ? AND estado IN ('C', 'P')")
                  ->execute([(int)$e['id'], $pe ? (int)$pe['id'] : 0, (int)$t['id'], (int)$d['id']]);
        $this->alDiaDoc($d);
        return ['status' => 'success', 'message' => '«' . $t['nombre'] . '»' . ($pe ? ' de ' . $pe['nombre'] : '') . ': ' . $n . ($n === 1 ? ' hoja' : ' hojas') . '.'] + $this->estadoHojas($d);
    }

    /** El archivo: PDF o foto (JPG, PNG o WEBP), hasta ReportesMedico::maxBytes(). [tipo, ''] o ['', el mensaje] */
    private static function revisarArchivo(array $a): array {
        $max = ReportesMedico::maxBytes();
        $err = (int)($a['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($err === UPLOAD_ERR_NO_FILE) return ['', 'Falta la hoja.'];
        if (in_array($err, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) || (int)($a['size'] ?? 0) > $max)
            return ['', 'Esa hoja pesa demasiado (máximo ' . rtrim(rtrim(number_format($max / 1048576, 1, '.', ''), '0'), '.') . ' MB).'];
        if ($err !== UPLOAD_ERR_OK || empty($a['tmp_name']) || !is_file($a['tmp_name'])) return ['', 'No llegó completa la hoja: se vuelve a mandar.'];
        $ini = (string)@file_get_contents($a['tmp_name'], false, null, 0, 1024);
        if (strpos($ini, '%PDF-') !== false) return ['pdf', ''];
        $info = @getimagesize($a['tmp_name']);
        $tipos = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];
        if ($info && isset($tipos[$info[2]])) return [$tipos[$info[2]], ''];
        return ['', 'El documento tiene que ser una foto (JPG, PNG o WEBP) o un PDF.'];
    }

    /** DOC_ARCHIVO (multipart) {uid (del documento), n (1…)} con el archivo «archivo». Con la última hoja, el documento pasa a revisión. */
    public function archivo(array $p, array $a, array $usr): array {
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        $d = $this->docPorUid((string)($p['uid'] ?? ''));
        if (!$d) return self::error('Primero se mandan los datos del documento y después sus hojas.');
        if (!$this->suyo($d, $usr)) return self::error('Ese documento es de otra empresa.');
        if ($d['estado'] === 'X') return self::error('Ese documento ya se quitó (se subió otro en su lugar).');
        $n = (int)($p['n'] ?? 0);
        if ($n < 1 || $n > (int)$d['esperados']) return self::error('Ese documento trae ' . (int)$d['esperados'] . ((int)$d['esperados'] === 1 ? ' hoja.' : ' hojas.'));
        $st = $this->pdo->prepare("SELECT id FROM doc_hojas WHERE documento_id = ? AND n = ?");
        $st->execute([(int)$d['id'], $n]);
        if ($st->fetchColumn()) return ['status' => 'success', 'n' => $n, 'ya' => true, 'message' => 'Esa hoja ya estaba guardada.'] + $this->estadoHojas($d);
        [$tipo, $mal] = self::revisarArchivo($a);
        if ($mal !== '') return self::error($mal);

        ControlAccesos::protegerCarpeta();
        $sub = self::CARPETA . '/' . (int)$d['empresa_id'] . '/' . substr((string)$d['subido'], 0, 4) . '/' . substr((string)$d['subido'], 5, 2) . '/';
        $dir = ControlAccesos::carpeta() . $sub;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return self::error('No se pudo guardar la hoja en el servidor.');
        $base = (int)$d['id'] . '_' . $n . '_' . bin2hex(random_bytes(6));
        $archivo = ''; $mini = '';
        if ($tipo !== 'pdf') {
            $info = @getimagesize($a['tmp_name']);
            if (max((int)($info[0] ?? 0), (int)($info[1] ?? 0)) > self::LADO_FOTO || (int)($a['size'] ?? 0) > 4 * 1048576) {
                $hecho = comprimirImagen($a['tmp_name'], $dir . $base . '.jpg', self::LADO_FOTO, self::LADO_FOTO, 82);
                if ($hecho) { $archivo = $hecho; $tipo = str_ends_with($hecho, '.png') ? 'png' : 'jpg'; }
            }
            $m = comprimirImagen($a['tmp_name'], $dir . $base . '_m.jpg', 360, 360, 70);
            if ($m) $mini = $sub . $m;
        }
        if ($archivo === '') {
            $archivo = $base . '.' . $tipo;
            if (!@move_uploaded_file($a['tmp_name'], $dir . $archivo) && !@copy($a['tmp_name'], $dir . $archivo)) {
                if ($mini !== '') @unlink(ControlAccesos::carpeta() . $mini);
                return self::error('No se pudo guardar la hoja en el servidor.');
            }
        }
        $original = mb_substr((string)preg_replace('/[^\w.\- áéíóúÁÉÍÓÚñÑ()]/u', '_', basename((string)($a['name'] ?? ''))), 0, 200);
        try {
            $this->pdo->prepare("INSERT INTO doc_hojas (documento_id, n, ruta, mini, tipo, nombre, bytes, recibido) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                      ->execute([(int)$d['id'], $n, $sub . $archivo, $mini, $tipo, $original, (int)@filesize($dir . $archivo), self::ahoraTxt()]);
        } catch (\PDOException $ex) {
            @unlink($dir . $archivo);
            if ($mini !== '') @unlink(ControlAccesos::carpeta() . $mini);
            if ($ex->getCode() !== '23000') throw $ex;
            return ['status' => 'success', 'n' => $n, 'ya' => true, 'message' => 'Esa hoja ya estaba guardada.'] + $this->estadoHojas($d);
        }
        $e = $this->estadoHojas($d);
        if ($e['completo'] && $d['estado'] === 'C') {
            $this->pdo->prepare("UPDATE doc_documentos SET estado = 'P', completo = ? WHERE id = ? AND estado = 'C'")->execute([self::ahoraTxt(), (int)$d['id']]);
            $this->alDiaDoc($d);                        // (fase 2) en la caseta: «EN REVISIÓN»
        }
        return ['status' => 'success', 'n' => $n, 'message' => $e['completo'] ? 'Documento completo: ya está en revisión.' : 'Hoja ' . $n . ' guardada.'] + $e;
    }

    /** DOC_QUITAR {uid}: uno que todavía no se revisa (se está subiendo o espera revisión); quien lo revisa ya no se quita */
    public function quitar(array $p, array $usr): array {
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        $d = $this->docPorUid((string)($p['uid'] ?? ''));
        if (!$d || $d['estado'] === 'X') return ['status' => 'success', 'ya' => true, 'message' => 'Ese documento ya no está.'];
        if (!$this->suyo($d, $usr)) return self::error('Ese documento es de otra empresa.');
        if (!in_array($d['estado'], ['C', 'P'], true)) return self::error('Ese documento ya se revisó: queda en el historial (sube otro si hay que cambiarlo).');
        $this->borrarHojas((int)$d['id']);
        $this->pdo->prepare("UPDATE doc_documentos SET estado = 'X', motivo = ? WHERE id = ?")->execute(['Lo quitó ' . self::quien($usr), (int)$d['id']]);
        $this->alDiaDoc($d);
        return ['status' => 'success', 'message' => 'Se quitó el documento.'];
    }
    /** (fase 2) Después de un cambio en un documento: la base de su persona o, si es de la empresa, de todo su personal */
    private function alDiaDoc(array $d): void { $this->alDia((int)$d['empresa_id'], (int)$d['persona_id']); }
    private function borrarHojas(int $docId): void {
        $st = $this->pdo->prepare("SELECT ruta, mini FROM doc_hojas WHERE documento_id = ?");
        $st->execute([$docId]);
        $base = ControlAccesos::carpeta();
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $h)
            foreach ([(string)$h['ruta'], (string)$h['mini']] as $rel)
                if ($rel !== '' && strpos($rel, '..') === false && strncmp($rel, self::CARPETA . '/', strlen(self::CARPETA) + 1) === 0) @unlink($base . $rel);
        $this->pdo->prepare("DELETE FROM doc_hojas WHERE documento_id = ?")->execute([$docId]);
    }

    /* ── La revisión ────────────────────────────────────────────────────────────────────────────────────────────────────── */

    /** DOC_COLA (la revisión y Administración): lo que espera revisión, lo más viejo primero */
    public function cola(array $usr): array {
        if (!self::revisa($usr)) return self::error('La revisión documental la hacen la revisión de AVBA y Administración AVBA.');
        $total = (int)$this->pdo->query("SELECT COUNT(*) FROM doc_documentos d JOIN doc_empresas e ON e.id = d.empresa_id WHERE d.estado = 'P' AND e.activo = 1")->fetchColumn();
        $filas = $this->pdo->query(
            "SELECT d.*, e.nombre AS empresa, t.nombre AS tipo_nombre, t.ambito, t.vigencia, t.dias, t.ayuda, t.paginas, t.actividad,
                    p.nombre AS persona, p.curp, p.nss, p.puesto
               FROM doc_documentos d JOIN doc_empresas e ON e.id = d.empresa_id JOIN doc_tipos t ON t.id = d.tipo_id LEFT JOIN doc_personas p ON p.id = d.persona_id
              WHERE d.estado = 'P' AND e.activo = 1 ORDER BY d.completo, d.id LIMIT " . self::MAX_COLA)->fetchAll(PDO::FETCH_ASSOC);
        $hojas = $this->hojasDe(array_map(fn($f) => (int)$f['id'], $filas));
        // El aprobado que tiene ahora ese requisito (para comparar una renovación)
        $ant = [];
        if ($filas) {
            $q = $this->pdo->prepare("SELECT id, fecha, vence, revisado, revisor FROM doc_documentos WHERE empresa_id = ? AND persona_id = ? AND tipo_id = ? AND estado = 'A' ORDER BY id DESC LIMIT 1");
            foreach ($filas as $f) {
                $q->execute([(int)$f['empresa_id'], (int)$f['persona_id'], (int)$f['tipo_id']]);
                if ($a = $q->fetch(PDO::FETCH_ASSOC)) $ant[(int)$f['id']] = ['id' => (int)$a['id'], 'fecha' => $a['fecha'], 'vence' => $a['vence'], 'revisado' => (string)$a['revisado'], 'revisor' => (string)$a['revisor']];
            }
        }
        $cola = array_map(fn($f) => self::filaDoc($f, $hojas) + [
            'empresa_id' => (int)$f['empresa_id'], 'empresa' => (string)$f['empresa'], 'persona_id' => (int)$f['persona_id'], 'persona' => (string)($f['persona'] ?? ''),
            'curp' => (string)($f['curp'] ?? ''), 'nss' => (string)($f['nss'] ?? ''), 'puesto' => (string)($f['puesto'] ?? ''),
            'tipo_id' => (int)$f['tipo_id'], 'tipo' => (string)$f['tipo_nombre'], 'ambito' => (string)$f['ambito'], 'vigencia' => (string)$f['vigencia'],
            'dias' => (int)$f['dias'], 'vigencia_texto' => self::textoVigencia((string)$f['vigencia'], (int)$f['dias']), 'ayuda' => (string)$f['ayuda'],
            'paginas' => (int)$f['paginas'], 'completo' => (string)$f['completo'], 'anterior' => $ant[(int)$f['id']] ?? null], $filas);
        $st = $this->pdo->prepare("SELECT COUNT(*) FROM doc_documentos WHERE revisor_usuario = ? AND revisado >= ?");
        $st->execute([(string)($usr['usuario'] ?? ''), self::hoy() . ' 00:00:00']);
        return ['status' => 'success', 'total' => $total, 'cola' => $cola, 'revisados_hoy' => (int)$st->fetchColumn()] + self::limites();
    }

    /**
     * DOC_REVISAR {id, accion: aprobar | observar | rechazar, motivo, fecha, vence}. Aprobar: con la fecha y el vencimiento que dice el
     * documento (según su vigencia); observar (se puede corregir) o rechazar (no es lo que se pide): con su motivo, y a la empresa le
     * llega el aviso por correo.
     */
    public function revisar(array $p, array $usr): array {
        if (!self::revisa($usr)) return self::error('La revisión documental la hacen la revisión de AVBA y Administración AVBA.');
        if (!empty($usr['vista_previa'])) return self::error('Vista previa: aquí sólo se ve.');
        $st = $this->pdo->prepare("SELECT d.*, t.nombre AS tipo_nombre, t.vigencia AS t_vigencia, t.dias AS t_dias FROM doc_documentos d JOIN doc_tipos t ON t.id = d.tipo_id WHERE d.id = ?");
        $st->execute([(int)($p['id'] ?? 0)]);
        $d = $st->fetch(PDO::FETCH_ASSOC);
        if (!$d) return self::error('Ese documento ya no está.');
        if ($d['estado'] !== 'P') {
            if ($d['estado'] === 'X') return self::error('Ese documento ya se quitó (la empresa subió otro en su lugar).');
            if ($d['estado'] === 'C') return self::error('Ese documento todavía se está subiendo.');
            return self::error('Ese documento ya lo revisó ' . ($d['revisor'] ?: 'alguien más') . ' (' . (self::ESTADOS[$d['estado']] ?? '') . ').');
        }
        $accion = (string)($p['accion'] ?? '');
        $hoy = self::hoy();
        $ahora = self::ahoraTxt();
        if ($accion === 'aprobar') {
            $vig = (string)$d['t_vigencia'];
            $fecha = trim((string)($p['fecha'] ?? ($d['fecha'] ?? '')));
            $vence = trim((string)($p['vence'] ?? ($d['vence'] ?? '')));
            if ($fecha !== '' && !self::fechaValida($fecha)) return self::error('La fecha del documento no es válida.');
            if ($vence !== '' && !self::fechaValida($vence)) return self::error('La fecha de vencimiento no es válida.');
            if ($fecha !== '' && $fecha > $hoy) return self::error('La fecha del documento no puede ser después de hoy.');
            if ($vig === 'V') {
                if ($vence === '') return self::error('Escribe hasta cuándo vale (la fecha que dice el documento).');
            } elseif ($vig === 'D') {
                if ($fecha === '') return self::error('Escribe la fecha del documento.');
                $vence = self::masDias($fecha, (int)$d['t_dias']);
            } else $vence = '';
            if ($vence !== '' && $vence < $hoy) return self::error('Ese documento ya venció el ' . self::dmy($vence) . ': obsérvalo para que suban uno vigente.');
            $u = $this->pdo->prepare("UPDATE doc_documentos SET estado = 'A', fecha = ?, vence = ?, revisado = ?, revisor = ?, revisor_usuario = ?, motivo = '' WHERE id = ? AND estado = 'P'");
            $u->execute([$fecha !== '' ? $fecha : null, $vence !== '' ? $vence : null, $ahora, self::quien($usr), (string)($usr['usuario'] ?? ''), (int)$d['id']]);
            if (!$u->rowCount()) return self::error('Ese documento lo acaba de revisar alguien más.');
            $this->alDiaDoc($d);                        // (fase 2) la caseta lo sabe en menos de un minuto
            return ['status' => 'success', 'estado' => 'A', 'message' => 'Aprobado: «' . $d['tipo_nombre'] . '»' . ($vence !== '' ? ', vigente hasta el ' . self::dmy($vence) : '') . '.'];
        }
        if ($accion !== 'observar' && $accion !== 'rechazar') return self::error('Elige si se aprueba, se observa o se rechaza.');
        $motivo = textoLibre($p['motivo'] ?? '', 500);
        if (mb_strlen($motivo) < 4) return self::error('Escribe el motivo: es lo que verá la empresa para corregirlo.');
        $estado = $accion === 'observar' ? 'O' : 'R';
        $u = $this->pdo->prepare("UPDATE doc_documentos SET estado = ?, revisado = ?, revisor = ?, revisor_usuario = ?, motivo = ? WHERE id = ? AND estado = 'P'");
        $u->execute([$estado, $ahora, self::quien($usr), (string)($usr['usuario'] ?? ''), $motivo, (int)$d['id']]);
        if (!$u->rowCount()) return self::error('Ese documento lo acaba de revisar alguien más.');
        $this->alDiaDoc($d);
        $aviso = $this->avisar($d, $estado, $motivo, $usr);
        $this->pdo->prepare("UPDATE doc_documentos SET aviso = ? WHERE id = ?")->execute([$aviso['clave'], (int)$d['id']]);
        return ['status' => 'success', 'estado' => $estado, 'aviso' => $aviso['clave'],
                'message' => ($estado === 'O' ? 'Observado' : 'Rechazado') . ': «' . $d['tipo_nombre'] . '». ' . $aviso['texto']];
    }

    /** El aviso por correo a la empresa de un documento observado o rechazado. ['clave' => enviado | error | sin_correo, 'texto'] */
    private function avisar(array $d, string $estado, string $motivo, array $usr): array {
        $e = $this->empresaPorId((int)$d['empresa_id']);
        $para = self::correosDe((string)($e['correos'] ?? ''));
        if (!$para) return ['clave' => 'sin_correo', 'texto' => 'La empresa no tiene correo registrado: no se le mandó aviso (lo ve en su portal).'];
        $pe = (int)$d['persona_id'] ? $this->personaPorId((int)$d['persona_id']) : null;
        $de = $pe ? (string)$pe['nombre'] : 'la empresa';
        $que = $estado === 'O' ? 'observado' : 'rechazado';
        $asunto = 'Documento ' . $que . ' · ' . $d['tipo_nombre'] . ($pe ? ' de ' . $pe['nombre'] : '') . ' · Planta ' . Planta::nombre();
        $url = defined('SITE_URL') ? rtrim((string)SITE_URL, '/') . '/proveedor.html' : '';
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $dentro = '<p style="margin:0 0 10px">Hola, <b>' . $h($e['nombre']) . '</b>. En la revisión documental de AVBA para la planta ' . $h(Planta::nombre())
                . ' se <b>' . $que . '</b> un documento' . ($estado === 'O' ? ' y hay que corregirlo' : '') . ':</p>'
                . '<table style="border-collapse:collapse;font-size:14px;margin:0 0 12px">'
                . '<tr><td style="padding:4px 10px 4px 0;color:#5a6072">Documento</td><td style="padding:4px 0"><b>' . $h($d['tipo_nombre']) . '</b></td></tr>'
                . '<tr><td style="padding:4px 10px 4px 0;color:#5a6072">De</td><td style="padding:4px 0">' . $h($de) . '</td></tr>'
                . '<tr><td style="padding:4px 10px 4px 0;color:#5a6072">Motivo</td><td style="padding:4px 0;color:#9B1C1C"><b>' . $h($motivo) . '</b></td></tr></table>'
                . '<p style="margin:0">Sube el documento correcto en el portal de proveedores' . ($url !== '' ? ': <a href="' . $h($url) . '">' . $h($url) . '</a>' : '') . '.</p>';
        $texto = 'Documento ' . $que . ': ' . $d['tipo_nombre'] . ' de ' . $de . '. Motivo: ' . $motivo . '.' . ($url !== '' ? ' Súbelo de nuevo en ' . $url : '');
        $r = (new Correo($this->pdo))->avisoDocumental($usr, $para, $asunto, 'Documento ' . $que, $dentro, $texto, [(int)$d['id']]);
        return $r['ok'] ? ['clave' => 'enviado', 'texto' => 'Se le avisó por correo a ' . implode(', ', $para) . '.']
                        : ['clave' => 'error', 'texto' => 'El aviso por correo no salió (la empresa lo ve en su portal). ' . $r['message']];
    }

    /* ── Las invitaciones ───────────────────────────────────────────────────────────────────────────────────────────────── */
    /*
     * Pedido del usuario (21/12/2026): «para generar las invitaciones para subir sus documentos. Necesito que en el perfil del gestor de
     * planta se pueda hacer que ellos ingresen un correo y se envía la invitación para subir la documentación tanto de su empresa como de
     * su personal». El administrador de la planta (y Administración AVBA) escribe el correo (y, si quiere, el nombre de la empresa y una
     * nota): a ese correo le llega, desde el correo del Sistema de Gestión (certificaciones@avba.com.mx), el enlace
     * invitacion.html#k=<clave> (la clave va en el fragmento: el navegador no la manda al abrir la página; las peticiones la llevan en el
     * encabezado X-Invitacion). Con él, la empresa escribe sus datos y crea su usuario y su contraseña —su empresa nueva y su cuenta
     * PROVEEDOR, ligada a ella— y entra directo a su portal. Una invitación sirve UNA vez y vale DIAS_INVITACION días; «Reenviar» manda
     * otra clave (la anterior deja de servir) y «Cancelar» la apaga. En la base sólo queda la huella de la clave; a quien invita se le da
     * el enlace al momento (para mandarlo también por otro medio si el correo no llega).
     */

    /** Quién invita: el administrador de la planta y Administración AVBA */
    public static function invita(array $u): bool { return in_array((string)($u['rol'] ?? ''), ['ADMIN', 'PLANTA'], true); }
    /** La clave que trae la petición (encabezado X-Invitacion) */
    public static function deInvitacion(): string { return mb_substr(trim((string)($_SERVER['HTTP_X_INVITACION'] ?? '')), 0, 100); }
    private static function claveNueva(): string { return rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '='); }   // 32 al azar
    /** La dirección de la invitación: la carpeta de la planta (SITE_URL de config.php; si no, la de esta petición) */
    public static function urlInvitacion(string $k): string {
        $base = defined('SITE_URL') && trim((string)SITE_URL) !== '' ? rtrim((string)SITE_URL, '/') . '/' : '';
        if ($base === '') {
            $host = (string)($_SERVER['HTTP_HOST'] ?? '');
            $dir = rtrim(str_replace('\\', '/', dirname(dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/api/index.php')))), '/');
            if (preg_match('/^[A-Za-z0-9.\-]+(:\d{1,5})?$/', $host))
                $base = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off' ? 'https' : 'http') . '://' . $host . $dir . '/';
        }
        return $base . 'invitacion.html#k=' . $k;
    }
    /** pendiente | vencida | aceptada | cancelada */
    private static function estadoInv(array $f): string {
        if ($f['estado'] === 'A') return 'aceptada';
        if ($f['estado'] === 'X') return 'cancelada';
        return (string)$f['vence'] <= self::ahoraTxt() ? 'vencida' : 'pendiente';
    }
    private static function fechaHoraTxt(?string $t): string { return $t ? self::dmy(substr($t, 0, 10)) . ' a las ' . substr($t, 11, 5) : ''; }
    private function invPorId(int $id): ?array {
        $st = $this->pdo->prepare("SELECT * FROM doc_invitaciones WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** La invitación de una clave (o null) */
    public function invPorClave(string $k): ?array {
        if (!preg_match('/^[A-Za-z0-9_-]{20,64}$/', $k)) return null;
        $st = $this->pdo->prepare("SELECT * FROM doc_invitaciones WHERE token = ?");
        $st->execute([hash('sha256', $k)]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** La empresa activa que ya tiene ese correo para sus avisos (o null) */
    private function empresaConCorreo(string $correo): ?array {
        $st = $this->pdo->prepare("SELECT id, nombre, correos FROM doc_empresas WHERE activo = 1 AND correos LIKE ?");
        $st->execute(['%' . addcslashes($correo, '%_\\') . '%']);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $e) if (in_array($correo, self::correosDe((string)$e['correos']), true)) return $e;
        return null;
    }
    /** La empresa activa con ese nombre (o null) */
    private function empresaConNombre(string $nombre): ?array {
        if ($nombre === '') return null;
        $st = $this->pdo->prepare("SELECT id, nombre FROM doc_empresas WHERE clave = ? AND activo = 1");
        $st->execute([self::claveEmpresa($nombre)]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }
    /** El tope: invitaciones (nuevas y reenviadas) de la cuenta en la última hora; '' si puede mandar otra */
    private function topeInvitar(array $usr): string {
        return (new Correo($this->pdo))->cuantos($usr, 'invitacion', 3600) >= self::POR_HORA_INVITAR
            ? 'Ya mandaste ' . self::POR_HORA_INVITAR . ' invitaciones en la última hora: espera un poco.' : '';
    }
    /** Lo que se pide (para el correo y para la página de la invitación): [E => [[nombre, ayuda]], P => [[nombre, actividad, ayuda]]] */
    private function listaQueSePide(): array {
        $out = ['E' => [], 'P' => []];
        foreach ($this->tiposActivos() as $t) {
            $out[(string)$t['ambito']][] = ['nombre' => (string)$t['nombre'], 'actividad' => (string)$t['actividad'], 'ayuda' => (string)$t['ayuda'],
                                            'vigencia' => self::textoVigencia((string)$t['vigencia'], (int)$t['dias'])];
        }
        return $out;
    }

    /** El correo de la invitación (y el envío anotado en la invitación). ['ok', 'message'] */
    private function mandarInvitacion(array $f, string $k, array $usr): array {
        $h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $url = self::urlInvitacion($k);
        $planta = Planta::nombre();
        $lista = $this->listaQueSePide();
        $vence = self::dmy(substr((string)$f['vence'], 0, 10));
        $quien = (string)$f['creado_por'];
        $cargo = (string)$f['creado_rol'] === 'ADMIN' ? 'Administración AVBA' : 'administración de accesos de la planta ' . $planta;
        $empresa = (string)$f['empresa'];
        $carnet = self::conBase() ? ' Cada persona recibe su carnet (' . Planta::textoCarnet('00001') . ', ' . Planta::textoCarnet('00002') . '…) para entrar a la planta.' : '';
        $li = function (array $l, bool $p) use ($h): string {
            if (!$l) return '<p style="margin:2px 0 10px;color:#5a6072">(nada todavía)</p>';
            return '<ul style="margin:4px 0 12px;padding-left:20px">' . implode('', array_map(fn($t) => '<li style="margin:2px 0">' . $h($t['nombre'])
                . ($p && $t['actividad'] !== '' ? ' <span style="color:#5a6072">(sólo de quien hace ' . $h(mb_strtolower($t['actividad'])) . ')</span>' : '') . '</li>', $l)) . '</ul>';
        };
        $dentro = '<p style="margin:0 0 12px">Hola' . ($empresa !== '' ? ', <b>' . $h($empresa) . '</b>' : '') . '. <b>' . $h($quien) . '</b> (' . $h($cargo) . ') te invita a registrar a tu empresa en el '
                . '<b>control documental de contratistas</b> de la planta ' . $h($planta) . ' para que subas los documentos de tu empresa y de tu personal. AVBA los revisa.</p>'
                . '<p style="text-align:center;margin:18px 0"><a href="' . $h($url) . '" style="display:inline-block;background:#1565C0;color:#ffffff;text-decoration:none;font-weight:bold;'
                . 'padding:13px 24px;border-radius:8px;font-size:16px">Registrar a mi empresa</a></p>'
                . '<p style="margin:0 0 16px;font-size:12px;color:#5a6072;text-align:center">Si el botón no abre, copia esta dirección en tu navegador:<br>'
                . '<a href="' . $h($url) . '" style="color:#1565C0;word-break:break-all">' . $h($url) . '</a></p>'
                . '<p style="margin:0 0 4px;font-weight:bold">Cómo funciona</p><ol style="margin:4px 0 14px;padding-left:20px">'
                . '<li style="margin:3px 0">Abre el enlace (en el teléfono o en la computadora) y escribe los datos de tu empresa. Ahí mismo creas tu usuario y tu contraseña.</li>'
                . '<li style="margin:3px 0">Sube los documentos de tu empresa: una foto con la cámara del teléfono o un PDF.</li>'
                . '<li style="margin:3px 0">Registra a tu personal (nombre y CURP) y sube los documentos de cada persona.' . $h($carnet) . '</li>'
                . '<li style="margin:3px 0">AVBA revisa cada documento. Si hay que corregir algo, te llega un aviso a este correo. Quien no tiene sus documentos al día no entra a la planta.</li></ol>'
                . '<p style="margin:0 0 2px;font-weight:bold">Lo que se pide</p>'
                . '<p style="margin:6px 0 0">De la empresa:</p>' . $li($lista['E'], false)
                . '<p style="margin:6px 0 0">De cada persona:</p>' . $li($lista['P'], true)
                . '<p style="margin:12px 0 0;font-size:13px;color:#5a6072">La invitación sirve una vez y vale hasta el <b>' . $h($vence) . '</b>. Si no esperabas este correo, ignóralo.</p>';
        $texto = 'Hola. ' . $quien . ' (' . $cargo . ') te invita a registrar a ' . ($empresa !== '' ? $empresa : 'tu empresa') . ' en el control documental de contratistas de la planta '
               . $planta . ' para que subas los documentos de tu empresa y de tu personal. Abre este enlace, escribe los datos de tu empresa y crea tu usuario y tu contraseña: '
               . $url . ' (vale hasta el ' . $vence . ').';
        $asunto = 'Invitación: documentos de ' . ($empresa !== '' ? $empresa : 'tu empresa') . ' y de tu personal · Planta ' . $planta;
        $r = (new Correo($this->pdo))->invitacionDocumental($usr, (string)$f['correo'], mb_substr($asunto, 0, 250), 'Invitación al control documental · Planta ' . $planta,
                                                             $dentro, $texto, (string)$f['nota'], (int)$f['id']);
        $this->pdo->prepare("UPDATE doc_invitaciones SET enviado = ?, envios = LEAST(envios + 1, 120), envio = ?, envio_error = ? WHERE id = ?")
                  ->execute([self::ahoraTxt(), $r['ok'] ? 'enviado' : 'error', $r['ok'] ? '' : mb_substr((string)$r['message'], 0, 300), (int)$f['id']]);
        return $r;
    }

    /**
     * DOC_INVITAR (el administrador de la planta y Administración AVBA) {correo, empresa?, nota?, aunque?}: la invitación nueva y su correo.
     * No se manda si ya hay una pendiente a ese correo (YA_INVITADA: «Reenviar»), ni si ese correo o ese nombre ya son de una empresa
     * (YA_EMPRESA; con «aunque» sí), ni sin documentos en la lista (SIN_LISTA). Responde el enlace (sólo ahora).
     */
    public function invitar(array $p, array $usr): array {
        if (!self::invita($usr)) return self::error('Las invitaciones las manda el administrador de la planta o Administración AVBA.');
        $correo = mb_strtolower(trim((string)($p['correo'] ?? ''), " \t\r\n<>\"'"));
        if ($correo === '' || mb_strlen($correo) > 190 || !filter_var($correo, FILTER_VALIDATE_EMAIL)) return self::error('Escribe un correo válido (por ejemplo, contacto@empresa.com).');
        $empresa = textoLibre($p['empresa'] ?? '', 200);
        $nota = textoLibre($p['nota'] ?? '', 500);
        if (!$this->tiposActivos()) return ['status' => 'error', 'codigo' => 'SIN_LISTA',
            'message' => 'Todavía no hay documentos en la lista que se pide: Administración AVBA la arma en Control documental → «Documentos que se piden». Después manda la invitación.'];
        if (($t = $this->topeInvitar($usr)) !== '') return self::error($t);
        $ahora = self::ahoraTxt();
        $st = $this->pdo->prepare("SELECT * FROM doc_invitaciones WHERE correo = ? AND estado = 'P' AND vence > ? ORDER BY id DESC LIMIT 1");
        $st->execute([$correo, $ahora]);
        if ($ya = $st->fetch(PDO::FETCH_ASSOC))
            return ['status' => 'error', 'codigo' => 'YA_INVITADA', 'id' => (int)$ya['id'],
                    'message' => 'A ' . $correo . ' ya se le mandó una invitación el ' . self::fechaHoraTxt((string)$ya['creado']) . ' (' . $ya['creado_por'] . ') y vale hasta el '
                               . self::dmy(substr((string)$ya['vence'], 0, 10)) . '. Si no le llegó, vuelve a mandarla con «Reenviar».'];
        if (empty($p['aunque'])) {
            $e = $this->empresaConCorreo($correo);
            $porNombre = $e ? null : $this->empresaConNombre($empresa);
            if ($e || $porNombre)
                return ['status' => 'error', 'codigo' => 'YA_EMPRESA',
                        'message' => ($e ? 'Ese correo ya es de la empresa «' . $e['nombre'] . '»' : 'Ya está la empresa «' . $porNombre['nombre'] . '»')
                                   . ', que ya está en el control documental. Con la invitación se registraría otra empresa. ¿La mandas de todos modos?'];
        }
        $k = self::claveNueva();
        $vence = date('Y-m-d H:i:s', ControlAccesos::ahora() + self::DIAS_INVITACION * 86400);
        $this->pdo->prepare("INSERT INTO doc_invitaciones (token, correo, empresa, nota, creado, creado_por, creado_usuario, creado_rol, vence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                  ->execute([hash('sha256', $k), $correo, $empresa, $nota, $ahora, self::quien($usr), (string)($usr['usuario'] ?? ''), (string)($usr['rol'] ?? ''), $vence]);
        $f = $this->invPorId((int)$this->pdo->lastInsertId());
        $r = $this->mandarInvitacion($f, $k, $usr);
        $hasta = self::dmy(substr($vence, 0, 10));
        return ['status' => 'success', 'id' => (int)$f['id'], 'url' => self::urlInvitacion($k), 'enviado' => $r['ok'],
                'message' => $r['ok'] ? 'Se mandó la invitación a ' . $correo . ' (vale hasta el ' . $hasta . ').'
                                      : 'La invitación quedó lista, pero el correo no salió. ' . $r['message'] . ' Copia el enlace y mándalo por otro medio (vale hasta el ' . $hasta . ').'];
    }

    /** DOC_INVITACIONES (el administrador de la planta y Administración AVBA): las invitaciones, las más nuevas primero, con cómo va cada empresa que ya se registró */
    public function invitaciones(array $usr): array {
        if (!self::invita($usr)) return self::error('Las invitaciones las ven el administrador de la planta y Administración AVBA.');
        $filas = $this->pdo->query("SELECT i.*, u.usuario AS cuenta FROM doc_invitaciones i LEFT JOIN usuarios u ON u.id = i.usuario_id ORDER BY i.id DESC LIMIT " . self::MAX_INVITACIONES)
                           ->fetchAll(PDO::FETCH_ASSOC);
        $emp = [];
        $ids = array_values(array_unique(array_filter(array_map(fn($f) => (int)$f['empresa_id'], $filas))));
        if ($ids) {
            $tipos = $this->tiposActivos();
            $st = $this->pdo->prepare("SELECT * FROM doc_empresas WHERE id IN (" . implode(',', array_fill(0, count($ids), '?')) . ")");
            $st->execute($ids);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $e) {
                $s = $this->armar($e, $tipos, false)['resumen'];
                $emp[(int)$e['id']] = ['id' => (int)$e['id'], 'nombre' => (string)$e['nombre'], 'activo' => (int)$e['activo'] === 1,
                                       'documentos' => ['cumple' => (int)$s['documentos']['cumple'], 'total' => (int)$s['documentos']['total']],
                                       'personas' => (int)$s['personas'], 'entran' => (int)$s['entran'], 'por_revisar' => (int)$s['por_revisar'],
                                       'corregir' => (int)$s['corregir'], 'faltan' => (int)$s['faltan'], 'completa' => (bool)$s['completa']];
            }
        }
        $tot = ['pendientes' => 0, 'aceptadas' => 0, 'vencidas' => 0, 'canceladas' => 0];
        $out = [];
        foreach ($filas as $f) {
            $estado = self::estadoInv($f);
            $tot[['pendiente' => 'pendientes', 'aceptada' => 'aceptadas', 'vencida' => 'vencidas', 'cancelada' => 'canceladas'][$estado]]++;
            $out[] = ['id' => (int)$f['id'], 'correo' => (string)$f['correo'], 'empresa' => (string)$f['empresa'], 'nota' => (string)$f['nota'],
                      'creado' => (string)$f['creado'], 'por' => (string)$f['creado_por'], 'vence' => (string)$f['vence'], 'estado' => $estado,
                      'enviado' => (string)($f['enviado'] ?? ''), 'envios' => (int)$f['envios'], 'envio' => (string)$f['envio'],
                      'envio_error' => (string)strtok((string)$f['envio_error'] . "\n", "\n"), 'abierta' => (string)($f['abierta'] ?? ''),
                      'aceptada' => (string)($f['aceptada'] ?? ''), 'cuenta' => (string)($f['cuenta'] ?? ''),
                      'cancelada' => (string)($f['cancelada'] ?? ''), 'cancelada_por' => (string)$f['cancelada_por'],
                      'registrada' => (int)$f['empresa_id'] ? ($emp[(int)$f['empresa_id']] ?? null) : null];
        }
        return ['status' => 'success', 'invitaciones' => $out, 'totales' => $tot, 'dias' => self::DIAS_INVITACION, 'lista' => count($this->tiposActivos()),
                'correo' => Correo::config() !== null, 'administra' => self::administra($usr), 'planta' => Planta::nombre()];
    }

    /** DOC_INVITACION_REENVIAR {id}: otra clave (la anterior deja de servir), vale otra vez DIAS_INVITACION días y se vuelve a mandar */
    public function invitacionReenviar(array $p, array $usr): array {
        if (!self::invita($usr)) return self::error('Las invitaciones las manda el administrador de la planta o Administración AVBA.');
        $f = $this->invPorId((int)($p['id'] ?? 0));
        if (!$f) return self::error('Esa invitación no existe.');
        if ($f['estado'] === 'A') return self::error('Esa empresa ya se registró con la invitación: ya no hace falta mandarla.');
        if ($f['estado'] === 'X') return self::error('Esa invitación se canceló: manda una nueva.');
        if (($t = $this->topeInvitar($usr)) !== '') return self::error($t);
        $k = self::claveNueva();
        $vence = date('Y-m-d H:i:s', ControlAccesos::ahora() + self::DIAS_INVITACION * 86400);
        $u = $this->pdo->prepare("UPDATE doc_invitaciones SET token = ?, vence = ? WHERE id = ? AND estado = 'P'");
        $u->execute([hash('sha256', $k), $vence, (int)$f['id']]);
        if (!$u->rowCount()) return self::error('Esa invitación acaba de cambiar: vuelve a abrir la lista.');
        $f = $this->invPorId((int)$f['id']);
        $r = $this->mandarInvitacion($f, $k, $usr);
        $hasta = self::dmy(substr($vence, 0, 10));
        return ['status' => 'success', 'id' => (int)$f['id'], 'url' => self::urlInvitacion($k), 'enviado' => $r['ok'],
                'message' => ($r['ok'] ? 'Se volvió a mandar la invitación a ' . $f['correo'] . ' (vale hasta el ' . $hasta . ').'
                                       : 'La invitación nueva quedó lista, pero el correo no salió. ' . $r['message'] . ' Copia el enlace y mándalo por otro medio.')
                           . ' El enlace anterior ya no sirve.'];
    }

    /** DOC_INVITACION_CANCELAR {id}: el enlace deja de servir (una que ya se usó no se cancela: la empresa se desactiva en su ficha) */
    public function invitacionCancelar(array $p, array $usr): array {
        if (!self::invita($usr)) return self::error('Las invitaciones las cancela el administrador de la planta o Administración AVBA.');
        $f = $this->invPorId((int)($p['id'] ?? 0));
        if (!$f) return self::error('Esa invitación no existe.');
        if ($f['estado'] === 'A') return self::error('Esa empresa ya se registró con la invitación: ya no se puede cancelar' . (self::administra($usr) ? ' (se desactiva en su ficha, en «Empresas»).' : '. Pide a Administración AVBA que la desactive.'));
        if ($f['estado'] === 'X') return ['status' => 'success', 'message' => 'Esa invitación ya estaba cancelada.'];
        $u = $this->pdo->prepare("UPDATE doc_invitaciones SET estado = 'X', cancelada = ?, cancelada_por = ? WHERE id = ? AND estado = 'P'");
        $u->execute([self::ahoraTxt(), self::quien($usr), (int)$f['id']]);
        if (!$u->rowCount()) return self::error('Esa invitación acaba de cambiar: vuelve a abrir la lista.');
        return ['status' => 'success', 'message' => 'Se canceló la invitación a ' . $f['correo'] . ': su enlace ya no sirve.'];
    }

    /** Un usuario que sugerir con el correo («maria.lopez@empresa.com» → «maria.lopez»), que no exista aquí */
    private function usuarioSugerido(string $correo): string {
        $u = strtolower(preg_replace('/[^a-z0-9._-]+/i', '', strtr(iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', (string)strtok($correo, '@')) ?: '', ' ', '.')));
        $u = substr(ltrim($u, '._-'), 0, 40);
        if (strlen($u) < 3) $u = 'proveedor';
        $st = $this->pdo->prepare("SELECT 1 FROM usuarios WHERE usuario = ?");
        $base = $u;
        for ($i = 2; $i < 50; $i++) { $st->execute([$u]); if (!$st->fetchColumn()) return $u; $u = $base . $i; }
        return $base . bin2hex(random_bytes(2));
    }

    /** Lo que la página dice de una invitación que no sirve (o null si sirve). [respuesta] */
    private function invNoSirve(array $f): ?array {
        $estado = self::estadoInv($f);
        $base = ['planta' => Planta::nombre(), 'estado' => $estado];
        if ($estado === 'cancelada') return ['status' => 'error', 'codigo' => 'CANCELADA', 'message' => 'Esta invitación se canceló. Si la necesitas, pide que te manden otra.'] + $base;
        if ($estado === 'vencida') return ['status' => 'error', 'codigo' => 'VENCIDA', 'message' => 'Esta invitación venció el ' . self::dmy(substr((string)$f['vence'], 0, 10))
                                                                                                    . ': pide a quien te invitó que te la vuelva a mandar.'] + $base;
        if ($estado === 'aceptada') {
            $st = $this->pdo->prepare("SELECT usuario FROM usuarios WHERE id = ?");
            $st->execute([(int)$f['usuario_id']]);
            $e = $this->empresaPorId((int)$f['empresa_id']);
            return ['status' => 'error', 'codigo' => 'ACEPTADA', 'usuario' => (string)($st->fetchColumn() ?: ''), 'empresa' => (string)($e['nombre'] ?? ''),
                    'message' => 'Tu empresa ya se registró con esta invitación: entra al portal con tu usuario y tu contraseña.'] + $base;
        }
        return null;
    }

    /** DOC_INV_VER (sin sesión, con la clave): si sirve, para quién es, quién invita, hasta cuándo y lo que se pide */
    public function invVer(array $f): array {
        if ($no = $this->invNoSirve($f)) return $no;
        if (!$f['abierta']) $this->pdo->prepare("UPDATE doc_invitaciones SET abierta = ? WHERE id = ? AND abierta IS NULL")->execute([self::ahoraTxt(), (int)$f['id']]);
        return ['status' => 'success', 'planta' => Planta::nombre(), 'estado' => 'pendiente', 'correo' => (string)$f['correo'], 'empresa' => (string)$f['empresa'],
                'nota' => (string)$f['nota'], 'por' => (string)$f['creado_por'], 'por_admin' => (string)$f['creado_rol'] === 'ADMIN',
                'vence' => substr((string)$f['vence'], 0, 10), 'lista' => $this->listaQueSePide(), 'usuario_sugerido' => $this->usuarioSugerido((string)$f['correo']),
                'carnet' => self::conBase() ? Planta::textoCarnet('00001') : ''];
    }

    /**
     * DOC_INV_ACEPTAR (sin sesión, con la clave; POST) {nombre, rfc, contacto, telefono?, usuario, password, password2?}: la empresa nueva (con
     * el correo de la invitación para sus avisos) y su cuenta PROVEEDOR, juntas o ninguna; la invitación queda usada. Responde la sesión de
     * esa cuenta (abre su portal sin volver a escribir la contraseña).
     */
    public function invAceptar(array $f, array $p, Auth $auth): array {
        if ($no = $this->invNoSirve($f)) return $no;
        $nombre = textoLibre($p['nombre'] ?? '', 200);
        if (mb_strlen($nombre) < 3) return self::error('Escribe el nombre de tu empresa (razón social o nombre comercial).');
        if ($o = $this->empresaConNombre($nombre))
            return self::error('Ya está registrada la empresa «' . $o['nombre'] . '» en el control documental de la planta. Si es la tuya, pide a quien te invitó (o a AVBA) una cuenta para ella.');
        $rfc = strtoupper(preg_replace('/[\s\-]+/', '', (string)($p['rfc'] ?? '')));
        if ($rfc === '') return self::error('Escribe el RFC de tu empresa.');
        if (!self::rfcValido($rfc)) return self::error('El RFC «' . mb_substr($rfc, 0, 20) . '» no tiene el formato de un RFC (12 caracteres de una empresa, 13 de una persona física).');
        $contacto = textoLibre($p['contacto'] ?? '', 150);
        if (mb_strlen($contacto) < 5 || !preg_match('/\S+\s+\S+/u', $contacto)) return self::error('Escribe tu nombre completo (quién atiende los documentos en la empresa).');
        $tel = textoLibre($p['telefono'] ?? '', 40);
        $usuario = strtolower(trim((string)($p['usuario'] ?? '')));
        $pass = (string)($p['password'] ?? '');
        if (array_key_exists('password2', $p) && (string)$p['password2'] !== $pass) return self::error('Las dos contraseñas no coinciden.');
        $ahora = self::ahoraTxt();
        $quien = ['usuario' => '', 'nombre' => mb_substr($contacto . ' (por invitación)', 0, 150), 'rol' => self::PROVEEDOR];
        $this->pdo->beginTransaction();
        try {
            $st = $this->pdo->prepare("SELECT estado FROM doc_invitaciones WHERE id = ? FOR UPDATE");
            $st->execute([(int)$f['id']]);
            if ((string)$st->fetchColumn() !== 'P') { $this->pdo->rollBack(); return self::error('Esta invitación ya se usó: entra al portal con tu usuario y tu contraseña.'); }
            $this->pdo->prepare("INSERT INTO doc_empresas (nombre, clave, rfc, contacto, correos, telefono, nota, activo, creado, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)")
                      ->execute([$nombre, self::claveEmpresa($nombre), $rfc, $contacto, (string)$f['correo'], $tel,
                                 mb_substr('Se registró con la invitación de ' . $f['creado_por'] . ' (' . self::dmy(substr((string)$f['creado'], 0, 10)) . ').', 0, 500),
                                 $ahora, $quien['nombre']]);
            $id = (int)$this->pdo->lastInsertId();
            $r = $this->crearCuenta($id, ['usuario' => $usuario, 'password' => $pass, 'cuenta_nombre' => $contacto], $quien, $auth);
            if (($r['status'] ?? '') !== 'success') { $this->pdo->rollBack(); return $r; }
            $this->pdo->prepare("UPDATE doc_invitaciones SET estado = 'A', aceptada = ?, empresa_id = ?, usuario_id = ? WHERE id = ?")
                      ->execute([$ahora, $id, (int)$r['id'], (int)$f['id']]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            throw $e;
        }
        $ses = $auth->login(['usuario' => $usuario, 'password' => $pass, 'dispositivo_desc' => 'Invitación del control documental']);
        return ['status' => 'success', 'empresa_id' => $id, 'usuario' => $usuario, 'sesion' => ($ses['status'] ?? '') === 'success' ? $ses : null,
                'message' => 'Listo: «' . $nombre . '» quedó registrada. Tu usuario es «' . $usuario . '»: con él y tu contraseña entras al portal de proveedores.'];
    }

    /* ── La hoja, para descargar.php ────────────────────────────────────────────────────────────────────────────────────── */

    /**
     * La ruta de una hoja (o su miniatura): Administración y la revisión, cualquiera; el proveedor, las de su empresa.
     * [ruta absoluta, tipo (jpg | png | webp | pdf), nombre para el navegador] o null.
     */
    public static function rutaHoja(PDO $pdo, int $id, bool $mini, array $usr): ?array {
        if (!self::disponible() || (!self::revisa($usr) && !self::esProveedor($usr))) return null;
        self::asegurar($pdo);
        $st = $pdo->prepare("SELECT h.ruta, h.mini, h.tipo, h.n, d.empresa_id, t.nombre AS tipo_nombre FROM doc_hojas h JOIN doc_documentos d ON d.id = h.documento_id
                              JOIN doc_tipos t ON t.id = d.tipo_id WHERE h.id = ?");
        $st->execute([$id]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return null;
        if (self::esProveedor($usr)) {
            $e = (new self($pdo))->empresaDe($usr);
            if (!$e || (int)$e['id'] !== (int)$f['empresa_id'] || !(int)$e['activo']) return null;
        }
        $rel = $mini && (string)$f['mini'] !== '' ? (string)$f['mini'] : (string)$f['ruta'];
        if ($rel === '' || strpos($rel, '..') !== false || strncmp($rel, self::CARPETA . '/', strlen(self::CARPETA) + 1) !== 0) return null;
        $abs = ControlAccesos::carpeta() . $rel;
        if (!is_file($abs)) return null;
        $tipo = $mini && (string)$f['mini'] !== '' ? (str_ends_with($rel, '.png') ? 'png' : 'jpg') : (string)$f['tipo'];
        return [$abs, $tipo, 'DOC_' . self::nombreArchivo((string)$f['tipo_nombre']) . '_' . $f['n'] . '.' . $tipo];
    }
}
