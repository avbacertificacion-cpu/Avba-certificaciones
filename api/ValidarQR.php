<?php
/**
 * AVBA Certificaciones — Módulo Validación QR
 */

class ValidarQR {
    private PDO $pdo;

    /** Bases de otras divisiones que también se consultan al validar. */
    private array $otrasDivisiones = [];

    /*
     * Consultas que acepta la validación pública por cada conexión (IP).
     *
     * El captcha y el tope de cinco consultas de validar.html viven en el
     * navegador: quien llama a la API directo no pasa por ninguno de los dos.
     * Los códigos salen en orden (7000000001, 7000000002…), así que un script
     * podía recorrer la serie entera y armar una lista del personal
     * capacitado. Sesenta por minuto es mucho más de lo que alcanza una
     * persona escaneando placas en obra; el tope por hora frena a quien
     * recorre la serie despacio para no tocar el del minuto.
     */
    private const LIMITE_POR_MINUTO = 60;
    private const LIMITE_POR_HORA   = 600;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    /**
     * Acepta:
     *   - Código QR de 10 dígitos:    "1000000023"
     *   - Número de control:           "12345-67890"  (ya extraído del formato AB.NNNNN-NNNNN-2026MX)
     * Busca en los cuatro módulos: equipos, accesorios, arneses y personal.
     *
     * Es la entrada pública, sin sesión: aquí se cuenta la consulta contra el
     * límite por conexión. La búsqueda en las otras divisiones no vuelve a
     * contar, porque es la misma consulta.
     */
    public function validarQR(string $qrBuscado): array {
        $qrBuscado = trim($qrBuscado);
        if (!$qrBuscado) return ['status' => 'ok', 'existe' => false];

        $espera = $this->esperaPorLimite();
        if ($espera > 0) {
            if (!headers_sent()) header('Retry-After: ' . $espera);
            return [
                'status'  => 'error',
                'limite'  => true,
                'espera'  => $espera,
                'message' => 'Se hicieron demasiadas consultas desde esta conexión. '
                           . self::textoEspera($espera) . ' y vuelve a intentarlo.',
            ];
        }

        return $this->buscarCodigo($qrBuscado);
    }

    /** La búsqueda en sí, sin contar contra el límite de consultas. */
    private function buscarCodigo(string $qrBuscado): array {
        $esFolio = (bool) preg_match('/^\d{5}-\d{5}$/', $qrBuscado);

        /*
         * Se consultan los cuatro módulos, no el primero que conteste.
         *
         * Devolver la primera coincidencia parecía razonable mientras un código
         * viviera en un solo lugar. Cuando no —una placa pegada en un equipo con
         * el mismo número que la credencial de una persona— el orden de búsqueda
         * decidía en silencio: el equipo iba primero, así que quien escaneaba la
         * credencial veía una máquina, y nada avisaba del choque.
         *
         * Un verificador que ante la duda afirma es peor que uno que se calla.
         * Si el código está en dos registros, se dice; que AVBA lo resuelva.
         */
        $encontrados = array_values(array_filter([
            $this->buscarEquipo($qrBuscado, $esFolio),
            $this->buscarAccesorio($qrBuscado, $esFolio),
            $this->buscarArnes($qrBuscado, $esFolio),
            $this->buscarPersonal($qrBuscado, $esFolio),
        ]));

        // Un módulo también puede traer el choque él solo: la misma placa en dos
        // equipos distintos (ver buscarEquipo). Entonces dice dónde en coincide_en.
        if (count($encontrados) > 1 || !empty($encontrados[0]['conflicto'])) {
            $modulos = [];
            foreach ($encontrados as $r) {
                foreach ((array)($r['coincide_en'] ?? [$r['modulo'] ?? 'equipo']) as $m) $modulos[] = (string)$m;
            }
            $modulos = array_values(array_unique($modulos));
            error_log('[ValidarQR] código duplicado: ' . $qrBuscado . ' en ' . implode(', ', $modulos));
            return [
                'status'     => 'ok',
                'existe'     => true,
                'conflicto'  => true,
                'modulo'     => 'conflicto',
                'vigente'    => false,
                'coincide_en'=> $modulos,
                'datos'      => ['titulo' => 'Código duplicado'],
            ];
        }
        if ($encontrados) return $encontrados[0];

        // Las demás divisiones: quien escanea una placa no sabe —ni tiene por
        // qué saber— cómo está organizada la unidad por dentro. El certificado
        // se valida igual, lo haya emitido quien lo haya emitido.
        $result = $this->buscarEnOtrasDivisiones($qrBuscado);
        if ($result) return $result;

        return ['status' => 'ok', 'existe' => false];
    }

    /**
     * Conexiones de las otras divisiones, para la validación pública.
     *
     * Se inyectan desde el enrutador en vez de abrirlas aquí: esta clase no
     * tiene por qué saber cómo está configurada la unidad.
     */
    public function conexionesDeDivision(array $conexiones): void {
        $this->otrasDivisiones = [];
        foreach ($conexiones as $division => $c) {
            if ($c !== $this->pdo) $this->otrasDivisiones[$division] = $c;
        }
    }

    /** Busca el mismo código en las bases de las otras divisiones. */
    private function buscarEnOtrasDivisiones(string $q): ?array {
        foreach ($this->otrasDivisiones as $division => $c) {
            try {
                $otro = new self($c);
                // Sin conexiones cruzadas: si no, dos divisiones se llamarían
                // la una a la otra sin fin. Tampoco se vuelve a contar contra
                // el límite: la consulta ya se contó al entrar.
                $r = $otro->buscarCodigo($q);
            } catch (\Throwable $e) {
                error_log("[ValidarQR] división '$division': " . $e->getMessage());
                continue;
            }
            if (!empty($r['existe'])) return $r;
        }
        return null;
    }

    // ── Límite de consultas por conexión ───────────────────
    /**
     * Segundos que debe esperar esta conexión, o 0 si puede consultar.
     *
     * Se cuenta en la base y no en APCu ni en un archivo: el hospedaje
     * compartido no garantiza APCu, ni que dos peticiones caigan en el mismo
     * proceso, y un archivo en /tmp puede compartirse con otros sitios o
     * borrarse a media hora. Una fila por conexión y minuto; la ventana de una
     * hora es la suma de los últimos sesenta.
     *
     * Si la tabla falla, se deja pasar: un validador caído le hace más daño a
     * quien necesita comprobar un certificado que uno sin freno.
     */
    private function esperaPorLimite(): int {
        if (PHP_SAPI === 'cli') return 0;
        $ip = self::claveConexion((string)($_SERVER['REMOTE_ADDR'] ?? ''));
        if ($ip === '') return 0;

        $ahora  = time();
        $minuto = intdiv($ahora, 60);
        try {
            try {
                $this->sumarConsulta($ip, $minuto);
            } catch (\PDOException $e) {
                // La primera vez la tabla todavía no existe (42S02): se crea
                // y se repite. Así no se paga un CREATE TABLE en cada consulta.
                if ((string)$e->getCode() !== '42S02') throw $e;
                $this->pdo->exec("CREATE TABLE IF NOT EXISTS validar_qr_consultas (
                    ip      VARCHAR(64)  NOT NULL,
                    minuto  INT UNSIGNED NOT NULL,
                    conteo  INT UNSIGNED NOT NULL DEFAULT 0,
                    PRIMARY KEY (ip, minuto),
                    KEY idx_minuto (minuto)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
                $this->sumarConsulta($ip, $minuto);
            }

            $st = $this->pdo->prepare(
                "SELECT COALESCE(SUM(conteo), 0)                               AS hora,
                        COALESCE(SUM(CASE WHEN minuto = ? THEN conteo END), 0) AS este_minuto,
                        MIN(minuto)                                            AS primero
                   FROM validar_qr_consultas
                  WHERE ip = ? AND minuto > ?"
            );
            $st->execute([$minuto, $ip, $minuto - 60]);
            $c = $st->fetch(PDO::FETCH_ASSOC) ?: [];

            // Lo viejo ya no cuenta para nada: se borra de vez en cuando para
            // que la tabla no crezca con cada visita.
            if (random_int(1, 100) === 1) {
                $this->pdo->prepare("DELETE FROM validar_qr_consultas WHERE minuto <= ?")
                    ->execute([$minuto - 60]);
            }

            if ((int)($c['hora'] ?? 0) > self::LIMITE_POR_HORA) {
                // Hasta que salga de la ventana el minuto más viejo que aún cuenta.
                $primero = (int)($c['primero'] ?? $minuto);
                return max(1, ($primero + 60) * 60 - $ahora);
            }
            if ((int)($c['este_minuto'] ?? 0) > self::LIMITE_POR_MINUTO) {
                return max(1, ($minuto + 1) * 60 - $ahora);
            }
            return 0;
        } catch (\Throwable $e) {
            error_log('[ValidarQR] límite de consultas: ' . $e->getMessage());
            return 0;
        }
    }

    private function sumarConsulta(string $ip, int $minuto): void {
        $this->pdo->prepare(
            "INSERT INTO validar_qr_consultas (ip, minuto, conteo) VALUES (?, ?, 1)
             ON DUPLICATE KEY UPDATE conteo = conteo + 1"
        )->execute([$ip, $minuto]);
    }

    /**
     * La conexión que se cuenta. Una IPv6 se agrupa por su /64: es lo que un
     * proveedor le da a un solo cliente, y contarlas una por una dejaba a
     * cualquiera estrenar dirección en cada consulta.
     */
    private static function claveConexion(string $ip): string {
        $ip  = trim($ip);
        $bin = $ip !== '' ? @inet_pton($ip) : false;
        if ($bin !== false && strlen($bin) === 16) {
            // Una IPv4 escrita como IPv6 (::ffff:1.2.3.4) es una IPv4: agruparla
            // por /64 juntaría en una sola cuenta a todos los que llegan así.
            if (substr($bin, 0, 12) === str_repeat("\0", 10) . "\xff\xff") {
                return inet_ntop(substr($bin, 12));
            }
            return inet_ntop(substr($bin, 0, 8) . str_repeat("\0", 8)) . '/64';
        }
        return substr($ip, 0, 64);
    }

    /** "Espera 20 segundos" / "Espera 3 minutos", sin decir "1 minuto(s)". */
    private static function textoEspera(int $segundos): string {
        if ($segundos < 60) return "Espera $segundos segundo" . ($segundos === 1 ? '' : 's');
        $min = (int)ceil($segundos / 60);
        return "Espera $min minuto" . ($min === 1 ? '' : 's');
    }

    // ── Estado del registro ────────────────────────────────
    /*
     * Se valida el CERTIFICADO, no la existencia del registro.
     *
     * El folio nace cuando el inspector captura, y la placa se queda puesta
     * aunque Calidad rechace o Certificaciones retorne. La maquinaria no
     * miraba el estado, así que un equipo NO CONFORME —o uno que nadie había
     * revisado todavía— salía en verde como "CERTIFICADO VIGENTE", y un
     * tercero dejaba operar una grúa rechazada con ese resultado.
     *
     *   'no_conforme'  dictaminado NO CONFORME o RECHAZADO, aunque antes se
     *                  hubiera entregado: el dictamen nuevo manda.
     *   'emitido'      aprobado por Calidad o ya enviado/emitido: vale su fecha.
     *                  También lo que ya se entregó al cliente (publicado = 1 no
     *                  se borra nunca) y está de vuelta corrigiéndose: retornado
     *                  por Certificaciones, devuelto a Calidad o al inspector.
     *                  Por diseño el cliente conserva lo que recibió mientras se
     *                  corrige, y su portal lo sigue mostrando vigente; el
     *                  validador no puede contradecirlo, ni dejar en duda cada
     *                  placa pegada en obra por una corrección de rutina. Lo que
     *                  sí invalida —el NO CONFORME de arriba, la pieza no apta o
     *                  fuera de vida útil— se revisa igual.
     *   'sin_emitir'   en captura o en revisión sin haberse entregado nunca
     *                  (incluido lo retornado antes de emitirse): todavía no hay
     *                  certificado.
     */
    private static function situacionDe(?string $estado, $publicado = 0): string {
        $e = str_replace('_', ' ', mb_strtoupper(trim((string)$estado), 'UTF-8'));
        if (in_array($e, ['NO CONFORME', 'RECHAZADO'], true)) return 'no_conforme';
        if (in_array($e, ['APROBADO CALIDAD', 'ENVIADO', 'EMITIDO'], true)) return 'emitido';
        // Cualquier otro estado —en corrección, en captura, o uno que el sistema
        // ya no usa (registros traídos de la hoja de cálculo original)— vale sólo
        // si llegó a entregarse al cliente.
        return (int)$publicado === 1 ? 'emitido' : 'sin_emitir';
    }

    /**
     * Estados de una sesión de accesorios o arneses, o de un participante, que
     * la validación pública reconoce: lo aprobado o emitido, y lo que ya se
     * entregó aunque hoy se esté corrigiendo (ver situacionDe). Lo que sigue en
     * captura o en revisión sin haberse entregado nunca no se enseña: ahí no
     * hay documento que validar ni motivo para publicar los datos.
     */
    private static function condEstatusPublico(string $col, string $pub): string {
        return "({$col} IN ('APROBADO_CALIDAD','EMITIDO') OR {$pub} = 1)";
    }

    /** La columna publicado de la tabla, o 0 si la base aún no la tiene. */
    private function exprPublicado(string $tabla, string $alias): string {
        return columnaExiste($this->pdo, $tabla, 'publicado') ? "{$alias}.publicado" : '0';
    }

    /**
     * Respuesta para un registro que existe pero que hoy no ampara nada.
     *
     * Lleva vigente=false, así que hasta la versión anterior de validar.html
     * (la que traiga la app sin actualizar) la pinta en rojo y nunca en verde.
     * 'situacion' y 'aviso' dicen por qué, en palabras de quien escanea.
     */
    private static function noVigente(string $modulo, string $situacion, string $titulo,
                                      string $aviso, array $datos): array {
        return [
            'status'    => 'ok',
            'existe'    => true,
            'modulo'    => $modulo,
            'vigente'   => false,
            'dias'      => null,
            'situacion' => $situacion,
            'aviso'     => $aviso,
            'datos'     => ['titulo' => $titulo] + $datos + ['vencimiento' => ''],
        ];
    }

    /** dd/mm/aaaa de una fecha de la base, o '' si no hay. */
    private static function fechaCorta(?string $fecha): string {
        // Con el sql_mode de producción caben fechas en cero ('0000-00-00'):
        // DateTime las vuelve '30/11/-0001'. Es «sin fecha», no una fecha.
        if (!$fecha || str_starts_with(trim($fecha), '0000-00-00')) return '';
        try { return (new DateTime($fecha))->format('d/m/Y'); }
        catch (\Throwable $e) { return ''; }
    }

    /**
     * La serie para comparar dos registros: sólo letras y números, en
     * mayúsculas. "ABC-123", "abc 123" y "ABC123" son el mismo equipo capturado
     * de distinta forma, no dos equipos.
     */
    private static function serieComparable(?string $serie): string {
        return (string)preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtoupper(trim((string)$serie), 'UTF-8'));
    }

    // ── Maquinaria / Equipo ────────────────────────────────
    private function buscarEquipo(string $q, bool $esFolio): ?array {
        $pub  = columnaExiste($this->pdo, 'equipos', 'publicado') ? 'publicado' : '0';
        $cols = "maquinaria, marca, modelo, serie, capacidad, fecha_inspeccion, estado, {$pub} AS publicado";
        if ($esFolio) {
            $stmt = $this->pdo->prepare("SELECT {$cols} FROM equipos WHERE control = ? LIMIT 1");
            $stmt->execute([$q]);
            $row = $stmt->fetch();
        } else {
            // El QR principal o cualquiera de sus QR adicionales (los de
            // documentos ya entregados) lleva a la misma validación. Si la placa
            // quedó en más de un registro del mismo equipo (inspecciones de
            // otros años, capturas viejas), manda el QR principal y luego el más
            // reciente que ya pasó por Calidad: un borrador sin revisar no debe
            // tapar lo que sí se dictaminó.
            $extra = asegurarQrExtraEquipos($this->pdo);
            $stmt = $this->pdo->prepare(
                "SELECT {$cols}
                 FROM equipos WHERE qr_codigo = ?"
                . ($extra ? " OR id IN (SELECT equipo_id FROM equipos_qr_extra WHERE qr = ?)" : '')
                . " ORDER BY (qr_codigo = ?) DESC,
                             (estado IN ('PENDIENTE','BORRADOR','CONFORME')) ASC,
                             fecha_inspeccion DESC, id DESC
                   LIMIT 20"
            );
            $stmt->execute($extra ? [$q, $q, $q] : [$q, $q]);
            $filas = $stmt->fetchAll();

            /*
             * Pero si esos registros son de equipos DISTINTOS (otra serie), no
             * hay a cuál creerle. Calidad ya no deja aprobar con una placa que
             * trae otro registro (duenoDelQR); lo que quede así es de antes, y
             * elegir el más reciente enseñaba en silencio la máquina —y el
             * veredicto— de otro equipo. Igual que entre módulos: se dice.
             */
            $series = [];
            foreach ($filas as $f) {
                $s = self::serieComparable($f['serie'] ?? '');
                if ($s !== '') $series[$s] = true;
            }
            if (count($series) > 1) {
                return [
                    'status'      => 'ok',
                    'existe'      => true,
                    'conflicto'   => true,
                    'modulo'      => 'conflicto',
                    'vigente'     => false,
                    'coincide_en' => ['equipos'],   // validar.html: "más de un equipo"
                    'datos'       => ['titulo' => 'Código duplicado'],
                ];
            }
            $row = $filas[0] ?? null;
        }
        if (!$row) return null;

        $datos = [
            'titulo'      => 'Certificado de Maquinaria',
            'maquinaria'  => $row['maquinaria'],
            'marca'       => $row['marca'],
            'modelo'      => $row['modelo'],
            'serie'       => $row['serie'],
            'capacidad'   => $row['capacidad'],
            'fecha'       => self::fechaCorta($row['fecha_inspeccion']),
        ];

        switch (self::situacionDe($row['estado'], $row['publicado'])) {
            case 'no_conforme':
                return self::noVigente('equipo', 'NO_CONFORME', 'Equipo no conforme',
                    'Este equipo no aprobó la inspección de AVBA (dictamen NO CONFORME), '
                  . 'así que no cuenta con certificado vigente.', $datos);
            case 'sin_emitir':
                return self::noVigente('equipo', 'SIN_EMITIR', 'Inspección sin certificado',
                    'La inspección de este equipo todavía no ha sido aprobada por AVBA, '
                  . 'así que aún no tiene un certificado emitido.', $datos);
        }

        $v = calcularVigencia($row['fecha_inspeccion']);
        return [
            'status'  => 'ok',
            'existe'  => true,
            'modulo'  => 'equipo',
            'vigente' => $v['vigente'],
            'dias'    => $v['dias'],
            'datos'   => $datos + ['vencimiento' => $v['vencimiento']],
        ];
    }

    // ── Accesorios de Izaje ────────────────────────────────
    /**
     * Apta es la pieza que CUMPLE; mismo criterio que Accesorios::esApto, que
     * decide qué ampara el certificado. Se repite aquí para no depender de que
     * esa clase esté cargada: si faltara, el error caería en el catch y la
     * placa saldría "NO ENCONTRADO" sin que nadie se enterara.
     */
    private static function accesorioApto(array $a): bool {
        return mb_strtoupper(trim((string)($a['estado'] ?? '')), 'UTF-8') === 'CUMPLE';
    }

    private function buscarAccesorio(string $q, bool $esFolio): ?array {
        try {
            $pub   = $this->exprPublicado('accesorios_sesiones', 's');
            $condS = self::condEstatusPublico('s.estatus', $pub);
            // Si el código aparece en más de una sesión, manda la aprobada o
            // emitida más reciente; la que se está corrigiendo, después.
            $orden = "ORDER BY (s.estatus IN ('APROBADO_CALIDAD','EMITIDO')) DESC, s.fecha DESC, s.id DESC";

            // Para códigos de 10 dígitos: buscar primero por QR individual del accesorio
            if (!$esFolio) {
                // Aquí NO se entrega la URL del certificado. Esta pantalla es
                // pública y sin contraseña: quien pruebe códigos al azar se
                // llevaría los PDF uno a uno. Valida que el documento existe y
                // qué ampara; el documento se descarga desde el portal del
                // cliente, que sí pide identificarse.
                $stmt = $this->pdo->prepare(
                    "SELECT i.id, i.id_accesorio, COALESCE(t.nombre,'') AS tipo_nombre,
                            i.marca, i.modelo, i.serie, i.capacidad, i.medidas, i.estado,
                            s.cliente, s.fecha, s.estatus, {$pub} AS publicado
                     FROM accesorios_izaje i
                     JOIN accesorios_sesiones s ON s.id = i.sesion_id
                     LEFT JOIN accesorios_tipos t ON t.id = i.tipo_id
                     WHERE i.qr_codigo = ? AND {$condS} {$orden} LIMIT 1"
                );
                $stmt->execute([$q]);
                $acc = $stmt->fetch();
                if ($acc) {
                    $datos = [
                        'titulo'       => 'Accesorio de Izaje',
                        'tipo'         => $acc['tipo_nombre'] ?: 'Accesorio de Izaje',
                        'id_accesorio' => $acc['id_accesorio'],
                        'marca'        => $acc['marca'],
                        'modelo'       => $acc['modelo'],
                        'serie'        => $acc['serie'],
                        'capacidad'    => $acc['capacidad'],
                        'medidas'      => $acc['medidas'],
                        'estado'       => $acc['estado'],
                        'cliente'      => $acc['cliente'],
                        'fecha'        => self::fechaCorta($acc['fecha']),
                    ];
                    // Sin entregar ni aprobar no ampara nada que se pueda enseñar al público.
                    if (self::situacionDe($acc['estatus'], $acc['publicado']) !== 'emitido') return null;
                    // La pieza rechazada conserva su placa: aprobar la sesión no
                    // se la quita. Contar sólo la fecha la pintaba en verde como
                    // "CERTIFICADO VIGENTE" aunque el informe la declarara no apta
                    // y el certificado no la amparara.
                    if (!self::accesorioApto($acc)) {
                        return self::noVigente('accesorio', 'NO_APTO', 'Accesorio no apto',
                            'Este accesorio NO CUMPLE: no resultó apto en la inspección, no está '
                          . 'amparado por el certificado y debe retirarse de servicio.', $datos);
                    }
                    $v = calcularVigencia($acc['fecha']);
                    return [
                        'status'  => 'ok',
                        'existe'  => true,
                        'modulo'  => 'accesorio',
                        'vigente' => $v['vigente'],
                        'dias'    => $v['dias'],
                        'datos'   => $datos + ['vencimiento' => $v['vencimiento']],
                    ];
                }
            }

            // Fallback: buscar por QR o folio de sesión
            // El equipo al que pertenecen (kit), si la base ya tiene esas columnas
            $colsKit = columnaExiste($this->pdo, 'accesorios_sesiones', 'equipo_serie')
                ? ', s.equipo_tipo, s.equipo_marca, s.equipo_modelo, s.equipo_serie, s.equipo_id' : '';
            $campo = $esFolio ? 's.control' : 's.qr_codigo';
            $stmt = $this->pdo->prepare(
                "SELECT s.id, s.cliente, s.fecha, s.estatus, {$pub} AS publicado{$colsKit}
                 FROM accesorios_sesiones s
                 WHERE {$campo} = ? AND {$condS} {$orden} LIMIT 1"
            );
            $stmt->execute([$q]);
            $sesion = $stmt->fetch();
            if (!$sesion) return null;

            if (self::situacionDe($sesion['estatus'], $sesion['publicado']) !== 'emitido') return null;
            $equipoKit = class_exists('Accesorios') ? Accesorios::textoEquipoKit($sesion) : '';

            // Traer TODOS los accesorios de la sesión (no sólo el primero)
            $acc = $this->pdo->prepare(
                "SELECT COALESCE(t.nombre,'') AS tipo_nombre, i.id_accesorio,
                        i.marca, i.modelo, i.serie, i.capacidad, i.medidas, i.estado
                 FROM accesorios_izaje i
                 LEFT JOIN accesorios_tipos t ON t.id = i.tipo_id
                 WHERE i.sesion_id = ? ORDER BY i.id"
            );
            $acc->execute([$sesion['id']]);
            $rows = $acc->fetchAll(PDO::FETCH_ASSOC);

            $items = array_map(fn($r) => [
                'tipo'         => $r['tipo_nombre'] ?: 'Accesorio de Izaje',
                'id_accesorio' => $r['id_accesorio'] ?? '',
                'marca'        => $r['marca']        ?? '',
                'modelo'       => $r['modelo']       ?? '',
                'serie'        => $r['serie']        ?? '',
                'capacidad'    => $r['capacidad']    ?? '',
                'medidas'      => $r['medidas']      ?? '',
                'estado'       => $r['estado']       ?? '',
            ], $rows);

            // Lo que se valida es el CERTIFICADO, y el certificado ampara sólo
            // lo que pasó la inspección. Devolver las diez piezas de una sesión
            // con ocho rechazadas hacía que la página pública dijera "Total
            // accesorios: 10" bajo el título "Certificado", contradiciendo al
            // propio informe. Las no aptas se cuentan aparte: callarlas sería
            // hacer creer que esas piezas nunca se inspeccionaron.
            $esApto  = fn($i) => self::accesorioApto($i);
            $noAptos = count($items) - count(array_filter($items, $esApto));
            $items   = array_values(array_filter($items, $esApto));

            $total   = count($items);
            $primero = $items[0] ?? [];

            $datos = [
                'titulo'      => 'Certificado de Accesorios de Izaje',
                'tipo'        => $primero['tipo']      ?? 'Accesorio de Izaje',
                'marca'       => $primero['marca']     ?? '',
                'modelo'      => $primero['modelo']    ?? '',
                'serie'       => $primero['serie']     ?? '',
                'capacidad'   => $primero['capacidad'] ?? '',
                'cliente'     => $sesion['cliente']    ?? '',
                'equipo_kit'  => $equipoKit,
                'total'       => $total,
                'no_aptos'    => $noAptos,
                'items'       => $items,
                'fecha'       => self::fechaCorta($sesion['fecha']),
            ];

            // Si todas las piezas se rechazaron no hay certificado que validar
            // (tampoco se emite: Accesorios::generarCertAcc lo rechaza). Antes
            // respondía "vigente" con cero piezas y la página pública lo pintaba
            // en verde. Una sesión sin piezas capturadas es otra cosa —se emitió
            // con un certificado subido a mano— y se sigue validando por fecha.
            if ($total === 0 && $noAptos > 0) {
                return self::noVigente('accesorio', 'NO_APTO', 'Inspección sin accesorios aptos',
                    'Ningún accesorio de esta inspección resultó apto, así que no hay certificado '
                  . 'vigente. Las piezas deben retirarse de servicio.', $datos);
            }

            $v = calcularVigencia($sesion['fecha']);
            return [
                'status'  => 'ok',
                'existe'  => true,
                'modulo'  => 'accesorio',
                'vigente' => $v['vigente'],
                'dias'    => $v['dias'],
                'datos'   => $datos + ['vencimiento' => $v['vencimiento']],
            ];
        } catch (\Throwable $e) {
            return null;
        }
    }

    // ── Arneses y líneas de vida ───────────────────────────
    /**
     * Hasta cuándo ampara una pieza de arnés y en qué condición está hoy.
     *
     * Manda la vigencia de la PIEZA, la que imprime su certificado (un año, o
     * su retiro si cae antes; Arneses::guardarItem), y nunca va más allá del
     * retiro obligatorio: un arnés en su último año de vida útil caduca por el
     * retiro aunque la inspección sea reciente. Antes se contaba sólo el año
     * desde la inspección, y un arnés con el retiro ya vencido salía
     * "CERTIFICADO VIGENTE · 365 días restantes".
     *
     * @return array{situacion:string, vigente:bool, dias:?int, vencimiento:string}
     */
    private static function estadoPiezaArnes(array $it, ?string $fechaSesion): array {
        $hoy    = new DateTime('today');
        $limite = null;
        $retiro = null;
        try {
            if (!empty($it['vigencia_iso']))  $limite = new DateTime($it['vigencia_iso']);
            elseif (!empty($fechaSesion))     $limite = (new DateTime($fechaSesion))->modify('+1 year');
            if (!empty($it['retiro_iso']))    $retiro = new DateTime($it['retiro_iso']);
        } catch (\Throwable $e) { /* fecha ilegible: se queda sin límite y no vale */ }
        if ($retiro && (!$limite || $retiro < $limite)) $limite = $retiro;

        $dias = $limite ? (int)$hoy->diff($limite)->format('%r%a') : null;
        $res  = mb_strtoupper(trim((string)($it['resultado'] ?? '')), 'UTF-8');

        if ($res === 'NO APTO')               $sit = 'NO_APTO';
        elseif ($retiro && $retiro < $hoy)    $sit = 'RETIRO_VENCIDO';
        elseif ($dias === null || $dias < 0)  $sit = 'VENCIDO';
        else                                  $sit = 'VIGENTE';

        return [
            'situacion'   => $sit,
            'vigente'     => $sit === 'VIGENTE',
            'dias'        => $dias,
            'vencimiento' => $limite ? $limite->format('d/m/Y') : '',
        ];
    }

    // Se busca primero por el QR de la PIEZA (cada una lleva su certificado)
    // y, si no, por el folio o el QR de la inspección completa.
    private function buscarArnes(string $q, bool $esFolio): ?array {
        try {
            $pub   = $this->exprPublicado('arneses_sesiones', 's');
            $condS = self::condEstatusPublico('s.estatus', $pub);
            $orden = "ORDER BY (s.estatus IN ('APROBADO_CALIDAD','EMITIDO')) DESC, s.fecha DESC, s.id DESC";

            if (!$esFolio) {
                $stmt = $this->pdo->prepare(
                    "SELECT i.id_arnes, i.marca, i.modelo, i.serie, i.talla, i.norma,
                            i.resultado, i.observaciones,
                            i.vigencia     AS vigencia_iso,
                            i.fecha_retiro AS retiro_iso,
                            DATE_FORMAT(i.fecha_retiro,'%d/%m/%Y')      AS retiro,
                            DATE_FORMAT(i.fecha_fabricacion,'%d/%m/%Y') AS fabricacion,
                            COALESCE(t.nombre,'') AS tipo_nombre,
                            s.cliente, s.fecha, s.estatus, {$pub} AS publicado
                     FROM arneses_items i
                     JOIN arneses_sesiones s ON s.id = i.sesion_id
                     LEFT JOIN arneses_tipos t ON t.id = i.tipo_id
                     WHERE i.qr_codigo = ? AND {$condS} {$orden} LIMIT 1"
                );
                $stmt->execute([$q]);
                $it = $stmt->fetch();
                if ($it) {
                    $pieza = self::estadoPiezaArnes($it, $it['fecha']);
                    $datos = [
                        'titulo'       => 'Equipo de Protección contra Caídas',
                        'tipo'         => $it['tipo_nombre'] ?: 'Arnés / Línea de vida',
                        'id_arnes'     => $it['id_arnes'] ?? '',
                        'marca'        => trim(($it['marca'] ?? '') . ' ' . ($it['modelo'] ?? '')),
                        'serie'        => $it['serie'] ?? '',
                        'talla'        => $it['talla'] ?? '',
                        'norma'        => $it['norma'] ?: 'NOM-009-STPS-2011',
                        'resultado'    => $it['resultado'],
                        'cliente'      => $it['cliente'],
                        'fabricacion'  => $it['fabricacion'] ?? '',
                        'retiro'       => $it['retiro'] ?? '',
                        'fecha'        => self::fechaCorta($it['fecha']),
                        'observaciones'=> $it['observaciones'] ?? '',
                    ];

                    if (self::situacionDe($it['estatus'], $it['publicado']) !== 'emitido') return null;
                    if ($pieza['situacion'] === 'NO_APTO') {
                        return self::noVigente('arnes', 'NO_APTO', 'Equipo no apto',
                            'Este equipo resultó NO APTO en la inspección: no tiene certificado '
                          . 'vigente y debe retirarse de servicio.', $datos);
                    }
                    if ($pieza['situacion'] === 'RETIRO_VENCIDO') {
                        return self::noVigente('arnes', 'RETIRO_VENCIDO', 'Fuera de vida útil',
                            'Este equipo ya pasó su fecha de retiro obligatorio'
                          . ($datos['retiro'] !== '' ? ' (' . $datos['retiro'] . ')' : '')
                          . ', que marca el fin de su vida útil. No tiene certificado vigente '
                          . 'y debe retirarse de servicio.', $datos);
                    }
                    return [
                        'status'  => 'ok',
                        'existe'  => true,
                        'modulo'  => 'arnes',
                        'vigente' => $pieza['vigente'],
                        'dias'    => $pieza['dias'],
                        'datos'   => $datos + ['vencimiento' => $pieza['vencimiento']],
                    ];
                }
            }

            // Inspección completa (folio o QR de la sesión)
            $campo = $esFolio ? 's.control' : 's.qr_codigo';
            $stmt = $this->pdo->prepare(
                "SELECT s.id, s.cliente, s.fecha, s.estatus, {$pub} AS publicado
                 FROM arneses_sesiones s
                 WHERE {$campo} = ? AND {$condS} {$orden} LIMIT 1"
            );
            $stmt->execute([$q]);
            $ses = $stmt->fetch();
            if (!$ses) return null;

            if (self::situacionDe($ses['estatus'], $ses['publicado']) !== 'emitido') return null;

            $st = $this->pdo->prepare(
                "SELECT i.serie, i.marca, i.modelo, i.resultado,
                        i.vigencia     AS vigencia_iso,
                        i.fecha_retiro AS retiro_iso,
                        DATE_FORMAT(i.fecha_retiro,'%d/%m/%Y') AS retiro,
                        COALESCE(t.nombre,'') AS tipo_nombre
                 FROM arneses_items i
                 LEFT JOIN arneses_tipos t ON t.id = i.tipo_id
                 WHERE i.sesion_id = ? ORDER BY i.orden, i.id"
            );
            $st->execute([$ses['id']]);
            // Cada pieza dice si hoy la ampara la inspección: una no apta o con
            // el retiro vencido se señala en la lista en vez de quedar mezclada
            // con las que sí valen bajo un encabezado verde.
            $items = array_map(function ($r) use ($ses) {
                $pieza = self::estadoPiezaArnes($r, $ses['fecha']);
                return [
                    'tipo'      => $r['tipo_nombre'] ?: 'Equipo contra caídas',
                    'marca'     => trim(($r['marca'] ?? '') . ' ' . ($r['modelo'] ?? '')),
                    'serie'     => $r['serie'] ?? '',
                    'resultado' => $r['resultado'],
                    'retiro'    => $r['retiro'] ?? '',
                    'situacion' => $pieza['situacion'],
                    'vigente'   => $pieza['vigente'],
                ];
            }, $st->fetchAll());
            $vigentes = count(array_filter($items, fn($i) => $i['vigente']));

            $datos = [
                'titulo'      => 'Inspección de Equipo contra Caídas',
                'tipo'        => $items[0]['tipo'] ?? 'Equipo contra caídas',
                'cliente'     => $ses['cliente'],
                'total'       => count($items),
                'no_vigentes' => count($items) - $vigentes,
                'items'       => $items,
                'norma'       => 'NOM-009-STPS-2011',
                'fecha'       => self::fechaCorta($ses['fecha']),
            ];

            // Sin piezas capturadas (dictamen subido a mano) se valida por fecha,
            // como antes: no hay pieza de la cual decir que no vale.
            $v = calcularVigencia($ses['fecha']);
            if ($v['vigente'] && $items && $vigentes === 0) {
                return self::noVigente('arnes', 'NO_APTO', 'Inspección sin equipo amparado',
                    'Ninguna pieza de esta inspección sigue apta y vigente (no aptas o fuera de '
                  . 'vida útil), así que no hay equipo amparado. Deben retirarse de servicio.', $datos);
            }
            return [
                'status'  => 'ok',
                'existe'  => true,
                'modulo'  => 'arnes',
                'vigente' => $v['vigente'],
                'dias'    => $v['dias'],
                'datos'   => $datos + ['vencimiento' => $v['vencimiento']],
            ];
        } catch (\Throwable $e) {
            return null;
        }
    }

    // ── Personal / Capacitación ────────────────────────────
    /**
     * La CURP que ve el público: los cuatro primeros y los dos últimos
     * caracteres. Para cotejar con el documento bastan el nombre, el curso y
     * las fechas; la CURP completa de cada persona capacitada, en una página
     * sin contraseña y con códigos consecutivos, sólo servía para armar listas.
     */
    private static function curpPublica(?string $curp): string {
        $c = mb_strtoupper(trim((string)$curp), 'UTF-8');
        $n = mb_strlen($c, 'UTF-8');
        if ($n === 0) return '';
        if ($n <= 6) return str_repeat('*', $n);
        return mb_substr($c, 0, 4, 'UTF-8') . str_repeat('*', $n - 6) . mb_substr($c, -2, null, 'UTF-8');
    }

    private function buscarPersonal(string $q, bool $esFolio): ?array {
        try {
            $pub  = $this->exprPublicado('participantes_cursos', 'p');
            $cols = "p.nombre_completo, p.curp, p.empresa_nombre, p.fecha_curso, p.estatus,
                     p.capacidad, p.capacidad_na, {$pub} AS publicado,
                     c.nombre AS curso_nombre, COALESCE(c.texto_certificado,'') AS texto_certificado";
            $campo = $esFolio ? 'p.control' : 'p.qr_codigo';
            $stmt = $this->pdo->prepare(
                "SELECT {$cols}
                 FROM participantes_cursos p
                 LEFT JOIN cursos c ON c.id = p.curso_id
                 WHERE {$campo} = ? AND " . self::condEstatusPublico('p.estatus', $pub) . "
                 ORDER BY (p.estatus IN ('APROBADO_CALIDAD','EMITIDO')) DESC, p.fecha_curso DESC, p.id DESC
                 LIMIT 1"
            );
            $stmt->execute([$q]);
            $row = $stmt->fetch();
            if (!$row) return null;

            $capVal = $row['capacidad_na'] ? 'N/A' : trim($row['capacidad'] ?? '');
            $tbase  = trim($row['texto_certificado'] ?? '');
            $curso  = $tbase
                ? mb_strtoupper(str_ireplace('{capacidad}', $capVal, $tbase), 'UTF-8')
                : mb_strtoupper(trim($row['curso_nombre'] ?? ''), 'UTF-8');

            $datos = [
                'titulo'      => 'Constancia de Capacitación',
                'nombre'      => $row['nombre_completo'],
                'curp'        => self::curpPublica($row['curp']),
                'curso'       => $curso ?: '—',
                'fecha'       => self::fechaCorta($row['fecha_curso']),
            ];

            if (self::situacionDe($row['estatus'], $row['publicado']) !== 'emitido') return null;

            $v = calcularVigencia($row['fecha_curso']);
            return [
                'status'  => 'ok',
                'existe'  => true,
                'modulo'  => 'personal',
                'vigente' => $v['vigente'],
                'dias'    => $v['dias'],
                'datos'   => $datos + ['vencimiento' => $v['vencimiento']],
            ];
        } catch (\Throwable $e) {
            return null;
        }
    }
}
