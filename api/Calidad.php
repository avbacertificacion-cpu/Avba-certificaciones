<?php
/**
 * AVBA Certificaciones — Módulo de Calidad
 * Migración de Codigo.gs (getDataCalidad, aprobarCalidad, actualizarCalidad)
 */

require_once __DIR__ . '/PruebaHidrostatica.php';

class Calidad {
    private PDO $pdo;

    /**
     * Estados en los que Calidad revisa un registro: los mismos en los que la
     * ficha de calidad.html deja editar, aprobar y marcar No conforme. Fuera
     * de ellos el registro ya es de Certificaciones (APROBADO CALIDAD,
     * ENVIADO), es un borrador del inspector o trae un estado de la migración
     * que sólo se consulta.
     */
    private const ESTADOS_EN_REVISION = ['PENDIENTE', 'NO CONFORME', 'RETORNADO'];

    /**
     * Lo único que se corrige de un registro que ya salió de revisión:
     * Certificaciones ajusta la hora de inicio y los correos de entrega de lo
     * aprobado o enviado (certificaciones.html) sin regresarlo a Calidad.
     */
    private const CAMPOS_FUERA_DE_REVISION = ['correo', 'hora_inspeccion'];

    /** Nombre de cada campo de la ficha, para decir en los mensajes cuál falló. */
    private const ETIQUETAS = [
        'cliente' => 'Cliente', 'maquinaria' => 'Tipo de equipo', 'marca' => 'Marca', 'modelo' => 'Modelo',
        'serie' => 'Serie', 'capacidad' => 'Capacidad', 'correo' => 'Correo', 'id_equipo' => 'ID del equipo',
        'estado' => 'Estado', 'motivo' => 'Motivo', 'direccion' => 'Dirección',
    ];

    /** Cuánto cabe en cada columna de texto de equipos (ver limitesEquipos). */
    private ?array $limites = null;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    // ── Obtener registros pendientes de revisión ───────────
    public function getDataCalidad(): array {
        // Una sola vez por base: los equipos que perdieron las fotos del
        // inspector al agregar Calidad una foto recuperan su carpeta.
        $this->repararEvidenciaCalidad();

        // Los comentarios del inspector se guardan desde que existe la columna.
        // Si no se pudiera crear, la lista sale igual, sin ellos.
        try { $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS comentarios_inspector TEXT NULL"); }
        catch (\Throwable $e) { /* ya existe o no aplica */ }
        $colComent = 'NULL AS comentarios_inspector';
        $colHidro  = 'NULL AS prueba_hidrostatica';
        try {
            if ($this->pdo->query("SHOW COLUMNS FROM equipos LIKE 'comentarios_inspector'")->fetch()) $colComent = 'comentarios_inspector';
            if ($this->pdo->query("SHOW COLUMNS FROM equipos LIKE 'prueba_hidrostatica'")->fetch())   $colHidro  = 'prueba_hidrostatica';
        } catch (\Throwable $e) { /* sin SHOW COLUMNS: sin comentarios */ }
        $stmt = $this->pdo->query(
            "SELECT id, id AS fila,
                    DATE_FORMAT(marca_temporal, '%d/%m/%Y %H:%i') AS marca_temporal,
                    cliente, coords_inspeccion, maquinaria, marca, modelo, serie,
                    id_equipo,
                    DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y') AS fecha,
                    correo, control, evidencia_url AS evidencia, direccion, capacidad,
                    disponibilidad, estado, motivo, qr_codigo,
                    certificado_url AS link, dictamen_url AS dictamen,
                    envio_direccion AS envio, coordenadas_envio,
                    reporte_url, prueba_carga, inspector, {$colComent}, {$colHidro},
                    -- La plantilla del tipo: dice si el equipo se certifica con prueba hidrostática
                    (SELECT mt.plantilla_dict_html FROM maquinaria_tipos mt WHERE mt.nombre = equipos.maquinaria LIMIT 1) AS plantilla_dict,
                    -- Resumen del checklist para la revisión: lo que respondió el
                    -- inspector y cuántos puntos tiene la lista de ese tipo
                    (SELECT COUNT(*) FROM inspeccion_checklist ic WHERE ic.equipo_id = equipos.id AND ic.valor = 'C')  AS check_c,
                    (SELECT COUNT(*) FROM inspeccion_checklist ic WHERE ic.equipo_id = equipos.id AND ic.valor = 'NC') AS check_nc,
                    (SELECT COUNT(*) FROM inspeccion_checklist ic WHERE ic.equipo_id = equipos.id AND ic.valor = 'NA') AS check_na,
                    (SELECT COUNT(*) FROM checklist_items ci
                       INNER JOIN maquinaria_tipos mt ON mt.id = ci.maquinaria_tipo_id
                     WHERE mt.nombre = equipos.maquinaria) AS check_puntos
             FROM equipos
             WHERE estado IN ('PENDIENTE', 'CONFORME', 'NO CONFORME', 'RECHAZADO', 'RETORNADO')
             ORDER BY marca_temporal DESC"
        );
        $rows = $stmt->fetchAll();

        // Agregar URL del QR y decodificar prueba_carga
        foreach ($rows as &$r) {
            $r['qr_url'] = $r['qr_codigo'] ? urlQR($r['qr_codigo']) : '';
            $r['prueba_carga'] = !empty($r['prueba_carga'])
                ? (json_decode($r['prueba_carga'], true) ?? null)
                : null;
            $r['prueba_hidrostatica'] = PruebaHidrostatica::leer($r['prueba_hidrostatica'] ?? null);
        }
        unset($r);

        return $rows;
    }

    // ── Aprobar inspección ─────────────────────────────────
    public function aprobarCalidad(array $payload, string $usuario): array {
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        $qr = is_scalar($payload['qr'] ?? null) ? trim((string)$payload['qr']) : '';

        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];
        if ($qr === '') return ['status' => 'error', 'message' => 'El código QR es requerido.'];

        // La tabla de QR adicionales se asegura antes de la transacción de más
        // abajo: crear una tabla confirma lo pendiente y la dejaría a medias.
        $hayExtras = asegurarQrExtraEquipos($this->pdo);

        $row = $this->obtenerEquipo($id);
        if (!$row) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        /* Sólo se aprueba lo que está en revisión. La ficha decide si ofrece
           «Aprobar» con la lista que cargó al abrirse, y esa copia puede tener
           horas: entretanto otra persona pudo aprobar el registro y
           Certificaciones enviarlo. Aprobarlo otra vez lo regresaba a
           APROBADO CALIDAD y, con otra placa, soltaba en el banco la que ya va
           impresa en el certificado del cliente. */
        $estadoAnterior = (string)($row['estado'] ?? '');
        if (!in_array($estadoAnterior, self::ESTADOS_EN_REVISION, true)) {
            // Un doble clic, o dos personas que aprueban lo mismo con la misma
            // placa: ya está hecho y no hay nada que negar.
            if ($estadoAnterior === 'APROBADO CALIDAD' && trim((string)($row['qr_codigo'] ?? '')) === $qr) {
                return ['status' => 'success', 'message' => "Este registro ya estaba aprobado con el QR {$qr}.",
                        'control' => (string)($row['control'] ?? '')];
            }
            return $this->respuestaFueraDeRevision($row, 'No se puede aprobar');
        }
        if ($cambio = $this->estadoCambio($payload, $row)) return $cambio;

        /* Aprobar emite un dictamen favorable («Satisfactoria · Operativo»). Lo
           que lo contradiga —puntos no conformes, una prueba NO CONFORME, una
           prueba que no se va a imprimir, la altura bajo gancho sin medir— se
           le muestra a Calidad y se aprueba sólo si lo confirma. */
        if (empty($payload['confirmar_hallazgos'])) {
            $hallazgos = $this->hallazgosAprobacion($row);
            if ($hallazgos) {
                return ['status' => 'confirmar', 'hallazgos' => $hallazgos,
                        'message' => 'Antes de aprobar, revisa lo siguiente:'];
            }
        }

        // El código entra limpio: lo imprimen el dictamen y el certificado, lo
        // leen otras pantallas y viaja en los correos. Letras, números y guion,
        // sin espacios, y no más largo que la columna donde se guarda.
        if (!preg_match('/^[A-Za-z0-9-]{1,20}$/', $qr)) {
            return ['status' => 'error', 'message' =>
                'El código QR sólo lleva números (y, si acaso, letras o guion), sin espacios, hasta 20 caracteres.'];
        }
        if (!qrSirveParaEquipo($qr)) {
            return ['status' => 'error', 'message' =>
                'Los códigos QR de equipo empiezan con ' . QR_PREFIJO_EQUIPO . ' (o son placas del lote anterior: 9 dígitos que empiezan con '
                . QR_PREFIJO_LOTE_ANTERIOR . '). El código indicado no pertenece a esas series.'];
        }

        // Desde aquí hasta escribir, nadie más asigna esta placa (ver apartarPlaca).
        $placa = $this->apartarPlaca($qr);
        if ($placa === null) {
            return ['status' => 'error', 'message' =>
                "Otra persona está asignando el QR {$qr} en este momento. Espera unos segundos y vuelve a "
              . 'intentarlo: si quedó en otro registro, el sistema te dirá en cuál.'];
        }
        try {
            return $this->asignarAprobacion($payload, $usuario, $row, $qr, $hayExtras);
        } finally {
            $this->soltarPlaca($placa);
        }
    }

    /**
     * La parte de aprobarCalidad que corre con la placa apartada: comprobar
     * que nadie más la tiene y escribir la aprobación.
     */
    private function asignarAprobacion(array $payload, string $usuario, array $row, string $qr, bool $hayExtras): array {
        $id             = (int)$row['id'];
        $estadoAnterior = (string)($row['estado'] ?? '');
        $qrAnterior     = trim((string)($row['qr_codigo'] ?? ''));

        // El código lo captura Calidad libremente: NO tiene que existir en el
        // banco de códigos pre-generados. Sólo se impide reutilizar uno que ya
        // esté asignado a OTRO registro.
        $stmtQR = $this->pdo->prepare(
            "SELECT id, usado, equipo_id FROM qr_codigos WHERE identificador = ?"
        );
        $stmtQR->execute([$qr]);
        $qrRow = $stmtQR->fetch();

        $qrYaEsDeEsteEquipo = $qrRow && $qrRow['usado'] && (int)$qrRow['equipo_id'] === $id;
        $avisoSustitucion = '';
        $excepto = ['tabla' => 'equipos', 'id' => $id];

        /* El banco tampoco basta para dar una placa por libre. Un código puede
           estar puesto en otro registro sin que el banco lo tenga como usado:
           una pieza de accesorios capturada con su placa y todavía sin aprobar,
           un lote precargado, un registro anterior al banco. Aprobar así dejaba
           el mismo número en dos registros, y al escanearlo la validación
           pública contesta «código duplicado». Por eso al dueño se le busca en
           las seis tablas, diga lo que diga el banco. */
        $ocupadoEnBanco = $qrRow && $qrRow['usado'] && !$qrYaEsDeEsteEquipo;
        $dueno = $qrYaEsDeEsteEquipo ? null : duenoDelQR($this->pdo, $qr, $excepto);
        $sustituir = false;
        if ($ocupadoEnBanco || $dueno !== null) {

            /* La marca del banco no basta para negarse. Un registro que soltó
               su código por un camino que no lo devolvió al banco deja la placa
               marcada como usada sin que nadie la traiga: ahí el sistema se
               negaba y ni siquiera podía decir de quién era, porque no era de
               nadie. Si ninguna de las seis tablas lo trae, la placa está
               libre y se sigue; al aprobar, qrRegistrarUsado reescribe el
               renglón del banco a nombre de este equipo. */
            if ($dueno === null && qrHuerfano($this->pdo, $qr, $excepto)) {
                error_log("[QR] $usuario asignó $qr al equipo $id: el banco lo tenía "
                        . 'como usado pero ningún registro lo traía.');
                $avisoSustitucion = ' El código figuraba como ocupado en el banco de placas '
                                  . 'sin pertenecer a ningún registro; quedó a nombre de este equipo.';
            }
            // Con autorización expresa, el personal cede el código: la etiqueta
            // ya está pegada en el equipo y la de la persona se puede recalcular.
            elseif (!empty($payload['sustituir_personal'])) {
                $sustituir = true;
            } else {
                return respuestaQrOcupado($this->pdo, $qr, $excepto);
            }
        }

        if ($sustituir) {
            /* Ceder la placa le cambia el código a una persona, y eso no se
               deshace si la aprobación no se completa: se hace sólo si el
               registro sigue como se leyó. Va antes de la transacción porque
               apartar el código nuevo puede crear su tabla, y eso la
               confirmaría a medias. */
            $ahora = $this->obtenerEquipo($id);
            if (!$ahora || (string)($ahora['estado'] ?? '') !== $estadoAnterior
                || trim((string)($ahora['qr_codigo'] ?? '')) !== $qrAnterior) {
                return $this->respuestaRegistroCambio($ahora ?: $row);
            }
            $sus = sustituirQrDePersonal($this->pdo, $qr, $usuario);
            if (!$sus['ok']) return ['status' => 'error', 'message' => $sus['message']];
            $avisoSustitucion = ' ' . $sus['message'];
        }

        try {
            $this->pdo->beginTransaction();

            /* Se aprueba sólo si sigue como se leyó: mismo estado y misma placa.
               Si en este instante otra persona lo aprobó o lo marcó No conforme,
               no se pisa lo suyo. Aprobar siempre cambia el estado, así que un
               renglón que coincide siempre cuenta como modificado: cero quiere
               decir que ya no coincidía. */
            $up = $this->pdo->prepare(
                "UPDATE equipos SET estado = 'APROBADO CALIDAD', motivo = NULL, qr_codigo = ?
                 WHERE id = ? AND estado = ? AND qr_codigo <=> ?"
            );
            $up->execute([$qr, $id, $estadoAnterior, $row['qr_codigo'] ?? null]);
            if ($up->rowCount() !== 1) {
                $this->pdo->rollBack();
                if ($sustituir) error_log("[QR] $usuario: la sustitución de $qr se hizo pero el equipo $id cambió y no se aprobó.");
                return $this->respuestaRegistroCambio($this->obtenerEquipo($id) ?: $row);
            }

            // El QR anterior vuelve al banco, pero sólo si el banco lo tiene a
            // nombre de este equipo (o de nadie): si es de otro registro, no
            // se le quita.
            if ($qrAnterior !== '' && $qrAnterior !== $qr) {
                $this->pdo->prepare(
                    "UPDATE qr_codigos SET usado = 0, equipo_id = NULL
                     WHERE identificador = ? AND (equipo_id = ? OR equipo_id IS NULL)"
                )->execute([$qrAnterior, $id]);
            }
            // Si la placa era uno de sus QR adicionales, ahora es la principal:
            // no se lista dos veces.
            if ($hayExtras) {
                $this->pdo->prepare("DELETE FROM equipos_qr_extra WHERE equipo_id = ? AND qr = ?")->execute([$id, $qr]);
            }

            // Registrar el código como usado (lo inserta en el banco si no existía)
            qrRegistrarUsado($this->pdo, $qr, $id);

            // En el historial, sólo lo que de verdad cambió.
            registrarHistorial($this->pdo, $usuario, $id, 'estado', $estadoAnterior, 'APROBADO CALIDAD');
            if ($qrAnterior !== $qr) {
                registrarHistorial($this->pdo, $usuario, $id, 'qr_codigo', $row['qr_codigo'] ?? null, $qr);
            }
            if (trim((string)($row['motivo'] ?? '')) !== '') {
                registrarHistorial($this->pdo, $usuario, $id, 'motivo', (string)$row['motivo'], null);
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log("[Calidad] aprobar $id: " . $e->getMessage());
            return ['status' => 'error', 'message' =>
                'No se pudo aprobar: falló el guardado y no se cambió nada. Intenta de nuevo.'];
        }

        // El folio vigente va en la respuesta: la pantalla lo muestra en el
        // aviso de aprobado, y pudo cambiar al guardar el cliente corregido
        // justo antes de aprobar (actualizarCalidad).
        return ['status' => 'success',
            'message' => 'Inspección aprobada y QR asignado correctamente.' . $avisoSustitucion,
            'control' => (string)($row['control'] ?? '')];
    }

    // ── Cambiar el inspector que firma la inspección ───────
    public function cambiarInspectorEquipo(array $payload, string $usuario): array {
        $id        = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        $inspector = trim((string)($payload['inspector'] ?? ''));
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];
        if ($inspector === '') return ['status' => 'error', 'message' => 'Selecciona un inspector.'];

        $row = $this->obtenerEquipo($id);
        if (!$row) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        // Validar que el inspector exista y tenga rol INSPECTOR
        $chk = $this->pdo->prepare("SELECT nombre FROM usuarios WHERE usuario = ? AND rol = 'INSPECTOR' LIMIT 1");
        $chk->execute([$inspector]);
        $insp = $chk->fetch();
        if (!$insp) return ['status' => 'error', 'message' => 'El inspector seleccionado no es válido.'];

        $anterior = $row['inspector'] ?? '';
        // Elegir el mismo no es un cambio: el historial sólo anota lo que cambió.
        if ($anterior === $inspector) {
            return ['status' => 'success', 'message' => 'Inspector que firma sin cambios: ' . ($insp['nombre'] ?? $inspector) . '.'];
        }
        $this->pdo->prepare("UPDATE equipos SET inspector = ? WHERE id = ?")->execute([$inspector, $id]);
        registrarHistorial($this->pdo, $usuario, $id, 'inspector', $anterior, $inspector);

        return ['status' => 'success', 'message' => 'Inspector que firma actualizado: ' . ($insp['nombre'] ?? $inspector) . '.'];
    }

    // ══════════════════════════════════════════════════════════
    //  QR ADICIONALES DE UN EQUIPO
    //  Cualquiera de ellos lleva a la validación del equipo; el certificado
    //  sólo imprime el principal. Ver asegurarQrExtraEquipos().
    // ══════════════════════════════════════════════════════════

    /** Los QR adicionales de un equipo, para su ficha. */
    public function listarQrExtra(int $equipoId): array {
        if (!asegurarQrExtraEquipos($this->pdo)) return ['status' => 'success', 'qr_extra' => []];
        return ['status' => 'success', 'qr_extra' => $this->qrExtraDe($equipoId)];
    }

    private function qrExtraDe(int $equipoId): array {
        $st = $this->pdo->prepare("SELECT id, qr, nota, creado_por, creado_at FROM equipos_qr_extra WHERE equipo_id = ? ORDER BY id");
        $st->execute([$equipoId]);
        return $st->fetchAll(PDO::FETCH_ASSOC);
    }

    public function agregarQrExtra(int $equipoId, string $qr, string $nota, string $usuario): array {
        if (!asegurarQrExtraEquipos($this->pdo)) return ['status' => 'error', 'message' => 'No se pudo preparar la tabla de QR adicionales.'];
        $row = $this->obtenerEquipo($equipoId);
        if (!$row) return ['status' => 'error', 'message' => 'Equipo no encontrado.'];
        $qr = strtoupper(preg_replace('/\s+/', '', $qr));
        if (!qrExtraValido($qr)) {
            return ['status' => 'error', 'message' => 'Escribe el código del QR o el número: de 4 a 30 caracteres, sólo letras, números, guion y guion bajo.'];
        }
        if ($qr === trim((string)($row['qr_codigo'] ?? ''))) {
            return ['status' => 'error', 'message' => 'Ése ya es el QR principal de este equipo.'];
        }
        // La misma placa no se asigna en dos lugares a la vez (ver apartarPlaca).
        $placa = $this->apartarPlaca($qr);
        if ($placa === null) {
            return ['status' => 'error', 'message' =>
                "Otra persona está asignando el código {$qr} en este momento. Espera unos segundos y vuelve a intentarlo."];
        }
        try {
            $excepto = ['tabla' => 'equipos', 'id' => $equipoId];
            $fallas  = [];
            $dueno   = duenoDelQR($this->pdo, $qr, $excepto, $fallas);
            if ($dueno !== null) return respuestaQrOcupado($this->pdo, $qr, $excepto);

            $ya = $this->pdo->prepare(
                "SELECT x.equipo_id, e.id AS existe FROM equipos_qr_extra x
                   LEFT JOIN equipos e ON e.id = x.equipo_id WHERE x.qr = ?"
            );
            $ya->execute([$qr]);
            if ($previo = $ya->fetch(PDO::FETCH_ASSOC)) {
                if ((int)$previo['equipo_id'] === $equipoId) {
                    return ['status' => 'error', 'message' => 'Ese código ya está agregado a este equipo.'];
                }
                if ($previo['existe'] !== null) return respuestaQrOcupado($this->pdo, $qr, $excepto);
                /* Quedó de un equipo que ya no existe: se borró cuando la baja
                   todavía no soltaba sus QR adicionales. No es de nadie, y sin
                   ficha desde donde quitarlo la placa quedaba bloqueada. */
                $this->pdo->prepare("DELETE FROM equipos_qr_extra WHERE qr = ? AND equipo_id = ?")
                          ->execute([$qr, (int)$previo['equipo_id']]);
                error_log("[QR extra] $usuario reutilizó $qr: era del equipo {$previo['equipo_id']}, que ya no existe.");
            }

            $this->pdo->prepare("INSERT INTO equipos_qr_extra (equipo_id, qr, nota, creado_por, creado_at) VALUES (?, ?, ?, ?, NOW())")
                      ->execute([$equipoId, $qr, mb_substr(trim($nota), 0, 200) ?: null, $usuario]);
            qrRegistrarUsado($this->pdo, $qr, $equipoId);
            registrarHistorial($this->pdo, $usuario, $equipoId, 'qr_adicional', null, $qr, 'INSERT');
        } catch (\Throwable $e) {
            error_log("[QR extra] agregar $qr al equipo $equipoId: " . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo agregar el código. Recarga la ficha e intenta de nuevo.'];
        } finally {
            $this->soltarPlaca($placa);
        }
        return ['status' => 'success', 'message' => "QR {$qr} agregado: ya lleva a la validación de este equipo.",
                'qr_extra' => $this->qrExtraDe($equipoId)];
    }

    public function quitarQrExtra(int $id, string $usuario): array {
        if (!asegurarQrExtraEquipos($this->pdo)) return ['status' => 'error', 'message' => 'No se pudo preparar la tabla de QR adicionales.'];
        $st = $this->pdo->prepare("SELECT equipo_id, qr FROM equipos_qr_extra WHERE id = ?");
        $st->execute([$id]);
        $x = $st->fetch(PDO::FETCH_ASSOC);
        if (!$x) return ['status' => 'error', 'message' => 'Ese QR adicional ya no existe.'];
        $this->pdo->prepare("DELETE FROM equipos_qr_extra WHERE id = ?")->execute([$id]);
        // Vuelve al banco sólo si el banco lo tiene a nombre de este equipo (o de nadie).
        $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL
                             WHERE identificador = ? AND (equipo_id = ? OR equipo_id IS NULL)")
                  ->execute([$x['qr'], (int)$x['equipo_id']]);
        registrarHistorial($this->pdo, $usuario, (int)$x['equipo_id'], 'qr_adicional', $x['qr'], null, 'DELETE');
        return ['status' => 'success', 'message' => "QR {$x['qr']} quitado.", 'qr_extra' => $this->qrExtraDe((int)$x['equipo_id'])];
    }

    // ── Actualizar datos en calidad ────────────────────────
    /**
     * Guarda lo que Calidad corrige en la ficha, y lo poco que Certificaciones
     * corrige de un registro ya aprobado o enviado (la hora de inicio y los
     * correos de entrega).
     *
     * Cada campo se compara con lo guardado y sólo se escribe lo que cambia.
     * El historial —que es evidencia ante la ema— va en la misma transacción
     * que el cambio y después de él: antes se anotaba cada campo antes del
     * UPDATE, y si el UPDATE fallaba (una fecha que no existe, un texto más
     * largo que la columna) quedaba constancia de un cambio que no ocurrió.
     */
    public function actualizarCalidad(array $payload, string $usuario): array {
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        // Lo que puede crear columnas va antes de la transacción: un ALTER
        // confirma lo pendiente y la dejaría a medias.
        if (isset($payload['prueba_hidrostatica']) && is_array($payload['prueba_hidrostatica'])) {
            try { $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_hidrostatica JSON NULL"); }
            catch (\Throwable $e) { /* ya existe */ }
        }
        $conHora = array_key_exists('hora', $payload) && columnaExiste($this->pdo, 'equipos', 'hora_inspeccion');
        $this->limitesEquipos();

        // Cliente corregido por una empresa que no está en el catálogo: se da
        // de alta aquí, antes de abrir la transacción (ver folioConCliente).
        // generarControl usa un candado y aparta un número, y dentro de la
        // transacción no vería una empresa que otra petición acabara de dar de
        // alta. Sólo si el guardado va a proceder: se revisa antes con los
        // mismos datos (cambiosDeCalidad no escribe nada). Si algo falla aquí,
        // adentro se vuelve a intentar.
        /* Una empresa que no está en el catálogo no se da de alta sin
           preguntar: casi siempre es la misma empresa con el nombre mal
           escrito (en la ficha o en el catálogo), y darla de alta le cambia el
           número de cliente al folio y saca el registro —con sus documentos—
           del portal de la empresa. La pantalla lo confirma y reenvía con
           confirmar_cliente_nuevo (ver respuestaConfirmarAlta). */
        $altaAutorizada = !empty($payload['confirmar_cliente_nuevo']);
        if (is_string($payload['cliente'] ?? null)) {
            try {
                $st = $this->pdo->prepare("SELECT * FROM equipos WHERE id = ?");
                $st->execute([$id]);
                $previo = $st->fetch(PDO::FETCH_ASSOC);
                if ($previo && textoEstandar($previo['cliente'] ?? '') !== textoEstandar($payload['cliente'])) {
                    $prueba = $this->cambiosDeCalidad($payload, $previo, $conHora);
                    if (isset($prueba['cambios']['cliente'])) {
                        $faltaAlta = false;
                        $this->folioConCliente((string)($previo['control'] ?? ''), (string)($previo['cliente'] ?? ''),
                                               (string)$prueba['cambios']['cliente'][1], $altaAutorizada, $faltaAlta);
                        if ($faltaAlta) {
                            return $this->respuestaConfirmarAlta($previo, (string)$prueba['cambios']['cliente'][1]);
                        }
                    }
                }
            } catch (\Throwable $e) {
                error_log("[Calidad] alta del cliente corregido $id: " . $e->getMessage());
            }
        }

        /* Los correos se guardan normalizados (normalizarCorreos: minúsculas,
           separados por coma, sin repetidos), no como se teclearon. Si la
           pantalla los mandó, la respuesta trae en 'correo' cómo quedaron en la
           base, y así calidad.html y certificaciones.html muestran y envían lo
           mismo que hay guardado sin tener que recargar. */
        $conCorreo = array_key_exists('correo', $payload);

        $controlNuevo = null;
        $reemitir     = false;
        try {
            $this->pdo->beginTransaction();
            // Se compara con lo que hay al momento de escribir, con el renglón
            // apartado; no con lo que había cuando se abrió la ficha.
            $st = $this->pdo->prepare("SELECT * FROM equipos WHERE id = ? FOR UPDATE");
            $st->execute([$id]);
            $row = $st->fetch(PDO::FETCH_ASSOC) ?: null;
            if (!$row) {
                $this->pdo->rollBack();
                return ['status' => 'error', 'message' => 'Registro no encontrado.'];
            }

            $r = $this->cambiosDeCalidad($payload, $row, $conHora);
            if (isset($r['error']) || !$r['cambios']) {
                $this->pdo->rollBack();
                if (isset($r['error'])) return $r['error'];
                // Nada cambió: lo guardado es lo que ya había.
                return ['status' => 'success', 'message' => 'Sin cambios.']
                     + ($conCorreo ? ['correo' => trim((string)($row['correo'] ?? ''))] : []);
            }

            // El folio cambia con el cliente (ver folioConCliente). Con el
            // historial del folio, Certificaciones marca como desactualizado
            // lo que ya se había emitido (Huella).
            if (isset($r['cambios']['cliente'])) {
                $faltaAlta = false;
                $controlNuevo = $this->folioConCliente((string)($row['control'] ?? ''), (string)($row['cliente'] ?? ''),
                                                       (string)$r['cambios']['cliente'][1], $altaAutorizada, $faltaAlta);
                if ($faltaAlta) {
                    $this->pdo->rollBack();
                    return $this->respuestaConfirmarAlta($row, (string)$r['cambios']['cliente'][1]);
                }
            }
            if ($controlNuevo !== null) {
                // La llave única de control lo rechazaría con un error sin
                // explicación; sólo pasa con folios repetidos de datos viejos.
                $dup = $this->pdo->prepare("SELECT id FROM equipos WHERE control = ? AND id <> ? LIMIT 1");
                $dup->execute([$controlNuevo, $id]);
                if ($dup->fetchColumn()) {
                    $this->pdo->rollBack();
                    return ['status' => 'error', 'message' =>
                        "No se guardó nada: con el cliente nuevo el folio pasaría a {$controlNuevo}, "
                      . 'y ese folio ya lo tiene otro registro. Avisa al administrador del sistema.'];
                }
                $r['cambios']['control'] = [$row['control'], $controlNuevo];
                foreach (['certificado_url', 'dictamen_url', 'cert_manual_url', 'dict_manual_url',
                          'dictamen_nc_url', 'dictamen_nc_manual_url'] as $doc) {
                    if (trim((string)($row[$doc] ?? '')) !== '') { $reemitir = true; break; }
                }
            }

            $sets = []; $params = [];
            foreach ($r['cambios'] as $col => [, $nuevo]) { $sets[] = "`{$col}` = ?"; $params[] = $nuevo; }
            $params[] = $id;
            $this->pdo->prepare("UPDATE equipos SET " . implode(', ', $sets) . " WHERE id = ?")->execute($params);
            foreach ($r['cambios'] as $col => [$antes, $nuevo]) {
                registrarHistorial($this->pdo, $usuario, $id, $col,
                                   $antes === null ? null : (string)$antes, $nuevo === null ? null : (string)$nuevo);
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log("[Calidad] actualizar $id: " . $e->getMessage());
            return ['status' => 'error', 'message' =>
                'No se pudieron guardar los cambios y no se modificó nada. Revisa los datos e intenta de nuevo.'];
        }

        $extra = $conCorreo ? ['correo' => $this->correoGuardado($id, $r['cambios'], $row)] : [];
        if ($controlNuevo === null) return ['status' => 'success', 'message' => 'Datos actualizados correctamente.'] + $extra;
        $msg = "Datos actualizados correctamente. El folio pasó de {$row['control']} a {$controlNuevo} porque cambió "
             . 'el cliente: así el registro queda en el portal del cliente correcto.';
        if ($reemitir) {
            $msg .= ' Los documentos ya generados llevan el cliente y el folio anteriores: hay que volver a generarlos.';
        }
        return ['status' => 'success', 'message' => $msg, 'control' => $controlNuevo, 'reemitir' => $reemitir] + $extra;
    }

    /**
     * Los correos del registro como quedaron en la base después de guardar.
     * Se vuelven a leer en vez de suponerlos: un servidor sin modo estricto
     * recorta en silencio lo que no cabe en la columna y la pantalla mostraría
     * algo que no se guardó. Si la lectura falla, lo que se mandó a guardar
     * (o lo que ya había, si el correo no cambió). Vacío si no hay correo.
     */
    private function correoGuardado(int $id, array $cambios, array $row): string {
        $esperado = isset($cambios['correo']) ? (string)($cambios['correo'][1] ?? '') : (string)($row['correo'] ?? '');
        try {
            $st = $this->pdo->prepare("SELECT correo FROM equipos WHERE id = ?");
            $st->execute([$id]);
            $leido = $st->fetchColumn();
            if ($leido !== false) return trim((string)($leido ?? ''));
        } catch (\Throwable $e) {
            error_log("[Calidad] releer correo $id: " . $e->getMessage());
        }
        return trim($esperado);
    }

    /**
     * El folio que corresponde al equipo con el cliente corregido, o null si
     * no hay que cambiarlo.
     *
     * El folio es «número de cliente – consecutivo», y el portal de cada
     * empresa lista sus equipos por ese primer número: corregir el nombre sin
     * tocar el folio dejaba el equipo —y, al enviarlo, su certificado y su
     * dictamen— en el portal de la empresa capturada por error, y el cliente
     * correcto no lo veía. Se conserva el consecutivo, que ningún otro
     * expediente comparte, y sólo cambia la parte del cliente, igual que
     * folioConCliente en Accesorios y Arneses. Si el cliente no está en el
     * catálogo (ni con el nombre exacto ni con su texto estándar) se da de
     * alta como cuando el inspector captura una empresa nueva (generarControl;
     * el consecutivo que aparta no se usa y queda libre al terminar la
     * petición).
     *
     * No cambia si es el mismo cliente escrito de otra forma: el mismo texto
     * estándar que el nombre guardado (uno viejo con «&» o acentos, que la
     * ficha normaliza al guardar cualquier cosa), o el nombre que tiene en el
     * catálogo el número que ya lleva el folio. Si no, con sólo guardar la
     * ficha el equipo se iría al portal de un cliente duplicado.
     */
    private function folioConCliente(string $control, string $clienteAntes, string $clienteNuevo,
                                     bool $permitirAlta = true, bool &$faltaAlta = false): ?string {
        $faltaAlta = false;
        $control = trim($control);
        $nuevo   = textoEstandar($clienteNuevo);
        if ($nuevo === '' || !preg_match('/^(\d+)-(.+)$/', $control, $m)) return null;
        if (textoEstandar($clienteAntes) === $nuevo) return null;

        $st = $this->pdo->prepare("SELECT nombre_cliente FROM clientes WHERE primera_parte IN (?, ?)");
        $st->execute([$m[1], ltrim($m[1], '0')]);
        foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $nombre) {
            if (textoEstandar($nombre) === $nuevo) return null;
        }

        // La misma búsqueda que generarControl, para dar con el mismo número.
        $st = $this->pdo->prepare(
            "SELECT primera_parte FROM clientes WHERE UPPER(TRIM(nombre_cliente)) = UPPER(TRIM(?)) ORDER BY id LIMIT 1"
        );
        $st->execute([$nuevo]);
        $pref = trim((string)($st->fetchColumn() ?: ''));
        if ($pref === '') {
            // Una empresa del catálogo con «&», acentos o comillas en el nombre
            // no coincide con su texto estándar, que es lo que guarda la ficha
            // («GRÚAS & CO» → «GRUAS Y CO»): elegida en el buscador, se daba de
            // alta otra vez con otro número y su portal no veía el equipo.
            foreach ($this->pdo->query("SELECT nombre_cliente, primera_parte FROM clientes ORDER BY id")
                               ->fetchAll(PDO::FETCH_ASSOC) as $c) {
                if (textoEstandar($c['nombre_cliente']) === $nuevo) { $pref = trim((string)$c['primera_parte']); break; }
            }
        }
        if ($pref === '') {
            // Sin autorización no se da de alta: quien llama pide confirmarlo.
            if (!$permitirAlta) { $faltaAlta = true; return null; }
            $pref = (string)strstr(generarControl($this->pdo, $nuevo), '-', true);
        }
        if ($pref === '' || !ctype_digit($pref)) return null;

        $folio = str_pad($pref, 5, '0', STR_PAD_LEFT) . '-' . $m[2];
        return $folio === $control ? null : $folio;
    }

    /**
     * La respuesta cuando corregir el cliente obligaría a dar de alta una
     * empresa nueva: no se guardó nada, y se dice qué pasaría para que Calidad
     * decida (calidad.html lo pregunta y, si acepta, reenvía lo mismo con
     * confirmar_cliente_nuevo). Se nombra el portal del que saldría el
     * registro: el de la empresa que hoy tiene el número del folio.
     */
    private function respuestaConfirmarAlta(array $row, string $clienteNuevo): array {
        $control = trim((string)($row['control'] ?? ''));
        $portal  = trim((string)($row['cliente'] ?? ''));
        if (preg_match('/^(\d+)-/', $control, $m)) {
            try {
                $st = $this->pdo->prepare("SELECT nombre_cliente FROM clientes WHERE primera_parte IN (?, ?) ORDER BY id LIMIT 1");
                $st->execute([$m[1], ltrim($m[1], '0')]);
                $enCatalogo = trim((string)($st->fetchColumn() ?: ''));
                if ($enCatalogo !== '') $portal = $enCatalogo;
            } catch (\Throwable $e) { /* se nombra el cliente capturado */ }
        }
        $nuevo = textoEstandar($clienteNuevo);
        return ['status' => 'confirmar', 'cliente_nuevo' => $nuevo,
            'message' => "No se guardó nada todavía. «{$nuevo}» no está en el catálogo de clientes: si continúas, "
                       . 'se dará de alta como cliente nuevo con otro número, el folio ' . ($control !== '' ? "{$control} " : '')
                       . 'cambiará de número de cliente y el registro (con sus documentos) dejará de verse en el portal de '
                       . ($portal !== '' ? "«{$portal}»" : 'la empresa actual') . '. Si es la misma empresa con el nombre '
                       . 'mal escrito, cancela y elígela en el buscador de clientes.'];
    }

    /**
     * Lo que cambia en el registro con lo que mandó la pantalla, sin escribir
     * nada: ['cambios' => [columna => [antes, después]]], o ['error' => la
     * respuesta] si algo no se puede guardar.
     */
    private function cambiosDeCalidad(array $payload, array $row, bool $conHora): array {
        $falla   = fn(string $m) => ['error' => ['status' => 'error', 'message' => $m]];
        $cambios = [];
        $anotar  = function (string $col, $nuevo) use (&$cambios, $row): void {
            if ((string)($row[$col] ?? '') !== (string)($nuevo ?? '')) $cambios[$col] = [$row[$col] ?? null, $nuevo];
        };

        if ($cambio = $this->estadoCambio($payload, $row)) return ['error' => $cambio];
        $enRevision = in_array((string)($row['estado'] ?? ''), self::ESTADOS_EN_REVISION, true);

        if (array_key_exists('maquinaria', $payload) && is_string($payload['maquinaria'])) {
            $error = $this->validarCambioMaquinaria($row, trim($payload['maquinaria']));
            if ($error !== null) return $falla($error);
        }

        // Lo que sale en el certificado se guarda como en la captura del
        // inspector: texto estándar y la dirección con su formato. El tipo de
        // maquinaria no: es el nombre del catálogo.
        $campos = ['cliente','maquinaria','marca','modelo','serie','capacidad','correo','id_equipo','estado','motivo','direccion'];
        $mayus  = ['cliente','marca','modelo','serie','capacidad','id_equipo'];
        foreach ($campos as $campo) {
            if (!array_key_exists($campo, $payload)) continue;
            $valor    = $payload[$campo];
            $etiqueta = self::ETIQUETAS[$campo];
            // Un arreglo o un objeto no es un dato de la ficha: guardarlo daba
            // «Array» o reventaba el guardado.
            if ($valor !== null && !is_string($valor) && !is_int($valor) && !is_float($valor)) {
                return $falla("El dato de «{$etiqueta}» no es válido.");
            }
            $valor = trim((string)($valor ?? ''));
            $antes = (string)($row[$campo] ?? '');

            if ($campo === 'direccion')            $valor = formatoDireccion($valor);
            elseif (in_array($campo, $mayus, true)) $valor = textoEstandar($valor);
            elseif ($campo === 'estado')            $valor = strtoupper($valor);
            elseif ($campo === 'correo' && $valor !== trim($antes)) {
                $malo  = '';
                $valor = $this->normalizarCorreos($valor, $malo);
                if ($valor === null) {
                    $visible = mb_substr((string)preg_replace('/[^\p{L}\p{N}@._+\-]/u', '', $malo), 0, 60);
                    return $falla("Hay un correo que no es válido («{$visible}»). Escribe cada correo completo "
                                . '(nombre@empresa.com) y sepáralos con comas.');
                }
            }
            if ($valor === $antes || ($campo === 'correo' && $valor === trim($antes))) continue;

            if ($campo === 'estado') {
                // Desde la ficha sólo se marca No conforme: aprobar tiene su
                // propio camino, con la placa, el banco y sus revisiones.
                if ($valor !== 'NO CONFORME') {
                    return $falla('Desde la ficha sólo se puede marcar No conforme. Para aprobar usa «Aprobar registro».');
                }
                if (!$enRevision) return ['error' => $this->respuestaFueraDeRevision($row, 'No se puede marcar No conforme')];
            }
            // La columna no admite vacío: guardarlo tumbaba todo el guardado.
            if ($campo === 'cliente' && $valor === '') return $falla('El cliente no puede quedar vacío.');
            if ($error = $this->excedeColumna($campo, $valor)) return $falla($error);
            $anotar($campo, $valor === '' ? null : $valor);
        }

        // Fecha de inspección: el frontend envía 'fecha' en dd/mm/aaaa (o aaaa-mm-dd)
        if (array_key_exists('fecha', $payload) && $payload['fecha'] !== null) {
            $fechaRaw = is_scalar($payload['fecha']) ? trim((string)$payload['fecha']) : '#';
            if ($fechaRaw !== '') {
                if (preg_match('/^(\d{2})\/(\d{2})\/(\d{4})$/', $fechaRaw, $m)) {
                    [$dia, $mes, $anio] = [(int)$m[1], (int)$m[2], (int)$m[3]];
                } elseif (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $fechaRaw, $m)) {
                    [$anio, $mes, $dia] = [(int)$m[1], (int)$m[2], (int)$m[3]];
                } else {
                    return $falla('Formato de fecha inválido. Usa dd/mm/aaaa.');
                }
                $fechaDb = sprintf('%04d-%02d-%02d', $anio, $mes, $dia);
                if ($fechaDb !== substr((string)($row['fecha_inspeccion'] ?? ''), 0, 10)) {
                    // El patrón deja pasar un 31/02: en modo estricto la base lo
                    // rechaza y se caía todo el guardado con un error genérico.
                    if (!checkdate($mes, $dia, $anio) || $anio < 1990 || $anio > (int)date('Y') + 1) {
                        return $falla("La fecha {$fechaRaw} no existe o está fuera de rango: revisa el día, el mes y el año.");
                    }
                    $cambios['fecha_inspeccion'] = [$row['fecha_inspeccion'] ?? null, $fechaDb];
                }
            }
        }

        /* Hora de inicio de la inspección: la columna F del informe de la ema.
           Se guarda en columna propia porque marca_temporal es el sello de
           cuándo se guardó el registro y además ordena los listados: corregirla
           ahí movería el registro de lugar en todas las pantallas y falsearía
           el sello. Una cadena vacía borra la corrección y devuelve el
           comportamiento de antes, que es usar la marca. */
        if ($conHora) {
            $h       = $payload['hora'];
            $horaRaw = $h === null ? '' : (is_scalar($h) ? trim((string)$h) : '#');
            $horaDb  = null;
            if ($horaRaw !== '') {
                if (!preg_match('/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/', $horaRaw, $m)) {
                    return $falla('Hora inválida. Usa el formato de 24 horas, hh:mm (por ejemplo 08:30 o 14:05).');
                }
                $horaDb = $m[1] . ':' . $m[2] . ':00';
            }
            $anotar('hora_inspeccion', $horaDb);
        }

        /* El QR principal no se cambia desde aquí: se asigna al aprobar, que es
           donde se revisa la serie, quién más lo trae y el banco. Guardado tal
           cual dejaba placas repetidas y el banco desincronizado. El mismo que
           ya tiene no es un cambio. */
        $qrNuevo = is_scalar($payload['qr_codigo'] ?? null) ? trim((string)$payload['qr_codigo']) : '';
        if ($qrNuevo !== '' && $qrNuevo !== trim((string)($row['qr_codigo'] ?? ''))) {
            return $falla('El QR principal no se cambia desde aquí: se asigna al aprobar el registro. '
                        . 'Para que otra placa también lleve a este equipo, agrégala en «QR adicionales».');
        }

        // Prueba de carga: se guardan TODOS los campos que capture cada
        // plantilla (no solo grúa). Ángulo/altura se recalculan solos cuando
        // hay radio y pluma. Los campos de captura única (CML, etc.) llegan en
        // '__header'. Los campos calculados que reporta el cliente se ignoran
        // (se recalculan aquí) para no confiar en valores manipulables.
        if (!empty($payload['prueba_carga_updates']) && is_array($payload['prueba_carga_updates'])) {
            $updates   = $payload['prueba_carga_updates'];
            $plantilla = is_string($updates['plantilla'] ?? null) ? trim($updates['plantilla']) : '';
            if ($plantilla !== '') {
                $previa = json_decode((string)($row['prueba_carga'] ?? ''), true);
                $previa = is_array($previa) ? $previa : [];
                $pc     = $previa;
                if ($error = $this->aplicarPruebaCarga($pc, $previa, $updates, $plantilla)) return $falla($error);
                // Comparación flexible: 30 y "30" son el mismo dato, y el
                // orden de las claves no cambia la prueba.
                if ($pc != $previa) {
                    $pcJson = json_encode($pc, JSON_UNESCAPED_UNICODE);
                    if ($pcJson === false) return $falla('La prueba de carga trae caracteres que no se pueden guardar.');
                    $cambios['prueba_carga'] = [$row['prueba_carga'] ?? null, $pcJson];
                }
            }
        }

        // Prueba hidrostática: Calidad la corrige completa; se normaliza igual
        // que la del inspector (factor, caída y resultado se recalculan).
        if (isset($payload['prueba_hidrostatica']) && is_array($payload['prueba_hidrostatica'])) {
            $ph     = PruebaHidrostatica::normalizar($payload['prueba_hidrostatica']);
            $phJson = $ph ? json_encode($ph, JSON_UNESCAPED_UNICODE) : null;
            $antes  = $row['prueba_hidrostatica'] ?? null;
            if (json_encode(PruebaHidrostatica::leer($antes)) !== json_encode($ph)) {
                $cambios['prueba_hidrostatica'] = [$antes, $phJson];
            }
        }

        // Fuera de revisión sólo se corrige lo de Certificaciones. Una ficha
        // abierta desde antes que intenta guardar otra cosa trae datos viejos.
        if (!$enRevision && array_diff(array_keys($cambios), self::CAMPOS_FUERA_DE_REVISION)) {
            return ['error' => $this->respuestaFueraDeRevision($row, 'No se pueden guardar los cambios')];
        }
        return ['cambios' => $cambios];
    }

    /**
     * Las plantillas de dictamen que llevan prueba de carga: las mismas que
     * ofrecen la captura del inspector (PC_TEMPLATES en inspector.html) y la
     * ficha de Calidad (PC_DEF en calidad.html). Las demás plantillas de
     * dictamen —excavadora, minicargador, sandblast, recipiente a presión, no
     * conformidad— no tienen sección de prueba de carga: una prueba guardada
     * con una de ellas no se imprime en ningún lado ni se puede editar en la
     * ficha. Una plantilla nueva con prueba de carga se agrega aquí y en esas
     * dos listas.
     */
    private const PLANTILLAS_PRUEBA_CARGA = [
        'dictamen_preview.html', 'dictamen_grua_torre.html', 'dictamen_grua_torre_abatible.html',
        'dictamen_montacargas.html', 'dictamen_izaje.html', 'dictamen_ptem.html', 'dictamen_telehandler.html',
        'dictamen_mewp.html', 'dictamen_grua_oruga.html', 'dictamen_grua_portico.html',
        'dictamen_canastilla.html', 'dictamen_canastilla_sin_puerta.html', 'dictamen_oreja_carga.html',
    ];

    /**
     * Aplica a la prueba de carga lo que mandó la ficha. Devuelve el mensaje
     * de error, o null si quedó aplicada en $pc.
     */
    private function aplicarPruebaCarga(array &$pc, array $previa, array $updates, string $plantilla): ?string {
        // La plantilla que ya traía se respeta tal cual (un registro viejo se
        // sigue pudiendo guardar); una distinta tiene que ser una plantilla de
        // prueba de carga que exista. Antes bastaba cualquier dictamen_*.html,
        // también el de no conformidad.
        if ($plantilla !== (string)($previa['plantilla'] ?? '')
            && (!in_array($plantilla, self::PLANTILLAS_PRUEBA_CARGA, true) || !is_file(__DIR__ . '/../' . $plantilla))) {
            return 'La plantilla de la prueba de carga no es válida.';
        }
        $pc['plantilla'] = $plantilla;

        /* Las claves de la prueba acaban impresas como encabezados del dictamen
           y de la ficha. Las que ya traía se respetan; una nueva, sólo con
           letras, números y guion bajo, como las de todas las plantillas. Los
           valores son datos sueltos: un arreglo ahí no es una medida. */
        $claveOk = fn(string $k, array $ya) => array_key_exists($k, $ya) || preg_match('/^[A-Za-z0-9_]{1,40}$/', $k) === 1;
        $valorOk = fn($v) => $v === null || is_scalar($v);
        $malo    = 'La prueba de carga trae un dato que no es válido. Recarga la ficha e intenta de nuevo.';

        // Campos de captura única (no por fila): CML, tipo de plataforma, etc.
        // Ni la plantilla ni una fila de la prueba se pisan con un dato suelto.
        if (!empty($updates['__header']) && is_array($updates['__header'])) {
            foreach ($updates['__header'] as $hk => $hv) {
                $hk = (string)$hk;
                if ($hk === '' || $hk === 'plantilla' || is_array($pc[$hk] ?? null)) continue;
                if (!$claveOk($hk, $previa) || !$valorOk($hv)) return $malo;
                $pc[$hk] = (string)($hv ?? '');
            }
        }

        // Grúa torre: la altura bajo gancho se MIDE en cada prueba y el
        // ángulo, si lo hay (abatible), se lee del indicador. Aquí se
        // recalculaban con el triángulo de grúa móvil y pisaban lo
        // capturado: una flat-top con pluma de 50 m y carro a 32.6 m
        // quedaba con 37.91 m y 49.3°, y a 50 m de radio con altura 0.
        $esTorre    = str_starts_with($plantilla, 'dictamen_grua_torre');
        $esAbatible = $plantilla === 'dictamen_grua_torre_abatible.html';
        foreach ($updates as $rowKey => $fields) {
            $rowKey = (string)$rowKey;
            if ($rowKey === 'plantilla' || $rowKey === '__header' || !is_array($fields)) continue;
            if (!$claveOk($rowKey, $previa)) return $malo;
            // Limpieza de las filas que dejó el analizador anterior: una
            // clave que es sólo el prefijo de otra —princ frente a
            // princ_sin— no es una prueba, es un resto.
            foreach (array_keys($pc) as $resto) {
                if (is_array($pc[$resto]) && (string)$resto !== $rowKey
                    && str_starts_with($rowKey, $resto . '_')) {
                    unset($pc[$resto]);
                }
            }
            if (!isset($pc[$rowKey]) || !is_array($pc[$rowKey])) $pc[$rowKey] = [];
            $yaFila = is_array($previa[$rowKey] ?? null) ? $previa[$rowKey] : [];

            // Guardar todos los campos enviados
            foreach ($fields as $f => $v) {
                $f = (string)$f;
                if (!$claveOk($f, $yaFila) || !$valorOk($v)) return $malo;
                if ($f === 'angulo' || $f === 'altura') continue; // se recalculan abajo
                $pc[$rowKey][$f] = (string)($v ?? '');
            }

            // Recalcular ángulo/altura de grúa cuando aplican (radio y pluma)
            $radio = (float)($pc[$rowKey]['radio'] ?? 0);
            $pluma = (float)($pc[$rowKey]['pluma'] ?? 0);
            if ($esTorre) {
                $pc[$rowKey]['altura'] = is_scalar($fields['altura'] ?? null) ? trim((string)$fields['altura']) : '';
                $pc[$rowKey]['angulo'] = $esAbatible && is_scalar($fields['angulo'] ?? null)
                    ? trim((string)$fields['angulo']) : '';
            } elseif ($radio > 0 && $pluma > 0 && $radio <= $pluma) {
                $pc[$rowKey]['angulo'] = (string)round(acos($radio / $pluma) * 180 / M_PI, 1);
                $pc[$rowKey]['altura'] = (string)round(sqrt($pluma * $pluma - $radio * $radio), 2);
            } else {
                // Sin geometría de grúa (no hay radio+pluma): ángulo/altura
                // se capturan a mano (telehandler, montacargas, ptem…) —
                // respetar lo que envió el cliente.
                foreach (['angulo', 'altura'] as $f) {
                    if (array_key_exists($f, $fields)) $pc[$rowKey][$f] = (string)($fields[$f] ?? '');
                }
            }
        }
        return null;
    }

    /**
     * Los correos de entrega como se guardan en todo el sistema: en
     * minúsculas, separados por coma y sin repetir. Acepta que vengan
     * separados por punto y coma o espacios. Null si alguno no es un correo
     * (y en $malo, cuál).
     */
    private function normalizarCorreos(string $texto, string &$malo = ''): ?string {
        $lista = [];
        foreach (preg_split('/[\s,;]+/', mb_strtolower(trim($texto))) ?: [] as $c) {
            if ($c === '') continue;
            /* Además de la revisión de PHP, la forma simple de un correo de
               empresa: FILTER_VALIDATE_EMAIL admite comillas, apóstrofos y
               llaves, y este dato se pinta en varias pantallas y viaja en los
               correos de entrega. */
            if (!filter_var($c, FILTER_VALIDATE_EMAIL)
                || !preg_match('/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/', $c)) { $malo = $c; return null; }
            $lista[$c] = true;
        }
        return implode(',', array_keys($lista));
    }

    /**
     * Cuánto cabe en cada columna de texto de equipos, leído de la propia
     * base: en modo estricto un texto más largo tumba todo el guardado, y es
     * mejor decir qué campo y cuánto cabe. Si no se puede leer, se guarda sin
     * esta revisión (y el error, si lo hay, lo ataja la transacción).
     */
    private function limitesEquipos(): array {
        if ($this->limites !== null) return $this->limites;
        $this->limites = [];
        try {
            $st = $this->pdo->query(
                "SELECT COLUMN_NAME AS col, DATA_TYPE AS tipo,
                        CHARACTER_MAXIMUM_LENGTH AS chars, CHARACTER_OCTET_LENGTH AS bytes
                   FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'equipos'
                    AND CHARACTER_MAXIMUM_LENGTH IS NOT NULL"
            );
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) {
                // varchar se mide en caracteres; los TEXT, en bytes.
                $this->limites[(string)$c['col']] = in_array(strtolower((string)$c['tipo']), ['char', 'varchar'], true)
                    ? ['chars' => (int)$c['chars']] : ['bytes' => (int)$c['bytes']];
            }
        } catch (\Throwable $e) {
            error_log('[Calidad] limitesEquipos: ' . $e->getMessage());
        }
        return $this->limites;
    }

    /** El mensaje si el texto no cabe en su columna; null si cabe (o si no se sabe cuánto cabe). */
    private function excedeColumna(string $col, string $valor): ?string {
        $lim = $this->limitesEquipos()[$col] ?? null;
        if (!$lim) return null;
        $nombre = self::ETIQUETAS[$col] ?? $col;
        if (isset($lim['chars'])) {
            $largo = mb_strlen($valor);
            return $largo > $lim['chars'] && $lim['chars'] > 0
                ? "«{$nombre}» es demasiado largo: tiene {$largo} caracteres y caben {$lim['chars']}." : null;
        }
        return $lim['bytes'] > 0 && strlen($valor) > $lim['bytes'] ? "«{$nombre}» es demasiado largo: recórtalo." : null;
    }

    // ── Rechazar inspección ────────────────────────────────
    /**
     * Marca No conforme. Ninguna pantalla la usa hoy (la ficha lo hace por
     * ACTUALIZAR_CALIDAD), pero sigue en la API: se le exige lo mismo que a
     * aprobar, que el registro esté en revisión y no haya cambiado.
     */
    public function rechazarCalidad(array $payload, string $usuario): array {
        $id     = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        $motivo = is_scalar($payload['motivo'] ?? null) ? trim((string)$payload['motivo']) : '';

        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $row = $this->obtenerEquipo($id);
        if (!$row) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        $estado = (string)($row['estado'] ?? '');
        if (!in_array($estado, self::ESTADOS_EN_REVISION, true)) {
            return $this->respuestaFueraDeRevision($row, 'No se puede marcar No conforme');
        }
        if ($cambio = $this->estadoCambio($payload, $row)) return $cambio;

        $motivoAntes = (string)($row['motivo'] ?? '');
        if ($estado === 'NO CONFORME' && $motivoAntes === $motivo) {
            return ['status' => 'success', 'message' => 'Sin cambios: ya estaba No conforme.'];
        }

        try {
            $this->pdo->beginTransaction();
            // Sólo si sigue en el estado que se leyó (ver asignarAprobacion).
            $up = $this->pdo->prepare(
                "UPDATE equipos SET estado = 'NO CONFORME', motivo = ? WHERE id = ? AND estado = ?"
            );
            $up->execute([$motivo !== '' ? $motivo : null, $id, $estado]);
            if ($up->rowCount() !== 1) {
                $this->pdo->rollBack();
                return $this->respuestaRegistroCambio($this->obtenerEquipo($id) ?: $row);
            }
            if ($estado !== 'NO CONFORME') {
                registrarHistorial($this->pdo, $usuario, $id, 'estado', $estado, 'NO CONFORME');
            }
            if ($motivoAntes !== $motivo) {
                registrarHistorial($this->pdo, $usuario, $id, 'motivo', $motivoAntes !== '' ? $motivoAntes : null,
                                   $motivo !== '' ? $motivo : null);
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log("[Calidad] rechazar $id: " . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo marcar No conforme y no se cambió nada. Intenta de nuevo.'];
        }

        return ['status' => 'success', 'message' => 'Inspección rechazada.'];
    }

    // ══════════════════════════════════════════════════════════
    //  REGLAS DE LA REVISIÓN
    // ══════════════════════════════════════════════════════════

    /**
     * La negativa cuando el registro ya no está en revisión. Pasa sobre todo
     * con una pantalla abierta desde antes: la ficha decide qué ofrece con la
     * lista que cargó, y mientras tanto otra persona pudo aprobar el registro
     * o Certificaciones enviarlo. `recargar` le dice a la pantalla que su
     * copia está vieja.
     */
    private function respuestaFueraDeRevision(array $row, string $accion): array {
        $estado = (string)($row['estado'] ?? '');
        $qr     = trim((string)($row['qr_codigo'] ?? ''));
        $porque = match ($estado) {
            'APROBADO CALIDAD' => 'ya fue aprobado' . ($qr !== '' ? " con el QR {$qr}" : '') . ' y está en Certificaciones',
            'ENVIADO'          => 'ya lo envió Certificaciones al cliente',
            'BORRADOR'         => 'es un borrador del inspector: todavía no llega a Calidad',
            ''                 => 'no está en revisión',
            default            => "está en estado {$estado}, que ya no se revisa en Calidad",
        };
        return ['status' => 'error', 'recargar' => true, 'estado' => $estado,
                'message' => "{$accion}: este registro {$porque}. Recarga la lista para ver cómo está ahora."];
    }

    /** El registro cambió entre que se leyó y se iba a escribir: otra persona trabajó en él en ese momento. */
    private function respuestaRegistroCambio(array $row): array {
        $estado = (string)($row['estado'] ?? '');
        return ['status' => 'error', 'recargar' => true, 'estado' => $estado,
                'message' => 'El registro cambió en este momento' . ($estado !== '' ? " (ahora está {$estado})" : '')
                           . ': otra persona trabajó en él. Recarga la lista y revísalo de nuevo.'];
    }

    /**
     * Si la pantalla dice en qué estado vio el registro (estado_visto) y ya
     * no es ése, su copia está vieja: aunque el estado nuevo también se pueda
     * revisar, lo que se iba a decidir se decidió con otros datos.
     */
    private function estadoCambio(array $payload, array $row): ?array {
        $visto = $payload['estado_visto'] ?? null;
        if (!is_string($visto) || trim($visto) === '') return null;
        $visto  = strtoupper(trim($visto));
        $actual = (string)($row['estado'] ?? '');
        if ($visto === $actual) return null;
        return ['status' => 'error', 'recargar' => true, 'estado' => $actual,
                'message' => 'El registro cambió desde que abriste la ficha (ahora está '
                           . ($actual !== '' ? $actual : 'sin estado') . '). Recarga la lista y revísalo de nuevo.'];
    }

    /**
     * Aparta una placa mientras se comprueba que está libre y se asigna.
     *
     * Son dos pasos —buscar quién la tiene y escribirla— y entre uno y otro
     * otra persona podía asignar la misma: dos revisores que teclean la placa
     * siguiente del rollo casi a la vez pasaban los dos la revisión y la placa
     * quedaba en dos equipos. GET_LOCK es un candado con nombre del servidor
     * de base de datos: lo respeta cualquier petición que pida el mismo
     * nombre, y si la conexión se corta se suelta solo. El nombre lleva la
     * base porque las divisiones comparten servidor y cada una tiene su banco;
     * cualquier módulo que asigne placas puede pedir el mismo nombre
     * ('avba_qr_' + SHA1(base|código)) para quedar cubierto.
     *
     * Devuelve el nombre del candado ('' si el servidor no lo ofrece: se sigue
     * sin él, como antes) o null si otra petición tiene la placa y no la
     * soltó a tiempo.
     */
    private function apartarPlaca(string $qr): ?string {
        try {
            $n = $this->pdo->prepare("SELECT CONCAT('avba_qr_', SHA1(CONCAT(IFNULL(DATABASE(), ''), '|', ?)))");
            $n->execute([$qr]);
            $nombre = (string)$n->fetchColumn();
            $g = $this->pdo->prepare("SELECT GET_LOCK(?, 8)");
            $g->execute([$nombre]);
            $ok = $g->fetchColumn();
            $g->closeCursor();
            if ((string)$ok === '1') return $nombre;
            if ($ok === null || $ok === false) {
                error_log("[Calidad] GET_LOCK sin respuesta para $qr: se sigue sin candado.");
                return '';
            }
            return null;
        } catch (\Throwable $e) {
            error_log('[Calidad] GET_LOCK: ' . $e->getMessage());
            return '';
        }
    }

    private function soltarPlaca(?string $nombre): void {
        if (!$nombre) return;
        try {
            $st = $this->pdo->prepare("SELECT RELEASE_LOCK(?)");
            $st->execute([$nombre]);
            $st->closeCursor();
        } catch (\Throwable $e) { /* se suelta solo al cerrar la conexión */ }
    }

    // ── Auxiliar: obtener registro por id ──────────────────
    /**
     * El tipo de maquinaria es el nombre del catálogo: con él se buscan la
     * plantilla, el checklist y las normas. Un nombre que no está en el
     * catálogo deja el dictamen sin checklist, y cambiar a otro tipo con las
     * respuestas ya capturadas las imprime junto a otras preguntas: las
     * respuestas se guardan por etiqueta (E-03) y en cada tipo la misma
     * etiqueta es otra pregunta. Devuelve el mensaje de error, o null.
     */
    private function validarCambioMaquinaria(array $row, string $nueva): ?string {
        $actual = trim((string)($row['maquinaria'] ?? ''));
        if ($nueva === '' || $nueva === $actual) return null;
        try {
            $t = $this->pdo->prepare("SELECT id FROM maquinaria_tipos WHERE nombre = ? LIMIT 1");
            $t->execute([$nueva]);
            $idNueva = (int)($t->fetchColumn() ?: 0);
            if (!$idNueva) {
                return "«{$nueva}» no es un tipo de equipo del catálogo. Escríbelo exactamente como aparece en "
                     . 'Administración › Tipos de equipo; si no, el dictamen sale sin checklist.';
            }
            $r = $this->pdo->prepare("SELECT tag FROM inspeccion_checklist WHERE equipo_id = ? AND valor IS NOT NULL");
            $r->execute([(int)$row['id']]);
            $tags = $r->fetchAll(PDO::FETCH_COLUMN);
            if (!$tags) return null;
            // ¿Cada respuesta capturada es la misma pregunta en el tipo nuevo?
            $q = $this->pdo->prepare(
                "SELECT ci.tag, ci.descripcion FROM checklist_items ci
                 INNER JOIN maquinaria_tipos mt ON mt.id = ci.maquinaria_tipo_id WHERE mt.nombre = ?"
            );
            $q->execute([$actual]);
            $antes = array_column($q->fetchAll(PDO::FETCH_ASSOC), 'descripcion', 'tag');
            $q->execute([$nueva]);
            $despues = array_column($q->fetchAll(PDO::FETCH_ASSOC), 'descripcion', 'tag');
            foreach ($tags as $tag) {
                if (($antes[$tag] ?? null) !== ($despues[$tag] ?? null)) {
                    return "El checklist se capturó para «{$actual}» y en «{$nueva}» las preguntas son otras: "
                         . 'las respuestas quedarían junto a puntos que no se revisaron. Para cambiar el tipo, '
                         . 'devuelve la inspección al inspector para que levante el checklist del tipo correcto.';
                }
            }
        } catch (\Throwable $e) {
            error_log('[Calidad] validarCambioMaquinaria: ' . $e->getMessage());
        }
        return null;
    }

    /**
     * Lo que contradice un dictamen favorable, en palabras, para confirmarlo
     * antes de aprobar. Vacío si no hay nada que señalar.
     */
    private function hallazgosAprobacion(array $row): array {
        $h = [];
        $id = (int)$row['id'];
        try {
            $st = $this->pdo->prepare("SELECT valor, COUNT(*) n FROM inspeccion_checklist WHERE equipo_id = ? GROUP BY valor");
            $st->execute([$id]);
            $cuenta = ['C' => 0, 'NC' => 0, 'NA' => 0];
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $f) {
                if (isset($cuenta[$f['valor']])) $cuenta[$f['valor']] = (int)$f['n'];
            }
            $tp = $this->pdo->prepare(
                "SELECT COUNT(*) FROM checklist_items ci INNER JOIN maquinaria_tipos mt ON mt.id = ci.maquinaria_tipo_id
                 WHERE mt.nombre = ?"
            );
            $tp->execute([(string)($row['maquinaria'] ?? '')]);
            $puntos = (int)$tp->fetchColumn();
            if ($cuenta['NC'] > 0) {
                $h[] = "El checklist tiene {$cuenta['NC']} punto" . ($cuenta['NC'] > 1 ? 's' : '') . ' NO CONFORME; '
                     . 'el dictamen saldría «Satisfactoria · Operativo» y los listaría como no conformes.';
            }
            if ($puntos === 0) {
                $h[] = '«' . ($row['maquinaria'] ?? '') . '» no tiene checklist en el catálogo: el dictamen saldría sin puntos de inspección.';
            } else {
                $sinResp = $puntos - array_sum($cuenta);
                if ($sinResp > 0) {
                    $h[] = "{$sinResp} de {$puntos} puntos del checklist no tienen respuesta: no aparecerán en el dictamen.";
                }
            }
        } catch (\Throwable $e) { /* sin checklist: se revisa lo demás */ }

        if (trim((string)($row['capacidad'] ?? '')) === '') {
            $h[] = 'No tiene capacidad: sale en blanco en el dictamen y en el certificado.';
        }

        $pc = json_decode((string)($row['prueba_carga'] ?? ''), true) ?: [];
        $plantilla = (string)($pc['plantilla'] ?? '');
        $filas = array_filter($pc, 'is_array');
        $conDato = array_filter($filas, function ($f) {
            foreach ($f as $v) if (!is_array($v) && trim((string)$v) !== '') return true;
            return false;
        });
        foreach ($conDato as $k => $f) {
            if (stripos((string)($f['resultado'] ?? ''), 'NO CONFORME') !== false) {
                $h[] = 'La prueba de carga «' . $k . '» está marcada NO CONFORME.';
            }
        }
        $unaSola = in_array($plantilla, ['dictamen_canastilla.html', 'dictamen_canastilla_sin_puerta.html', 'dictamen_oreja_carga.html'], true);
        if ($conDato && !$unaSola && count($conDato) < 2) {
            $h[] = 'La prueba de carga sólo tiene una fila capturada: el dictamen saldrá sin la sección de prueba de carga.';
        }
        /* El dictamen se imprime con la plantilla del tipo en el catálogo, no
           con la que trae guardada la prueba (Certificaciones). Una grúa torre
           cuya prueba se capturó con la plantilla de grúa móvil trae guardada
           dictamen_preview.html y una altura calculada por Pitágoras: aquí no
           se revisaba nada, y al imprimir esa altura se borra y el dictamen
           salía sin la altura bajo gancho, sin que nadie lo hubiera visto. */
        $plantillaTipo = '';
        try {
            $pt = $this->pdo->prepare("SELECT plantilla_dict_html FROM maquinaria_tipos WHERE nombre = ? LIMIT 1");
            $pt->execute([(string)($row['maquinaria'] ?? '')]);
            $plantillaTipo = (string)($pt->fetchColumn() ?: '');
        } catch (\Throwable $e) { /* sin catálogo */ }
        $plantillaDoc = $plantillaTipo !== '' ? $plantillaTipo : $plantilla;
        if (str_starts_with($plantillaDoc, 'dictamen_grua_torre')) {
            $con = $pc['con'] ?? [];
            if (is_array($con) && $con) {
                $alt = trim((string)($con['altura'] ?? ''));
                $ang = trim((string)($con['angulo'] ?? ''));
                // La que no se midió: √(pluma² − radio²) con su ángulo
                // arccos(radio/pluma), las dos a la vez. Es el mismo criterio
                // con que Certificaciones la borra al imprimir.
                $r = (float)($con['radio'] ?? 0);
                $l = (float)($con['pluma'] ?? 0);
                $calculada = $l > 0 && $r >= 0 && $r <= $l && is_numeric($alt) && is_numeric($ang)
                    && abs((float)$alt - sqrt($l * $l - $r * $r)) < 0.02
                    && abs((float)$ang - rad2deg(acos($r / $l))) < 0.15;
                if ($alt === '' || $calculada) {
                    $h[] = 'Grúa torre sin la altura bajo gancho medida en la prueba con carga'
                         . ($calculada ? ': la que trae es la calculada con el triángulo de grúa móvil, y el dictamen de grúa torre no la imprime.' : '.');
                }
                if ($plantillaDoc === 'dictamen_grua_torre_abatible.html' && ($ang === '' || $calculada)) {
                    $h[] = 'Pluma abatible sin el ángulo de pluma leído del indicador en la prueba con carga.';
                }
            }
            if ($plantilla !== '' && !str_starts_with($plantilla, 'dictamen_grua_torre')) {
                $h[] = 'La prueba de carga se capturó con la plantilla de grúa móvil y este equipo es grúa torre: '
                     . 'en la ficha captura la altura bajo gancho medida en cada prueba y guarda antes de aprobar.';
            }
        }
        // Peso de prueba contra la capacidad, cuando las dos están en toneladas
        $cap = (string)($row['capacidad'] ?? '');
        if (preg_match('/([\d.,]+)\s*(TON|T\b|TONELADAS)/i', $cap, $m)) {
            // 47,000 (miles) o 25,5 (decimal con coma)
            $capT = (float)(preg_match('/^\d{1,3}(,\d{3})+(\.\d+)?$/', $m[1]) ? str_replace(',', '', $m[1]) : str_replace(',', '.', $m[1]));
            $pesoMax = 0.0;
            foreach ($conDato as $f) $pesoMax = max($pesoMax, (float)str_replace(',', '.', (string)($f['peso'] ?? '')));
            $enKg = in_array($plantilla, ['dictamen_mewp.html', 'dictamen_ptem.html'], true);
            if (!$enKg && $capT > 0 && $pesoMax > $capT) {
                $h[] = "El peso de prueba ({$pesoMax} TON) es mayor que la capacidad del equipo ({$cap}).";
            }
        }

        // Recipientes sujetos a presión: la prueba hidrostática es la base.
        $ph = PruebaHidrostatica::leer($row['prueba_hidrostatica'] ?? null);
        if ($plantillaTipo === PruebaHidrostatica::PLANTILLA || $ph) {
            $h = array_merge($h, PruebaHidrostatica::hallazgos($ph, (string)($row['fecha_inspeccion'] ?? '')));
        }
        return $h;
    }

    private function obtenerEquipo(int $id): ?array {
        $stmt = $this->pdo->prepare("SELECT * FROM equipos WHERE id = ?");
        $stmt->execute([$id]);
        return $stmt->fetch() ?: null;
    }

    // ══════════════════════════════════════════════════════════
    //  EVIDENCIA FOTOGRÁFICA
    // ══════════════════════════════════════════════════════════

    /** Lo que la API sabe recibir como foto. */
    private const EV_TIPOS = ['image/jpeg', 'image/png', 'image/webp'];

    /** 12 MB por foto. Una cámara de celular no pasa de ahí. */
    private const EV_MAX_BYTES = 12582912;

    /** Cuántas se admiten de una sola vez. */
    private const EV_MAX_ARCHIVOS = 12;

    /**
     * Carpetas de uploads/ que son del sistema y no de un equipo: la evidencia
     * nunca se escribe ahí. Son todas las que crea el código (revisado en
     * diciembre de 2026: faltaban clientes/, de ClienteConfig y
     * ClienteMantenimiento, y firmas_procesadas/, de FirmaInspector). Ya no es
     * la única defensa: carpetaEvidenciaLocal sólo acepta los dos nombres de
     * carpeta de evidencia que se crean, y esta lista queda como segunda
     * revisión por si ese patrón se afloja algún día.
     */
    private const EV_CARPETAS_SISTEMA = [
        'accesorios', 'accesos', 'anuncios', 'arneses', 'auditorias', 'avba', 'cache', 'certificados', 'clientes',
        'demo-salas', 'equipos_cliente', 'evidencias', 'facturas', 'firmas', 'firmas_procesadas', 'impresiones',
        'no_conformidades', 'participantes', 'personal', 'personal_cliente', 'plantillas', 'pnd', 'qr',
        'recomendaciones', 'reportes', 'servicios', 'solicitudes', 'tiles',
    ];

    /**
     * Nombre de la carpeta de evidencia del inspector:
     * <aaaa-mm-dd>_<cliente>_<serie>[_<azar>] (Inspecciones::guardarFotos, con
     * los caracteres que ahí se dejan). Es el mismo patrón con que el visor de
     * la evidencia (LISTAR_EVIDENCIAS) decide qué carpetas muestra.
     */
    private const EV_PATRON_INSPECTOR = '/^\d{4}-\d{2}-\d{2}_[A-Za-z0-9_-]+$/';

    /**
     * Cuántas fotos de la evidencia imprime el dictamen
     * (Certificaciones::inyectarFotosDictamen): 9 cuando lleva la sección de
     * prueba de carga y 12 cuando no, porque entonces la evidencia ocupa ese
     * hueco. Y cuántas enseña el visor de la evidencia (LISTAR_EVIDENCIAS).
     */
    private const EV_DICTAMEN_CON_PRUEBA = 9;
    private const EV_DICTAMEN_SIN_PRUEBA = 12;
    private const EV_VISOR               = 30;

    /**
     * Agrega fotos a la evidencia de un equipo desde Calidad.
     *
     * Se AGREGA, nunca se reemplaza. Las fotos del inspector son la evidencia
     * de lo que se vio en campo el día de la inspección; lo que Calidad suma
     * —un detalle que faltaba, la placa de datos que salió borrosa— se pone al
     * lado, no encima.
     *
     * Por eso también van con su propio prefijo: en un expediente acreditado
     * importa poder distinguir quién aportó cada imagen. Y ese prefijo empieza
     * con "z" a propósito: el dictamen toma las primeras fotos en orden por
     * nombre (nueve, o doce si no lleva prueba de carga), así que las de
     * Calidad se ordenan al final y no desplazan a las del inspector. Si por
     * eso no van a salir en el dictamen, la respuesta lo dice en 'aviso'.
     */
    public function subirEvidencia(array $post, array $files, string $usuario): array {
        $id = (int)($post['id'] ?? $post['fila'] ?? 0);
        if ($id <= 0) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $eq = $this->obtenerEquipo($id);
        if (!$eq) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        // Normaliza la subida: el navegador manda un arreglo cuando el input es
        // múltiple y un solo valor cuando no.
        $entrada = $files['fotos'] ?? $files['foto'] ?? null;
        if (!$entrada) return ['status' => 'error', 'message' => 'No llegó ninguna foto.'];
        $lote = is_array($entrada['name'] ?? null)
            ? array_map(fn($i) => [
                'name'     => $entrada['name'][$i],
                'type'     => $entrada['type'][$i]     ?? '',
                'tmp_name' => $entrada['tmp_name'][$i] ?? '',
                'error'    => $entrada['error'][$i]    ?? UPLOAD_ERR_NO_FILE,
                'size'     => $entrada['size'][$i]     ?? 0,
              ], array_keys($entrada['name']))
            : [$entrada];

        // Las que pasan del máximo por vez no se suben, pero se nombran en la
        // respuesta: antes se descartaban sin decir nada.
        $sobrantes = array_map(fn($f) => (string)($f['name'] ?? ''), array_slice($lote, self::EV_MAX_ARCHIVOS));
        $lote      = array_slice($lote, 0, self::EV_MAX_ARCHIVOS);
        $avisoMax  = $sobrantes
            ? ' Sólo se suben ' . self::EV_MAX_ARCHIVOS . ' fotos por vez; no se subieron: '
              . implode(', ', array_map(fn($n) => $n !== '' ? $n : 'sin nombre', $sobrantes)) . '.'
            : '';

        // ── Carpeta destino ───────────────────────────────────
        /* Las fotos nuevas van a la carpeta que ya usa el equipo, la del
           inspector incluida, y la liga no se toca. Antes sólo se reconocía
           una carpeta dentro de uploads/evidencias/: las del inspector viven
           en uploads/<fecha_cliente_serie>/, así que siempre se creaba una
           nueva y la evidencia del equipo pasaba a apuntar ahí, donde sólo
           estaba la foto de Calidad; el dictamen salía sin las del inspector.
           Sólo si el equipo no tiene carpeta local —una liga externa de las
           viejas, o ninguna— se crea una en uploads/evidencias/, y si la de
           antes se puede leer, sus fotos se copian ahí. */
        $urlPrev    = trim((string)($eq['evidencia_url'] ?? ''));
        $destino    = $this->carpetaEvidenciaLocal($urlPrev);
        $urlCarpeta = $urlPrev;
        $rescatar   = '';
        /* Una carpeta que también usa otro equipo tampoco sirve de destino.
           Las del inspector se nombraban fecha_cliente_serie, sin sufijo al
           azar: en datos viejos dos equipos del mismo cliente, del mismo día y
           con la misma serie («S/N») comparten carpeta, y la foto de Calidad
           salía también en la evidencia y en el dictamen del otro. Ahí el
           equipo pasa a tener la suya en uploads/evidencias/, con copia de las
           fotos que ya tenía (el mismo camino que una liga externa). */
        $compartida = $destino !== '' && $this->carpetaDeOtroEquipo($destino, $id);
        if ($destino === '' || $compartida || !is_writable($destino)) {
            $rescatar = $destino !== '' ? $destino : $this->carpetaEvidenciaRescatable($urlPrev);
            // El folio de control identifica al equipo mejor que su id interno.
            $carpeta    = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($eq['control'] ?? '')) ?: ('eq' . $id);
            // Si la compartida es justo evidencias/<folio> (datos repetidos),
            // se aparta otra para este equipo.
            if ($compartida && realpath(rtrim(UPLOAD_DIR, '/') . '/evidencias/' . $carpeta) . '/' === $destino) {
                $carpeta .= '_eq' . $id;
            }
            $destino    = rtrim(UPLOAD_DIR, '/') . '/evidencias/' . $carpeta . '/';
            $urlCarpeta = rtrim(UPLOAD_URL, '/') . '/evidencias/' . $carpeta;
            if (!is_dir($destino) && !@mkdir($destino, 0755, true)) {
                error_log('[Calidad] evidencia: no se pudo crear ' . $destino);
                return ['status' => 'error', 'message' => 'No se pudo crear la carpeta de evidencia.'];
            }
        }

        $guardadas = 0;
        $rechazos  = [];
        $nuevas    = [];   // nombres con que quedaron, para el aviso del dictamen
        $sello     = date('Ymd_His');

        foreach ($lote as $n => $f) {
            $nombre = (string)($f['name'] ?? ('foto ' . ($n + 1)));
            if ((int)($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                $rechazos[] = "$nombre: no llegó completa";
                continue;
            }
            // El peso se revisa antes: una foto enorme merece que se le diga que
            // pesa de más, no un "archivo no válido" que no explica nada. La
            // guarda de is_uploaded_file sigue delante de cualquier escritura.
            if ((int)($f['size'] ?? 0) > self::EV_MAX_BYTES) { $rechazos[] = "$nombre: pesa más de 12 MB"; continue; }
            $tmp = (string)($f['tmp_name'] ?? '');
            if ($tmp === '' || !is_uploaded_file($tmp)) { $rechazos[] = "$nombre: archivo no válido"; continue; }

            // El tipo se decide leyendo el archivo, no por lo que diga el nombre.
            $mime = '';
            if (function_exists('finfo_open') && ($fi = finfo_open(FILEINFO_MIME_TYPE))) {
                $mime = (string)finfo_file($fi, $tmp);
                finfo_close($fi);
            }
            if (!in_array($mime, self::EV_TIPOS, true)) { $rechazos[] = "$nombre: no es una imagen"; continue; }

            // El sufijo al azar hace que el nombre no se pueda adivinar: la
            // carpeta se sirve sin sesión y una foto puede mostrar personas.
            $salida = $destino . 'z_calidad_' . $sello . '_' . ($n + 1) . '_' . bin2hex(random_bytes(8)) . '.jpg';
            // Se comprime como el resto de las imágenes del sistema: una foto de
            // celular pesa varios MB y en el dictamen se ve igual.
            $final = comprimirImagen($tmp, $salida, 1600, 1600, 78);
            if ($final === false) {
                if (!@move_uploaded_file($tmp, $salida)) { $rechazos[] = "$nombre: no se pudo guardar"; continue; }
                $final = basename($salida);
            }
            // comprimirImagen puede dejarla como .png (si traía transparencia).
            $nuevas[] = (string)$final;
            $guardadas++;
        }

        if ($guardadas === 0) {
            return ['status' => 'error',
                'message' => 'No se guardó ninguna foto.' . ($rechazos ? ' ' . implode('; ', $rechazos) . '.' : '') . $avisoMax];
        }

        // Si el equipo no tenía carpeta local, ahora la tiene, con las fotos
        // que se pudieron rescatar de la anterior.
        if ($urlCarpeta !== $urlPrev) {
            $copiadas = $rescatar !== '' && $rescatar !== $destino ? $this->copiarFotos($rescatar, $destino) : 0;
            if ($copiadas) error_log("[Calidad] evidencia del equipo $id: $copiadas foto(s) copiadas de $rescatar");
            $this->pdo->prepare("UPDATE equipos SET evidencia_url = ? WHERE id = ?")
                      ->execute([$urlCarpeta, $id]);
            registrarHistorial($this->pdo, $usuario, $id, 'evidencia_url', $urlPrev ?: null, $urlCarpeta);
        } else {
            // La liga no cambia, pero la evidencia sí: sin esta anotación no
            // quedaría rastro de quién agregó fotos a un expediente ya revisado.
            // Las fotos ya están guardadas; si la anotación falla sólo se avisa
            // en el log, no se le dice al usuario que la subida falló.
            try {
                registrarHistorial($this->pdo, $usuario, $id, 'evidencia_fotos', null,
                                   $guardadas . ' foto(s) de Calidad en ' . $urlCarpeta);
            } catch (\Throwable $e) {
                error_log('[Calidad] evidencia: no se anotó en el historial del equipo ' . $id . ': ' . $e->getMessage());
            }
        }
        error_log("[Calidad] $usuario agregó $guardadas foto(s) de evidencia al equipo $id");

        $msg = $guardadas . ' foto(s) agregadas a la evidencia.';
        if ($rechazos) $msg .= ' No se pudieron subir: ' . implode('; ', $rechazos) . '.';
        $msg .= $avisoMax;

        $resp = ['status' => 'success', 'message' => $msg,
                 'guardadas' => $guardadas, 'evidencia_url' => $urlCarpeta];
        // Lo que hay que saber aunque las fotos sí se guardaron (calidad.html
        // lo muestra en una ventana que hay que cerrar, no en un aviso que se va).
        $aviso = $this->avisoFotosEvidencia($eq, $destino, $nuevas);
        if ($aviso !== '') $resp['aviso'] = $aviso;
        return $resp;
    }

    /**
     * Qué pasa con las fotos que Calidad acaba de agregar, cuando no es lo
     * que uno esperaría: '' si no hay nada que avisar.
     *
     * El dictamen imprime sólo las primeras fotos de la evidencia, en orden
     * natural por nombre (EV_DICTAMEN_CON_PRUEBA / EV_DICTAMEN_SIN_PRUEBA),
     * y el visor de la evidencia enseña las primeras EV_VISOR. Las de Calidad
     * llevan el prefijo z_calidad_ para quedar al final y no desplazar a las
     * del inspector; así que cuando el inspector ya había subido esas fotos,
     * las de Calidad se guardaban y nunca salían en el dictamen, y la
     * respuesta sólo decía «1 foto(s) agregadas». No se reordena nada: los
     * dictámenes ya entregados tienen que poder volver a generarse iguales.
     * Se avisa también si el dictamen ya estaba generado y las nuevas sí
     * entrarían: el que existe no las trae hasta volver a generarlo.
     *
     * El aviso nunca tumba la subida: las fotos ya están guardadas.
     */
    private function avisoFotosEvidencia(array $eq, string $carpeta, array $nuevas): string {
        try {
            $todas = array_map('basename', glob($carpeta . '*.{jpg,jpeg,png,JPG,JPEG,PNG,webp,WEBP}', GLOB_BRACE) ?: []);
            // El mismo orden en que las toma el dictamen (y el visor).
            sort($todas, SORT_NATURAL | SORT_FLAG_CASE);
            $pos = array_flip($todas);
            $nuevas = array_values(array_unique(array_filter($nuevas, fn($f) => isset($pos[$f]))));
            $n = count($nuevas);
            if ($n === 0) return '';

            $tope = self::pruebaCargaSeImprime($eq['prueba_carga'] ?? null)
                ? self::EV_DICTAMEN_CON_PRUEBA : self::EV_DICTAMEN_SIN_PRUEBA;
            $enDictamen = count(array_filter($nuevas, fn($f) => $pos[$f] < $tope));
            $enVisor    = count(array_filter($nuevas, fn($f) => $pos[$f] < self::EV_VISOR));
            $antes      = count($todas) - $n;
            $uno        = $n === 1;

            $partes = [];
            if ($enDictamen < $n) {
                $regla = 'el dictamen imprime sólo las primeras ' . $tope . ' fotos de la evidencia'
                       . ($tope === self::EV_DICTAMEN_CON_PRUEBA
                            ? ' (' . self::EV_DICTAMEN_SIN_PRUEBA . ' cuando no lleva prueba de carga)' : '')
                       . ', en orden por nombre, y las de Calidad van al final';
                if ($enDictamen === 0) {
                    $partes[] = ($uno ? 'La foto que agregaste no saldrá' : "Las {$n} fotos que agregaste no saldrán")
                              . " en el dictamen: {$regla}. La evidencia ya tenía {$antes} fotos, así que "
                              . ($uno ? 'ésta queda' : 'éstas quedan') . ' sólo en la carpeta de evidencia.';
                } else {
                    $fuera = $n - $enDictamen;
                    $partes[] = "De las {$n} fotos que agregaste sólo "
                              . ($enDictamen === 1 ? 'saldrá 1' : "saldrán {$enDictamen}")
                              . " en el dictamen: {$regla}. "
                              . ($fuera === 1 ? 'La otra queda' : "Las otras {$fuera} quedan")
                              . ' sólo en la carpeta de evidencia.';
                }
            }
            if ($enDictamen > 0 && trim((string)($eq['dictamen_url'] ?? '')) !== '') {
                $partes[] = $enDictamen === 1
                    ? 'El dictamen que ya está generado no la trae: hay que volver a generarlo para que salga.'
                    : 'El dictamen que ya está generado no las trae: hay que volver a generarlo para que salgan.';
            }
            if ($enVisor < $n) {
                $fueraVisor = $n - $enVisor;
                $partes[] = 'Además, el visor de la evidencia enseña sólo las primeras ' . self::EV_VISOR . ' fotos: '
                          . ($fueraVisor === $n
                                ? ($uno ? 'la que agregaste no se verá ahí.' : 'las que agregaste no se verán ahí.')
                                : "{$fueraVisor} de las que agregaste no se " . ($fueraVisor === 1 ? 'verá' : 'verán') . ' ahí.');
            }
            return implode(' ', $partes);
        } catch (\Throwable $e) {
            error_log('[Calidad] aviso de evidencia: ' . $e->getMessage());
            return '';
        }
    }

    /**
     * Si el dictamen imprime la sección de prueba de carga, con el mismo
     * criterio que Certificaciones::pruebaCargaSuficiente: al menos dos
     * pruebas con algún dato (o la única, en las plantillas de una sola
     * prueba). De eso depende cuántas fotos caben en él.
     */
    private static function pruebaCargaSeImprime($json): bool {
        $pc = is_string($json) && $json !== '' ? json_decode($json, true) : null;
        if (!is_array($pc)) return false;
        $filas = 0;
        $hechas = 0;
        foreach ($pc as $clave => $fila) {
            if (!is_array($fila) || $clave === 'plantilla') continue;
            $filas++;
            foreach ($fila as $campo => $valor) {
                if (in_array($campo, ['tipo_plataforma', 'plantilla'], true) || is_array($valor)) continue;
                if (trim((string)$valor) !== '') { $hechas++; break; }
            }
        }
        return $filas > 0 && $hechas >= min(2, $filas);
    }

    /**
     * La carpeta local de una liga de evidencia, si es una carpeta de
     * evidencia de verdad: la del inspector (uploads/<fecha_cliente_serie>/)
     * o una de Calidad (uploads/evidencias/<folio>/). Se resuelve igual que
     * la resuelven el dictamen y los reportes —el prefijo UPLOAD_URL cambiado
     * por UPLOAD_DIR—, así que lo que se guarde ahí lo ven todos. Devuelve la
     * ruta absoluta con / final, o '' si la liga no es local, no existe o
     * apunta a otra cosa (una carpeta del sistema, algo fuera de uploads/).
     */
    private function carpetaEvidenciaLocal(string $url): string {
        $url  = trim($url);
        $pref = rtrim(UPLOAD_URL, '/') . '/';
        if ($url === '' || !str_starts_with($url, $pref)) return '';
        $rel = trim(substr($url, strlen($pref)), '/');
        // Sin '..', archivos ocultos, barras invertidas ni caracteres nulos.
        if ($rel === '' || preg_match('#(^|/)\.|\\\\|\x00#', $rel)) return '';
        /* Sólo las dos formas de carpeta de evidencia de un equipo que se
           crean, con los caracteres que esos módulos dejan: la del inspector
           (EV_PATRON_INSPECTOR) y la de Calidad, evidencias/<folio> (ver
           subirEvidencia). Son las mismas que enseña el visor de la evidencia,
           así que lo que se escribe aquí es lo que se ve. Antes valía cualquier
           carpeta de un nivel que no estuviera en la lista del sistema, y a la
           lista le faltaban carpetas: con una liga a uploads/firmas_procesadas/
           o a uploads/clientes/, las fotos de Calidad se escribían ahí. Las de
           pnd/<folio> son de las pruebas no destructivas, que no son equipos:
           aquí no aplican. */
        $partes       = explode('/', $rel);
        $delInspector = count($partes) === 1 && preg_match(self::EV_PATRON_INSPECTOR, $partes[0]) === 1
                        && !in_array(strtolower($partes[0]), self::EV_CARPETAS_SISTEMA, true);
        $deCalidad    = count($partes) === 2 && $partes[0] === 'evidencias'
                        && preg_match('/^[A-Za-z0-9_-]+$/', $partes[1]) === 1;
        if (!$delInspector && !$deCalidad) return '';
        $base = realpath(rtrim(UPLOAD_DIR, '/'));
        $dir  = realpath(rtrim(UPLOAD_DIR, '/') . '/' . $rel);
        if ($base === false || $dir === false || !is_dir($dir)
            || !str_starts_with($dir, $base . DIRECTORY_SEPARATOR)) return '';
        return $dir . '/';
    }

    /**
     * Como carpetaEvidenciaLocal, pero también reconoce la liga guardada con
     * otro dominio u otra base ('/uploads/…', 'https://…/uploads/…'). Sólo
     * sirve para rescatar sus fotos: así guardada, el dictamen no la encuentra.
     */
    private function carpetaEvidenciaRescatable(string $url): string {
        $dir = $this->carpetaEvidenciaLocal($url);
        if ($dir !== '') return $dir;
        $ruta = (string)(parse_url(trim($url), PHP_URL_PATH) ?: '');
        if (!preg_match('#(?:^|/)uploads/(.+)$#', $ruta, $m)) return '';
        return $this->carpetaEvidenciaLocal(rtrim(UPLOAD_URL, '/') . '/' . $m[1]);
    }

    /**
     * Si otro equipo (no $id) tiene su evidencia en la carpeta $dir (una ruta
     * de carpetaEvidenciaLocal). La liga se guarda de varias formas —con o
     * sin dominio, http o https, con o sin barra final—, así que no basta
     * compararla como texto: se buscan las que mencionan el nombre de la
     * carpeta y se resuelve cada una. Si la consulta falla se da por
     * compartida: lo peor que pasa así es que el equipo estrene carpeta.
     */
    private function carpetaDeOtroEquipo(string $dir, int $id): bool {
        $nombre = basename(rtrim($dir, '/'));
        if ($nombre === '') return true;
        try {
            $st = $this->pdo->prepare("SELECT evidencia_url FROM equipos
                                        WHERE id <> ? AND evidencia_url LIKE ? AND evidencia_url <> ''");
            $st->execute([$id, '%' . addcslashes($nombre, '%_\\') . '%']);
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $url) {
                if ($this->carpetaEvidenciaRescatable((string)$url) === $dir) return true;
            }
            return false;
        } catch (\Throwable $e) {
            error_log('[Calidad] evidencia: no se pudo revisar si la carpeta es compartida: ' . $e->getMessage());
            return true;
        }
    }

    /** Copia las fotos de una carpeta a otra sin pisar las que ya estén. Devuelve cuántas copió. */
    private function copiarFotos(string $origen, string $destino): int {
        $n = 0;
        foreach (glob($origen . '*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}', GLOB_BRACE) ?: [] as $f) {
            $d = $destino . basename($f);
            if (!is_file($d) && @copy($f, $d)) $n++;
        }
        return $n;
    }

    /**
     * Devuelve su carpeta a los equipos que perdieron las fotos del inspector
     * cuando Calidad agregó una foto (ver subirEvidencia): su evidencia quedó
     * apuntando a uploads/evidencias/<folio>/, donde sólo estaba lo de
     * Calidad. Las fotos del inspector nunca se borraron; lo que se perdió
     * fue la liga.
     *
     * El historial dice cuáles son: un cambio de evidencia_url de una carpeta
     * local a una de uploads/evidencias/, con el equipo apuntando todavía ahí.
     * Las fotos de Calidad se copian a la carpeta del inspector (con su
     * prefijo z_calidad_ se ordenan al final y no desplazan a las del
     * inspector) y la liga vuelve a la de antes. El cambio queda en el
     * historial, así que si el dictamen ya se envió con la foto sola,
     * Certificaciones lo ve como evidencia cambiada después del envío.
     *
     * Una vez por base, con la misma anotación que repararTextosGuardados().
     */
    private function repararEvidenciaCalidad(): void {
        $clave = 'evidencia_calidad_2026_12';
        try {
            $st = $this->pdo->prepare("SELECT detalle, aplicada_at < (NOW() - INTERVAL 10 MINUTE) AS vieja
                                       FROM avba_migraciones WHERE clave = ?");
            $st->execute([$clave]);
            $fila = $st->fetch(PDO::FETCH_ASSOC) ?: null;
            if ($fila && $fila['detalle'] !== null) return;                     // ya se hizo
            if (!$fila) {
                // Se aparta antes de empezar: dos peticiones a la vez no la corren dos veces.
                $this->pdo->prepare("INSERT INTO avba_migraciones (clave, aplicada_at) VALUES (?, NOW())")->execute([$clave]);
            } elseif ((int)$fila['vieja'] === 1) {
                // Apartada hace más de 10 minutos y sin terminar: se retoma.
                $up = $this->pdo->prepare("UPDATE avba_migraciones SET aplicada_at = NOW()
                                           WHERE clave = ? AND detalle IS NULL AND aplicada_at < (NOW() - INTERVAL 10 MINUTE)");
                $up->execute([$clave]);
                if ($up->rowCount() !== 1) return;
            } else {
                return;                                                         // otra petición la está haciendo
            }
        } catch (\Throwable $e) { return; }   // sin tabla de anotaciones, o la apartó otra petición

        $hechos = [];
        try {
            $rows = $this->pdo->query(
                "SELECT h.equipo_id, h.valor_anterior, h.valor_nuevo
                   FROM historial_general h JOIN equipos e ON e.id = h.equipo_id
                  WHERE h.campo = 'evidencia_url' AND h.valor_nuevo LIKE '%/evidencias/%'
                    AND e.evidencia_url = h.valor_nuevo
                    AND h.valor_anterior IS NOT NULL AND h.valor_anterior <> ''
                  ORDER BY h.id DESC"
            )->fetchAll(PDO::FETCH_ASSOC);
            $vistos = [];
            $up = $this->pdo->prepare("UPDATE equipos SET evidencia_url = ? WHERE id = ? AND evidencia_url = ?");
            foreach ($rows as $r) {
                $eqId = (int)$r['equipo_id'];
                if (isset($vistos[$eqId])) continue;                            // vale el último cambio
                $vistos[$eqId] = true;
                // Si la de antes no era una carpeta local, no había fotos que perder.
                $dirAntes = $this->carpetaEvidenciaLocal((string)$r['valor_anterior']);
                if ($dirAntes === '') continue;
                $dirCalidad = $this->carpetaEvidenciaLocal((string)$r['valor_nuevo']);
                /* Si otro equipo usa la carpeta de antes (las del inspector de
                   datos viejos no llevaban sufijo al azar), las fotos de
                   Calidad no se le copian: saldrían en su evidencia y en su
                   dictamen. Al revés: las del inspector se copian a la carpeta
                   de Calidad, que es sólo de este equipo, y la liga se queda. */
                if ($this->carpetaDeOtroEquipo($dirAntes, $eqId)) {
                    if ($dirCalidad === '' || $dirCalidad === $dirAntes || !is_writable($dirCalidad)) continue;
                    $copiadas = $this->copiarFotos($dirAntes, $dirCalidad);
                    if ($copiadas) {
                        registrarHistorial($this->pdo, 'sistema', $eqId, 'evidencia_fotos', null,
                            "$copiadas foto(s) del inspector copiadas de " . $r['valor_anterior'] . ' (carpeta compartida con otro equipo)');
                        $hechos[] = "equipo $eqId ($copiadas foto(s) del inspector copiadas a su carpeta)";
                    }
                    continue;
                }
                if (!is_writable($dirAntes)) continue;
                $copiadas   = $dirCalidad !== '' && $dirCalidad !== $dirAntes ? $this->copiarFotos($dirCalidad, $dirAntes) : 0;
                $up->execute([$r['valor_anterior'], $eqId, $r['valor_nuevo']]);
                if ($up->rowCount() === 1) {
                    registrarHistorial($this->pdo, 'sistema', $eqId, 'evidencia_url', (string)$r['valor_nuevo'], (string)$r['valor_anterior']);
                    $hechos[] = "equipo $eqId ($copiadas foto(s) de Calidad)";
                }
            }
            $this->pdo->prepare("UPDATE avba_migraciones SET detalle = ? WHERE clave = ?")
                ->execute([mb_substr(implode('; ', $hechos) ?: 'sin equipos afectados', 0, 60000), $clave]);
            if ($hechos) error_log('[Calidad] evidencia devuelta a su carpeta: ' . implode('; ', $hechos));
        } catch (\Throwable $e) {
            error_log('[Calidad] reparar evidencia: ' . $e->getMessage());
            try { $this->pdo->prepare("DELETE FROM avba_migraciones WHERE clave = ?")->execute([$clave]); } catch (\Throwable $e2) {}
        }
    }

    // ── Listar info de códigos QR ──────────────────────────
    /**
     * La lista sale de 200 en 200, los más recientes primero, y una placa más
     * vieja no había forma de encontrarla. Por eso la pantalla puede mandar:
     *  - $q: los primeros dígitos del código. Sólo dígitos, como vienen
     *    impresas las placas, y 10 como máximo; otra cosa se ignora y la
     *    lista sale completa.
     *  - $offset: desde dónde seguir («Ver más»).
     * La respuesta suma total_filtro (cuántos códigos abarcan el filtro y la
     * búsqueda: así la pantalla sabe si quedan más) y el offset aplicado. Sin
     * esos parámetros la lista es la misma de antes.
     */
    public function listarQrInfo(string $filtro = 'todos', string $q = '', int $offset = 0): array {
        $this->ensureQrTable();

        $total      = (int) $this->pdo->query("SELECT COUNT(*) FROM qr_codigos")->fetchColumn();
        $usados     = (int) $this->pdo->query("SELECT COUNT(*) FROM qr_codigos WHERE usado = 1")->fetchColumn();
        $disponibles = $total - $usados;
        $ultimo     = $this->pdo->query("SELECT MAX(CAST(identificador AS UNSIGNED)) FROM qr_codigos")->fetchColumn();

        $condiciones = match($filtro) {
            'disponibles' => ['usado = 0'],
            'usados'      => ['usado = 1'],
            default       => [],
        };
        $params = [];
        $q = trim($q);
        if (preg_match('/^[0-9]{1,10}$/', $q)) {
            // Sólo dígitos: no puede traer los comodines de LIKE (% y _).
            $condiciones[] = "identificador LIKE CONCAT(?, '%')";
            $params[]      = $q;
        }
        $where  = $condiciones ? 'WHERE ' . implode(' AND ', $condiciones) : '';
        $offset = max(0, $offset);

        $st = $this->pdo->prepare("SELECT COUNT(*) FROM qr_codigos {$where}");
        $st->execute($params);
        $totalFiltro = (int) $st->fetchColumn();

        // El identificador desempata: dos placas con el mismo número y distinta
        // longitud (012871 y 12871) quedaban en orden al azar, y al pedir la
        // página siguiente una podía repetirse y la otra no salir nunca.
        $st = $this->pdo->prepare(
            "SELECT identificador, usado FROM qr_codigos {$where}
             ORDER BY CAST(identificador AS UNSIGNED) DESC, identificador DESC
             LIMIT 200 OFFSET ?"
        );
        foreach ($params as $i => $valor) $st->bindValue($i + 1, $valor, PDO::PARAM_STR);
        // Como entero: si la conexión emula las sentencias preparadas, un texto
        // en OFFSET va entre comillas y la base lo rechaza como error de sintaxis.
        $st->bindValue(count($params) + 1, $offset, PDO::PARAM_INT);
        $st->execute();
        $codigos = $st->fetchAll();

        return [
            'status'       => 'success',
            'total'        => $total,
            'usados'       => $usados,
            'disponibles'  => $disponibles,
            'ultimo'       => $ultimo ?: null,
            'codigos'      => $codigos,
            'total_filtro' => $totalFiltro,
            'offset'       => $offset,
            // Una placa puesta en dos registros no se anuncia sola: cada uno se
            // ve bien por su lado y el choque sólo sale cuando alguien escanea.
            'duplicados'   => qrDuplicados($this->pdo),
        ];
    }

    // ── Generar lote de códigos QR consecutivos ────────────
    public function generarQrLote(array $payload): array {
        $this->ensureQrTable();

        // Tope de seguridad por lote (evita intentar generar millones de golpe)
        $MAX_LOTE = 100000;

        $hasta = trim($payload['hasta'] ?? '');
        if (!qrFormatoValido($hasta)) {
            return ['status' => 'error', 'message' => qrMensajeFormato()];
        }
        // Las placas conviven en varias longitudes (10 maquinaria y personal,
        // 9 el lote anterior de accesorios, 6 las placas grabadas de aluminio).
        // Un lote se genera dentro de UNA longitud: mezclarlas produciría
        // códigos que no existen impresos.
        $digitos = strlen($hasta);

        $desdeRaw = trim($payload['desde'] ?? '');
        if ($desdeRaw !== '') {
            if (!qrFormatoValido($desdeRaw)) {
                return ['status' => 'error', 'message' => qrMensajeFormato()];
            }
            if (strlen($desdeRaw) !== $digitos) {
                return ['status' => 'error', 'message' =>
                    "El inicial tiene " . strlen($desdeRaw) . " dígitos y el final $digitos. Un lote no puede mezclar longitudes: son series de placas distintas."];
            }
            $desde = (int) $desdeRaw;
        } else {
            // Por defecto continúa desde el último de ESA misma longitud. Sin
            // esta condición, un lote de 9 dígitos arrancaría a partir del
            // mayor de 10 (4 000 000 000 > 635 261 114) y nunca cuadraría.
            $st = $this->pdo->prepare(
                "SELECT MAX(CAST(identificador AS UNSIGNED)) FROM qr_codigos WHERE LENGTH(identificador) = ?"
            );
            // Se enlaza como entero a propósito: LENGTH() devuelve número y un
            // parámetro de texto no compara igual en todos los motores.
            $st->bindValue(1, $digitos, PDO::PARAM_INT);
            $st->execute();
            $ultimoRaw = $st->fetchColumn();
            $desde = ($ultimoRaw ? (int) $ultimoRaw : 0) + 1;
        }
        $hastaInt = (int) $hasta;

        /* El rango tiene que caber en los dígitos del lote.
           Antes se exigía que coincidiera EXACTAMENTE, comparando la longitud
           del número ya convertido a entero. Con las series que no empiezan en
           cero daba igual, pero una placa grabada como 012871 vale 12871 como
           número: cinco dígitos contra seis, y el lote se rechazaba con un
           mensaje que mandaba a cambiar algo que estaba bien. Lo que importa es
           que no se pase, porque los ceros de adelante los pone el relleno. */
        if (strlen((string)$desde) > $digitos || strlen((string)$hastaInt) > $digitos) {
            return ['status' => 'error', 'message' =>
                "El rango se sale de los $digitos dígitos del lote. Revisa el número inicial y el final."];
        }

        if ($hastaInt < $desde) {
            return ['status' => 'error', 'message' => "El número final ({$hastaInt}) debe ser mayor o igual que el inicial ({$desde})."];
        }

        $cantidad = $hastaInt - $desde + 1;
        if ($cantidad > $MAX_LOTE) {
            return ['status' => 'error', 'message' =>
                'El rango solicitado genera ' . number_format($cantidad) . ' códigos, y el máximo por lote es ' .
                number_format($MAX_LOTE) . '. Usa el campo "Iniciar en" para arrancar una serie nueva (p. ej. 5000000000) y define un rango más pequeño.'];
        }

        $stmt = $this->pdo->prepare(
            "INSERT IGNORE INTO qr_codigos (identificador, usado) VALUES (?, 0)"
        );
        $this->pdo->beginTransaction();
        try {
            $insertados = 0;
            for ($n = $desde; $n <= $hastaInt; $n++) {
                // Se rellena a la longitud del lote, no a 10: un código de 9
                // dígitos con un cero delante no sería el que está impreso.
                $stmt->execute([str_pad((string) $n, $digitos, '0', STR_PAD_LEFT)]);
                $insertados += $stmt->rowCount();
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            return ['status' => 'error', 'message' => 'Error al insertar códigos: ' . $e->getMessage()];
        }

        $omitidos = $cantidad - $insertados;
        $msg = number_format($insertados) . ' código' . ($insertados !== 1 ? 's' : '') . ' generado' . ($insertados !== 1 ? 's' : '') . ' correctamente.';
        if ($omitidos > 0) $msg .= ' (' . number_format($omitidos) . ' ya existían y se omitieron.)';

        return ['status' => 'success', 'message' => $msg, 'cantidad' => $insertados];
    }

    private function ensureQrTable(): void {
        // Si la tabla ya existe —el caso normal— un fallo aquí no debe impedir
        // cargar el lote: se deja constancia en el log y se sigue.
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS qr_codigos (
                    id            INT AUTO_INCREMENT PRIMARY KEY,
                    identificador VARCHAR(20) NOT NULL UNIQUE,
                    usado         TINYINT(1)  DEFAULT 0,
                    equipo_id     INT         DEFAULT NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) {
            error_log('[Calidad] ensureQrTable: ' . $e->getMessage());
        }
    }

    // ── Eliminar equipo y liberar QR ───────────────────────
    /**
     * Elimina un equipo inspeccionado (grúa, maquinaria).
     *
     * Calidad puede eliminar aunque el registro ya esté enviado y publicado
     * —para eso está: quitar duplicados y capturas equivocadas—, pero entonces
     * se exige un motivo y la baja queda anotada en el historial, porque el
     * registro desaparece también del portal del cliente.
     */
    public function eliminarEquipo(int $id, string $usuario = '', string $motivo = ''): array {
        $row = $this->pdo->prepare(
            "SELECT cliente, control, maquinaria, serie, estado, qr_codigo FROM equipos WHERE id = ?"
        );
        $row->execute([$id]);
        $equipo = $row->fetch();
        if (!$equipo) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        $publicado = in_array((string)$equipo['estado'], ['ENVIADO', 'RETORNADO'], true);
        $motivo    = trim($motivo);
        if ($publicado && $motivo === '') {
            return ['status' => 'error', 'requiere_motivo' => true, 'message' =>
                'Este equipo ya tiene documentos entregados al cliente. Indica el motivo de la baja para poder eliminarlo.'];
        }

        // La tabla de QR adicionales se asegura fuera de la transacción: crearla
        // confirmaría lo pendiente a medias.
        $hayExtras = asegurarQrExtraEquipos($this->pdo);

        try {
            $this->pdo->beginTransaction();

            // Cada placa vuelve al banco sólo si el banco la tiene a nombre de
            // este equipo (o de nadie): si es de otro registro, no se le quita.
            $soltar = $this->pdo->prepare(
                "UPDATE qr_codigos SET usado = 0, equipo_id = NULL
                 WHERE identificador = ? AND (equipo_id = ? OR equipo_id IS NULL)"
            );
            if (!empty($equipo['qr_codigo'])) $soltar->execute([$equipo['qr_codigo'], $id]);

            /* Sus QR adicionales se van con él. Antes se quedaban en la tabla
               sin equipo: la placa seguía ocupada en el banco y, al ponérsela a
               otro equipo, el sistema contestaba que ya estaba agregada «a este
               equipo», sin ficha desde donde quitarla. */
            $extras = [];
            if ($hayExtras) {
                $x = $this->pdo->prepare("SELECT qr FROM equipos_qr_extra WHERE equipo_id = ?");
                $x->execute([$id]);
                $extras = $x->fetchAll(PDO::FETCH_COLUMN) ?: [];
                foreach ($extras as $q) $soltar->execute([$q, $id]);
                $this->pdo->prepare("DELETE FROM equipos_qr_extra WHERE equipo_id = ?")->execute([$id]);
            }

            // Sus hallazgos de no conformidad tampoco tienen a quién pertenecer.
            // Los archivos se quedan en disco, como el resto de sus documentos.
            try {
                $this->pdo->prepare(
                    "DELETE f FROM no_conformidades_foto f JOIN no_conformidades n ON n.id = f.nc_id WHERE n.equipo_id = ?"
                )->execute([$id]);
                $this->pdo->prepare("DELETE FROM no_conformidades WHERE equipo_id = ?")->execute([$id]);
            } catch (\Throwable $e) {
                error_log("[Calidad] eliminar equipo $id: no conformidades: " . $e->getMessage());
            }

            // inspeccion_checklist tiene ON DELETE CASCADE → se borra automáticamente
            // historial_general tiene ON DELETE SET NULL → no bloquea el DELETE
            $this->pdo->prepare("DELETE FROM equipos WHERE id = ?")->execute([$id]);

            if (function_exists('registrarEliminacion')) {
                registrarEliminacion(
                    $this->pdo, $usuario ?: 'sistema', "equipo#$id",
                    'Equipo ' . ($equipo['control'] ?: 's/folio') . ' — ' . $equipo['cliente']
                        . ' — ' . trim(($equipo['maquinaria'] ?? '') . ' ' . ($equipo['serie'] ?? ''))
                        . ' — estado ' . ($equipo['estado'] ?: 'PENDIENTE')
                        . ($extras ? ' — QR adicionales liberados: ' . implode(', ', $extras) : ''),
                    $motivo
                );
            }
            $this->pdo->commit();

            return [
                'status'    => 'success',
                'publicado' => $publicado,
                'message'   => 'Registro eliminado.' . ($publicado ? ' Ya no aparece en el portal del cliente.' : ''),
            ];
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log("[Calidad] eliminar equipo $id: " . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo eliminar el registro y no se cambió nada. Intenta de nuevo.'];
        }
    }
}
