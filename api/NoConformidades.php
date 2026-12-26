<?php
/**
 * AVBA Certificaciones — Dictamen de no conformidad
 *
 * Cuando un equipo NO pasa la inspección, el cliente se queda sin documento:
 * no hay certificado que emitir y el dictamen de conformidad no aplica. Lo
 * único que recibía era un correo diciendo que no cumplió. Esto le entrega un
 * documento formal con QUÉ se encontró, CON QUÉ FOTO se sustenta y QUÉ hay que
 * corregir.
 *
 * QUIÉN LO EMITE. Calidad, que es quien dictamina la no conformidad. Y sólo
 * eso: Calidad no puede publicar certificados ni dictámenes de conformidad
 * —eso es de Certificaciones—, pero sí lo que ella misma dictamina.
 *
 * NO ES UN CERTIFICADO AL REVÉS. El documento dice que el equipo NO está apto
 * y por qué. Que llegue al portal junto a los equipos certificados obliga a
 * que se distinga a primera vista: un cliente no puede confundir uno con otro.
 */
class NoConformidades {
    private PDO $pdo;

    private const MAX_FOTOS = 4;      // por hallazgo

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->migrate();
    }

    private function migrate(): void {
        $tablas = [
            "CREATE TABLE IF NOT EXISTS no_conformidades (
               id          INT AUTO_INCREMENT PRIMARY KEY,
               equipo_id   INT          NOT NULL,
               codigo      VARCHAR(12)  NOT NULL,
               -- Se dejó de usar: ahora un hallazgo es o no es, sin niveles.
               -- La columna se conserva por si hay registros anteriores.
               gravedad    VARCHAR(20)  NOT NULL DEFAULT 'no_conforme',
               punto       VARCHAR(20)  NULL,
               descripcion TEXT         NOT NULL,
               accion      TEXT         NULL,
               creada_por  VARCHAR(120) NOT NULL,
               created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
               INDEX idx_eq (equipo_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

            "CREATE TABLE IF NOT EXISTS no_conformidades_foto (
               id         INT AUTO_INCREMENT PRIMARY KEY,
               nc_id      INT          NOT NULL,
               url        VARCHAR(500) NOT NULL,
               pie        VARCHAR(200) NULL,
               orden      INT          NOT NULL DEFAULT 0,
               created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
               INDEX idx_nc (nc_id)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        ];
        foreach ($tablas as $sql) {
            try { $this->pdo->exec($sql); }
            catch (\Throwable $e) { error_log('[NoConformidades] migrate: ' . $e->getMessage()); }
        }
        // Dónde queda el PDF y si está publicado. Van en equipos porque es el
        // equipo el que se publica, igual que su certificado y su dictamen.
        foreach ([
            'dictamen_nc_url' => "ALTER TABLE equipos ADD COLUMN dictamen_nc_url VARCHAR(500) NULL",
            'nc_publicado'    => "ALTER TABLE equipos ADD COLUMN nc_publicado TINYINT(1) NOT NULL DEFAULT 0",
            'nc_publicado_at' => "ALTER TABLE equipos ADD COLUMN nc_publicado_at DATETIME NULL",
            // PDF subido a mano que reemplaza al generado. Hay dictámenes que
            // se firman fuera del sistema, o que llevan anexos que aquí no se
            // arman; cuando existe, es el que ve el cliente.
            'dictamen_nc_manual_url' => "ALTER TABLE equipos ADD COLUMN dictamen_nc_manual_url VARCHAR(500) NULL",
        ] as $col => $ddl) {
            try {
                if (!columnaExiste($this->pdo, 'equipos', $col)) $this->pdo->exec($ddl);
            } catch (\Throwable $e) {
                error_log('[NoConformidades] columna ' . $col . ': ' . $e->getMessage());
            }
        }
    }

    /**
     * En bases creadas con la versión anterior, gravedad es VARCHAR(10) con
     * DEFAULT 'mayor' (el CREATE TABLE IF NOT EXISTS de migrate() no altera
     * una tabla que ya existe), y el alta escribe 'no_conforme', de 11: un
     * servidor sin modo estricto lo recorta en silencio a 'no_conform', y uno
     * estricto rechaza el alta con «Data too long». Se ensancha una vez, sólo
     * cuando se va a dar de alta un hallazgo (no en cada petición), y se
     * corrigen los que quedaron recortados. Nadie lee la columna; si algo
     * falla, el alta sigue como antes.
     */
    private function asegurarGravedad(): void {
        try {
            $st = $this->pdo->query(
                "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'no_conformidades' AND COLUMN_NAME = 'gravedad'"
            );
            $largo = $st->fetchColumn();
            if ($largo === false || $largo === null || (int)$largo >= 20) return;
            $this->pdo->exec("ALTER TABLE no_conformidades MODIFY gravedad VARCHAR(20) NOT NULL DEFAULT 'no_conforme'");
            $this->pdo->exec("UPDATE no_conformidades SET gravedad = 'no_conforme' WHERE gravedad = 'no_conform'");
        } catch (\Throwable $e) {
            error_log('[NoConformidades] ensanchar gravedad: ' . $e->getMessage());
        }
    }

    // ── Reglas ────────────────────────────────────────────

    /**
     * Sólo se dictamina la no conformidad de un equipo que está NO CONFORME.
     *
     * Es la regla que mantiene a Calidad dentro de lo suyo: puede publicar lo
     * que ella dictamina, no documentos de un equipo aprobado.
     */
    private function equipoNoConforme(int $id): ?array {
        $st = $this->pdo->prepare(
            "SELECT id, cliente, control, maquinaria, marca, modelo, serie, id_equipo,
                    capacidad, estado, motivo, direccion, inspector, fecha_inspeccion,
                    DATE_FORMAT(fecha_inspeccion,'%d/%m/%Y') AS fecha_fmt
             FROM equipos WHERE id = ?"
        );
        $st->execute([$id]);
        $eq = $st->fetch(PDO::FETCH_ASSOC);
        if (!$eq) return null;
        return $eq['estado'] === 'NO CONFORME' ? $eq : null;
    }

    // ── Hallazgos ─────────────────────────────────────────

    public function listar(int $equipoId): array {
        try {
            $st = $this->pdo->prepare(
                "SELECT * FROM no_conformidades WHERE equipo_id = ? ORDER BY id"
            );
            $st->execute([$equipoId]);
            $filas = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {
            error_log('[NoConformidades] listar: ' . $e->getMessage());
            return ['status' => 'success', 'data' => []];
        }
        foreach ($filas as &$f) $f['fotos'] = $this->fotosDe((int)$f['id']);
        return ['status' => 'success', 'data' => $filas];
    }

    private function fotosDe(int $ncId): array {
        try {
            $st = $this->pdo->prepare(
                "SELECT id, url, pie FROM no_conformidades_foto WHERE nc_id = ? ORDER BY orden, id"
            );
            $st->execute([$ncId]);
            return $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) { return []; }
    }

    /**
     * Agrega un hallazgo, con sus fotos si vienen.
     *
     * La descripción es obligatoria y la acción requerida también: un hallazgo
     * sin decir qué hay que hacer deja al cliente con un problema y sin salida,
     * y es la diferencia entre un documento útil y una queja.
     */
    public function agregar(array $p, array $files, string $usuario): array {
        $equipoId = (int)($p['equipo_id'] ?? 0);
        $eq = $this->equipoNoConforme($equipoId);
        if (!$eq) return ['status' => 'error', 'message' =>
            'El equipo no existe o no está marcado como NO CONFORME. '
          . 'Primero recházalo en Calidad indicando el motivo.'];

        $desc = trim((string)($p['descripcion'] ?? ''));
        if ($desc === '') return ['status' => 'error', 'message' => 'Describe el hallazgo.'];
        $accion = trim((string)($p['accion'] ?? ''));
        if ($accion === '') return ['status' => 'error', 'message' =>
            'Indica qué debe corregirse. Un hallazgo sin acción deja al cliente sin saber qué hacer.'];

        // Antes de la transacción: un ALTER confirma lo pendiente.
        $this->asegurarGravedad();

        /* El código se asigna solo: NC-01, NC-02… Es lo que se cita después,
           así que no puede repetirse. Se contaban las que había y se sumaba
           uno: al borrar NC-02 de tres, la siguiente salía NC-03 otra vez.
           Ahora es el mayor número usado más uno, con el equipo apartado
           mientras se calcula y se guarda: dos altas a la vez se forman. */
        try {
            $this->pdo->beginTransaction();
            $bloq = $this->pdo->prepare("SELECT estado FROM equipos WHERE id = ? FOR UPDATE");
            $bloq->execute([$equipoId]);
            if ($bloq->fetchColumn() !== 'NO CONFORME') {
                $this->pdo->rollBack();
                return ['status' => 'error', 'message' =>
                    'El equipo dejó de estar marcado como NO CONFORME. Recarga la ficha.'];
            }
            $n = $this->pdo->prepare(
                "SELECT COALESCE(MAX(CAST(SUBSTRING(codigo, 4) AS UNSIGNED)), 0)
                   FROM no_conformidades WHERE equipo_id = ? AND codigo LIKE 'NC-%'"
            );
            $n->execute([$equipoId]);
            $codigo = 'NC-' . str_pad((string)((int)$n->fetchColumn() + 1), 2, '0', STR_PAD_LEFT);

            $this->pdo->prepare(
                "INSERT INTO no_conformidades
                   (equipo_id, codigo, gravedad, punto, descripcion, accion, creada_por)
                 VALUES (?,?,?,?,?,?,?)"
            )->execute([
                $equipoId, $codigo, 'no_conforme',
                mb_substr(trim((string)($p['punto'] ?? '')), 0, 20) ?: null,
                $desc, $accion, $usuario,
            ]);
            $ncId = (int)$this->pdo->lastInsertId();
            registrarHistorial($this->pdo, $usuario, $equipoId, 'no_conformidad', null,
                               $codigo . ': ' . mb_substr($desc, 0, 160), 'INSERT');
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log('[NoConformidades] agregar: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo registrar el hallazgo. Intenta de nuevo.'];
        }

        // Las fotos, ya con el hallazgo guardado: son archivos, no van en la transacción.
        $noSubidas = [];
        $nFotos = $this->guardarFotos($files, $ncId, $equipoId, (array)($p['pies'] ?? []), $noSubidas);

        // Las que no se guardaron se nombran con su motivo, como en la
        // evidencia de Calidad: con «registrada con 2 foto(s)» quien eligió 3
        // no sabía cuál faltó ni por qué.
        return ['status' => 'success', 'id' => $ncId, 'codigo' => $codigo, 'fotos' => $nFotos,
                'no_subidas' => $noSubidas,
                'message' => $codigo . ' registrada' . ($nFotos ? " con $nFotos foto(s)." : '.')
                           . ($noSubidas ? ' No se pudieron subir: ' . implode('; ', $noSubidas) . '.' : '')];
    }

    public function editar(int $id, array $p, string $usuario): array {
        $nc = $this->obtener($id);
        if (!$nc) return ['status' => 'error', 'message' => 'Hallazgo no encontrado.'];

        /* Sólo se escribe —y se anota— lo que cambia. Antes se anotaba siempre
           la descripción, aunque se hubiera corregido sólo la acción o el
           punto: el historial decía que cambió lo que no, y no decía lo que sí. */
        $cambios = [];   // campo => [antes, después]
        foreach (['descripcion', 'accion'] as $campo) {
            if (!array_key_exists($campo, $p)) continue;
            if (!is_scalar($p[$campo])) return ['status' => 'error', 'message' => 'Dato no válido.'];
            $v = trim((string)$p[$campo]);
            if ($v === '') return ['status' => 'error', 'message' => 'Ni la descripción ni la acción pueden quedar vacías.'];
            if ($v !== (string)($nc[$campo] ?? '')) $cambios[$campo] = [$nc[$campo], $v];
        }
        if (array_key_exists('punto', $p)) {
            $v = is_scalar($p['punto']) ? (mb_substr(trim((string)$p['punto']), 0, 20) ?: null) : null;
            if ((string)$v !== (string)($nc['punto'] ?? '')) $cambios['punto'] = [$nc['punto'], $v];
        }
        if (!$cambios) return ['status' => 'success', 'message' => 'Sin cambios.'];

        $sets = []; $vals = [];
        foreach ($cambios as $campo => [, $v]) { $sets[] = "$campo = ?"; $vals[] = $v; }
        $vals[] = $id;
        $this->pdo->prepare("UPDATE no_conformidades SET " . implode(', ', $sets) . " WHERE id = ?")->execute($vals);
        // La descripción conserva el nombre de campo de siempre; la acción y el
        // punto llevan el suyo. Cada valor lleva el código para saber de cuál se habla.
        $nombre = ['descripcion' => 'no_conformidad', 'accion' => 'no_conformidad_accion', 'punto' => 'no_conformidad_punto'];
        foreach ($cambios as $campo => [$antes, $despues]) {
            registrarHistorial($this->pdo, $usuario, (int)$nc['equipo_id'], $nombre[$campo],
                               $antes === null ? null : $nc['codigo'] . ': ' . $antes,
                               $despues === null ? null : $nc['codigo'] . ': ' . $despues);
        }
        return ['status' => 'success', 'message' => 'Hallazgo actualizado.'];
    }

    /**
     * Borra un hallazgo y sus fotos.
     *
     * Se permite sólo mientras el dictamen no se haya publicado: una vez que
     * el cliente lo tiene, quitar un hallazgo cambia un documento que ya está
     * en su poder. Entonces se corrige y se reemite, que deja rastro.
     */
    public function eliminar(int $id, string $usuario): array {
        $nc = $this->obtener($id);
        if (!$nc) return ['status' => 'error', 'message' => 'Hallazgo no encontrado.'];

        $pub = $this->pdo->prepare("SELECT nc_publicado FROM equipos WHERE id = ?");
        $pub->execute([(int)$nc['equipo_id']]);
        if ((int)$pub->fetchColumn() === 1)
            return ['status' => 'error', 'message' =>
                'El dictamen ya está publicado. Corrige el hallazgo y vuelve a emitirlo, '
              . 'en vez de borrarlo: el cliente ya tiene el documento anterior.'];

        foreach ($this->fotosDe($id) as $f) $this->borrarArchivo((string)$f['url']);
        $this->pdo->prepare("DELETE FROM no_conformidades_foto WHERE nc_id = ?")->execute([$id]);
        $this->pdo->prepare("DELETE FROM no_conformidades WHERE id = ?")->execute([$id]);
        registrarHistorial($this->pdo, $usuario, (int)$nc['equipo_id'], 'no_conformidad',
                           $nc['codigo'] . ': ' . $nc['descripcion'], null, 'DELETE');
        return ['status' => 'success', 'message' => $nc['codigo'] . ' eliminada.'];
    }

    public function obtener(int $id): ?array {
        $st = $this->pdo->prepare("SELECT * FROM no_conformidades WHERE id = ?");
        $st->execute([$id]);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    // ── Fotos ─────────────────────────────────────────────

    /**
     * Guarda las fotos de un hallazgo y devuelve cuántas. En $noSubidas deja
     * «nombre: motivo» de cada archivo que no se guardó.
     */
    private function guardarFotos(array $files, int $ncId, int $equipoId, array $pies, array &$noSubidas = []): int {
        $noSubidas = [];
        $entrada = $files['fotos'] ?? null;
        if (!$entrada || !isset($entrada['name'])) return 0;
        // Un solo archivo llega sin arreglo; se trata igual que varios.
        if (!is_array($entrada['tmp_name'])) {
            $entrada = array_map(fn($v) => [$v], $entrada);
        }

        $dir = rtrim(UPLOAD_DIR, '/') . "/no_conformidades/$equipoId/";
        if (!is_dir($dir)) @mkdir($dir, 0755, true);

        $nombres = (array)$entrada['name'];
        $ins = $this->pdo->prepare(
            "INSERT INTO no_conformidades_foto (nc_id, url, pie, orden) VALUES (?,?,?,?)"
        );
        $finfo = function_exists('finfo_open') ? finfo_open(FILEINFO_MIME_TYPE) : false;
        $n = 0;
        foreach ($nombres as $i => $orig) {
            $etiqueta = trim((string)$orig) !== '' ? mb_substr(basename((string)$orig), 0, 120) : ('foto ' . ((int)$i + 1));
            $err = (int)($entrada['error'][$i] ?? UPLOAD_ERR_NO_FILE);
            if ($err === UPLOAD_ERR_NO_FILE && trim((string)$orig) === '') continue;   // campo vacío, no es una foto
            if ($n >= self::MAX_FOTOS) { $noSubidas[] = "$etiqueta: ya van " . self::MAX_FOTOS . ' fotos, el máximo por hallazgo'; continue; }
            $tmp = $entrada['tmp_name'][$i] ?? '';
            if ($err !== UPLOAD_ERR_OK) {
                $noSubidas[] = $etiqueta . (in_array($err, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)
                                            ? ': pesa demasiado' : ': no llegó completa');
                continue;
            }
            if (!$tmp || !is_uploaded_file($tmp)) { $noSubidas[] = "$etiqueta: archivo no válido"; continue; }
            $ext = strtolower(pathinfo((string)$orig, PATHINFO_EXTENSION));
            if (!in_array($ext, ['jpg','jpeg','png','webp'], true)) { $noSubidas[] = "$etiqueta: sólo JPG, PNG o WEBP"; continue; }
            // El tipo se decide leyendo el archivo, no por cómo se llama: lo
            // que se guarde aquí se sirve sin sesión y acaba en el dictamen.
            if ($finfo && !in_array((string)finfo_file($finfo, $tmp), ['image/jpeg', 'image/png', 'image/webp'], true)) {
                $noSubidas[] = "$etiqueta: no es una imagen";
                continue;
            }

            // El sufijo al azar hace que el nombre no se pueda adivinar.
            $nombre = 'nc' . $ncId . '_' . ($i + 1) . '_' . date('His') . '_' . bin2hex(random_bytes(8)) . '.jpg';
            $destino = $dir . $nombre;
            // Se comprimen: son fotos de campo y acaban en un PDF. Sin esto un
            // dictamen de seis hallazgos pesa más que el resto del expediente.
            $real = function_exists('comprimirImagen')
                ? comprimirImagen($tmp, $destino, 1400, 1400, 72) : null;
            if ($real) $nombre = $real;
            elseif (!move_uploaded_file($tmp, $destino)) { $noSubidas[] = "$etiqueta: no se pudo guardar"; continue; }

            $ins->execute([$ncId,
                rtrim(UPLOAD_URL, '/') . '/no_conformidades/' . $equipoId . '/' . $nombre,
                mb_substr(trim((string)($pies[$i] ?? '')), 0, 200) ?: null, $i]);
            $n++;
        }
        if ($finfo) finfo_close($finfo);
        return $n;
    }

    public function eliminarFoto(int $fotoId, string $usuario): array {
        $st = $this->pdo->prepare(
            "SELECT f.*, n.equipo_id FROM no_conformidades_foto f
             JOIN no_conformidades n ON n.id = f.nc_id WHERE f.id = ?"
        );
        $st->execute([$fotoId]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return ['status' => 'error', 'message' => 'Foto no encontrada.'];

        $this->borrarArchivo((string)$f['url']);
        $this->pdo->prepare("DELETE FROM no_conformidades_foto WHERE id = ?")->execute([$fotoId]);
        return ['status' => 'success', 'message' => 'Foto eliminada.'];
    }

    // ── El dictamen ───────────────────────────────────────

    /**
     * Arma el dictamen de no conformidad en PDF.
     *
     * Exige al menos un hallazgo: un dictamen que dice "no conforme" sin
     * decir qué se encontró no le sirve a nadie y no se puede atender.
     */
    public function emitir(int $equipoId, string $usuario): array {
        $eq = $this->equipoNoConforme($equipoId);
        if (!$eq) return ['status' => 'error', 'message' =>
            'El equipo no está marcado como NO CONFORME.'];

        $hallazgos = $this->listar($equipoId)['data'];
        if (!$hallazgos) return ['status' => 'error', 'message' =>
            'Registra al menos un hallazgo antes de emitir el dictamen. '
          . 'Un documento que dice "no conforme" sin decir qué se encontró no se puede atender.'];

        $plantilla = __DIR__ . '/../dictamen_no_conformidad.html';
        if (!file_exists($plantilla))
            return ['status' => 'error', 'message' => 'Falta la plantilla del dictamen.'];

        $e = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');
        // Firma y número del inspector, de su ficha si la tiene.
        [$firmaInspector, $numInspector] = $this->firmaDe((string)$eq['inspector']);

        // El año es el de la inspección, no el de hoy (ver formatoFolio): el
        // dictamen que se vuelve a emitir en enero conserva su folio.
        $folio = $eq['control'] ? 'AB.' . $eq['control'] . '-NC-' . (anioDeFecha($eq['fecha_inspeccion'] ?? null) ?? date('Y')) . 'MX'
                                : 'NC-' . str_pad((string)$equipoId, 5, '0', STR_PAD_LEFT);

        $map = [
            '{folio}'             => $e($folio),
            '{cliente}'           => $e($eq['cliente']),
            '{domicilio}'         => $e($eq['direccion']),
            '{tipo_maquinaria}'   => $e($eq['maquinaria']),
            '{marca}'             => $e($eq['marca']),
            '{modelo}'            => $e($eq['modelo']),
            '{no_serie}'          => $e($eq['serie']),
            '{no_identificacion}' => $e($eq['id_equipo']),
            '{capacidad}'         => $e($eq['capacidad']),
            '{fecha_inspeccion}'  => $e($eq['fecha_fmt']),
            '{fecha_emision}'     => date('d/m/Y'),
            '{nc_total}'          => (string)count($hallazgos),
            '{nc_motivo}'         => $e(trim((string)$eq['motivo'])) ?: 'No se registró un motivo general.',
            '{nc_hallazgos}'      => $this->bloqueHallazgos($hallazgos),
            '{normas_acreditadas}'=> $e($this->normas($equipoId, 'acreditada')),
            '{normas_referencia}' => $e($this->normas($equipoId, 'referencia')),
            '{nombre_inspector}'  => $e($eq['inspector']) ?: '—',
            // El número sólo se imprime si lo hay: un "Inspector No." suelto
            // parece un dato que se perdió.
            '{bloque_num_inspector}'  => $numInspector !== ''
                ? '<div class="sig-detail">Inspector No. ' . $e($numInspector) . '</div>' : '',
            '{firma_inspector_img}'   => $firmaInspector,
            '{anexo_acreditacion}'    => $e(textoAnexoAcreditacion()),
        ];
        $html = str_replace(array_keys($map), array_values($map),
                            file_get_contents($plantilla));

        try {
            $url = $this->aPdf($html, $folio);
        } catch (\Throwable $ex) {
            return ['status' => 'error', 'message' => 'No se pudo generar: ' . $ex->getMessage()];
        }

        $abs = rtrim(SITE_URL, '/') . '/' . ltrim($url, '/');
        $this->pdo->prepare("UPDATE equipos SET dictamen_nc_url = ? WHERE id = ?")
                  ->execute([$abs, $equipoId]);
        registrarHistorial($this->pdo, $usuario, $equipoId, 'dictamen_nc', null, $folio);

        return ['status' => 'success', 'url' => $abs, 'folio' => $folio,
                'message' => 'Dictamen ' . $folio . ' generado con ' . count($hallazgos) . ' hallazgo(s).'];
    }

    /**
     * La firma registrada del inspector y su número.
     *
     * Si no tiene firma cargada se deja el espacio en blanco para firmar a
     * mano: es preferible a un documento que parece firmado y no lo está.
     *
     * @return array{0:string,1:string} [etiqueta img o vacío, número]
     */
    private function firmaDe(string $usuario): array {
        $usuario = trim($usuario);
        if ($usuario === '') return ['', ''];
        foreach ([
            "SELECT firma_url, numero FROM inspectores_firma WHERE usuario = ?",
            "SELECT firma_url, numero_inspector AS numero FROM usuarios WHERE usuario = ? OR nombre = ?",
        ] as $i => $sql) {
            try {
                $st = $this->pdo->prepare($sql);
                $st->execute($i === 0 ? [$usuario] : [$usuario, $usuario]);
                $r = $st->fetch(PDO::FETCH_ASSOC);
                if (!$r) continue;
                $img = trim((string)($r['firma_url'] ?? ''));
                return [
                    $img !== '' ? '<img src="' . htmlspecialchars($img, ENT_QUOTES, 'UTF-8')
                                . '" style="max-height:52px;width:auto;">' : '',
                    trim((string)($r['numero'] ?? '')),
                ];
            } catch (\Throwable $e) { /* esa tabla o columna no existe aquí */ }
        }
        return ['', ''];
    }

    /** Un bloque por hallazgo, con su acción y sus fotos. */
    private function bloqueHallazgos(array $hallazgos): string {
        $e = fn($v) => htmlspecialchars((string)($v ?? ''), ENT_QUOTES, 'UTF-8');
        $out = '';
        foreach ($hallazgos as $h) {
            $fotos = '';
            if ($h['fotos']) {
                // Dos por renglón: más pequeñas no se distingue el hallazgo,
                // que es justo lo que la foto tiene que demostrar.
                $celdas = '';
                foreach ($h['fotos'] as $i => $f) {
                    if ($i > 0 && $i % 2 === 0) $celdas .= '</tr><tr>';
                    $celdas .= '<td class="nc-foto-cell" style="width:50%">'
                             . '<img src="' . $e($f['url']) . '">'
                             . ($f['pie'] ? '<div class="nc-foto-pie">' . $e($f['pie']) . '</div>' : '')
                             . '</td>';
                }
                $fotos = '<table class="nc-fotos" width="100%" cellpadding="0" cellspacing="0"><tr>'
                       . $celdas . '</tr></table>';
            }
            $out .= '<div class="nc-item">'
                  . '<div class="nc-head">'
                  . '<span class="nc-cod">' . $e($h['codigo']) . '</span>'
                  . ($h['punto'] ? '&nbsp; <span class="nc-punto">Punto ' . $e($h['punto']) . '</span>' : '')
                  . '</div>'
                  . '<div class="nc-cuerpo">'
                  . '<div class="nc-lbl">Hallazgo</div>'
                  . '<div class="nc-desc">' . $e($h['descripcion']) . '</div>'
                  . '<div class="nc-accion"><strong>Acción requerida:</strong> ' . $e($h['accion']) . '</div>'
                  . $fotos
                  . '</div></div>';
        }
        return $out;
    }

    /** Las normas del tipo de equipo, para el pie del resultado. */
    private function normas(int $equipoId, string $tipo): string {
        try {
            $st = $this->pdo->prepare(
                "SELECT n.norma FROM maquinaria_normas n
                 JOIN maquinaria_tipos t ON t.id = n.maquinaria_tipo_id
                 JOIN equipos e ON UPPER(TRIM(e.maquinaria)) = UPPER(TRIM(t.nombre))
                 WHERE e.id = ? AND n.tipo = ? ORDER BY n.orden"
            );
            $st->execute([$equipoId, $tipo]);
            // Guion de no separación: si no, el renglón parte en medio de una
            // clave ("NMX-GR-23814-" / "IMNC-2011") y se lee como dos normas.
            return implode(' · ', array_map(
                fn($n) => str_replace('-', "\u{2011}", (string)$n),
                array_column($st->fetchAll(PDO::FETCH_ASSOC) ?: [], 'norma')
            ));
        } catch (\Throwable $e) {
            return '';
        }
    }

    private function aPdf(string $html, string $folio): string {
        if (!class_exists('\\Mpdf\\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\Mpdf\\Mpdf')) throw new \RuntimeException('mPDF no disponible.');

        $dir = rtrim(UPLOAD_DIR, '/') . '/certificados/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);

        $mpdf = new \Mpdf\Mpdf([
            'mode' => 'utf-8', 'format' => [215, 279],
            'margin_left' => 0, 'margin_right' => 0, 'margin_top' => 0, 'margin_bottom' => 0,
            'default_font' => 'dejavusans',
            'tempDir' => sys_get_temp_dir() . '/mpdf',
        ] + (method_exists('Certificaciones', 'fuentesAvba') ? \Certificaciones::fuentesAvba() : []));
        $mpdf->SetBasePath(__DIR__ . '/../');
        $prev = (int)ini_get('pcre.backtrack_limit');
        ini_set('pcre.backtrack_limit', 10000000);
        $mpdf->WriteHTML($html);
        ini_set('pcre.backtrack_limit', (string)$prev);

        // Con el folio y la hora el nombre se adivinaba; el documento trae los
        // datos del cliente y la carpeta se sirve sin sesión.
        $nombre = 'DICTAMEN_NC_' . preg_replace('/[^A-Za-z0-9._-]/', '', $folio)
                . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        $mpdf->Output($dir . $nombre, 'F');
        return 'uploads/certificados/' . $nombre;
    }

    // ── Publicación ───────────────────────────────────────

    /**
     * El documento que vale: el sustituido a mano si lo hay, o el generado.
     *
     * Quien publica no tiene que saber cuál de los dos es: pregunta por el
     * efectivo y recibe el que el cliente debe ver.
     */
    private function docEfectivo(int $equipoId): array {
        $manual = '';
        if (columnaExiste($this->pdo, 'equipos', 'dictamen_nc_manual_url')) {
            $st = $this->pdo->prepare("SELECT dictamen_nc_manual_url FROM equipos WHERE id = ?");
            $st->execute([$equipoId]);
            $manual = trim((string)($st->fetchColumn() ?: ''));
        }
        if ($manual !== '') return ['url' => $manual, 'manual' => true];

        $st = $this->pdo->prepare("SELECT dictamen_nc_url FROM equipos WHERE id = ?");
        $st->execute([$equipoId]);
        return ['url' => trim((string)($st->fetchColumn() ?: '')), 'manual' => false];
    }

    /**
     * Sustituye el dictamen por un PDF propio.
     *
     * A veces el documento se firma fuera del sistema, o lleva anexos que aquí
     * no se arman. Subirlo no borra el generado: lo tapa. Quitar el sustituto
     * devuelve el original, que sigue ahí.
     */
    public function sustituir(int $equipoId, array $file, string $usuario): array {
        if (!$this->equipoNoConforme($equipoId))
            return ['status' => 'error', 'message' => 'El equipo no está marcado como NO CONFORME.'];

        if (empty($file['tmp_name']) || ($file['error'] ?? 1) !== 0)
            return ['status' => 'error', 'message' => 'No llegó ningún archivo.'];
        if (strtolower(pathinfo((string)($file['name'] ?? ''), PATHINFO_EXTENSION)) !== 'pdf')
            return ['status' => 'error', 'message' => 'El dictamen debe ser un PDF.'];
        if (($file['size'] ?? 0) > 20 * 1024 * 1024)
            return ['status' => 'error', 'message' => 'El PDF no debe pasar de 20 MB.'];

        // Se comprueba que de verdad sea un PDF y no un archivo renombrado: lo
        // que se suba acaba en el portal del cliente con el nombre de AVBA.
        $cabecera = @file_get_contents($file['tmp_name'], false, null, 0, 5);
        if ($cabecera !== '%PDF-')
            return ['status' => 'error', 'message' => 'El archivo no es un PDF válido.'];

        $dir = rtrim(UPLOAD_DIR, '/') . '/certificados/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        // El documento trae los datos del cliente y la carpeta se sirve sin
        // sesión: el sufijo al azar hace que el nombre no se pueda adivinar.
        $nombre = 'DICTAMEN_NC_MANUAL_' . $equipoId . '_' . date('Ymd_His') . '_' . bin2hex(random_bytes(8)) . '.pdf';
        if (!move_uploaded_file($file['tmp_name'], $dir . $nombre))
            return ['status' => 'error', 'message' => 'No se pudo guardar el PDF.'];

        // El que tapaba hasta ahora, si había: es lo que se reemplaza.
        $previo = '';
        try {
            $st = $this->pdo->prepare("SELECT dictamen_nc_manual_url FROM equipos WHERE id = ?");
            $st->execute([$equipoId]);
            $previo = basename(trim((string)($st->fetchColumn() ?: '')));
        } catch (\Throwable $e) { /* sin columna todavía */ }

        $url = rtrim(SITE_URL, '/') . '/uploads/certificados/' . $nombre;
        $this->pdo->prepare("UPDATE equipos SET dictamen_nc_manual_url = ? WHERE id = ?")
                  ->execute([$url, $equipoId]);
        registrarHistorial($this->pdo, $usuario, $equipoId, 'dictamen_nc_manual', $previo !== '' ? $previo : null, $nombre);

        return ['status' => 'success', 'url' => $url, 'message' =>
            'Dictamen sustituido. El cliente verá este PDF, no el generado.'];
    }

    /** Quita el sustituto. El generado vuelve a ser el que se publica. */
    public function quitarSustituto(int $equipoId, string $usuario): array {
        if (!columnaExiste($this->pdo, 'equipos', 'dictamen_nc_manual_url'))
            return ['status' => 'success', 'message' => 'No había sustituto.'];

        $st = $this->pdo->prepare("SELECT dictamen_nc_manual_url FROM equipos WHERE id = ?");
        $st->execute([$equipoId]);
        $previo = trim((string)($st->fetchColumn() ?: ''));
        // Sin sustituto no hay nada que quitar, ni nada que anotar.
        if ($previo === '') return ['status' => 'success', 'message' => 'No había sustituto.'];

        $this->pdo->prepare("UPDATE equipos SET dictamen_nc_manual_url = NULL WHERE id = ?")
                  ->execute([$equipoId]);
        // Se anota el nombre del archivo, igual que al sustituir.
        registrarHistorial($this->pdo, $usuario, $equipoId, 'dictamen_nc_manual', basename($previo), null);

        // El archivo no se borra: si el dictamen ya se publicó, el cliente pudo
        // haberlo descargado y la liga quedaría rota en su historial.
        return ['status' => 'success', 'message' =>
            'Sustituto retirado. Vuelve a publicarse el dictamen generado por el sistema.'];
    }

    /**
     * Deja el dictamen disponible en el portal del cliente.
     *
     * Es lo ÚNICO que Calidad publica. No hay aquí ningún camino para
     * publicar un certificado o un dictamen de conformidad: esos son de
     * Certificaciones y se emiten sobre equipos aprobados, que por definición
     * no pasan por esta clase.
     */
    public function publicar(int $equipoId, string $usuario): array {
        $eq = $this->equipoNoConforme($equipoId);
        if (!$eq) return ['status' => 'error', 'message' =>
            'Sólo se publica el dictamen de un equipo NO CONFORME.'];

        $doc = $this->docEfectivo($equipoId);
        if ($doc['url'] === '') return ['status' => 'error', 'message' =>
            'Primero genera el dictamen o sube uno propio; todavía no existe el documento que publicar.'];

        // Publicar de nuevo lo ya publicado sólo renueva la fecha: en el
        // historial no hay cambio que anotar.
        $ya = $this->pdo->prepare("SELECT nc_publicado FROM equipos WHERE id = ?");
        $ya->execute([$equipoId]);
        $antes = (int)$ya->fetchColumn();
        $this->pdo->prepare(
            "UPDATE equipos SET nc_publicado = 1, nc_publicado_at = NOW() WHERE id = ?"
        )->execute([$equipoId]);
        if ($antes !== 1) registrarHistorial($this->pdo, $usuario, $equipoId, 'nc_publicado', (string)$antes, '1');

        return ['status' => 'success', 'url' => $doc['url'], 'manual' => $doc['manual'],
                'message' => 'El dictamen ya está en el portal del cliente'
                           . ($doc['manual'] ? ' (el PDF que subiste)' : '') . '. No se envió correo.'];
    }

    /** Lo retira del portal. El documento no se borra: deja de entregarse. */
    public function retirar(int $equipoId, string $usuario): array {
        $ya = $this->pdo->prepare("SELECT nc_publicado FROM equipos WHERE id = ?");
        $ya->execute([$equipoId]);
        $antes = $ya->fetchColumn();
        if ($antes === false) return ['status' => 'error', 'message' => 'Equipo no encontrado.'];
        // Lo que no estaba publicado no se retira: no hay cambio que anotar.
        if ((int)$antes !== 1) return ['status' => 'success', 'message' => 'No estaba publicado en el portal del cliente.'];
        $this->pdo->prepare(
            "UPDATE equipos SET nc_publicado = 0 WHERE id = ?"
        )->execute([$equipoId]);
        registrarHistorial($this->pdo, $usuario, $equipoId, 'nc_publicado', '1', '0');
        return ['status' => 'success', 'message' => 'Retirado del portal del cliente.'];
    }

    public function estado(int $equipoId): array {
        try {
            $colM = columnaExiste($this->pdo, 'equipos', 'dictamen_nc_manual_url')
                ? 'dictamen_nc_manual_url' : "'' AS dictamen_nc_manual_url";
            $st = $this->pdo->prepare(
                "SELECT estado, dictamen_nc_url, {$colM}, nc_publicado,
                        DATE_FORMAT(nc_publicado_at,'%d/%m/%Y %H:%i') AS publicado_at
                 FROM equipos WHERE id = ?"
            );
            $st->execute([$equipoId]);
            $r = $st->fetch(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) { $r = []; }

        $manual = trim((string)($r['dictamen_nc_manual_url'] ?? ''));
        return ['status' => 'success', 'data' => [
            'no_conforme' => ($r['estado'] ?? '') === 'NO CONFORME',
            'generado'    => $r['dictamen_nc_url'] ?? '',
            'manual'      => $manual,
            // Cuál verá el cliente. El sustituto manda sobre el generado.
            'url'         => $manual !== '' ? $manual : ($r['dictamen_nc_url'] ?? ''),
            'es_manual'   => $manual !== '',
            'publicado'   => (int)($r['nc_publicado'] ?? 0) === 1,
            'publicado_at'=> $r['publicado_at'] ?? '',
        ]];
    }

    /** Borra el archivo del disco, si está dentro de nuestra carpeta. */
    private function borrarArchivo(string $url): void {
        $base = rtrim(UPLOAD_URL, '/') . '/no_conformidades/';
        if (strpos($url, $base) !== 0) return;      // no es nuestro: no se toca
        $rel = substr($url, strlen($base));
        if (strpos($rel, '..') !== false) return;
        $ruta = rtrim(UPLOAD_DIR, '/') . '/no_conformidades/' . $rel;
        if (is_file($ruta)) @unlink($ruta);
    }
}
