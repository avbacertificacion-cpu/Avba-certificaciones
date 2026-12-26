<?php
/**
 * AVBA Certificaciones — Envío de documentos desde el portal del cliente
 *
 * El cliente elige qué documentos mandar y a qué correo; el envío sale por el
 * SMTP de AVBA configurado en el perfil principal, no por una cuenta suya.
 *
 * Seguridad: NUNCA se acepta una ruta de archivo desde el navegador. El cliente
 * manda pares (tipo, id) y aquí se resuelve el documento contra la base,
 * comprobando siempre que pertenezca a su empresa. De lo contrario bastaría con
 * cambiar una URL para hacerse enviar documentos de otro cliente.
 */

class ClienteEnvios {
    private PDO $pdo;

    /** Tope de adjuntos y de peso total, para no reventar el buzón de destino. */
    private const MAX_ADJUNTOS = 40;
    private const MAX_BYTES    = 18 * 1024 * 1024;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    /**
     * @param array $p    correo, docs[] => ['tipo'=>..., 'id'=>...], mensaje
     * @param array $usr  usuario autenticado (aporta el id_cliente)
     */
    public function enviar(array $p, array $usr): array {
        $idCliente = trim((string)($usr['id_cliente'] ?? ''));
        if ($idCliente === '') return ['status' => 'error', 'message' => 'Tu cuenta no tiene empresa asociada.'];
        if (ctype_digit($idCliente)) $idCliente = str_pad($idCliente, 5, '0', STR_PAD_LEFT);

        // ── Destinatarios ────────────────────────────────
        $destinos = [];
        foreach (preg_split('/[,;\s]+/', (string)($p['correo'] ?? '')) as $c) {
            $c = trim($c);
            if ($c === '') continue;
            if (!filter_var($c, FILTER_VALIDATE_EMAIL)) {
                return ['status' => 'error', 'message' => "Correo inválido: $c"];
            }
            $destinos[] = $c;
        }
        if (!$destinos)          return ['status' => 'error', 'message' => 'Indica al menos un correo de destino.'];
        if (count($destinos) > 5) return ['status' => 'error', 'message' => 'Máximo 5 destinatarios por envío.'];

        $docs = $p['docs'] ?? [];
        if (!is_array($docs) || !$docs) return ['status' => 'error', 'message' => 'No se indicó ningún documento.'];

        // ── Resolver documentos, siempre contra la base ──
        $adjuntos = [];   // ruta absoluta => nombre visible
        $omitidos = [];
        $bytes    = 0;
        foreach ($docs as $d) {
            $tipo = (string)($d['tipo'] ?? '');
            $id   = (int)($d['id'] ?? 0);
            if (!$tipo || !$id) continue;

            foreach ($this->resolver($tipo, $id, $idCliente) as $nombre => $rel) {
                $abs = $this->rutaLocal($rel);
                if ($abs === '') { $omitidos[] = $nombre; continue; }
                if (isset($adjuntos[$abs]))   continue;               // ya incluido
                if (count($adjuntos) >= self::MAX_ADJUNTOS) {
                    $omitidos[] = $nombre; continue;
                }
                $tam = filesize($abs) ?: 0;
                if ($bytes + $tam > self::MAX_BYTES) { $omitidos[] = $nombre; continue; }
                $adjuntos[$abs] = $this->nombreArchivo($nombre, $abs);
                $bytes += $tam;
            }
        }

        if (!$adjuntos) {
            return ['status' => 'error', 'message' =>
                'No se encontró ningún documento disponible para enviar. '
                . 'Puede que aún no se haya emitido o que ya no esté en el servidor.'];
        }

        // ── Enviar ───────────────────────────────────────
        try {
            $this->enviarCorreo($destinos, $adjuntos,
                (string)($usr['nombre'] ?? ''), trim((string)($p['mensaje'] ?? '')));
        } catch (\Throwable $e) {
            error_log('[ClienteEnvios] ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo enviar el correo: ' . $e->getMessage()];
        }

        $this->registrar($usr, $destinos, $adjuntos);

        $msg = count($adjuntos) . ' documento(s) enviado(s) a ' . implode(', ', $destinos) . '.';
        if ($omitidos) $msg .= ' No se pudieron adjuntar: ' . implode(', ', array_slice($omitidos, 0, 5))
                             . (count($omitidos) > 5 ? '…' : '') . '.';

        return ['status' => 'success', 'message' => $msg,
                'enviados' => count($adjuntos), 'omitidos' => count($omitidos)];
    }

    /**
     * Documentos de un elemento, ya comprobado que es del cliente.
     * Devuelve [nombre visible => ruta relativa o URL guardada].
     */
    private function resolver(string $tipo, int $id, string $idCliente): array {
        $like = $idCliente . '-%';
        $out  = [];

        // Crea/rellena la columna `publicado` si hace falta (una vez por petición).
        if (function_exists('ensurePublicado')) ensurePublicado($this->pdo);

        try {
            switch ($tipo) {

                case 'equipo':      // certificado + dictamen de una máquina
                    // Lo que el portal enseña: publicado o ENVIADO. Un equipo
                    // RETORNADO a Calidad sigue publicado a propósito, así que se
                    // puede mandar. Uno NO CONFORME no: el portal oculta su
                    // certificado viejo (link_cert vacío).
                    $s = $this->pdo->prepare(
                        "SELECT control, maquinaria, serie, certificado_url, dictamen_url, fecha_inspeccion
                         FROM equipos WHERE id = ? AND control LIKE ?
                          AND " . $this->visible('equipos', '', "estado = 'ENVIADO'") . "
                          AND COALESCE(estado, '') <> 'NO CONFORME'"
                    );
                    $s->execute([$id, $like]);
                    if ($r = $s->fetch(PDO::FETCH_ASSOC)) {
                        $base = $this->etiqueta($r['control'], $r['maquinaria'] ?: 'Equipo', $r['serie'], $r['fecha_inspeccion']);
                        if ($r['certificado_url']) $out["Certificado $base"] = $r['certificado_url'];
                        if ($r['dictamen_url'])    $out["Dictamen $base"]    = $r['dictamen_url'];
                    }
                    break;

                case 'accesorio':   // sesión de accesorios de izaje
                    // Un documento retirado del portal tampoco se manda por
                    // aquí: el cliente no puede reenviarse lo que ya no se le
                    // está entregando.
                    $col = columnaExiste($this->pdo, 'accesorios_sesiones', 'docs_ocultos')
                        ? 'docs_ocultos' : "'' AS docs_ocultos";
                    $s = $this->pdo->prepare(
                        "SELECT control, fecha, cert_url, informe_url, informe_cumple_url, $col
                         FROM accesorios_sesiones WHERE id = ? AND control LIKE ?
                          AND " . $this->visible('accesorios_sesiones', '', "estatus = 'EMITIDO'")
                    );
                    $s->execute([$id, $like]);
                    if ($r = $s->fetch(PDO::FETCH_ASSOC)) {
                        $base    = $this->etiqueta($r['control'], 'Accesorios', null, $r['fecha']);
                        $ocultos = array_filter(array_map('trim', explode(',', (string)($r['docs_ocultos'] ?? ''))));
                        $visible = fn(string $clave, string $campo) =>
                            !in_array($clave, $ocultos, true) && !empty($r[$campo]);
                        if ($visible('cert',    'cert_url'))           $out["Certificado $base"]    = $r['cert_url'];
                        if ($visible('informe', 'informe_url'))        $out["Reporte $base"]        = $r['informe_url'];
                        if ($visible('cumple',  'informe_cumple_url')) $out["Reporte CUMPLE $base"] = $r['informe_cumple_url'];
                    }
                    break;

                case 'arnes':       // dictamen del lote + certificado de cada pieza
                    $s = $this->pdo->prepare(
                        "SELECT id, control, fecha, dictamen_url FROM arneses_sesiones
                         WHERE id = ? AND control LIKE ?
                          AND " . $this->visible('arneses_sesiones', '', "estatus = 'EMITIDO'")
                    );
                    $s->execute([$id, $like]);
                    if ($r = $s->fetch(PDO::FETCH_ASSOC)) {
                        $base = $this->etiqueta($r['control'], 'Arneses', null, $r['fecha']);
                        if ($r['dictamen_url']) $out["Dictamen $base"] = $r['dictamen_url'];
                        $pz = $this->pdo->prepare(
                            "SELECT serie, cert_url FROM arneses_items
                             WHERE sesion_id = ? AND cert_url IS NOT NULL AND cert_url <> '' ORDER BY orden, id"
                        );
                        $pz->execute([$id]);
                        foreach ($pz->fetchAll(PDO::FETCH_ASSOC) as $n => $q) {
                            $out['Certificado ' . ($q['serie'] ?: ('pieza ' . ($n + 1)))] = $q['cert_url'];
                        }
                    }
                    break;

                case 'arnes_pieza': // certificado de una pieza suelta
                    // Sólo si su sesión ya se ve en el portal: el certificado de
                    // la pieza puede existir antes de emitir.
                    $s = $this->pdo->prepare(
                        "SELECT i.serie, i.cert_url, se.control
                         FROM arneses_items i JOIN arneses_sesiones se ON se.id = i.sesion_id
                         WHERE i.id = ? AND se.control LIKE ?
                          AND " . $this->visible('arneses_sesiones', 'se', "se.estatus = 'EMITIDO'")
                    );
                    $s->execute([$id, $like]);
                    if (($r = $s->fetch(PDO::FETCH_ASSOC)) && $r['cert_url']) {
                        $out['Certificado ' . ($r['serie'] ?: $r['control'])] = $r['cert_url'];
                    }
                    break;

                case 'personal':    // constancias de un participante
                    $s = $this->pdo->prepare(
                        "SELECT control, nombre_completo FROM participantes_cursos
                         WHERE id = ? AND control LIKE ?
                          AND " . $this->visible('participantes_cursos', '', "estatus = 'EMITIDO'")
                    );
                    $s->execute([$id, $like]);
                    if ($r = $s->fetch(PDO::FETCH_ASSOC)) {
                        $quien = $r['nombre_completo'] ?: $r['control'];
                        $dc = $this->pdo->prepare(
                            "SELECT tipo_doc, url FROM participantes_documentos
                             WHERE participante_id = ? AND COALESCE(publicado,1) = 1
                             ORDER BY fecha_generacion DESC"
                        );
                        $dc->execute([$id]);
                        $vistos = [];
                        foreach ($dc->fetchAll(PDO::FETCH_ASSOC) as $q) {
                            $t = strtoupper((string)$q['tipo_doc']);
                            if (isset($vistos[$t])) continue;   // sólo el más reciente de cada tipo
                            $vistos[$t] = true;
                            $out["$t $quien"] = $q['url'];
                        }
                    }
                    break;

                case 'pnd':         // reporte de prueba no destructiva
                    // Calidad genera el reporte antes de aprobarlo; uno
                    // rechazado o sin publicar no se manda.
                    $s = $this->pdo->prepare(
                        "SELECT control, componente, reporte_url, fecha_inspeccion FROM pnd_inspecciones
                         WHERE id = ? AND control LIKE ?
                          AND " . $this->visible('pnd_inspecciones', '', "estado = 'APROBADO'")
                    );
                    $s->execute([$id, $like]);
                    if (($r = $s->fetch(PDO::FETCH_ASSOC)) && $r['reporte_url']) {
                        $out['Reporte PND ' . $this->etiqueta($r['control'], $r['componente'] ?: '', null, $r['fecha_inspeccion'])] = $r['reporte_url'];
                    }
                    break;

                // ── Documentos que sube el propio cliente ──
                case 'doc_equipo':
                    $out = $this->docPropio('cliente_equipos_docs', 'equipo_id', 'cliente_equipos', $id, $idCliente, 'nombre');
                    break;
                case 'cert_equipo':
                    $out = $this->docPropio('cliente_equipos_cert', 'equipo_id', 'cliente_equipos', $id, $idCliente, 'tipo_cert');
                    break;
                case 'doc_personal':
                    $out = $this->docPropio('cliente_personal_docs', 'personal_id', 'cliente_personal', $id, $idCliente, 'nombre');
                    break;
                case 'cert_personal':
                    $out = $this->docPropio('cliente_personal_cert', 'personal_id', 'cliente_personal', $id, $idCliente, 'tipo_cert');
                    break;

                // ── Expediente completo de un equipo o una persona ──
                case 'expediente_equipo':
                    $out = $this->expediente('equipo', $id, $idCliente, $like);
                    break;
                case 'expediente_personal':
                    $out = $this->expediente('personal', $id, $idCliente, $like);
                    break;
            }
        } catch (\PDOException $e) {
            error_log('[ClienteEnvios] resolver ' . $tipo . ': ' . $e->getMessage());
        }

        return $out;
    }

    /**
     * Expediente completo: todo lo que el cliente tiene cargado de ese equipo o
     * persona —documentos y certificaciones— y, si el equipo está vinculado a
     * uno certificado por AVBA, también su certificado y dictamen. Es el mismo
     * conjunto que arma "Imprimir expediente", pero para enviarlo.
     */
    private function expediente(string $tipo, int $id, string $idCliente, string $like): array {
        $tabla = $tipo === 'personal' ? 'cliente_personal' : 'cliente_equipos';

        // Pertenencia primero: sin esto se podrían pedir expedientes ajenos.
        $chk = $this->pdo->prepare("SELECT * FROM `$tabla` WHERE id = ? AND id_cliente = ?");
        $chk->execute([$id, $idCliente]);
        $dueno = $chk->fetch(PDO::FETCH_ASSOC);
        if (!$dueno) return [];

        $tDocs = $tipo === 'personal' ? 'cliente_personal_docs' : 'cliente_equipos_docs';
        $tCert = $tipo === 'personal' ? 'cliente_personal_cert' : 'cliente_equipos_cert';
        $fk    = $tipo === 'personal' ? 'personal_id' : 'equipo_id';

        $out = [];

        $d = $this->pdo->prepare(
            "SELECT nombre, archivo_url FROM `$tDocs`
             WHERE `$fk` = ? AND archivo_url IS NOT NULL AND archivo_url <> ''
             ORDER BY tipo_doc, nombre"
        );
        $d->execute([$id]);
        foreach ($d->fetchAll(PDO::FETCH_ASSOC) as $n => $r) {
            $out[$this->unico($out, (string)($r['nombre'] ?: 'Documento ' . ($n + 1)))] = $r['archivo_url'];
        }

        $c = $this->pdo->prepare(
            "SELECT tipo_cert, folio, archivo_url FROM `$tCert`
             WHERE `$fk` = ? AND archivo_url IS NOT NULL AND archivo_url <> ''
             ORDER BY fecha_vigencia DESC"
        );
        $c->execute([$id]);
        foreach ($c->fetchAll(PDO::FETCH_ASSOC) as $n => $r) {
            $nombre = trim(($r['tipo_cert'] ?: 'Certificación') . ($r['folio'] ? ' ' . $r['folio'] : ''));
            $out[$this->unico($out, $nombre)] = $r['archivo_url'];
        }

        // Lo emitido por AVBA para ese equipo, si está vinculado
        if ($tipo === 'equipo' && !empty($dueno['avba_equipo_id'])) {
            foreach ($this->resolver('equipo', (int)$dueno['avba_equipo_id'], $idCliente) as $k => $v) {
                $out[$this->unico($out, $k)] = $v;
            }
        }

        return $out;
    }

    /**
     * Condición de "se ve en el portal", la misma de Auth::obtenerDatosCliente:
     * publicado, o en su estado de entregado. Antes cada tipo pedía otra cosa:
     * un equipo RETORNADO (sigue publicado a propósito) no se podía mandar
     * aunque el portal lo mostraba, y un reporte PND rechazado sí, aunque el
     * portal ya no lo enseñaba. Sin la columna `publicado` (migración que no
     * corrió) queda sólo el estado.
     */
    private function visible(string $tabla, string $alias, string $entregado): string {
        $p = $alias !== '' ? $alias . '.' : '';
        return columnaExiste($this->pdo, $tabla, 'publicado')
            ? "({$p}publicado = 1 OR {$entregado})"
            : "({$entregado})";
    }

    /** Evita que dos documentos con el mismo nombre se pisen en el correo. */
    private function unico(array $out, string $nombre): string {
        if (!isset($out[$nombre])) return $nombre;
        $i = 2;
        while (isset($out[$nombre . ' (' . $i . ')'])) $i++;
        return $nombre . ' (' . $i . ')';
    }

    /**
     * Documento cargado por el cliente. Se comprueba que su equipo o persona
     * pertenezcan a la empresa de quien pide el envío.
     */
    private function docPropio(string $tabla, string $fk, string $tablaPadre,
                               int $id, string $idCliente, string $campoNombre): array {
        $s = $this->pdo->prepare(
            "SELECT d.`$campoNombre` AS nombre, d.archivo_url
             FROM `$tabla` d
             JOIN `$tablaPadre` p ON p.id = d.`$fk`
             WHERE d.id = ? AND p.id_cliente = ?"
        );
        $s->execute([$id, $idCliente]);
        $r = $s->fetch(PDO::FETCH_ASSOC);
        if (!$r || empty($r['archivo_url'])) return [];
        return [(string)($r['nombre'] ?: 'Documento') => $r['archivo_url']];
    }

    /**
     * "AB.00042-00017-2025MX · Grúa · S/N 123". El año del folio es el de la
     * fecha del propio registro ($fecha: la de inspección en equipos y PND, la
     * de la sesión en accesorios y arneses), la misma que lleva su documento;
     * con el año en curso, un certificado de diciembre mandado en enero
     * llegaba con un folio que no era el impreso. Se pasa la de la fila y no
     * se busca por el número de control: hay folios viejos repetidos entre
     * módulos (arneses quedaba fuera de consecutivoControl) y el año sería el
     * de otro registro. Sólo sin fecha válida se busca por el control
     * (formatoFolioDe).
     */
    private function etiqueta(?string $control, string $que, ?string $serie = null, ?string $fecha = null): string {
        $partes = [];
        if ($control) {
            // Con un helpers.php anterior (sin formatoFolioDe) la fecha de más se ignora.
            if (!function_exists('formatoFolioDe'))  $partes[] = formatoFolio($control, $fecha);
            elseif (anioDeFecha($fecha) !== null)    $partes[] = formatoFolio($control, $fecha);
            else                                     $partes[] = formatoFolioDe($this->pdo, $control);
        }
        if ($que !== '') $partes[] = $que;
        if ($serie)      $partes[] = 'S/N ' . $serie;
        return implode(' · ', $partes);
    }

    /**
     * Ruta en disco de un documento a partir de la URL o ruta guardada.
     *
     * Siempre del disco, nunca por HTTP: las carpetas con documentos
     * personales (personal_cliente/docs, …) quedan cerradas al acceso web y
     * sólo se sirven por descargar.php. La base guarda la ubicación de muchas
     * formas —'uploads/…', '/uploads/…', http o https con el dominio de
     * producción (SITE_URL es http y la URL puede ser https)— y quizá un
     * enlace descargar.php?tipo=archivo&f=… (urlArchivoOriginal lo vuelve
     * 'uploads/…'): de todas se toma lo que sigue a /uploads/. Sólo archivos
     * de uploads/: antes valía cualquier archivo del proyecto, así que un
     * enlace de descargar.php adjuntaba el propio descargar.php.
     */
    private function rutaLocal(?string $url): string {
        $url = trim((string)$url);
        if ($url === '') return '';
        if (function_exists('urlArchivoOriginal')) $url = trim((string)urlArchivoOriginal($url));
        $ruta = '/' . ltrim(rawurldecode((string)(parse_url($url, PHP_URL_PATH) ?: '')), '/');
        $i    = strpos($ruta, '/uploads/');
        if ($i === false) return '';
        $rel  = substr($ruta, $i + strlen('/uploads/'));
        // Nunca salir de uploads/, ni con '..' ni con un enlace simbólico.
        if ($rel === '' || strpos($rel, '..') !== false || strpos($rel, "\0") !== false) return '';
        $base = realpath(rtrim(defined('UPLOAD_DIR') ? (string)UPLOAD_DIR : __DIR__ . '/../uploads/', '/\\'));
        $abs  = $base ? realpath($base . '/' . $rel) : false;
        if ($abs === false || !str_starts_with($abs, $base . DIRECTORY_SEPARATOR)) return '';
        return is_file($abs) ? $abs : '';
    }

    /** Nombre legible para el adjunto, conservando su extensión real. */
    private function nombreArchivo(string $etiqueta, string $abs): string {
        $ext    = strtolower(pathinfo($abs, PATHINFO_EXTENSION)) ?: 'pdf';
        $limpio = preg_replace('/[^\p{L}\p{N} ._-]+/u', '', $etiqueta);
        $limpio = trim(preg_replace('/\s+/', ' ', (string)$limpio));
        if ($limpio === '') $limpio = 'Documento';
        return mb_substr($limpio, 0, 90) . '.' . $ext;
    }

    protected function enviarCorreo(array $destinos, array $adjuntos, string $cliente, string $mensaje): void {
        if (!class_exists('\\PHPMailer\\PHPMailer\\PHPMailer')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\PHPMailer\\PHPMailer\\PHPMailer')) {
            throw new \RuntimeException('PHPMailer no disponible.');
        }

        $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
        configurarMailer($mail, $this->pdo);            // SMTP de AVBA del perfil principal
        foreach ($destinos as $d) $mail->addAddress($d);

        $n = count($adjuntos);
        $mail->Subject = 'Documentos de inspección AVBA' . ($cliente ? ' — ' . $cliente : '');
        $mail->isHTML(true);

        $lista = '';
        foreach ($adjuntos as $nombre) {
            $lista .= '<li style="font-size:13px;color:#5a6072;margin-bottom:3px">'
                    . htmlspecialchars($nombre) . '</li>';
        }
        $nota = $mensaje !== ''
            ? '<div style="margin:16px 0;padding:12px 14px;background:#f5f8fd;border-left:3px solid #185FA5;border-radius:4px">
                 <p style="font-size:13px;color:#1a1a2e;margin:0;white-space:pre-line">'
                 . htmlspecialchars($mensaje) . '</p></div>'
            : '';

        $cuerpo = '
      <p style="font-size:15px;color:#1a1a2e;margin:0 0 12px">Estimado(a),</p>
      <p style="font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 16px">'
        . ($cliente ? '<strong>' . htmlspecialchars($cliente) . '</strong> te comparte ' : 'Se te comparten ')
        . $n . ' documento(s) de inspección emitidos por AVBA Inspections.</p>'
        . $nota .
      '<ul style="margin:0 0 16px;padding-left:20px">' . $lista . '</ul>
      <p style="font-size:12px;color:#7a8494;margin:0">
        Cada documento puede verificarse escaneando el código QR que lleva impreso.
      </p>';

        $mail->Body = function_exists('plantillaCorreoHtml')
            ? plantillaCorreoHtml($this->pdo, $cuerpo)
            : $cuerpo;

        foreach ($adjuntos as $ruta => $nombre) $mail->addAttachment($ruta, $nombre);
        $mail->send();
    }

    /** Deja constancia del envío, para saber quién mandó qué y a dónde. */
    protected function registrar(array $usr, array $destinos, array $adjuntos): void {
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS cliente_envios (
                  id          INT AUTO_INCREMENT PRIMARY KEY,
                  id_cliente  VARCHAR(10)  NULL,
                  usuario     VARCHAR(100) NULL,
                  destinos    VARCHAR(500) NULL,
                  documentos  TEXT         NULL,
                  total       INT          NOT NULL DEFAULT 0,
                  fecha       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  KEY idx_cli (id_cliente)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
            $this->pdo->prepare(
                "INSERT INTO cliente_envios (id_cliente, usuario, destinos, documentos, total)
                 VALUES (?,?,?,?,?)"
            )->execute([
                $usr['id_cliente'] ?? null,
                $usr['usuario']    ?? null,
                mb_substr(implode(', ', $destinos), 0, 500),
                mb_substr(implode(' | ', array_values($adjuntos)), 0, 60000),
                count($adjuntos),
            ]);
        } catch (\Throwable $e) {
            error_log('[ClienteEnvios] registrar: ' . $e->getMessage());
        }
    }
}
