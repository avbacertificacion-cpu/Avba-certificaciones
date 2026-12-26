<?php
/**
 * AVBA Certificaciones — Módulo Personal / Cursos
 *
 * Gestión de participantes en cursos de capacitación.
 * Emisión de documentos: DC-3, Diplomas, Certificados.
 * Catálogos: cursos y ocupaciones específicas (gestionados por Calidad).
 */

if (file_exists(__DIR__ . '/../vendor/autoload.php')) {
    require_once __DIR__ . '/../vendor/autoload.php';
}

use Dompdf\Dompdf;
use Dompdf\Options;
use PHPMailer\PHPMailer\PHPMailer;

class Personal {
    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    // ══════════════════════════════════════════════════════
    //  PARTICIPANTES
    // ══════════════════════════════════════════════════════

    /** Tipos de documento que llegan al portal del cliente. */
    private const DOCS_PORTAL = ['DC3', 'DIPLOMA', 'CERTIFICADO'];

    /**
     * Publicación por documento.
     *
     * El valor por omisión es 1 a propósito: todo lo que ya se emitió está
     * publicado hoy, y agregar la columna no debe esconderle documentos a
     * ningún cliente de un día para otro.
     */
    /**
     * participantes_documentos.tipo_doc nació como ENUM('DC3','DIPLOMA',
     * 'CERTIFICADO'), pero el sistema también genera y sube la credencial: el
     * INSERT con 'CREDENCIAL' tronaba con error 500 (en modo estricto) y la
     * credencial no se podía generar ni reemplazar. Se agrega el valor que
     * falta conservando los que ya tiene, igual que Auth::ensureRolAdministrativo.
     * El portal sigue sin mostrarla (DOCS_PORTAL no la incluye).
     */
    private function ensureTipoDocCredencial(): void {
        static $hecho = false;
        if ($hecho) return;
        $hecho = true;
        try {
            $col  = $this->pdo->query("SHOW COLUMNS FROM participantes_documentos LIKE 'tipo_doc'")->fetch(PDO::FETCH_ASSOC);
            $tipo = (string)($col['Type'] ?? '');
            if (stripos($tipo, 'enum(') !== 0) return;          // no es ENUM: cabe cualquier tipo
            preg_match_all("/'([^']*)'/", $tipo, $m);
            $valores = $m[1] ?? [];
            if (!$valores) return;
            if (!in_array('CREDENCIAL', $valores, true)) {
                $lista = implode(',', array_map(fn($v) => $this->pdo->quote($v), array_merge($valores, ['CREDENCIAL'])));
                $nulo  = (($col['Null'] ?? 'NO') === 'YES') ? 'NULL' : 'NOT NULL';
                $def   = isset($col['Default']) && $col['Default'] !== null ? ' DEFAULT ' . $this->pdo->quote((string)$col['Default']) : '';
                $this->pdo->exec("ALTER TABLE participantes_documentos MODIFY `tipo_doc` ENUM($lista) $nulo$def");
            }
            /*
             * En producción (sql_mode no estricto) el INSERT con 'CREDENCIAL'
             * no tronaba: guardaba '' (el valor vacío del ENUM) con un aviso.
             * Esas credenciales siguen ahí con tipo '' y ni esta pantalla ni
             * el portal las reconocen. Se reparan por el nombre del archivo,
             * que sólo las credenciales tienen: CRED_AVBA_… (htmlToPdfMpdf),
             * CREDENCIAL_… (htmlAPdf) y CREDENCIAL_MANUAL_… (la subida a mano).
             * Se puede repetir sin daño: si no hay filas con '', no cambia nada.
             */
            $this->pdo->exec(
                "UPDATE participantes_documentos SET tipo_doc = 'CREDENCIAL'
                  WHERE tipo_doc = '' AND (url LIKE '%/CRED\\_%' OR url LIKE '%/CREDENCIAL\\_%')"
            );
        } catch (\Throwable $e) {
            error_log('[Personal] ensureTipoDocCredencial: ' . $e->getMessage());
        }
    }

    private function ensurePublicadoDoc(): void {
        static $lista = false;
        if ($lista) return;

        /*
         * Se pregunta antes de agregar, en vez de confiar en IF NOT EXISTS:
         * esa forma es de MariaDB y MySQL 8 la rechaza. Y esta columna no es
         * opcional —el listado de participantes la consulta—, así que si no se
         * creara, la pantalla entera de Certificaciones dejaría de cargar.
         */
        try {
            $q = $this->pdo->prepare(
                "SELECT COUNT(*) FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = 'participantes_documentos'
                    AND COLUMN_NAME = 'publicado'"
            );
            $q->execute();
            if ((int)$q->fetchColumn() === 0) {
                $this->pdo->exec(
                    "ALTER TABLE participantes_documentos
                     ADD COLUMN publicado TINYINT NOT NULL DEFAULT 1"
                );
            }
            $lista = true;
        } catch (\Throwable $e) {
            // Último recurso, por si information_schema no está disponible.
            try {
                $this->pdo->exec(
                    "ALTER TABLE participantes_documentos
                     ADD COLUMN publicado TINYINT NOT NULL DEFAULT 1"
                );
                $lista = true;
            } catch (\Throwable $e2) {
                error_log('[Personal] ensurePublicadoDoc: ' . $e2->getMessage());
            }
        }
    }

    /**
     * Publica o despublica UN documento de un participante en el portal.
     *
     * Se actúa sobre todas las filas de ese tipo, no sobre una: un documento
     * regenerado deja varias, y si sólo se tocara la última el portal podría
     * seguir mostrando una versión vieja que se quiso esconder.
     *
     * Esto NO borra nada. El documento sigue emitido, con su folio y su QR, y
     * la validación pública lo sigue reconociendo: lo único que cambia es si
     * el cliente lo ve en su portal.
     */
    public function publicarDocPersonal(array $p, string $usuario): array {
        $id   = (int)($p['id'] ?? 0);
        $tipo = strtoupper(trim((string)($p['tipo'] ?? '')));
        $pub  = !empty($p['publicado']) ? 1 : 0;

        if ($id <= 0) return ['status' => 'error', 'message' => 'Participante no válido.'];
        if (!in_array($tipo, self::DOCS_PORTAL, true)) {
            return ['status' => 'error', 'message' => 'Ese documento no se publica en el portal.'];
        }
        $this->ensurePublicadoDoc();

        try {
            $chk = $this->pdo->prepare(
                "SELECT nombre_completo FROM participantes_cursos WHERE id = ?"
            );
            $chk->execute([$id]);
            $nombre = $chk->fetchColumn();
            if ($nombre === false) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

            $st = $this->pdo->prepare(
                "UPDATE participantes_documentos SET publicado = ?
                  WHERE participante_id = ? AND tipo_doc = ?"
            );
            $st->execute([$pub, $id, $tipo]);
            if ($st->rowCount() === 0) {
                return ['status' => 'error',
                    'message' => 'Ese participante todavía no tiene ese documento emitido.'];
            }
        } catch (\Throwable $e) {
            error_log('[Personal] publicarDocPersonal: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo cambiar la publicación.'];
        }

        error_log(sprintf('[Portal] %s %s el %s de %s (id %d)',
            $usuario, $pub ? 'publicó' : 'despublicó', $tipo, $nombre, $id));

        $etiqueta = ['DC3' => 'DC-3', 'DIPLOMA' => 'Diploma', 'CERTIFICADO' => 'Certificado'][$tipo];
        return ['status' => 'success', 'publicado' => $pub,
            'message' => $pub
                ? "El $etiqueta vuelve a verse en el portal del cliente."
                : "El $etiqueta ya no se ve en el portal del cliente. El documento sigue emitido y su QR sigue validando."];
    }

    /**
     * Emite los documentos de un participante y los deja en el portal del
     * cliente, SIN enviar correo.

     * Maquinaria, accesorios y arneses ya tenían este camino ("Habilitar en
     * portal", "Publicar en el portal", "Solo publicar en portal"); personal
     * no: la única forma de emitir era mandando correo, y los interruptores de
     * publicación sólo aparecían cuando el documento ya existía.
     *
     * Va de uno en uno —cada participante son tres PDF— y la pantalla recorre
     * la sesión con avance, para no topar con el tiempo límite del servidor.
     *
     * Si el participante viene de Calidad (APROBADO_CALIDAD) los documentos se
     * generan de nuevo: pudo haber cambiado algo, como la fecha del curso. Si
     * ya estaba EMITIDO, se publica lo que ya tenía, sin regenerarlo. Un PDF
     * subido a mano siempre manda.
     */
    public function publicarPortalPersonal(int $id, string $usuario): array {
        if ($id <= 0) return ['status' => 'error', 'message' => 'Participante no válido.'];
        $this->ensureEstatusColumn();
        $this->ensurePublicadoDoc();

        $st = $this->pdo->prepare("SELECT nombre_completo, estatus FROM participantes_cursos WHERE id = ?");
        $st->execute([$id]);
        $p = $st->fetch(PDO::FETCH_ASSOC);
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];
        $estatus = (string)($p['estatus'] ?? '');
        if (!in_array($estatus, ['APROBADO_CALIDAD', 'EMITIDO'], true)) {
            return ['status' => 'error', 'message' => 'Sólo se publica lo que Calidad ya aprobó.'];
        }

        $hay = $this->pdo->prepare(
            "SELECT COUNT(*) FROM participantes_documentos WHERE participante_id = ? AND tipo_doc = ?");
        $faltan = [];
        foreach (array_map('strtolower', self::DOCS_PORTAL) as $tipo) {
            if ($this->docManualPersonal($id, $tipo) !== '') continue;   // el manual ya tiene su renglón
            $hay->execute([$id, strtoupper($tipo)]);
            $existe = (int)$hay->fetchColumn() > 0;
            // Ya emitido: se publica lo que tenía, salvo que el registro haya
            // cambiado desde que se generó; publicar ese PDF sería dejarle al
            // cliente datos que ya no son.
            if ($estatus === 'EMITIDO' && $existe
                && !(class_exists('Huella') && Huella::vigenteAlDia($this->pdo, 'personal', $id, strtoupper($tipo)) === false)) continue;
            $gen = $this->generarDocumento($id, $tipo, $usuario);
            if (($gen['status'] ?? '') !== 'success') $faltan[] = strtoupper($tipo);
        }
        if (count($faltan) === count(self::DOCS_PORTAL)) {
            return ['status' => 'error', 'message' => 'No se pudo generar ningún documento de ' . $p['nombre_completo'] . '.'];
        }

        $in = implode(',', array_fill(0, count(self::DOCS_PORTAL), '?'));
        $this->pdo->prepare("UPDATE participantes_documentos SET publicado = 1
                              WHERE participante_id = ? AND tipo_doc IN ($in)")
                  ->execute(array_merge([$id], self::DOCS_PORTAL));
        $this->pdo->prepare("UPDATE participantes_cursos SET estatus = 'EMITIDO', publicado = 1 WHERE id = ?")
                  ->execute([$id]);

        error_log(sprintf('[Portal] %s publicó sin correo los documentos de %s (id %d)%s',
            $usuario, $p['nombre_completo'], $id, $faltan ? '; faltaron ' . implode(', ', $faltan) : ''));

        $msg = 'Documentos de ' . $p['nombre_completo'] . ' disponibles en el portal del cliente.';
        if ($faltan) $msg .= ' No se pudo generar: ' . implode(', ', $faltan) . '.';
        return ['status' => 'success', 'message' => $msg, 'faltan' => $faltan];
    }

    public function listarParticipantes(array $filtros = []): array {
        // Garantizar columnas de workflow y datos antes de consultarlas
        $this->ensureEstatusColumn();
        $this->ensureParticipanteColumns();
        try { $this->pdo->exec("ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS control VARCHAR(30) NULL"); } catch (\Throwable $e) {}
        $this->ensurePublicadoDoc();
        try { $this->pdo->exec("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS correo_contacto VARCHAR(200) DEFAULT NULL"); } catch (\Throwable $e) {}

        $where  = ['1=1'];
        $params = [];

        // Las capacitaciones del personal de AVBA nacen como BORRADOR
        // (AvbaAdmin::guardarCapacitacion) y sólo son de Administrativo hasta
        // que las envía a Calidad (pasan a PENDIENTE). Antes salían aquí, en la
        // lista de Calidad y en «Mis cursos» del instructor, como algo que no se
        // podía revisar. Con COALESCE un estatus NULL no saca la fila por
        // error, y la condición sólo se pone si la columna existe: nombrar una
        // que falta rompería la consulta entera.
        if (columnaExiste($this->pdo, 'participantes_cursos', 'avba_personal_id')) {
            $where[] = "(p.avba_personal_id IS NULL OR COALESCE(p.estatus, '') <> 'BORRADOR')";
        }

        if (!empty($filtros['curso_id'])) {
            $where[]  = 'p.curso_id = ?';
            $params[] = (int)$filtros['curso_id'];
        }
        if (!empty($filtros['buscar'])) {
            $where[]  = '(p.nombre_completo LIKE ? OR p.curp LIKE ?)';
            $params[] = '%' . $filtros['buscar'] . '%';
            $params[] = '%' . $filtros['buscar'] . '%';
        }
        if (!empty($filtros['estatus'])) {
            if ($filtros['estatus'] === 'APROBADO_CALIDAD') {
                $where[]  = "p.estatus IN ('APROBADO_CALIDAD','EMITIDO')";
            } else {
                $where[]  = 'p.estatus = ?';
                $params[] = $filtros['estatus'];
            }
        }
        if (!empty($filtros['inspector'])) {
            $where[]  = 'p.usuario_registro = ?';
            $params[] = $filtros['inspector'];
        }

        $sql = "SELECT p.id, p.nombre_completo, p.curp, p.puesto,
                       p.telefono, p.correo, p.capacidad, p.capacidad_na,
                       p.control, p.estatus, p.fecha_curso,
                       p.curso_id,
                       c.nombre AS curso_nombre, c.duracion_horas,
                       o.nombre AS ocupacion_nombre,
                       p.foto_documentacion_url, p.foto_persona_url,
                       p.empresa_nombre, p.empresa_rfc,
                       p.empresa_representante, p.empresa_direccion,
                       p.fecha_registro,
                       p.usuario_registro,
                       COALESCE(ui.nombre, p.usuario_registro, '') AS instructor_nombre,
                       COALESCE((SELECT cl.correo_contacto FROM clientes cl WHERE cl.nombre_cliente = p.empresa_nombre COLLATE utf8mb4_general_ci AND cl.correo_contacto IS NOT NULL AND cl.correo_contacto <> '' LIMIT 1),'') AS empresa_correo,
                       -- Qué documentos tiene y cuáles están publicados en el
                       -- portal. NULL significa que ese documento no existe aún,
                       -- que no es lo mismo que existir y estar despublicado.
                       (SELECT MAX(d.publicado) FROM participantes_documentos d
                         WHERE d.participante_id = p.id AND d.tipo_doc = 'DC3')         AS pub_dc3,
                       (SELECT MAX(d.publicado) FROM participantes_documentos d
                         WHERE d.participante_id = p.id AND d.tipo_doc = 'DIPLOMA')     AS pub_diploma,
                       (SELECT MAX(d.publicado) FROM participantes_documentos d
                         WHERE d.participante_id = p.id AND d.tipo_doc = 'CERTIFICADO') AS pub_certificado
                FROM participantes_cursos p
                LEFT JOIN cursos c ON c.id = p.curso_id
                LEFT JOIN ocupaciones_especificas o ON o.id = p.ocupacion_id
                LEFT JOIN usuarios ui ON ui.usuario COLLATE utf8mb4_general_ci = p.usuario_registro
                WHERE " . implode(' AND ', $where) . "
                ORDER BY p.fecha_registro DESC";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        // Sólo responde a pantallas (LISTAR_PARTICIPANTES, GET_MIS_CURSOS): las
        // fotos de carpetas protegidas salen con su enlace de descarga.
        return protegerUrlsArchivos($this->pdo, $stmt->fetchAll(), ['foto_documentacion_url', 'foto_persona_url']);
    }

    public function obtenerParticipante(int $id): ?array {
        $this->ensureMigration013Columns();
        $this->ensureTextoCertificadoColumn();
        // Nombrar una columna que no exista rompe la consulta entera y deja sin
        // abrir el detalle del participante, así que el respaldo propio sólo se
        // pide cuando la columna ya está.
        $repTrab = columnaExiste($this->pdo, 'participantes_cursos', 'empresa_rep_trabajadores')
            ? "COALESCE(cl.representante_trabajadores COLLATE utf8mb4_general_ci, p.empresa_rep_trabajadores)"
            : "cl.representante_trabajadores";
        $stmt = $this->pdo->prepare(
            "SELECT p.*,
                    c.nombre AS curso_nombre, c.duracion_horas, c.area_tematica,
                    COALESCE(c.texto_certificado,'') AS texto_certificado,
                    o.nombre AS ocupacion_nombre,
                    u.nombre AS instructor_nombre,
                    u.registro_stps AS instructor_stps,
                    u.firma_imagen AS instructor_firma_imagen,
                    cl.id AS cliente_id,
                    cl.logo AS empresa_logo_b64,
                    COALESCE(
                        cl.representante COLLATE utf8mb4_general_ci,
                        p.empresa_representante
                    ) AS empresa_representante,
                    {$repTrab} AS empresa_rep_trabajadores,
                    /* El DC-3 lleva impresos RFC y domicilio de la empresa.
                       Se caía a lo que el participante trajera capturado, que
                       al registrarlo desde inspector queda vacío: ahora se
                       toman del catálogo de empresas cuando ahí estén, igual
                       que ya se hacía con los representantes. NULLIF para que
                       una celda vacía no gane a lo capturado a mano. */
                    COALESCE(
                        NULLIF(cl.rfc COLLATE utf8mb4_general_ci, ''),
                        p.empresa_rfc
                    ) AS empresa_rfc,
                    COALESCE(
                        NULLIF(cl.direccion COLLATE utf8mb4_general_ci, ''),
                        p.empresa_direccion
                    ) AS empresa_direccion
             FROM participantes_cursos p
             LEFT JOIN cursos c ON c.id = p.curso_id
             LEFT JOIN ocupaciones_especificas o ON o.id = p.ocupacion_id
             LEFT JOIN usuarios u ON u.usuario COLLATE utf8mb4_general_ci = p.usuario_registro
             LEFT JOIN clientes cl ON UPPER(TRIM(cl.nombre_cliente COLLATE utf8mb4_general_ci)) = UPPER(TRIM(p.empresa_nombre))
             WHERE p.id = ?"
        );
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) return null;

        // Registros que no capturó un usuario (auto-registro 'PARTICIPANTE' o
        // aprobados por examen 'EXAMEN', de antes de que se guardara ahí al
        // instructor): su instructor es el de la sesión de acceso a la que
        // están ligados. Sin esto su DC-3 salía con otro agente capacitador y
        // otra firma que el resto del mismo grupo.
        if (empty($row['instructor_nombre'])) {
            try {
                $si = $this->pdo->prepare(
                    "SELECT u.nombre, u.registro_stps, u.firma_imagen
                       FROM sesion_acceso_participantes sp
                       JOIN curso_sesiones_acceso a ON a.id = sp.sesion_acceso_id
                       JOIN usuarios u ON u.id = a.inspector_id
                      WHERE sp.participante_id = ?
                      ORDER BY sp.sesion_acceso_id DESC LIMIT 1"
                );
                $si->execute([$id]);
                if ($ins = $si->fetch(PDO::FETCH_ASSOC)) {
                    $row['instructor_nombre']       = $ins['nombre'];
                    $row['instructor_stps']         = $ins['registro_stps'];
                    $row['instructor_firma_imagen'] = $ins['firma_imagen'];
                }
            } catch (\Throwable $e) { /* sin sesiones de acceso: se queda como estaba */ }
        }

        // Lo que se imprime en DC-3, diploma, certificado y credencial va en
        // texto estándar —mayúsculas, sin acentos ni símbolos— aunque se haya
        // capturado o guardado de otra forma. Los catálogos (curso, ocupación)
        // no se tocan en la base; sólo como salen aquí.
        foreach (['nombre_completo', 'puesto', 'capacidad', 'empresa_nombre', 'empresa_representante',
                  'empresa_rep_trabajadores', 'instructor_nombre', 'curso_nombre', 'ocupacion_nombre',
                  'area_tematica'] as $c) {
            if (isset($row[$c]) && is_string($row[$c])) $row[$c] = textoEstandar($row[$c]);
        }
        if (!empty($row['empresa_direccion'])) $row['empresa_direccion'] = direccionImprimible($row['empresa_direccion']);

        // Documentos generados. Antes se reparan las credenciales viejas que
        // quedaron con tipo '' (ver ensureTipoDocCredencial).
        $this->ensureTipoDocCredencial();
        $stmt2 = $this->pdo->prepare(
            "SELECT tipo_doc, url, DATE_FORMAT(fecha_generacion,'%d/%m/%Y') AS fecha
             FROM participantes_documentos WHERE participante_id = ? ORDER BY fecha_generacion DESC"
        );
        $stmt2->execute([$id]);
        $row['documentos'] = $stmt2->fetchAll();

        // Verificación de identidad con IA (semáforo para Calidad), si ya se corrió
        $row['verificacion_ia'] = null;
        try {
            $stmtV = $this->pdo->prepare(
                "SELECT resultado, nombre_doc, curp_doc, detalle,
                        DATE_FORMAT(created_at,'%d/%m/%Y %H:%i') AS fecha
                 FROM participantes_verificacion WHERE participante_id = ?"
            );
            $stmtV->execute([$id]);
            $row['verificacion_ia'] = $stmtV->fetch() ?: null;
        } catch (\Throwable $e) { /* la tabla se crea al primer uso del módulo */ }

        // Ocupaciones específicas de la empresa (para DC-3)
        $row['ocupaciones_empresa'] = [];
        if (!empty($row['cliente_id'])) {
            $this->ensureClientesOcupacionesTable();
            $stmtOcup = $this->pdo->prepare(
                "SELECT oe.nombre FROM clientes_ocupaciones co
                 JOIN ocupaciones_especificas oe ON oe.id = co.ocupacion_id
                 WHERE co.cliente_id = ? ORDER BY co.orden"
            );
            $stmtOcup->execute([$row['cliente_id']]);
            $row['ocupaciones_empresa'] = array_column($stmtOcup->fetchAll(), 'nombre');
        }

        return $row;
    }

    /**
     * Los datos que imprimen DC-3, diploma, certificado y credencial, de varios
     * participantes en una sola consulta. Es con lo que el control de
     * documentos (Huella) compara lo emitido contra lo de hoy, así que toma los
     * datos de la misma manera que obtenerParticipante: representantes y RFC
     * del catálogo de empresas cuando ahí estén. Si cambia aquella consulta,
     * hay que cambiar ésta.
     *
     * @return array [id => fila]
     */
    public function datosHuella(array $ids): array {
        $ids = array_values(array_filter(array_map('intval', $ids)));
        if (!$ids) return [];
        static $listo = false;
        if (!$listo) { $this->ensureMigration013Columns(); $listo = true; }

        $repTrab = columnaExiste($this->pdo, 'participantes_cursos', 'empresa_rep_trabajadores')
            ? "COALESCE(cl.representante_trabajadores COLLATE utf8mb4_general_ci, p.empresa_rep_trabajadores)"
            : "cl.representante_trabajadores";
        $in = implode(',', array_fill(0, count($ids), '?'));
        $st = $this->pdo->prepare(
            "SELECT p.id, p.nombre_completo, p.curp, p.puesto, p.capacidad, p.capacidad_na,
                    p.control, p.qr_codigo, p.fecha_curso, p.empresa_nombre,
                    c.nombre AS curso_nombre, c.duracion_horas, c.area_tematica,
                    o.nombre AS ocupacion_nombre,
                    u.nombre AS instructor_nombre,
                    u.registro_stps AS instructor_stps,
                    COALESCE(cl.representante COLLATE utf8mb4_general_ci, p.empresa_representante) AS empresa_representante,
                    {$repTrab} AS empresa_rep_trabajadores,
                    COALESCE(NULLIF(cl.rfc COLLATE utf8mb4_general_ci, ''), p.empresa_rfc) AS empresa_rfc
             FROM participantes_cursos p
             LEFT JOIN cursos c ON c.id = p.curso_id
             LEFT JOIN ocupaciones_especificas o ON o.id = p.ocupacion_id
             LEFT JOIN usuarios u ON u.usuario COLLATE utf8mb4_general_ci = p.usuario_registro
             LEFT JOIN clientes cl ON UPPER(TRIM(cl.nombre_cliente COLLATE utf8mb4_general_ci)) = UPPER(TRIM(p.empresa_nombre))
             WHERE p.id IN ($in)"
        );
        $st->execute($ids);
        $out = [];
        // Con dos empresas del mismo nombre en el catálogo, la primera; igual
        // que obtenerParticipante, que se queda con el primer renglón.
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) $out[(int)$r['id']] ??= $r;

        // El mismo respaldo de instructor que obtenerParticipante: sin usuario
        // que lo registrara (auto-registro o examen de antes de guardar ahí al
        // instructor), el que se imprime es el de su sesión de acceso más
        // reciente. Sin esto la huella guardaba el instructor vacío mientras el
        // PDF llevaba el de la sesión, y si después cambiaba el instructor de
        // la sesión el documento emitido no se marcaba como desactualizado.
        $sinInstructor = array_keys(array_filter($out, fn($r) => empty($r['instructor_nombre'])));
        if ($sinInstructor) {
            try {
                $in2 = implode(',', array_fill(0, count($sinInstructor), '?'));
                $si = $this->pdo->prepare(
                    "SELECT sp.participante_id, u.nombre, u.registro_stps
                       FROM sesion_acceso_participantes sp
                       JOIN curso_sesiones_acceso a ON a.id = sp.sesion_acceso_id
                       JOIN usuarios u ON u.id = a.inspector_id
                      WHERE sp.participante_id IN ($in2)
                      ORDER BY sp.participante_id, sp.sesion_acceso_id DESC"
                );
                $si->execute($sinInstructor);
                $visto = [];
                foreach ($si->fetchAll(PDO::FETCH_ASSOC) as $ins) {
                    $pid = (int)$ins['participante_id'];
                    if (isset($visto[$pid]) || !isset($out[$pid])) continue;   // sólo su sesión más reciente
                    $visto[$pid] = true;
                    $out[$pid]['instructor_nombre'] = $ins['nombre'];
                    $out[$pid]['instructor_stps']   = $ins['registro_stps'];
                }
            } catch (\Throwable $e) { /* sin sesiones de acceso: se queda como estaba */ }
        }
        return $out;
    }

    /**
     * Participantes ya registrados, para reutilizarlos en un curso nuevo sin
     * volver a capturarlos ni pedirles otra vez sus datos.
     *
     * La búsqueda es general sobre toda la base: la gente rota entre empresas y
     * limitar la lista a la del curso dejaba fuera coincidencias válidas. La
     * empresa del curso sólo ordena —sus integrantes salen primero—, no filtra.
     *
     * Se agrupa por CURP (o por nombre, si no tiene) y se toma el registro más
     * reciente de cada persona, que es el que trae los datos y las fotos al
     * día. Se excluyen los que ya están en el curso/fecha indicados, para no
     * ofrecer duplicados dentro de la misma sesión.
     */
    public function participantesDeEmpresa(string $empresa, int $cursoId = 0, string $fechaCurso = '', string $buscar = ''): array {
        $empresa = trim($empresa);
        $buscar  = trim($buscar);

        try {
            // Un renglón por persona: el de su curso más reciente. Se resuelve
            // con una subconsulta en lugar de GROUP BY porque agrupar mientras
            // se seleccionan columnas sin agregar es un error bajo el modo
            // ONLY_FULL_GROUP_BY de MySQL (activo por omisión desde 5.7), y ahí
            // la lista de personal llegaba vacía.
            $filtro = '';
            $params = [];
            if ($buscar !== '') {
                $filtro = "AND (p.nombre_completo LIKE ? OR p.curp LIKE ? OR p.empresa_nombre LIKE ?)";
                $like   = '%' . $buscar . '%';
                $params = [$like, $like, $like];
            }
            // La empresa del curso sólo prioriza el orden.
            $params[] = $empresa;

            $sql = "SELECT p.id AS ultimo_id,
                           p.nombre_completo, p.curp, p.puesto, p.ocupacion_id,
                           p.capacidad, p.capacidad_na, p.telefono,
                           p.foto_documentacion_url, p.foto_persona_url,
                           p.empresa_nombre, p.empresa_rfc, p.empresa_representante, p.empresa_direccion,
                           DATE_FORMAT(p.fecha_curso,'%d/%m/%Y') AS ultimo_curso,
                           (SELECT COUNT(*) FROM participantes_cursos q
                             WHERE COALESCE(NULLIF(q.curp,''), q.nombre_completo)
                                 = COALESCE(NULLIF(p.curp,''), p.nombre_completo)) AS cursos_tomados
                    FROM participantes_cursos p
                    WHERE p.id = (SELECT MAX(r.id) FROM participantes_cursos r
                                   WHERE COALESCE(NULLIF(r.curp,''), r.nombre_completo)
                                       = COALESCE(NULLIF(p.curp,''), p.nombre_completo))
                      $filtro
                    ORDER BY (TRIM(COALESCE(p.empresa_nombre,'')) = ?) DESC, p.nombre_completo
                    LIMIT 500";
            $st = $this->pdo->prepare($sql);
            $st->execute($params);
            $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        } catch (\PDOException $e) {
            error_log('[Personal] participantesDeEmpresa: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo consultar el personal registrado.'];
        }

        // Quitar los que ya están en esta misma sesión de curso
        $yaEnSesion = [];
        if ($cursoId && $fechaCurso !== '') {
            try {
                $f = date('Y-m-d', strtotime(str_replace('/', '-', $fechaCurso)));
                $st2 = $this->pdo->prepare(
                    "SELECT COALESCE(NULLIF(curp,''), nombre_completo) AS clave
                     FROM participantes_cursos
                     WHERE curso_id = ? AND fecha_curso = ?"
                );
                $st2->execute([$cursoId, $f]);
                $yaEnSesion = array_flip($st2->fetchAll(PDO::FETCH_COLUMN));
            } catch (\PDOException $e) { /* sin filtro si algo falla */ }
        }

        $out = [];
        foreach ($rows as $r) {
            $clave = ($r['curp'] ?? '') !== '' ? $r['curp'] : $r['nombre_completo'];
            if (isset($yaEnSesion[$clave])) continue;
            $out[] = [
                'id'              => (int)$r['ultimo_id'],
                'nombre_completo' => $r['nombre_completo'],
                'curp'            => $r['curp'] ?? '',
                'puesto'          => $r['puesto'] ?? '',
                'ocupacion_id'    => $r['ocupacion_id'] ?? '',
                'capacidad'       => $r['capacidad'] ?? '',
                'capacidad_na'    => $r['capacidad_na'] ?? '',
                'telefono'        => $r['telefono'] ?? '',
                'foto_documentacion_url' => $r['foto_documentacion_url'] ?? '',
                'foto_persona_url'       => $r['foto_persona_url'] ?? '',
                'empresa_nombre'         => $r['empresa_nombre'] ?? '',
                'empresa_rfc'            => $r['empresa_rfc'] ?? '',
                'empresa_representante'  => $r['empresa_representante'] ?? '',
                'empresa_direccion'      => $r['empresa_direccion'] ?? '',
                'cursos_tomados'  => (int)$r['cursos_tomados'],
                'ultimo_curso'    => $r['ultimo_curso'] ?? '',
            ];
        }
        // La foto de la identificación puede estar en una carpeta protegida:
        // a la pantalla se le responde el enlace con ticket (descargar.php).
        // Calidad lo reenvía al reaprovechar la foto y guardarParticipante lo
        // desenvuelve (urlArchivoOriginal).
        return ['status' => 'success',
                'participantes' => protegerUrlsArchivos($this->pdo, $out, ['foto_documentacion_url', 'foto_persona_url'])];
    }

    /**
     * Alta (y edición) de un participante desde Calidad o desde el inspector.
     *
     * Antes cualquier sesión válida —incluida la de un cliente— podía mandar
     * un id y sobrescribir cualquier participante, con fotos incluidas, y la
     * "URL de foto" se guardaba tal cual llegaba: un javascript: terminaba en
     * el href de la app del inspector. Ahora:
     *  · sólo cuentas internas dan de alta (ADMIN, CALIDAD, INSPECTOR,
     *    CERTIFICACIONES);
     *  · editar (con id) es de ADMIN, CALIDAD y CERTIFICACIONES, o del
     *    inspector que lo registró, y sólo mientras está PENDIENTE o DEVUELTO:
     *    lo aprobado o emitido ya tiene folio y QR, y se corrige por Calidad;
     *  · al editar se escriben sólo los campos que llegan (antes los que no
     *    venían quedaban en blanco);
     *  · las URL de foto que se reutilizan deben apuntar a un archivo que ya
     *    existe en nuestras carpetas de uploads (ver urlFotoReutilizable);
     *  · al dar de alta con origen_id (una persona que ya está en la base),
     *    CURP, teléfono y fotos se copian en el servidor de ese registro y no
     *    de lo que mande la pantalla (ver datosDeOrigen).
     *
     * $usr es el usuario de la sesión. Si el router no lo pasa, se toma del
     * token de la petición (el router ya lo validó).
     */
    public function guardarParticipante(array $payload, array $files, string $usuario, ?array $usr = null): array {
        $this->ensureParticipanteColumns();
        $id      = (int)($payload['id'] ?? 0);
        $cursoId = (int)($payload['curso_id'] ?? 0);

        if ($usr === null && function_exists('avbaTokenSesionActual')) {
            $usr = validarToken($this->pdo, avbaTokenSesionActual());
        }
        $rol = strtoupper((string)($usr['rol'] ?? ''));
        if (!in_array($rol, ['ADMIN', 'CALIDAD', 'INSPECTOR', 'CERTIFICACIONES'], true)) {
            return ['status' => 'error', 'message' => 'Tu cuenta no puede registrar participantes.'];
        }

        $actual = null;
        if ($id) {
            $st = $this->pdo->prepare(
                "SELECT id, estatus, usuario_registro, foto_documentacion_url, foto_persona_url
                   FROM participantes_cursos WHERE id = ?"
            );
            $st->execute([$id]);
            $actual = $st->fetch(PDO::FETCH_ASSOC);
            if (!$actual) return ['status' => 'error', 'message' => 'El participante ya no existe.'];
            $esDueno = $rol === 'INSPECTOR' && (string)$actual['usuario_registro'] === (string)($usr['usuario'] ?? $usuario);
            if (!in_array($rol, ['ADMIN', 'CALIDAD', 'CERTIFICACIONES'], true) && !$esDueno) {
                return ['status' => 'error', 'message' => 'No puedes modificar un participante que no registraste.'];
            }
            $est = strtoupper(trim((string)($actual['estatus'] ?? '')));
            if ($est !== '' && !in_array($est, ['PENDIENTE', 'DEVUELTO'], true)) {
                return ['status' => 'error',
                    'message' => 'El participante ya fue aprobado o emitido: sus datos se corrigen desde Calidad.'];
            }
        }

        /*
         * Alta a partir de un registro anterior de la misma persona (origen_id):
         * Calidad y el inspector agregan a otro curso a alguien que ya está en
         * la base. Hasta ahora la pantalla reenviaba CURP, teléfono y fotos tal
         * como se los mandó LISTAR_PARTICIPANTES_EMPRESA, así que esa lista
         * tenía que darle al inspector los datos personales de todos. Con el id
         * el servidor los copia de la fila de origen (las rutas guardadas en la
         * base, nunca un enlace con ticket) y la lista puede dejar de
         * mandarlos. Sólo al dar de alta, y sólo cuentas internas (revisado
         * arriba). Sin origen_id todo sigue igual.
         */
        $curpDeOrigen = false;
        $origenId     = (int)($payload['origen_id'] ?? 0);
        if (!$id && $origenId > 0) {
            $st = $this->pdo->prepare(
                "SELECT nombre_completo, curp, telefono, foto_documentacion_url, foto_persona_url,
                        puesto, ocupacion_id, capacidad, capacidad_na,
                        empresa_nombre, empresa_rfc, empresa_representante, empresa_direccion
                   FROM participantes_cursos WHERE id = ?"
            );
            $st->execute([$origenId]);
            $origen = $st->fetch(PDO::FETCH_ASSOC);
            if (!$origen) {
                return ['status' => 'error',
                    'message' => 'El registro anterior de esta persona ya no existe. Vuelve a cargar la lista.'];
            }
            $payload      = $this->datosDeOrigen($payload, $origen);
            $curpDeOrigen = trim((string)($origen['curp'] ?? '')) !== '';
        }

        // Al editar, lo que no llega se queda como está; al dar de alta, todo
        // lo obligatorio tiene que venir.
        $llega = fn(string $k) => !$id || array_key_exists($k, $payload);

        if (!$id || array_key_exists('curso_id', $payload)) {
            if (!$cursoId)
                return ['status' => 'error', 'message' => 'Selecciona un curso.'];
            // El curso tiene que existir: es llave foránea.
            $ck = $this->pdo->prepare("SELECT id FROM cursos WHERE id = ?");
            $ck->execute([$cursoId]);
            if (!$ck->fetch())
                return ['status' => 'error', 'message' => 'El curso indicado ya no existe.'];
        }

        // La fecha tiene que quedar en un formato que la columna DATE acepte:
        // si no se puede interpretar, se avisa en vez de dejar que el INSERT
        // falle con un error interno.
        $fechaCurso = null;
        if ($llega('fecha_curso')) {
            $fechaCurso = $this->parseFecha(trim((string)($payload['fecha_curso'] ?? '')));
            if (!$fechaCurso)
                return ['status' => 'error', 'message' => 'La fecha del curso es obligatoria y debe ser válida (dd/mm/aaaa).'];
        }

        if ($llega('nombre_completo') && !trim((string)($payload['nombre_completo'] ?? '')))
            return ['status' => 'error', 'message' => 'El nombre del participante es obligatorio.'];

        // Normalizar CURP si se proporcionó. Se guarda como cadena vacía, no
        // como NULL: la columna nació NOT NULL y hay instalaciones donde sigue
        // siéndolo.
        $curp = strtoupper(trim((string)($payload['curp'] ?? '')));
        if ($curp !== '') {
            $curpCheck = validarCURPCompleta($curp);
            // Si la CURP salió del registro anterior, quien da el alta quizá ni
            // la ve: se le dice de dónde viene para que la corrija Calidad.
            if (!$curpCheck['valida']) return ['status' => 'error', 'message' => $curpDeOrigen
                ? 'La CURP guardada en el registro anterior de esta persona no es válida (' . rtrim((string)$curpCheck['error'], '. ')
                  . '). Pide a Calidad que la corrija o registra a la persona con su CURP.'
                : $curpCheck['error']];
        }

        // El correo es a donde salen sus documentos. Antes se guardaba lo que
        // llegara ('x@y', 'a,b@c.com') y al enviar se descartaba en silencio
        // (los envíos filtran con FILTER_VALIDATE_EMAIL); ahora se avisa al
        // capturarlo, con la regla estricta de Calidad::normalizarCorreos
        // (correoSimple): FILTER_VALIDATE_EMAIL solo deja pasar comillas,
        // apóstrofos y llaves, y este dato se pinta en pantallas y viaja en
        // los envíos.
        $correo = strtolower(trim((string)($payload['correo'] ?? '')));
        if ($correo !== '' && !self::correoSimple($correo)) {
            return ['status' => 'error', 'message' => 'El correo no tiene un formato válido.'];
        }

        /*
         * Fotos. Pueden llegar como archivo (se sube) o como URL de una foto
         * que ya está en el sistema (Calidad y el inspector reaprovechan las de
         * un registro anterior). La URL puede venir envuelta en descargar.php
         * —así se la respondimos a la pantalla— y se desenvuelve; si no apunta
         * a un archivo nuestro que exista, se descarta: al dar de alta queda
         * sin foto y al editar se conserva la que tenía.
         */
        $fotoDocUrl     = $this->urlFotoReutilizable($payload['foto_documentacion_url'] ?? null);
        $fotoPersonaUrl = $this->urlFotoReutilizable($payload['foto_persona_url'] ?? null);
        // Lo que se sube en esta petición: si al final no se usa (la persona
        // ya estaba registrada), se borra en vez de dejarlo suelto en el disco.
        $subidos = [];

        if (!empty($files['foto_documentacion']['tmp_name'])) {
            // La identificación oficial va a la carpeta protegida: sólo se ve
            // con sesión (descargar.php), no con la URL directa.
            $r = $this->subirFoto($files['foto_documentacion'], 'participantes/documentos');
            if ($r['status'] !== 'success')
                return ['status' => 'error', 'message' => 'Error al subir foto de documentación: ' . $r['message']];
            $fotoDocUrl = $subidos[] = $r['url'];
        }
        if (!empty($files['foto_persona']['tmp_name'])) {
            $r = $this->subirFoto($files['foto_persona'], 'personal/fotos');
            if ($r['status'] !== 'success') {
                $this->borrarSubidos($subidos);
                return ['status' => 'error', 'message' => 'Error al subir foto de persona: ' . $r['message']];
            }
            $fotoPersonaUrl = $subidos[] = $r['url'];
        }

        // Texto estándar: mayúsculas sin acentos ni símbolos (strtoupper() dejaba "ZúñIGA").
        $u = fn($v) => textoEstandar($v) ?: null;

        $campos = [
            'nombre_completo'       => $u($payload['nombre_completo']    ?? ''),
            'curp'                  => $curp,
            'puesto'                => $u($payload['puesto']             ?? ''),
            'ocupacion_id'          => ((int)($payload['ocupacion_id'] ?? 0)) ?: null,
            'capacidad'             => $u($payload['capacidad']          ?? ''),
            'capacidad_na'          => !empty($payload['capacidad_na']) ? 1 : 0,
            'telefono'              => mb_substr(trim((string)($payload['telefono'] ?? '')), 0, 20) ?: null,
            'correo'                => $correo ?: null,
            'empresa_nombre'        => $u($payload['empresa_nombre']        ?? ''),
            'empresa_rfc'           => strtoupper(trim((string)($payload['empresa_rfc'] ?? ''))) ?: null,
            'empresa_direccion'     => formatoDireccion($payload['empresa_direccion'] ?? '') ?: null,
            'empresa_representante' => $u($payload['empresa_representante'] ?? ''),
            'curso_id'              => $cursoId,
            'fecha_curso'           => $fechaCurso,
            'foto_documentacion_url'=> $fotoDocUrl,
            'foto_persona_url'      => $fotoPersonaUrl,
        ];

        if ($id) {
            // Actualizar sólo lo que llegó. Las fotos, sólo si llegó una válida.
            $cambios = [];
            foreach ($campos as $k => $v) {
                if (in_array($k, ['foto_documentacion_url', 'foto_persona_url'], true)) {
                    if ($v !== null) $cambios[$k] = $v;
                    continue;
                }
                if (array_key_exists($k, $payload)) $cambios[$k] = $v;
            }
            if ($cambios) {
                $sets   = array_map(fn($k) => "`{$k}` = ?", array_keys($cambios));
                $values = array_values($cambios);
                $values[] = $id;
                $this->pdo->prepare("UPDATE participantes_cursos SET " . implode(', ', $sets) . " WHERE id = ?")
                          ->execute($values);
            }
        } else {
            /*
             * Un doble envío (doble toque, la bandeja sin señal que reenvía)
             * creaba a la misma persona dos veces, con folios distintos. Si ya
             * hay un registro de esa persona en el mismo curso y fecha —por
             * CURP, o sin CURP por nombre y empresa—, se devuelve ése.
             */
            $previo = $this->participanteYaRegistrado(
                $cursoId, (string)$fechaCurso, $curp, (string)$campos['nombre_completo'], (string)($campos['empresa_nombre'] ?? '')
            );
            /*
             * Sin CURP la coincidencia es sólo por nombre, y en la captura del
             * inspector la CURP suele ir vacía: dos personas con el mismo
             * nombre en el mismo curso, fecha y empresa se volvían una (la
             * segunda recibía el folio de la primera y se perdían su teléfono
             * y su puesto). Un doble envío manda el mismo teléfono; si los dos
             * traen teléfono y son distintos, es otra persona y se da de alta.
             */
            $porNombre = $previo && $curp === '';
            if ($porNombre) {
                $telNuevo  = preg_replace('/\D+/', '', (string)($campos['telefono'] ?? ''));
                $telPrevio = preg_replace('/\D+/', '', (string)($previo['telefono'] ?? ''));
                if ($telNuevo !== '' && $telPrevio !== '' && $telNuevo !== $telPrevio) $previo = null;
            }
            if ($previo) {
                $this->borrarSubidos($subidos);
                $this->vincularSesion((int)($payload['sesion_acceso_id'] ?? 0), (int)$previo['id']);
                $r = ['status' => 'success', 'id' => (int)$previo['id'], 'control' => $previo['control'],
                      'ya_existia' => true,
                      'message' => 'Esta persona ya estaba registrada en este curso y fecha (folio '
                                 . ($previo['control'] ?: $previo['id']) . '); no se creó otro registro.'
                                 . ($porNombre ? ' Si es otra persona con el mismo nombre, captura su CURP.' : '')];
                if ($porNombre) $r['por_nombre'] = true;
                return $r;
            }

            // Insertar — asignar número de control. Sin empresa se usa el
            // prefijo reservado: antes se daba de alta un "cliente" con el
            // nombre de la persona, que acababa en el catálogo de empresas.
            $empresa = trim((string)($campos['empresa_nombre'] ?? ''));
            $campos['control']          = $empresa !== ''
                ? generarControl($this->pdo, $empresa)
                : controlSinCliente($this->pdo);
            $campos['usuario_registro'] = $usuario;
            $cols   = implode(', ', array_map(fn($k) => "`{$k}`", array_keys($campos)));
            $marks  = implode(', ', array_fill(0, count($campos), '?'));
            $this->pdo->prepare("INSERT INTO participantes_cursos ({$cols}) VALUES ({$marks})")
                      ->execute(array_values($campos));
            $id = (int)$this->pdo->lastInsertId();
        }

        // Vincular a la sesión de acceso si el registro se hizo desde una sesión
        // abierta del inspector. Sin esta liga el participante existe pero no
        // aparece en la lista de la sesión, que se arma desde la tabla puente
        // (es la misma liga que crea el auto-registro por QR).
        $this->vincularSesion((int)($payload['sesion_acceso_id'] ?? 0), $id);

        $control = $campos['control'] ?? null;
        if (!$control) {
            $rowCtrl = $this->pdo->prepare("SELECT control FROM participantes_cursos WHERE id = ?");
            $rowCtrl->execute([$id]);
            $control = $rowCtrl->fetchColumn() ?: null;
        }
        return ['status' => 'success', 'id' => $id, 'control' => $control];
    }

    /** Liga un participante con la sesión de acceso desde la que se registró. */
    private function vincularSesion(int $sesionId, int $participanteId): void {
        if (!$sesionId || !$participanteId) return;
        try {
            $this->pdo->prepare(
                "INSERT IGNORE INTO sesion_acceso_participantes (sesion_acceso_id, participante_id) VALUES (?,?)"
            )->execute([$sesionId, $participanteId]);
        } catch (\Throwable $e) {
            error_log('[guardarParticipante] vincular sesión: ' . $e->getMessage());
        }
    }

    /**
     * ¿Ya está registrada esta persona en el mismo curso y fecha? Por CURP si
     * la trae; si no, por nombre y empresa (ya en texto estándar). Sirve para
     * que un doble envío no la dé de alta dos veces.
     */
    private function participanteYaRegistrado(int $cursoId, string $fecha, string $curp, string $nombre, string $empresa, int $sesionId = 0): ?array {
        return self::registroPrevio($this->pdo, $cursoId, $fecha, $curp, $nombre, $empresa, $sesionId);
    }

    /**
     * La regla de participanteYaRegistrado, para que la use también
     * Examenes::pasarACalidad: en una sesión en línea la misma persona se
     * registra en el formulario Y aprueba la evaluación, y cada camino daba
     * de alta su propia fila (dos folios, dos QR, dos DC-3; o la fila del
     * examen sin foto ni identificación). Devuelve la fila completa.
     *
     *  · Con CURP: curso + fecha + CURP.
     *  · Sin CURP: curso + fecha + nombre estándar + empresa + CURP vacía.
     *  · Con $sesionId (sólo el auto-registro y el examen, que llegan desde
     *    la misma sesión): si lo anterior no encontró nada, el mismo nombre en
     *    el mismo curso entre los registros ligados a esa sesión, salvo que
     *    las dos CURP existan y sean distintas. El candidato escribe la
     *    empresa a mano en el examen y en el formulario la escoge de la lista
     *    de la sesión, y una de las dos puede no traer CURP: con la regla
     *    general no se juntaban. Dentro de un mismo grupo, el mismo nombre
     *    completo en el mismo curso es la misma persona.
     */
    public static function registroPrevio(PDO $pdo, int $cursoId, string $fecha, string $curp, string $nombre, string $empresa, int $sesionId = 0): ?array {
        if (!$cursoId) return null;
        try {
            $fila = null;
            if ($fecha !== '') {
                if ($curp !== '') {
                    $st = $pdo->prepare(
                        "SELECT * FROM participantes_cursos
                          WHERE curso_id = ? AND fecha_curso = ? AND curp = ? ORDER BY id LIMIT 1"
                    );
                    $st->execute([$cursoId, $fecha, $curp]);
                    $fila = $st->fetch(PDO::FETCH_ASSOC) ?: null;
                } elseif ($nombre !== '') {
                    $st = $pdo->prepare(
                        "SELECT * FROM participantes_cursos
                          WHERE curso_id = ? AND fecha_curso = ? AND nombre_completo = ?
                            AND COALESCE(empresa_nombre, '') = ? AND (curp IS NULL OR curp = '')
                          ORDER BY id LIMIT 1"
                    );
                    $st->execute([$cursoId, $fecha, $nombre, $empresa]);
                    $fila = $st->fetch(PDO::FETCH_ASSOC) ?: null;
                }
            }
            if (!$fila && $sesionId > 0 && $nombre !== '') {
                $st = $pdo->prepare(
                    "SELECT p.* FROM participantes_cursos p
                       JOIN sesion_acceso_participantes s ON s.participante_id = p.id AND s.sesion_acceso_id = ?
                      WHERE p.curso_id = ? AND p.nombre_completo = ?
                        AND (p.curp IS NULL OR p.curp = '' OR ? = '')
                      ORDER BY p.id LIMIT 1"
                );
                $st->execute([$sesionId, $cursoId, $nombre, $curp]);
                $fila = $st->fetch(PDO::FETCH_ASSOC) ?: null;
            }
            return $fila;
        } catch (\Throwable $e) {
            return null;
        }
    }

    /**
     * Completa el alta con los datos del registro anterior de la persona
     * ($o, la fila de participantes_cursos indicada en origen_id).
     *
     *  · CURP, teléfono y fotos: manda la base. Son los datos personales que
     *    la pantalla del inspector ya no tiene por qué recibir, y si los trae
     *    pueden ser enlaces con ticket vencido. Una foto guardada que ya no
     *    pasa urlFotoReutilizable (archivo borrado, ruta vieja) no se copia.
     *  · Nombre, puesto, ocupación y capacidad: sólo si no llegaron.
     *  · Empresa: el nombre si no llegó; RFC, representante y dirección sólo
     *    si no llegaron y la empresa es la misma. Si la pantalla manda otra
     *    empresa (la de la sesión), los datos fiscales de la anterior no se le
     *    pegan: saldrían mezclados en su DC-3.
     */
    private function datosDeOrigen(array $payload, array $o): array {
        $vacio = fn($v) => !is_scalar($v) || trim((string)$v) === '';
        $falta = fn(string $k) => $vacio($payload[$k] ?? null);

        foreach (['curp', 'telefono'] as $k) {
            if (!$vacio($o[$k] ?? null)) $payload[$k] = (string)$o[$k];
        }
        foreach (['foto_documentacion_url', 'foto_persona_url'] as $k) {
            $ruta = $this->urlFotoReutilizable($o[$k] ?? null);
            if ($ruta !== null) $payload[$k] = $ruta;
        }

        foreach (['nombre_completo', 'puesto', 'capacidad'] as $k) {
            if ($falta($k) && !$vacio($o[$k] ?? null)) $payload[$k] = (string)$o[$k];
        }
        if ((int)($payload['ocupacion_id'] ?? 0) <= 0 && (int)($o['ocupacion_id'] ?? 0) > 0) {
            $payload['ocupacion_id'] = (int)$o['ocupacion_id'];
        }
        // capacidad_na es sí/no: un false o un 0 que llegan son respuesta, no falta.
        $na = $payload['capacidad_na'] ?? null;
        if (($na === null || $na === '') && !$vacio($o['capacidad_na'] ?? null)) {
            $payload['capacidad_na'] = (int)$o['capacidad_na'];
        }

        if ($falta('empresa_nombre') && !$vacio($o['empresa_nombre'] ?? null)) {
            $payload['empresa_nombre'] = (string)$o['empresa_nombre'];
        }
        $empresa = is_scalar($payload['empresa_nombre'] ?? null) ? (string)$payload['empresa_nombre'] : '';
        if (textoEstandar($empresa) === textoEstandar($o['empresa_nombre'] ?? '')) {
            foreach (['empresa_rfc', 'empresa_representante', 'empresa_direccion'] as $k) {
                if ($falta($k) && !$vacio($o[$k] ?? null)) $payload[$k] = (string)$o[$k];
            }
        }
        return $payload;
    }

    /**
     * Valida una URL de foto que llega de la pantalla para reaprovecharla.
     *
     * Sólo se acepta si apunta a un archivo de imagen (o PDF) que existe en
     * una de las carpetas donde el sistema guarda fotos de personas. Lo demás
     * —javascript:, data:, otro dominio, rutas con ..— se descarta. Se guarda
     * siempre en la forma canónica UPLOAD_URL + ruta relativa.
     */
    private function urlFotoReutilizable($url): ?string {
        if (!is_string($url)) return null;
        $u = trim((string)urlArchivoOriginal($url));
        if ($u === '' || strlen($u) > 500) return null;

        // Sólo la ruta: sin esquema http(s), dominio, consulta ni ancla.
        if (preg_match('#^(?:https?:)?//[^/?\#]*(.*)$#is', $u, $m)) {
            $u = $m[1];
        } elseif (preg_match('#^[a-z][a-z0-9+.\-]*:#i', $u)) {
            error_log('[Personal] URL de foto rechazada (esquema): ' . mb_substr($u, 0, 80));
            return null;
        }
        $u = (string)preg_replace('/[?#].*$/s', '', $u);
        $p = '/' . ltrim(rawurldecode($u), '/');

        $prefijos = ['/uploads/'];
        $deConfig = defined('UPLOAD_URL') ? (string)parse_url((string)UPLOAD_URL, PHP_URL_PATH) : '';
        if ($deConfig !== '' && trim($deConfig, '/') !== '') $prefijos[] = '/' . trim($deConfig, '/') . '/';
        $rel = null;
        foreach (array_unique($prefijos) as $pre) {
            $i = strpos($p, $pre);
            if ($i !== false) { $rel = substr($p, $i + strlen($pre)); break; }
        }
        if ($rel === null) return null;

        // En avba/personal/<id>/ conviven la foto y la identificación del
        // empleado (AvbaAdmin::subirFotoPersonal las nombra foto_… e ident_…)
        // con sus documentos de RH (doc_…: contratos, INE, NSS). Sólo las dos
        // primeras se reaprovechan, la misma regla que archivoDeCapacitacion():
        // aceptar cualquier archivo de la carpeta dejaba sondear qué hay en el
        // expediente y dejaba filas de participantes apuntando a documentos de RH.
        $patron = '#^(?:(?:personal/(?:docs|fotos)|participantes/(?:persona|documentos))/[A-Za-z0-9_.\-]+'
                . '|avba/personal/\d+/(?:foto|ident)_[A-Za-z0-9_.\-]*)\.(?:jpe?g|png|webp|pdf)$#i';
        if (!preg_match($patron, $rel) || str_contains($rel, '..')) {
            error_log('[Personal] URL de foto rechazada (ruta): ' . mb_substr($rel, 0, 120));
            return null;
        }
        $base = realpath(rtrim(defined('UPLOAD_DIR') ? (string)UPLOAD_DIR : dirname(__DIR__) . '/uploads/', '/\\'));
        $abs  = $base ? realpath($base . '/' . $rel) : false;
        if (!$abs || !is_file($abs) || !str_starts_with($abs, $base . DIRECTORY_SEPARATOR)) {
            error_log('[Personal] URL de foto rechazada (no existe): ' . mb_substr($rel, 0, 120));
            return null;
        }
        // Y la foto o identificación de un empleado de AVBA sólo si ya figura en
        // una capacitación: es la misma regla con la que descargar.php deja ver
        // esos archivos a Inspector, Calidad y Certificaciones
        // (puedeVerArchivoProtegido → archivoDeCapacitacion). Sin ella, ligar a un
        // participante el ident_… de cualquier empleado (nombre adivinable por
        // la fecha) bastaba para poder bajar su INE. Los flujos legítimos (agregar
        // existentes, datosDeOrigen, la edición) siempre traen archivos que ya
        // están en una capacitación.
        if (preg_match('#^avba/personal/#i', $rel) && !archivoDeCapacitacion($this->pdo, $rel)) {
            error_log('[Personal] URL de foto rechazada (no está en una capacitación): ' . mb_substr($rel, 0, 120));
            return null;
        }
        return UPLOAD_URL . $rel;
    }

    /**
     * Elimina un participante y libera su QR.
     *
     * Calidad puede depurar su propia sesión, pero no borrar un registro ya
     * EMITIDO: en ese punto el documento salió hacia el cliente y su QR está
     * publicado, así que borrarlo dejaría una constancia en circulación que ya
     * no valida. Ese caso queda reservado a un administrador.
     */
    /**
     * Da de baja un participante.
     *
     * Calidad puede eliminar aunque ya tenga documentos emitidos —para eso
     * está: quitar duplicados y capturas equivocadas—, pero entonces se exige
     * un motivo y la baja queda anotada en el historial, porque la constancia
     * desaparece también del portal del cliente.
     */
    public function eliminarParticipante(int $id, string $rol = 'ADMIN', string $usuario = '', string $motivo = ''): array {
        if (!$id) return ['status' => 'error', 'message' => 'Participante no indicado.'];

        $row = $this->pdo->prepare(
            "SELECT qr_codigo, estatus, nombre_completo, control, empresa_nombre FROM participantes_cursos WHERE id = ?"
        );
        $row->execute([$id]);
        $p = $row->fetch();
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        $publicado = in_array((string)($p['estatus'] ?? ''), ['EMITIDO', 'RETORNADO'], true);
        $motivo    = trim($motivo);
        if ($publicado && $motivo === '') {
            return ['status' => 'error', 'requiere_motivo' => true, 'message' =>
                'Este participante ya tiene documentos emitidos y entregados. Indica el motivo de la baja para poder eliminarlo.'];
        }

        /*
         * El QR sólo se libera si nunca salió impreso. Si el participante ya
         * tuvo documentos (DC-3, diploma, credencial) ese código está en papel
         * en manos de alguien: liberarlo hacía que siguienteQrSerie se lo diera
         * al siguiente aprobado, y quien escaneaba la constancia vieja veía el
         * nombre y la CURP de otra persona. En ese caso queda usado y sin dueño,
         * para que nunca se reasigne.
         */
        if (!empty($p['qr_codigo'])) {
            $this->pdo->prepare(
                $this->qrSalioImpreso($id, (string)($p['estatus'] ?? ''))
                    ? "UPDATE qr_codigos SET usado = 1, equipo_id = NULL WHERE identificador = ?"
                    : "UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?"
            )->execute([$p['qr_codigo']]);
        }
        // Documentos y liga con la sesión de acceso: la cascada de la llave
        // foránea sólo cubre los documentos, y sólo si la llave existe.
        foreach (['participantes_documentos', 'sesion_acceso_participantes'] as $tabla) {
            try {
                $this->pdo->prepare("DELETE FROM `$tabla` WHERE participante_id = ?")->execute([$id]);
            } catch (\Throwable $e) { /* tabla aún no existe */ }
        }
        $this->pdo->prepare("DELETE FROM participantes_cursos WHERE id = ?")->execute([$id]);

        if (function_exists('registrarEliminacion')) {
            registrarEliminacion(
                $this->pdo, $usuario ?: $rol, "participante#$id",
                'Participante ' . $p['nombre_completo'] . ' — ' . ($p['empresa_nombre'] ?: 'sin empresa')
                    . ' — folio ' . ($p['control'] ?: 's/folio')
                    . ' — estatus ' . ($p['estatus'] ?: 'PENDIENTE'),
                $motivo
            );
        }

        return [
            'status'    => 'success',
            'publicado' => $publicado,
            'message'   => 'Participante eliminado.' . ($publicado ? ' Ya no aparece en el portal del cliente.' : ''),
        ];
    }

    // ── Aprobar participante → APROBADO_CALIDAD ────────────
    public function aprobarParticipante(int $id, string $usuario, string $qr = '', bool $sustituir = false): array {
        ensurePublicado($this->pdo);
        $this->ensureEstatusColumn();
        // Garantizar columna qr_codigo
        try {
            $this->pdo->exec("ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS qr_codigo VARCHAR(20) NULL");
        } catch (\Throwable $e) {}

        $chk = $this->pdo->prepare(
            "SELECT id, nombre_completo, empresa_nombre, control, estatus, qr_codigo FROM participantes_cursos WHERE id = ?"
        );
        $chk->execute([$id]);
        $p = $chk->fetch();
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        // Aprobar dos veces (dos personas de Calidad, una lista vieja) le
        // cambiaba el QR a alguien ya aprobado o emitido, y la DC-3 entregada
        // dejaba de validar. Lo aprobado o emitido no se vuelve a aprobar.
        $estatus = strtoupper(trim((string)($p['estatus'] ?? '')));
        if (in_array($estatus, ['APROBADO_CALIDAD', 'EMITIDO'], true)) {
            return ['status' => 'error', 'ya_aprobado' => true, 'message' =>
                'Este participante ya fue aprobado' . (!empty($p['qr_codigo']) ? ' (QR ' . $p['qr_codigo'] . ')' : '')
                . '. No se cambió nada.'];
        }

        $avisoSustitucion = '';
        $qrPropio = trim((string)($p['qr_codigo'] ?? ''));
        $excepto  = ['tabla' => 'participantes_cursos', 'id' => $id];
        if (!$qr) {
            // Si ya tiene un código de la serie (lo conservó al ser devuelto),
            // se le respeta: puede estar impreso en sus documentos. Si no, el
            // siguiente libre de la serie de personal.
            if ($qrPropio !== '' && qrEsDeSerie($qrPropio, QR_PREFIJO_PERSONAL)
                && duenoDelQR($this->pdo, $qrPropio, $excepto) === null) {
                $qr = $qrPropio;
            } else {
                $qr = siguienteQrSerie($this->pdo, QR_PREFIJO_PERSONAL);
            }
        } else {
            if (!qrEsDeSerie($qr, QR_PREFIJO_PERSONAL)) {
                return ['status' => 'error', 'message' =>
                    'Los códigos QR de personal empiezan con ' . QR_PREFIJO_PERSONAL . '. El código indicado no pertenece a esa serie.'];
            }
            // Código capturado manualmente: puede no existir en el banco de
            // códigos pre-generados. Sólo se impide reutilizar uno ya asignado
            // a OTRO registro (se permite reusar el mismo del participante).
            $mismoQr = ($qrPropio === $qr);
            $stmtQR = $this->pdo->prepare("SELECT usado FROM qr_codigos WHERE identificador = ?");
            $stmtQR->execute([$qr]);
            $qrRow = $stmtQR->fetch();
            // Igual que en equipos: el código puede estar en otro registro sin
            // que el banco lo tenga como usado; se busca al dueño en las tablas.
            if (!$mismoQr && (($qrRow && $qrRow['usado']) || duenoDelQR($this->pdo, $qr, $excepto) !== null)) {
                if ($sustituir) {
                    $sus = sustituirQrDePersonal($this->pdo, $qr, $usuario);
                    if (!$sus['ok']) return ['status' => 'error', 'message' => $sus['message']];
                    $avisoSustitucion = ' ' . $sus['message'];
                } else {
                    return respuestaQrOcupado($this->pdo, $qr, $excepto);
                }
            }
        }

        // Generar control si el participante no lo tiene (registros previos a migration_009)
        if (empty($p['control'])) {
            $empresa = trim((string)($p['empresa_nombre'] ?? ''));
            $control = $empresa !== ''
                ? generarControl($this->pdo, $empresa)
                : controlSinCliente($this->pdo);
            $this->pdo->prepare("UPDATE participantes_cursos SET control = ? WHERE id = ?")
                ->execute([$control, $id]);
        }

        // Condicionado al estatus: si otra aprobación ganó mientras tanto, ésta
        // no pisa su QR.
        $up = $this->pdo->prepare(
            "UPDATE participantes_cursos SET estatus = 'APROBADO_CALIDAD', qr_codigo = ?
              WHERE id = ? AND COALESCE(estatus, '') NOT IN ('APROBADO_CALIDAD', 'EMITIDO')"
        );
        $up->execute([$qr, $id]);
        if ($up->rowCount() === 0) {
            return ['status' => 'error', 'ya_aprobado' => true,
                    'message' => 'Este participante ya fue aprobado por alguien más. No se cambió nada.'];
        }

        // Si tenía otro código y se le cambió (manual o porque el suyo ya era
        // de otro), el anterior no se libera: pudo salir impreso. Queda usado.
        // Registrar el código como usado (lo inserta en el banco si no existía)
        qrRegistrarUsado($this->pdo, $qr);

        return [
            'status'  => 'success',
            'message' => 'Participante aprobado y QR asignado automáticamente.' . $avisoSustitucion,
            'qr'      => $qr,
        ];
    }

    // ── Aprobar múltiples participantes en batch ──────────
    public function aprobarSeleccionados(array $ids, string $usuario): array {
        $aprobados = 0;
        $errores   = [];
        foreach ($ids as $id) {
            $res = $this->aprobarParticipante((int)$id, $usuario);
            if ($res['status'] === 'success') {
                $aprobados++;
            } else {
                $errores[] = "ID {$id}: " . ($res['message'] ?? 'Error');
            }
        }
        if ($aprobados === 0) {
            return ['status' => 'error', 'message' => implode('; ', $errores) ?: 'No se aprobó ningún participante.'];
        }
        $msg = "{$aprobados} participante(s) aprobados y enviados a Certificaciones.";
        // aprobarParticipante falla por varias causas (ya aprobado, QR de otra
        // serie, sin QR…): el mensaje de cada uno dice cuál.
        if ($errores) $msg .= ' No se aprobaron: ' . implode('; ', $errores);
        return ['status' => 'success', 'message' => $msg, 'aprobados' => $aprobados];
    }

    // ── Enviar sesión completa con todos los documentos ───
    public function enviarSesionPersonal(array $payload, string $usuario): array {
        $cursoNombre  = trim($payload['curso_nombre']  ?? '');
        $fechaCurso   = trim($payload['fecha_curso']   ?? '');
        $empresa      = trim($payload['empresa']       ?? '');
        $tipo         = trim($payload['tipo']          ?? 'todo');
        $correo       = trim($payload['correo']        ?? '');
        $enviarCreds  = !empty($payload['enviar_credenciales']);

        if (!$correo || !filter_var($correo, FILTER_VALIDATE_EMAIL))
            return ['status' => 'error', 'message' => 'Correo de envío inválido.'];

        // Registrar el correo en el directorio para autocompletado futuro
        directorioCorreosRegistrar($this->pdo, [$correo], $empresa ?: null);

        // Garantizar columna correo_contacto en clientes
        try { $this->pdo->exec("ALTER TABLE clientes ADD COLUMN IF NOT EXISTS correo_contacto VARCHAR(200) DEFAULT NULL"); } catch (\Throwable $e) {}

        // Obtener participantes de la sesión aprobados o emitidos
        $params = [$cursoNombre, $fechaCurso];
        if ($empresa !== '') {
            $empCond  = "AND p.empresa_nombre = ?";
            $params[] = $empresa;
        } else {
            $empCond  = "AND (p.empresa_nombre IS NULL OR p.empresa_nombre = '')";
        }
        $stmt = $this->pdo->prepare(
            "SELECT p.* FROM participantes_cursos p
             LEFT JOIN cursos c ON c.id = p.curso_id
             WHERE c.nombre = ? AND p.fecha_curso = ? {$empCond}
             AND p.estatus IN ('APROBADO_CALIDAD','EMITIDO')
             ORDER BY p.nombre_completo"
        );
        $stmt->execute($params);
        $participantes = $stmt->fetchAll();
        if (empty($participantes))
            return ['status' => 'error', 'message' => 'Sin participantes aprobados en esta sesión.'];

        // Qué documentos van: los que se marcaron en las casillas; si no
        // llegan (versión anterior de la pantalla), el tipo de siempre.
        $tipos = self::tiposElegidos($payload['tipos'] ?? null);
        if (!$tipos) {
            $tipos = match($tipo) {
                'dc3'          => ['dc3'],
                'diploma'      => ['diploma'],
                'certificado'  => ['certificado'],
                default        => ['dc3', 'diploma', 'certificado'],
            };
        }

        // Se generan todos en esta misma petición (la DC-3 mide su anverso: ≈1 s por documento);
        // el límite de 120 s del servidor no alcanzaría para una sesión grande.
        @set_time_limit(60 + 5 * count($participantes) * count($tipos));

        // Generar documentos y recopilar adjuntos
        $adjuntos = [];
        $errores  = [];
        foreach ($participantes as $p) {
            foreach ($tipos as $t) {
                // Si se subió un PDF manualmente para este participante, ese se envía.
                $urlDoc = $this->docManualPersonal((int)$p['id'], $t);
                if ($urlDoc === '') {
                    $res = $this->generarDocumento((int)$p['id'], $t, $usuario);
                    $urlDoc = ($res['status'] === 'success') ? ($res['url'] ?? '') : '';
                }
                if ($urlDoc !== '') {
                    $ruta = $this->rutaEnUploads($urlDoc);
                    if ($ruta !== '') {
                        $safe  = preg_replace('/[^A-Za-z0-9_\-]/', '_', $p['nombre_completo'] ?? 'doc');
                        $adjuntos[] = ['path' => $ruta, 'name' => strtoupper($t) . '_' . $safe . '.pdf',
                                       'id' => (int)$p['id'], 'tipo' => strtoupper($t)];
                    }
                } else {
                    $errores[] = ($p['nombre_completo'] ?? 'N/A') . ' · ' . $t;
                }
            }
        }

        if (empty($adjuntos))
            return ['status' => 'error', 'message' => 'No se pudo generar ningún documento.' . ($errores ? ' Errores: ' . implode(', ', $errores) : '')];

        /*
         * El envío de una sesión ya no toca clientes.correo_contacto. Es a
         * donde va el usuario y la contraseña del portal (aquí y en
         * Certificaciones), y lo captura Calidad en Empresas DC-3. Antes cada
         * envío lo sobrescribía con el destinatario del momento (un
         * instructor, un participante…), y después sólo lo llenaba si estaba
         * vacío: aun así, en una empresa sin contacto el primer destinatario
         * se volvía «el contacto» y recibía la cuenta de la empresa. El
         * destinatario queda en el directorio de correos (autocompletado).
         */

        // Gestionar credenciales si se solicitó: sólo al contacto de la empresa.
        $credenciales = [];
        $avisoCred    = '';
        if ($enviarCreds && !empty($participantes)) {
            $credenciales = $this->credencialesSeguras($participantes[0], $avisoCred, $usuario);
        }
        // En el mismo correo de los documentos sólo si el destinatario es un
        // contacto de la empresa; si no, salen aparte (después de este correo).
        $credJuntas = $credenciales && self::soloContactos([$correo], (string)($credenciales['correo'] ?? ''));

        // Enviar correo
        if (!class_exists('PHPMailer\PHPMailer\PHPMailer'))
            return ['status' => 'error', 'message' => 'Servicio de correo no disponible.'];

        $tipoLabel = count($tipos) === 1
            ? (['dc3' => 'Constancias DC-3', 'diploma' => 'Diplomas', 'certificado' => 'Certificados', 'credencial' => 'Credenciales'][$tipos[0]] ?? 'Documentos')
            : 'Documentos de capacitación';
        try {
            $mail = new PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            $mail->addAddress($correo);
            $mail->Subject = "{$tipoLabel} — {$cursoNombre} — AVBA Inspections";
            $mail->isHTML(true);
            $mail->Body    = $this->plantillaCorreoSesion($cursoNombre, $fechaCurso, $empresa, count($participantes), $tipoLabel,
                                                          $credJuntas ? $credenciales : []);
            foreach ($adjuntos as $adj) {
                $mail->addAttachment($adj['path'], $adj['name']);
            }
            enviarYRegistrar($this->pdo, $mail, ['modulo' => 'personal', 'usuario' => $usuario]);
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al enviar correo: ' . $e->getMessage()
                . ' Nadie se marcó como emitido; puedes reintentar el envío.'];
        }
        if (class_exists('Huella')) {
            foreach ($adjuntos as $adj) Huella::enviado($this->pdo, 'personal', $adj['id'], $adj['tipo'], $usuario, $correo);
        }

        // Emitidos: sólo quienes llevaron al menos un documento en el correo,
        // y hasta que el correo salió. Antes se marcaba a todo el grupo antes
        // de enviar, incluso a quien no tuvo documento, y si el correo fallaba
        // ya contaban como emitidos y se veían en el portal.
        $ids = array_values(array_unique(array_map(fn($a) => (int)$a['id'], $adjuntos)));
        if ($ids) {
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $this->pdo->prepare("UPDATE participantes_cursos SET estatus = 'EMITIDO', publicado = 1 WHERE id IN ({$ph})")
                      ->execute($ids);
        }

        if ($credenciales && !$credJuntas) {
            $avisoCred = $this->enviarCredencialesAparte($credenciales, $participantes[0] + ['curso_nombre' => $cursoNombre], $usuario);
        }

        $msg = "Correo enviado a {$correo} con " . count($ids) . " participante(s).";
        if ($errores) $msg .= ' Sin documento para: ' . implode(', ', array_slice($errores, 0, 3));
        if ($avisoCred !== '') $msg .= ' ' . $avisoCred;
        $r = ['status' => 'success', 'message' => $msg, 'count' => count($ids)];
        // Lo de las credenciales también aparte: la pantalla lo deja fijo
        // (el mensaje sale en un aviso que se quita solo).
        if ($avisoCred !== '') $r['aviso_credenciales'] = $avisoCred;
        return $r;
    }

    private function plantillaCorreoSesion(string $curso, string $fecha, string $empresa, int $count, string $tipoLabel, array $credenciales = []): string {
        $esc = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        $empresaHtml = $empresa ? " de <strong>{$esc($empresa)}</strong>" : '';
        $fechaHtml   = $fecha   ? " del día <strong>{$esc($fecha)}</strong>"  : '';
        $cuerpo = "
      <p style='font-size:15px;color:#1a1a2e;margin:0 0 12px'>
        Estimado(a) equipo{$empresaHtml},
      </p>
      <p style='font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 8px'>
        Adjuntamos los <strong>{$esc($tipoLabel)}</strong> correspondientes al curso
        <strong>{$esc($curso)}</strong>{$fechaHtml}
        para <strong>{$count} participante(s)</strong>.
      </p>";

        $cuerpo .= $this->bloqueCredencialesHtml($credenciales);
        return plantillaCorreoHtml($this->pdo, $cuerpo);
    }

    // ── Devolver participante → DEVUELTO ──────────────────
    public function devolverParticipante(int $id, string $usuario): array {
        $this->ensureEstatusColumn();
        $this->ensureQrColumn();
        $chk = $this->pdo->prepare("SELECT id, qr_codigo, estatus FROM participantes_cursos WHERE id = ?");
        $chk->execute([$id]);
        $row = $chk->fetch();
        if (!$row) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        $estatus = strtoupper(trim((string)($row['estatus'] ?? '')));
        if (!in_array($estatus, ['APROBADO_CALIDAD', 'EMITIDO'], true)) {
            return ['status' => 'error', 'message' => 'Este participante no está aprobado: ya está en revisión de Calidad.'];
        }

        /*
         * El QR se CONSERVA, igual que en equipos (Certificaciones::retornar):
         * queda reservado para el participante. Antes se liberaba, y como
         * siguienteQrSerie entrega el libre más bajo, el siguiente aprobado
         * recibía justo ése: quien escaneaba la DC-3 ya entregada veía el
         * nombre y la CURP de otra persona. Al volver a aprobarlo,
         * aprobarParticipante reutiliza su código.
         *
         * Lo publicado en el portal se mantiene hasta que se vuelva a emitir,
         * como en los demás módulos (ver ensurePublicado).
         */
        $this->pdo->prepare(
            "UPDATE participantes_cursos SET estatus = 'DEVUELTO' WHERE id = ?"
        )->execute([$id]);
        return ['status' => 'success', 'message' => 'Participante devuelto a Calidad. Conserva su código QR.'];
    }

    /**
     * ¿El QR del participante pudo salir impreso? Sí, si ya fue emitido o si
     * tiene algún documento generado (DC-3, diploma, certificado o credencial).
     */
    private function qrSalioImpreso(int $id, string $estatus): bool {
        if (in_array(strtoupper(trim($estatus)), ['EMITIDO', 'RETORNADO'], true)) return true;
        try {
            $st = $this->pdo->prepare("SELECT 1 FROM participantes_documentos WHERE participante_id = ? LIMIT 1");
            $st->execute([$id]);
            if ($st->fetchColumn()) return true;
        } catch (\Throwable $e) { return true; }   // ante la duda, no se libera
        try {
            $st = $this->pdo->prepare(
                "SELECT 1 FROM participantes_cursos WHERE id = ? AND COALESCE(credencial_url, '') <> ''"
            );
            $st->execute([$id]);
            if ($st->fetchColumn()) return true;
        } catch (\Throwable $e) { /* sin columna de credencial: no hay credencial */ }
        return false;
    }

    // ── Actualizar datos de empresa (para DC3) ────────────────
    public function actualizarEmpresa(array $payload, string $usuario): array {
        $id = (int)($payload['id'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID requerido.'];

        $chk = $this->pdo->prepare("SELECT id, empresa_nombre FROM participantes_cursos WHERE id = ?");
        $chk->execute([$id]);
        $part = $chk->fetch();
        if (!$part) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        // Garantizar columnas en clientes
        try {
            $this->pdo->exec("ALTER TABLE clientes
                ADD COLUMN IF NOT EXISTS rfc           VARCHAR(20)  DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS representante VARCHAR(200) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS direccion     VARCHAR(300) DEFAULT NULL");
        } catch (\Throwable $e) {}

        $campos = ['empresa_nombre', 'empresa_rfc', 'empresa_representante', 'empresa_direccion'];
        $sets   = [];
        $params = [];
        foreach ($campos as $c) {
            if (array_key_exists($c, $payload)) {
                $sets[]   = "`{$c}` = ?";
                $params[] = $payload[$c] === '' ? null : trim($payload[$c]);
            }
        }
        if (empty($sets)) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $params[] = $id;
        $this->pdo->prepare("UPDATE participantes_cursos SET " . implode(', ', $sets) . " WHERE id = ?")
            ->execute($params);

        // Persistir en catálogo de clientes
        $nombreEmpresa = $payload['empresa_nombre'] ?? $part['empresa_nombre'] ?? '';
        if ($nombreEmpresa) {
            $clienteRow = $this->pdo->prepare(
                "SELECT id FROM clientes WHERE UPPER(TRIM(nombre_cliente COLLATE utf8mb4_general_ci)) = UPPER(TRIM(?))"
            );
            $clienteRow->execute([$nombreEmpresa]);
            $cliente = $clienteRow->fetch();
            if ($cliente) {
                $cSets   = [];
                $cParams = [];
                if (array_key_exists('empresa_rfc', $payload)) {
                    $cSets[]   = 'rfc = ?';
                    $cParams[] = $payload['empresa_rfc'] === '' ? null : trim($payload['empresa_rfc']);
                }
                if (array_key_exists('empresa_representante', $payload)) {
                    $cSets[]   = 'representante = ?';
                    $cParams[] = $payload['empresa_representante'] === '' ? null : trim($payload['empresa_representante']);
                }
                if (array_key_exists('empresa_direccion', $payload)) {
                    $cSets[]   = 'direccion = ?';
                    $cParams[] = $payload['empresa_direccion'] === '' ? null : formatoDireccion($payload['empresa_direccion']);
                }
                if (array_key_exists('empresa_rep_trabajadores', $payload)) {
                    $cSets[]   = 'representante_trabajadores = ?';
                    $cParams[] = $payload['empresa_rep_trabajadores'] === '' ? null : trim($payload['empresa_rep_trabajadores']);
                }
                if (!empty($payload['empresa_logo'])) {
                    $logoVal = trim($payload['empresa_logo']);
                    // Accept base64 data URI (image/png, image/jpeg, etc.)
                    if (str_starts_with($logoVal, 'data:image/')) {
                        $cSets[]   = 'logo = ?';
                        $cParams[] = $logoVal;
                    }
                }
                if (!empty($cSets)) {
                    $cParams[] = $cliente['id'];
                    $this->pdo->prepare("UPDATE clientes SET " . implode(', ', $cSets) . " WHERE id = ?")
                        ->execute($cParams);
                }
            }
        }

        return ['status' => 'success', 'message' => 'Datos de empresa actualizados.'];
    }

    // ── Actualizar nombre y CURP extraídos por OCR ────────────
    public function actualizarDatosOCR(array $payload): array {
        $id     = (int)($payload['id'] ?? 0);
        $nombre = trim($payload['nombre_completo'] ?? '');
        $curp   = strtoupper(trim($payload['curp'] ?? ''));

        if (!$id) return ['status' => 'error', 'message' => 'ID requerido.'];
        if (!$nombre && !$curp) return ['status' => 'error', 'message' => 'Se requiere al menos nombre o CURP.'];

        if ($curp) {
            $curpCheck = validarCURPCompleta($curp);
            if (!$curpCheck['valida']) return ['status' => 'error', 'message' => $curpCheck['error']];
        }

        $sets = []; $vals = [];
        if ($nombre) { $sets[] = 'nombre_completo = ?'; $vals[] = $nombre; }
        if ($curp)   { $sets[] = 'curp = ?';            $vals[] = $curp;   }
        $vals[] = $id;

        $this->pdo->prepare("UPDATE participantes_cursos SET " . implode(', ', $sets) . " WHERE id = ?")
                  ->execute($vals);

        return ['status' => 'success'];
    }

    // ── Actualizar información personal básica ────────────
    public function actualizarInfoParticipante(array $payload, string $usuario): array {
        $id = (int)($payload['id'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID requerido.'];

        $chk = $this->pdo->prepare("SELECT id, correo FROM participantes_cursos WHERE id = ?");
        $chk->execute([$id]);
        $actual = $chk->fetch();
        if (!$actual) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        $allowed = ['nombre_completo', 'curp', 'puesto', 'telefono', 'correo', 'capacidad'];
        $sets    = [];
        $params  = [];

        foreach ($allowed as $field) {
            if (array_key_exists($field, $payload)) {
                $val = trim((string)($payload[$field] ?? ''));
                if ($field === 'curp' && $val !== '') {
                    $val = strtoupper($val);
                    $check = validarCURPCompleta($val);
                    if (!$check['valida']) return ['status' => 'error', 'message' => $check['error']];
                }
                if ($field === 'correo' && $val !== '') {
                    $val = strtolower($val);
                    // La misma regla estricta que guardarParticipante, sólo si
                    // cambió: la pantalla reenvía el correo guardado con cada
                    // corrección, y uno viejo que no la pasa no debe impedir
                    // corregir el nombre o la CURP.
                    if ($val !== strtolower(trim((string)($actual['correo'] ?? ''))) && !self::correoSimple($val)) {
                        return ['status' => 'error', 'message' => 'El correo no tiene un formato válido.'];
                    }
                }
                $sets[]   = "`{$field}` = ?";
                $params[] = $val === '' ? null : $val;
            }
        }
        // Cambio de curso: validar que exista en el catálogo
        if (array_key_exists('curso_id', $payload)) {
            $cursoId = (int)($payload['curso_id'] ?? 0);
            if ($cursoId <= 0) return ['status' => 'error', 'message' => 'Selecciona un curso válido.'];
            $chkC = $this->pdo->prepare("SELECT id FROM cursos WHERE id = ?");
            $chkC->execute([$cursoId]);
            if (!$chkC->fetch()) return ['status' => 'error', 'message' => 'El curso seleccionado no existe.'];
            $sets[]   = "`curso_id` = ?";
            $params[] = $cursoId;
        }
        /* Fecha del curso. Hasta ahora no había forma de corregirla: un
           participante retornado a Calidad con la fecha equivocada se quedaba
           con ella, y la fecha sale impresa en el DC-3, el diploma y el
           certificado. Se acepta dd/mm/aaaa o aaaa-mm-dd y debe ser una fecha
           que exista: 31/02 no pasa. */
        if (array_key_exists('fecha_curso', $payload)) {
            $fecha = $this->parseFecha(trim((string)($payload['fecha_curso'] ?? '')));
            [$a, $m, $d] = $fecha ? array_map('intval', explode('-', $fecha)) : [0, 0, 0];
            if (!$fecha || !checkdate($m, $d, $a)) {
                return ['status' => 'error', 'message' => 'La fecha del curso no es válida.'];
            }
            $ant = $this->pdo->prepare("SELECT fecha_curso FROM participantes_cursos WHERE id = ?");
            $ant->execute([$id]);
            $anterior = (string)$ant->fetchColumn();
            if (substr($anterior, 0, 10) !== $fecha) {
                $sets[]   = "`fecha_curso` = ?";
                $params[] = $fecha;
                error_log("[Personal] $usuario cambió la fecha del curso del participante $id: "
                        . ($anterior ?: 'sin fecha') . " → $fecha");
            }
        }
        // capacidad_na es booleano, manejo separado
        if (array_key_exists('capacidad_na', $payload)) {
            $sets[]   = "`capacidad_na` = ?";
            $params[] = $payload['capacidad_na'] ? 1 : 0;
        }
        if (empty($sets)) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $params[] = $id;
        $this->pdo->prepare("UPDATE participantes_cursos SET " . implode(', ', $sets) . " WHERE id = ?")
                  ->execute($params);

        return ['status' => 'success', 'message' => 'Información personal actualizada.'];
    }

    // ── Emitir documento y marcar como EMITIDO ─────────────
    public function emitirDocumentoPersonal(int $id, string $tipo, string|array $correoDestino, string $usuario, bool $enviarCredenciales = false): array {
        $this->ensureEstatusColumn();
        // Sólo se emite lo que Calidad aprobó y tiene QR: una lista vieja (otro
        // usuario lo devolvió) o una llamada directa emitían a un PENDIENTE,
        // que quedaba publicado y con su DC-3 sin QR.
        $bloqueo = $this->bloqueoEmision($id);
        if ($bloqueo) return $bloqueo;

        $resultado = $this->generarDocumento($id, $tipo, $usuario);
        if ($resultado['status'] !== 'success') return $resultado;

        // Emitir es generar y publicar; el correo es opcional y aparte. Por eso
        // aquí sí se marca antes de enviar: si el correo falla, el documento ya
        // está emitido y se avisa que el correo no salió.
        $this->pdo->prepare("UPDATE participantes_cursos SET estatus = 'EMITIDO', publicado = 1 WHERE id = ?")
            ->execute([$id]);

        // Normalise destination list
        $p     = $this->obtenerParticipante($id);
        $lista = is_array($correoDestino) ? $correoDestino : [$correoDestino];
        $lista = array_values(array_unique(array_filter(array_map('trim', $lista))));
        if (!$lista) $lista = [trim($p['correo'] ?? '')];
        $lista = array_values(array_filter($lista, fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL)));

        $avisos = [];
        if ($lista) {
            // Las credenciales sólo van al contacto de la empresa: en este
            // mismo correo si todos los destinatarios lo son; si no, aparte.
            $credenciales = [];
            if ($enviarCredenciales && $p) {
                $aviso = '';
                $credenciales = $this->credencialesSeguras($p, $aviso, $usuario);
                if ($aviso !== '') $avisos[] = $aviso;
            }
            $credJuntas = $credenciales && self::soloContactos($lista, (string)($credenciales['correo'] ?? ''));
            try {
                $env = $this->enviarDocumento($id, $tipo, $lista, $usuario, $credJuntas ? $credenciales : []);
            } catch (\Throwable $e) {
                $env = ['status' => 'error', 'message' => $e->getMessage()];
            }
            $resultado['correo_enviado'] = ($env['status'] ?? '') === 'success';
            if (!$resultado['correo_enviado']) {
                $avisos[] = 'El documento quedó emitido, pero el correo no salió: ' . ($env['message'] ?? 'error desconocido') . '.';
            } elseif ($credenciales && !$credJuntas) {
                $avisos[] = $this->enviarCredencialesAparte($credenciales, $p, $usuario);
            }
        }
        if ($avisos) $resultado['message'] = implode(' ', $avisos);

        return $resultado;
    }

    /**
     * Si el participante no se puede emitir todavía, la respuesta de error;
     * si se puede, null. Hace falta la aprobación de Calidad (o que ya esté
     * emitido) y un QR asignado.
     */
    private function bloqueoEmision(int $id): ?array {
        $st = $this->pdo->prepare("SELECT estatus, qr_codigo FROM participantes_cursos WHERE id = ?");
        $st->execute([$id]);
        $r = $st->fetch(PDO::FETCH_ASSOC);
        if (!$r) return ['status' => 'error', 'message' => 'Participante no encontrado.'];
        if (!in_array(strtoupper((string)$r['estatus']), ['APROBADO_CALIDAD', 'EMITIDO'], true)) {
            return ['status' => 'error', 'message' => 'El participante no está aprobado por Calidad: no se puede emitir.'];
        }
        if (trim((string)($r['qr_codigo'] ?? '')) === '') {
            return ['status' => 'error', 'message' => 'El participante no tiene código QR asignado: pídelo a Calidad antes de emitir.'];
        }
        return null;
    }

    /**
     * Genera (si hace falta) los 3 documentos del participante — DC-3, Diploma
     * y Certificado — y los envía TODOS en un solo correo con sus adjuntos.
     * Registra el/los correo(s) en el directorio para autocompletado futuro.
     */
    /**
     * Los documentos marcados en las casillas, validados y en orden fijo.
     * [] si no se mandó lista (quien llama decide el valor de siempre).
     */
    private static function tiposElegidos($lista): array {
        if (!is_array($lista)) return [];
        $lista = array_map(fn($t) => strtolower(trim((string)$t)), $lista);
        return array_values(array_filter(['dc3', 'diploma', 'certificado', 'credencial'],
                                         fn($t) => in_array($t, $lista, true)));
    }

    public function enviarTodosDocumentosPersonal(int $id, string|array $correoDestino, string $usuario, bool $enviarCredenciales = false, ?array $soloTipos = null): array {
        $this->ensureEstatusColumn();
        $p = $this->obtenerParticipante($id);
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];
        $bloqueo = $this->bloqueoEmision($id);
        if ($bloqueo) return $bloqueo;

        // Normalizar destinatarios (cae al correo del participante si no se indica)
        $lista = is_array($correoDestino) ? $correoDestino : [$correoDestino];
        $lista = array_values(array_unique(array_filter(array_map('trim', $lista))));
        if (!$lista) $lista = [trim($p['correo'] ?? '')];
        $lista = array_values(array_filter($lista, fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL)));
        if (!$lista) return ['status' => 'error', 'message' => 'Indica un correo de destino válido.'];

        if (!class_exists('PHPMailer\PHPMailer\PHPMailer'))
            return ['status' => 'error', 'message' => 'Servicio de correo no disponible en este servidor.'];

        // Generar cada documento y reunir sus rutas. Se incluye la Credencial
        // (los documentos que se "ven"); las versiones de impresión son el
        // mismo PDF, no un adjunto aparte.
        $tipos     = ['dc3' => 'Constancia DC-3', 'diploma' => 'Diploma', 'certificado' => 'Certificado', 'credencial' => 'Credencial'];
        // Sólo los que se marcaron; sin lista, los cuatro como siempre.
        if ($soloTipos !== null) {
            $elegidos = self::tiposElegidos($soloTipos);
            if (!$elegidos) return ['status' => 'error', 'message' => 'Marca al menos un documento para enviar.'];
            $tipos = array_intersect_key($tipos, array_flip($elegidos));
        }
        $adjuntos  = [];
        $faltantes = [];
        foreach ($tipos as $tipo => $label) {
            // Si se subió un PDF manualmente, ese se envía; si no, se genera.
            $urlDoc = $this->docManualPersonal($id, $tipo);
            if ($urlDoc === '') {
                $gen = $this->generarDocumento($id, $tipo, $usuario);
                if ($gen['status'] !== 'success' || empty($gen['url'])) { $faltantes[] = $label; continue; }
                $urlDoc = $gen['url'];
            }
            $ruta = $this->rutaEnUploads($urlDoc);
            if ($ruta !== '') {
                $adjuntos[] = ['ruta' => $ruta, 'nombre' => basename($ruta), 'tipo' => $tipo];
            } else {
                $faltantes[] = $label;
            }
        }
        if (!$adjuntos)
            return ['status' => 'error', 'message' => 'No se pudo generar ningún documento para enviar.'];

        // Credenciales opcionales, sólo para el contacto de la empresa: en este
        // mismo correo si todos los destinatarios lo son; si no, en uno aparte
        // al contacto. Un fallo aquí ya no impide que salga el correo.
        $credenciales = [];
        $avisoCred    = '';
        if ($enviarCredenciales) {
            $credenciales = $this->credencialesSeguras($p, $avisoCred, $usuario);
        }
        $credJuntas = $credenciales && self::soloContactos($lista, (string)($credenciales['correo'] ?? ''));

        $nombre = $p['nombre_completo'] ?? 'Participante';
        try {
            $mail = new PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            foreach ($lista as $e) $mail->addAddress($e);
            $mail->Subject = 'Documentos de Capacitación — AVBA Inspections';
            $mail->isHTML(true);
            $nombresDocs = array_values(array_map(fn($l) => str_replace('Constancia ', '', $l), $tipos));
            $listaDocs   = count($nombresDocs) > 1
                ? implode(', ', array_slice($nombresDocs, 0, -1)) . ' y ' . end($nombresDocs)
                : ($nombresDocs[0] ?? 'Documentos');
            $mail->Body    = $this->plantillaCorreoPersonal($nombre, $listaDocs, $p['curso_nombre'] ?? '',
                                                            $credJuntas ? $credenciales : []);
            foreach ($adjuntos as $a) $mail->addAttachment($a['ruta'], $a['nombre']);
            enviarYRegistrar($this->pdo, $mail, ['modulo' => 'personal', 'registro_id' => (int)$id, 'usuario' => $usuario]);
            if (class_exists('Huella')) {
                foreach ($adjuntos as $a) {
                    Huella::enviado($this->pdo, 'personal', $id, strtoupper($a['tipo']), $usuario, implode(', ', $lista));
                }
            }
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al enviar correo: ' . $e->getMessage()
                . ' El participante no se marcó como emitido; puedes reintentar el envío.'];
        }

        // Se marca emitido hasta que el correo salió con al menos un documento:
        // antes se marcaba primero, y si el correo fallaba el participante ya
        // contaba como emitido y se veía en el portal.
        $this->pdo->prepare("UPDATE participantes_cursos SET estatus = 'EMITIDO', publicado = 1 WHERE id = ?")->execute([$id]);

        // Registrar los correos en el directorio para consultas futuras
        directorioCorreosRegistrar($this->pdo, $lista, $nombre);

        if ($credenciales && !$credJuntas) {
            $avisoCred = $this->enviarCredencialesAparte($credenciales, $p, $usuario);
        }

        $enviados = implode(', ', $lista);
        $msg = count($adjuntos) . ' documento(s) enviados a ' . $enviados . '.';
        if ($faltantes) $msg .= ' No se pudo incluir: ' . implode(', ', $faltantes) . '.';
        if ($avisoCred !== '') $msg .= ' ' . $avisoCred;
        $r = ['status' => 'success', 'message' => $msg];
        // Lo de las credenciales también aparte: la pantalla lo deja fijo.
        if ($avisoCred !== '') $r['aviso_credenciales'] = $avisoCred;
        return $r;
    }

    private function ensureMigration013Columns(): void {
        try {
            $cols = $this->pdo->query("SHOW COLUMNS FROM usuarios LIKE 'registro_stps'")->fetchAll();
            if (empty($cols)) {
                $this->pdo->exec("ALTER TABLE usuarios ADD COLUMN registro_stps VARCHAR(100) NULL");
            }
        } catch (\Throwable $e) {}
        try {
            $cols = $this->pdo->query("SHOW COLUMNS FROM clientes LIKE 'logo'")->fetchAll();
            if (empty($cols)) {
                $this->pdo->exec("ALTER TABLE clientes ADD COLUMN logo LONGTEXT NULL");
            }
        } catch (\Throwable $e) {}
        try {
            $cols = $this->pdo->query("SHOW COLUMNS FROM clientes LIKE 'representante_trabajadores'")->fetchAll();
            if (empty($cols)) {
                $this->pdo->exec("ALTER TABLE clientes ADD COLUMN representante_trabajadores VARCHAR(300) NULL");
            }
        } catch (\Throwable $e) {}
    }

    private function ensureEstatusColumn(): void {
        try {
            $this->pdo->exec("ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS estatus VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE'");
        } catch (\PDOException $e) { /* column already exists */ }
    }

    private function ensureQrColumn(): void {
        try {
            $this->pdo->exec("ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS qr_codigo VARCHAR(20) NULL");
        } catch (\PDOException $e) { /* column already exists */ }
    }

    private function ensureParticipanteColumns(): void {
        try {
            $this->pdo->exec("ALTER TABLE participantes_cursos
                ADD COLUMN IF NOT EXISTS empresa_rfc           VARCHAR(20)  DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS empresa_representante VARCHAR(200) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS empresa_direccion     VARCHAR(300) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS capacidad             VARCHAR(100) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS capacidad_na          TINYINT(1)   NOT NULL DEFAULT 0,
                ADD COLUMN IF NOT EXISTS correo                VARCHAR(200) DEFAULT NULL");
        } catch (\Throwable $e) {}

        // La CURP es opcional en el sistema (hay participantes que no la
        // traen), pero la columna nació NOT NULL: relajarla evita que el
        // registro reviente con un error interno.
        try {
            $this->pdo->exec("ALTER TABLE participantes_cursos MODIFY curp VARCHAR(18) NULL");
        } catch (\Throwable $e) {}

        // Estas dos van comprobando information_schema y no con ADD COLUMN IF
        // NOT EXISTS como las de arriba: esa forma sólo existe en MariaDB y en
        // MySQL 8 el ALTER entero falla en silencio, así que la columna nunca
        // llegaría a crearse.
        $extra = [
            // Quién firma por los trabajadores. Hasta ahora salía sólo del
            // catálogo de clientes, así que una empresa que no estuviera dada
            // de alta ahí dejaba ese recuadro de la DC-3 en blanco.
            'empresa_rep_trabajadores' => 'VARCHAR(200) NULL',
            // Empleado de AVBA al que pertenece este registro, cuando la
            // capacitación es de personal propio y no de un cliente.
            'avba_personal_id'         => 'INT NULL',
            // De dónde salió el registro (PARTICIPANTE = auto-registro con el
            // código del curso, EXAMEN = aprobó la evaluación en línea). Antes
            // se sabía por usuario_registro, que ahora guarda al instructor de
            // la sesión para que su DC-3 salga con él.
            'origen_registro'          => 'VARCHAR(20) NULL',
        ];
        foreach ($extra as $col => $tipo) {
            try {
                if (!columnaExiste($this->pdo, 'participantes_cursos', $col)) {
                    $this->pdo->exec("ALTER TABLE participantes_cursos ADD COLUMN `$col` $tipo");
                }
            } catch (\Throwable $e) {
                error_log("[Personal] columna $col: " . $e->getMessage());
            }
        }
    }

    // ══════════════════════════════════════════════════════
    //  CURSOS
    // ══════════════════════════════════════════════════════

    public function listarCursos(): array {
        $this->ensureTextoCertificadoColumn();
        $stmt = $this->pdo->query(
            "SELECT id, nombre, duracion_horas, area_tematica, activo,
                    COALESCE(texto_certificado,'') AS texto_certificado,
                    DATE_FORMAT(fecha_creacion,'%d/%m/%Y') AS fecha_creacion
             FROM cursos ORDER BY nombre"
        );
        return $stmt->fetchAll();
    }

    public function guardarCurso(array $payload, string $usuario): array {
        $this->ensureTextoCertificadoColumn();
        $id = (int)($payload['id'] ?? 0);

        if (!trim($payload['nombre'] ?? ''))
            return ['status' => 'error', 'message' => 'El nombre del curso es obligatorio.'];
        if (empty($payload['duracion_horas']) || (float)$payload['duracion_horas'] <= 0)
            return ['status' => 'error', 'message' => 'La duración en horas debe ser mayor a 0.'];
        if (!trim($payload['area_tematica'] ?? ''))
            return ['status' => 'error', 'message' => 'El área temática es obligatoria.'];

        $textoCert = trim($payload['texto_certificado'] ?? '') ?: null;

        if ($id) {
            $this->pdo->prepare(
                "UPDATE cursos SET nombre=?, duracion_horas=?, area_tematica=?, activo=?, texto_certificado=? WHERE id=?"
            )->execute([
                trim($payload['nombre']),
                (float)$payload['duracion_horas'],
                trim($payload['area_tematica']),
                isset($payload['activo']) ? (int)(bool)$payload['activo'] : 1,
                $textoCert,
                $id,
            ]);
        } else {
            $this->pdo->prepare(
                "INSERT INTO cursos (nombre, duracion_horas, area_tematica, texto_certificado, creado_por) VALUES (?,?,?,?,?)"
            )->execute([
                trim($payload['nombre']),
                (float)$payload['duracion_horas'],
                trim($payload['area_tematica']),
                $textoCert,
                $usuario,
            ]);
            $id = (int)$this->pdo->lastInsertId();
        }

        return ['status' => 'success', 'id' => $id];
    }

    private function ensureTextoCertificadoColumn(): void {
        try {
            $cols = $this->pdo->query("SHOW COLUMNS FROM cursos LIKE 'texto_certificado'")->fetchAll();
            if (empty($cols)) {
                $this->pdo->exec("ALTER TABLE cursos ADD COLUMN texto_certificado VARCHAR(500) NULL AFTER area_tematica");
            }
        } catch (\Throwable $e) {}
    }

    public function eliminarCurso(int $id): array {
        // Verificar que no tenga participantes
        $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM participantes_cursos WHERE curso_id = ?");
        $stmt->execute([$id]);
        if ($stmt->fetchColumn() > 0)
            return ['status' => 'error', 'message' => 'No se puede eliminar: el curso tiene participantes registrados.'];

        $this->pdo->prepare("DELETE FROM cursos WHERE id = ?")->execute([$id]);
        return ['status' => 'success'];
    }

    // ══════════════════════════════════════════════════════
    //  OCUPACIONES ESPECÍFICAS
    // ══════════════════════════════════════════════════════

    public function listarOcupaciones(): array {
        $stmt = $this->pdo->query(
            "SELECT id, nombre, activo FROM ocupaciones_especificas WHERE activo = 1 ORDER BY nombre"
        );
        return $stmt->fetchAll();
    }

    public function listarOcupacionesAdmin(): array {
        $stmt = $this->pdo->query(
            "SELECT id, nombre, activo FROM ocupaciones_especificas ORDER BY nombre"
        );
        return $stmt->fetchAll();
    }

    public function guardarOcupacion(array $payload): array {
        $id = (int)($payload['id'] ?? 0);

        if (!trim($payload['nombre'] ?? ''))
            return ['status' => 'error', 'message' => 'El nombre de la ocupación es obligatorio.'];

        if ($id) {
            $this->pdo->prepare(
                "UPDATE ocupaciones_especificas SET nombre=?, activo=? WHERE id=?"
            )->execute([
                trim($payload['nombre']),
                isset($payload['activo']) ? (int)(bool)$payload['activo'] : 1,
                $id,
            ]);
        } else {
            $this->pdo->prepare(
                "INSERT INTO ocupaciones_especificas (nombre) VALUES (?)"
            )->execute([trim($payload['nombre'])]);
            $id = (int)$this->pdo->lastInsertId();
        }

        return ['status' => 'success', 'id' => $id];
    }

    private function ensureClientesOcupacionesTable(): void {
        try {
            $this->pdo->exec("CREATE TABLE IF NOT EXISTS clientes_ocupaciones (
                cliente_id   INT NOT NULL,
                ocupacion_id INT NOT NULL,
                orden        TINYINT NOT NULL DEFAULT 1,
                PRIMARY KEY (cliente_id, ocupacion_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        } catch (\Throwable $e) {}
    }

    // ══════════════════════════════════════════════════════
    //  CATÁLOGO DE EMPRESAS (para DC-3)
    // ══════════════════════════════════════════════════════

    public function listarEmpresas(): array {
        $this->ensureMigration013Columns();
        try {
            $this->pdo->exec("ALTER TABLE clientes
                ADD COLUMN IF NOT EXISTS rfc              VARCHAR(20)  DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS representante    VARCHAR(200) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS direccion        VARCHAR(300) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS correo_contacto  VARCHAR(200) DEFAULT NULL");
        } catch (\Throwable $e) {}

        $this->ensureClientesOcupacionesTable();

        $stmt = $this->pdo->query(
            "SELECT id, nombre_cliente, primera_parte,
                    COALESCE(rfc,'') AS rfc,
                    COALESCE(representante,'') AS representante,
                    COALESCE(representante_trabajadores,'') AS representante_trabajadores,
                    COALESCE(direccion,'') AS direccion,
                    COALESCE(correo_contacto,'') AS correo_contacto,
                    (logo IS NOT NULL AND logo <> '') AS tiene_logo
             FROM clientes ORDER BY nombre_cliente"
        );
        $rows = $stmt->fetchAll();

        if (!empty($rows)) {
            $ids = implode(',', array_map('intval', array_column($rows, 'id')));
            try {
                $ocStmt = $this->pdo->query(
                    "SELECT co.cliente_id, o.id AS ocupacion_id, o.nombre AS ocupacion_nombre
                     FROM clientes_ocupaciones co
                     JOIN ocupaciones_especificas o ON o.id = co.ocupacion_id
                     WHERE co.cliente_id IN ({$ids})
                     ORDER BY co.cliente_id, co.orden"
                );
                $ocMap = [];
                foreach ($ocStmt->fetchAll() as $oc) {
                    $ocMap[$oc['cliente_id']][] = [
                        'id'     => (int)$oc['ocupacion_id'],
                        'nombre' => $oc['ocupacion_nombre'],
                    ];
                }
            } catch (\Throwable $e) { $ocMap = []; }
            foreach ($rows as &$row) {
                $row['ocupaciones'] = $ocMap[$row['id']] ?? [];
            }
            unset($row);
        }
        return $rows;
    }

    /**
     * Forma simple de un correo de empresa, la misma regla de Calidad
     * (normalizarCorreos) y de la pantalla de Certificaciones
     * (RE_CORREO_SIMPLE): FILTER_VALIDATE_EMAIL admite comillas, apóstrofos y
     * llaves, y estos correos se pintan en pantallas y viajan en los envíos.
     * $c ya en minúsculas.
     */
    private static function correoSimple(string $c): bool {
        return (bool)filter_var($c, FILTER_VALIDATE_EMAIL)
            && preg_match('/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/', $c) === 1;
    }

    /**
     * "A@x.com; b@y.mx, a@x.com" → "a@x.com,b@y.mx" (minúsculas, sin repetir).
     * null si alguno no cumple correoSimple; en $malo queda cuál, para avisar.
     */
    private static function normalizarCorreos(string $texto, string &$malo = ''): ?string {
        $lista = [];
        foreach (preg_split('/[\s,;]+/', mb_strtolower(trim($texto))) ?: [] as $c) {
            if ($c === '') continue;
            if (!self::correoSimple($c)) { $malo = $c; return null; }
            $lista[$c] = true;
        }
        return implode(',', array_keys($lista));
    }

    public function guardarEmpresaDC3(array $payload): array {
        $this->ensureMigration013Columns();
        try {
            $this->pdo->exec("ALTER TABLE clientes
                ADD COLUMN IF NOT EXISTS rfc              VARCHAR(20)  DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS representante    VARCHAR(200) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS direccion        VARCHAR(300) DEFAULT NULL,
                ADD COLUMN IF NOT EXISTS correo_contacto  VARCHAR(200) DEFAULT NULL");
        } catch (\Throwable $e) {}

        $id      = (int)($payload['id'] ?? 0);
        $nombre  = textoEstandar($payload['nombre_cliente'] ?? '');
        if (!$nombre) return ['status' => 'error', 'message' => 'El nombre de la empresa es obligatorio.'];

        $rfc     = strtoupper(preg_replace('/[^A-Z0-9&Ñ]/iu', '', $payload['rfc'] ?? '')) ?: null;
        $rep     = textoEstandar($payload['representante'] ?? '') ?: null;
        $repTrab = textoEstandar($payload['representante_trabajadores'] ?? '') ?: null;
        $dir     = formatoDireccion($payload['direccion'] ?? '') ?: null;

        // Correo(s) de contacto, separados por coma: a ellos (y sólo a ellos)
        // manda Certificaciones el usuario y la contraseña del portal. Antes se
        // guardaba cualquier texto; ahora cada uno pasa la regla estricta de
        // Calidad, y se guardan en minúsculas, sin repetir y separados por ','.
        $malo   = '';
        $correo = is_scalar($payload['correo_contacto'] ?? '')
            ? self::normalizarCorreos((string)($payload['correo_contacto'] ?? ''), $malo) : null;
        if ($correo === null) {
            return ['status' => 'error', 'message' => 'El correo de contacto'
                . ($malo !== '' ? ' «' . mb_substr($malo, 0, 80) . '»' : '')
                . ' no es válido. Si son varios, sepáralos con comas.'];
        }
        if (mb_strlen($correo) > 200) {
            return ['status' => 'error', 'message' => 'Los correos de contacto no caben: son 200 caracteres en total como máximo.'];
        }
        $correo = $correo !== '' ? $correo : null;

        $logo = null;
        if (!empty($payload['logo']) && str_starts_with(trim($payload['logo']), 'data:image/')) {
            $logo = trim($payload['logo']);
        }

        if ($id) {
            // Assign primera_parte if the existing record has none
            $existing = $this->pdo->prepare("SELECT nombre_cliente, primera_parte FROM clientes WHERE id=?");
            $existing->execute([$id]);
            $exRow = $existing->fetch();

            // Cambiar el nombre desde aquí sólo renombraría el catálogo y
            // dejaría el nombre viejo copiado en los registros ya existentes.
            // Si hay registros vinculados se exige usar el renombrado, que
            // propaga el cambio a todos los módulos.
            if ($exRow && textoEstandar($exRow['nombre_cliente']) !== $nombre) {
                $anterior = textoEstandar($exRow['nombre_cliente']);
                foreach ($this->refsEmpresaExistentes() as [$tabla, $col, $etiqueta]) {
                    try {
                        $s = $this->pdo->prepare("SELECT COUNT(*) FROM `$tabla` WHERE UPPER(TRIM(`$col`)) = ?");
                        $s->execute([$anterior]);
                        if ($s->fetchColumn() > 0) {
                            return ['status' => 'error', 'requiere_renombrado' => true, 'message' =>
                                'La empresa ya tiene registros a su nombre. Usa el botón "Renombrar" para cambiarlo y actualizar todos los registros existentes.'];
                        }
                    } catch (\Throwable $e) {}
                }
            }

            $sets = 'nombre_cliente=?, rfc=?, representante=?, representante_trabajadores=?, direccion=?, correo_contacto=?';
            $vals = [$nombre, $rfc, $rep, $repTrab, $dir, $correo];
            if (empty($exRow['primera_parte'])) {
                $maxRow  = $this->pdo->query("SELECT MAX(CAST(primera_parte AS UNSIGNED)) AS max_id FROM clientes")->fetch();
                $primera = max((int)($maxRow['max_id'] ?? 45154), 45154) + 1;
                $sets .= ', primera_parte=?';
                $vals[] = $primera;
            }
            if ($logo !== null) { $sets .= ', logo=?'; $vals[] = $logo; }
            $vals[] = $id;
            $this->pdo->prepare("UPDATE clientes SET {$sets} WHERE id=?")->execute($vals);
        } else {
            $chk = $this->pdo->prepare("SELECT id FROM clientes WHERE UPPER(TRIM(nombre_cliente)) = UPPER(TRIM(?))");
            $chk->execute([$nombre]);
            if ($chk->fetch()) {
                return ['status' => 'error', 'message' => 'Ya existe una empresa con ese nombre.'];
            }
            $maxRow  = $this->pdo->query("SELECT MAX(CAST(primera_parte AS UNSIGNED)) AS max_id FROM clientes")->fetch();
            $primera = max((int)($maxRow['max_id'] ?? 45154), 45154) + 1;

            $this->pdo->prepare(
                "INSERT INTO clientes (nombre_cliente, primera_parte, rfc, representante,
                 representante_trabajadores, direccion, correo_contacto, logo) VALUES (?,?,?,?,?,?,?,?)"
            )->execute([$nombre, $primera, $rfc, $rep, $repTrab, $dir, $correo, $logo]);
            $id = (int)$this->pdo->lastInsertId();
        }

        // Sync occupations (up to 5)
        $this->ensureClientesOcupacionesTable();
        $rawIds  = $payload['ocupacion_ids'] ?? [];
        $ocupIds = array_slice(
            array_values(array_filter(
                array_map('intval', is_array($rawIds) ? $rawIds : []),
                fn($v) => $v > 0
            )),
            0, 5
        );
        try {
            $this->pdo->prepare("DELETE FROM clientes_ocupaciones WHERE cliente_id=?")->execute([$id]);
            foreach ($ocupIds as $ord => $oid) {
                $this->pdo->prepare(
                    "INSERT IGNORE INTO clientes_ocupaciones (cliente_id, ocupacion_id, orden) VALUES (?,?,?)"
                )->execute([$id, $oid, $ord + 1]);
            }
        } catch (\Throwable $e) {}

        return ['status' => 'success', 'id' => $id];
    }

    public function eliminarEmpresaDC3(int $id): array {
        $chk = $this->pdo->prepare("SELECT nombre_cliente FROM clientes WHERE id=?");
        $chk->execute([$id]);
        $row = $chk->fetch();
        if (!$row) return ['status' => 'error', 'message' => 'Empresa no encontrada.'];

        $nombre = textoEstandar($row['nombre_cliente']);
        foreach ($this->refsEmpresaExistentes() as [$tabla, $col, $etiqueta]) {
            try {
                $s = $this->pdo->prepare("SELECT COUNT(*) FROM `$tabla` WHERE UPPER(TRIM(`$col`)) = ?");
                $s->execute([$nombre]);
                if ($s->fetchColumn() > 0)
                    return ['status' => 'error', 'message' => "No se puede eliminar: la empresa tiene registros vinculados en $etiqueta."];
            } catch (\Throwable $e) {}
        }

        $this->pdo->prepare("DELETE FROM clientes WHERE id=?")->execute([$id]);
        return ['status' => 'success'];
    }

    // ══════════════════════════════════════════════════════════
    //  RENOMBRAR EMPRESA
    // ══════════════════════════════════════════════════════════
    //  El vínculo real entre una empresa y sus registros es el número de
    //  control (`primera_parte`-consecutivo) y el `id_cliente` del usuario del
    //  portal; el nombre está sólo COPIADO en cada módulo para mostrarlo e
    //  imprimirlo. Por eso se puede reescribir el texto en todas las tablas sin
    //  tocar folios, QR, accesos ni la propiedad de los documentos.
    //
    //  Tabla, columna con la copia del nombre y etiqueta para el usuario.
    private const EMPRESA_REFS = [
        ['equipos',              'cliente',        'Maquinaria y equipos'],
        ['arneses_sesiones',     'cliente',        'Arneses y líneas de vida'],
        ['accesorios_sesiones',  'cliente',        'Accesorios de izaje'],
        ['pnd_inspecciones',     'cliente',        'Pruebas no destructivas'],
        ['participantes_cursos', 'empresa_nombre', 'Participantes de cursos'],
        ['sesion_empresas',      'nombre_empresa', 'Sesiones de captura'],
        ['historico_envios',     'cliente',        'Histórico de envíos'],
    ];

    /** Descarta de EMPRESA_REFS lo que no exista en esta base de datos. */
    private function refsEmpresaExistentes(): array {
        $out = [];
        foreach (self::EMPRESA_REFS as $ref) {
            try {
                // Falla si la tabla o la columna no existen; no lee ninguna fila.
                $this->pdo->query("SELECT `{$ref[1]}` FROM `{$ref[0]}` LIMIT 0");
                $out[] = $ref;
            } catch (\Throwable $e) {
                // Módulo no instalado en esta base: se ignora.
            }
        }
        return $out;
    }

    /**
     * Cambia el nombre de una empresa y propaga el cambio a todos los registros
     * que ya lo tenían copiado.
     *
     * Con `aplicar` falso sólo devuelve el alcance (cuántos registros de cada
     * módulo cambiarían) para poder confirmarlo antes de escribir nada.
     */
    public function renombrarEmpresa(array $payload): array {
        $id      = (int)($payload['id'] ?? 0);
        $nuevo   = textoEstandar($payload['nombre_nuevo'] ?? '');
        $aplicar = !empty($payload['aplicar']);

        if (!$id)             return ['status' => 'error', 'message' => 'Empresa no válida.'];
        if ($nuevo === '')    return ['status' => 'error', 'message' => 'El nuevo nombre es obligatorio.'];
        if (mb_strlen($nuevo) > 150)
            return ['status' => 'error', 'message' => 'El nombre no puede exceder 150 caracteres.'];

        $st = $this->pdo->prepare("SELECT id, nombre_cliente, primera_parte FROM clientes WHERE id = ?");
        $st->execute([$id]);
        $emp = $st->fetch();
        if (!$emp) return ['status' => 'error', 'message' => 'Empresa no encontrada.'];

        $actual  = (string)$emp['nombre_cliente'];
        $anterior = textoEstandar($actual);
        if ($anterior === $nuevo)
            return ['status' => 'error', 'message' => 'El nombre nuevo es igual al actual.'];

        // Si el nombre ya pertenece a otra empresa esto sería una fusión, no un
        // renombrado: cada empresa tiene su propia serie de folios y su propio
        // acceso al portal, así que se rechaza.
        $dup = $this->pdo->prepare(
            "SELECT id FROM clientes WHERE UPPER(TRIM(nombre_cliente)) = ? AND id <> ? LIMIT 1"
        );
        $dup->execute([$nuevo, $id]);
        if ($dup->fetch())
            return ['status' => 'error', 'message' =>
                'Ya existe otra empresa registrada con ese nombre. Renombrar no fusiona empresas: cada una conserva su propia serie de folios y su propio acceso al portal.'];

        $refs = $this->refsEmpresaExistentes();

        // Alcance
        $detalle = [];
        $total   = 0;
        foreach ($refs as [$tabla, $col, $etiqueta]) {
            try {
                $q = $this->pdo->prepare("SELECT COUNT(*) FROM `$tabla` WHERE UPPER(TRIM(`$col`)) = ?");
                $q->execute([$anterior]);
                $n = (int)$q->fetchColumn();
            } catch (\Throwable $e) { continue; }
            if ($n > 0) {
                $detalle[] = ['modulo' => $etiqueta, 'registros' => $n];
                $total    += $n;
            }
        }

        // Cuenta del portal: su nombre visible también es el de la empresa.
        $idsCliente = [];
        if (($emp['primera_parte'] ?? '') !== '') {
            $pp = (string)$emp['primera_parte'];
            $idsCliente = array_values(array_unique([$pp, str_pad($pp, 5, '0', STR_PAD_LEFT)]));
        }
        $usuariosPortal = 0;
        if ($idsCliente) {
            try {
                $ph = implode(',', array_fill(0, count($idsCliente), '?'));
                $q  = $this->pdo->prepare(
                    "SELECT COUNT(*) FROM usuarios
                     WHERE rol = 'CLIENTE' AND id_cliente IN ($ph) AND UPPER(TRIM(nombre)) = ?"
                );
                $q->execute([...$idsCliente, $anterior]);
                $usuariosPortal = (int)$q->fetchColumn();
            } catch (\Throwable $e) {}
        }

        if (!$aplicar) {
            return [
                'status'          => 'success',
                'modo'            => 'preview',
                'nombre_actual'   => $actual,
                'nombre_nuevo'    => $nuevo,
                'detalle'         => $detalle,
                'total'           => $total,
                'usuarios_portal' => $usuariosPortal,
            ];
        }

        $aplicados = [];
        $cambiados = 0;
        $this->pdo->beginTransaction();
        try {
            foreach ($refs as [$tabla, $col, $etiqueta]) {
                $u = $this->pdo->prepare("UPDATE `$tabla` SET `$col` = ? WHERE UPPER(TRIM(`$col`)) = ?");
                $u->execute([$nuevo, $anterior]);
                $n = $u->rowCount();
                if ($n > 0) {
                    $aplicados[] = ['modulo' => $etiqueta, 'registros' => $n];
                    $cambiados  += $n;
                }
            }
            $this->pdo->prepare("UPDATE clientes SET nombre_cliente = ? WHERE id = ?")
                      ->execute([$nuevo, $id]);
            if ($idsCliente) {
                $ph = implode(',', array_fill(0, count($idsCliente), '?'));
                $this->pdo->prepare(
                    "UPDATE usuarios SET nombre = ?
                     WHERE rol = 'CLIENTE' AND id_cliente IN ($ph) AND UPPER(TRIM(nombre)) = ?"
                )->execute([$nuevo, ...$idsCliente, $anterior]);
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log('[renombrarEmpresa] ' . $e->getMessage());
            return ['status' => 'error', 'message' =>
                'No se pudo completar el renombrado; no se modificó ningún registro.'];
        }

        return [
            'status'        => 'success',
            'modo'          => 'aplicado',
            'nombre_actual' => $actual,
            'nombre_nuevo'  => $nuevo,
            'detalle'       => $aplicados,
            'total'         => $cambiados,
            'message'       => "Empresa renombrada. Se actualizaron $cambiados registro(s).",
        ];
    }

    public function listarUsuariosInstructor(): array {
        // Se incluye la firma para que quien elija al inspector sepa si tiene
        // una registrada: sin ella el documento sale sólo con el nombre.
        $stmt = $this->pdo->query(
            "SELECT usuario, COALESCE(nombre, usuario) AS nombre, rol,
                    COALESCE(firma_imagen,'') AS firma_imagen
             FROM usuarios WHERE rol = 'INSPECTOR' ORDER BY nombre"
        );
        return ['status' => 'success', 'data' => $stmt->fetchAll()];
    }

    public function cambiarInstructorSesion(array $payload): array {
        $ids = array_values(array_filter(
            array_map('intval', $payload['ids'] ?? []),
            fn($v) => $v > 0
        ));
        $instructor = trim($payload['instructor'] ?? '');
        if (empty($ids))  return ['status' => 'error', 'message' => 'No hay participantes seleccionados.'];
        if (!$instructor) return ['status' => 'error', 'message' => 'Selecciona un instructor.'];

        $chk = $this->pdo->prepare("SELECT usuario FROM usuarios WHERE usuario = ?");
        $chk->execute([$instructor]);
        if (!$chk->fetch()) return ['status' => 'error', 'message' => 'El instructor seleccionado no existe.'];

        $ph = implode(',', array_fill(0, count($ids), '?'));
        $this->pdo->prepare(
            "UPDATE participantes_cursos SET usuario_registro=? WHERE id IN ({$ph})"
        )->execute([$instructor, ...$ids]);

        return ['status' => 'success', 'message' => count($ids) . ' participante(s) actualizados.'];
    }

    // ── Cambiar el curso de todos los participantes de una sesión ──
    public function cambiarCursoSesion(array $payload): array {
        $ids = array_values(array_filter(
            array_map('intval', $payload['ids'] ?? []),
            fn($v) => $v > 0
        ));
        $cursoId = (int)($payload['curso_id'] ?? 0);
        if (empty($ids))    return ['status' => 'error', 'message' => 'No hay participantes en la sesión.'];
        if ($cursoId <= 0)  return ['status' => 'error', 'message' => 'Selecciona un curso válido.'];

        $chk = $this->pdo->prepare("SELECT id FROM cursos WHERE id = ?");
        $chk->execute([$cursoId]);
        if (!$chk->fetch()) return ['status' => 'error', 'message' => 'El curso seleccionado no existe.'];

        $ph = implode(',', array_fill(0, count($ids), '?'));
        $this->pdo->prepare(
            "UPDATE participantes_cursos SET curso_id=? WHERE id IN ({$ph})"
        )->execute([$cursoId, ...$ids]);

        return ['status' => 'success', 'message' => 'Curso actualizado en ' . count($ids) . ' participante(s).'];
    }

    public function eliminarOcupacion(int $id): array {
        $stmt = $this->pdo->prepare(
            "SELECT COUNT(*) FROM participantes_cursos WHERE ocupacion_id = ?"
        );
        $stmt->execute([$id]);
        if ($stmt->fetchColumn() > 0)
            return ['status' => 'error', 'message' => 'No se puede eliminar: hay participantes con esta ocupación.'];

        $this->pdo->prepare("DELETE FROM ocupaciones_especificas WHERE id = ?")->execute([$id]);
        return ['status' => 'success'];
    }

    // ══════════════════════════════════════════════════════
    //  GENERACIÓN DE DOCUMENTOS
    // ══════════════════════════════════════════════════════

    public function generarDocumento(int $id, string $tipo, string $usuario, bool $sinSellos = false): array {
        try {
            $p = $this->obtenerParticipante($id);
        } catch (\Throwable $e) {
            error_log('[AVBA] obtenerParticipante error: ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
            return ['status' => 'error', 'message' => 'Error al cargar datos del participante: ' . $e->getMessage()];
        }
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        $tiposValidos = ['dc3', 'diploma', 'certificado', 'credencial'];
        if (!in_array($tipo, $tiposValidos, true))
            return ['status' => 'error', 'message' => 'Tipo de documento no valido.'];

        // El documento que se guarda (el que se envía y ve el cliente) sólo
        // existe tras la aprobación de Calidad: una llamada directa generaba la
        // DC-3 de un PENDIENTE, sin QR. La versión sin sellos no se guarda y
        // sirve de vista previa, así que no se restringe.
        if (!$sinSellos && !in_array(strtoupper(trim((string)($p['estatus'] ?? ''))), ['APROBADO_CALIDAD', 'EMITIDO'], true)) {
            return ['status' => 'error', 'message' => 'El participante no está aprobado por Calidad: sus documentos se generan después de la aprobación.'];
        }

        // Si hay un PDF reemplazado manualmente para este documento, ese manda
        $manual = $this->docManualPersonal($id, $tipo);
        if ($manual !== '') {
            if (!$sinSellos && class_exists('Huella')) {
                Huella::emitido($this->pdo, 'personal', $id, strtoupper($tipo), $usuario, $manual, 'manual', true);
            }
            return ['status' => 'success', 'url' => $manual];
        }

        if (!class_exists('Dompdf\Dompdf')) {
            return ['status' => 'error', 'message' => 'Dompdf no disponible. Instala las dependencias del proyecto.'];
        }

        // QR generado internamente (sin red) para incrustarlo en el PDF
        $qrB64 = '';
        if (!empty($p['qr_codigo']) && defined('SITE_URL')) {
            $qrB64 = qrDataUri(textoQR($p['qr_codigo']), 120, 2);
        }

        try {
            $html = match($tipo) {
                'dc3'         => $this->htmlDC3($p, $qrB64),
                'certificado' => $this->htmlCertificado($p, $qrB64, $sinSellos),
                'credencial'  => $this->htmlCredencial($p, $qrB64),
                default       => $this->htmlDiploma($p, $qrB64),
            };
            $folio = 'PART-' . str_pad((string)$id, 5, '0', STR_PAD_LEFT);
            if ($tipo === 'diploma') {
                $url = $this->htmlToPdfMpdf($html, $folio, 'DIPLOMA', 'A4-L');
            } elseif ($tipo === 'certificado') {
                $url = $this->htmlToPdfMpdf($html, $folio, 'CERT', 'A4');
            } elseif ($tipo === 'credencial') {
                $url = $this->htmlToPdfMpdf($html, $folio, 'CRED', [86, 133]);
            } else {
                $url = $this->htmlToPdfMpdf($html, $folio, 'DC3', 'Letter');
            }
        } catch (\Throwable $e) {
            error_log('[AVBA] generarDocumento error: ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
            return ['status' => 'error', 'message' => 'Error generando documento: ' . $e->getMessage()];
        }

        // La versión sin sellos es para imprimir sobre papel membretado: no es
        // el documento del participante. Se anotaba igual que la buena, y como
        // el último generado es el que se envía y el que ve el cliente, después
        // de imprimirla se mandaba y se publicaba la versión sin sellos.
        if ($sinSellos) return ['status' => 'success', 'url' => $url];

        if ($tipo === 'credencial') $this->ensureTipoDocCredencial();
        $this->pdo->prepare(
            "INSERT INTO participantes_documentos (participante_id, tipo_doc, url, generado_por)
             VALUES (?, ?, ?, ?)"
        )->execute([$id, strtoupper($tipo), $url, $usuario]);

        // Con qué datos quedó: es el que se enviará y el que verá el cliente.
        if (class_exists('Huella')) {
            Huella::emitido($this->pdo, 'personal', $id, strtoupper($tipo), $usuario, $url);
        }

        return ['status' => 'success', 'url' => $url];
    }

    // ── Reemplazo manual de documentos de personal ────────────
    private function ensureDocManualTablePersonal(): void {
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS participantes_doc_manual (
                  id              INT AUTO_INCREMENT PRIMARY KEY,
                  participante_id INT NOT NULL,
                  tipo            VARCHAR(20) NOT NULL,
                  archivo_url     VARCHAR(300) NOT NULL,
                  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  UNIQUE KEY uniq_part_tipo (participante_id, tipo)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) { /* ya existe */ }
    }

    /** Devuelve la URL del PDF manual de un documento del participante, o ''. */
    private function docManualPersonal(int $id, string $tipo): string {
        try {
            $this->ensureDocManualTablePersonal();
            $s = $this->pdo->prepare("SELECT archivo_url FROM participantes_doc_manual WHERE participante_id=? AND tipo=?");
            $s->execute([$id, strtolower($tipo)]);
            $rel = (string)($s->fetchColumn() ?: '');
        } catch (\Throwable $e) { return ''; }
        if ($rel === '') return '';
        $abs = __DIR__ . '/../' . ltrim($rel, '/');
        return is_file($abs) ? $rel : '';
    }

    /**
     * Sustituye manualmente un documento del participante (DC-3, diploma,
     * certificado o credencial) con un PDF subido. El archivo manual pasa a ser
     * el que se ve, se imprime, se emite y ve el cliente.
     */
    public function subirDocumentoManualPersonal(array $payload, array $file, string $usuario): array {
        $id   = (int)($payload['id'] ?? 0);
        $tipo = strtolower(trim((string)($payload['tipo'] ?? '')));
        $tiposValidos = ['dc3', 'diploma', 'certificado', 'credencial'];
        if (!$id) return ['status' => 'error', 'message' => 'ID de participante requerido.'];
        if (!in_array($tipo, $tiposValidos, true)) return ['status' => 'error', 'message' => 'Tipo de documento no válido.'];

        $p = $this->obtenerParticipante($id);
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        if (empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return ['status' => 'error', 'message' => 'Selecciona un archivo PDF válido.'];
        }
        $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
        if ($ext !== 'pdf') return ['status' => 'error', 'message' => 'El documento debe ser un PDF.'];
        if (($file['size'] ?? 0) > 20 * 1024 * 1024) return ['status' => 'error', 'message' => 'El PDF no debe superar 20 MB.'];

        // Que de verdad sea un PDF, no sólo por la extensión del nombre.
        $cabeza = (string)@file_get_contents($file['tmp_name'], false, null, 0, 5);
        if ($cabeza !== '%PDF-') return ['status' => 'error', 'message' => 'El archivo no es un PDF válido.'];

        $dir = UPLOAD_DIR . 'personal/docs/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        // El nombre lleva una parte aleatoria: con sólo el tipo y el id
        // (DC3_MANUAL_PART00012.pdf) cualquiera podía adivinar los de los
        // demás participantes, y el documento lleva CURP y datos personales.
        // La fecha va antes que lo aleatorio para que el orden alfabético
        // siga siendo el cronológico (el portal toma el MAX(url) por tipo).
        $nombre  = strtoupper($tipo) . '_MANUAL_PART' . str_pad((string)$id, 5, '0', STR_PAD_LEFT)
                 . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        $destino = $dir . $nombre;
        if (!move_uploaded_file($file['tmp_name'], $destino)) {
            return ['status' => 'error', 'message' => 'No se pudo guardar el PDF.'];
        }

        $rel = 'uploads/personal/docs/' . $nombre;
        $this->ensureDocManualTablePersonal();
        $this->pdo->prepare("
            INSERT INTO participantes_doc_manual (participante_id, tipo, archivo_url)
            VALUES (?,?,?)
            ON DUPLICATE KEY UPDATE archivo_url=VALUES(archivo_url)
        ")->execute([$id, $tipo, $rel]);

        // Reflejarlo en la lista de documentos del participante
        if ($tipo === 'credencial') $this->ensureTipoDocCredencial();
        $this->pdo->prepare(
            "INSERT INTO participantes_documentos (participante_id, tipo_doc, url, generado_por)
             VALUES (?, ?, ?, ?)"
        )->execute([$id, strtoupper($tipo), $rel, $usuario]);

        // Con qué datos estaba el registro al subirlo: si después cambian, el
        // control avisa que este PDF quedó atrás (no lo puede regenerar).
        if (class_exists('Huella')) {
            Huella::emitido($this->pdo, 'personal', $id, strtoupper($tipo), $usuario, $rel, 'manual');
        }

        return ['status' => 'success', 'message' => ucfirst($tipo) . ' reemplazado correctamente.', 'url' => $rel];
    }

    /**
     * Lista de asistencia de una sesión, con los participantes que se elijan.
     *
     * No es un documento acreditable y no pretende serlo: sirve para cotejar
     * quién estuvo, y por eso lleva columna de firma. Lo que sí lleva es
     * membrete de AVBA y el registro de quién la generó y cuándo, porque una
     * hoja suelta sin origen no comprueba nada.
     *
     * A diferencia de las constancias, aquí no se exige que el participante
     * esté aprobado por Calidad: la asistencia es un hecho del día del curso y
     * ocurre antes de que Calidad revise nada.
     */
    public function listaAsistencia(array $payload, string $usuario): array {
        $ids = array_values(array_filter(array_map('intval', $payload['ids'] ?? []), fn($v) => $v > 0));
        if (!$ids) return ['status' => 'error', 'message' => 'No seleccionaste participantes.'];
        if (count($ids) > 200) return ['status' => 'error', 'message' => 'Demasiados participantes en una sola lista.'];

        $marcas = implode(',', array_fill(0, count($ids), '?'));
        try {
            $st = $this->pdo->prepare(
                "SELECT p.id, p.nombre_completo, p.curp, p.puesto, p.empresa_nombre,
                        p.fecha_curso, p.control,
                        c.nombre AS curso_nombre, c.duracion_horas, c.area_tematica,
                        o.nombre AS ocupacion_nombre
                   FROM participantes_cursos p
                   LEFT JOIN cursos c ON c.id = p.curso_id
                   LEFT JOIN ocupaciones_especificas o ON o.id = p.ocupacion_id
                  WHERE p.id IN ($marcas)
                  ORDER BY p.nombre_completo"
            );
            $st->execute($ids);
            $filas = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {
            error_log('[Personal] listaAsistencia: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudieron leer los participantes.'];
        }
        if (!$filas) return ['status' => 'error', 'message' => 'No se encontraron esos participantes.'];

        $folio = 'LA-' . date('Ymd-His');
        $html  = $this->htmlListaAsistencia($filas, $usuario, $folio);

        try {
            $url = $this->htmlToPdfMpdf($html, $folio, 'ASIST', 'Letter');
        } catch (\Throwable $e) {
            error_log('[Personal] listaAsistencia pdf: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'Error generando el PDF: ' . $e->getMessage()];
        }
        return ['status' => 'success', 'url' => $url, 'total' => count($filas)];
    }

    /** El documento en sí. Separado para poder revisarlo sin generar el PDF. */
    private function htmlListaAsistencia(array $filas, string $usuario, string $folio): string {
        // El encabezado sale de lo que TODOS comparten. Si en la selección hay
        // dos cursos o dos fechas, decirlo es más honesto que imprimir el del
        // primero y que la hoja afirme algo que no es.
        $comun = function (string $col) use ($filas): string {
            $v = array_values(array_unique(array_map(
                fn($f) => trim((string)($f[$col] ?? '')), $filas
            )));
            $v = array_values(array_filter($v, fn($x) => $x !== ''));
            if (!$v)              return '—';
            if (count($v) === 1)  return $v[0];
            return 'Varios (' . count($v) . ')';
        };

        $esc     = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');
        $curso   = $esc($comun('curso_nombre'));
        $empresa = $esc($comun('empresa_nombre'));
        $area    = $esc($comun('area_tematica'));

        $fechaCruda = $comun('fecha_curso');
        $fechaTxt   = ($fechaCruda !== '—' && !str_starts_with($fechaCruda, 'Varios'))
            ? date('d/m/Y', strtotime($fechaCruda)) : $fechaCruda;

        $horas    = $comun('duracion_horas');
        $horasTxt = (is_numeric($horas) && (float)$horas > 0) ? rtrim(rtrim(number_format((float)$horas, 1, '.', ''), '0'), '.') . ' h' : '—';

        $logoB64 = $this->assetB64('logos/avba.png');
        $logoImg = $logoB64 ? "<img src=\"{$logoB64}\" style=\"height:52px;width:auto;\">" : '<b>AVBA</b>';
        $acred   = $esc(numeroAcreditacion());
        $emitida = date('d/m/Y H:i');
        $quien   = $esc($usuario !== '' ? $usuario : '—');
        $total   = count($filas);

        $renglones = '';
        foreach ($filas as $i => $f) {
            $puesto = trim((string)($f['ocupacion_nombre'] ?? '')) ?: trim((string)($f['puesto'] ?? ''));
            $renglones .= '<tr>'
                . '<td class="c">' . ($i + 1) . '</td>'
                . '<td>' . $esc(mb_strtoupper(trim((string)$f['nombre_completo']), 'UTF-8')) . '</td>'
                . '<td class="c mono">' . $esc(mb_strtoupper(trim((string)($f['curp'] ?? '')), 'UTF-8') ?: '—') . '</td>'
                . '<td>' . $esc($puesto ?: '—') . '</td>'
                . '<td class="firma"></td>'
                . '</tr>';
        }

        $html = <<<HTML
<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
@page { margin: 14mm 12mm; }
* { margin:0; padding:0; }
body { font-family: dejavusans, Arial, sans-serif; font-size: 9pt; color:#12263f; }
.hdr { border-bottom: 2.5pt solid #0d3a8f; padding-bottom: 5mm; margin-bottom: 5mm; }
.hdr td { vertical-align: middle; }
.tit { font-size: 15pt; font-weight: bold; color:#0d3a8f; letter-spacing:.5px; }
.sub { font-size: 7.5pt; color:#5a7291; margin-top:1mm; }
.datos { width:100%; border-collapse:collapse; margin-bottom:4mm; }
.datos td { padding:1.6mm 2mm; font-size:8.5pt; border:0.4pt solid #cfdaea; }
.datos .et { background:#eef3fa; font-weight:bold; color:#0d3a8f; width:20%; }
table.lista { width:100%; border-collapse:collapse; }
table.lista th { background:#0d3a8f; color:#fff; font-size:8pt; padding:2.2mm 1.5mm;
                 border:0.4pt solid #0d3a8f; text-align:left; }
/* El renglón va holgado a propósito: en esta hoja se firma a mano. */
table.lista td { border:0.4pt solid #b9c9de; padding:4.2mm 1.5mm; font-size:8.5pt; }
table.lista tr:nth-child(even) td { background:#f6f9fd; }
.c { text-align:center; }
.mono { font-size:7.5pt; letter-spacing:.2px; }
.firma { border-bottom:0.4pt solid #7f93ad !important; }
.pie { margin-top:7mm; font-size:7pt; color:#5a7291; border-top:0.6pt solid #cfdaea; padding-top:3mm; }
.aviso { margin-top:2mm; font-size:6.8pt; color:#7a8ca3; }
</style></head><body>

<table class="hdr" width="100%"><tr>
  <td width="26%">{$logoImg}</td>
  <td style="text-align:right">
    <div class="tit">LISTA DE ASISTENCIA</div>
    <div class="sub">AVBA INSPECTIONS &middot; Unidad de Verificación {$acred}</div>
    <div class="sub">Folio {$folio}</div>
  </td>
</tr></table>

<table class="datos">
  <tr><td class="et">Curso</td><td colspan="3">{$curso}</td></tr>
  <tr><td class="et">Empresa</td><td width="46%">{$empresa}</td>
      <td class="et" width="14%">Fecha</td><td>{$fechaTxt}</td></tr>
  <tr><td class="et">Área temática</td><td>{$area}</td>
      <td class="et">Duración</td><td>{$horasTxt}</td></tr>
</table>

<table class="lista">
  <tr><th width="6%" class="c">#</th><th width="36%">Nombre</th>
      <th width="19%" class="c">CURP</th><th width="18%">Puesto / ocupación</th>
      <th width="21%">Firma</th></tr>
  {$renglones}
</table>

<div class="pie">
  {$total} participante(s) en la lista. Generada por <b>{$quien}</b> el {$emitida}.
  <div class="aviso">Documento de control interno para comprobación de asistencia.
    No sustituye la constancia DC-3 ni ningún documento acreditable.</div>
</div>

</body></html>
HTML;

        return $html;
    }

    public function generarCredencialesLote(array $payload, string $usuario): array {
        $ids = array_filter(array_map('intval', $payload['ids'] ?? []), fn($v) => $v > 0);
        if (!$ids) return ['status' => 'error', 'message' => 'Sin participantes.'];

        $bodyParts = [];
        foreach ($ids as $id) {
            $p = $this->obtenerParticipante($id);
            if (!$p) continue;
            if (!in_array($p['estatus'] ?? '', ['APROBADO_CALIDAD', 'EMITIDO'], true)) continue;

            $qrB64 = '';
            if (!empty($p['qr_codigo']) && defined('SITE_URL')) {
                $qrB64 = qrDataUri(textoQR($p['qr_codigo']), 120, 2);
            }
            $bodyParts[] = $this->htmlCredencialBody($p, $qrB64);
        }

        if (!$bodyParts) return ['status' => 'error', 'message' => 'Sin participantes aprobados en la selección.'];

        $body  = implode("\n<pagebreak />\n", $bodyParts);
        $html  = $this->wrapCredencialHtml($body);
        $folio = 'LOTE-' . date('YmdHis');
        try {
            $url = $this->htmlToPdfMpdf($html, $folio, 'CRED', [86, 133]);
        } catch (\Throwable $e) {
            return ['status' => 'error', 'message' => 'Error generando PDF: ' . $e->getMessage()];
        }

        return ['status' => 'success', 'url' => $url];
    }

    // ── Generar credencial física individual (anverso + reverso) ─────────
    public function generarCredencial(int $id, string $usuario): array {
        $p = $this->obtenerParticipante($id);
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        if (empty($p['qr_codigo'])) {
            return ['status' => 'error', 'message' => 'El participante no tiene código QR. Apruébalo en Calidad primero.'];
        }

        $qrB64 = '';
        if (defined('SITE_URL')) {
            $qrB64 = qrDataUri(textoQR($p['qr_codigo']), 200, 2);
        }

        try {
            $html  = $this->htmlCredencial($p, $qrB64);
            $folio = 'CRED-' . str_pad((string)$id, 5, '0', STR_PAD_LEFT);
            $url   = $this->htmlToPdfMpdf($html, $folio, 'CRED', [86, 133]);
        } catch (\Throwable $e) {
            return ['status' => 'error', 'message' => 'Error generando credencial: ' . $e->getMessage()];
        }

        try {
            $this->pdo->exec("ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS credencial_url VARCHAR(500) NULL");
        } catch (\Throwable $ignored) {}
        $this->pdo->prepare("UPDATE participantes_cursos SET credencial_url = ? WHERE id = ?")
                  ->execute([$url, $id]);

        return ['status' => 'success', 'url' => $url];
    }

    /** Por qué la última llamada a gestionarCredencialesParticipante no dio accesos. */
    private string $motivoSinCredenciales = '';

    // ── Gestionar credenciales portal para participante ──────
    /**
     * La cuenta del portal es de la EMPRESA: todos sus empleados salen en el
     * mismo portal. Devuelve [] (y deja el motivo en $motivoSinCredenciales)
     * cuando no hay empresa del catálogo a la cual ligarla.
     *
     * Antes, a un independiente se le calculaba la clave '00000' —el prefijo
     * reservado de los folios sin empresa—: todos los independientes habrían
     * compartido una cuenta que ve los documentos de todos, y cada envío le
     * reiniciaba la contraseña a otro. Y sin control se usaba el id del
     * participante como clave de cliente, que puede coincidir con la de una
     * empresa real. Ninguno de los dos casos tiene portal; se avisa.
     * (El INSERT además nombraba usuarios.correo, columna que no existe, y la
     * emisión terminaba en error 500.)
     *
     * El usuario y la contraseña sólo viajan al correo de contacto de la
     * empresa (clientes.correo_contacto, que captura Calidad en Empresas
     * DC-3), la misma regla que Certificaciones: se devuelve en 'correo'.
     * Antes iban a quien recibiera el envío, que por omisión es el correo del
     * participante (el que escribió él mismo en el examen, por ejemplo): un
     * empleado recibía la cuenta de su empresa, que ve los documentos de todo
     * su personal y sus equipos. Sin un contacto válido no se crea ni se toca
     * ninguna cuenta. Cada alta o contraseña nueva queda en el historial, con
     * quién la pidió y a qué correo va.
     */
    private function gestionarCredencialesParticipante(array $p, string $quien = ''): array {
        $this->motivoSinCredenciales = '';
        // El contacto se lee de la misma fila del catálogo con la que se decide
        // la empresa (por nombre o por el prefijo del folio).
        $colContacto = columnaExiste($this->pdo, 'clientes', 'correo_contacto') ? 'correo_contacto' : "''";
        // Determinar id_cliente: empresa_nombre tiene prioridad, luego primera parte del control
        $idCliente  = '';
        $contacto   = '';
        $empresaCat = '';
        if (!empty($p['empresa_nombre'])) {
            $stmt = $this->pdo->prepare("SELECT primera_parte, nombre_cliente, {$colContacto} AS correo_contacto
                                           FROM clientes WHERE nombre_cliente COLLATE utf8mb4_general_ci = ? LIMIT 1");
            $stmt->execute([$p['empresa_nombre']]);
            $row = $stmt->fetch();
            if ($row && trim((string)($row['primera_parte'] ?? '')) !== '') {
                $idCliente  = str_pad((string)$row['primera_parte'], 5, '0', STR_PAD_LEFT);
                $contacto   = (string)($row['correo_contacto'] ?? '');
                $empresaCat = (string)($row['nombre_cliente'] ?? '');
            }
        }
        if (!$idCliente && !empty($p['control'])) {
            $pref = explode('-', (string)$p['control'])[0];
            // Sólo si el prefijo es de una empresa que existe en el catálogo.
            if (ctype_digit($pref) && $pref !== CONTROL_PREFIJO_SIN_EMPRESA) {
                $stmt = $this->pdo->prepare("SELECT nombre_cliente, {$colContacto} AS correo_contacto
                                               FROM clientes WHERE CAST(primera_parte AS UNSIGNED) = ? LIMIT 1");
                $stmt->execute([(int)$pref]);
                if ($row = $stmt->fetch()) {
                    $idCliente  = str_pad($pref, 5, '0', STR_PAD_LEFT);
                    $contacto   = (string)($row['correo_contacto'] ?? '');
                    $empresaCat = (string)($row['nombre_cliente'] ?? '');
                }
            }
        }
        if (!$idCliente || $idCliente === CONTROL_PREFIJO_SIN_EMPRESA) {
            $this->motivoSinCredenciales = 'el participante no pertenece a una empresa del catálogo (independiente), y el portal es por empresa';
            return [];
        }

        $contactos = self::contactosValidos($contacto);
        if (!$contactos) {
            $this->motivoSinCredenciales = 'la empresa «' . ($empresaCat !== '' ? $empresaCat : $idCliente) . '» no tiene un correo'
                . ' de contacto válido en el catálogo de empresas (Calidad → Catálogos → Empresas DC-3). El usuario y la'
                . ' contraseña sólo se mandan a ese correo, nunca a los destinatarios del envío; regístralo y vuelve a'
                . ' enviar con credenciales';
            return [];
        }
        $correoCred = implode(',', $contactos);

        // Generar contraseña aleatoria
        $chars    = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789@#$!';
        $password = '';
        for ($i = 0; $i < 10; $i++) {
            $password .= $chars[random_int(0, strlen($chars) - 1)];
        }

        // La cuenta principal del cliente (nunca una secundaria). Si ya la
        // usan, su contraseña NO se cambia (ver cuentaPrincipalCliente).
        $existing = cuentaPrincipalCliente($this->pdo, $idCliente);
        if (!$existing && ($multi = $this->cuentaVariasEmpresas($idCliente))) {
            // La empresa sólo entra con una cuenta de varias empresas
            // ('99505,99506'): cuentaPrincipalCliente busca el id exacto y no
            // la veía, y se daba de alta otra cuenta para la misma empresa.
            // Se le recuerda su usuario y su contraseña NO se cambia nunca,
            // aunque no se haya estrenado: esa cuenta abre también las otras
            // empresas, y una contraseña nueva mandada a este contacto le
            // daría acceso a ellas. Igual que Certificaciones::gestionarCredencialesCliente.
            return ['usuario' => $multi['usuario'], 'password' => '', 'es_nuevo' => false, 'conservada' => true,
                    'varias_empresas' => true, 'correo' => $correoCred];
        }
        if ($existing && $existing['usada']) {
            return ['usuario' => $existing['usuario'], 'password' => '', 'es_nuevo' => false, 'conservada' => true,
                    'correo' => $correoCred];
        }

        if ($existing) {
            $this->pdo->prepare("UPDATE usuarios SET password_hash = ? WHERE id = ?")
                      ->execute([password_hash($password, PASSWORD_DEFAULT), $existing['id']]);
            $this->anotarCuentaPortal($quien, "Cuenta {$existing['usuario']} sin estrenar",
                "Contraseña nueva de la cuenta {$existing['usuario']} del portal (empresa {$idCliente}), para mandarla a "
                . "{$correoCred} (envío de documentos del participante " . (int)($p['id'] ?? 0) . ")", 'UPDATE');
            return ['usuario' => $existing['usuario'], 'password' => $password, 'es_nuevo' => false, 'correo' => $correoCred];
        }

        // Crear nuevo usuario — garantizar unicidad del nombre de usuario
        $usuario = $idCliente;
        $counter = 0;
        while (true) {
            $chk = $this->pdo->prepare("SELECT id FROM usuarios WHERE usuario = ?");
            $chk->execute([$usuario]);
            if (!$chk->fetch()) break;
            $counter++;
            $usuario = $idCliente . '_' . $counter;
        }

        $nombreCuenta = !empty($p['empresa_nombre']) ? $p['empresa_nombre'] : ($p['nombre_completo'] ?? '');
        // usuarios no tiene columna de correo: el correo va en el mensaje.
        $this->pdo->prepare(
            "INSERT INTO usuarios (usuario, password_hash, rol, id_cliente, nombre, activo)
             VALUES (?, ?, 'CLIENTE', ?, ?, 1)"
        )->execute([$usuario, password_hash($password, PASSWORD_DEFAULT), $idCliente, $nombreCuenta]);
        $this->anotarCuentaPortal($quien, null,
            "Alta de la cuenta {$usuario} del portal (empresa {$idCliente}), con usuario y contraseña para mandarlos a "
            . "{$correoCred} (envío de documentos del participante " . (int)($p['id'] ?? 0) . ")", 'INSERT');

        return ['usuario' => $usuario, 'password' => $password, 'es_nuevo' => true, 'correo' => $correoCred];
    }

    /**
     * Cuenta principal de cliente (sin usuario_padre_id) cuya lista de
     * empresas incluye a ésta ('99505,99506', con o sin espacios); null si no
     * hay. Complementa a cuentaPrincipalCliente(), que sólo ve el id exacto.
     *
     * Sólo la clave tal cual (aquí siempre de 5 dígitos), no la clave sin
     * ceros a la izquierda como en Certificaciones: en producción hay listas
     * que la columna de 10 caracteres cortó ('99505,9950'), y la clave
     * recortada podría coincidir con la de otra empresa sin sus ceros.
     *
     * Sólo cuentas activas: una cuenta de grupo desactivada no puede entrar, y
     * si se reutilizara el correo mandaría un usuario inservible y la empresa
     * se quedaría sin la cuenta propia que sí se le crea por el camino normal.
     *
     * @return array{id:int, usuario:string}|null
     */
    private function cuentaVariasEmpresas(string $idCliente): ?array {
        $idCliente = trim($idCliente);
        if ($idCliente === '') return null;
        try {
            $soloPrincipal = columnaExiste($this->pdo, 'usuarios', 'usuario_padre_id')
                ? ' AND (usuario_padre_id IS NULL OR usuario_padre_id = 0)' : '';
            $st = $this->pdo->prepare("SELECT id, usuario FROM usuarios
                                        WHERE rol = 'CLIENTE' AND id_cliente LIKE '%,%'{$soloPrincipal}
                                          AND COALESCE(activo, 1) = 1
                                          AND FIND_IN_SET(?, REPLACE(id_cliente, ' ', '')) > 0
                                        ORDER BY id LIMIT 1");
            $st->execute([$idCliente]);
            $r = $st->fetch(PDO::FETCH_ASSOC);
            return $r ? ['id' => (int)$r['id'], 'usuario' => (string)$r['usuario']] : null;
        } catch (\Throwable $e) {
            error_log('[Personal] cuentaVariasEmpresas: ' . $e->getMessage());
            return null;
        }
    }

    /**
     * Credenciales para el correo sin que un fallo tumbe la emisión: el
     * documento ya se generó y el correo debe salir aunque la cuenta no se
     * pueda crear. Deja en $aviso lo que haya que decirle a quien emite.
     */
    private function credencialesSeguras(array $p, string &$aviso, string $quien = ''): array {
        $aviso = '';
        try {
            $c = $this->gestionarCredencialesParticipante($p, $quien);
            if (!$c && $this->motivoSinCredenciales !== '') {
                $aviso = 'No se enviaron accesos al portal: ' . $this->motivoSinCredenciales . '.';
            }
            return $c;
        } catch (\Throwable $e) {
            error_log('[Personal] credenciales: ' . $e->getMessage());
            $aviso = 'No se pudieron preparar los accesos al portal; el correo salió sin ellos.';
            return [];
        }
    }

    /**
     * Correos de contacto de la empresa que pasan la regla estricta
     * (correoSimple), en minúsculas y sin repetir. Uno inválido que haya
     * quedado de antes ('N/A', 'juan@empresa') se ignora: a él no se manda.
     */
    private static function contactosValidos(string $texto): array {
        $out = [];
        foreach (preg_split('/[\s,;]+/', mb_strtolower(trim($texto))) ?: [] as $c) {
            if ($c !== '' && self::correoSimple($c)) $out[$c] = true;
        }
        return array_keys($out);
    }

    /**
     * ¿Todos los destinatarios del envío son contactos de la empresa? Sólo
     * entonces las credenciales van en el mismo correo de los documentos; si
     * no, salen aparte y sólo al contacto (enviarCredencialesAparte).
     */
    private static function soloContactos(array $destinos, string $contactos): bool {
        $dest = array_values(array_unique(array_filter(array_map(
            fn($d) => mb_strtolower(trim((string)$d)), $destinos))));
        return $dest !== [] && array_diff($dest, self::contactosValidos($contactos)) === [];
    }

    /**
     * Correo aparte, sólo al contacto de la empresa, con el acceso al portal.
     * Se usa cuando los documentos van a destinatarios que no son contactos de
     * la empresa. Sin adjuntos: los documentos ya salieron en el otro correo y
     * quedan en el portal. Nunca lanza: devuelve el aviso para la pantalla.
     */
    private function enviarCredencialesAparte(array $cred, array $p, string $usuario): string {
        $destinos = self::contactosValidos((string)($cred['correo'] ?? ''));
        $lista    = implode(', ', $destinos);
        try {
            if (!$destinos) throw new \RuntimeException('la empresa no tiene un correo de contacto válido');
            if (!class_exists('PHPMailer\PHPMailer\PHPMailer')) throw new \RuntimeException('servicio de correo no disponible');
            $esc     = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
            $empresa = trim((string)($p['empresa_nombre'] ?? ''));
            $curso   = trim((string)($p['curso_nombre'] ?? ''));
            $mail = new PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            foreach ($destinos as $d) $mail->addAddress($d);
            $mail->Subject = 'Acceso al portal de clientes AVBA';
            $mail->isHTML(true);
            $mail->Body = plantillaCorreoHtml($this->pdo, "
      <p style=\"font-size:15px;color:#1a1a2e;margin:0 0 12px\">Estimado(a) cliente" . ($empresa !== '' ? " <strong>{$esc($empresa)}</strong>" : '') . ",</p>
      <p style=\"font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 20px\">
        Le compartimos su acceso al portal de clientes AVBA, donde puede consultar y descargar los documentos
        de capacitación de su personal" . ($curso !== '' ? ", entre ellos los del curso <strong>{$esc($curso)}</strong>" : '') . ".
      </p>" . $this->bloqueCredencialesHtml($cred));
            // El alta o la contraseña nueva ya quedaron en el historial; la
            // bitácora sólo anota si este correo falla (no hay archivo que reenviar).
            enviarYRegistrar($this->pdo, $mail, ['sin_bitacora' => true, 'modulo' => 'personal',
                'registro_id' => (int)($p['id'] ?? 0) ?: null, 'cliente' => $empresa ?: null,
                'correo' => implode(',', $destinos), 'usuario' => $usuario]);
            return 'El acceso al portal se mandó en un correo aparte, sólo al correo de contacto de la empresa ('
                 . $lista . '): el usuario y la contraseña nunca se mandan a los demás destinatarios.';
        } catch (\Throwable $e) {
            // Los documentos ya salieron: no se da por fallido el envío.
            return 'Los documentos se enviaron, pero el correo con el acceso al portal'
                 . ($lista !== '' ? ' para ' . $lista : '') . ' no salió (' . $e->getMessage() . ').'
                 . ' Vuelve a enviar con credenciales más tarde.';
        }
    }

    /**
     * Deja en el historial el alta o la contraseña nueva de la cuenta del
     * portal (sin registro de equipo: es de personal). Nunca impide el envío.
     */
    private function anotarCuentaPortal(string $quien, ?string $antes, string $despues, string $accion): void {
        try {
            registrarHistorial($this->pdo, $quien !== '' ? $quien : 'sistema', null, 'cuenta_portal',
                               $antes, mb_substr($despues, 0, 2000), $accion);
        } catch (\Throwable $e) {
            error_log('[Personal] historial cuenta_portal: ' . $e->getMessage());
        }
    }

    public function enviarDocumento(int $id, string $tipo, string|array $correoDestino, string $usuario, array $credenciales = []): array {
        $p = $this->obtenerParticipante($id);
        if (!$p) return ['status' => 'error', 'message' => 'Participante no encontrado.'];

        // Normalise to array, falling back to participant's own email
        $lista = is_array($correoDestino) ? $correoDestino : [$correoDestino];
        $lista = array_values(array_unique(array_filter(array_map('trim', $lista))));
        if (!$lista) $lista = [trim($p['correo'] ?? '')];
        $lista = array_filter($lista, fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL));
        if (!$lista)
            return ['status' => 'error', 'message' => 'Correo de destino inválido o no registrado.'];

        // Si hay un PDF reemplazado manualmente, ese es el que se envía.
        // Si no, se toma el último documento generado de ese tipo.
        $urlDoc = $this->docManualPersonal($id, $tipo);
        if ($urlDoc === '') {
            $stmt = $this->pdo->prepare(
                "SELECT url FROM participantes_documentos
                 WHERE participante_id = ? AND tipo_doc = ?
                 ORDER BY fecha_generacion DESC LIMIT 1"
            );
            $stmt->execute([$id, strtoupper($tipo)]);
            $doc = $stmt->fetch();
            if (!$doc) return ['status' => 'error', 'message' => 'Genera el documento primero antes de enviarlo.'];
            $urlDoc = $doc['url'];

            // Si el registro cambió desde que se generó (Calidad corrigió la
            // fecha del curso, la CURP…), mandar ese PDF sería mandar datos
            // viejos: se genera de nuevo con los de hoy.
            if (class_exists('Huella')
                && Huella::vigenteAlDia($this->pdo, 'personal', $id, strtoupper($tipo)) === false) {
                $gen = $this->generarDocumento($id, $tipo, $usuario);
                if (($gen['status'] ?? '') === 'success' && !empty($gen['url'])) $urlDoc = $gen['url'];
            }
        }

        // Convertir URL a ruta local (sólo dentro de uploads/)
        $rutaArchivo = $this->rutaEnUploads($urlDoc);
        if ($rutaArchivo === '') {
            return ['status' => 'error', 'message' => 'El archivo del documento no se encontró en el servidor.'];
        }

        if (!class_exists('PHPMailer\PHPMailer\PHPMailer'))
            return ['status' => 'error', 'message' => 'Servicio de correo no disponible en este servidor.'];

        $tipoLabel = ['diploma' => 'Diploma', 'certificado' => 'Certificado', 'dc3' => 'Constancia DC-3'][$tipo] ?? ucfirst($tipo);
        $nombre    = $p['nombre_completo'] ?? 'Participante';

        try {
            $mail = new PHPMailer(true);
            configurarMailer($mail, $this->pdo);
            foreach ($lista as $e) $mail->addAddress($e);
            $mail->Subject    = "{$tipoLabel} de Capacitación — AVBA Inspections";
            $mail->isHTML(true);
            $mail->Body       = $this->plantillaCorreoPersonal($nombre, $tipoLabel, $p['curso_nombre'] ?? '', $credenciales);
            $mail->addAttachment($rutaArchivo, basename($rutaArchivo));
            enviarYRegistrar($this->pdo, $mail, ['modulo' => 'personal', 'registro_id' => (int)$id, 'usuario' => $usuario]);
            if (class_exists('Huella')) {
                Huella::enviado($this->pdo, 'personal', $id, strtoupper($tipo), $usuario, implode(', ', $lista));
            }

            $enviados = implode(', ', $lista);
            return ['status' => 'success', 'message' => "Documento enviado a {$enviados}."];
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al enviar correo: ' . $e->getMessage()];
        }
    }

    private function plantillaCorreoPersonal(string $nombre, string $tipoLabel, string $curso, array $credenciales = []): string {
        $esc = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        $cuerpo = "
      <p style=\"font-size:15px;color:#1a1a2e;margin:0 0 12px\">Estimado(a) <strong>{$esc($nombre)}</strong>,</p>
      <p style=\"font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 20px\">
        Adjuntamos su <strong>{$esc($tipoLabel)}</strong>
        del curso <strong>{$esc($curso)}</strong>.
      </p>";

        $cuerpo .= $this->bloqueCredencialesHtml($credenciales);

        return plantillaCorreoHtml($this->pdo, $cuerpo);
    }

    /**
     * Recuadro con el usuario y la contraseña del portal ('' sin credenciales).
     * Uno solo para los tres correos (documentos de un participante, de una
     * sesión y el aparte para el contacto de la empresa).
     */
    private function bloqueCredencialesHtml(array $credenciales): string {
        if (empty($credenciales)) return '';
        $esc       = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        $usuario   = $esc($credenciales['usuario'] ?? '');
        $password  = $esc($credenciales['password'] ?? '');
        $portalUrl = $esc(rtrim(defined('SITE_URL') ? SITE_URL : '', '/') . '/portal-cliente.html');
        $accion    = ($credenciales['es_nuevo'] ?? true)
            ? 'Se ha creado su cuenta en el portal AVBA'
            : 'Se ha actualizado su contraseña del portal AVBA';
        if (!empty($credenciales['conservada'])) {
            $accion   = 'Su acceso al portal AVBA';
            $password = 'La que ya utiliza (no se cambió)';
            // Cuenta que también abre otras empresas: su contraseña no se
            // cambia ni se manda por aquí. Si el contacto no la conoce, la
            // pide a AVBA (quien administra las cuentas), no se le reinicia.
            if (!empty($credenciales['varias_empresas'])) {
                $password = 'La de esta cuenta (no se cambió; si no la tiene, solicítela a AVBA)';
            }
        }
        return "
      <div style=\"margin-top:20px;padding:16px 18px;background:#F0F7ED;border-left:4px solid #2e7d32;border-radius:6px\">
        <p style=\"font-weight:700;color:#1b5e20;margin:0 0 10px;font-size:14px\">{$esc($accion)}</p>
        <table style=\"border-collapse:collapse\">
          <tr>
            <td style=\"padding:3px 14px 3px 0;color:#5a6072;font-size:13px\">Usuario:</td>
            <td style=\"font-family:monospace;font-weight:700;color:#1a1a2e;font-size:14px\">{$usuario}</td>
          </tr>
          <tr>
            <td style=\"padding:3px 14px 3px 0;color:#5a6072;font-size:13px\">Contraseña:</td>
            <td style=\"font-family:monospace;font-weight:700;color:#1a1a2e;font-size:14px\">{$password}</td>
          </tr>
        </table>
        <p style=\"margin:10px 0 0;font-size:12px;color:#5a6072\">Accede en:
          <a href=\"{$portalUrl}\" style=\"color:#185FA5\">{$portalUrl}</a>
        </p>
      </div>";
    }

    // ══════════════════════════════════════════════════════
    //  HELPERS PRIVADOS
    // ══════════════════════════════════════════════════════

    private function subirFoto(array $file, string $subdir): array {
        $exts    = ['jpg','jpeg','png','webp'];
        $ext     = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        if (!in_array($ext, $exts))
            return ['status' => 'error', 'message' => 'Solo se permiten imágenes JPG o PNG.'];
        if ($file['size'] > 8 * 1024 * 1024)
            return ['status' => 'error', 'message' => 'La imagen no debe superar 8 MB.'];

        // Verificar MIME real del archivo (no solo la extensión)
        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        $mime  = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);
        if (!in_array($mime, $allowedMimes, true))
            return ['status' => 'error', 'message' => 'Tipo de archivo no permitido.'];
        if (!getimagesize($file['tmp_name']))
            return ['status' => 'error', 'message' => 'El archivo no es una imagen válida.'];

        $dir = UPLOAD_DIR . $subdir . '/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);

        $nombre = date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
        if (!move_uploaded_file($file['tmp_name'], $dir . $nombre))
            return ['status' => 'error', 'message' => 'No se pudo guardar la imagen.'];

        return ['status' => 'success', 'url' => UPLOAD_URL . $subdir . '/' . $nombre];
    }

    private function parseFecha(string $fecha): ?string {
        if (!$fecha) return null;
        // Acepta dd/mm/yyyy o yyyy-mm-dd. Además del formato, la fecha tiene
        // que existir: un 31/02/2026 pasaba la revisión y el INSERT tronaba
        // con error 500 en vez del aviso de fecha inválida.
        if (preg_match('/^(\d{2})\/(\d{2})\/(\d{4})$/', $fecha, $m))
            return checkdate((int)$m[2], (int)$m[1], (int)$m[3]) ? "{$m[3]}-{$m[2]}-{$m[1]}" : null;
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $fecha, $m))
            return checkdate((int)$m[2], (int)$m[3], (int)$m[1]) ? $fecha : null;
        return null;
    }

    // Elimina acentos y caracteres especiales para compatibilidad con Dompdf
    private function sinAcentos(string $s): string {
        return str_replace(
            ['á','é','í','ó','ú','ü','ñ','Á','É','Í','Ó','Ú','Ü','Ñ','¿','¡'],
            ['a','e','i','o','u','u','n','A','E','I','O','U','U','N','',''],
            $s
        );
    }

    // Carga un asset como data URI base64 para incrustar en HTML/Dompdf
    private function assetB64(string $rel): string {
        $path = dirname(__DIR__) . '/assets/' . ltrim($rel, '/');
        if (!file_exists($path)) return '';
        $ext  = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $mime = match($ext) {
            'jpg', 'jpeg' => 'image/jpeg',
            'gif'         => 'image/gif',
            default       => 'image/png',
        };
        return 'data:' . $mime . ';base64,' . base64_encode(file_get_contents($path));
    }

    private function assetB64OrPath(string $path): string {
        if (!file_exists($path)) return '';
        $ext  = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $mime = match($ext) {
            'jpg', 'jpeg' => 'image/jpeg',
            'gif'         => 'image/gif',
            default       => 'image/png',
        };
        return 'data:' . $mime . ';base64,' . base64_encode(file_get_contents($path));
    }

    /**
     * Crop image to target ratio then resize to target px dimensions.
     * Crops from top-center so face stays visible in portrait photos.
     */
    private function cropAndResizeB64(string $base64, float $wMm, float $hMm, int $dstW, int $dstH, bool $keepPng = false): string {
        if (!function_exists('imagecreatetruecolor')) return $base64;
        if (!preg_match('/^data:(image\/\w+);base64,(.+)$/s', $base64, $m)) return $base64;
        $src = imagecreatefromstring(base64_decode($m[2]));
        if (!$src) return $base64;

        $sw = imagesx($src); $sh = imagesy($src);
        $targetRatio = $wMm / $hMm;   // e.g. 30/35 = 0.857
        $srcRatio    = $sw / $sh;

        if ($srcRatio > $targetRatio) {
            // Image too wide — crop sides
            $cropH = $sh;
            $cropW = (int)round($sh * $targetRatio);
            $cropX = (int)round(($sw - $cropW) / 2);
            $cropY = 0;
        } else {
            // Image too tall — crop bottom (keep top = face)
            $cropW = $sw;
            $cropH = (int)round($sw / $targetRatio);
            $cropX = 0;
            $cropY = 0;
        }

        $dst = imagecreatetruecolor($dstW, $dstH);
        if ($keepPng) {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            imagefill($dst, 0, 0, imagecolorallocatealpha($dst, 0, 0, 0, 127));
        }
        imagecopyresampled($dst, $src, 0, 0, $cropX, $cropY, $dstW, $dstH, $cropW, $cropH);
        imagedestroy($src);

        ob_start();
        if ($keepPng) { imagepng($dst, null, 6); }
        else          { imagejpeg($dst, null, 85); }
        $data = ob_get_clean();
        imagedestroy($dst);

        return 'data:' . ($keepPng ? 'image/png' : 'image/jpeg') . ';base64,' . base64_encode($data);
    }

    private function htmlAPdf(string $html, string $folio, string $tipo, string $orientation = 'portrait'): string {
        $opts = new Options();
        $opts->set('isRemoteEnabled', false);
        $opts->set('defaultFont', 'DejaVu Sans');

        $dompdf = new Dompdf($opts);
        $dompdf->loadHtml($html, 'UTF-8');
        $dompdf->setPaper('A4', $orientation);
        $dompdf->render();

        $dir = UPLOAD_DIR . 'personal/docs/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);

        // Parte aleatoria al final, igual que en htmlToPdfMpdf: el PDF lleva
        // datos personales y personal/docs no es carpeta protegida.
        $nombre = strtoupper($tipo) . '_' . $folio . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        file_put_contents($dir . $nombre, protegerPdf($dompdf->output()));

        return UPLOAD_URL . 'personal/docs/' . $nombre;
    }

    // Constancia DC-3: el diseño vive en ConstanciaDC3.php. Recibe la misma configuración de mPDF
    // con la que htmlToPdfMpdf() generará el PDF, para medir el anverso y garantizar que cabe en una hoja.
    private function htmlDC3(array $p, string $qrB64 = ''): string {
        if (!class_exists('ConstanciaDC3')) require_once __DIR__ . '/ConstanciaDC3.php';
        if (!class_exists('\\Mpdf\\Mpdf') && is_file(__DIR__ . '/../vendor/autoload.php')) {
            require_once __DIR__ . '/../vendor/autoload.php';
        }
        $cfg = class_exists('\\Mpdf\\Mpdf') ? $this->configMpdf('Letter') : null;
        return \ConstanciaDC3::html($p, $qrB64, fn(string $rel): string => $this->assetB64($rel), $cfg);
    }

    // ── CREDENCIAL PVC ──────────────────────────────────────────────────────
    private function wrapCredencialHtml(string $body): string {
        return <<<HTML
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
* { margin:0; padding:0; box-sizing:border-box; }
body { font-family: DejaVu Sans, Arial, sans-serif; background:transparent; color:#fff; }
</style>
</head>
<body>
{$body}
</body>
</html>
HTML;
    }

    private function htmlCredencial(array $p, string $qrB64 = ''): string {
        return $this->wrapCredencialHtml($this->htmlCredencialBody($p, $qrB64));
    }

    private function fotoBase64WithExif(string $fotoPath): string {
        if (!file_exists($fotoPath)) return '';
        $ext = strtolower(pathinfo($fotoPath, PATHINFO_EXTENSION));
        if (in_array($ext, ['jpg','jpeg']) && function_exists('exif_read_data') && function_exists('imagecreatefromjpeg')) {
            $exif = @exif_read_data($fotoPath);
            $orientation = $exif['Orientation'] ?? 1;
            if ($orientation > 1) {
                $img = @imagecreatefromjpeg($fotoPath);
                if ($img) {
                    switch ($orientation) {
                        case 3: $img = imagerotate($img, 180, 0); break;
                        case 6: $img = imagerotate($img, -90, 0); break;
                        case 8: $img = imagerotate($img, 90, 0); break;
                    }
                    ob_start();
                    imagejpeg($img, null, 92);
                    $data = ob_get_clean();
                    imagedestroy($img);
                    return 'data:image/jpeg;base64,' . base64_encode($data);
                }
            }
        }
        $mime = ($ext === 'png') ? 'image/png' : 'image/jpeg';
        return 'data:' . $mime . ';base64,' . base64_encode(file_get_contents($fotoPath));
    }

    /**
     * Resize a base64 image to max dimensions (maintains aspect ratio).
     * PNG backgrounds at 1054x1492 become ~6MB base64; at display size (325x503) they're ~0.5MB.
     */
    private function resizeImageB64(string $base64, int $maxW, int $maxH, bool $keepPng = false): string {
        if (!function_exists('imagecreatetruecolor')) return $base64;
        if (!preg_match('/^data:(image\/\w+);base64,(.+)$/s', $base64, $m)) return $base64;
        $raw = base64_decode($m[2]);
        $src = imagecreatefromstring($raw);
        if (!$src) return $base64;

        $sw = imagesx($src); $sh = imagesy($src);
        if ($sw <= $maxW && $sh <= $maxH) { imagedestroy($src); return $base64; }

        $scale = min($maxW / $sw, $maxH / $sh);
        $dw = (int)round($sw * $scale);
        $dh = (int)round($sh * $scale);

        $dst = imagecreatetruecolor($dw, $dh);
        if ($keepPng) {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            $t = imagecolorallocatealpha($dst, 0, 0, 0, 127);
            imagefill($dst, 0, 0, $t);
        }
        imagecopyresampled($dst, $src, 0, 0, 0, 0, $dw, $dh, $sw, $sh);
        imagedestroy($src);

        ob_start();
        if ($keepPng) { imagepng($dst, null, 6); }
        else          { imagejpeg($dst, null, 82); }
        $data = ob_get_clean();
        imagedestroy($dst);

        $mime = $keepPng ? 'image/png' : 'image/jpeg';
        return 'data:' . $mime . ';base64,' . base64_encode($data);
    }

    /**
     * Apply rounded corners to a base64 image using PHP GD.
     * mPDF ignores border-radius on position:absolute elements, so we bake it into the image.
     */
    private function addRoundedCorners(string $base64, int $radiusPx = 22): string {
        if (!function_exists('imagecreatetruecolor')) return $base64;
        if (!preg_match('/^data:(image\/\w+);base64,(.+)$/s', $base64, $m)) return $base64;
        $raw = base64_decode($m[2]);
        $src = imagecreatefromstring($raw);
        if (!$src) return $base64;

        $w = imagesx($src);
        $h = imagesy($src);
        $r = min($radiusPx, (int)(min($w, $h) * 0.15)); // cap at 15% of smallest side

        $dst = imagecreatetruecolor($w, $h);
        imagealphablending($dst, false);
        imagesavealpha($dst, true);
        $trans = imagecolorallocatealpha($dst, 0, 0, 0, 127);
        imagefill($dst, 0, 0, $trans);
        // Copy source onto transparent canvas (blend ON so non-alpha sources work)
        imagealphablending($dst, true);
        imagecopy($dst, $src, 0, 0, 0, 0, $w, $h);
        // Must turn blending OFF before writing transparent pixels or they blend in
        imagealphablending($dst, false);

        // Cut the four corners: mark pixels outside the arc as transparent
        for ($x = 0; $x < $r; $x++) {
            for ($y = 0; $y < $r; $y++) {
                if (($r-$x-1)*($r-$x-1) + ($r-$y-1)*($r-$y-1) > $r*$r) {
                    imagesetpixel($dst, $x,       $y,       $trans); // top-left
                    imagesetpixel($dst, $w-1-$x,  $y,       $trans); // top-right
                    imagesetpixel($dst, $x,       $h-1-$y,  $trans); // bottom-left
                    imagesetpixel($dst, $w-1-$x,  $h-1-$y,  $trans); // bottom-right
                }
            }
        }

        imagesavealpha($dst, true);
        ob_start();
        imagepng($dst);
        $png = ob_get_clean();
        imagedestroy($src);
        imagedestroy($dst);
        return 'data:image/png;base64,' . base64_encode($png);
    }

    private function tintFirmaB64(string $base64, int $r = 10, int $g = 26, int $b = 50): string {
        if (!function_exists('imagecreatetruecolor')) return $base64;
        if (!preg_match('/^data:(image\/\w+);base64,(.+)$/s', $base64, $m)) return $base64;
        $src = imagecreatefromstring(base64_decode($m[2]));
        if (!$src) return $base64;
        imagepalettetotruecolor($src);
        imagesavealpha($src, true);
        $w = imagesx($src); $h = imagesy($src);
        $dst = imagecreatetruecolor($w, $h);
        imagealphablending($dst, false);
        imagesavealpha($dst, true);
        $trans = imagecolorallocatealpha($dst, 0, 0, 0, 127);
        imagefill($dst, 0, 0, $trans);
        for ($px = 0; $px < $w; $px++) {
            for ($py = 0; $py < $h; $py++) {
                $c = imagecolorat($src, $px, $py);
                $a = ($c >> 24) & 0x7F;
                if ($a < 120) {
                    imagesetpixel($dst, $px, $py, imagecolorallocatealpha($dst, $r, $g, $b, $a));
                }
            }
        }
        ob_start(); imagepng($dst); $png = ob_get_clean();
        imagedestroy($src); imagedestroy($dst);
        return 'data:image/png;base64,' . base64_encode($png);
    }

    private function processPhotoBg(string $fotoPath): string {
        $script = dirname(__DIR__) . '/tools/remove_bg.py';
        if (!file_exists($script) || !file_exists($fotoPath)) return '';
        $cacheKey = md5($fotoPath . '|' . filemtime($fotoPath));
        $outPath  = sys_get_temp_dir() . '/cred_photo_' . $cacheKey . '.png';
        if (!file_exists($outPath)) {
            $py  = escapeshellarg('python3');
            $scr = escapeshellarg($script);
            $inp = escapeshellarg($fotoPath);
            $out = escapeshellarg($outPath);
            $cmd = "$py $scr $inp $out navy";
            $result = '';
            if (function_exists('exec')) {
                exec("$cmd 2>&1", $lines);
                $result = implode("\n", $lines);
            } elseif (function_exists('shell_exec')) {
                $result = (string)shell_exec("$cmd 2>&1");
            } elseif (function_exists('proc_open')) {
                $proc = proc_open($cmd, [1 => ['pipe','w'], 2 => ['pipe','w']], $pipes);
                if (is_resource($proc)) {
                    $result = stream_get_contents($pipes[1]) . stream_get_contents($pipes[2]);
                    proc_close($proc);
                }
            }
            if (!str_contains($result, 'OK:') || !file_exists($outPath)) return '';
        }
        return 'data:image/png;base64,' . base64_encode(file_get_contents($outPath));
    }

    private function htmlCredencialBody(array $p, string $qrB64 = ''): string {
        $esc = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');
        $up  = fn($s) => mb_strtoupper(trim((string)$s), 'UTF-8');

        // ── Datos ─────────────────────────────────────────────────────────
        $nombre = $esc($up($p['nombre_completo'] ?? ''));
        $empresa = $esc($up($p['empresa_nombre'] ?? ''));

        // Font-size adaptativo para el nombre según longitud (la zona tiene 37mm ≈ 11 chars a 9pt por línea)
        $nombreLen   = mb_strlen(strip_tags($nombre), 'UTF-8');
        $nombreFSize = match(true) {
            $nombreLen <= 22 => '9pt',
            $nombreLen <= 28 => '7.5pt',
            $nombreLen <= 34 => '6.5pt',
            default          => '5.8pt',
        };
        $nombreTop = match(true) {
            $nombreLen <= 22 => '57.5mm',
            $nombreLen <= 28 => '57mm',
            default          => '56.5mm',
        };

        // Texto del curso igual que en los diplomas: texto_certificado con {capacidad}
        $capVal    = ($p['capacidad_na'] ?? false) ? 'N/A' : trim($p['capacidad'] ?? '');
        $tbase     = trim($p['texto_certificado'] ?? '');
        $cursoCompleto = $esc($up($tbase
            ? str_ireplace('{capacidad}', $capVal, $tbase)
            : ($p['curso_nombre'] ?? '')));

        // El año del folio es el de la fecha del curso, no el de hoy: una
        // credencial regenerada en enero de un curso de diciembre salía con
        // otro folio que el resto de sus documentos y que el sistema.
        $folio = $esc($p['control']
            ? formatoFolio($p['control'], $p['fecha_curso'] ?? null)
            : 'PART-' . str_pad((string)($p['id'] ?? 0), 5, '0', STR_PAD_LEFT));

        $fechaCert = $vigencia = $fechaVig = '';
        if (!empty($p['fecha_curso'])) {
            $ts        = strtotime($p['fecha_curso']);
            $fechaCert = date('d/m/Y', $ts);
            $vigencia  = date('d/m/Y', strtotime('+1 year', $ts));
            $fechaVig  = $fechaCert . ' - ' . $vigencia;
        }

        $dirNombre = 'ING. JOSE MARCOS GONZALEZ CALDERON';
        $dirTitulo = 'DIRECTOR GENERAL &middot; AVBA INSPECTIONS';

        // ── Assets (fondos a resolución original para calidad de impresión) ──
        $anversoB64 = $this->assetB64('credencial_anverso.png');
        $reversoB64 = $this->assetB64('credencial_reverso.png');
        $logoB64    = $this->assetB64('logos/avba.png');

        // Firma: director general siempre — tintada a azul oscuro (firma_director.png es tinta blanca)
        $firmaB64 = $this->assetB64('logos/firma_director.png');
        $firmaTintadaB64 = $firmaB64 ? $this->tintFirmaB64($firmaB64, 10, 26, 50) : '';

        // ── Foto: remoción de fondo, recorte proporcional (6:7), esquinas redondeadas ──
        $fotoB64 = '';
        if (!empty($p['foto_persona_url'])) {
            // Del disco y sólo dentro de uploads/: la URL viene de la base y, en
            // registros viejos, pudo llegar de una pantalla sin validar ('../..').
            $fotoPath = $this->rutaEnUploads((string)$p['foto_persona_url']);
            if ($fotoPath !== '') {
                $bgRemoved = $this->processPhotoBg($fotoPath);
                $raw       = $bgRemoved ?: $this->fotoBase64WithExif($fotoPath);
                // Recortar proporcionalmente al marco: 29.7×35mm → 224×264px (2×)
                $fotoB64 = $this->cropAndResizeB64($raw, 29.7, 35, 224, 264, (bool)$bgRemoved);
            }
        }

        // ── Fragmentos HTML ────────────────────────────────────────────────
        $bgAnverso = $anversoB64
            ? "<img src=\"{$anversoB64}\" style=\"width:86mm;height:133mm;display:block;\">"
            : "<div style=\"width:86mm;height:133mm;background:#051226;\"></div>";

        $bgReverso = $reversoB64
            ? "<img src=\"{$reversoB64}\" style=\"width:86mm;height:133mm;display:block;\">"
            : "<div style=\"width:86mm;height:133mm;background:#051226;\"></div>";

        $escudoHtml = $logoB64
            ? "<img src=\"{$logoB64}\" style=\"width:9mm;height:auto;display:block;\">"
            : '';

        $firmaHtml = ($firmaTintadaB64 ?: $firmaB64)
            ? "<img src=\"" . ($firmaTintadaB64 ?: $firmaB64) . "\" style=\"width:28mm;height:12mm;display:block;margin:0 auto;\">"
            : '';

        // Foto con esquinas redondeadas horneadas en la imagen via GD
        $fotoHtml = $fotoB64
            ? "<img src=\"{$this->addRoundedCorners($fotoB64, 18)}\" style=\"width:29.7mm;height:35mm;display:block;\">"
            : '';

        // QR con esquinas redondeadas
        $qrHtml = $qrB64
            ? "<img src=\"{$this->addRoundedCorners($qrB64, 18)}\" style=\"width:27mm;height:25mm;display:block;\">"
            : '';

        $anverso = <<<HTML
<div style="position:absolute;left:0mm;top:0mm;width:86mm;height:133mm;">{$bgAnverso}</div>
<div style="position:absolute;left:6mm;top:55.9mm;width:29.7mm;height:35mm;overflow:hidden;">{$fotoHtml}</div>
<div style="position:absolute;left:9mm;top:83.5mm;width:8mm;">{$escudoHtml}</div>
<div style="position:absolute;left:6mm;top:52mm;width:38mm;color:#a8ccf0;font-size:5.5pt;font-weight:bold;letter-spacing:0.4px;">{$folio}</div>
<div style="position:absolute;left:47mm;top:{$nombreTop};width:37mm;color:#ffffff;font-size:{$nombreFSize};font-weight:bold;line-height:1.25;word-wrap:break-word;word-break:break-word;overflow-wrap:break-word;letter-spacing:0.2px;">{$nombre}</div>
<div style="position:absolute;left:47mm;top:67mm;width:37mm;color:#c8e0f8;font-size:6pt;line-height:1.35;word-wrap:break-word;">{$cursoCompleto}</div>
<div style="position:absolute;left:47mm;top:79mm;width:37mm;color:#c8e0f8;font-size:6.5pt;font-weight:bold;letter-spacing:0.3px;">{$fechaVig}</div>
<div style="position:absolute;left:47mm;top:90mm;width:37mm;color:#96bce0;font-size:6pt;line-height:1.3;word-wrap:break-word;">{$empresa}</div>
<div style="position:absolute;left:43mm;top:103mm;width:41mm;text-align:center;">
  {$firmaHtml}
  <div style="font-size:5.5pt;font-weight:bold;color:#0a1a32;margin-top:0.5mm;letter-spacing:0.2px;">{$dirNombre}</div>
  <div style="font-size:4pt;color:#1a3050;margin-top:0.3mm;letter-spacing:0.2px;">{$dirTitulo}</div>
</div>
HTML;

        $reverso = <<<HTML
<div style="position:absolute;left:0mm;top:0mm;width:86mm;height:133mm;">{$bgReverso}</div>
<div style="position:absolute;left:29mm;top:63mm;width:27mm;height:25mm;">{$qrHtml}</div>
HTML;

        return $anverso . "\n<pagebreak />\n" . $reverso;
    }

    private function htmlDiploma(array $p, string $qrB64 = ''): string {
        $esc = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');
        $up  = fn($s) => mb_strtoupper(trim((string)$s), 'UTF-8');

        $nombre    = $esc($up($p['nombre_completo'] ?? ''));
        $horas     = (float)($p['duracion_horas'] ?? 0);
        // Con su decimal, como la DC-3 y la lista de participantes (4.5 → «4.5 horas», no «5»)
        $horasStr  = $horas > 0 ? rtrim(rtrim(number_format($horas, 1, '.', ''), '0'), '.') . ' horas' : '';
        $area      = $esc(trim($p['area_tematica'] ?? ''));
        $folio     = $esc($p['control']
            ? formatoFolio($p['control'], $p['fecha_curso'] ?? null)
            : 'PART-' . str_pad((string)$p['id'], 5, '0', STR_PAD_LEFT));
        $emision   = $esc(date('d/m/Y'));

        $capVal    = $p['capacidad_na'] ? 'N/A' : trim($p['capacidad'] ?? '');
        $tbase     = trim($p['texto_certificado'] ?? '');
        $textoCert = $esc($up($tbase
            ? str_ireplace('{capacidad}', $capVal, $tbase)
            : ($p['curso_nombre'] ?? '')));

        $fecha = '';
        if (!empty($p['fecha_curso'])) {
            $fecha = date('d \d\e F \d\e Y', strtotime($p['fecha_curso']));
            foreach (['January'=>'enero','February'=>'febrero','March'=>'marzo','April'=>'abril',
                      'May'=>'mayo','June'=>'junio','July'=>'julio','August'=>'agosto',
                      'September'=>'septiembre','October'=>'octubre','November'=>'noviembre','December'=>'diciembre']
                     as $en => $es) {
                $fecha = str_replace($en, $es, $fecha);
            }
        }
        $fechaEsc = $esc($fecha);

        $instrNombre    = trim($p['instructor_nombre'] ?? '');
        // Diploma: firma siempre del Director General
        $firmaB64  = $this->assetB64('logos/firma_director.png');
        $logoB64   = $this->assetB64('logos/avba.png');
        $selloB64  = $this->assetB64('sellos/sello.png');

        $logoHtml  = $logoB64
            ? "<img src=\"{$logoB64}\" style=\"height:52px;width:auto;display:block;\" alt=\"AVBA\">"
            : '<span style="font-size:11pt;font-weight:bold;color:#C9A84C;">AVBA</span>';
        // Firma blanca con fondo transparente — visible directamente sobre el fondo azul marino
        $firmaHtml = $firmaB64
            ? "<img src=\"{$firmaB64}\" style=\"width:130px;height:62px;display:block;margin:0 auto 3px;\" alt=\"Firma\">"
            : '<div style="height:65px;"></div>';
        $selloHtml = $selloB64
            ? "<img src=\"{$selloB64}\" style=\"width:68px;height:60px;display:block;margin:0 auto;\" alt=\"Sello\">"
            : '';
        $qrHtml = $qrB64
            ? "<img src=\"{$qrB64}\" style=\"width:60px;height:60px;display:block;margin:0 auto;\" alt=\"QR\">"
            : '';

        $infoParts = array_filter([$area, $horasStr ? "Duración: {$horasStr}" : '', $fechaEsc]);
        $infoLine  = implode(' &nbsp;·&nbsp; ', $infoParts);

        $qrSelloCell = "<td style=\"vertical-align:middle;padding:0 5px;\">{$selloHtml}</td>"
                     . ($qrHtml ? "<td style=\"vertical-align:middle;padding:0 5px;\">{$qrHtml}</td>" : '');

        return <<<HTML
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
@page { margin: 5mm; }
* { margin: 0; padding: 0; }
html, body { height: 100%; font-family: DejaVu Sans, Arial, sans-serif; margin: 0; }
table table td { border: none; }
</style>
</head>
<body>

<!-- OUTER FRAME -->
<table style="width:100%;border-collapse:collapse;border:3px double #C9A84C;background:#FFFDF5;">

  <!-- ① HEADER AZUL -->
  <tr>
    <td style="background:#0D1B4B;padding:4mm 10mm;border-bottom:3px solid #C9A84C;">
      <table style="width:100%;border-collapse:collapse;"><tr>
        <td style="width:120px;vertical-align:middle;">{$logoHtml}</td>
        <td style="text-align:center;vertical-align:middle;">
          <div style="font-size:13pt;font-weight:bold;color:#C9A84C;letter-spacing:5px;">AVBA CERTIFICACIONES</div>
          <div style="font-size:6pt;color:#7A94C4;letter-spacing:2px;margin-top:1.5mm;">INSPECCIÓN INDUSTRIAL &nbsp;·&nbsp; CAPACITACIÓN ESPECIALIZADA</div>
        </td>
        <td style="width:120px;text-align:right;vertical-align:middle;">
          <span style="font-size:6pt;color:#5A6888;font-style:italic;">avba.com.mx</span>
        </td>
      </tr></table>
    </td>
  </tr>

  <!-- ② LÍNEA DORADA SUPERIOR -->
  <tr>
    <td style="background:#FFFDF5;padding:4mm 16mm 0;">
      <table style="width:100%;border-collapse:collapse;"><tr>
        <td style="border-bottom:1.5px solid #C9A84C;height:1px;"></td>
        <td style="width:18px;text-align:center;font-size:10pt;color:#C9A84C;padding:0 4px;">&#9670;</td>
        <td style="border-bottom:1.5px solid #C9A84C;height:1px;"></td>
      </tr></table>
    </td>
  </tr>

  <!-- ③ CONTENIDO PRINCIPAL (altura natural por espaciado, sin height fijo) -->
  <tr>
    <td style="text-align:center;padding:9mm 20mm;background:#FFFDF5;vertical-align:middle;">

      <div style="font-family:DejaVu Serif,Georgia,serif;font-size:60pt;font-weight:bold;
                  color:#B8882A;letter-spacing:16px;line-height:1;margin-bottom:9mm;">DIPLOMA</div>

      <table style="margin:0 auto 9mm;border-collapse:collapse;width:220px;"><tr>
        <td style="border-bottom:1.5px solid #C9A84C;height:1px;"></td>
        <td style="width:14px;text-align:center;font-size:8pt;color:#C9A84C;padding:0 3px;">&#9670;</td>
        <td style="border-bottom:1.5px solid #C9A84C;height:1px;"></td>
      </tr></table>

      <div style="font-size:10pt;color:#999;font-style:italic;margin-bottom:9mm;">Se hace constar que</div>

      <div style="font-family:DejaVu Serif,Georgia,serif;font-size:30pt;font-style:italic;
                  color:#0D1B4B;line-height:1.2;margin-bottom:9mm;">{$nombre}</div>

      <div style="width:70%;height:1.5px;background:#C9A84C;margin:0 auto 9mm;"></div>

      <div style="font-size:10pt;color:#555;margin-bottom:9mm;">Ha concluido satisfactoriamente el programa de capacitación:</div>

      <table style="margin:0 auto 9mm;border-collapse:collapse;"><tr>
        <td style="font-size:14pt;font-weight:bold;color:#0D1B4B;text-transform:uppercase;
                   letter-spacing:1px;padding:3.5mm 35px;
                   border-top:3px solid #C9A84C;border-bottom:3px solid #C9A84C;">{$textoCert}</td>
      </tr></table>

      <div style="font-size:8.5pt;color:#777;margin-bottom:9mm;">{$infoLine}</div>

      <div style="font-size:8.5pt;color:#666;line-height:1.85;padding:7mm 20mm;
                  border-top:1px solid #E0D5B0;border-bottom:1px solid #E0D5B0;">
        En reconocimiento a su dedicación, esfuerzo y participación activa durante el programa
        de capacitación, y en cumplimiento de los criterios de evaluación establecidos, se expide
        el presente <strong style="color:#0D1B4B;">DIPLOMA</strong> como constancia oficial de
        competencia técnica adquirida en materia de seguridad industrial.
      </div>

    </td>
  </tr>

  <!-- ④ LÍNEA DORADA INFERIOR -->
  <tr>
    <td style="background:#FFFDF5;padding:0 16mm 3mm;">
      <table style="width:100%;border-collapse:collapse;"><tr>
        <td style="border-bottom:1.5px solid #C9A84C;height:1px;"></td>
        <td style="width:18px;text-align:center;font-size:10pt;color:#C9A84C;padding:0 4px;">&#9670;</td>
        <td style="border-bottom:1.5px solid #C9A84C;height:1px;"></td>
      </tr></table>
    </td>
  </tr>

  <!-- ⑤ FOOTER AZUL — solo Director General + sello/QR centrados -->
  <tr>
    <td style="background:#0D1B4B;padding:4mm 12mm;border-top:3px solid #C9A84C;">
      <table style="width:100%;border-collapse:collapse;"><tr>

        <!-- Firma Director General (izquierda) -->
        <td style="width:40%;text-align:center;padding:0 8mm;vertical-align:bottom;">
          {$firmaHtml}
          <div style="width:90%;height:1.5px;background:#C9A84C;margin:0 auto 2mm;"></div>
          <div style="font-size:8.5pt;font-weight:bold;color:#C9A84C;">ING. JOSÉ MARCOS GONZÁLEZ CALDERÓN</div>
          <div style="font-size:6pt;color:#7A94C4;margin-top:1mm;">Director General &nbsp;·&nbsp; AVBA Certificaciones</div>
        </td>

        <!-- Sello + QR + folio (centro-derecha) -->
        <td style="width:60%;text-align:center;padding:0 8mm;vertical-align:middle;">
          <table style="margin:0 auto;border-collapse:collapse;"><tr>
            {$qrSelloCell}
          </tr></table>
          <div style="font-size:6pt;color:#5A6888;margin-top:2mm;letter-spacing:0.3px;">
            {$folio} &nbsp;·&nbsp; Emisión: {$emision}
          </div>
        </td>

      </tr></table>
    </td>
  </tr>

</table>
</body>
</html>
HTML;
    }

    /** Documentos que acepta un auto-registro (INE por ambos lados, CURP, licencia…). */
    private const MAX_DOCS_AUTOREGISTRO = 5;

    /**
     * Tope de auto-registros por sesión. El código del curso se comparte con
     * todo el grupo y la página es pública: sin tope, quien lo tenga puede
     * llenar la cola de Calidad (y el disco) con registros falsos.
     */
    private const MAX_AUTOREGISTROS_SESION = 200;

    // ── AUTOREGISTRO COMPLETO POR PARTICIPANTE ────────────
    /**
     * Lo que cambió, y por qué:
     *  · sin empresa, el folio es del prefijo reservado (controlSinCliente).
     *    Antes se llamaba generarControl con el NOMBRE DE LA PERSONA, que la
     *    daba de alta como empresa en el catálogo de clientes;
     *  · el folio se pide hasta que todo se validó y los archivos subieron:
     *    un registro que fallaba a medias ya no deja clientes ni folios;
     *  · nombre y puesto en texto estándar, como en el resto del sistema;
     *  · a lo más MAX_DOCS_AUTOREGISTRO documentos (de 8 MB las imágenes y
     *    20 MB los PDF) y un tope de registros por sesión;
     *  · un doble envío ya no crea a la persona dos veces: si ya está en el
     *    mismo curso y fecha, se devuelve su registro;
     *  · usuario_registro es el instructor de la sesión (quien firma su DC-3);
     *    el origen queda en origen_registro = 'PARTICIPANTE'.
     */
    public function participanteRegistrar(array $payload, array $files, int $sesionId): array {
        $nombre    = mb_substr(textoEstandar($payload['nombre_completo'] ?? ''), 0, 300);
        $curp      = strtoupper(trim((string)($payload['curp'] ?? '')));
        $puesto    = mb_substr(textoEstandar($payload['puesto'] ?? ''), 0, 200);
        $cursoId   = (int)($payload['curso_id'] ?? 0);
        $empresaId = (int)($payload['sesion_empresa_id'] ?? 0); // ID en sesion_empresas

        if (!$nombre)   return ['status' => 'error', 'message' => 'El nombre completo es obligatorio.'];
        if (!$cursoId)  return ['status' => 'error', 'message' => 'Selecciona el curso que te corresponde.'];

        // Validar CURP si se proporcionó
        if ($curp) {
            $curpCheck = validarCURPCompleta($curp);
            if (!$curpCheck['valida']) return ['status' => 'error', 'message' => $curpCheck['error']];
        }

        // Verificar que el curso pertenece a esta sesión
        $stmtC = $this->pdo->prepare(
            "SELECT 1 FROM sesion_cursos WHERE sesion_acceso_id = ? AND curso_id = ?"
        );
        $stmtC->execute([$sesionId, $cursoId]);
        if (!$stmtC->fetch()) return ['status' => 'error', 'message' => 'El curso seleccionado no pertenece a esta sesión.'];

        // Obtener datos de la sesión
        $stmtS = $this->pdo->prepare(
            "SELECT a.sesion_nombre, a.fecha_curso, u.usuario AS instructor
               FROM curso_sesiones_acceso a
               LEFT JOIN usuarios u ON u.id = a.inspector_id
              WHERE a.id = ? AND a.activa = 1"
        );
        $stmtS->execute([$sesionId]);
        $sesion = $stmtS->fetch();
        if (!$sesion) return ['status' => 'error', 'message' => 'Sesión no encontrada o cerrada.'];

        // Obtener datos de empresa desde sesion_empresas
        $empresaNombre = '';
        $empresaRfc    = '';
        $empresaRep    = '';
        $empresaDir    = '';
        $primeraParte  = null;
        if ($empresaId) {
            $stmtE = $this->pdo->prepare(
                "SELECT nombre_empresa, rfc, representante, direccion, primera_parte
                 FROM sesion_empresas WHERE id = ? AND sesion_acceso_id = ?"
            );
            $stmtE->execute([$empresaId, $sesionId]);
            $emp = $stmtE->fetch();
            if ($emp) {
                $empresaNombre = trim((string)$emp['nombre_empresa']);
                $empresaRfc    = $emp['rfc']           ?? '';
                $empresaRep    = $emp['representante']  ?? '';
                $empresaDir    = $emp['direccion']      ?? '';
                $primeraParte  = $emp['primera_parte']  ?? null;
            }
        }

        // ¿Ya se registró (doble toque, reintento sin señal)? Se devuelve su registro.
        // Aquí no se le pone la huella de este teléfono (marcarTelefonoRegistro):
        // la coincidencia es por CURP o por nombre y empresa, que ve todo el
        // grupo, y no prueba que sea la misma persona. El reintento del mismo
        // teléfono no la necesita (ya la puso su primer envío), y un registro
        // que capturó el instructor no debe quedar en manos de quien escriba
        // ese nombre.
        $previo = $this->participanteYaRegistrado($cursoId, (string)($sesion['fecha_curso'] ?? ''), $curp, $nombre, $empresaNombre, $sesionId);
        if ($previo) {
            $r = $this->completarRegistroDeExamen($previo, $files, $sesionId, $puesto);
            if (!empty($r['error'])) return ['status' => 'error', 'message' => $r['error']];
            $this->vincularSesion($sesionId, (int)$previo['id']);
            $traiaArchivos = !empty($files['foto_persona']['tmp_name'])
                || (bool)array_filter(array_keys($files), fn($k) => str_starts_with((string)$k, 'documento_') && !empty($files[$k]['tmp_name']));
            if ($r['guardados']) {
                $msg = 'Ya estabas registrado en este curso (por tu evaluación): se agregó a ese registro tu '
                     . implode(' y tu ', $r['guardados']) . '.';
            } elseif ($traiaArchivos) {
                $msg = 'Ya estabas registrado en este curso, así que no se creó otro registro ni se guardaron los archivos. '
                     . 'Si falta tu foto o tu identificación, o hay que cambiarlas, entrégaselas a tu instructor.';
            } else {
                $msg = 'Ya estabas registrado en este curso.';
            }
            return ['status' => 'success', 'message' => $msg,
                    'id' => (int)$previo['id'], 'control' => $previo['control'], 'ya_existia' => true];
        }

        // Tope de registros por sesión.
        $stmtN = $this->pdo->prepare("SELECT COUNT(*) FROM sesion_acceso_participantes WHERE sesion_acceso_id = ?");
        $stmtN->execute([$sesionId]);
        if ((int)$stmtN->fetchColumn() >= self::MAX_AUTOREGISTROS_SESION) {
            return ['status' => 'error', 'message' => 'Esta sesión ya alcanzó el máximo de registros. Comunícate con tu instructor.'];
        }

        // Documentos: se cuentan antes de subir nada.
        $docKeys = array_values(array_filter(array_keys($files), fn($k) => str_starts_with((string)$k, 'documento_')
            && !empty($files[$k]['tmp_name']) && is_uploaded_file($files[$k]['tmp_name'])));
        if (count($docKeys) > self::MAX_DOCS_AUTOREGISTRO) {
            return ['status' => 'error', 'message' => 'Puedes subir hasta ' . self::MAX_DOCS_AUTOREGISTRO . ' documentos.'];
        }
        // Sólo se guarda el primero: la fila tiene un solo lugar para la
        // identificación (foto_documentacion_url) y los demás se subían al
        // disco sin que ninguna pantalla los mostrara. participante.html ya
        // pide uno solo; una página vieja en caché que mande varios no deja
        // archivos sueltos.
        $docKeys = array_slice($docKeys, 0, 1);

        // Subir foto de medio cuerpo (la pantalla la exige)
        $fotoPersonaUrl = null;
        if (!empty($files['foto_persona']['tmp_name']) && is_uploaded_file($files['foto_persona']['tmp_name'])) {
            $res = $this->subirFoto($files['foto_persona'], 'participantes/persona');
            if ($res['status'] !== 'success') return $res;
            $fotoPersonaUrl = $res['url'];
        }

        // Subir documentos (imágenes o PDF). Uno que no pase la validación ya
        // no se ignora en silencio: se avisa para que lo cambie, y lo que ya se
        // había subido en este intento se borra (si no, cada reintento dejaría
        // fotos huérfanas de la persona en el servidor).
        $fotoDocUrl = null;
        $docsUrls   = [];
        foreach ($docKeys as $key) {
            $file = $files[$key];
            $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
            $res = $ext === 'pdf'
                ? $this->subirArchivoPdf($file, 'participantes/documentos')
                : $this->subirFoto($file, 'participantes/documentos');
            if ($res['status'] !== 'success') {
                $this->borrarSubidos(array_merge([$fotoPersonaUrl], $docsUrls));
                return ['status' => 'error', 'message' => 'Documento «' . mb_substr(basename((string)($file['name'] ?? '')), 0, 60) . '»: ' . $res['message']];
            }
            $docsUrls[] = $res['url'];
        }
        if ($docsUrls) $fotoDocUrl = $docsUrls[0]; // primer doc como foto_documentacion_url

        // Insertar registro en participantes_cursos
        $this->ensureEstatusColumn();
        $this->ensureQrColumn();
        $this->ensureParticipanteColumns();

        // Folio: con empresa de la sesión (la configuró el instructor), el de
        // esa empresa; sin empresa, el prefijo reservado de los independientes.
        $control = $empresaNombre !== ''
            ? generarControl($this->pdo, $empresaNombre)
            : controlSinCliente($this->pdo);

        $cols = "nombre_completo, curp, puesto, curso_id, fecha_curso, control,
                 empresa_nombre, empresa_rfc, empresa_representante, empresa_direccion,
                 foto_persona_url, foto_documentacion_url, estatus, usuario_registro";
        $vals = "?,?,?,?,?,?,?,?,?,?,?,?,'PENDIENTE',?";
        $par  = [
            $nombre,
            $curp    ?: null,
            $puesto  ?: null,
            $cursoId,
            $sesion['fecha_curso'],
            $control,
            $empresaNombre ?: null,
            $empresaRfc    ?: null,
            $empresaRep    ?: null,
            $empresaDir    ?: null,
            $fotoPersonaUrl,
            $fotoDocUrl,
            $sesion['instructor'] ?: 'PARTICIPANTE',
        ];
        if (columnaExiste($this->pdo, 'participantes_cursos', 'origen_registro')) {
            $cols .= ", origen_registro";
            $vals .= ", 'PARTICIPANTE'";
        }
        $this->pdo->prepare("INSERT INTO participantes_cursos ($cols) VALUES ($vals)")->execute($par);
        $participanteId = (int)$this->pdo->lastInsertId();

        // Vincular a la sesión, con la huella del teléfono que hizo el registro
        // (sólo ese podrá corregirlo, ver participanteAutoGuardar).
        $this->vincularSesion($sesionId, $participanteId);
        $this->marcarTelefonoRegistro($sesionId, $participanteId);

        // Actualizar cliente si viene de empresa existente
        if ($primeraParte) {
            try {
                $this->pdo->prepare(
                    "INSERT IGNORE INTO clientes (nombre_cliente, primera_parte) VALUES (?,?)"
                )->execute([$empresaNombre, $primeraParte]);
            } catch (\PDOException $e) {}
        }

        return ['status' => 'success', 'message' => 'Registro guardado correctamente.', 'id' => $participanteId, 'control' => $control];
    }

    /**
     * Cuando quien se registra en el formulario ya tenía fila porque aprobó
     * la evaluación de la sesión (origen EXAMEN), esa fila no tiene foto ni
     * identificación: el examen no las pide. Antes se le respondía «Ya
     * estabas registrado» y se tiraba lo que subió, y la credencial no se
     * podía emitir. Ahora lo recién subido se guarda en esa fila, sólo en los
     * campos vacíos (nunca reemplaza nada), y sólo si:
     *  · la fila salió del examen (las demás las capturó alguien que ya se
     *    ocupó de las fotos, o el propio teléfono con el formulario);
     *  · sigue PENDIENTE o DEVUELTO (Calidad todavía la revisa: ve la foto);
     *  · está ligada a esta misma sesión.
     * Devuelve ['guardados' => [qué se guardó], 'error' => mensaje si un
     * archivo no pasó la validación].
     */
    private function completarRegistroDeExamen(array $fila, array $files, int $sesionId, string $puesto): array {
        $out = ['guardados' => [], 'error' => null];
        $vacio = fn($v) => trim((string)$v) === '';
        if (strtoupper((string)($fila['origen_registro'] ?? '')) !== 'EXAMEN') return $out;
        if (!in_array(strtoupper(trim((string)($fila['estatus'] ?? ''))), ['', 'PENDIENTE', 'DEVUELTO'], true)) return $out;
        try {
            $st = $this->pdo->prepare(
                "SELECT 1 FROM sesion_acceso_participantes WHERE sesion_acceso_id = ? AND participante_id = ?"
            );
            $st->execute([$sesionId, (int)$fila['id']]);
            if (!$st->fetchColumn()) return $out;
        } catch (\Throwable $e) { return $out; }

        $sets = [];
        $par  = [];
        $subidos = [];
        if ($vacio($fila['foto_persona_url'] ?? '') && !empty($files['foto_persona']['tmp_name'])
                && is_uploaded_file($files['foto_persona']['tmp_name'])) {
            $res = $this->subirFoto($files['foto_persona'], 'participantes/persona');
            if ($res['status'] !== 'success') return ['guardados' => [], 'error' => $res['message']];
            $subidos[] = $res['url'];
            $sets[] = "foto_persona_url = IF(foto_persona_url IS NULL OR foto_persona_url = '', ?, foto_persona_url)";
            $par[]  = $res['url'];
            $out['guardados'][] = 'foto';
        }
        if ($vacio($fila['foto_documentacion_url'] ?? '')) {
            // El primer documento, como en el alta normal.
            foreach (array_keys($files) as $k) {
                if (!str_starts_with((string)$k, 'documento_') || empty($files[$k]['tmp_name'])
                        || !is_uploaded_file($files[$k]['tmp_name'])) continue;
                $file = $files[$k];
                $res = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION)) === 'pdf'
                    ? $this->subirArchivoPdf($file, 'participantes/documentos')
                    : $this->subirFoto($file, 'participantes/documentos');
                if ($res['status'] !== 'success') {
                    $this->borrarSubidos($subidos);
                    return ['guardados' => [], 'error' => 'Documento «' . mb_substr(basename((string)($file['name'] ?? '')), 0, 60) . '»: ' . $res['message']];
                }
                $subidos[] = $res['url'];
                $sets[] = "foto_documentacion_url = IF(foto_documentacion_url IS NULL OR foto_documentacion_url = '', ?, foto_documentacion_url)";
                $par[]  = $res['url'];
                $out['guardados'][] = 'identificación';
                break;
            }
        }
        if (!$sets) return $out;
        if ($puesto !== '' && $vacio($fila['puesto'] ?? '')) {
            $sets[] = "puesto = IF(puesto IS NULL OR puesto = '', ?, puesto)";
            $par[]  = $puesto;
        }
        try {
            $par[] = (int)$fila['id'];
            $this->pdo->prepare(
                "UPDATE participantes_cursos SET " . implode(', ', $sets) . "
                  WHERE id = ? AND (estatus IS NULL OR estatus IN ('', 'PENDIENTE', 'DEVUELTO'))"
            )->execute($par);
        } catch (\Throwable $e) {
            error_log('[participanteRegistrar] completar registro del examen: ' . $e->getMessage());
            $this->borrarSubidos($subidos);
            return ['guardados' => [], 'error' => null];
        }
        return $out;
    }

    /**
     * Guarda en sesion_acceso_participantes.token_registro la huella (sha256)
     * del token del curso con que llegó el registro. Todo el grupo entra con el
     * mismo código de la sesión; la huella es lo que distingue al teléfono que
     * se registró, y participanteAutoGuardar la exige para corregir. Sólo se
     * pone si está vacía (nunca cambia de dueño). La columna la crea
     * Auth::ensureParticipanteTables, que ya corrió al validar el token; si no
     * está, el registro sigue igual y simplemente nadie lo corrige desde el
     * teléfono.
     */
    private function marcarTelefonoRegistro(int $sesionId, int $participanteId): void {
        $token = function_exists('avbaTokenSesionActual') ? avbaTokenSesionActual() : null;
        if (!$sesionId || !$participanteId || !$token) return;
        if (!columnaExiste($this->pdo, 'sesion_acceso_participantes', 'token_registro')) return;
        try {
            $this->pdo->prepare(
                "UPDATE sesion_acceso_participantes SET token_registro = ?
                  WHERE sesion_acceso_id = ? AND participante_id = ? AND token_registro IS NULL"
            )->execute([hash('sha256', $token), $sesionId, $participanteId]);
        } catch (\Throwable $e) {
            error_log('[participanteRegistrar] huella del teléfono: ' . $e->getMessage());
        }
    }

    /**
     * Ruta en disco de un archivo de uploads/ a partir de la URL guardada, o ''
     * si no existe o queda fuera de UPLOAD_DIR. Los PDF y las fotos se leen
     * siempre del disco, nunca por HTTP: varias de esas carpetas se cierran al
     * acceso directo (AVBA_CARPETAS_PROTEGIDAS).
     *
     * Entiende todas las formas en que la base guarda esas URL: 'uploads/…'
     * (PDF reemplazados a mano, fotos del personal AVBA), '/uploads/…',
     * UPLOAD_URL + ruta (http con el dominio de producción), https y un enlace
     * descargar.php?tipo=archivo&f=… (urlArchivoOriginal lo vuelve 'uploads/…').
     * Antes se hacía str_replace(UPLOAD_URL, UPLOAD_DIR, …): en producción
     * UPLOAD_URL es 'http://dominio/uploads/' y con las formas relativas no
     * cambiaba nada, así que el PDF reemplazado a mano no se adjuntaba y la
     * credencial de un empleado AVBA salía sin foto.
     */
    private function rutaEnUploads(?string $url): string {
        $url = trim((string)$url);
        if ($url === '') return '';
        if (function_exists('urlArchivoOriginal')) $url = trim((string)urlArchivoOriginal($url));
        $ruta = '/' . ltrim(rawurldecode((string)(parse_url($url, PHP_URL_PATH) ?: '')), '/');
        $rel  = null;
        $prefijos = ['/uploads/'];
        $deConfig = defined('UPLOAD_URL') ? (string)parse_url((string)UPLOAD_URL, PHP_URL_PATH) : '';
        if ($deConfig !== '' && trim($deConfig, '/') !== '') $prefijos[] = '/' . trim($deConfig, '/') . '/';
        foreach (array_unique($prefijos) as $pre) {
            if (($i = strpos($ruta, $pre)) !== false) { $rel = substr($ruta, $i + strlen($pre)); break; }
        }
        // Nunca salir de uploads/, ni con '..' ni con un enlace simbólico.
        if ($rel === null || $rel === '' || str_contains($rel, '..') || str_contains($rel, "\0")) return '';
        $base = realpath(rtrim(defined('UPLOAD_DIR') ? (string)UPLOAD_DIR : dirname(__DIR__) . '/uploads/', '/\\'));
        $abs  = $base ? realpath($base . '/' . $rel) : false;
        if ($abs === false || !str_starts_with($abs, $base . DIRECTORY_SEPARATOR)) return '';
        return is_file($abs) ? $abs : '';
    }

    /** Borra archivos recién subidos en un intento que no terminó (sólo dentro de uploads/). */
    private function borrarSubidos(array $urls): void {
        $base = realpath(rtrim(defined('UPLOAD_DIR') ? (string)UPLOAD_DIR : dirname(__DIR__) . '/uploads/', '/\\'));
        if (!$base) return;
        foreach ($urls as $u) {
            if (!is_string($u) || $u === '' || !str_starts_with($u, UPLOAD_URL)) continue;
            $abs = realpath($base . '/' . substr($u, strlen(UPLOAD_URL)));
            if ($abs && is_file($abs) && str_starts_with($abs, $base . DIRECTORY_SEPARATOR)) @unlink($abs);
        }
    }

    // ── SUBIR PDF ─────────────────────────────────────────
    private function subirArchivoPdf(array $file, string $subdir): array {
        if (($file['size'] ?? 0) > 20 * 1024 * 1024)
            return ['status' => 'error', 'message' => 'El archivo no debe superar 20 MB.'];

        $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
        if ($ext !== 'pdf') return ['status' => 'error', 'message' => 'Solo se permiten archivos PDF.'];

        // Verificar MIME real (no confiar solo en la extensión del cliente)
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        $mime  = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);
        if ($mime !== 'application/pdf')
            return ['status' => 'error', 'message' => 'El archivo no es un PDF válido.'];

        // Verificar que empieza con la firma de PDF (%PDF-)
        $fh = fopen($file['tmp_name'], 'rb');
        $header = fread($fh, 5);
        fclose($fh);
        if ($header !== '%PDF-')
            return ['status' => 'error', 'message' => 'El archivo no es un PDF válido.'];

        $dir = rtrim(UPLOAD_DIR, '/') . '/' . $subdir . '/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $nombre  = date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        $destino = $dir . $nombre;
        if (!move_uploaded_file($file['tmp_name'], $destino)) {
            return ['status' => 'error', 'message' => 'Error al guardar el archivo.'];
        }
        $url = rtrim(UPLOAD_URL, '/') . '/' . $subdir . '/' . $nombre;
        return ['status' => 'success', 'url' => $url];
    }

    // ── AUTOGUARDADO POR PARTICIPANTE ─────────────────────
    public function participanteAutoGuardar(array $payload, int $sesionId): array {
        $participanteId = (int)($payload['participante_id'] ?? 0);
        if (!$participanteId) return ['status' => 'error', 'message' => 'participante_id requerido.'];

        // Verificar que el participante pertenece a esta sesión. La huella sólo
        // se pide si la columna existe: nombrar una que falta rompería la
        // consulta entera (sin ella no hay huella y no se corrige nada).
        $conHuella = columnaExiste($this->pdo, 'sesion_acceso_participantes', 'token_registro');
        $stmt = $this->pdo->prepare(
            "SELECT p.estatus, " . ($conHuella ? 's.token_registro' : 'NULL AS token_registro') . "
               FROM sesion_acceso_participantes s
               JOIN participantes_cursos p ON p.id = s.participante_id
              WHERE s.sesion_acceso_id = ? AND s.participante_id = ?"
        );
        $stmt->execute([$sesionId, $participanteId]);
        $fila = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$fila) return ['status' => 'error', 'message' => 'Participante no pertenece a esta sesión.'];
        $estatus = $fila['estatus'];

        // Sólo corrige el teléfono que hizo el registro. Todo el grupo entra
        // con el mismo código y la lista de la sesión trae los ids de todos,
        // así que con ese código se cambiaba el nombre o la CURP de un
        // compañero. participanteRegistrar guarda la huella del token con que
        // se registró; sin huella (lo capturó el instructor, salió del examen o
        // es de antes de este cambio) ningún teléfono lo corrige: lo hacen el
        // instructor o Calidad, como con cualquier participante. Ninguna
        // pantalla usa hoy esta acción (participante.html sólo registra), así
        // que nadie pierde nada. Se revisa antes que el estatus para no decirle
        // a otro en qué va un registro ajeno.
        $token  = function_exists('avbaTokenSesionActual') ? (string)(avbaTokenSesionActual() ?? '') : '';
        $huella = trim((string)($fila['token_registro'] ?? ''));
        if ($huella === '' || $token === '' || !hash_equals($huella, hash('sha256', $token))) {
            return ['status' => 'error', 'message' =>
                'Sólo se puede corregir desde el teléfono con que te registraste. Pide la corrección a tu instructor.'];
        }

        // Con el código del curso (que conoce todo el grupo) se cambiaban
        // nombre y CURP de constancias ya aprobadas o emitidas. Sólo se
        // corrige lo que Calidad todavía no aprueba.
        if (!in_array(strtoupper(trim((string)$estatus)), ['', 'PENDIENTE', 'DEVUELTO'], true)) {
            return ['status' => 'error', 'message' => 'Tu registro ya fue revisado por Calidad: pide la corrección a tu instructor.'];
        }

        $sets   = [];
        $params = [];

        if (!empty($payload['nombre_completo'])) {
            $n = mb_substr(textoEstandar($payload['nombre_completo']), 0, 300);
            if ($n === '') return ['status' => 'error', 'message' => 'El nombre completo es obligatorio.'];
            $sets[]   = 'nombre_completo = ?';
            $params[] = $n;
        }
        if (!empty($payload['curp'])) {
            $curp      = strtoupper(trim($payload['curp']));
            $curpCheck = validarCURPCompleta($curp);
            if (!$curpCheck['valida']) return ['status' => 'error', 'message' => $curpCheck['error']];
            $sets[]   = 'curp = ?';
            $params[] = $curp;
        }

        if (empty($sets)) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $params[] = $participanteId;
        $this->pdo->prepare(
            "UPDATE participantes_cursos SET " . implode(', ', $sets) . " WHERE id = ?"
        )->execute($params);

        return ['status' => 'success', 'message' => 'Datos guardados correctamente.'];
    }

    // Configuración de mPDF de los documentos de personal. La DC-3 mide su anverso con esta misma
    // configuración (ConstanciaDC3), así que cualquier cambio aquí aplica a ambos.
    private function configMpdf($format = 'A4'): array {
        $config = [
            'mode'          => 'utf-8',
            'format'        => $format,
            'margin_left'   => 0, 'margin_right'  => 0,
            'margin_top'    => 0, 'margin_bottom' => 0,
            'margin_header' => 0, 'margin_footer' => 0,
            'dpi'           => 96,
            'default_font'  => 'dejavusans',
            'tempDir'       => sys_get_temp_dir() . '/mpdf',
        ];
        // Tipografías de la marca (Inter y Montserrat) con nombres propios:
        // sólo las usa el documento que las pide —hoy la DC-3—, así que el
        // diploma, el certificado y la credencial salen igual que antes.
        if (!class_exists('Certificaciones') && is_file(__DIR__ . '/Certificaciones.php')) {
            require_once __DIR__ . '/Certificaciones.php';
        }
        if (method_exists('Certificaciones', 'fuentesAvba')) {
            $config += \Certificaciones::fuentesAvba();
        }
        return $config;
    }

    private function htmlToPdfMpdf(string $html, string $folio, string $sufijo = 'CERT', $format = 'A4'): string {
        if (!class_exists('\\Mpdf\\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\Mpdf\\Mpdf')) {
            throw new \RuntimeException('mPDF no disponible. Verifica vendor/autoload.php.');
        }

        $rutaDir = UPLOAD_DIR . 'personal/docs/';
        if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

        $mpdf = new \Mpdf\Mpdf($this->configMpdf($format));
        $mpdf->SetBasePath(__DIR__ . '/../');
        $mpdf->SetHTMLFooter('');

        $prevBacktrack = (int) ini_get('pcre.backtrack_limit');
        ini_set('pcre.backtrack_limit', 200000000);

        // Use split mode (HEADER_CSS + HTML_BODY) — same pattern as Certificaciones.php.
        // WriteHTML($fullHtml) with a complete document ignores @page margins in mPDF,
        // producing hundreds of blank pages. The split mode processes them correctly.
        $css      = '';
        $bodyHtml = $html;
        if (preg_match('/<style[^>]*>(.*?)<\/style>/is', $html, $mStyle)) {
            $css = $mStyle[1];
        }
        if (preg_match('/<body[^>]*>(.*)<\/body>/is', $html, $mBody)) {
            $bodyHtml = $mBody[1];
        }

        if ($css !== '') $mpdf->WriteHTML($css, \Mpdf\HTMLParserMode::HEADER_CSS);
        $mpdf->WriteHTML($bodyHtml, \Mpdf\HTMLParserMode::HTML_BODY);

        ini_set('pcre.backtrack_limit', $prevBacktrack);

        // La contraseña de propietario sale de la configuración del servidor
        // (PDF_CLAVE_PROPIETARIO), no de una cadena fija en el código.
        $mpdf->SetProtection(['print'], '', clavePropietarioPdf());

        // personal/docs no es carpeta protegida y el PDF lleva nombre, CURP y
        // folio: con sólo folio y hora el nombre se podía adivinar. La parte
        // aleatoria va al final para no alterar el orden por fecha.
        $nombre  = $sufijo . '_AVBA_' . $folio . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        $destino = $rutaDir . $nombre;
        $mpdf->Output($destino, 'F');
        return UPLOAD_URL . 'personal/docs/' . $nombre;
    }

    private function htmlCertificado(array $p, string $qrB64 = '', bool $sinSellos = false): string {
        $templatePath = __DIR__ . '/../certificado_personal_preview.html';
        if (file_exists($templatePath)) {
            return $this->renderPersonalCertTemplate($templatePath, $p, $qrB64, $sinSellos);
        }
        // Fallback inline HTML (should never be needed if template file is present)
        $e = fn($s) => htmlspecialchars($this->sinAcentos((string)($s ?? '')), ENT_QUOTES, 'UTF-8');
        $folio = $e($p['control']
            ? formatoFolio($p['control'], $p['fecha_curso'] ?? null)
            : 'PART-' . str_pad((string)$p['id'], 5, '0', STR_PAD_LEFT));
        $nombre  = $e(mb_strtoupper(trim($p['nombre_completo'] ?? ''), 'UTF-8'));
        $empresa = $e(mb_strtoupper(trim($p['empresa_nombre'] ?? ''), 'UTF-8'));
        $curso   = $e(mb_strtoupper(trim($p['curso_nombre'] ?? ''), 'UTF-8'));
        return "<!DOCTYPE html><html><body><h2>Certificado: {$folio}</h2><p>{$nombre}</p><p>{$empresa}</p><p>{$curso}</p></body></html>";
    }

    private function renderPersonalCertTemplate(string $path, array $p, string $qrB64, bool $sinSellos = false): string {
        $e = fn($s) => htmlspecialchars((string)($s ?? ''), ENT_QUOTES, 'UTF-8');

        $folio = $e($p['control']
            ? formatoFolio($p['control'], $p['fecha_curso'] ?? null)
            : 'PART-' . str_pad((string)$p['id'], 5, '0', STR_PAD_LEFT));

        $capVal     = $p['capacidad_na'] ? 'N/A' : trim($p['capacidad'] ?? '');
        $tbase      = trim($p['texto_certificado'] ?? '');
        $acreditado = $e(mb_strtoupper(
            $tbase ? str_ireplace('{capacidad}', $capVal, $tbase) : ($p['curso_nombre'] ?? ''),
            'UTF-8'
        ));

        $noAcreditacion = numeroAcreditacion();

        // Blank 1×1 GIF as QR placeholder (avoids broken-image icon)
        $qrPlaceholder = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

        $map = [
            '{folio}'              => $folio,
            '{participante}'       => $e(mb_strtoupper(trim($p['nombre_completo'] ?? ''), 'UTF-8')),
            '{curp}'               => $e(strtoupper(trim($p['curp'] ?? ''))),
            '{puesto}'             => $e(mb_strtoupper(trim($p['puesto'] ?? ''), 'UTF-8')),
            '{empresa}'            => $e(mb_strtoupper(trim($p['empresa_nombre'] ?? ''), 'UTF-8')),
            '{curso}'              => $e(mb_strtoupper(trim($p['curso_nombre'] ?? ''), 'UTF-8')),
            '{area_tematica}'      => $e(trim($p['area_tematica'] ?? '')),
            '{duracion_horas}'     => $e((string)($p['duracion_horas'] ?? '')),
            '{instructor}'         => $e(trim($p['instructor_nombre'] ?? '') ?: 'Ing. Jose Marcos Gonzalez Calderon'),
            '{fecha_capacitacion}' => $e(!empty($p['fecha_curso']) ? date('d/m/Y', strtotime($p['fecha_curso'])) : ''),
            '{acreditado_como}'    => $acreditado,
            '{no_acreditacion}'    => $e($noAcreditacion),
            '{anexo_acreditacion}' => $e(textoAnexoAcreditacion()),
            '{anexo_clausula}'     => $e(textoAnexoClausula()),
            '{qr_imagen}'          => $qrB64 ?: $qrPlaceholder,
        ];

        $html = file_get_contents($path);
        $html = str_replace(array_keys($map), array_values($map), $html);
        if ($sinSellos) {
            $html = preg_replace('/<img[^>]*class=["\'][^"\']*avba-sello[^"\']*["\'][^>]*\/?>/i', '', $html);
            $html = str_replace('</head>', '<style>.avba-sello{display:none!important;}</style></head>', $html);
        }
        return $html;
    }

}
