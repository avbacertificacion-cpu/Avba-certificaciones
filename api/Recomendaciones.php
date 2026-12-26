<?php
/**
 * AVBA Certificaciones — Recomendaciones del inspector
 *
 * Lo que el inspector ve en campo y vale la pena decir, pero NO pertenece al
 * alcance de lo que se certifica: el extintor vencido junto al equipo, la
 * bitácora que no estaba en la cabina, el cable que hoy cumple pero conviene
 * cambiar antes del año. Meterlo en el dictamen sería incorrecto —no es una no
 * conformidad contra la norma evaluada— y decirlo de palabra en la obra se
 * pierde. Va aquí, con seguimiento.
 *
 * QUIÉN ESCRIBE. El inspector, y nadie más. Calidad, Certificaciones y Admin
 * pueden ajustar la REDACCIÓN —precisar un término, corregir una palabra— pero
 * no el sentido. Por eso el texto original se guarda aparte y no se toca nunca:
 * si alguien cambia el fondo del mensaje, se nota al compararlos.
 *
 * CUÁNDO LA VE EL CLIENTE. Cuando se cumplen DOS cosas: que Calidad la haya
 * aprobado y que Certificaciones haya publicado la documentación del equipo.
 * Esa segunda condición no se guarda aquí: se consulta del equipo. Si fuera una
 * bandera propia habría que acordarse de encenderla en los cuatro caminos que
 * publican un equipo, y el día que se agregue un quinto alguien se olvidaría y
 * la recomendación llegaría antes que el dictamen. Derivándola es imposible.
 */
class Recomendaciones {
    private PDO $pdo;

    /** Las pone el inspector, que es quien estuvo ahí. */
    public const PRIORIDADES = ['alta', 'media', 'sugerencia'];

    /**
     * BORRADOR   — escrita por el inspector, Calidad no la ha revisado.
     * APROBADA   — Calidad la revisó. Visible en cuanto se publique el equipo.
     * ENTERADO   — el cliente acusó recibo; aún no la atiende.
     * ATENDIDA   — el cliente dice haberla resuelto y subió evidencia.
     * CERRADA    — AVBA revisó la evidencia y la dio por buena.
     * DESCARTADA — Calidad decidió que no sale. El cliente nunca la ve.
     */
    public const ESTADOS = ['BORRADOR','APROBADA','ENTERADO','ATENDIDA','CERRADA','DESCARTADA'];

    /** Estados en los que el cliente puede verla, si su registro está publicado. */
    private const VISIBLES = ['APROBADA','ENTERADO','ATENDIDA','CERRADA'];

    /**
     * De dónde cuelga cada recomendación y cuándo su registro está publicado.
     *
     * Las condiciones van calificadas con `t.` a propósito: se usan dentro de
     * un JOIN contra `recomendaciones`, que tiene su propia columna `estado`,
     * y sin calificar la consulta es ambigua y MySQL la rechaza entera.
     *
     * La condición de publicación de cada módulo se escribe UNA vez, aquí, y
     * es la misma que usa el portal para decidir si enseña ese registro. Así
     * una recomendación no puede adelantarse a su documentación en ninguno de
     * los cuatro, y añadir un quinto módulo es añadir un renglón.
     *
     * 'desc' arma la descripción que va en la hoja en PDF, que es distinta en
     * cada uno: un equipo se nombra por su maquinaria y su serie, una sesión
     * de accesorios por cuántas piezas ampara.
     */
    private const ORIGENES = [
        'equipo' => [
            'tabla'  => 'equipos',
            'pub'    => "(t.publicado = 1 OR t.estado = 'ENVIADO')",
            'fecha'  => 'fecha_inspeccion',
            'desc'   => "CONCAT(COALESCE(t.maquinaria,''), CASE WHEN t.serie IS NULL OR t.serie='' THEN '' ELSE CONCAT(' · S/N ', t.serie) END)",
            'rotulo' => 'Equipo',
        ],
        'accesorio' => [
            'tabla'  => 'accesorios_sesiones',
            'pub'    => "(t.publicado = 1 OR t.estatus = 'EMITIDO')",
            'fecha'  => 'fecha',
            'desc'   => "'Accesorios de izaje'",
            'rotulo' => 'Sesión de accesorios',
        ],
        'arnes' => [
            'tabla'  => 'arneses_sesiones',
            'pub'    => "(t.publicado = 1 OR t.estatus = 'EMITIDO')",
            'fecha'  => 'fecha',
            'desc'   => "'Arneses y líneas de vida'",
            'rotulo' => 'Sesión de arneses',
        ],
        'pnd' => [
            'tabla'  => 'pnd_inspecciones',
            'pub'    => "(t.publicado = 1 OR t.estado = 'APROBADO')",
            'fecha'  => 'fecha_inspeccion',
            'desc'   => "CONCAT(COALESCE(t.componente,''), CASE WHEN t.identificacion IS NULL OR t.identificacion='' THEN '' ELSE CONCAT(' · ', t.identificacion) END)",
            'rotulo' => 'Ensayo no destructivo',
        ],
    ];

    public static function origenValido(string $o): bool {
        return isset(self::ORIGENES[$o]);
    }

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->migrate();
    }

    private function migrate(): void {
        $tablas = [
            "CREATE TABLE IF NOT EXISTS recomendaciones (
               id             INT AUTO_INCREMENT PRIMARY KEY,
               origen         VARCHAR(20)  NOT NULL DEFAULT 'equipo',
               origen_id      INT          NOT NULL,
               texto          TEXT         NOT NULL,
               texto_original TEXT         NOT NULL,
               prioridad      VARCHAR(12)  NOT NULL DEFAULT 'media',
               foto_url       VARCHAR(500) NULL,
               estado         VARCHAR(20)  NOT NULL DEFAULT 'BORRADOR',
               creada_por     VARCHAR(120) NOT NULL,
               capturada_por  VARCHAR(40)  NULL,
               aprobada_por   VARCHAR(120) NULL,
               aprobada_at    DATETIME     NULL,
               cerrada_por    VARCHAR(120) NULL,
               cerrada_at     DATETIME     NULL,
               orden          INT          NOT NULL DEFAULT 0,
               created_at     TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
               INDEX idx_origen (origen, origen_id),
               INDEX idx_estado (estado)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

            // El hilo: el acuse del cliente, su reporte de atención y lo que
            // AVBA conteste. Es una tabla y no tres columnas porque el cliente
            // puede acusar primero y atender después, y lo primero no se pisa.
            "CREATE TABLE IF NOT EXISTS recomendaciones_respuesta (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               recomendacion_id INT         NOT NULL,
               tipo            VARCHAR(20)  NOT NULL,
               comentario      TEXT         NULL,
               usuario         VARCHAR(160) NOT NULL,
               es_cliente      TINYINT(1)   NOT NULL DEFAULT 0,
               created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
               INDEX idx_rec (recomendacion_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

            "CREATE TABLE IF NOT EXISTS recomendaciones_evidencia (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               recomendacion_id INT         NOT NULL,
               respuesta_id    INT          NULL,
               url             VARCHAR(500) NOT NULL,
               nombre          VARCHAR(200) NULL,
               subida_por      VARCHAR(160) NULL,
               created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
               INDEX idx_rec (recomendacion_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

            // Quién cambió qué. Tres roles pueden editar lo que escribió el
            // inspector: sin esto, su redacción se podría alterar sin rastro, y
            // en una unidad acreditada eso no se sostiene.
            "CREATE TABLE IF NOT EXISTS recomendaciones_historial (
               id              INT AUTO_INCREMENT PRIMARY KEY,
               recomendacion_id INT         NOT NULL,
               usuario         VARCHAR(160) NOT NULL,
               campo           VARCHAR(40)  NOT NULL,
               valor_anterior  TEXT         NULL,
               valor_nuevo     TEXT         NULL,
               created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
               INDEX idx_rec (recomendacion_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        ];
        foreach ($tablas as $sql) {
            try { $this->pdo->exec($sql); }
            catch (\Throwable $e) { error_log('[Recomendaciones] migrate: ' . $e->getMessage()); }
        }
        // Llegó después: las tablas pueden existir ya sin ella.
        try {
            if (!columnaExiste($this->pdo, 'recomendaciones', 'capturada_por')) {
                $this->pdo->exec("ALTER TABLE recomendaciones ADD COLUMN capturada_por VARCHAR(40) NULL");
            }
        } catch (\Throwable $e) {
            error_log('[Recomendaciones] columna capturada_por: ' . $e->getMessage());
        }
    }

    private function anotar(int $recId, string $usuario, string $campo, ?string $antes, ?string $despues): void {
        try {
            $this->pdo->prepare(
                "INSERT INTO recomendaciones_historial
                   (recomendacion_id, usuario, campo, valor_anterior, valor_nuevo)
                 VALUES (?,?,?,?,?)"
            )->execute([$recId, $usuario, $campo, $antes, $despues]);
        } catch (\Throwable $e) {
            error_log('[Recomendaciones] historial: ' . $e->getMessage());
        }
    }

    private static function limpiarPrioridad(?string $p): string {
        $p = strtolower(trim((string)$p));
        return in_array($p, self::PRIORIDADES, true) ? $p : 'media';
    }

    // ── Alta: sólo el inspector ───────────────────────────

    /**
     * Guarda las recomendaciones que vienen con una inspección recién
     * capturada. Lo que no traiga texto se ignora en silencio: el formulario
     * deja renglones vacíos y eso no es un error que deba frenar el guardado
     * de la inspección entera.
     */
    public function guardarDeInspeccion(int $registroId, array $lista, string $usuario,
                                        string $origen = 'equipo'): int {
        if (!$registroId || !$lista || !self::origenValido($origen)) return 0;
        $n = 0;
        foreach (array_values($lista) as $i => $r) {
            $texto = trim((string)($r['texto'] ?? ''));
            if ($texto === '') continue;
            try {
                $this->crear($origen, $registroId, $texto,
                             self::limpiarPrioridad($r['prioridad'] ?? ''), $usuario, $i);
                $n++;
            } catch (\Throwable $e) {
                // Una recomendación que falle no puede tirar la inspección.
                error_log('[Recomendaciones] alta desde inspección: ' . $e->getMessage());
            }
        }
        return $n;
    }

    /**
     * @param string $capturadaPor Rol de quien la teclea, cuando no es el
     *        inspector. Una inspección vieja —o una que se hizo antes de que
     *        existiera este apartado— no tiene forma de recibir la
     *        recomendación por el camino normal, así que Calidad puede
     *        capturarla; pero el documento tiene que decir quién la escribió,
     *        porque no es lo mismo que la dicte quien estuvo en el equipo.
     */
    public function crear(string $origen, int $origenId, string $texto, string $prioridad,
                          string $usuario, int $orden = 0, string $capturadaPor = ''): array {
        $texto = trim($texto);
        if ($texto === '')  return ['status' => 'error', 'message' => 'Escribe la recomendación.'];
        if (!$origenId)     return ['status' => 'error', 'message' => 'Falta el registro al que pertenece.'];
        if (!self::origenValido($origen))
            return ['status' => 'error', 'message' => 'Origen no válido.'];

        $this->pdo->prepare(
            "INSERT INTO recomendaciones
               (origen, origen_id, texto, texto_original, prioridad, creada_por, capturada_por, orden)
             VALUES (?,?,?,?,?,?,?,?)"
        )->execute([$origen, $origenId, $texto, $texto, self::limpiarPrioridad($prioridad),
                    $usuario, $capturadaPor ?: null, $orden]);

        $id = (int)$this->pdo->lastInsertId();
        $this->anotar($id, $usuario, 'alta', null,
                      $texto . ($capturadaPor ? "\n[capturada desde $capturadaPor]" : ''));
        return ['status' => 'success', 'id' => $id];
    }

    /**
     * Borra una recomendación que todavía nadie revisó.
     *
     * Sólo en borrador y sólo quien la escribió: una vez aprobada ya forma
     * parte de lo que se le dijo al cliente, y entonces se descarta —que deja
     * rastro— en lugar de desaparecer.
     */
    public function eliminar(int $id, string $usuario, bool $esAdmin = false): array {
        $r = $this->obtener($id);
        if (!$r) return ['status' => 'error', 'message' => 'Recomendación no encontrada.'];
        if ($r['estado'] !== 'BORRADOR')
            return ['status' => 'error', 'message' =>
                'Ya fue revisada: descártala desde Calidad en vez de borrarla.'];
        if (!$esAdmin && $r['creada_por'] !== $usuario)
            return ['status' => 'error', 'message' => 'Sólo quien la escribió puede borrarla.'];

        $this->pdo->prepare("DELETE FROM recomendaciones_historial WHERE recomendacion_id = ?")->execute([$id]);
        $this->pdo->prepare("DELETE FROM recomendaciones WHERE id = ?")->execute([$id]);
        return ['status' => 'success', 'message' => 'Recomendación eliminada.'];
    }

    public function obtener(int $id): ?array {
        $st = $this->pdo->prepare("SELECT * FROM recomendaciones WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    // ── Revisión: Calidad, Certificaciones, Admin ─────────

    /**
     * Ajusta la redacción. El texto original NO se toca: Calidad precisa un
     * término o corrige una palabra, pero el sentido es el del inspector, y
     * para poder comprobarlo hay que conservar lo que escribió.
     */
    public function editar(int $id, array $campos, string $usuario): array {
        $r = $this->obtener($id);
        if (!$r) return ['status' => 'error', 'message' => 'Recomendación no encontrada.'];
        if ($r['estado'] === 'DESCARTADA')
            return ['status' => 'error', 'message' => 'Esta recomendación fue descartada.'];

        $sets    = [];
        $vals    = [];
        $cambios = [];   // [campo, antes, después]: se anotan después de guardar

        if (array_key_exists('texto', $campos)) {
            if (!is_scalar($campos['texto'])) return ['status' => 'error', 'message' => 'El texto no es válido.'];
            $nuevo = trim((string)$campos['texto']);
            if ($nuevo === '') return ['status' => 'error', 'message' => 'El texto no puede quedar vacío.'];
            if ($nuevo !== $r['texto']) {
                $sets[] = 'texto = ?'; $vals[] = $nuevo;
                $cambios[] = ['texto', $r['texto'], $nuevo];
            }
        }
        if (array_key_exists('prioridad', $campos)) {
            $nueva = self::limpiarPrioridad(is_scalar($campos['prioridad']) ? (string)$campos['prioridad'] : null);
            if ($nueva !== $r['prioridad']) {
                $sets[] = 'prioridad = ?'; $vals[] = $nueva;
                $cambios[] = ['prioridad', $r['prioridad'], $nueva];
            }
        }
        if (!$sets) return ['status' => 'success', 'message' => 'Sin cambios.', 'id' => $id];

        // Sólo si no la descartaron entretanto (ver cambiarEstado): corregir el
        // texto de una descartada no tiene a quién llegarle.
        $vals[] = $id;
        $up = $this->pdo->prepare("UPDATE recomendaciones SET " . implode(', ', $sets) . " WHERE id = ? AND estado <> 'DESCARTADA'");
        $up->execute($vals);
        if ($up->rowCount() !== 1) {
            // Cero renglones: o la descartaron entretanto, o alguien acababa de
            // guardar exactamente lo mismo (MySQL no cuenta los renglones que
            // quedan igual). Sólo lo primero es un error.
            $ahora = $this->obtener($id);
            if (!$ahora || $ahora['estado'] === 'DESCARTADA')
                return ['status' => 'error', 'message' => 'Esta recomendación fue descartada.'];
            return ['status' => 'success', 'message' => 'Sin cambios.', 'id' => $id];
        }
        // El historial, ya con el cambio hecho: antes se anotaba antes de
        // guardar y, si el guardado fallaba, quedaba un cambio que no ocurrió.
        foreach ($cambios as [$campo, $antes, $despues]) $this->anotar($id, $usuario, $campo, $antes, $despues);
        return ['status' => 'success', 'id' => $id, 'message' => 'Recomendación actualizada.'];
    }

    public function aprobar(int $id, string $usuario): array {
        $r = $this->obtener($id);
        if (!$r) return ['status' => 'error', 'message' => 'Recomendación no encontrada.'];
        if (in_array($r['estado'], self::VISIBLES, true))
            return ['status' => 'success', 'id' => $id, 'message' => 'Ya estaba aprobada.'];
        // Una descartada no se revive aprobándola: editar ya la rechaza, y por
        // aquí se publicaba al cliente lo que otro revisor decidió no mandarle.
        if ($r['estado'] === 'DESCARTADA')
            return ['status' => 'error', 'message' => self::porQueNo('aprobar', 'DESCARTADA')];

        // Sólo si sigue como se leyó: si otro revisor la acaba de descartar,
        // no se aprueba encima de esa decisión.
        if (!$this->cambiarEstado($id, $r['estado'],
                "estado='APROBADA', aprobada_por=?, aprobada_at=NOW()", [$usuario]))
            return ['status' => 'error', 'message' => self::OTRO_REVISOR];
        $this->anotar($id, $usuario, 'estado', $r['estado'], 'APROBADA');

        // No se avisa a nadie aquí: la recomendación viaja con la
        // documentación, y la documentación la publica Certificaciones.
        return ['status' => 'success', 'id' => $id,
                'message' => 'Aprobada. Llegará al cliente cuando Certificaciones publique la documentación.'];
    }

    public function descartar(int $id, string $usuario, string $motivo = ''): array {
        $r = $this->obtener($id);
        if (!$r) return ['status' => 'error', 'message' => 'Recomendación no encontrada.'];
        // Descartar dos veces no es un cambio: no se anota otra vez.
        if ($r['estado'] === 'DESCARTADA')
            return ['status' => 'success', 'id' => $id, 'message' => 'Ya estaba descartada.'];
        if (!$this->cambiarEstado($id, $r['estado'], "estado='DESCARTADA'"))
            return ['status' => 'error', 'message' => self::OTRO_REVISOR];
        $this->anotar($id, $usuario, 'estado', $r['estado'], 'DESCARTADA' . ($motivo ? ': ' . $motivo : ''));
        return ['status' => 'success', 'id' => $id, 'message' => 'Recomendación descartada. El cliente no la verá.'];
    }

    // ── Consulta ──────────────────────────────────────────

    /** Todas las de un equipo, para las pantallas de AVBA. */
    public function listar(string $origen, int $origenId, bool $incluirDescartadas = true): array {
        $sql = "SELECT * FROM recomendaciones WHERE origen = ? AND origen_id = ?";
        if (!$incluirDescartadas) $sql .= " AND estado <> 'DESCARTADA'";
        $sql .= " ORDER BY FIELD(prioridad,'alta','media','sugerencia'), orden, id";
        $st = $this->pdo->prepare($sql);
        $st->execute([$origen, $origenId]);
        $filas = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        foreach ($filas as &$f) {
            $f['respuestas'] = $this->respuestasDe((int)$f['id']);
            $f['editada']    = trim((string)$f['texto']) !== trim((string)$f['texto_original']);
        }
        return $filas;
    }

    private function respuestasDe(int $recId): array {
        $st = $this->pdo->prepare(
            "SELECT id, tipo, comentario, usuario, es_cliente, created_at
             FROM recomendaciones_respuesta WHERE recomendacion_id = ? ORDER BY id"
        );
        $st->execute([$recId]);
        $resp = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $ev = $this->pdo->prepare(
            "SELECT respuesta_id, url, nombre FROM recomendaciones_evidencia
             WHERE recomendacion_id = ? ORDER BY id"
        );
        $ev->execute([$recId]);
        $porResp = [];
        foreach ($ev->fetchAll(PDO::FETCH_ASSOC) as $e) {
            $porResp[(int)$e['respuesta_id']][] = ['url' => $e['url'], 'nombre' => $e['nombre']];
        }
        foreach ($resp as &$r) $r['evidencias'] = $porResp[(int)$r['id']] ?? [];
        return $resp;
    }

    // ── El cliente ────────────────────────────────────────

    /**
     * Lo que el cliente puede ver, agrupado por equipo.
     *
     * Las DOS condiciones van en el mismo WHERE y no hay forma de saltarse
     * ninguna: la recomendación tiene que estar aprobada Y el equipo publicado.
     * Esto último se lee del equipo, no de una bandera propia, así que vale
     * para los cuatro caminos que publican documentación y para los que se
     * agreguen después.
     */
    public function paraCliente(string $idCliente): array {
        $idCliente = self::normCliente($idCliente);
        if ($idCliente === '') return [];

        $out = [];
        foreach (array_keys(self::ORIGENES) as $origen) {
            foreach ($this->paraClienteDe($origen, $idCliente) as $regId => $recs) {
                $out[$origen][$regId] = $recs;
            }
        }
        return $out;
    }

    private static function normCliente(string $id): string {
        $id = trim($id);
        if ($id === '') return '';
        return ctype_digit($id) ? str_pad($id, 5, '0', STR_PAD_LEFT) : $id;
    }

    /** Las de un módulo. Si su tabla no existe todavía, devuelve vacío. */
    private function paraClienteDe(string $origen, string $idCliente): array {
        $cfg = self::ORIGENES[$origen] ?? null;
        if (!$cfg) return [];

        $marcadores = implode(',', array_fill(0, count(self::VISIBLES), '?'));
        try {
            $st = $this->pdo->prepare(
                "SELECT r.* FROM recomendaciones r
                 JOIN `{$cfg['tabla']}` t ON t.id = r.origen_id
                 WHERE r.origen = ? AND t.control LIKE ? AND {$cfg['pub']}
                   AND r.estado IN ($marcadores)
                 ORDER BY r.origen_id,
                          FIELD(r.prioridad,'alta','media','sugerencia'), r.orden, r.id"
            );
            $st->execute(array_merge([$origen, $idCliente . '-%'], self::VISIBLES));
            $filas = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {
            // Un módulo que todavía no se ha usado no puede tumbar el portal.
            error_log('[Recomendaciones] paraCliente ' . $origen . ': ' . $e->getMessage());
            return [];
        }

        $porReg = [];
        foreach ($filas as $f) {
            $porReg[(int)$f['origen_id']][] = [
                'id'        => (int)$f['id'],
                'texto'     => $f['texto'],
                'prioridad' => $f['prioridad'],
                'estado'    => $f['estado'],
                'foto_url'  => $f['foto_url'] ?? '',
                // Al cliente no se le dice quién la redactó ni si Calidad la
                // ajustó o la capturó: eso es cocina interna.
                'fecha'      => $f['created_at'] ? date('d/m/Y', strtotime($f['created_at'])) : '',
                'respuestas' => $this->respuestasDe((int)$f['id']),
            ];
        }
        return $porReg;
    }

    /**
     * Comprueba que esa recomendación es de un equipo de ese cliente Y que ya
     * está publicada. Sin esto, cualquier cliente podría responder la
     * recomendación de otro con sólo adivinar el id.
     */
    private function esDelCliente(int $id, string $idCliente): ?array {
        $idCliente = self::normCliente($idCliente);
        if ($idCliente === '') return null;

        $r = $this->obtener($id);
        if (!$r) return null;
        $cfg = self::ORIGENES[$r['origen']] ?? null;
        if (!$cfg) return null;

        $marcadores = implode(',', array_fill(0, count(self::VISIBLES), '?'));
        try {
            $st = $this->pdo->prepare(
                "SELECT r.* FROM recomendaciones r
                 JOIN `{$cfg['tabla']}` t ON t.id = r.origen_id
                 WHERE r.id = ? AND r.origen = ? AND t.control LIKE ? AND {$cfg['pub']}
                   AND r.estado IN ($marcadores)"
            );
            $st->execute(array_merge([$id, $r['origen'], $idCliente . '-%'], self::VISIBLES));
            return $st->fetch(PDO::FETCH_ASSOC) ?: null;
        } catch (\Throwable $e) {
            error_log('[Recomendaciones] esDelCliente: ' . $e->getMessage());
            return null;
        }
    }

    /**
     * El cliente acusa recibo o reporta que ya la atendió.
     *
     * Son dos cosas distintas a propósito: "estoy de acuerdo" no es "ya lo
     * hice", y el acuse por sí solo ya vale —deja constancia de que se le dijo
     * y cuándo, aunque el trabajo no se haya hecho todavía.
     *
     * @param string $tipo 'enterado' | 'atendida'
     */
    public function responderCliente(int $id, string $tipo, string $comentario,
                                     array $files, string $idCliente, string $nombre): array {
        $r = $this->esDelCliente($id, $idCliente);
        if (!$r) return ['status' => 'error', 'message' => 'Recomendación no encontrada.'];

        $tipo = $tipo === 'atendida' ? 'atendida' : 'enterado';
        if ($r['estado'] === 'CERRADA')
            return ['status' => 'error', 'message' => 'Esta recomendación ya fue cerrada por AVBA.'];
        if ($tipo === 'enterado' && $r['estado'] !== 'APROBADA')
            return ['status' => 'error', 'message' => 'Ya habías respondido a esta recomendación.'];

        $comentario = mb_substr(trim($comentario), 0, 2000);
        $nombre     = mb_substr(trim($nombre) ?: 'Cliente', 0, 160);

        $this->pdo->prepare(
            "INSERT INTO recomendaciones_respuesta
               (recomendacion_id, tipo, comentario, usuario, es_cliente)
             VALUES (?,?,?,?,1)"
        )->execute([$id, $tipo, $comentario ?: null, $nombre]);
        $respId = (int)$this->pdo->lastInsertId();

        $nFotos = $this->guardarEvidencia($files, $id, $respId, $idCliente, $nombre);

        $nuevo = $tipo === 'atendida' ? 'ATENDIDA' : 'ENTERADO';
        $this->pdo->prepare("UPDATE recomendaciones SET estado = ? WHERE id = ?")->execute([$nuevo, $id]);
        $this->anotar($id, $nombre . ' (cliente)', 'estado', $r['estado'], $nuevo);

        return ['status' => 'success', 'id' => $id, 'estado' => $nuevo, 'evidencias' => $nFotos,
                'message' => $tipo === 'atendida'
                    ? 'Gracias. AVBA revisará la evidencia y cerrará la recomendación.'
                    : 'Acuse registrado.'];
    }

    /** @return int cuántos archivos quedaron guardados */
    private function guardarEvidencia(array $files, int $recId, int $respId,
                                      string $idCliente, string $usuario): int {
        if (empty($files['evidencia']) || empty($files['evidencia']['tmp_name'])) return 0;
        $ev = $files['evidencia'];
        // Un solo archivo llega sin arreglo; se trata igual que varios.
        if (!is_array($ev['tmp_name'])) $ev = array_map(fn($v) => [$v], $ev);

        $dir = rtrim(UPLOAD_DIR, '/') . "/recomendaciones/$recId/";
        if (!is_dir($dir)) @mkdir($dir, 0755, true);

        $nombres = (array)$ev['name'];
        $ins = $this->pdo->prepare(
            "INSERT INTO recomendaciones_evidencia
               (recomendacion_id, respuesta_id, url, nombre, subida_por) VALUES (?,?,?,?,?)"
        );
        $finfo = function_exists('finfo_open') ? finfo_open(FILEINFO_MIME_TYPE) : false;
        $n = 0;
        foreach ($nombres as $i => $orig) {
            if ($n >= 6) break;
            $tmp = $ev['tmp_name'][$i] ?? '';
            if (!$tmp || ($ev['error'][$i] ?? 1) !== 0 || !is_uploaded_file($tmp)) continue;

            $ext = strtolower(pathinfo((string)$orig, PATHINFO_EXTENSION));
            if (!in_array($ext, ['jpg','jpeg','png','webp','pdf'], true)) continue;
            // Lo sube el cliente y se sirve sin sesión: el tipo se decide
            // leyendo el archivo, no por cómo se llama.
            $mime = $finfo ? (string)finfo_file($finfo, $tmp) : '';
            if ($finfo && ($ext === 'pdf' ? $mime !== 'application/pdf'
                                          : !in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true))) continue;

            // El sufijo al azar hace que el nombre no se pueda adivinar.
            $fn   = 'ev_' . $respId . '_' . ($i + 1) . '_' . date('His') . '_' . bin2hex(random_bytes(8));
            $dest = $dir . $fn . ($ext === 'pdf' ? '.pdf' : '.jpg');

            if ($ext === 'pdf') {
                if (!move_uploaded_file($tmp, $dest)) continue;
            } else {
                $real = function_exists('comprimirImagen')
                    ? comprimirImagen($tmp, $dest, 1280, 1280, 72) : null;
                if (!$real && !move_uploaded_file($tmp, $dest)) continue;
                if ($real) $dest = $dir . $real;
            }

            $url = rtrim(UPLOAD_URL, '/') . '/recomendaciones/' . $recId . '/' . basename($dest);
            $ins->execute([$recId, $respId, $url, mb_substr((string)$orig, 0, 200), $usuario]);
            $n++;
        }
        if ($finfo) finfo_close($finfo);
        return $n;
    }

    // ── Cierre: Calidad, Certificaciones, Admin ───────────

    public function cerrar(int $id, string $usuario, string $comentario = ''): array {
        $r = $this->obtener($id);
        if (!$r) return ['status' => 'error', 'message' => 'Recomendación no encontrada.'];
        if ($r['estado'] === 'CERRADA')
            return ['status' => 'success', 'id' => $id, 'message' => 'Ya estaba cerrada.'];
        /* Se cierra lo que el cliente ya contestó. Antes se cerraba desde
           cualquier estado: una en borrador o descartada quedaba visible al
           cliente sin que nadie la aprobara, y desde una pantalla vieja se
           cerraba la que otro revisor acababa de devolverle. */
        if (!in_array($r['estado'], ['ENTERADO', 'ATENDIDA'], true))
            return ['status' => 'error', 'message' => self::porQueNo('cerrar', $r['estado'])];

        if (!$this->cambiarEstado($id, $r['estado'],
                "estado='CERRADA', cerrada_por=?, cerrada_at=NOW()", [$usuario]))
            return ['status' => 'error', 'message' => self::OTRO_REVISOR];
        if (trim($comentario) !== '') $this->respuestaAvba($id, 'avba', $comentario, $usuario);
        $this->anotar($id, $usuario, 'estado', $r['estado'], 'CERRADA');
        return ['status' => 'success', 'id' => $id, 'message' => 'Recomendación cerrada.'];
    }

    /**
     * Devuelve la recomendación al cliente porque la evidencia no alcanzó.
     * El motivo es obligatorio: reabrir sin decir qué falta deja al cliente
     * adivinando, y es la manera más rápida de que deje de contestar.
     */
    public function reabrir(int $id, string $usuario, string $motivo): array {
        $r = $this->obtener($id);
        if (!$r) return ['status' => 'error', 'message' => 'Recomendación no encontrada.'];
        $motivo = trim($motivo);
        if ($motivo === '')
            return ['status' => 'error', 'message' => 'Explica qué falta para poder reabrirla.'];
        // Se devuelve lo que el cliente reportó atendido o lo que ya se cerró.
        // Desde otro estado se publicaba sin aprobar (borrador o descartada).
        if (!in_array($r['estado'], ['ATENDIDA', 'CERRADA'], true))
            return ['status' => 'error', 'message' => self::porQueNo('reabrir', $r['estado'])];

        if (!$this->cambiarEstado($id, $r['estado'],
                "estado='APROBADA', cerrada_por=NULL, cerrada_at=NULL"))
            return ['status' => 'error', 'message' => self::OTRO_REVISOR];
        // El comentario lo ve el cliente: sólo se guarda si sí se le devolvió.
        $this->respuestaAvba($id, 'avba', $motivo, $usuario);
        $this->anotar($id, $usuario, 'estado', $r['estado'], 'APROBADA (reabierta): ' . $motivo);
        return ['status' => 'success', 'id' => $id, 'message' => 'Devuelta al cliente con tu comentario.'];
    }

    private function respuestaAvba(int $id, string $tipo, string $comentario, string $usuario): void {
        $this->pdo->prepare(
            "INSERT INTO recomendaciones_respuesta
               (recomendacion_id, tipo, comentario, usuario, es_cliente) VALUES (?,?,?,?,0)"
        )->execute([$id, $tipo, mb_substr(trim($comentario), 0, 2000), $usuario]);
    }

    private const OTRO_REVISOR =
        'Otra persona la acaba de cambiar y no se aplicó lo tuyo. Recarga para ver cómo quedó.';

    /**
     * Cambia el estado sólo si sigue siendo el que se leyó.
     *
     * Dos revisores con la misma recomendación abierta: el segundo no pisa lo
     * que el primero acaba de decidir. Devuelve false si ya no coincidía.
     */
    private function cambiarEstado(int $id, string $estadoLeido, string $sets, array $vals = []): bool {
        $st = $this->pdo->prepare("UPDATE recomendaciones SET $sets WHERE id = ? AND estado = ?");
        $st->execute(array_merge($vals, [$id, $estadoLeido]));
        return $st->rowCount() === 1;
    }

    /** Por qué no se puede hacer algo en el estado en que está, en palabras de la pantalla. */
    private static function porQueNo(string $accion, string $estado): string {
        $verbo = ['aprobar' => 'aprobar', 'cerrar' => 'cerrar', 'reabrir' => 'devolver al cliente'][$accion] ?? $accion;
        $por = [
            'BORRADOR'   => 'todavía no se aprueba y el cliente no la ha visto',
            'APROBADA'   => 'está con el cliente y todavía no la contesta',
            'ENTERADO'   => 'el cliente dio el acuse pero todavía no la reporta atendida',
            'DESCARTADA' => 'fue descartada',
        ][$estado] ?? ('está en estado ' . $estado);
        return 'No se puede ' . $verbo . ': ' . $por . '. Recarga para ver cómo está.';
    }

    // ── La hoja en PDF ────────────────────────────────────

    /**
     * La hoja de recomendaciones de un equipo.
     *
     * No es el dictamen ni lo sustituye, y el documento lo dice en su propio
     * encabezado: quien lo reciba suelto tiene que poder saber qué es. Incluye
     * el estado y lo que el cliente contestó, así que descargarla en diciembre
     * sirve de constancia de seguimiento, no sólo de lo que se recomendó.
     */
    public function hojaPdf(int $registroId, string $idCliente = '', string $origen = 'equipo'): array {
        if (!self::origenValido($origen))
            return ['status' => 'error', 'message' => 'Origen no válido.'];

        $eq = $this->registroDe($origen, $registroId, $idCliente);
        if (!$eq) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        $recs = array_values(array_filter(
            $this->listar($origen, $registroId, false),
            fn($r) => in_array($r['estado'], self::VISIBLES, true)
        ));
        if (!$recs) return ['status' => 'error', 'message' => 'Este registro no tiene recomendaciones publicadas.'];

        $e = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');
        $rotulo = ['alta' => 'PRIORIDAD ALTA', 'media' => 'PRIORIDAD MEDIA', 'sugerencia' => 'SUGERENCIA'];
        $color  = ['alta' => '#A32D2D', 'media' => '#854F0B', 'sugerencia' => '#185FA5'];
        $estado = ['APROBADA' => 'Sin atender', 'ENTERADO' => 'Enterado, pendiente',
                   'ATENDIDA' => 'Atendida, en revisión', 'CERRADA' => 'Cerrada'];

        $filas = '';
        foreach ($recs as $i => $r) {
            $hilo = '';
            foreach ($r['respuestas'] as $x) {
                $quien = ((int)$x['es_cliente'] === 1 ? 'Cliente' : 'AVBA') . ' · ' . $e($x['usuario']);
                $nEv   = count($x['evidencias'] ?? []);
                $hilo .= '<div style="margin-top:3mm;padding:2.5mm 3mm;background:#f4f7fb;border-radius:2mm">'
                       . '<div style="font-size:7.5pt;font-weight:bold;color:#5a6072">' . $quien . '</div>'
                       . ($x['comentario'] ? '<div style="font-size:9pt">' . $e($x['comentario']) . '</div>' : '')
                       . ($nEv ? '<div style="font-size:7.5pt;color:#9299a8">' . $nEv
                               . ' archivo(s) de evidencia en el portal</div>' : '')
                       . '</div>';
            }
            $filas .= '<div style="border:0.4mm solid #dfe5ef;border-left:1.2mm solid '
                   . ($color[$r['prioridad']] ?? '#185FA5') . ';border-radius:2mm;padding:3.5mm 4mm;margin-bottom:3.5mm">'
                   . '<table width="100%"><tr>'
                   . '<td style="font-size:7.5pt;font-weight:bold;color:' . ($color[$r['prioridad']] ?? '#185FA5') . '">'
                   . ($rotulo[$r['prioridad']] ?? '') . '</td>'
                   . '<td align="right" style="font-size:7.5pt;color:#5a6072">'
                   . ($estado[$r['estado']] ?? '') . '</td></tr></table>'
                   . '<div style="font-size:10pt;line-height:1.5;margin-top:1.5mm">' . $e($r['texto']) . '</div>'
                   . $hilo . '</div>';
        }

        $html = '<html><head><meta charset="utf-8"><style>
            body{font-family:dejavusans;color:#1a1a2e;}
            /* Fondo claro: el logo de AVBA es azul marino y sobre la banda
               oscura se perdía. */
            .hdr{padding:7mm 8mm 4mm;border-bottom:1.5mm solid #0C447C;}
            .hdr h1{font-size:15pt;margin:0;color:#0C447C;}
            .hdr p{font-size:8.5pt;margin:1mm 0 0;color:#5a6072;}
            .cuerpo{padding:6mm 8mm;}
            .aviso{background:#E6F1FB;border:0.3mm solid #bcd9f2;border-radius:2mm;
                   padding:3mm 4mm;font-size:8.5pt;color:#0b3c6b;margin-bottom:5mm;line-height:1.45;}
            .datos{font-size:9pt;color:#5a6072;margin-bottom:5mm;}
          </style></head><body>
          <div class="hdr">
            <table width="100%"><tr>
              <td width="22%"><img src="assets/logos/avba.png" style="width:30mm"></td>
              <td align="right">
                <h1>Recomendaciones del inspector</h1>
                <p>AVBA Inspections, Certifications and Maintenance SAS. de C.V.</p>
              </td>
            </tr></table>
          </div>
          <div class="cuerpo">
            <div class="aviso"><b>Este documento no es un certificado ni un dictamen.</b><br>
              Las recomendaciones que contiene <b>no forman parte del alcance de la
              certificación</b>: son apuntes del inspector durante la visita. El resultado
              del equipo es el que indica su dictamen de inspección.</div>
            <div class="datos">
              <b>' . $e($eq['cliente']) . '</b><br>
              ' . $e(self::ORIGENES[$origen]['rotulo']) . ': ' . $e($eq['descripcion']) . '<br>
              Folio AB.' . $e($eq['control']) . ' · Inspección del ' . $e($eq['fecha_fmt'] ?? '') . '
            </div>' . $filas . '
            <div style="font-size:7.5pt;color:#9299a8;margin-top:4mm">
              Hoja generada el ' . date('d/m/Y') . '. El estado de cada recomendación y su
              evidencia se consultan en el portal del cliente.</div>
          </div></body></html>';

        try {
            $url = $this->aPdf($html, 'AB.' . ($eq['control'] ?: $registroId));
        } catch (\Throwable $ex) {
            return ['status' => 'error', 'message' => 'No se pudo generar la hoja: ' . $ex->getMessage()];
        }
        return ['status' => 'success', 'url' => rtrim(SITE_URL, '/') . '/' . ltrim($url, '/')];
    }

    /** El registro, comprobando que sea del cliente cuando lo pide un cliente. */
    private function registroDe(string $origen, int $registroId, string $idCliente): ?array {
        $cfg = self::ORIGENES[$origen] ?? null;
        if (!$cfg) return null;

        // El alias `t` no es cosmético: las condiciones de publicación vienen
        // calificadas con él porque se comparten con las consultas con JOIN.
        $sql = "SELECT t.id, t.cliente, t.control, {$cfg['desc']} AS descripcion,
                       DATE_FORMAT(t.{$cfg['fecha']},'%d/%m/%Y') AS fecha_fmt
                FROM `{$cfg['tabla']}` t WHERE t.id = ?";
        $par = [$registroId];
        $idCliente = self::normCliente($idCliente);
        if ($idCliente !== '') {
            $sql .= " AND t.control LIKE ? AND {$cfg['pub']}";
            $par[] = $idCliente . '-%';
        }
        try {
            $st = $this->pdo->prepare($sql);
            $st->execute($par);
            return $st->fetch(PDO::FETCH_ASSOC) ?: null;
        } catch (\Throwable $e) {
            error_log('[Recomendaciones] registroDe ' . $origen . ': ' . $e->getMessage());
            return null;
        }
    }

    private function aPdf(string $html, string $folio): string {
        if (!class_exists('\\Mpdf\\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\Mpdf\\Mpdf'))
            throw new \RuntimeException('mPDF no disponible.');

        $dir = UPLOAD_DIR . 'reportes/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);

        $mpdf = new \Mpdf\Mpdf([
            'mode' => 'utf-8', 'format' => 'A4',
            'margin_left' => 0, 'margin_right' => 0,
            'margin_top' => 0, 'margin_bottom' => 10,
            'default_font' => 'dejavusans',
            'tempDir' => sys_get_temp_dir() . '/mpdf',
        ]);
        $mpdf->SetBasePath(__DIR__ . '/../');
        $mpdf->WriteHTML($html);
        // Trae el nombre del cliente y lo que contestó, y la carpeta se sirve
        // sin sesión: con el folio y la hora el nombre se adivinaba.
        $nombre = 'RECOM_AVBA_' . $folio . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        $mpdf->Output($dir . $nombre, 'F');
        return 'uploads/reportes/' . $nombre;
    }

    public function historial(int $id): array {
        $st = $this->pdo->prepare(
            "SELECT usuario, campo, valor_anterior, valor_nuevo, created_at
             FROM recomendaciones_historial WHERE recomendacion_id = ? ORDER BY id"
        );
        $st->execute([$id]);
        return $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }
}
