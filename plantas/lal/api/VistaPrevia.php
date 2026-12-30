<?php
/* ══════════════════════════════════════════════════════════════
   Vista previa de los perfiles (sólo la planta con la regla vistaPerfiles: CDU)

   Pedido del usuario: «en planta CDU, en el perfil de [Administración AVBA], se pueda visualizar cómo queda el perfil del guardia, cómo queda
   el perfil del encargado de planta, y así con todos los perfiles que existen, para tener una idea cada que hagamos una
   modificación, desde ese mismo perfil poder acceder a todos».

   Administración AVBA (ADMIN, con su sesión; no con la llave de subida) elige en perfiles.html una cuenta activa de cualquier
   perfil, o la cuenta de EJEMPLO de un perfil («rol:ACCESOS»: para ver un perfil que todavía no tiene cuentas), y las páginas se
   abren como las ve esa cuenta (js/vista-previa.js). Cada consulta lleva «como» (en el encabezado X-Vista-Previa o en los datos)
   y el enrutador responde como esa cuenta, con las mismas reglas de su perfil (también lo que su perfil le rechaza). SÓLO
   CONSULTAS (ACCIONES; los reportes sólo se generan): nada se registra, se marca ni se cambia, y no se da su llave de subida.

   En las demás plantas (ATC) no existe: «como» sigue siendo la vista previa del control de asistencia (Asistencia::vistaPrevia),
   como siempre.
   ══════════════════════════════════════════════════════════════ */

class VistaPrevia {
    /** Lo que se puede consultar como otra cuenta: lo que piden las páginas de cada perfil para enseñarse (y sus reportes). */
    public const ACCIONES = [
        'SESION', 'ACCESOS_TARJETA_REGLAS', 'ACCESOS_MI_PUNTO',
        'LISTAR_ACCESOS', 'LISTAR_ACCESOS_LUGARES', 'ACCESOS_COPIA', 'ACCESOS_EXISTEN', 'ACCESOS_EN_PLANTA', 'ACCESOS_ALERTAS_16H',
        'ACCESOS_PERSONA', 'ACCESOS_FOTOS_SERVIDOR', 'ACCESOS_PDF', 'ACCESOS_PDF_DATOS',
        'PERSONA_EN_LINEA', 'CURSOS_PERSONA',                // la consulta en línea de una persona (cuidado 25)
        'DOCOF_BUSCAR',                                      // (TMZ) de quién es un documento oficial (ligarlo o quitarlo, no: cuidado 53)
        'PADRON_CAJA', 'CURSOS_CAJA', 'PADRON_LISTAR', 'PADRON_FICHA', 'PADRON_FALTANTES', 'PADRON_EXCEL', 'VETOS_LISTAR',
        'DRIVE_ESTADO', 'SP_ENLACE', 'QR_ETIQUETAS', 'PADRON_CARGAS',
        'PADRON_IMPORTAR',                                   // sólo la revisión (como() rechaza aplicar y la copia de Drive): nada se guarda
        'PERMISOS_PERSONA',                                  // el auxiliar (CDU) y la cuenta de permisos de dispositivos buscan a quién darle un permiso
        'PERMISOS_IMPORTAR',                                 // «Cargar permisos»: también sólo la revisión (como() rechaza aplicar)
        'MEDICO_REGLAS', 'MEDICO_EXISTEN', 'MEDICO_LISTAR', 'MEDICO_PERSONA', 'MEDICO_TABLERO', 'MEDICO_EXCEL', 'MEDICO_PDF',
        'MED_REPORTES',                                      // los reportes del turno del servicio médico: sólo verlos (mandarlos, no)
        'IND_REPORTES',                                      // los reportes de las inducciones: también, sólo verlos (cuidado 49)
        'DOC_MIO', 'DOC_COLA', 'DOC_EMPRESAS', 'DOC_EMPRESA', 'DOC_PERSONA', 'DOC_TIPOS', 'DOC_MEDICOS',   // (LAL, cuidado 67: los médicos, sin ningún documento)
                                                             // (TMZ) el control documental: sólo verlo (cuidado 51)
        'BASE_EMPRESAS',                                     // (TMZ) la base de personal por empresa: sólo verla (cuidado 54)
        'DOC_INVITACIONES', 'DOC_QR',                                                      // (TMZ) las invitaciones a las empresas (sólo la lista) y el QR de una persona
        'ASIS_INICIO', 'ASIS_LISTA', 'ASIS_TURNOS', 'ASIS_SEMANA', 'ASIS_SEMANA_EXCEL', 'ASIS_PLANTAS', 'ASIS_COLABORADORES',
        'ASIS_CREDENCIALES', 'ASIS_CUENTAS', 'ASIS_PLANTILLA',  // la plantilla de la semana sólo se genera (cargarla, no)
        'REG_ENLACE', 'REG_LISTAR', 'REG_VER',              // (CDU) los registros del personal de AVBA por enlace: sólo verlos
        'ASIS_PAGOS', 'ASIS_PAGOS_EXCEL', 'ASIS_CUENTA_PAGO', // los pagos de nómina: sólo verlos, su reporte y sus datos de pago (registrar o quitar un pago, no)
        'CARNETS_AVBA',                                      // (CDU) los carnets del personal de AVBA: sólo se arman para imprimir
        'CARNETS_INGRESO',                                   // (CDU) los carnets de ingreso: también, sólo se arman para imprimir
        'CARNETS_PDF',                                       // …y su PDF (mandarlo por correo, no)
        'CORREO_DESTINOS', 'INC_CORREO_ESTADO',              // los correos del cliente y qué incidencias ya se mandaron: sólo verlos
        'TABLERO', 'TABLERO_EXCEL', 'TABLERO_PDF', 'TABLERO_INC_PDF',
    ];

    /** Los perfiles que se pueden ver, en este orden, y qué ve cada uno (perfiles.html). Administración AVBA no: es quien mira. */
    public const PERFILES = [
        'ACCESOS'    => 'Registra entradas y salidas con el QR de la credencial, incidencias, observaciones y credenciales temporales; da permisos (también de celular); autoriza o niega la entrada de una persona; ve la lista del turno y busca personas (y les cambia la fotografía).',
        'PLANTA'     => 'Su menú: el tablero, el control de accesos (registros, En planta, dar salida, vetos y los permisos de celular), Personal y permisos, los carnets de ingreso y los reportes del servicio médico y de las inducciones; donde está el control documental (TMZ), las empresas con su personal y sus documentos, y sus invitaciones.',
        'CLIENTE'    => 'Sólo el tablero (accesos y servicio médico), con sus gráficas, Excel y PDF.',
        'AVBA'       => 'El tablero de entradas y salidas sólo con la gente de AVBA: días y horas de cada quien.',
        'MEDICO'     => 'La toma de tensión arterial (escanear o escribir el ID, apto o no apto) y, al terminar su turno, el reporte: cuántas TA tomó y la foto de sus hojas.',
        'ASISTENCIA' => 'El pase de lista de sus plantas: asistió o no asistió, hoy o ayer.',
        'NOMINA'     => 'La administración de la asistencia: llegadas por turno, la semana con su Excel, colaboradores (y los registros del personal de AVBA por enlace), plantas y cuentas.',
        'SUPERVISOR' => 'Escanear el QR del carnet y ver los cursos DC-3 vigentes de la persona, y levantarle incidencias (mal uso del EPP, trabajo mal ejecutado…).',
        'AUXILIAR'   => 'Sólo sube el Excel de la base del personal (SharePoint y «Cargar Excel» con su revisión), imprime los carnets de ingreso y da permisos de dispositivos electrónicos (celular, computadora o tablet, radio…); no ve la lista del personal, la caseta ni el tablero. En la revisión sí ve nombres, empresas y el color en la caseta de quien cambia, no se carga o ya no viene.',
        'DISPOSITIVOS' => 'Sólo busca a una persona por su carnet o su nombre y le da o le quita permisos de dispositivos electrónicos (celular, computadora o tablet, radio u otro); nada más: ni la caseta, ni la lista del personal, ni el tablero.',
        'INDUCCION'  => 'El reporte de las inducciones: de un día, cuántas personas tomaron la inducción y la foto de las listas (sin internet se guarda en el teléfono y se manda solo); nada más.',
        'REVISOR'    => 'La revisión documental de AVBA: la fila de documentos por revisar (aprobar, observar o rechazar con su motivo; a la empresa le llega el aviso por correo) y las empresas con su personal.',
        'PROVEEDOR'  => 'El portal de una empresa: los documentos de la empresa y de su personal (qué falta, qué está en revisión, qué se observó), registrar a su gente y subir cada documento con foto o PDF; nada más.',
        'MEDICOQUANTUM' => 'El servicio médico de Quantum: la fila de documentos médicos por validar (certificado médico, antidoping) y los que ya validó. Aquí se ve su pantalla sin ningún documento: sólo los abre ese perfil.',
    ];

    /** ¿Esta planta tiene la vista previa de los perfiles? (regla vistaPerfiles de su archivo: CDU) */
    public static function disponible(): bool { return class_exists('Planta') && Planta::vistaPerfiles(); }

    /** ¿Esta sesión puede ver el sistema como otra cuenta? Administración AVBA, con su propia sesión, en la planta que lo tiene. */
    public static function puede(array $usr): bool {
        return self::disponible() && ($usr['rol'] ?? '') === 'ADMIN' && empty($usr['por_llave']) && empty($usr['vista_previa']);
    }

    /** Los perfiles de esta planta que se pueden ver (el supervisor, sólo donde existe: Auth::perfilDisponible). */
    public static function roles(): array {
        return array_values(array_filter(array_keys(self::PERFILES), fn($r) => Auth::perfilDisponible($r)));
    }

    /**
     * La cuenta como la usa el enrutador desde aquí: una activa de esta planta (su id) o la de ejemplo de un perfil
     * («rol:ACCESOS»). Con el token de quien mira (sus enlaces de descarga siguen sirviendo) y sin llave de subida.
     * @return array ['usr' => la cuenta] o ['error' => '…']
     */
    public static function como(PDO $pdo, array $usr, string $como, string $accion, array $datos = []): array {
        if (!in_array($accion, self::ACCIONES, true)) return ['error' => 'Vista previa: aquí sólo se ve cómo lo ve esa cuenta; no se registra ni se cambia nada.'];
        // «Cargar Excel»: la revisión no escribe nada (el candado de los IDs sólo se toma al aplicar); cargar a la base, no
        if ($accion === 'PADRON_IMPORTAR' && (($datos['modo'] ?? 'revisar') !== 'revisar' || !empty($datos['copia_drive']) || !empty($datos['solo_seguro'])))
            return ['error' => 'Vista previa: aquí sólo se ve cómo lo ve esa cuenta; no se registra ni se cambia nada.'];
        // «Cargar permisos» (la lista de Excel): la revisión no escribe nada; guardarlos, no
        if ($accion === 'PERMISOS_IMPORTAR' && ($datos['modo'] ?? 'revisar') !== 'revisar')
            return ['error' => 'Vista previa: aquí sólo se ve cómo lo ve esa cuenta; no se registra ni se cambia nada.'];
        $extra = ['token' => (string)($usr['token'] ?? ''), 'vista_previa' => (string)($usr['usuario'] ?? '')];
        $como = trim($como);
        if (preg_match('/^rol:([A-Za-z]+)$/', $como, $m)) {
            $rol = strtoupper($m[1]);
            if (!in_array($rol, self::roles(), true)) return ['error' => 'El perfil «' . (Auth::NOMBRES_ROL[$rol] ?? $rol) . '» no existe en la planta ' . Planta::nombre() . '.'];
            return ['usr' => self::ejemplo($rol) + $extra];
        }
        $id = ctype_digit($como) ? (int)$como : 0;
        $f = $id > 0 ? self::cuenta($pdo, $id) : null;
        if (!$f) return ['error' => 'Esa cuenta no existe o está desactivada.'];
        if (!in_array($f['rol'], self::roles(), true)) return ['error' => 'Esa cuenta es de Administración AVBA: así la ves tú.'];
        return ['usr' => $f + $extra];
    }

    /** La cuenta de ejemplo de un perfil: sin nombre de nadie; el guardia, con el turno del reloj. */
    private static function ejemplo(string $rol): array {
        $turno = $rol === 'ACCESOS' ? ControlAccesos::turnoReloj(date('Y-m-d H:i:s', ControlAccesos::ahora()))[1] : null;
        return ['id' => 0, 'usuario' => 'ejemplo', 'rol' => $rol, 'nombre' => 'CUENTA DE EJEMPLO', 'turno' => $turno, 'modo' => null, 'ejemplo' => true];
    }

    /** Una cuenta activa (como la da validarToken: con su turno y su modo, si la base ya tiene esas columnas). */
    private static function cuenta(PDO $pdo, int $id): ?array {
        foreach (['turno, modo', 'turno, NULL AS modo', 'NULL AS turno, NULL AS modo'] as $cols) {
            try {
                $st = $pdo->prepare("SELECT id, usuario, rol, nombre, $cols FROM usuarios WHERE id = ? AND activo = 1");
                $st->execute([$id]);
                $f = $st->fetch(PDO::FETCH_ASSOC);
                if (!$f) return null;
                $f['id'] = (int)$f['id'];
                return $f;
            } catch (\Throwable $e) {
                // una base vieja sin la columna: se intenta sin ella
            }
        }
        return null;
    }

    /** Lo que enseña perfiles.html: cada perfil de esta planta, qué ve y sus cuentas activas (si no tiene, la de ejemplo). */
    public static function lista(PDO $pdo): array {
        $roles = self::roles();
        $porRol = array_fill_keys($roles, []);
        $filas = [];
        foreach (['turno, modo', 'NULL AS turno, NULL AS modo'] as $cols) {
            try {
                $filas = $pdo->query("SELECT id, usuario, rol, nombre, $cols FROM usuarios WHERE activo = 1 ORDER BY nombre, usuario")->fetchAll(PDO::FETCH_ASSOC);
                break;
            } catch (\Throwable $e) {
                $filas = [];
            }
        }
        foreach ($filas as $f) {
            $rol = (string)$f['rol'];
            if (!isset($porRol[$rol])) continue;
            $turno = $rol === 'ACCESOS' ? strtoupper((string)($f['turno'] ?? '')) : '';
            $porRol[$rol][] = ['id' => (int)$f['id'], 'usuario' => (string)$f['usuario'], 'nombre' => (string)$f['nombre'],
                               'detalle' => $turno === 'D' ? 'Turno de día' : ($turno === 'N' ? 'Turno de noche' : '')];
        }
        return ['status' => 'success', 'planta' => Planta::nombre(), 'acciones' => self::ACCIONES,
                'perfiles' => array_map(fn($r) => ['rol' => $r, 'nombre' => Auth::NOMBRES_ROL[$r] ?? $r, 've' => self::PERFILES[$r], 'cuentas' => $porRol[$r]], $roles)];
    }
}
