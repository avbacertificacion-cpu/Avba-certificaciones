<?php
/**
 * AVBA Certificaciones — Módulo de Calidad
 * Migración de Codigo.gs (getDataCalidad, aprobarCalidad, actualizarCalidad)
 */

require_once __DIR__ . '/PruebaHidrostatica.php';

class Calidad {
    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    // ── Obtener registros pendientes de revisión ───────────
    public function getDataCalidad(): array {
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
        $qr = trim($payload['qr'] ?? '');

        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];
        if (!$qr)  return ['status' => 'error', 'message' => 'El código QR es requerido.'];

        $row = $this->obtenerEquipo($id);
        if (!$row) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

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

        if (!qrSirveParaEquipo($qr)) {
            return ['status' => 'error', 'message' =>
                'Los códigos QR de equipo empiezan con ' . QR_PREFIJO_EQUIPO . ' (o son placas del lote anterior: 9 dígitos que empiezan con '
                . QR_PREFIJO_LOTE_ANTERIOR . '). El código indicado no pertenece a esas series.'];
        }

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
                $sus = sustituirQrDePersonal($this->pdo, $qr, $usuario);
                if (!$sus['ok']) return ['status' => 'error', 'message' => $sus['message']];
                $avisoSustitucion = ' ' . $sus['message'];
            } else {
                return respuestaQrOcupado($this->pdo, $qr, $excepto);
            }
        }

        $estadoAnterior = $row['estado'];
        $nuevoEstado    = 'APROBADO CALIDAD';
        $qrAnterior     = $row['qr_codigo'] ?? '';

        // Si hay un QR previo diferente, liberarlo
        if ($qrAnterior && $qrAnterior !== $qr) {
            $this->pdo->prepare(
                "UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?"
            )->execute([$qrAnterior]);
        }

        // Asignar QR al equipo y aprobar
        $this->pdo->prepare(
            "UPDATE equipos SET estado = ?, motivo = NULL, qr_codigo = ? WHERE id = ?"
        )->execute([$nuevoEstado, $qr, $id]);

        // Registrar el código como usado (lo inserta en el banco si no existía)
        qrRegistrarUsado($this->pdo, $qr, $id);

        registrarHistorial($this->pdo, $usuario, $id, 'estado', $estadoAnterior, $nuevoEstado);
        registrarHistorial($this->pdo, $usuario, $id, 'qr_codigo', $row['qr_codigo'] ?? null, $qr);

        return ['status' => 'success',
            'message' => 'Inspección aprobada y QR asignado correctamente.' . $avisoSustitucion];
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
        $excepto = ['tabla' => 'equipos', 'id' => $equipoId];
        $fallas  = [];
        $dueno   = duenoDelQR($this->pdo, $qr, $excepto, $fallas);
        if ($dueno !== null) return respuestaQrOcupado($this->pdo, $qr, $excepto);
        $ya = $this->pdo->prepare("SELECT 1 FROM equipos_qr_extra WHERE qr = ?");
        $ya->execute([$qr]);
        if ($ya->fetchColumn()) return ['status' => 'error', 'message' => 'Ese código ya está agregado a este equipo.'];

        $this->pdo->prepare("INSERT INTO equipos_qr_extra (equipo_id, qr, nota, creado_por, creado_at) VALUES (?, ?, ?, ?, NOW())")
                  ->execute([$equipoId, $qr, mb_substr(trim($nota), 0, 200) ?: null, $usuario]);
        qrRegistrarUsado($this->pdo, $qr, $equipoId);
        registrarHistorial($this->pdo, $usuario, $equipoId, 'qr_adicional', null, $qr, 'INSERT');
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
        $this->pdo->prepare("UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?")->execute([$x['qr']]);
        registrarHistorial($this->pdo, $usuario, (int)$x['equipo_id'], 'qr_adicional', $x['qr'], null, 'DELETE');
        return ['status' => 'success', 'message' => "QR {$x['qr']} quitado.", 'qr_extra' => $this->qrExtraDe((int)$x['equipo_id'])];
    }

    // ── Actualizar datos en calidad ────────────────────────
    public function actualizarCalidad(array $payload, string $usuario): array {
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $row = $this->obtenerEquipo($id);
        if (!$row) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        $campos  = ['cliente','maquinaria','marca','modelo','serie','capacidad','correo','id_equipo','estado','motivo','direccion'];
        $sets    = [];
        $params  = [];

        if (array_key_exists('maquinaria', $payload)) {
            $error = $this->validarCambioMaquinaria($row, trim((string)$payload['maquinaria']));
            if ($error !== null) return ['status' => 'error', 'message' => $error];
        }

        // Lo que sale en el certificado se guarda como en la captura del
        // inspector: texto estándar y la dirección con su formato. El tipo de
        // maquinaria no: es el nombre del catálogo.
        $mayus = ['cliente','marca','modelo','serie','capacidad','id_equipo'];
        foreach ($campos as $campo) {
            if (array_key_exists($campo, $payload)) {
                $valor = $payload[$campo];
                if (is_string($valor)) {
                    if ($campo === 'direccion')            $valor = formatoDireccion($valor);
                    elseif (in_array($campo, $mayus, true)) $valor = textoEstandar($valor);
                }
                $sets[]  = "`{$campo}` = ?";
                $params[] = $valor === '' ? null : $valor;
                registrarHistorial($this->pdo, $usuario, $id, $campo, $row[$campo] ?? null, $valor);
            }
        }

        // Fecha de inspección: el frontend envía 'fecha' en dd/mm/aaaa (o aaaa-mm-dd)
        if (array_key_exists('fecha', $payload) && trim((string)$payload['fecha']) !== '') {
            $fechaRaw = trim((string)$payload['fecha']);
            $fechaDb  = null;
            if (preg_match('/^(\d{2})\/(\d{2})\/(\d{4})$/', $fechaRaw, $m)) {
                $fechaDb = "{$m[3]}-{$m[2]}-{$m[1]}";
            } elseif (preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaRaw)) {
                $fechaDb = $fechaRaw;
            }
            if ($fechaDb === null) {
                return ['status' => 'error', 'message' => 'Formato de fecha inválido. Usa dd/mm/aaaa.'];
            }
            $sets[]   = '`fecha_inspeccion` = ?';
            $params[] = $fechaDb;
            registrarHistorial($this->pdo, $usuario, $id, 'fecha_inspeccion', $row['fecha_inspeccion'] ?? null, $fechaDb);
        }

        /* Hora de inicio de la inspección: la columna F del informe de la ema.
           Se guarda en columna propia porque marca_temporal es el sello de
           cuándo se guardó el registro y además ordena los listados: corregirla
           ahí movería el registro de lugar en todas las pantallas y falsearía
           el sello. Una cadena vacía borra la corrección y devuelve el
           comportamiento de antes, que es usar la marca. */
        if (array_key_exists('hora', $payload) && columnaExiste($this->pdo, 'equipos', 'hora_inspeccion')) {
            $horaRaw = trim((string)$payload['hora']);
            $horaDb  = null;
            if ($horaRaw !== '') {
                if (!preg_match('/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/', $horaRaw, $m)) {
                    return ['status' => 'error',
                        'message' => 'Hora inválida. Usa el formato de 24 horas, hh:mm '
                                   . '(por ejemplo 08:30 o 14:05).'];
                }
                $horaDb = $m[1] . ':' . $m[2] . ':00';
            }
            $sets[]   = '`hora_inspeccion` = ?';
            $params[] = $horaDb;
            registrarHistorial($this->pdo, $usuario, $id, 'hora_inspeccion',
                               $row['hora_inspeccion'] ?? null, $horaDb);
        }

        // QR manual
        if (!empty($payload['qr_codigo'])) {
            $sets[]  = '`qr_codigo` = ?';
            $params[] = $payload['qr_codigo'];
            registrarHistorial($this->pdo, $usuario, $id, 'qr_codigo', $row['qr_codigo'] ?? null, $payload['qr_codigo']);
        }

        // Prueba de carga: se guardan TODOS los campos que capture cada
        // plantilla (no solo grúa). Ángulo/altura se recalculan solos cuando
        // hay radio y pluma. Los campos de captura única (CML, etc.) llegan en
        // '__header'. Los campos calculados que reporta el cliente se ignoran
        // (se recalculan aquí) para no confiar en valores manipulables.
        if (!empty($payload['prueba_carga_updates']) && is_array($payload['prueba_carga_updates'])) {
            $updates = $payload['prueba_carga_updates'];
            if (!empty($updates['plantilla'])) {
                $pc = !empty($row['prueba_carga'])
                    ? (json_decode($row['prueba_carga'], true) ?? [])
                    : [];
                $pc['plantilla'] = $updates['plantilla'];

                // Campos de captura única (no por fila): CML, tipo de plataforma, etc.
                if (!empty($updates['__header']) && is_array($updates['__header'])) {
                    foreach ($updates['__header'] as $hk => $hv) {
                        if ($hk === '' ) continue;
                        $pc[$hk] = is_scalar($hv) ? (string)$hv : $hv;
                    }
                }

                // Grúa torre: la altura bajo gancho se MIDE en cada prueba y el
                // ángulo, si lo hay (abatible), se lee del indicador. Aquí se
                // recalculaban con el triángulo de grúa móvil y pisaban lo
                // capturado: una flat-top con pluma de 50 m y carro a 32.6 m
                // quedaba con 37.91 m y 49.3°, y a 50 m de radio con altura 0.
                $esTorre    = str_starts_with((string)$pc['plantilla'], 'dictamen_grua_torre');
                $esAbatible = $pc['plantilla'] === 'dictamen_grua_torre_abatible.html';
                foreach ($updates as $rowKey => $fields) {
                    if ($rowKey === 'plantilla' || $rowKey === '__header' || !is_array($fields)) continue;
                    // Limpieza de las filas que dejó el analizador anterior: una
                    // clave que es sólo el prefijo de otra —princ frente a
                    // princ_sin— no es una prueba, es un resto.
                    foreach (array_keys($pc) as $previa) {
                        if (is_array($pc[$previa]) && $previa !== $rowKey
                            && str_starts_with($rowKey, $previa . '_')) {
                            unset($pc[$previa]);
                        }
                    }
                    if (!isset($pc[$rowKey]) || !is_array($pc[$rowKey])) $pc[$rowKey] = [];

                    // Guardar todos los campos enviados
                    foreach ($fields as $f => $v) {
                        if ($f === 'angulo' || $f === 'altura') continue; // se recalculan abajo
                        $pc[$rowKey][$f] = is_scalar($v) ? (string)$v : $v;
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
                            if (array_key_exists($f, $fields)) {
                                $pc[$rowKey][$f] = is_scalar($fields[$f]) ? (string)$fields[$f] : $fields[$f];
                            }
                        }
                    }
                }

                $pcJson = json_encode($pc, JSON_UNESCAPED_UNICODE);
                $sets[]   = '`prueba_carga` = ?';
                $params[]  = $pcJson;
                registrarHistorial($this->pdo, $usuario, $id, 'prueba_carga', $row['prueba_carga'] ?? null, $pcJson);
            }
        }

        // Prueba hidrostática: Calidad la corrige completa; se normaliza igual
        // que la del inspector (factor, caída y resultado se recalculan).
        if (isset($payload['prueba_hidrostatica']) && is_array($payload['prueba_hidrostatica'])) {
            try { $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_hidrostatica JSON NULL"); }
            catch (\Throwable $e) { /* ya existe */ }
            $ph     = PruebaHidrostatica::normalizar($payload['prueba_hidrostatica']);
            $phJson = $ph ? json_encode($ph, JSON_UNESCAPED_UNICODE) : null;
            $antes  = $row['prueba_hidrostatica'] ?? null;
            if (json_encode(PruebaHidrostatica::leer($antes)) !== json_encode($ph)) {
                $sets[]   = '`prueba_hidrostatica` = ?';
                $params[] = $phJson;
                registrarHistorial($this->pdo, $usuario, $id, 'prueba_hidrostatica', $antes, $phJson);
            }
        }

        if (empty($sets)) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $params[] = $id;
        $this->pdo->prepare("UPDATE equipos SET " . implode(', ', $sets) . " WHERE id = ?")->execute($params);

        return ['status' => 'success', 'message' => 'Datos actualizados correctamente.'];
    }

    // ── Rechazar inspección ────────────────────────────────
    public function rechazarCalidad(array $payload, string $usuario): array {
        $id     = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        $motivo = trim($payload['motivo'] ?? '');

        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $row = $this->obtenerEquipo($id);
        if (!$row) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        $this->pdo->prepare(
            "UPDATE equipos SET estado = 'NO CONFORME', motivo = ? WHERE id = ?"
        )->execute([$motivo ?: null, $id]);

        registrarHistorial($this->pdo, $usuario, $id, 'estado', $row['estado'], 'NO CONFORME');

        return ['status' => 'success', 'message' => 'Inspección rechazada.'];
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
        if (str_starts_with($plantilla, 'dictamen_grua_torre')) {
            $con = $pc['con'] ?? [];
            if (is_array($con) && $con && trim((string)($con['altura'] ?? '')) === '') {
                $h[] = 'Grúa torre sin la altura bajo gancho medida en la prueba con carga.';
            }
            if ($plantilla === 'dictamen_grua_torre_abatible.html' && is_array($con) && $con
                && trim((string)($con['angulo'] ?? '')) === '') {
                $h[] = 'Pluma abatible sin el ángulo de pluma leído del indicador en la prueba con carga.';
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
        $plantillaTipo = '';
        try {
            $pt = $this->pdo->prepare("SELECT plantilla_dict_html FROM maquinaria_tipos WHERE nombre = ? LIMIT 1");
            $pt->execute([(string)($row['maquinaria'] ?? '')]);
            $plantillaTipo = (string)($pt->fetchColumn() ?: '');
        } catch (\Throwable $e) { /* sin catálogo */ }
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
     * Agrega fotos a la evidencia de un equipo desde Calidad.
     *
     * Se AGREGA, nunca se reemplaza. Las fotos del inspector son la evidencia
     * de lo que se vio en campo el día de la inspección; lo que Calidad suma
     * —un detalle que faltaba, la placa de datos que salió borrosa— se pone al
     * lado, no encima.
     *
     * Por eso también van con su propio prefijo: en un expediente acreditado
     * importa poder distinguir quién aportó cada imagen. Y ese prefijo empieza
     * con "z" a propósito: el dictamen toma las primeras nueve fotos en orden
     * alfabético, así que las de Calidad se ordenan al final y no desplazan a
     * las del inspector.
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

        $lote = array_slice($lote, 0, self::EV_MAX_ARCHIVOS);

        // ── Carpeta destino ───────────────────────────────────
        // Si el equipo ya tiene una carpeta nuestra, se usa esa. Si su
        // evidencia apunta a otro lado —una liga externa de las viejas— no se
        // toca: se crea la carpeta local y a partir de ahí vive aquí.
        $baseDir = rtrim(UPLOAD_DIR, '/') . '/evidencias/';
        $carpeta = '';
        $urlPrev = trim((string)($eq['evidencia_url'] ?? ''));
        if ($urlPrev !== '') {
            $rel = trim((string)parse_url($urlPrev, PHP_URL_PATH), '/');
            $rel = basename($rel);
            if ($rel !== '' && strpos($rel, '..') === false && is_dir($baseDir . $rel)) {
                $carpeta = $rel;
            }
        }
        if ($carpeta === '') {
            // El folio de control identifica al equipo mejor que su id interno.
            $base = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($eq['control'] ?? '')) ?: ('eq' . $id);
            $carpeta = $base;
        }
        $destino = $baseDir . $carpeta . '/';
        if (!is_dir($destino) && !@mkdir($destino, 0755, true)) {
            error_log('[Calidad] evidencia: no se pudo crear ' . $destino);
            return ['status' => 'error', 'message' => 'No se pudo crear la carpeta de evidencia.'];
        }

        $guardadas = 0;
        $rechazos  = [];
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

            $salida = $destino . 'z_calidad_' . $sello . '_' . ($n + 1) . '.jpg';
            // Se comprime como el resto de las imágenes del sistema: una foto de
            // celular pesa varios MB y en el dictamen se ve igual.
            $final = comprimirImagen($tmp, $salida, 1600, 1600, 78);
            if ($final === false) {
                if (!@move_uploaded_file($tmp, $salida)) { $rechazos[] = "$nombre: no se pudo guardar"; continue; }
            }
            $guardadas++;
        }

        if ($guardadas === 0) {
            return ['status' => 'error',
                'message' => 'No se guardó ninguna foto.' . ($rechazos ? ' ' . implode('; ', $rechazos) . '.' : '')];
        }

        // Si el equipo no tenía carpeta propia, ahora la tiene.
        $urlCarpeta = rtrim(UPLOAD_URL, '/') . '/evidencias/' . $carpeta;
        if ($urlPrev === '' || $urlPrev !== $urlCarpeta) {
            $this->pdo->prepare("UPDATE equipos SET evidencia_url = ? WHERE id = ?")
                      ->execute([$urlCarpeta, $id]);
            registrarHistorial($this->pdo, $usuario, $id, 'evidencia_url', $urlPrev ?: null, $urlCarpeta);
        }
        error_log("[Calidad] $usuario agregó $guardadas foto(s) de evidencia al equipo $id");

        $msg = $guardadas . ' foto(s) agregadas a la evidencia.';
        if ($rechazos) $msg .= ' No se pudieron subir: ' . implode('; ', $rechazos) . '.';

        return ['status' => 'success', 'message' => $msg,
                'guardadas' => $guardadas, 'evidencia_url' => $urlCarpeta];
    }

    // ── Listar info de códigos QR ──────────────────────────
    public function listarQrInfo(string $filtro = 'todos'): array {
        $this->ensureQrTable();

        $total      = (int) $this->pdo->query("SELECT COUNT(*) FROM qr_codigos")->fetchColumn();
        $usados     = (int) $this->pdo->query("SELECT COUNT(*) FROM qr_codigos WHERE usado = 1")->fetchColumn();
        $disponibles = $total - $usados;
        $ultimo     = $this->pdo->query("SELECT MAX(CAST(identificador AS UNSIGNED)) FROM qr_codigos")->fetchColumn();

        $where = match($filtro) {
            'disponibles' => 'WHERE usado = 0',
            'usados'      => 'WHERE usado = 1',
            default       => '',
        };
        $codigos = $this->pdo->query(
            "SELECT identificador, usado FROM qr_codigos {$where}
             ORDER BY CAST(identificador AS UNSIGNED) DESC LIMIT 200"
        )->fetchAll();

        return [
            'status'      => 'success',
            'total'       => $total,
            'usados'      => $usados,
            'disponibles' => $disponibles,
            'ultimo'      => $ultimo ?: null,
            'codigos'     => $codigos,
            // Una placa puesta en dos registros no se anuncia sola: cada uno se
            // ve bien por su lado y el choque sólo sale cuando alguien escanea.
            'duplicados'  => qrDuplicados($this->pdo),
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

        try {
            if (!empty($equipo['qr_codigo'])) {
                $this->pdo->prepare(
                    "UPDATE qr_codigos SET usado = 0, equipo_id = NULL WHERE identificador = ?"
                )->execute([$equipo['qr_codigo']]);
            }
            // inspeccion_checklist tiene ON DELETE CASCADE → se borra automáticamente
            // historial_general tiene ON DELETE SET NULL → no bloquea el DELETE
            $this->pdo->prepare("DELETE FROM equipos WHERE id = ?")->execute([$id]);

            if (function_exists('registrarEliminacion')) {
                registrarEliminacion(
                    $this->pdo, $usuario ?: 'sistema', "equipo#$id",
                    'Equipo ' . ($equipo['control'] ?: 's/folio') . ' — ' . $equipo['cliente']
                        . ' — ' . trim(($equipo['maquinaria'] ?? '') . ' ' . ($equipo['serie'] ?? ''))
                        . ' — estado ' . ($equipo['estado'] ?: 'PENDIENTE'),
                    $motivo
                );
            }

            return [
                'status'    => 'success',
                'publicado' => $publicado,
                'message'   => 'Registro eliminado.' . ($publicado ? ' Ya no aparece en el portal del cliente.' : ''),
            ];
        } catch (\Throwable $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        }
    }
}
