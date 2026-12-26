<?php
/**
 * AVBA Certificaciones — Módulo de Certificaciones
 *
 * Flujo de documentos:
 *   1. Se obtienen los datos del equipo de la BD
 *   2. Se genera un PDF profesional con dompdf (HTML/CSS → PDF, sin dependencias externas)
 *   3. Para el QR se descarga la imagen y se embebe como base64 en el HTML
 *   4. Si hay plantilla Word configurada, también se genera el .docx para descarga
 */

// Cargar Composer autoload solo si está disponible (no requerido para PDF con coordenadas)
if (file_exists(__DIR__ . '/../vendor/autoload.php')) {
    require_once __DIR__ . '/../vendor/autoload.php';
}

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\SMTP;
use Dompdf\Dompdf;
use Dompdf\Options;

class Certificaciones {
    private PDO $pdo;

    /**
     * Avisos de firma de lo generado en esta petición. Un documento nunca
     * lleva la firma de otra persona: si a quien firma le falta la suya, el
     * documento sale con su nombre y cargo pero sin imagen, y el aviso viaja
     * en la respuesta (aviso_firma) para que la pantalla lo diga.
     */
    private array $avisosFirma = [];

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->ensureColumnasManual();
        $this->ensureHoraInspeccion();
    }

    /** Avisos de firma acumulados; también los puede leer otro módulo que genere con pdfDesdeDatos(). */
    public function avisosFirma(): array {
        return array_values(array_unique($this->avisosFirma));
    }

    /** Agrega a una respuesta correcta los avisos de firma, si los hubo. */
    private function conAvisosFirma(array $r): array {
        $avisos = $this->avisosFirma();
        if ($avisos && ($r['status'] ?? '') === 'success') $r['aviso_firma'] = implode(' ', $avisos);
        return $r;
    }

    /**
     * Folio y año de un documento del registro: salen de SU fecha de
     * inspección (ver formatoFolio en helpers.php), no del año en curso. Con
     * el año en curso, un certificado de diciembre que se volvía a generar o a
     * enviar en enero cambiaba de folio, y el cliente se quedaba con dos
     * documentos del mismo equipo con folio distinto. Sin fecha válida queda
     * el año en curso, como antes.
     */
    private static function folioDocumento(array $d): string {
        return formatoFolio((string)($d['control'] ?? ''), $d['fecha_inspeccion'] ?? null);
    }

    private static function anioDocumento(array $d): string {
        return anioDeFecha($d['fecha_inspeccion'] ?? null) ?? date('Y');
    }

    /**
     * Hora de inicio de la inspección: la columna F del informe de la ema.
     *
     * Hasta ahora se reportaba marca_temporal, que es cuándo se GUARDÓ el
     * registro. El inspector captura al terminar —a veces horas después, a
     * veces al día siguiente—, así que esa hora casi nunca era la de inicio.
     *
     * Va en columna propia y no encima de marca_temporal, que es el sello del
     * registro y además ordena los listados: corregirla ahí movería el registro
     * de lugar en todas las pantallas y falsearía el sello. Vacía significa
     * "no se capturó", y entonces se sigue usando la marca, como siempre.
     *
     * Se crea en un constructor que corre en cada petición, para que las tres
     * pantallas que la leen la encuentren siempre.
     */
    private function ensureHoraInspeccion(): void {
        try {
            $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS hora_inspeccion TIME NULL");
        } catch (\Throwable $e) { /* columna ya existe o motor sin IF NOT EXISTS */ }
    }

    /** Columnas para el reemplazo manual del PDF (certificado/dictamen). */
    private function ensureColumnasManual(): void {
        foreach (['cert_manual_url', 'dict_manual_url'] as $col) {
            try {
                $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS {$col} VARCHAR(500) NULL");
            } catch (\Throwable $e) { /* columna ya existe o motor sin IF NOT EXISTS */ }
        }
    }

    /**
     * Reemplaza manualmente el PDF del certificado o del dictamen con un
     * archivo subido por Certificaciones. El archivo pasa a ser el que ve el
     * cliente y el que se adjunta al enviar. $tipo: 'cert' | 'dict'.
     */
    public function subirDocumentoManual(array $payload, array $file, string $usuario = ''): array {
        $id   = (int)($payload['id'] ?? $payload['fila'] ?? 0);
        $tipo = ($payload['tipo'] ?? '') === 'dict' ? 'dict' : 'cert';
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        if (empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return ['status' => 'error', 'message' => 'Selecciona un archivo PDF válido.'];
        }
        $ext = strtolower(pathinfo($file['name'] ?? '', PATHINFO_EXTENSION));
        if ($ext !== 'pdf') return ['status' => 'error', 'message' => 'El documento debe ser un PDF.'];
        if (($file['size'] ?? 0) > 20 * 1024 * 1024) {
            return ['status' => 'error', 'message' => 'El PDF no debe superar 20 MB.'];
        }

        $folio  = $datos['control'] ?? (string)$id;
        $sufijo = $tipo === 'dict' ? 'DICT' : 'CERT';
        $dir    = UPLOAD_DIR . 'certificados/';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);
        // Nombre estable por folio para el archivo manual (con la parte al azar
        // del registro si es de los nuevos: ver tokenDocumentos()).
        $nombre  = $sufijo . '_MANUAL_' . preg_replace('/[^A-Za-z0-9._-]/', '', (string)$folio)
                 . self::sufijoToken($this->tokenDocumentos($datos)) . '.pdf';
        $destino = $dir . $nombre;
        if (!move_uploaded_file($file['tmp_name'], $destino)) {
            return ['status' => 'error', 'message' => 'No se pudo guardar el PDF.'];
        }

        $rel     = 'uploads/certificados/' . $nombre;
        $urlAbs  = UPLOAD_URL . 'certificados/' . $nombre;
        $colMan  = $tipo === 'dict' ? 'dict_manual_url' : 'cert_manual_url';
        $colPub  = $tipo === 'dict' ? 'dictamen_url'    : 'certificado_url';

        // Guardar el override y actualizar la URL pública (la que ve el cliente).
        // Si el registro aún no se ha enviado, sólo se guarda el override.
        if ($datos['estado'] === 'ENVIADO') {
            $this->pdo->prepare("UPDATE equipos SET {$colMan} = ?, {$colPub} = ? WHERE id = ?")
                ->execute([$rel, $urlAbs, $id]);
        } else {
            $this->pdo->prepare("UPDATE equipos SET {$colMan} = ? WHERE id = ?")
                ->execute([$rel, $id]);
        }
        // Con qué datos estaba el registro al subirlo: si después cambian, el
        // control avisa que este PDF quedó atrás (no se puede regenerar).
        if (class_exists('Huella')) {
            Huella::emitido($this->pdo, 'equipo', $id, $tipo === 'dict' ? 'dictamen' : 'certificado',
                            $usuario, $urlAbs, 'manual');
        }

        return [
            'status'  => 'success',
            'message' => ($tipo === 'dict' ? 'Dictamen' : 'Certificado') . ' reemplazado correctamente.',
            'url'     => $urlAbs,
        ];
    }

    /**
     * Parte aleatoria y fija del nombre de los documentos de un registro.
     *
     * uploads/certificados se sirve sin sesión y los nombres eran
     * CERT_AVBA_<folio>.pdf: con el prefijo de la empresa y el consecutivo
     * cualquiera podía adivinar el certificado de otro cliente. Ahora los
     * documentos NUEVOS llevan además 16 caracteres al azar que se guardan en
     * el registro (equipos.doc_token), así que regenerar sigue escribiendo el
     * mismo nombre —de eso dependen anotarSiEsElVigente() y el portal—.
     *
     * Sólo se asigna a registros que aún no tienen ningún documento: los que
     * ya los tienen conservan su nombre de siempre, porque si cambiara, ver o
     * imprimir dejaría de reescribir el archivo que el cliente ya tiene y el
     * control de documentos lo daría por desactualizado. Los archivos viejos
     * no se renombran aquí.
     */
    private ?bool $docTokenListo = null;

    private function asegurarColumnaDocToken(): bool {
        if ($this->docTokenListo !== null) return $this->docTokenListo;
        try {
            $this->pdo->query("SELECT doc_token FROM equipos LIMIT 0");
            return $this->docTokenListo = true;
        } catch (\Throwable $e) { /* todavía no existe */ }
        try {
            $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS doc_token VARCHAR(32) NULL");
            return $this->docTokenListo = true;
        } catch (\Throwable $e) {
            error_log('[Certificaciones] doc_token: ' . $e->getMessage());
            return $this->docTokenListo = false;
        }
    }

    /** Token de nombre de los documentos del equipo ('' = nombre de siempre). */
    private function tokenDocumentos(array $datos): string {
        $id = (int)($datos['id'] ?? 0);
        if ($id <= 0 || !$this->asegurarColumnaDocToken()) return '';
        $valido = fn($t) => preg_match('/^[a-f0-9]{16}$/', (string)$t) ? (string)$t : '';
        try {
            $st = $this->pdo->prepare(
                "SELECT doc_token, certificado_url, dictamen_url, cert_manual_url, dict_manual_url FROM equipos WHERE id = ?"
            );
            $st->execute([$id]);
            $r = $st->fetch();
            if (!$r) return '';
            $tok = trim((string)($r['doc_token'] ?? ''));
            if ($tok !== '') return $valido($tok);
            foreach (['certificado_url', 'dictamen_url', 'cert_manual_url', 'dict_manual_url'] as $c) {
                if (trim((string)($r[$c] ?? '')) !== '') return '';   // ya tiene documentos: nombre de siempre
            }
            $this->pdo->prepare("UPDATE equipos SET doc_token = ? WHERE id = ? AND (doc_token IS NULL OR doc_token = '')")
                ->execute([bin2hex(random_bytes(8)), $id]);
            // Si dos peticiones lo asignan a la vez gana la primera; las dos leen la misma.
            $st = $this->pdo->prepare("SELECT doc_token FROM equipos WHERE id = ?");
            $st->execute([$id]);
            return $valido(trim((string)$st->fetchColumn()));
        } catch (\Throwable $e) {
            error_log('[Certificaciones] tokenDocumentos: ' . $e->getMessage());
            return '';
        }
    }

    /** "_<token>" para pegar al nombre del archivo, o '' si el registro conserva el nombre de siempre. */
    private static function sufijoToken(string $token): string {
        return preg_match('/^[a-f0-9]{16}$/', $token) ? '_' . $token : '';
    }

    /** Devuelve la ruta local del PDF manual si existe para ese tipo, o ''. */
    private function pdfManual(int $id, string $tipo): string {
        $col = $tipo === 'dict' ? 'dict_manual_url' : 'cert_manual_url';
        try {
            $stmt = $this->pdo->prepare("SELECT {$col} AS rel FROM equipos WHERE id = ?");
            $stmt->execute([$id]);
            $rel = (string)($stmt->fetchColumn() ?: '');
        } catch (\Throwable $e) { return ''; }
        if ($rel === '') return '';
        $abs = __DIR__ . '/../' . ltrim($rel, '/');
        return is_file($abs) ? $abs : '';
    }

    // ── Panel: datos para certificaciones ─────────────────
    public function obtenerDataCertificaciones(): array {
        $stmt = $this->pdo->query(
            "SELECT id, id AS fila,
                    DATE_FORMAT(marca_temporal, '%d/%m/%Y %H:%i') AS marca_temporal,
                    cliente, maquinaria, marca, modelo, serie, id_equipo,
                    DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y') AS fecha,
                    TIME_FORMAT(COALESCE(hora_inspeccion, marca_temporal), '%H:%i') AS hora,
                    TIME_FORMAT(hora_inspeccion, '%H:%i') AS hora_capturada,
                    correo, control,
                    DATE_FORMAT(fecha_enviado, '%d/%m/%Y %H:%i') AS enviado,
                    evidencia_url AS evidencia, direccion, capacidad, estado, motivo,
                    qr_codigo, certificado_url AS link, dictamen_url AS dictamen,
                    envio_direccion, coordenadas_envio
             FROM equipos
             WHERE estado IN ('APROBADO CALIDAD', 'ENVIADO')
             ORDER BY marca_temporal DESC"
        );
        $rows = $stmt->fetchAll();

        foreach ($rows as &$r) {
            $r['qr_url'] = $r['qr_codigo'] ? urlQR($r['qr_codigo']) : '';
        }
        unset($r);

        return $rows;
    }

    // ── Imprimir / previsualizar documento ────────────────
    public function imprimirPDF(int $id, string $tipo, bool $sinSellos = false, string $usuario = ''): array {
        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        // Con sellos es el documento oficial (y se escribe con el nombre del
        // que está en el portal): sólo de registros aprobados o enviados.
        if (!$sinSellos && ($bloqueo = $this->bloqueoDocumentos($datos)) !== null) return $bloqueo;

        try {
            $tipoPDF = ($tipo === 'dict') ? 'dictamen' : 'certificado';
            $rutaPdf = $this->resolverPdf($tipoPDF, $datos, $sinSellos);
            $urlPdf  = UPLOAD_URL . 'certificados/' . basename($rutaPdf);

            if (!$sinSellos) $this->anotarSiEsElVigente($id, $tipo, $urlPdf, $usuario);

            return $this->conAvisosFirma(['status' => 'success', 'url' => $urlPdf, 'docx' => false]);
        } catch (Exception $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        }
    }

    // ── Descargar plantilla Word procesada (.docx) ─────────
    public function descargarDocx(int $id, string $tipo): array {
        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        // El Word lleva el formato oficial y además se puede editar: mismas
        // reglas que el PDF con sellos.
        if (($bloqueo = $this->bloqueoDocumentos($datos)) !== null) return $bloqueo;

        try {
            $tipoPDF  = ($tipo === 'dict') ? 'dictamen' : 'certificado';
            $rutaDocx = $this->resolverDocx($tipoPDF, $datos);
            $urlDocx  = UPLOAD_URL . 'certificados/' . basename($rutaDocx);

            return ['status' => 'success', 'url' => $urlDocx, 'docx' => true];
        } catch (Exception $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        }
    }

    // ── Generar PDF del documento ─────────────────────────────
    // Estrategia 1: Plantilla PDF + coordenadas (calidad perfecta, PHP puro)
    // Estrategia 2: Plantilla HTML (certificado o dictamen) con mPDF
    // Estrategia 3: Microservicio VPS (LibreOffice + qpdf, plantilla Word)
    // Estrategia 4: Fallback PHPWord → mPDF (PHP puro, plantilla Word)
    public function generarPdfDesdeWord(int $id, string $tipo, string $usuario = ''): array {
        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        // Es el PDF con sellos (el mismo que se publica): sólo de registros
        // aprobados o enviados; sin QR, sólo si hay uno subido a mano.
        if (($bloqueo = $this->bloqueoDocumentos($datos, [$tipo === 'dict' ? 'dict' : 'cert'])) !== null) return $bloqueo;
        $r = $this->generarPdfDesdeWordSinAnotar($id, $tipo);
        if (($r['status'] ?? '') === 'success' && empty($r['docx'])) {
            $this->anotarSiEsElVigente($id, $tipo, (string)($r['url'] ?? ''), $usuario);
        }
        return $this->conAvisosFirma($r);
    }

    /**
     * Ver o imprimir un documento lo vuelve a generar, y el PDF con sellos se
     * escribe con el mismo nombre que el que está en el portal: si es ese, el
     * cliente ya tiene la versión de hoy, y así queda anotado en el control de
     * documentos. Un PDF subido a mano no se toca: ése no se regenera.
     */
    private function anotarSiEsElVigente(int $id, string $tipo, string $url, string $usuario): void {
        if (!class_exists('Huella') || $url === '') return;
        $esDict = $tipo === 'dict';
        if ($this->pdfManual($id, $esDict ? 'dict' : 'cert') !== '') return;
        try {
            $st = $this->pdo->prepare("SELECT " . ($esDict ? 'dictamen_url' : 'certificado_url') . " FROM equipos WHERE id = ?");
            $st->execute([$id]);
            $vigente = (string)($st->fetchColumn() ?: '');
        } catch (\Throwable $e) { return; }
        $nombre = fn($u) => basename((string)(parse_url($u, PHP_URL_PATH) ?: $u));
        if ($vigente !== '' && $nombre($vigente) === $nombre($url)) {
            Huella::emitido($this->pdo, 'equipo', $id, $esDict ? 'dictamen' : 'certificado', $usuario, $vigente);
        }
    }

    private function generarPdfDesdeWordSinAnotar(int $id, string $tipo): array {
        // Si hay un PDF reemplazado manualmente, ese manda
        $manual = $this->pdfManual($id, $tipo === 'dict' ? 'dict' : 'cert');
        if ($manual !== '') {
            return ['status' => 'success', 'url' => UPLOAD_URL . 'certificados/' . basename($manual)];
        }
        $sinQr = $this->avisoSinQr($id);
        if ($sinQr !== null) return $sinQr;
        // Intentar primero con plantilla PDF si existe
        $resultado = $this->generarPdfDesdeTemplatePdf($id, $tipo);
        if ($resultado['status'] === 'success') return $resultado;

        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        // Para dictámenes: usar plantilla HTML configurada o htmlDictamen() — NO Word
        if ($tipo === 'dict') {
            try {
                $rutaPdf = $this->resolverPdf('dictamen', $datos);
                return ['status' => 'success', 'url' => UPLOAD_URL . 'certificados/' . basename($rutaPdf)];
            } catch (\Exception $e) {
                return ['status' => 'error', 'message' => $e->getMessage()];
            }
        }

        // Para certificados: plantilla HTML + mPDF (única estrategia — sin Word)
        if (!class_exists('\\Mpdf\\Mpdf') && file_exists(__DIR__ . '/../vendor/autoload.php')) {
            require_once __DIR__ . '/../vendor/autoload.php';
        }

        // QR como base64; si falla la descarga se genera sin imagen QR
        try {
            $qrB64 = $this->descargarQrB64($datos['qr_codigo'] ?? '');
        } catch (\Exception $qrEx) {
            $qrB64 = '';
        }

        try {
            $html    = $this->renderCertTemplate($datos, $qrB64);
            $folio   = $datos['control'] ?? (string)$id;
            $rutaPdf = $this->htmlToPdfMpdf($html, $folio, 'CERT', $this->tokenDocumentos($datos));
            return ['status' => 'success', 'url' => UPLOAD_URL . 'certificados/' . basename($rutaPdf)];
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Error al generar el certificado: ' . $e->getMessage()];
        }
    }

    /**
     * Envía el .docx al microservicio VPS y guarda el PDF protegido devuelto.
     */
    private function convertirViaServicio(
        string $rutaDocx,
        string $rutaPdfProt,
        string $url,
        string $apiKey,
        string $ownerPass
    ): void {
        if (!function_exists('curl_init')) {
            throw new \RuntimeException('cURL no está disponible en este servidor.');
        }

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 90,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_POSTFIELDS     => [
                'file'       => new \CURLFile(
                                    $rutaDocx,
                                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                                    basename($rutaDocx)
                                ),
                'api_key'    => $apiKey,
                'owner_pass' => $ownerPass,
            ],
        ]);

        $response    = curl_exec($ch);
        $httpCode    = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $curlError   = curl_error($ch);
        curl_close($ch);

        if ($curlError) {
            throw new \RuntimeException('Error de conexión con el microservicio: ' . $curlError);
        }
        if ($httpCode !== 200) {
            $err = @json_decode((string)$response, true);
            throw new \RuntimeException('Microservicio error ' . $httpCode . ': ' . ($err['error'] ?? $response));
        }
        if (strpos($contentType, 'application/pdf') === false) {
            throw new \RuntimeException('Respuesta inesperada del microservicio (no es PDF).');
        }

        $rutaDir = dirname($rutaPdfProt);
        if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);
        file_put_contents($rutaPdfProt, $response);
    }

    /**
     * Candado del envío por correo de un registro.
     *
     * Con un SMTP lento el primer clic no parecía responder; un segundo clic
     * mandaba otro correo y, con «enviar credenciales» y una cuenta sin
     * estrenar, le ponía otra contraseña: la del primer correo dejaba de
     * servir. No se rechaza por ventana de tiempo, porque un reenvío legítimo
     * debe poder salir en cuanto termine el anterior. GET_LOCK se suelta solo
     * si la petición muere (la conexión no es persistente).
     */
    private const MSG_ENVIO_EN_CURSO = 'Ya hay un envío en curso de este registro. Espera a que termine antes de volver a enviarlo.';

    /**
     * Nombre del candado, en SQL (el ? es el id del equipo). GET_LOCK vale
     * para todo el servidor MariaDB, no para una base, y cada división tiene
     * su propia base con los mismos ids: sin la base en el nombre, dos
     * divisiones que enviaban a la vez el equipo 123 se bloqueaban entre sí
     * («Ya hay un envío en curso» sin motivo). MD5 deja el nombre en 54
     * caracteres como mucho, dentro del límite de 64 de MySQL, sea cual sea el
     * nombre de la base.
     */
    private const SQL_NOMBRE_CANDADO = "CONCAT('avba_envio_', MD5(COALESCE(DATABASE(), '')), '_', ?)";

    private function tomarCandadoEnvio(int $id): bool {
        try {
            $st = $this->pdo->prepare("SELECT GET_LOCK(" . self::SQL_NOMBRE_CANDADO . ", 0)");
            $st->execute([$id]);
            return (int)$st->fetchColumn() === 1;
        } catch (\Throwable $e) {
            return true;   // motor sin candados con nombre: no se bloquea el envío
        }
    }

    private function soltarCandadoEnvio(int $id): void {
        try {
            $st = $this->pdo->prepare("SELECT RELEASE_LOCK(" . self::SQL_NOMBRE_CANDADO . ")");
            $st->execute([$id]);
        } catch (\Throwable $e) { /* se suelta al cerrar la conexión */ }
    }

    /**
     * Manda los documentos al correo del registro y, si se marcó «enviar
     * credenciales», el acceso al portal. Devuelve el aviso de credenciales
     * para la pantalla ('' si no hay nada que decir).
     *
     * El usuario y la contraseña viajan SÓLO al correo de contacto de la
     * empresa (clientes.correo_contacto, del catálogo que lleva AVBA), nunca
     * a equipos.correo: ése se captura en campo y llegó a poder cambiarlo
     * cualquier cuenta, y así se tomaba la cuenta del portal de otra empresa.
     * Si todos los destinatarios del registro son contactos de la empresa,
     * las credenciales van en el mismo correo de los documentos, como
     * siempre; si no, salen en un correo aparte sólo para el contacto.
     */
    private function enviarDocumentosCliente(array $payload, array $datos, string $correo, string $tipoDocs,
                                             array $adjuntos, string $usuario): string {
        $folio   = formatoFolio((string)($datos['control'] ?? $datos['id'] ?? ''), $datos['fecha_inspeccion'] ?? null);
        $cliente = (string)($datos['cliente'] ?? '');
        $cred    = [];
        $aviso   = '';
        if (!empty($payload['enviar_credenciales'])) {
            $r     = $this->gestionarCredencialesCliente($datos, $usuario);
            $aviso = (string)($r['aviso'] ?? '');
            if (!empty($r['usuario'])) $cred = $r;
        }
        $juntas = $cred && self::soloContactos($correo, (string)$cred['correo']);

        $this->enviarCorreo($correo, $cliente, $folio, $tipoDocs, $adjuntos, $juntas ? $cred : [], $datos, $usuario);

        if ($cred && !$juntas) {
            try {
                $this->enviarCorreoCredenciales($cred, $datos, $folio, $usuario);
                $aviso = 'El acceso al portal se mandó en un correo aparte, sólo al correo de contacto de la empresa ('
                       . $cred['correo'] . '): las credenciales nunca se mandan a los destinatarios del registro.';
            } catch (\Throwable $e) {
                // Los documentos ya salieron: no se da por fallido el envío.
                $aviso = 'Los documentos se enviaron, pero el correo con el acceso al portal para ' . $cred['correo']
                       . ' no salió (' . $e->getMessage() . '). Vuelve a enviar con credenciales más tarde.';
            }
        }
        return $aviso;
    }

    /** Correos de una lista "a@x, b@y" en minúsculas, sólo los válidos y sin comillas. */
    private static function listaCorreos(string $texto): array {
        $out = [];
        foreach (preg_split('/[\s,;]+/', mb_strtolower(trim($texto))) ?: [] as $c) {
            if ($c !== '' && !str_contains($c, '"') && filter_var($c, FILTER_VALIDATE_EMAIL)) $out[$c] = true;
        }
        return array_keys($out);
    }

    /** ¿Todos los destinatarios de $correo están entre los contactos de la empresa? */
    private static function soloContactos(string $correo, string $contactos): bool {
        $dest = self::listaCorreos($correo);
        return $dest !== [] && array_diff($dest, self::listaCorreos($contactos)) === [];
    }

    /** Respuesta correcta de un envío, con los avisos (firma, credenciales) si los hubo. */
    private function respuestaEnvio(array $r, string $avisoCred): array {
        if ($avisoCred !== '') $r['aviso_credenciales'] = $avisoCred;
        return $this->conAvisosFirma($r);
    }

    // ── Generar y enviar certificado ───────────────────────
    public function generarCertEnviar(array $payload, string $usuario): array {
        ensurePublicado($this->pdo);
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        // Sólo se envía lo que Calidad ya aprobó (o ya se entregó), con su QR
        // (sin QR, sólo un PDF subido a mano): ver bloqueoDocumentos().
        if (($bloqueo = $this->bloqueoDocumentos($datos, ['cert'])) !== null) return $bloqueo;

        $correo = trim($datos['correo'] ?? '');
        if (!$correo) return ['status' => 'error', 'message' => 'El registro no tiene correo registrado.'];

        if (!$this->tomarCandadoEnvio($id)) return ['status' => 'error', 'message' => self::MSG_ENVIO_EN_CURSO, 'en_curso' => true];
        try {
            $rutaCert   = $this->resolverPdfEnvio('certificado', $id, $datos, $usuario);
            $nombreCert = basename($rutaCert);
            $urlCert    = UPLOAD_URL . 'certificados/' . $nombreCert;

            $avisoCred = $this->enviarDocumentosCliente($payload, $datos, $correo, 'certificado', [$rutaCert => $nombreCert], $usuario);
            if (class_exists('Huella')) Huella::enviado($this->pdo, 'equipo', $id, 'certificado', $usuario, $correo);

            $this->pdo->prepare(
                "UPDATE equipos SET certificado_url = ?, estado = 'ENVIADO', publicado = 1, fecha_enviado = NOW() WHERE id = ?"
            )->execute([$urlCert, $id]);

            $this->registrarEnvio($datos, $nombreCert, $usuario);
            registrarHistorial($this->pdo, $usuario, $id, 'estado', $datos['estado'], 'ENVIADO');

            return $this->respuestaEnvio(['status' => 'success', 'url' => $urlCert], $avisoCred);
        } catch (Exception $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        } finally {
            $this->soltarCandadoEnvio($id);
        }
    }

    // ── Generar y enviar certificado + dictamen ────────────
    public function generarTodoEnviar(array $payload, string $usuario): array {
        ensurePublicado($this->pdo);
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        // Sólo se envía lo que Calidad ya aprobó (o ya se entregó), con su QR
        // (sin QR, sólo un PDF subido a mano): ver bloqueoDocumentos().
        if (($bloqueo = $this->bloqueoDocumentos($datos, ['cert', 'dict'])) !== null) return $bloqueo;

        $correo = trim($datos['correo'] ?? '');
        if (!$correo) return ['status' => 'error', 'message' => 'El registro no tiene correo registrado.'];

        if (!$this->tomarCandadoEnvio($id)) return ['status' => 'error', 'message' => self::MSG_ENVIO_EN_CURSO, 'en_curso' => true];
        try {
            $rutaCert   = $this->resolverPdfEnvio('certificado', $id, $datos, $usuario);
            $nombreCert = basename($rutaCert);
            $urlCert    = UPLOAD_URL . 'certificados/' . $nombreCert;

            $rutaDict   = $this->resolverPdfEnvio('dictamen', $id, $datos, $usuario);
            $nombreDict = basename($rutaDict);
            $urlDict    = UPLOAD_URL . 'certificados/' . $nombreDict;

            $avisoCred = $this->enviarDocumentosCliente($payload, $datos, $correo, 'certificado y dictamen', [
                $rutaCert => $nombreCert,
                $rutaDict => $nombreDict,
            ], $usuario);
            if (class_exists('Huella')) {
                Huella::enviado($this->pdo, 'equipo', $id, 'certificado', $usuario, $correo);
                Huella::enviado($this->pdo, 'equipo', $id, 'dictamen', $usuario, $correo);
            }

            $this->pdo->prepare(
                "UPDATE equipos
                 SET certificado_url = ?, dictamen_url = ?, estado = 'ENVIADO', publicado = 1, fecha_enviado = NOW()
                 WHERE id = ?"
            )->execute([$urlCert, $urlDict, $id]);

            $this->registrarEnvio($datos, "{$nombreCert}, {$nombreDict}", $usuario);
            registrarHistorial($this->pdo, $usuario, $id, 'estado', $datos['estado'], 'ENVIADO');

            return $this->respuestaEnvio(['status' => 'success', 'urlCert' => $urlCert, 'urlDict' => $urlDict], $avisoCred);
        } catch (Exception $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        } finally {
            $this->soltarCandadoEnvio($id);
        }
    }

    // ── Generar y enviar solo el dictamen ─────────────────
    public function generarDictEnviar(array $payload, string $usuario): array {
        ensurePublicado($this->pdo);
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        // Sólo se envía lo que Calidad ya aprobó (o ya se entregó), con su QR
        // (sin QR, sólo un PDF subido a mano): ver bloqueoDocumentos().
        if (($bloqueo = $this->bloqueoDocumentos($datos, ['dict'])) !== null) return $bloqueo;

        $correo = trim($datos['correo'] ?? '');
        if (!$correo) return ['status' => 'error', 'message' => 'El registro no tiene correo registrado.'];

        if (!$this->tomarCandadoEnvio($id)) return ['status' => 'error', 'message' => self::MSG_ENVIO_EN_CURSO, 'en_curso' => true];
        try {
            $rutaDict   = $this->resolverPdfEnvio('dictamen', $id, $datos, $usuario);
            $nombreDict = basename($rutaDict);
            $urlDict    = UPLOAD_URL . 'certificados/' . $nombreDict;

            $avisoCred = $this->enviarDocumentosCliente($payload, $datos, $correo, 'dictamen', [$rutaDict => $nombreDict], $usuario);
            if (class_exists('Huella')) Huella::enviado($this->pdo, 'equipo', $id, 'dictamen', $usuario, $correo);

            $this->pdo->prepare(
                "UPDATE equipos SET dictamen_url = ?, estado = 'ENVIADO', publicado = 1, fecha_enviado = NOW() WHERE id = ?"
            )->execute([$urlDict, $id]);

            $this->registrarEnvio($datos, $nombreDict, $usuario);
            registrarHistorial($this->pdo, $usuario, $id, 'estado', $datos['estado'], 'ENVIADO');

            return $this->respuestaEnvio(['status' => 'success', 'url' => $urlDict], $avisoCred);
        } catch (Exception $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        } finally {
            $this->soltarCandadoEnvio($id);
        }
    }

    /**
     * Habilita los documentos en el PORTAL DEL CLIENTE sin enviar correo.
     * Genera el certificado y/o el dictamen, guarda sus URLs y marca el
     * registro como ENVIADO (que es la condición para que el equipo y sus
     * documentos aparezcan en "Mis Equipos" del portal). No manda email.
     * $tipo: 'cert' | 'dict' | 'todo' (por defecto 'todo').
     */
    public function publicarPortalCliente(array $payload, string $usuario): array {
        ensurePublicado($this->pdo);
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        // Sin 'tipo' se publica todo (antes quedaba null, con un aviso de PHP
        // que rompía el JSON de la respuesta).
        $tipo = $payload['tipo'] ?? 'todo';
        if (!in_array($tipo, ['cert', 'dict', 'todo'], true)) $tipo = 'todo';

        // Publicar marca el registro ENVIADO y deja los documentos con sellos
        // en el portal: sólo de lo que Calidad ya aprobó (o ya se entregó).
        if (($bloqueo = $this->bloqueoEstado($datos)) !== null) return $bloqueo;

        // Sin QR no se publica nada que no sea un PDF subido a mano: el
        // documento generado saldría sin con qué validarlo.
        if (trim((string)($datos['qr_codigo'] ?? '')) === ''
            && $this->pdfManual($id, 'cert') === '' && $this->pdfManual($id, 'dict') === '') {
            return ['status' => 'error', 'message' => self::MSG_SIN_QR];
        }

        $sets   = [];
        $params = [];
        $hechos = [];

        if ($tipo === 'cert' || $tipo === 'todo') {
            try {
                $ruta = $this->resolverPdfEnvio('certificado', $id, $datos, $usuario);
                $sets[]   = 'certificado_url = ?';
                $params[] = UPLOAD_URL . 'certificados/' . basename($ruta);
                $hechos[] = 'certificado';
            } catch (\Throwable $e) {
                if ($tipo === 'cert') return ['status' => 'error', 'message' => 'No se pudo generar el certificado: ' . $e->getMessage()];
                error_log('[publicarPortalCliente] cert: ' . $e->getMessage());
            }
        }
        if ($tipo === 'dict' || $tipo === 'todo') {
            try {
                $ruta = $this->resolverPdfEnvio('dictamen', $id, $datos, $usuario);
                $sets[]   = 'dictamen_url = ?';
                $params[] = UPLOAD_URL . 'certificados/' . basename($ruta);
                $hechos[] = 'dictamen';
            } catch (\Throwable $e) {
                if ($tipo === 'dict') return ['status' => 'error', 'message' => 'No se pudo generar el dictamen: ' . $e->getMessage()];
                error_log('[publicarPortalCliente] dict: ' . $e->getMessage());
            }
        }

        if (!$sets) return ['status' => 'error', 'message' => 'No se pudo generar ningún documento para publicar.'];

        $sets[] = "estado = 'ENVIADO'";
        $sets[] = "publicado = 1";
        $sets[] = 'fecha_enviado = NOW()';
        $params[] = $id;
        $this->pdo->prepare("UPDATE equipos SET " . implode(', ', $sets) . " WHERE id = ?")->execute($params);

        if (($datos['estado'] ?? '') !== 'ENVIADO') {
            registrarHistorial($this->pdo, $usuario, $id, 'estado', $datos['estado'] ?? null, 'ENVIADO');
        }

        return $this->conAvisosFirma(['status' => 'success', 'message' => 'Documentos habilitados en el portal del cliente (' . implode(' + ', $hechos) . ').']);
    }

    // ── Rechazar a calidad ─────────────────────────────────
    public function rechazarACertificacion(array $payload, string $usuario): array {
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];

        // Sólo se retorna lo que está en Certificaciones (aprobado por Calidad
        // o ya enviado). Antes se aceptaba cualquier estado: un registro
        // pendiente o no conforme pasaba a RETORNADO y salía de su flujo.
        $estado = strtoupper(trim((string)($datos['estado'] ?? '')));
        if (!in_array($estado, self::ESTADOS_CON_DOCUMENTOS, true)) {
            return ['status' => 'error', 'message' =>
                'Sólo se puede retornar a Calidad un registro aprobado por Calidad o ya enviado; éste está '
              . ($estado !== '' ? "en «{$estado}»" : 'sin estado') . '. Actualiza la lista.'];
        }

        // Se CONSERVA el QR asignado (no se libera ni se borra del equipo): al
        // volver a Calidad y presionar "Aprobar registro", ese mismo QR aparece
        // precargado, con opción de mantenerlo o cambiarlo. El QR sigue
        // reservado para este equipo (qr_codigos.usado = 1, equipo_id = id).
        // Los documentos NO se borran ni se despublica el registro: el cliente
        // conserva en su portal lo que ya recibió mientras Calidad corrige. Se
        // sustituirán solos cuando Certificaciones vuelva a emitir.
        // La condición del estado va también en el UPDATE: si otro lo cambió
        // entre la lectura y aquí, no se pisa.
        $st = $this->pdo->prepare(
            "UPDATE equipos SET estado = 'RETORNADO' WHERE id = ? AND estado IN ('APROBADO CALIDAD', 'ENVIADO')"
        );
        $st->execute([$id]);
        if ($st->rowCount() === 0) {
            return ['status' => 'error', 'message' => 'El registro cambió de estado mientras tanto. Actualiza la lista.'];
        }

        registrarHistorial($this->pdo, $usuario, $id, 'estado', $datos['estado'], 'RETORNADO');

        return ['status' => 'success'];
    }

    // ── Guardar dirección de envío ─────────────────────────
    public function guardarEnvioCert(array $payload): array {
        $id = (int) ($payload['id'] ?? $payload['fila'] ?? 0);
        if (!$id) return ['status' => 'error', 'message' => 'ID de equipo requerido.'];

        $sets   = [];
        $params = [];

        // Un campo vacío no borra lo que capturó el inspector en campo. La
        // pestaña Envío se abría en blanco (leía otra clave) y al guardar
        // mandaba '' encima de la dirección buena. Para vaciarla de verdad
        // hay que pedirlo con 'borrar' => true.
        $borrar = !empty($payload['borrar']);
        $envio  = trim((string)($payload['envio'] ?? ''));
        $coords = trim((string)($payload['coordenadas'] ?? ''));

        // Las coordenadas van como "lat, lng": el mapa las parte por la coma.
        if ($coords !== '' && !preg_match('/^-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/', $coords)) {
            return ['status' => 'error', 'message' => 'Las coordenadas deben ir como "latitud, longitud" (por ejemplo 19.4326, -99.1332).'];
        }

        if ($envio !== '' || ($borrar && array_key_exists('envio', $payload))) {
            $sets[]   = 'envio_direccion = ?';
            $params[] = $envio !== '' ? mb_substr($envio, 0, 500) : null;
        }
        if ($coords !== '' || ($borrar && array_key_exists('coordenadas', $payload))) {
            $sets[]   = 'coordenadas_envio = ?';
            $params[] = $coords !== '' ? $coords : null;
        }

        if (empty($sets)) return ['status' => 'success'];

        $params[] = $id;
        $this->pdo->prepare("UPDATE equipos SET " . implode(', ', $sets) . " WHERE id = ?")->execute($params);

        return ['status' => 'success'];
    }

    // ══════════════════════════════════════════════════════
    //  MÉTODOS PRIVADOS
    // ══════════════════════════════════════════════════════

    // ── Generar PDF desde plantilla PDF + coordenadas ────────
    // Carga la plantilla PDF como fondo, superpone los campos
    // del equipo en las coordenadas configuradas y protege el
    // resultado (solo impresión habilitada).
    /** Mensaje para quien intenta generar un documento de un registro sin QR. */
    private const MSG_SIN_QR = 'Este registro no tiene código QR asignado, y un certificado o dictamen sin QR '
        . 'no se puede validar. Retórnalo a Calidad para que lo apruebe con su QR y vuelve a generarlo.';

    /**
     * Error si el equipo no tiene QR; null si lo tiene.
     *
     * Sin QR el documento salía igual, con el recuadro de "Escanea para
     * validar" vacío —el ícono de imagen rota—, y volver a generarlo daba lo
     * mismo: el dato que falta no se arregla regenerando.
     */
    private function avisoSinQr(int $id, ?array $datos = null): ?array {
        $datos ??= $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        return trim((string)($datos['qr_codigo'] ?? '')) === ''
            ? ['status' => 'error', 'message' => self::MSG_SIN_QR, 'sin_qr' => true] : null;
    }

    /** Estados en que los documentos con sellos de un equipo ya son oficiales. */
    private const ESTADOS_CON_DOCUMENTOS = ['APROBADO CALIDAD', 'ENVIADO'];

    /**
     * ¿Se pueden generar con sellos, ver o mandar los documentos del registro?
     * null si sí; si no, la respuesta de error.
     *
     * Sólo cuando Calidad ya lo aprobó (APROBADO CALIDAD) o ya se entregó
     * (ENVIADO), y con su QR. Antes bastaba con pedirlo: un registro pendiente,
     * no conforme o retornado salía con sellos y firma, y al regenerarlo se
     * escribía encima del PDF que el cliente ya tiene en su portal.
     *
     * @param string[] $docsManual 'cert'/'dict' que, sin QR, se aceptan si ya
     *                             tienen PDF subido a mano (como al publicar en
     *                             el portal: ése no se genera). [] = QR siempre.
     */
    private function bloqueoDocumentos(array $datos, array $docsManual = []): ?array {
        if (($bloqueo = $this->bloqueoEstado($datos)) !== null) return $bloqueo;
        if (trim((string)($datos['qr_codigo'] ?? '')) === '') {
            $id = (int)($datos['id'] ?? 0);
            $todosManual = $docsManual !== [];
            foreach ($docsManual as $t) {
                if ($this->pdfManual($id, $t) === '') { $todosManual = false; break; }
            }
            if (!$todosManual) return ['status' => 'error', 'message' => self::MSG_SIN_QR, 'sin_qr' => true];
        }
        return null;
    }

    /** La parte del estado de bloqueoDocumentos(): null si el registro está aprobado o enviado. */
    private function bloqueoEstado(array $datos): ?array {
        $estado = strtoupper(trim((string)($datos['estado'] ?? '')));
        if (in_array($estado, self::ESTADOS_CON_DOCUMENTOS, true)) return null;
        return ['status' => 'error', 'message' =>
            'Este registro está ' . ($estado !== '' ? "en «{$estado}»" : 'sin estado') . ': sus documentos con sellos '
          . 'sólo se generan y se envían cuando Calidad ya lo aprobó (APROBADO CALIDAD) o ya se entregaron (ENVIADO).'];
    }

    public function generarPdfDesdeTemplatePdf(int $id, string $tipo): array {
        $datos = $this->obtenerDatosEquipo($id);
        if (!$datos) return ['status' => 'error', 'message' => 'Registro no encontrado.'];
        $sinQr = $this->avisoSinQr($id, $datos);
        if ($sinQr !== null) return $sinQr;

        // Obtener plantilla PDF y campos configurados
        $stmt = $this->pdo->prepare(
            "SELECT plantilla_cert_pdf, plantilla_dict_pdf,
                    cert_pdf_campos, dict_pdf_campos
             FROM maquinaria_tipos WHERE nombre = ? LIMIT 1"
        );
        $stmt->execute([$datos['maquinaria'] ?? '']);
        $row = $stmt->fetch();

        $colPdf    = ($tipo === 'dict') ? 'plantilla_dict_pdf'  : 'plantilla_cert_pdf';
        $colCampos = ($tipo === 'dict') ? 'dict_pdf_campos'      : 'cert_pdf_campos';

        $archivoTpl = $row[$colPdf]    ?? null;
        $camposJson = $row[$colCampos] ?? null;

        if (empty($archivoTpl)) {
            return ['status' => 'error', 'message' =>
                'No hay plantilla PDF configurada para este tipo de equipo. '
                . 'Súbela desde Calidad → Tipos de Equipo.'];
        }

        $rutaTpl = __DIR__ . '/../uploads/plantillas/' . $archivoTpl;
        if (!file_exists($rutaTpl)) {
            return ['status' => 'error', 'message' =>
                "Archivo de plantilla PDF '{$archivoTpl}' no encontrado. "
                . 'Vuelve a subirlo desde Calidad.'];
        }

        $campos = json_decode($camposJson ?: '[]', true) ?: [];

        try {
            // Cargar FPDF + FPDI (no requiere Composer, archivos incluidos en lib/)
            require_once __DIR__ . '/../lib/fpdi_loader.php';

            $rutaDir = UPLOAD_DIR . 'certificados/';
            if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

            $folio   = $datos['control'] ?? (string)($datos['id'] ?? 'doc');
            $sufijo  = strtoupper($tipo === 'dict' ? 'DICT' : 'CERT');
            $rutaPdf = $rutaDir . $sufijo . '_PDF_' . $folio . self::sufijoToken($this->tokenDocumentos($datos)) . '.pdf';

            // Detectar dimensiones de la primera página del template
            $fpiDim = new \setasign\Fpdi\Fpdi();
            $fpiDim->setSourceFile($rutaTpl);
            $tplIdx = $fpiDim->importPage(1);
            $size   = $fpiDim->getTemplateSize($tplIdx);
            $w      = $size['width'];
            $h      = $size['height'];
            $orient = ($w > $h) ? 'L' : 'P';
            unset($fpiDim);

            // Crear nuevo PDF con las mismas dimensiones
            $pdf = new \setasign\Fpdi\Fpdi($orient, 'mm', [$w, $h]);
            $pdf->SetAutoPageBreak(false);
            $pdf->SetMargins(0, 0, 0);
            $pdf->SetCreator('AVBA Certificaciones');

            // Número de páginas del template
            $pdf->setSourceFile($rutaTpl);
            $totalPaginas = $pdf->setSourceFile($rutaTpl);

            for ($p = 1; $p <= $totalPaginas; $p++) {
                $tpl = $pdf->importPage($p);
                $sz  = $pdf->getTemplateSize($tpl);
                $pdf->AddPage(($sz['width'] > $sz['height']) ? 'L' : 'P', [$sz['width'], $sz['height']]);
                // Fondo: página del PDF original
                $pdf->useTemplate($tpl, 0, 0, $sz['width'], $sz['height']);

                // Campos que van en esta página
                $valoresResueltos = $this->resolverValoresCampos($datos);

                foreach ($campos as $campo) {
                    $nombreCampo = $campo['campo'] ?? '';
                    $pagCampo    = (int)($campo['pagina'] ?? 1);
                    if (!$nombreCampo || $pagCampo !== $p) continue;

                    $x      = (float)($campo['x']      ?? 0);
                    $y      = (float)($campo['y']      ?? 0);
                    $tamano = (int)  ($campo['tamano'] ?? 10);
                    $negrita= !empty($campo['negrita']) ? 'B' : '';
                    $ancho  = (float)($campo['ancho']  ?? 0);
                    $color  = str_pad(ltrim($campo['color'] ?? '000000', '#'), 6, '0', STR_PAD_LEFT);

                    // Mapeo de nombre de fuente FPDF
                    $fuenteMap = ['Helvetica' => 'Helvetica', 'Times' => 'Times', 'Courier' => 'Courier'];
                    $fuente = $fuenteMap[$campo['fuente'] ?? ''] ?? 'Helvetica';

                    // Color de texto (hex → RGB)
                    [$r, $g, $b] = sscanf($color, '%02x%02x%02x');
                    $pdf->SetTextColor($r ?? 0, $g ?? 0, $b ?? 0);

                    if ($nombreCampo === 'qr_imagen') {
                        $qrCodigo = $valoresResueltos['qr_codigo'] ?? '';
                        if ($qrCodigo) {
                            $alto  = (float)($campo['alto'] ?? $ancho ?: 25);
                            $qrTmp = sys_get_temp_dir() . '/avba_qr_' . uniqid() . '.png';
                            $qrData = qrCodigoPngBytes($qrCodigo);
                            if ($qrData) {
                                file_put_contents($qrTmp, $qrData);
                                $pdf->Image($qrTmp, $x, $y, $ancho ?: 25, $alto);
                                @unlink($qrTmp);
                            }
                        }
                    } elseif ($nombreCampo === 'firma_inspector') {
                        $firmaRuta = $valoresResueltos['firma_ruta'] ?? '';
                        if ($firmaRuta && file_exists($firmaRuta)) {
                            $alto = (float)($campo['alto'] ?? ($ancho ?: 20));
                            $pdf->Image($firmaRuta, $x, $y, $ancho ?: 40, $alto);
                        } else {
                            // Sin firma propia el hueco queda en blanco (nunca
                            // la de otra persona) y la pantalla lo avisa.
                            $insp = trim((string)($datos['inspector'] ?? ''));
                            $this->avisosFirma[] = $insp === ''
                                ? 'El documento salió sin firma de inspector: el registro no tiene inspector asignado.'
                                : (!empty($valoresResueltos['firma_ajena'])
                                    ? 'El documento salió sin la firma del inspector (' . $insp . '): la firma registrada en su perfil es idéntica a la del Director Técnico, así que no se usó. '
                                    : 'El documento salió sin la firma del inspector (' . $insp . '): su cuenta no tiene firma registrada. ')
                                  . 'Debe subir su propia firma en su perfil de usuario (Administración → Usuarios) y volver a generar el documento.';
                        }
                    } else {
                        $valor = (string)($valoresResueltos[$nombreCampo] ?? '');
                        if ($valor === '') continue;

                        $pdf->SetFont($fuente, $negrita, $tamano);
                        pdfCell($pdf, $x, $y, $ancho, $tamano, fpdfStr($valor));
                    }
                }
            }

            file_put_contents($rutaPdf, protegerPdf($pdf->Output('S')));

            return ['status' => 'success', 'url' => UPLOAD_URL . 'certificados/' . basename($rutaPdf)];

        } catch (\Exception $e) {
            $comp = fpdiMsgCompresion($e);
            return ['status' => 'error', 'message' => $comp ?? ('Error generando PDF: ' . $e->getMessage())];
        }
    }

    /** Devuelve todos los valores resueltos para los campos de la plantilla. */
    private function resolverValoresCampos(array $datos): array {
        $fecha   = $datos['fecha_inspeccion'] ?? null;
        $fechaFmt= $fecha ? (new \DateTime($fecha))->format('d/m/Y') : '';
        $vigencia= '';
        if ($fecha) {
            $v = new \DateTime($fecha);
            $v->modify('+1 year');
            $vigencia = $v->format('d/m/Y');
        }

        // Firma del inspector del registro, buscada por su cuenta. Sin
        // inspector no hay firma: antes se tomaba la del primer inspector con
        // firma registrada, y el documento salía firmado por alguien que no
        // hizo la inspección (y la vista previa mostraba la firma real de esa
        // persona). Quien llama dibuja el hueco o avisa.
        $firmaRuta  = '';
        $firmaAjena = false;
        $inspectorUsuario = trim((string)($datos['inspector'] ?? ''));
        try {
            if ($inspectorUsuario !== '') {
                $st = $this->pdo->prepare("SELECT nombre, firma_imagen FROM usuarios WHERE usuario = ? LIMIT 1");
                $st->execute([$inspectorUsuario]);
                $row = $st->fetch();
                if (!empty($row['firma_imagen'])) {
                    // Una firma idéntica a la del titular en la cuenta de otro
                    // inspector no es suya: no se estampa (ver esFirmaDelTitular).
                    // Si el inspector ES el titular, es la suya: se decide con el
                    // mismo criterio que el dictamen (ver firmaTitularEsDelInspector).
                    if (!$this->firmaTitularEsDelInspector((string)($row['nombre'] ?: $inspectorUsuario), $inspectorUsuario)
                        && $this->esFirmaDelTitular((string)$row['firma_imagen'])) {
                        $firmaAjena = true;
                    } else {
                        $firmaRuta = __DIR__ . '/../' . ltrim((string)$row['firma_imagen'], '/');
                    }
                }
            }
        } catch (\Exception $e) {}

        return [
            // Folio y año con la fecha del registro (ver folioDocumento).
            'folio'      => self::folioDocumento($datos),
            'cliente'    => $datos['cliente']     ?? '',
            'domicilio'  => $datos['direccion']   ?? '',
            'maquinaria' => textoEstandar($datos['maquinaria'] ?? ''),
            'marca'      => $datos['marca']       ?? '',
            'modelo'     => $datos['modelo']      ?? '',
            'serie'      => $datos['serie']       ?? '',
            'id_equipo'  => $datos['id_equipo']   ?? '',
            'capacidad'  => $datos['capacidad']   ?? '',
            'fecha'      => $fechaFmt,
            'vigencia'   => $vigencia,
            'anio'       => self::anioDocumento($datos),
            'qr_codigo'  => $datos['qr_codigo']   ?? '',
            'firma_ruta' => $firmaRuta,
            'firma_ajena' => $firmaAjena,
        ];
    }

    private function obtenerDatosEquipo(int $id): ?array {
        $stmt = $this->pdo->prepare("SELECT * FROM equipos WHERE id = ?");
        $stmt->execute([$id]);
        $datos = $stmt->fetch();
        if (!$datos) return null;

        // Textos como deben imprimirse, aunque se hayan guardado antes del
        // texto estándar: "ZúñIGA" → "ZUÑIGA", y la dirección con su formato
        // ("…, JALISCO, C.P. 45659, MEXICO"). La maquinaria no: con ese nombre
        // se buscan plantilla, checklist y normas en el catálogo.
        foreach (['cliente','marca','modelo','serie','id_equipo','capacidad'] as $c) {
            if (isset($datos[$c]) && is_string($datos[$c])) $datos[$c] = textoEstandar($datos[$c]);
        }
        if (!empty($datos['direccion'])) $datos['direccion'] = direccionImprimible($datos['direccion']);

        // Formatear fecha
        if ($datos['fecha_inspeccion']) {
            $datos['fecha_fmt'] = (new DateTime($datos['fecha_inspeccion']))->format('d/m/Y');
        } else {
            $datos['fecha_fmt'] = '';
        }
        $datos['qr_url'] = $datos['qr_codigo'] ? urlQR($datos['qr_codigo']) : '';

        return $datos;
    }

    /**
     * Resuelve la plantilla Word correcta y devuelve la ruta al .docx procesado.
     *
     * $tipo:     'certificado' | 'dictamen'
     * $contexto: 'impresion' | 'envio'
     *
     * Lanza RuntimeException si la plantilla no está configurada o el archivo no existe.
     */
    private function resolverDocx(string $tipo, array $datos, string $contexto = 'impresion'): string {
        $colMap = [
            'certificado_impresion' => 'plantilla_cert',
            'dictamen_impresion'    => 'plantilla_dict',
            'certificado_envio'     => 'plantilla_cert_envio',
            'dictamen_envio'        => 'plantilla_dict_envio',
        ];

        $col = $colMap["{$tipo}_{$contexto}"]
             ?? throw new \RuntimeException("Combinación de tipo/contexto no válida: {$tipo}/{$contexto}.");

        $stmt = $this->pdo->prepare("SELECT `{$col}` AS archivo FROM maquinaria_tipos WHERE nombre = ? LIMIT 1");
        $stmt->execute([$datos['maquinaria'] ?? '']);
        $row = $stmt->fetch();

        $maquinaria = $datos['maquinaria'] ?? '(desconocido)';
        $archivo    = $row['archivo'] ?? null;

        if (empty($archivo)) {
            throw new \RuntimeException(
                "No hay plantilla configurada para '{$tipo}' ({$contexto}) " .
                "en el tipo de equipo '{$maquinaria}'. " .
                "Sube el archivo .docx desde el panel de Calidad → Tipos de Equipo."
            );
        }

        $rutaPlantilla = __DIR__ . '/../uploads/plantillas/' . $archivo;
        if (!file_exists($rutaPlantilla)) {
            throw new \RuntimeException(
                "El archivo de plantilla '{$archivo}' no se encontró en el servidor. " .
                "Vuelve a subir la plantilla desde el panel de Calidad."
            );
        }

        return $this->procesarPlantillaDocx($rutaPlantilla, $datos, $tipo);
    }

    /**
     * Aplica sustitución de etiquetas sobre la plantilla .docx sin tocar el formato.
     *
     * Etiquetas de texto: ${folio} ${cliente} ${domicilio} ${maquinaria}
     *   ${marca} ${modelo} ${serie} ${id_equipo} ${capacidad}
     *   ${fecha} ${vigencia} ${qr_codigo} ${anio}
     *
     * Etiqueta de imagen QR: ${qr_imagen}  → inserta la imagen real del QR
     *
     * Para dictamen (fila de tabla a clonar):
     *   ${item_seccion} ${item_descripcion} ${item_valor}
     *
     * Devuelve la ruta al .docx procesado guardado en uploads/certificados/.
     */
    private function procesarPlantillaDocx(string $rutaPlantilla, array $datos, string $tipo): string {
        if (!class_exists('\PhpOffice\PhpWord\TemplateProcessor')) {
            if (file_exists(__DIR__ . '/../vendor/autoload.php')) {
                require_once __DIR__ . '/../vendor/autoload.php';
            } else {
                throw new \RuntimeException('PHPWord no disponible (vendor/ no instalado).');
            }
        }

        $processor = new \PhpOffice\PhpWord\TemplateProcessor($rutaPlantilla);

        // Calcular vigencia (1 año desde la inspección)
        $vigencia = '';
        if (!empty($datos['fecha_inspeccion'])) {
            $fv = new DateTime($datos['fecha_inspeccion']);
            $fv->modify('+1 year');
            $vigencia = $fv->format('d/m/Y');
        }

        // ── Etiquetas de texto ────────────────────────────────
        // IMPORTANTE: PhpWord escapa XML internamente, pasar texto plano (sin htmlspecialchars).
        // qr_codigo NO se incluye aquí — se reemplaza como imagen más abajo.
        $vars = [
            'folio'      => self::folioDocumento($datos),   // año de la inspección
            'cliente'    => $datos['cliente']    ?? '',
            'domicilio'  => $datos['direccion']  ?? '',
            'maquinaria' => textoEstandar($datos['maquinaria'] ?? ''),
            'marca'      => $datos['marca']      ?? '',
            'modelo'     => $datos['modelo']     ?? '',
            'serie'      => $datos['serie']      ?? '',
            'id_equipo'  => $datos['id_equipo']  ?? '',
            'capacidad'  => $datos['capacidad']  ?? '',
            'fecha'      => $datos['fecha_fmt']  ?? '',
            'vigencia'   => $vigencia,
            'anio'       => self::anioDocumento($datos),
        ];
        foreach ($vars as $key => $val) {
            try { $processor->setValue($key, (string)$val); } catch (\Exception $e) { /* placeholder no existe */ }
        }

        // ── QR como imagen ────────────────────────────────────
        // Soporta ${qr_codigo} y ${qr_imagen} como placeholders de imagen.
        // Si falla la descarga, cae a texto como último recurso.
        // ── QR como imagen (obligatorio — documento oficial) ─
        $qrTemp   = null;
        $qrCodigo = $datos['qr_codigo'] ?? '';
        if (!$qrCodigo) {
            throw new \RuntimeException(
                'El registro no tiene código QR asignado. ' .
                'Verifica el registro en la base de datos.'
            );
        }

        $qrTemp    = sys_get_temp_dir() . '/avba_qr_' . md5($qrCodigo) . '.png';
        $qrContent = qrCodigoPngBytes($qrCodigo);

        if ($qrContent === '') {
            throw new \RuntimeException('No se pudo generar la imagen del código QR.');
        }

        file_put_contents($qrTemp, $qrContent);
        $imgParams = ['path' => $qrTemp, 'width' => 100, 'height' => 100, 'ratio' => false];

        // Soporta ${qr_codigo} y ${qr_imagen} como placeholders en la plantilla
        try { $processor->setImageValue('qr_codigo', $imgParams); } catch (\Exception $e) {}
        try { $processor->setImageValue('qr_imagen', $imgParams); } catch (\Exception $e) {}

        // ── Checklist para dictamen (clonar filas de tabla) ───
        if ($tipo === 'dictamen') {
            $stmtItems = $this->pdo->prepare(
                "SELECT ci.descripcion, ic.valor,
                        COALESCE(cs.nombre, ci.seccion) AS seccion_nombre
                 FROM inspeccion_checklist ic
                 INNER JOIN checklist_items ci
                        ON ci.tag = ic.tag
                       AND ci.maquinaria_tipo_id = (
                             SELECT id FROM maquinaria_tipos WHERE nombre = ? LIMIT 1
                           )
                 LEFT JOIN checklist_secciones cs
                        ON cs.maquinaria_tipo_id = ci.maquinaria_tipo_id
                       AND cs.codigo = ci.seccion
                 WHERE ic.equipo_id = ?
                 ORDER BY ci.seccion, ci.orden"
            );
            $stmtItems->execute([$datos['maquinaria'] ?? '', $datos['id']]);
            $items = $stmtItems->fetchAll();

            if (!empty($items)) {
                try {
                    $processor->cloneRow('item_descripcion', count($items));
                    foreach ($items as $i => $item) {
                        $n     = $i + 1;
                        $val   = $item['valor'] ?? '';
                        $label = match ($val) {
                            'C'  => 'CONFORME',
                            'NC' => 'NO CONFORME',
                            'NA' => 'N/A',
                            default => '—',
                        };
                        $processor->setValue("item_seccion#{$n}",     (string)($item['seccion_nombre'] ?? ''));
                        $processor->setValue("item_descripcion#{$n}", (string)($item['descripcion']    ?? ''));
                        $processor->setValue("item_valor#{$n}",       $label);
                    }
                } catch (\Exception $e) {
                    // No hay tabla de checklist en la plantilla
                }
            }
        }

        // ── Guardar .docx procesado ───────────────────────────
        $folio   = $datos['control'] ?? (string)($datos['id'] ?? 'doc');
        $nombre  = strtoupper($tipo) . '_AVBA_' . $folio . self::sufijoToken($this->tokenDocumentos($datos)) . '.docx';
        $rutaDir = UPLOAD_DIR . 'certificados/';
        if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

        $destino = $rutaDir . $nombre;
        $processor->saveAs($destino);

        if ($qrTemp && file_exists($qrTemp)) @unlink($qrTemp);

        return $destino;
    }

    // ══════════════════════════════════════════════════════
    //  GENERACIÓN PDF con dompdf (sin dependencias externas)
    // ══════════════════════════════════════════════════════

    /**
     * Genera el PDF final a partir de los datos del equipo.
     * No requiere plantilla Word — usa una plantilla HTML/CSS mantenida en código.
     */
    /**
     * Genera el documento a partir de un arreglo de datos, sin pasar por la
     * tabla de equipos.
     *
     * El expediente de servicios directos lleva sus propias tablas, pero el
     * certificado que emite es el mismo de siempre: mismas plantillas, mismas
     * normas, mismo sello. En vez de copiar el renderizador entero se le
     * entrega aquí la fila ya armada, con las mismas claves que usa la
     * plantilla.
     *
     * @param array $datos  fila con las claves de equipos (control, cliente, …)
     * @param array $items  renglones del checklist, para el dictamen
     * @return string       ruta absoluta al PDF
     */
    public function pdfDesdeDatos(array $datos, string $tipo = 'certificado', array $items = []): string {
        // La fila no es de `equipos` (su id es de otra tabla): el token del
        // nombre lo pone el llamador en 'doc_token' si quiere uno; aquí no se
        // busca ni se guarda nada en equipos.
        $token = preg_match('/^[a-f0-9]{16}$/', (string)($datos['doc_token'] ?? '')) ? (string)$datos['doc_token'] : '';
        return $this->resolverPdf($tipo, $datos, false, $items, $token);
    }

    /**
     * @param ?string $token  parte al azar del nombre; null = la del equipo
     *                        (tokenDocumentos), '' = nombre de siempre.
     */
    private function resolverPdf(string $tipo, array $datos, bool $sinSellos = false, ?array $itemsPre = null, ?string $token = null): string {
        if (trim((string)($datos['qr_codigo'] ?? '')) === '') throw new \RuntimeException(self::MSG_SIN_QR);
        $token ??= $this->tokenDocumentos($datos);
        // Asegurar que mPDF esté disponible
        if (!class_exists('\\Mpdf\\Mpdf') && file_exists(__DIR__ . '/../vendor/autoload.php')) {
            require_once __DIR__ . '/../vendor/autoload.php';
        }

        // QR como base64; si falla se continúa sin él
        try {
            $qrB64 = $this->descargarQrB64($datos['qr_codigo'] ?? '');
        } catch (\Exception $qrEx) {
            $qrB64 = '';
        }

        if ($tipo === 'dictamen') {
            // Con los renglones ya dados no se consulta la tabla de equipos:
            // los datos pueden venir de otro expediente.
            $items         = $itemsPre !== null
                ? $itemsPre
                : $this->obtenerChecklistEquipo((int)($datos['id'] ?? 0), $datos['maquinaria'] ?? '');
            $plantillaHtml = $this->obtenerPlantillaDictHtml($datos['maquinaria'] ?? '');
            $sufijo        = $sinSellos ? 'PRINT_DICT' : 'DICT';

            if ($plantillaHtml) {
                $html = $this->renderDictamenHtmlTemplate($plantillaHtml, $datos, $qrB64, $items, $sinSellos);
                return $this->htmlToPdfMpdf($html, $datos['control'] ?? (string)($datos['id'] ?? 'doc'), $sufijo, $token);
            }

            // Fallback: dictamen programático
            $html = $this->htmlDictamen($datos, $qrB64, $items);
            return $this->htmlAPdf($html, $datos['control'] ?? (string)($datos['id'] ?? 'doc'), $tipo, $token);
        }

        // Certificado: usar plantilla HTML + mPDF
        $sufijo = $sinSellos ? 'PRINT_CERT' : 'CERT';
        $html   = $this->renderCertTemplate($datos, $qrB64, $sinSellos);
        return $this->htmlToPdfMpdf($html, $datos['control'] ?? (string)($datos['id'] ?? 'doc'), $sufijo, $token);
    }

    /** Lee el archivo de plantilla HTML para dictamen configurado en maquinaria_tipos. */
    private function obtenerPlantillaDictHtml(string $maquinaria): ?string {
        if (!$maquinaria) return null;
        $stmt = $this->pdo->prepare(
            "SELECT plantilla_dict_html FROM maquinaria_tipos WHERE nombre = ? LIMIT 1"
        );
        $stmt->execute([$maquinaria]);
        $row = $stmt->fetch();
        return !empty($row['plantilla_dict_html']) ? $row['plantilla_dict_html'] : null;
    }

    /** Construye HTML de tabla de prueba de carga a partir de array JSON. */
    private function buildPruebaCargaHtml(?array $datos): string {
        if (empty($datos)) return '';
        $plantilla = $datos['plantilla'] ?? '';
        unset($datos['plantilla']);
        if (empty($datos)) return '';

        $html = "<table style='width:100%;border-collapse:collapse;font-size:10px;margin:12px 0'>\n"
              . "<thead><tr style='background:#0B2545;color:#fff'>\n"
              . "<th style='padding:5px;border:1px solid #999;text-align:left'>Tipo de Prueba</th>\n";

        $primeraFila = reset($datos);
        if (is_array($primeraFila)) {
            foreach ($primeraFila as $col => $val) {
                $html .= "<th style='padding:5px;border:1px solid #999;text-align:center'>{$col}</th>\n";
            }
        }
        $html .= "</tr></thead><tbody>\n";

        $bg = 0;
        foreach ($datos as $tipoFila => $cols) {
            if (!is_array($cols)) continue;
            $bgColor = ($bg++ % 2 === 0) ? '#f9fafb' : '#fff';
            $html .= "<tr style='background:{$bgColor}'>\n"
                   . "<td style='padding:5px;border:1px solid #ddd;font-weight:600'>{$tipoFila}</td>\n";
            foreach ($cols as $valor) {
                $html .= "<td style='padding:5px;border:1px solid #ddd;text-align:center'>" . htmlspecialchars($valor, ENT_QUOTES, 'UTF-8') . "</td>\n";
            }
            $html .= "</tr>\n";
        }
        $html .= "</tbody></table>";
        return $html;
    }

    /**
     * Carga la plantilla HTML de dictamen y sustituye tokens {campo} con los datos reales.
     * Tokens soportados: {folio} {cliente} {domicilio} {tipo_maquinaria} {capacidad}
     *   {marca} {modelo} {no_serie} {no_identificacion} {fecha_inspeccion} {vigencia}
     *   {qr_imagen} {checklist_rows} {prueba_carga} {numero_inspector}
     *   {{normas_acreditadas}} {{normas_referencia}}
     */
    private function renderDictamenHtmlTemplate(string $archivo, array $d, string $qrB64, array $items, bool $sinSellos = false): string {
        $templatePath = __DIR__ . '/../' . $archivo;
        if (!file_exists($templatePath)) {
            return $this->htmlDictamen($d, $qrB64, $items);
        }

        // El HTML con fotos e imágenes base64 supera el límite de retroceso por defecto (1M).
        // Se sube antes de cualquier preg_replace para que ninguna transformación devuelva null.
        $prevBacktrack = (int) ini_get('pcre.backtrack_limit');
        ini_set('pcre.backtrack_limit', 10000000);

        $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');

        $vigencia = '';
        if (!empty($d['fecha_inspeccion'])) {
            try {
                $fv = new \DateTime($d['fecha_inspeccion']);
                $fv->modify('+1 year');
                $vigencia = $fv->format('d/m/Y');
            } catch (\Exception $ex) {}
        }

        // Construir normas desde maquinaria_tipos
        [$normasAcredHtml, $normasRefHtml] = $this->obtenerNormasHtml($d['maquinaria'] ?? '');

        $folio = $e(self::folioDocumento($d));

        // Obtener número, nombre y firma del inspector
        $numeroInspector  = '';
        $nombreInspector  = '';
        $firmaInspectorImg = '';
        $firmaInspectorAjena = false;
        if (!empty($d['inspector'])) {
            $stmt = $this->pdo->prepare("SELECT id, nombre, firma_imagen FROM usuarios WHERE usuario = ? LIMIT 1");
            $stmt->execute([$d['inspector']]);
            $usr = $stmt->fetch();
            if ($usr) {
                $numeroInspector = (string)$usr['id'];
                $nombreInspector = $usr['nombre'] ?? '';
                $firmaUrl = $usr['firma_imagen'] ?? '';
                $cuentaInsp  = (string)$d['inspector'];
                $nombreBusca = $nombreInspector ?: $cuentaInsp;
                // Respaldo en archivo sólo para el titular y con criterio estricto
                // (nombre completo o su propia cuenta): con "contiene marcos
                // gonzalez" bastaba que otro inspector se llamara parecido para
                // salir con la firma ajena (ver puedeUsarFirmaArchivoTitular).
                if (!$firmaUrl && $this->puedeUsarFirmaArchivoTitular($nombreBusca, $cuentaInsp)) {
                    $firmaUrl = self::FIRMANTE_TITULAR['firma'];
                }
                // En la cuenta de cualquier otro inspector, una firma idéntica a
                // la del titular no es suya (el archivo del sustituto era una
                // copia byte por byte): no se estampa y se avisa. Si el inspector
                // es el titular, la firma de su cuenta es suya aunque sea idéntica
                // al archivo del titular (ver firmaTitularEsDelInspector).
                if ($firmaUrl && !$this->firmaTitularEsDelInspector($nombreBusca, $cuentaInsp)
                    && $this->esFirmaDelTitular((string)$firmaUrl)) {
                    $firmaUrl = '';
                    $firmaInspectorAjena = true;
                }
                if ($firmaUrl) {
                    $localPath = __DIR__ . '/../' . ltrim($firmaUrl, '/');
                    if (file_exists($localPath)) {
                        $ext  = strtolower(pathinfo($localPath, PATHINFO_EXTENSION));
                        $mime = $ext === 'png' ? 'image/png' : 'image/jpeg';
                        $b64  = base64_encode(file_get_contents($localPath));
                        $firmaInspectorImg = "<img src='data:{$mime};base64,{$b64}' style='max-width:120px;max-height:50px;object-fit:contain;'>";
                    }
                }
            }
        }

        // Quién revisa y autoriza (Aprobado Por): nunca el mismo que inspeccionó.
        $resp = $this->resolverResponsable($nombreInspector, (string)($d['inspector'] ?? ''));
        $nombreResponsable   = $resp['nombre'];
        $cargoResponsable    = $resp['cargo'];
        $firmaResponsableImg = $resp['firma_img'];

        // Sin sellos no se imprime ninguna firma, así que no hay nada que avisar.
        if (!$sinSellos) {
            if ($resp['aviso'] !== '') $this->avisosFirma[] = $resp['aviso'];
            if ($firmaInspectorImg === '') {
                $quienInsp = $nombreInspector ?: (string)($d['inspector'] ?? '');
                $this->avisosFirma[] = trim((string)($d['inspector'] ?? '')) === ''
                    ? 'El dictamen salió sin firma de inspector: el registro no tiene inspector asignado.'
                    : ($firmaInspectorAjena
                        ? 'El dictamen salió sin la firma del inspector (' . $quienInsp . '): la firma registrada en su perfil es idéntica a la del Director Técnico, así que no se usó. '
                        : 'El dictamen salió sin la firma del inspector (' . $quienInsp . '): su cuenta no tiene firma registrada. ')
                      . 'Debe subir su propia firma en su perfil de usuario (Administración → Usuarios) y volver a generar el dictamen.';
            }
        }

        // La tabla del token {prueba_carga} sigue la misma regla que la sección:
        // sin las dos pruebas capturadas no se imprime nada.
        $pruebaCargaHtml = '';
        if (!empty($d['prueba_carga'])) {
            $pcTok = json_decode($d['prueba_carga'], true) ?? [];
            if ($this->pruebaCargaSuficiente($pcTok)) {
                $pruebaCargaHtml = $this->buildPruebaCargaHtml($pcTok);
            }
        }

        $horquillas = !empty($d['horquillas']) ? (json_decode($d['horquillas'], true) ?? []) : [];

        $map = [
            '{folio}'             => $folio,
            '{cliente}'           => $e($d['cliente']    ?? ''),
            '{domicilio}'         => $e($d['direccion']  ?? ''),
            '{tipo_maquinaria}'   => $e(textoEstandar($d['maquinaria'] ?? '')),
            '{capacidad}'         => $e($d['capacidad']  ?? ''),
            '{marca}'             => $e($d['marca']       ?? ''),
            '{modelo}'            => $e($d['modelo']      ?? ''),
            '{no_serie}'          => $e($d['serie']       ?? ''),
            '{no_identificacion}' => $e($d['id_equipo']  ?? ''),
            '{fecha_inspeccion}'  => $e($d['fecha_fmt']  ?? ''),
            '{vigencia}'          => $e($vigencia),
            '{qr_imagen}'         => $qrB64,
            '{checklist_rows}'    => $this->buildDictamenChecklistRows($items),
            '{prueba_carga}'      => $pruebaCargaHtml,
            '{numero_inspector}'   => $e($numeroInspector),
            '{nombre_inspector}'   => $e($nombreInspector),
            '{firma_inspector_img}'  => $sinSellos ? '' : $firmaInspectorImg,
            '{firma_responsable_img}' => $sinSellos ? '' : $firmaResponsableImg,
            '{nombre_responsable}'   => $e($nombreResponsable),
            '{cargo_responsable}'    => $e($cargoResponsable),
            '{horquilla_marca}'      => $e($horquillas['marca']           ?? ''),
            '{horquilla_serie}'      => $e($horquillas['serie']           ?? ''),
            '{horquilla_capacidad}'  => $e($horquillas['capacidad']       ?? ''),
            '{horquilla_cg}'         => $e($horquillas['centro_gravedad'] ?? ''),
            '{{normas_acreditadas}}' => $normasAcredHtml,
            '{{normas_referencia}}'  => $normasRefHtml,
            '{anexo_acreditacion}'   => $e(textoAnexoAcreditacion()),
            '{numero_acreditacion}'  => $e(numeroAcreditacion()),
        ];

        $html = file_get_contents($templatePath);
        // Las horquillas son opcionales: un telehandler puede traer canastilla,
        // pluma o cucharón en su lugar. Si el inspector no las habilitó, el
        // apartado se recorta entero en vez de salir en blanco.
        $html = $this->recortarBloqueHorquillas($html, $d);
        $html = $this->aplicarPruebaHidrostatica($html, $d, true);
        $html = str_replace(array_keys($map), array_values($map), $html);

        // Inyectar fotos reales sobre los divs foto-placeholder
        // La prueba de carga se resuelve antes que las fotos: si la sección no va,
        // la evidencia dispone del hueco que deja.
        $pcDatos = !empty($d['prueba_carga']) ? (json_decode($d['prueba_carga'], true) ?? []) : [];
        $hayPc   = $this->pruebaCargaSuficiente($pcDatos);
        $html = $this->inyectarFotosDictamen($html, $d['evidencia_url'] ?? '', $hayPc);

        // Prueba de carga: primero se decide si la sección va o no, y sólo
        // entonces se rellena. Al revés se rellenaría un bloque que se va a
        // cortar, y —peor— sin datos quedaban a la vista los marcadores {…} de
        // la plantilla, porque la inyección ni siquiera llegaba a ejecutarse.
        $html = $this->recortarBloquePruebaCarga($html, $pcDatos);
        if ($hayPc) {
            $html = $this->inyectarPruebaCargaDictamen($html, $pcDatos, $d, basename($archivo));
        }

        // Páginas técnicas por tipo de equipo: metodología y normas, criterios
        // y checklist, seguridad en la operación, y el cierre con la validación.
        if (!class_exists('DictamenAnexos')) require_once __DIR__ . '/DictamenAnexos.php';
        $html = DictamenAnexos::insertar($this->pdo, $html, basename($archivo), $d, $items, $qrB64);

        // Ajuste para mPDF:
        // 0. Reparar tabla .hdr sin cerrar: algunas plantillas dejan el <td class="hdr-logos">
        //    y la tabla .hdr abiertos antes de .gold-bar (los navegadores lo toleran, pero
        //    mPDF no flushea la tabla y genera el PDF en blanco). Solo se aplica si las
        //    etiquetas <table> están desbalanceadas, de modo que es idempotente.
        if (substr_count($html, '<table') !== substr_count($html, '</table>')) {
            $html = preg_replace(
                '#(<td class="hdr-logos"[\s\S]*?</table>)(\s*)(<div class="gold-bar">)#',
                '$1</td></tr></table>$2$3',
                $html
            );
        }

        // 1. Quitar los @import de la hoja de estilos.
        //    Las plantillas importan Inter y Montserrat, que ahora se sirven desde
        //    assets/fonts/ y ya no desde Google —antes mPDF intentaba la petición
        //    HTTP, fallaba y dejaba el PDF en blanco—. El @import se sigue quitando
        //    porque mPDF no puede usar un woff2 de todos modos: el dictamen se
        //    compone con su tipografía incrustada (DejaVu) y la importación sólo le
        //    daría trabajo de más. Las tipografías locales son para la
        //    previsualización en el navegador.
        $html = preg_replace('/@import\s+url\([^)]*\)\s*;?/i', '', $html);

        // 2. Corregir propiedades CSS no soportadas: overflow:hidden recorta a altura 0,
        //    min-height se maneja diferente, box-shadow/text-shadow no existen en mPDF
        $override = '<style>
body { background:#fff!important; }
.page {
    box-shadow:none!important;
    margin:0!important;
    overflow:visible!important;
    min-height:0!important;
    width:100%!important;
}
* { text-shadow:none!important; }
</style>';
        $result = str_replace('</head>', $override . '</head>', $html);

        ini_set('pcre.backtrack_limit', $prevBacktrack);
        return $result;
    }

    /**
     * Extrae las columnas de datos del <thead class="pc-thead-row"> de la plantilla
     * y las traduce al id de campo del JSON (peso, radio, altura, resultado, …).
     * Se omite la primera columna ("Prueba"). Devuelve [] si no encuentra la tabla.
     */
    private function columnasPcTabla(string $html): array {
        if (!preg_match('/<thead>\s*<tr class="pc-thead-row">(.*?)<\/tr>\s*<\/thead>/s', $html, $m)) {
            return [];
        }
        if (!preg_match_all('/<th\b[^>]*>(.*?)<\/th>/s', $m[1], $ths) || empty($ths[1])) {
            return [];
        }
        $campos = [];
        foreach (array_slice($ths[1], 1) as $thHtml) {   // omitir la columna "Prueba"
            // Quitar el subtítulo (<span class="pc-thead-sub">…</span>) y etiquetas
            $txt = preg_replace('/<span class="pc-thead-sub">.*?<\/span>/s', '', $thHtml);
            $txt = $this->normalizarTexto(strip_tags($txt));
            $campos[] = $this->pcCampoDeEncabezado($txt);
        }
        return $campos;
    }

    /**
     * Ángulo y altura de una fila de prueba de carga, a partir del radio y la
     * longitud de pluma capturados.
     *
     * Es la misma cuenta para los cuatro renglones, principal y auxiliar: la
     * pluma es la hipotenusa y el radio el cateto horizontal, así que
     * α = arccos(radio / pluma) y h = raíz(pluma² − radio²).
     *
     * El auxiliar se midió un tiempo como si colgara de un plumín montado en la
     * punta de la pluma, sumándole la altura que ésta ya traía. Está mal para
     * cómo se mide en campo: el radio del auxiliar se toma igual que el del
     * principal —desde el centro de giro— y la longitud es la de la MISMA
     * pluma. Aquella cuenta daba alturas mayores que la propia pluma, que es
     * geométricamente imposible: con 25 m de pluma no se iza a 44 m.
     *
     * @return array{angulo:?float, altura:?float} null en lo que no se pueda deducir.
     */
    /**
     * Las plantillas de grúa torre. En ninguna de las dos se deduce la
     * geometría de la pluma, por razones distintas:
     *
     *   pluma horizontal — no hay triángulo: el carro corre por la pluma y la
     *     altura bajo gancho la da la torre.
     *   pluma abatible — el triángulo existe, pero su vértice está en lo alto
     *     de la torre: la hipotenusa da cuánto SUBE la punta sobre el pie de
     *     pluma, no la altura del gancho sobre el piso. Y el ángulo lo marca el
     *     propio indicador de la grúa, que es de donde lo toma el inspector.
     */
    private const PLANTILLAS_TORRE = [
        'dictamen_grua_torre.html',
        'dictamen_grua_torre_abatible.html',
    ];

    private static function esGruaTorre(string $plantilla): bool {
        return in_array(trim($plantilla), self::PLANTILLAS_TORRE, true);
    }

    /**
     * Unidad de cada campo de la prueba de carga, la misma con la que lo
     * captura el inspector (inspector.html, PC_TEMPLATES). El peso va en
     * toneladas salvo en las plataformas de personal, que lo capturan en kg.
     * Los campos que no están aquí (CML, capacidad, factor…) se imprimen tal cual.
     */
    private const PC_UNIDADES = [
        'peso' => 'TON', 'radio' => 'm', 'pluma' => 'm', 'altura' => 'm', 'luz' => 'm',
        'extension' => 'm', 'angulo' => '°', 'inclin' => '°', 'flecha' => 'mm',
        'deformacion' => 'mm', 'duracion' => 'min',
    ];
    private const PC_UNIDADES_PLANTILLA = [
        'dictamen_mewp.html' => ['peso' => 'kg'],
        'dictamen_ptem.html' => ['peso' => 'kg'],
    ];

    /** Un valor numérico de la prueba de carga con su unidad; lo que ya trae unidad o es texto, tal cual. */
    private static function conUnidadPc(string $valor, string $plantilla, string $campo): string {
        $v = trim($valor);
        $u = self::PC_UNIDADES_PLANTILLA[trim($plantilla)][$campo] ?? self::PC_UNIDADES[$campo] ?? '';
        if ($u === '' || !preg_match('/^-?\d+(?:[.,]\d+)?$/', $v)) return $v;
        return $u === '°' ? $v . '°' : $v . ' ' . $u;
    }

    private function geometriaPc(float $radio, float $pluma, string $plantilla = ''): array {
        /* En una grúa torre la pluma NO se inclina: el carro corre por ella y la
           altura bajo gancho la da la torre, no el triángulo. Deducirla con
           Pitágoras —correcto en una grúa móvil— aquí da un número sin
           significado físico: con 50 m de pluma y el carro a 40 m salían 30 m de
           altura, que no es ni la torre ni nada. Y como el campo estaba marcado
           de sólo lectura, el inspector no podía corregirlo: ese número llegaba
           impreso al dictamen del cliente. */
        if (self::esGruaTorre($plantilla)) {
            return ['angulo' => null, 'altura' => null];
        }
        // El radio no puede pasar de la pluma: sería un triángulo imposible.
        if ($pluma <= 0 || $radio < 0 || $radio > $pluma) {
            return ['angulo' => null, 'altura' => null];
        }
        return [
            'angulo' => rad2deg(acos($radio / $pluma)),
            'altura' => sqrt(max(0, $pluma * $pluma - $radio * $radio)),
        ];
    }

    /** Mapea el texto (normalizado) de un encabezado de columna a su id de campo del JSON. */
    private function pcCampoDeEncabezado(string $t): string {
        if (strpos($t, 'resultado') !== false || strpos($t, 'result') !== false) return 'resultado';
        if (strpos($t, 'carga de prueba') !== false)                              return 'prueba';
        if (strpos($t, 'capacidad') !== false)                                    return 'capacidad';
        if (strpos($t, 'cml') !== false)                                          return 'cml';
        if (strpos($t, 'deforma') !== false)                                      return 'deformacion';
        // Grúa pórtico: su prueba no tiene radio ni ángulo. Lo que se mide es
        // cuánto baja el puente con la carga (flecha) y si recupera al
        // descargarlo, sobre un claro conocido.
        if (strpos($t, 'flecha') !== false)                                       return 'flecha';
        if (strpos($t, 'claro') !== false || strpos($t, 'luz') !== false)         return 'luz';
        if (strpos($t, 'duracion') !== false)                                     return 'duracion';
        if (strpos($t, 'inclin') !== false)                                       return 'inclin';
        if (strpos($t, 'extensi') !== false)                                      return 'extension';
        if (strpos($t, 'peso') !== false)                                         return 'peso';
        /* El ángulo antes que la pluma: "Ángulo de Pluma" —como se llama en la
           grúa torre abatible— lleva las dos palabras, y al preguntar primero
           por "pluma" esa columna imprimía la longitud de la pluma en lugar del
           ángulo. La longitud salía dos veces y el ángulo, nunca. */
        if (strpos($t, 'angulo') !== false)                                       return 'angulo';
        if (strpos($t, 'pluma') !== false || strpos($t, 'longitud') !== false)    return 'pluma';
        if (strpos($t, 'radio') !== false)                                        return 'radio';
        if (strpos($t, 'altura') !== false)                                       return 'altura';
        return '';
    }

    /**
     * Inyecta los datos del JSON prueba_carga en el header y tbody de pc-table,
     * y corrige el texto hardcodeado "Equipo Inspeccionado: ...".
     */
    private function inyectarPruebaCargaDictamen(string $html, array $pc, array $d, string $plantillaDoc = ''): string {
        $e   = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        // Se guarda antes de descartarla: decide si la pluma se inclina o no.
        $plantillaPc = (string)($pc['plantilla'] ?? '');
        unset($pc['plantilla']);

        /* Manda la plantilla del dictamen que se está imprimiendo, no la que
           trae guardada la prueba. Una grúa torre flat-top salió dibujada como
           grúa móvil, con la pluma inclinada a 49.3° y una "altura" de 37.91 m
           sacada por Pitágoras: su prueba se había capturado con la plantilla
           de grúa móvil, y el dibujo se escogía por esa. */
        if (self::esGruaTorre($plantillaDoc)) {
            foreach ($pc as $k => $fila) {
                if (!is_array($fila)) continue;
                $r  = (float)($fila['radio'] ?? 0);
                $l  = (float)($fila['pluma'] ?? 0);
                /* Una fila cuya altura es exactamente √(pluma² − radio²) Y cuyo
                   ángulo es arccos(radio/pluma) no se midió: la calculó un
                   formulario con el triángulo de grúa móvil —el del inspector
                   con la plantilla de grúa móvil, o Calidad al guardar, también
                   en grúa torre—, y siempre calculaba las dos. No significa nada
                   aquí y no se imprime; con el carro en la punta daba altura 0.
                   Se exigen las DOS coincidencias. Antes bastaba una, y así se
                   borraba lo que sí se capturó: la lectura del indicador de una
                   pluma abatible coincide con arccos(r/L) cuando el pie de pluma
                   está casi sobre el eje de giro —el dictamen salía con «NA» y
                   «pluma abatida a NA»—, y la altura medida de una flat-top no
                   trae ángulo. */
                $alt = trim((string)($fila['altura'] ?? ''));
                $ang = trim((string)($fila['angulo'] ?? ''));
                if ($l > 0 && $r >= 0 && $r <= $l && is_numeric($alt) && is_numeric($ang)) {
                    $hCalc = sqrt($l * $l - $r * $r);
                    $aCalc = rad2deg(acos($r / $l));
                    if (abs((float)$alt - $hCalc) < 0.02 && abs((float)$ang - $aCalc) < 0.15) {
                        $pc[$k]['altura'] = '';
                        $pc[$k]['angulo'] = '';
                    }
                }
                // Pluma horizontal (flat-top, martillo, autodesplegable): no hay
                // ángulo que reportar, venga de donde venga.
                if ($plantillaDoc !== 'dictamen_grua_torre_abatible.html') $pc[$k]['angulo'] = '';
            }
            $plantillaPc = $plantillaDoc;
        }

        // 1. Corregir celda "Equipo Inspeccionado" — puede ser hardcoded en algunas plantillas
        $equipoStr = $e(textoEstandar($d['maquinaria'] ?? '') . ' · ' . ($d['marca'] ?? '') . ' ' . ($d['modelo'] ?? ''));
        $html = preg_replace(
            '/<div class="pc-equip-val">Equipo Inspeccionado:[^<]*<\/div>/',
            '<div class="pc-equip-val">' . $equipoStr . '</div>',
            $html
        );

        // 2. Peso de prueba del encabezado (pc-header-strip): el de la prueba CON carga.
        /* Antes se tomaba el primer peso no vacío, que es el de la fila «sin
           carga»: «0». Y como "0" es falso en PHP, la celda no se reemplazaba y
           el dictamen salía con el valor de ejemplo de la plantilla, «42.5 TON»,
           fuera cual fuera la carga de prueba. Cuando sí se reemplazaba, salía
           sin unidad. Ahora: el mayor peso capturado, con su unidad, y si no
           hay ninguno, NA —nunca el ejemplo—. */
        $pesoPrueba = '';
        $pesoMax    = 0.0;
        foreach ($pc as $rowData) {
            if (!is_array($rowData)) continue;
            $v = trim((string)($rowData['peso'] ?? ''));
            $n = (float)str_replace(',', '.', $v);
            if ($v !== '' && $n > $pesoMax) { $pesoMax = $n; $pesoPrueba = $v; }
        }
        $pesoTxt = $pesoPrueba !== '' ? $e(self::conUnidadPc($pesoPrueba, $plantillaDoc ?: $plantillaPc, 'peso')) : 'NA';
        // Con callback: lo capturado no se interpreta como referencia ($1, \1) del reemplazo
        $html = preg_replace_callback(
            '/(<div class="pc-equip-lbl">Peso de Prueba<\/div><div class="pc-equip-val">)[^<]*(<\/div>)/',
            fn($m) => $m[1] . $pesoTxt . $m[2],
            $html
        ) ?? $html;

        // 3. Reemplazar el <tbody> de la pc-table con los datos reales del JSON.
        //    Se generan EXACTAMENTE las columnas que define el <thead> de la plantilla
        //    (mapeando cada encabezado a su campo del JSON). Así nunca se desbordan
        //    celdas fuera del margen aunque el JSON traiga campos extra (p. ej.
        //    tipo_plataforma) o en distinto orden.
        $filas = array_filter(
            $pc,
            fn($v, $k) => is_array($v) && $k !== 'plantilla',
            ARRAY_FILTER_USE_BOTH
        );
        // Una fila sin un solo dato de los que la tabla imprime no es una
        // prueba: es basura. Llegaron así por un analizador de Calidad que
        // truncaba las claves con guion bajo —princ_sin quedaba en princ— y
        // guardaba filas inexistentes. El analizador ya está corregido; esto
        // evita además que las ya guardadas se sigan imprimiendo con todo en NA.
        $campoConDato = function (array $f): bool {
            foreach (['peso','radio','pluma','angulo','altura','resultado',
                      'duracion','deformacion','inclin','extension','cml','prueba',
                      'flecha','luz','capacidad'] as $c) {
                if (trim((string)($f[$c] ?? '')) !== '') return true;
            }
            return false;
        };
        $filas = array_filter($filas, $campoConDato);
        if (!empty($filas)) {
            // 3a. Extraer las columnas de datos del <thead> (se omite la 1ª, "Prueba").
            $colsCampos = $this->columnasPcTabla($html);

            $rowLabels = [
                'sin' => 'Sin Carga', 'con' => 'Con Carga',
                'trabajo' => 'Carga de Trabajo', 'sobrecarga' => 'Prueba de Sobrecarga',
                // Canastilla: una sola prueba, estática, al 125%.
                'estatica' => 'Prueba de carga estática (125%)',
                // Oreja de carga: también estática, pero el factor se captura.
                'prueba_estatica' => 'Prueba de carga estática',
                // Grúa de celosía: una prueba por gancho.
                'princ_sin' => 'Gancho principal · sin carga',
                'princ_con' => 'Gancho principal · con carga',
                'aux_sin'   => 'Gancho auxiliar · sin carga',
                'aux_con'   => 'Gancho auxiliar · con carga',
            ];
            $tbodyHtml = "<tbody>\n";
            $rowIndex  = 0;
            foreach ($filas as $tipoFila => $datos) {
                $rowCls = $rowIndex === 0 ? 'pc-row-sin' : 'pc-row-con';
                $chk = $rowIndex === 0
                    ? '<svg style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:2px;" viewBox="0 0 12 12"><rect width="12" height="12" rx="1" fill="#f0f4f8" stroke="#cdd8e3" stroke-width="1.2"/></svg>'
                    : '<svg style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:2px;" viewBox="0 0 12 12"><rect width="12" height="12" rx="1" fill="#fff8e1" stroke="#f0c040" stroke-width="1.5"/></svg>';
                $label = $rowLabels[$tipoFila] ?? ucfirst((string)$tipoFila);

                $rowRadio = (float)($datos['radio'] ?? 0);
                $rowPluma = (float)($datos['pluma'] ?? 0);
                $rowGeo   = $this->geometriaPc($rowRadio, $rowPluma, $plantillaPc);

                $tbodyHtml .= "<tr class=\"{$rowCls}\">\n";
                $tbodyHtml .= "<td class=\"pc-td-desc\"><span class=\"pc-test-badge\">{$chk} " . $e($label) . "</span></td>\n";

                // Una celda por columna del thead — sin celdas de más.
                $campos = !empty($colsCampos) ? $colsCampos : ['peso', 'radio', 'altura', 'resultado'];
                foreach ($campos as $campo) {
                    $valor = trim((string)($datos[$campo] ?? ''));
                    // Campos calculados cuando el inspector no los capturó
                    if ($campo === 'angulo' && $valor === '' && $rowGeo['angulo'] !== null) {
                        $valor = number_format($rowGeo['angulo'], 1);
                    } elseif ($campo === 'altura' && $valor === '' && $rowGeo['altura'] !== null) {
                        $valor = number_format($rowGeo['altura'], 2);
                    }
                    if ($campo === 'resultado') {
                        if ($valor === '') {
                            $tbodyHtml .= "<td class=\"pc-td\"><span style=\"color:#94a3b8;font-weight:700\">NA</span></td>\n";
                        } else {
                            $ok = in_array(strtoupper($valor), ['CONFORME', 'OK', 'CUMPLE'], true);
                            $badge = $ok
                                ? '<span class="pc-ok-badge">✔ ' . $e($valor) . '</span>'
                                : '<span style="color:#c62828;font-weight:700">✘ ' . $e($valor) . '</span>';
                            $tbodyHtml .= "<td class=\"pc-td\">{$badge}</td>\n";
                        }
                    } else {
                        // Con su unidad (5 → «5 TON», 32.6 → «32.6 m»), la misma con la que se capturó
                        $val = $valor !== ''
                            ? $e(self::conUnidadPc($valor, $plantillaDoc ?: $plantillaPc, $campo))
                            : '<span style="color:#94a3b8;font-style:italic">NA</span>';
                        $tbodyHtml .= "<td class=\"pc-td\">{$val}</td>\n";
                    }
                }
                $tbodyHtml .= "</tr>\n";
                $rowIndex++;
            }
            $tbodyHtml .= "</tbody>";

            // Reemplazar el tbody completo dentro de pc-table
            $html = preg_replace(
                '/(<table\s+class="pc-table"[^>]*>.*?<\/thead>)\s*<tbody>.*?<\/tbody>/s',
                '$1' . "\n" . $tbodyHtml,
                $html
            );
        }

        // 3b. Una prueba marcada NO CONFORME no se presenta como aprobada.
        /* La franja decía «✔ PRUEBA APROBADA» y la observación «respondió
           correctamente en ambas pruebas… apto para operar» aunque la tabla, dos
           renglones arriba, dijera NO CONFORME: son texto fijo de la plantilla.
           Calidad confirma antes de aprobar un registro así; si lo aprueba, el
           documento no se contradice. */
        $pruebaNoConforme = false;
        foreach ($filas as $f) {
            if (is_array($f) && stripos((string)($f['resultado'] ?? ''), 'NO CONFORME') !== false) $pruebaNoConforme = true;
        }
        if ($pruebaNoConforme) {
            $html = str_replace(
                '<span class="pc-result-val">✔ PRUEBA APROBADA</span>',
                '<span class="pc-result-val" style="color:#ff9c8f">✘ PRUEBA NO APROBADA</span>',
                $html
            );
            $html = preg_replace(
                '/(<div class="pc-obs-content">).*?(<\/div>)/s',
                '${1}En la prueba de carga se registró un resultado <strong>NO CONFORME</strong>, como se indica en la tabla. '
                . 'El equipo no debe operar en la condición probada hasta corregir la causa y repetir la prueba con resultado conforme.${2}',
                $html, 1
            ) ?? $html;
        }

        // 4. Inyectar datos del diagrama de grúa (tokens {pc_crane_svg}, {pc_diag_*}, {pc_obs_*})
        if (strpos($html, '{pc_crane_svg}') !== false) {
            // Dos ganchos: lo dicen los datos capturados, no el tipo de equipo
            // ni la plantilla. Si la inspección trae renglones de gancho
            // principal y auxiliar, es una prueba de dos ganchos y punto.
            $dosGanchos = isset($pc['princ_con']) || isset($pc['princ_sin'])
                       || isset($pc['aux_con'])   || isset($pc['aux_sin']);

            if ($dosGanchos) {
                $geo = function ($fila) use ($plantillaPc) {
                    $fila  = is_array($fila) ? $fila : [];
                    $radio = (float)($fila['radio'] ?? 0);
                    $pluma = (float)($fila['pluma'] ?? 0);
                    // Lo capturado manda; lo demás se deduce con la MISMA
                    // geometría que usa la tabla, para que no se contradigan.
                    $calc  = $this->geometriaPc($radio, $pluma, $plantillaPc);
                    return [
                        'radio'  => $radio,
                        'pluma'  => $pluma,
                        'altura' => (float)($fila['altura'] ?? 0) ?: (float)($calc['altura'] ?? 0),
                        'angulo' => (float)($fila['angulo'] ?? 0) ?: (float)($calc['angulo'] ?? 0),
                    ];
                };
                $pri = $geo($pc['princ_con'] ?? $pc['princ_sin'] ?? $pc['con'] ?? $pc['sin'] ?? []);
                $aux = $geo($pc['aux_con']   ?? $pc['aux_sin']   ?? []);

                $html = str_replace('{pc_crane_svg}', $this->buildCraneLatticeSvg($pri, $aux), $html);
                foreach ([['pc_diag_', $pri], ['pc_obs_', $pri], ['pc_aux_', $aux]] as [$pref, $g]) {
                    $hay = $g['radio'] > 0 || $g['altura'] > 0;
                    $html = str_replace("{{$pref}radio}",  $hay ? number_format($g['radio'],  1) : 'NA', $html);
                    $html = str_replace("{{$pref}pluma}",  $hay ? number_format($g['pluma'],  1) : 'NA', $html);
                    $html = str_replace("{{$pref}angulo}", $hay ? number_format($g['angulo'], 1) : 'NA', $html);
                    $html = str_replace("{{$pref}altura}", $hay ? number_format($g['altura'], 2) : 'NA', $html);
                }
            }

            // Usar la fila "con" carga; si no existe, usar la primera disponible
            $diagRow = $dosGanchos ? null : ($pc['con'] ?? $pc['sin'] ?? reset($pc));
            if (is_array($diagRow)) {
                $dRadio  = (float) ($diagRow['radio']  ?? 0);
                $dPluma  = (float) ($diagRow['pluma']  ?? 0);
                $dAltura = (float) ($diagRow['altura'] ?? 0);
                $dAngulo = (float) ($diagRow['angulo'] ?? 0);

                /* Lo medido manda; lo que falte se deduce con la MISMA
                   geometría que usa la tabla, para que el dibujo y las cifras
                   no se contradigan. En grúa torre no se deduce nada: aquí
                   antes se volvía a sacar el ángulo con arccos(r/L) sin pasar
                   por geometriaPc, así que el dictamen seguía imprimiendo —y
                   dibujando— el ángulo de una pluma que no se inclina. */
                $calc = $this->geometriaPc($dRadio, $dPluma, $plantillaPc);
                if (!$dAngulo) $dAngulo = (float) ($calc['angulo'] ?? 0);
                if (!$dAltura) $dAltura = (float) ($calc['altura'] ?? 0);

                /* Dos alturas distintas en la grúa torre de pluma horizontal:
                   la de la tabla y la observación es a la que estaba el gancho
                   en la prueba; la de la figura es la ALTURA TOTAL bajo gancho,
                   con la grúa en posición cero (gancho arriba). Ésa se captura
                   una vez, aparte (altura_total). */
                $altDiag = $dAltura;
                if ($plantillaPc === 'dictamen_grua_torre.html') {
                    $altDiag = (float) str_replace(',', '.', (string) ($pc['altura_total'] ?? ''));
                }

                $svg = self::esGruaTorre($plantillaPc)
                    ? $this->buildTowerCraneSvg($dRadio, $dPluma, $altDiag, $dAngulo)
                    : $this->buildCraneSvg($dRadio, $dPluma, $dAltura, $dAngulo);

                $html = str_replace('{pc_crane_svg}',    $svg, $html);
                /* Sin altura medida no se imprime "0.00 m": en la observación se
                   quita la frase, y en el resto queda NA. En grúa torre la
                   altura bajo gancho se mide; no hay de dónde deducirla. */
                if ($dAltura <= 0) {
                    $html = preg_replace('/\s*(?:y\s+)?(?:una\s+)?altura bajo gancho de\s*<strong>\{pc_obs_altura\}\s*m<\/strong>/u', '', $html) ?? $html;
                    $html = str_replace('{pc_obs_altura}', 'NA', $html);
                }
                if ($altDiag <= 0) {
                    $html = str_replace('{pc_diag_altura}<span class="unit">m</span>', 'NA', $html);
                    $html = str_replace('{pc_diag_altura}', 'NA', $html);
                }
                $html = str_replace('{pc_diag_radio}',   number_format($dRadio,  1), $html);
                $html = str_replace('{pc_diag_pluma}',   number_format($dPluma,  1), $html);
                $html = str_replace('{pc_diag_altura}',  number_format($altDiag, 2), $html);
                $html = str_replace('{pc_obs_radio}',    number_format($dRadio,  1), $html);
                $html = str_replace('{pc_obs_pluma}',    number_format($dPluma,  1), $html);
                $html = str_replace('{pc_obs_altura}',   number_format($dAltura, 2), $html);

                /* El ángulo sin capturar no se imprime como 0.0°: en la pluma
                   abatible es un dato de la prueba, y un cero se leería como
                   pluma horizontal. */
                if ($dAngulo > 0) {
                    $html = str_replace('{pc_diag_angulo}', number_format($dAngulo, 1), $html);
                    $html = str_replace('{pc_obs_angulo}',  number_format($dAngulo, 1), $html);
                } else {
                    $html = str_replace('{pc_diag_angulo}<span class="unit">°</span>', 'NA', $html);
                    // «con la pluma de 50 m abatida a NA —radio…» no dice nada: se quita la frase
                    $html = preg_replace('/\s*abatida a\s*<strong>\{pc_obs_angulo\}°<\/strong>/u', '', $html) ?? $html;
                    $html = str_replace('{pc_obs_angulo}°', 'NA', $html);
                    $html = str_replace(['{pc_diag_angulo}', '{pc_obs_angulo}'], 'NA', $html);
                }
            }
        }

        // 5. Inyectar datos del diagrama de plataforma (tokens {pc_plat_svg}, {pc_plat_*}, {pc_obs_*})
        if (strpos($html, '{pc_plat_svg}') !== false) {
            // Fila de medición: preferir "con carga"; tomar el valor de la otra fila si falta.
            $rowCon = is_array($pc['con'] ?? null) ? $pc['con'] : [];
            $rowSin = is_array($pc['sin'] ?? null) ? $pc['sin'] : [];
            $valOf  = function (string $campo) use ($rowCon, $rowSin): float {
                $v = trim((string)($rowCon[$campo] ?? ''));
                if ($v === '') $v = trim((string)($rowSin[$campo] ?? ''));
                return (float)$v;
            };
            $pRadio  = $valOf('radio');
            $pAltura = $valOf('altura');

            // tipo_plataforma: primero a nivel raíz (selector único), luego por fila.
            $tipoRaw = $pc['tipo_plataforma']
                ?? ($rowCon['tipo_plataforma'] ?? ($rowSin['tipo_plataforma'] ?? 'tijera'));
            $tipo    = strtolower((string)$tipoRaw);
            $isBoom  = strpos($tipo, 'articulad') !== false || strpos($tipo, 'boom') !== false;
            $svgHtml = $isBoom
                ? $this->buildBoomSvg($pRadio, $pAltura)
                : $this->buildPlatformSvg($pRadio, $pAltura);

            $html = str_replace('{pc_plat_svg}', $svgHtml, $html);

            // Celdas del diagrama: con valor -> "7.6" + unidad "m"; sin valor -> "NA" (se elide la unidad)
            $html = ($pRadio > 0)
                ? str_replace('{pc_plat_radio}',  number_format($pRadio, 1),  $html)
                : str_replace('{pc_plat_radio}<span class="unit">m</span>', '<span style="color:#94a3b8">NA</span>', $html);
            $html = ($pAltura > 0)
                ? str_replace('{pc_plat_altura}', number_format($pAltura, 1), $html)
                : str_replace('{pc_plat_altura}<span class="unit">m</span>', '<span style="color:#94a3b8">NA</span>', $html);

            // Texto de observaciones: con valor -> "7.6 m"; sin valor -> "NA" (se elide la unidad)
            $html = ($pRadio > 0)
                ? str_replace('{pc_obs_radio}',  number_format($pRadio, 1),  $html)
                : str_replace('{pc_obs_radio} m',  'NA', $html);
            $html = ($pAltura > 0)
                ? str_replace('{pc_obs_altura}', number_format($pAltura, 1), $html)
                : str_replace('{pc_obs_altura} m', 'NA', $html);
        }

        // 5b. Grúa pórtico: no hay geometría que calcular —sin pluma no hay
        //     radio ni ángulo—. Lo que se cuenta en las observaciones es sobre
        //     qué claro se probó, a qué altura y cuánto bajó el puente.
        if (strpos($html, '{pc_obs_flecha}') !== false) {
            $conCarga = is_array($pc['con'] ?? null) ? $pc['con'] : [];
            $sinCarga = is_array($pc['sin'] ?? null) ? $pc['sin'] : [];
            // El claro y la altura no cambian entre las dos pruebas: si la fila
            // con carga no los trae, los de la fila sin carga valen igual.
            $dato = function (string $campo) use ($conCarga, $sinCarga): string {
                $v = trim((string)($conCarga[$campo] ?? ''));
                return $v !== '' ? $v : trim((string)($sinCarga[$campo] ?? ''));
            };
            foreach (['luz' => 1, 'altura' => 2, 'flecha' => 0] as $campo => $dec) {
                $v = $dato($campo);
                $html = str_replace(
                    '{pc_obs_' . $campo . '}',
                    is_numeric($v) ? number_format((float)$v, $dec) : ($v !== '' ? $v : 'NA'),
                    $html
                );
            }
        }

        // 6. Elementos de izaje: CML es la única propiedad capturada del elemento
        //    (constante, una sola vez — no por fila). La Carga de Prueba (2×CML)
        //    NO se le pide al inspector: se deriva directamente duplicando el CML
        //    (siempre es el doble, por definición de la prueba de sobrecarga).
        //    Duración y deformación se toman de la prueba de sobrecarga (o de
        //    trabajo si falta). Sin cálculos geométricos: las cargas se aplican en
        //    vertical, sin ángulo de trabajo ni radio de operación.
        if (strpos($html, '{pc_izaje_cml}') !== false) {
            $rowSobre = is_array($pc['sobrecarga'] ?? null) ? $pc['sobrecarga'] : [];
            $rowTrab  = is_array($pc['trabajo']    ?? null) ? $pc['trabajo']    : [];

            // CML: valor único a nivel raíz (formato actual). Compatibilidad con
            // registros guardados antes de este cambio, cuando CML/Carga de Prueba
            // se pedían repetidos dentro de cada fila.
            $cml = trim((string)($pc['cml'] ?? ''));
            if ($cml === '') {
                $cml = trim((string)($rowSobre['cml'] ?? '')) ?: trim((string)($rowTrab['cml'] ?? ''));
            }
            $prueba = ($cml !== '' && is_numeric($cml)) ? (string)((float)$cml * 2) : '';
            if ($prueba === '') {
                // Registros antiguos: usar la carga de prueba tal como se guardó.
                $prueba = trim((string)($rowSobre['prueba'] ?? '')) ?: trim((string)($rowTrab['prueba'] ?? ''));
            }
            $duracion    = trim((string)($rowSobre['duracion']    ?? '')) ?: trim((string)($rowTrab['duracion']    ?? ''));
            $deformacion = trim((string)($rowSobre['deformacion'] ?? '')) ?: trim((string)($rowTrab['deformacion'] ?? ''));

            $html = str_replace('{pc_izaje_cml}',         $cml    !== '' ? number_format((float)$cml, 2)    : 'NA', $html);
            $html = str_replace('{pc_izaje_prueba}',      $prueba !== '' ? number_format((float)$prueba, 2) : 'NA', $html);
            $html = str_replace('{pc_izaje_duracion}',    $duracion    !== '' ? $e($duracion)    : 'NA', $html);
            $html = str_replace('{pc_izaje_deformacion}', $deformacion !== '' ? $e($deformacion) : 'NA', $html);
        }

        // 5c. Prueba estática sobre la capacidad nominal: canastilla y oreja de
        //     carga. La carga de prueba se deriva de la capacidad capturada, no
        //     la teclea el inspector, y lo que se mide al descargar es la
        //     deformación PERMANENTE: si la estructura no recupera, no se
        //     repara, se retira.
        //
        //     En la canastilla el factor es fijo, 125%, como pide el izaje de
        //     personal. En la oreja se captura: 125% es lo habitual para lo que
        //     va bajo el gancho, pero el plano o el cliente pueden pedir otro.
        foreach (['pc_canastilla' => 125.0, 'pc_oreja' => null] as $pref => $factorFijo) {
            if (strpos($html, '{' . $pref . '_capacidad}') === false) continue;

            $fila = [];
            foreach (['estatica', 'prueba_estatica', 'prueba', 'con', 'trabajo'] as $k) {
                if (is_array($pc[$k] ?? null)) { $fila = $pc[$k]; break; }
            }

            $cap = trim((string)($pc['capacidad'] ?? ''));
            if ($cap === '') $cap = trim((string)($fila['capacidad'] ?? ''));
            // "1,000 kg" es mil: sin esto se leía como 1 y la prueba salía en 1.
            $capNum = preg_replace('/(\s|,|kgs?\.?$)/i', '', $cap);
            if ($capNum !== '' && is_numeric($capNum)) $cap = $capNum;

            $factor = $factorFijo ?? $this->factorPruebaEstatica($pc['factor'] ?? '');

            $carga = (is_numeric($cap) && (float)$cap > 0) ? (string)((float)$cap * $factor / 100) : '';
            if ($carga === '') $carga = trim((string)($fila['prueba'] ?? ''));

            $duracion    = trim((string)($fila['duracion']    ?? ''));
            $deformacion = trim((string)($fila['deformacion'] ?? ''));

            $html = str_replace('{' . $pref . '_capacidad}',   $cap   !== '' && is_numeric($cap)   ? number_format((float)$cap, 0)   : ($cap !== '' ? $e($cap) : 'NA'), $html);
            $html = str_replace('{' . $pref . '_prueba}',      $carga !== '' && is_numeric($carga) ? number_format((float)$carga, 0) : ($carga !== '' ? $e($carga) : 'NA'), $html);
            $html = str_replace('{' . $pref . '_factor}',      rtrim(rtrim(number_format($factor, 1, '.', ''), '0'), '.'), $html);
            $html = str_replace('{' . $pref . '_duracion}',    $duracion    !== '' ? $e($duracion)    : 'NA', $html);
            $html = str_replace('{' . $pref . '_deformacion}', $deformacion !== '' ? $e($deformacion) : 'NA', $html);
        }

        return $html;
    }

    /**
     * Factor de la prueba estática de la oreja de carga, en porcentaje.
     *
     * Vacío o fuera de lo razonable vale 125: menos del 100% no es prueba de
     * carga, y más de 400% es casi seguro un error de captura (alguien que
     * escribió la carga en vez del porcentaje). Admite "150 %" o "1.5": un
     * factor menor de 10 se toma como multiplicador.
     */
    private function factorPruebaEstatica($valor): float {
        $t = str_replace(['%', ','], ['', '.'], trim((string)$valor));
        if ($t === '' || !is_numeric($t)) return 125.0;
        $f = (float)$t;
        if ($f > 0 && $f < 10) $f *= 100;
        return ($f >= 100 && $f <= 400) ? $f : 125.0;
    }

    /** Genera el SVG de diagrama de grúa con coordenadas calculadas a partir de los valores reales. */
    private function buildCraneSvg(float $radio, float $pluma, float $altura, float $angulo): string {
        $pivX = 48; $pivY = 108; $gndY = 123;

        // Escala para que el diagrama quepa en el viewport (180x140)
        $availW = 152 - $pivX;
        $availH = $pivY - 20;
        $scale  = $radio > 0 && $altura > 0
            ? min($availW / $radio, $availH / max($altura, 0.1))
            : 8.0;
        $scale  = max(min($scale, 13.0), 3.5);

        $tipX = round($pivX + $radio * $scale, 1);
        $tipY = round($pivY - $altura * $scale, 1);

        // Ángulo del arco (radio 18 px desde la base del pivote)
        $arcR    = 18;
        $arcSX   = $pivX + $arcR;
        $arcSY   = $gndY;
        $radAng  = deg2rad($angulo);
        $arcEX   = round($pivX + $arcR * cos($radAng), 1);
        $arcEY   = round($pivY  - $arcR * sin($radAng), 1);

        // Esquina del ángulo recto
        $cL = $tipX - 6;
        $cT = $gndY  - 6;

        // Posiciones de etiquetas
        $lbRadX = round(($pivX + $tipX) / 2);   $lbRadY = $gndY + 10;
        $lbAltX = min($tipX + 28, 172);          $lbAltY = round(($tipY + $gndY) / 2 + 4);
        $lbAngX = $pivX + 22;                    $lbAngY = $pivY - 5;

        // Path auxiliar en defs (para textPath de pluma)
        $defSX = $pivX - 6; $defSY = $pivY - 6;

        $rF = number_format($radio,  1);
        $pF = number_format($pluma,  1);
        $hF = number_format($altura, 2);
        $aF = number_format($angulo, 1);

        return <<<SVG
<svg viewBox="0 0 180 140" xmlns="http://www.w3.org/2000/svg" style="width:163px;height:127px;display:block">
  <defs><path id="boom-path2" d="M {$defSX},{$defSY} L {$tipX},{$tipY}"/></defs>
  <line x1="2" y1="{$gndY}" x2="178" y2="{$gndY}" stroke="#cdd8e3" stroke-width="2.5"/>
  <rect x="2" y="{$gndY}" width="176" height="10" fill="#e8edf3"/>
  <ellipse cx="34" cy="{$gndY}" rx="8" ry="5" fill="#2d3748"/>
  <ellipse cx="34" cy="{$gndY}" rx="5" ry="3" fill="#4a5568"/>
  <ellipse cx="54" cy="{$gndY}" rx="8" ry="5" fill="#2d3748"/>
  <ellipse cx="54" cy="{$gndY}" rx="5" ry="3" fill="#4a5568"/>
  <rect x="26" y="108" width="36" height="14" rx="2" fill="#134074"/>
  <rect x="26" y="94" width="16" height="14" rx="2" fill="#1e5fa8"/>
  <rect x="28" y="96" width="5" height="5" rx="1" fill="#90cdf4" opacity=".7"/>
  <rect x="35" y="96" width="5" height="5" rx="1" fill="#90cdf4" opacity=".7"/>
  <rect x="56" y="100" width="8" height="8" rx="1" fill="#0B2545"/>
  <circle cx="{$pivX}" cy="{$pivY}" r="5" fill="#C49A28"/>
  <circle cx="{$pivX}" cy="{$pivY}" r="2.5" fill="#fff"/>
  <line x1="{$pivX}" y1="{$pivY}" x2="{$tipX}" y2="{$tipY}" stroke="#C49A28" stroke-width="3.8" stroke-linecap="round"/>
  <line x1="{$pivX}" y1="{$pivY}" x2="{$tipX}" y2="{$tipY}" stroke="#e8c547" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>
  <line x1="{$pivX}" y1="{$gndY}" x2="{$tipX}" y2="{$gndY}" stroke="#1e5fa8" stroke-width="2" stroke-dasharray="5,3"/>
  <line x1="{$tipX}" y1="{$gndY}" x2="{$tipX}" y2="{$tipY}" stroke="#1a7a4a" stroke-width="2" stroke-dasharray="5,3"/>
  <polyline points="{$cL},{$gndY} {$cL},{$cT} {$tipX},{$cT}" fill="none" stroke="#1e5fa8" stroke-width="1.3"/>
  <path d="M {$arcSX},{$arcSY} A {$arcR},{$arcR} 0 0,0 {$arcEX},{$arcEY}" fill="#C49A28" opacity=".15"/>
  <path d="M {$arcSX},{$arcSY} A {$arcR},{$arcR} 0 0,0 {$arcEX},{$arcEY}" fill="none" stroke="#C49A28" stroke-width="1.6"/>
  <rect x="{$lbRadX}" y="{$lbRadY}" width="52" height="12" rx="3" fill="#dbeafe" transform="translate(-26,0)"/>
  <text x="{$lbRadX}" y="{$lbRadY}" dy="9" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="7.5" font-weight="700" fill="#1e5fa8">Radio = {$rF} m</text>
  <rect x="{$lbAltX}" y="{$lbAltY}" width="48" height="14" rx="3" fill="#dcfce7" transform="translate(-24,-9)"/>
  <text x="{$lbAltX}" y="{$lbAltY}" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="7.5" font-weight="700" fill="#1a7a4a">h = {$hF} m</text>
  <text text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="7.5" font-weight="700" fill="#7a5500"><textPath href="#boom-path2" startOffset="45%">Pluma {$pF} m</textPath></text>
  <rect x="{$lbAngX}" y="{$lbAngY}" width="44" height="14" rx="3" fill="#fef3c7" transform="translate(-22,-10)"/>
  <text x="{$lbAngX}" y="{$lbAngY}" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="8.5" font-weight="800" fill="#92400e">&#945; = {$aF}&#176;</text>
</svg>
SVG;
    }

    /**
     * Diagrama de la grúa torre: torre, contrapluma con contrapesos y pluma.
     *
     * Hasta ahora el dictamen de grúa torre usaba el diagrama de la grúa
     * móvil: un camión con sus llantas y una pluma apoyada en el suelo,
     * inclinada al ángulo que salía de arccos(r/L). No es la máquina que se
     * inspeccionó ni la geometría que tiene.
     *
     * Con ángulo se dibuja la pluma abatible subida a ese ángulo; sin ángulo,
     * horizontal con su carro en el radio de la prueba. En las dos, la altura
     * acotada es la del gancho sobre el piso —lo que se midió—, no la que
     * salga de ninguna cuenta.
     */
    private function buildTowerCraneSvg(float $radio, float $pluma, float $altura, float $angulo = 0.0): string {
        $gndY   = 123.0;          // el piso
        $ejeX   = 34.0;           // eje de giro de la torre
        $topMin = 22.0;           // techo del dibujo
        $dispW  = 150.0 - $ejeX;
        $dispH  = $gndY - $topMin;

        $abatible = $angulo > 0 && $angulo < 90;
        $sen = $abatible ? sin(deg2rad($angulo)) : 0.0;

        /* El dibujo se arma desde lo que se midió: el radio al que estaba el
           gancho y la altura a la que estaba. Nada se deduce. */
        $ancho  = max($radio, $abatible ? $radio : $pluma);
        $escala = $ancho > 0 && $altura > 0
            ? min($dispW / $ancho, ($dispH - 10) / $altura)
            : ($ancho > 0 ? $dispW / $ancho : 2.0);
        $escala = max(min($escala, 9.0), 0.3);

        // Sin altura medida el dibujo queda proporcionado, pero no se acota:
        // una cifra inventada en un dictamen es peor que una cifra ausente.
        $hayAltura = $altura > 0;
        $hPx  = $hayAltura ? min($altura * $escala, $dispH - 10) : $dispH * 0.70;
        $gchY = round($gndY - $hPx, 1);     // el gancho
        $gchX = round(min($ejeX + $radio * $escala, 164.0), 1);
        $tipY = round($gchY - 7, 1);        // de donde cuelga

        /* En la abatible el gancho cuelga de la punta, y el pie de pluma —la
           cima de la torre— queda MÁS ABAJO que la punta, tanto como sube la
           pluma a ese ángulo. En la horizontal, punta y pie están al mismo
           nivel y lo que se mueve es el carro. */
        $topY = $abatible
            ? round(min($tipY + $pluma * $sen * $escala, $gndY - 18), 1)
            : $tipY;
        $puntaX = $abatible ? $gchX : round(min($ejeX + $pluma * $escala, 176.0), 1);
        $puntaY = $abatible ? $tipY : $topY;
        $carroX = $abatible ? $gchX : round(min($gchX, $puntaX), 1);

        $contraX = round(max($ejeX - 26, 6), 1);
        $torreIzq = $ejeX - 5; $torreDer = $ejeX + 5;
        $torreH  = round($gndY - $topY, 1);

        $rF = number_format($radio,  1);
        $pF = number_format($pluma,  1);
        $hF = number_format($altura, 2);
        $aF = number_format($angulo, 1);

        // Celosía de la torre: unas cruces, que es lo que se reconoce de lejos.
        $celosia = '';
        for ($y = $gndY - 8; $y > $topY + 5; $y -= 9) {
            $y2 = max($y - 9, $topY + 5);
            $celosia .= sprintf(
                '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#1e5fa8" stroke-width=".7" opacity=".55"/>'
              . '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#1e5fa8" stroke-width=".7" opacity=".55"/>',
                $torreIzq, $y, $torreDer, $y2, $torreDer, $y, $torreIzq, $y2
            );
        }

        // El ángulo se traza sobre la pluma ya dibujada, para que el arco cierre
        // justo en ella; la cifra es la que leyó el inspector.
        $arco = '';
        if ($abatible) {
            $dx = max($puntaX - $ejeX, 0.1); $dy = max($topY - $puntaY, 0.0);
            $lg = sqrt($dx * $dx + $dy * $dy);
            $r  = 15;
            $arco = sprintf(
                '<path d="M %.1f,%.1f A %d,%d 0 0,0 %.1f,%.1f" fill="#C49A28" opacity=".13"/>'
              . '<path d="M %.1f,%.1f A %d,%d 0 0,0 %.1f,%.1f" fill="none" stroke="#C49A28" stroke-width="1.4"/>'
              . '<rect x="%.1f" y="%.1f" width="42" height="13" rx="3" fill="#fef3c7"/>'
              . '<text x="%.1f" y="%.1f" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="8" font-weight="800" fill="#92400e">&#945; = %s&#176;</text>',
                $ejeX + $r, $topY, $r, $r, $ejeX + $r * $dx / $lg, $topY - $r * $dy / $lg,
                $ejeX + $r, $topY, $r, $r, $ejeX + $r * $dx / $lg, $topY - $r * $dy / $lg,
                $ejeX + 16, $topY + 3, $ejeX + 37, $topY + 12, $aF
            );
        }

        $acotAltX = round(min($gchX + 11, 168.0), 1);
        $lbAltY   = round(($gchY + $gndY) / 2, 1);
        // La leyenda va del lado donde quepa: a la derecha de la cota si hay
        // margen, y si no a la izquierda, que es lo que pasa con las plumas
        // largas. Encimada sobre el dibujo no se lee.
        $lbAltX = $acotAltX + 58 <= 178 ? $acotAltX + 4 : $acotAltX - 58;
        $acotAltura = $hayAltura ? sprintf(
            '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#1a7a4a" stroke-width="1.6" stroke-dasharray="5,3"/>'
          . '<rect x="%.1f" y="%.1f" width="54" height="13" rx="3" fill="#dcfce7"/>'
          . '<text x="%.1f" y="%.1f" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="7.5" font-weight="700" fill="#1a7a4a">h = %s m</text>',
            $acotAltX, $gchY, $acotAltX, $gndY,
            max($lbAltX, 2.0), $lbAltY - 7,
            max($lbAltX + 27, 29.0), $lbAltY + 2, $hF
        ) : '';

        // El carro sólo existe en la pluma horizontal.
        $carro = $abatible ? '' : sprintf(
            '<rect x="%.1f" y="%.1f" width="11" height="5" rx="1.5" fill="#0B2545"/>',
            $carroX - 5.5, $topY - 2.5
        );

        $lbRadX = round(($ejeX + $gchX) / 2, 1);

        return <<<SVG
<svg viewBox="0 0 180 140" xmlns="http://www.w3.org/2000/svg" style="width:163px;height:127px;display:block">
  <defs><path id="jib-path" d="M {$ejeX},{$topY} L {$puntaX},{$puntaY}"/></defs>
  <line x1="2" y1="{$gndY}" x2="178" y2="{$gndY}" stroke="#cdd8e3" stroke-width="2.5"/>
  <rect x="2" y="{$gndY}" width="176" height="10" fill="#e8edf3"/>
  <rect x="{$contraX}" y="{$gndY}" width="54" height="6" rx="1" fill="#94a3b8"/>
  <rect x="{$torreIzq}" y="{$topY}" width="10" height="{$torreH}" fill="none" stroke="#1e5fa8" stroke-width="1.6"/>
  {$celosia}
  <line x1="{$contraX}" y1="{$topY}" x2="{$ejeX}" y2="{$topY}" stroke="#134074" stroke-width="2.6" stroke-linecap="round"/>
  <rect x="{$contraX}" y="{$topY}" width="13" height="9" rx="1.5" fill="#0B2545"/>
  <line x1="{$ejeX}" y1="{$topY}" x2="{$puntaX}" y2="{$puntaY}" stroke="#C49A28" stroke-width="3.4" stroke-linecap="round"/>
  <line x1="{$ejeX}" y1="{$topY}" x2="{$puntaX}" y2="{$puntaY}" stroke="#e8c547" stroke-width="1.1" stroke-linecap="round" opacity=".6"/>
  {$carro}
  <line x1="{$gchX}" y1="{$tipY}" x2="{$gchX}" y2="{$gchY}" stroke="#475569" stroke-width="1"/>
  <path d="M {$gchX},{$gchY} q 3.2,3.2 0,5.4" fill="none" stroke="#0B2545" stroke-width="1.7"/>
  <circle cx="{$ejeX}" cy="{$topY}" r="3.2" fill="#C49A28"/>
  <line x1="{$ejeX}" y1="{$gndY}" x2="{$gchX}" y2="{$gndY}" stroke="#1e5fa8" stroke-width="1.8" stroke-dasharray="5,3"/>
  <line x1="{$gchX}" y1="{$gchY}" x2="{$gchX}" y2="{$gndY}" stroke="#1e5fa8" stroke-width=".8" stroke-dasharray="3,3" opacity=".45"/>
  <rect x="{$lbRadX}" y="{$gndY}" width="52" height="12" rx="3" fill="#dbeafe" transform="translate(-26,3)"/>
  <text x="{$lbRadX}" y="{$gndY}" dy="12" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="7.5" font-weight="700" fill="#1e5fa8">Radio = {$rF} m</text>
  {$acotAltura}
  <text text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="7.5" font-weight="700" fill="#7a5500" dy="-3"><textPath href="#jib-path" startOffset="50%">Pluma {$pF} m</textPath></text>
  {$arco}
</svg>
SVG;
    }

    /**
     * Diagrama de la grúa estructural sobre orugas, al estilo de la pantalla del
     * indicador de momento de carga que el operador ve en cabina.
     *
     * La pluma va dibujada como celosía —dos cordones y sus diagonales— porque
     * es lo que distingue a esta máquina de una de pluma telescópica, y porque
     * el inspector compara el documento contra esa pantalla.
     *
     * Es una franja ancha y baja, con el dibujo a la izquierda y las cifras de
     * los dos ganchos a la derecha. Antes esas cifras iban en celdas de tabla
     * fuera del dibujo: ocupaban 158 pt de alto, empujaban el pie de la hoja a
     * la siguiente y además repetían lo que la tabla de la prueba ya decía.
     *
     * La posición del gancho auxiliar es la MISMA pluma abatida a otro ángulo
     * para esa prueba, así que se traza desde el pivote y en línea discontinua.
     * Sin prueba del auxiliar, su leyenda sale en blanco.
     */
    private function buildCraneLatticeSvg(array $pri, array $aux = []): string {
        $v = fn($a, $k) => (float)($a[$k] ?? 0);
        $rP = $v($pri, 'radio');  $lP = $v($pri, 'pluma');
        $hP = $v($pri, 'altura'); $aP = $v($pri, 'angulo');
        $rA = $v($aux, 'radio');  $lA = $v($aux, 'pluma');
        $hA = $v($aux, 'altura'); $aA = $v($aux, 'angulo');
        $hayAux = ($rA > 0 || $hA > 0);

        $W = 560; $H = 120; $gndY = 104;
        $pivX = 50; $pivY = 86;
        $zonaDibujo = 250;                  // de ahí a la derecha van las leyendas

        $escala = min(($zonaDibujo - $pivX) / max($rP, $rA, 1.0), ($pivY - 12) / max($hP, $hA, 1.0));
        $escala = max(min($escala, 9.0), 0.8);

        $puntaX = round($pivX + $rP * $escala, 1);
        $puntaY = round($pivY - $hP * $escala, 1);

        // ── Pluma de celosía ──
        $dx = $puntaX - $pivX; $dy = $puntaY - $pivY;
        $largo = max(sqrt($dx * $dx + $dy * $dy), 0.001);
        $nx = -$dy / $largo; $ny = $dx / $largo;
        $sep = 2.6;
        $c1 = sprintf('x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f"',
              $pivX + $nx * $sep, $pivY + $ny * $sep, $puntaX + $nx * $sep, $puntaY + $ny * $sep);
        $c2 = sprintf('x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f"',
              $pivX - $nx * $sep, $pivY - $ny * $sep, $puntaX - $nx * $sep, $puntaY - $ny * $sep);

        $celosia = '';
        $tramos = max(4, min(14, (int)round($largo / 9)));
        for ($i = 0; $i < $tramos; $i++) {
            $t0 = $i / $tramos; $t1 = ($i + 1) / $tramos;
            $ax = $pivX + $dx * $t0 + $nx * $sep; $ay = $pivY + $dy * $t0 + $ny * $sep;
            $bx = $pivX + $dx * $t1 - $nx * $sep; $by = $pivY + $dy * $t1 - $ny * $sep;
            $cx = $pivX + $dx * $t1 + $nx * $sep; $cy = $pivY + $dy * $t1 + $ny * $sep;
            $celosia .= sprintf('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#C49A28" stroke-width=".8"/>', $ax, $ay, $bx, $by)
                     .  sprintf('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#C49A28" stroke-width=".8"/>', $bx, $by, $cx, $cy);
        }

        // ── Posición de la pluma en la prueba del auxiliar ──
        $posAux = '';
        if ($hayAux) {
            $auxX = round($pivX + $rA * $escala, 1);
            $auxY = round($pivY - $hA * $escala, 1);
            $colgY = $gndY - 13;
            $posAux = sprintf(
                '<line x1="%d" y1="%d" x2="%.1f" y2="%.1f" stroke="#d9b65a" stroke-width="1.8" stroke-dasharray="5,3" stroke-linecap="round"/>'
              . '<circle cx="%.1f" cy="%.1f" r="2.2" fill="#d9b65a"/>'
              . '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%d" stroke="#94a3b8" stroke-width=".8" stroke-dasharray="3,2"/>'
              . '<path d="M %.1f,%d L %.1f,%d L %.1f,%d L %.1f,%d Z" fill="#1e5fa8"/>'
              . '<text x="%.1f" y="%d" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="6" font-weight="800" fill="#1e5fa8">AUX</text>',
                $pivX, $pivY, $auxX, $auxY,
                $auxX, $auxY,
                $auxX, $auxY, $auxX, $colgY,
                $auxX - 3.5, $colgY, $auxX + 3.5, $colgY, $auxX + 2.4, $colgY + 5, $auxX - 2.4, $colgY + 5,
                $auxX, $colgY - 3
            );
        }

        $cargaY = $gndY - 13;
        $carga = sprintf(
            '<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%d" stroke="#334155" stroke-width="1"/>'
          . '<path d="M %.1f,%d L %.1f,%d L %.1f,%d L %.1f,%d Z" fill="#0B2545"/>',
            $puntaX, $puntaY, $puntaX, $cargaY,
            $puntaX - 4.5, $cargaY, $puntaX + 4.5, $cargaY, $puntaX + 3, $cargaY + 6, $puntaX - 3, $cargaY + 6
        );

        $ang   = $aP > 0 ? $aP : ($rP > 0 && $lP >= $rP ? rad2deg(acos($rP / $lP)) : 0);
        $arcR  = 18;
        $arcEX = round($pivX + $arcR * cos(deg2rad($ang)), 1);
        $arcEY = round($pivY - $arcR * sin(deg2rad($ang)), 1);

        // ── Leyendas, una por gancho ──
        // Las medidas se muestran como se capturaron: 7.95 no debe salir como
        // 8.0, porque el inspector compara contra lo que tecleó.
        $med = function (float $n): string {
            $t = rtrim(rtrim(number_format($n, 2, '.', ''), '0'), '.');
            return ($t === '' ? '0' : $t) . ' m';
        };
        $leyenda = function (int $x, string $titulo, string $fondo, float $r, float $l, float $a, float $h, bool $hay) use ($med): string {
            $filas = [
                ['Radio de operación', $hay ? $med($r) : '—',                     '#1e5fa8'],
                ['Longitud de pluma',  $hay ? $med($l) : '—',                     '#7a5500'],
                ['Ángulo de trabajo',  $hay ? number_format($a, 1) . '°' : '—',   '#92400e'],
                ['Altura de izaje',    $hay ? $med($h) : '—',                     '#1a7a4a'],
            ];
            $A = 134;   // ancho de la caja
            $out = sprintf('<rect x="%d" y="6" width="%d" height="108" rx="4" fill="#fff" stroke="#cdd8e3" stroke-width="1"/>', $x, $A)
                 . sprintf('<rect x="%d" y="6" width="%d" height="15" rx="4" fill="%s"/>', $x, $A, $fondo)
                 . sprintf('<text x="%d" y="16.5" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="6.8" font-weight="700" fill="#fff">%s</text>', $x + $A / 2, $titulo);
            $y = 33;
            foreach ($filas as [$et, $val, $color]) {
                $out .= sprintf('<rect x="%d" y="%d" width="4" height="4" rx="1" fill="%s"/>', $x + 8, $y - 4, $color)
                      . sprintf('<text x="%d" y="%d" font-family="Inter,Arial,sans-serif" font-size="6.2" fill="#64748b">%s</text>', $x + 16, $y, $et)
                      . sprintf('<text x="%d" y="%d" text-anchor="end" font-family="Inter,Arial,sans-serif" font-size="8" font-weight="700" fill="%s">%s</text>', $x + $A - 8, $y, $color, $val);
                $y += 21;
            }
            return $out;
        };
        $legPri = $leyenda(272, 'GANCHO PRINCIPAL', '#0B2545', $rP, $lP, $ang, $hP, $rP > 0 || $hP > 0);
        $legAux = $leyenda(416, 'GANCHO AUXILIAR',  '#1e5fa8', $rA, $lA, $aA, $hA, $hayAux);

        return <<<SVG
<svg width="185mm" height="39.6mm" viewBox="0 0 {$W} {$H}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" style="display:block">
  <rect x="0" y="0" width="{$W}" height="{$H}" fill="#f7fafd"/>
  <line x1="4" y1="{$gndY}" x2="258" y2="{$gndY}" stroke="#94a3b8" stroke-width="1.6"/>
  <rect x="4" y="{$gndY}" width="254" height="6" fill="#e2e8f0"/>

  <rect x="8" y="94" width="62" height="10" rx="5" fill="#2d3748"/>
  <rect x="11" y="96" width="56" height="5" rx="2.5" fill="#4a5568"/>
  <circle cx="14" cy="99" r="2.8" fill="#1a202c"/><circle cx="64" cy="99" r="2.8" fill="#1a202c"/>
  <line x1="20" y1="94" x2="20" y2="104" stroke="#1a202c" stroke-width=".8"/>
  <line x1="30" y1="94" x2="30" y2="104" stroke="#1a202c" stroke-width=".8"/>
  <line x1="40" y1="94" x2="40" y2="104" stroke="#1a202c" stroke-width=".8"/>
  <line x1="50" y1="94" x2="50" y2="104" stroke="#1a202c" stroke-width=".8"/>
  <line x1="60" y1="94" x2="60" y2="104" stroke="#1a202c" stroke-width=".8"/>

  <rect x="12" y="82" width="44" height="12" rx="2" fill="#134074"/>
  <rect x="5" y="75" width="15" height="19" rx="2" fill="#0B2545"/>
  <text x="12.5" y="87" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="5" font-weight="700" fill="#cbd5e1">CW</text>
  <rect x="40" y="74" width="15" height="12" rx="2" fill="#1e5fa8"/>
  <rect x="43" y="77" width="4" height="4" rx="1" fill="#90cdf4" opacity=".8"/>
  <rect x="49" y="77" width="4" height="4" rx="1" fill="#90cdf4" opacity=".8"/>

  <line {$c1} stroke="#C49A28" stroke-width="1.7"/>
  <line {$c2} stroke="#C49A28" stroke-width="1.7"/>
  {$celosia}
  <circle cx="{$pivX}" cy="{$pivY}" r="3.4" fill="#C49A28"/>
  <circle cx="{$pivX}" cy="{$pivY}" r="1.5" fill="#fff"/>
  <circle cx="{$puntaX}" cy="{$puntaY}" r="2.5" fill="#C49A28"/>
  {$posAux}
  {$carga}

  <line x1="{$pivX}" y1="{$gndY}" x2="{$puntaX}" y2="{$gndY}" stroke="#1e5fa8" stroke-width="1.1" stroke-dasharray="4,3"/>
  <line x1="{$puntaX}" y1="{$gndY}" x2="{$puntaX}" y2="{$puntaY}" stroke="#1a7a4a" stroke-width="1.1" stroke-dasharray="4,3"/>
  <path d="M {$pivX},{$gndY} A {$arcR},{$arcR} 0 0,0 {$arcEX},{$arcEY}" fill="none" stroke="#C49A28" stroke-width="1.2"/>

  {$legPri}
  {$legAux}
</svg>
SVG;
    }

    /** Genera el SVG de diagrama de plataforma (MEWP/PTEM) — vista lateral de tijera/brazo con altura y radio. */
    private function buildPlatformSvg(float $radio, float $altura): string {
        $rF = $radio  > 0 ? number_format($radio,  1) . ' m' : 'NA';
        $hF = $altura > 0 ? number_format($altura, 1) . ' m' : 'NA';

        // Layout constants – viewBox 0 0 180 140
        $gndY    = 118;
        $baseTop = $gndY - 9;
        $maxScH  = $baseTop - 26;
        $scale   = $altura > 0 ? min($maxScH / $altura, 13.0) : 8.0;
        $scale   = max($scale, 3.5);
        $platTop = (int) round($baseTop - $altura * $scale);
        $platBot = $platTop + 7;

        $midX  = 72;  $halfW = 26;
        $lx    = $midX - $halfW;
        $rx    = $midX + $halfW;

        $sciY     = (int) round(($baseTop + $platBot) / 2);
        $railTop  = $platTop - 15;          // guard rail top bar y
        $hArrX    = $rx + 24;               // height arrow x
        $hLblY    = (int) round(($gndY + $platTop) / 2);
        $rLblY    = $gndY + 14;             // radius label y

        // Arrow head for height (pointing up): triangle tip at $platTop, base 8px below
        $ahTip = $platTop;
        $ahBL  = $platTop + 6;
        $ahLX  = $hArrX - 4;
        $ahRX  = $hArrX + 4;

        // Arrow head for radius (pointing right): tip at $rx+4
        $arTipX = $rx + 4;
        $arBaseX = $rx - 4;
        $arTY   = $rLblY - 3;
        $arBY   = $rLblY + 3;

        return <<<SVG
<svg viewBox="0 0 180 140" xmlns="http://www.w3.org/2000/svg" style="width:163px;height:127px;display:block">
  <line x1="2" y1="{$gndY}" x2="178" y2="{$gndY}" stroke="#cdd8e3" stroke-width="2.5"/>
  <rect x="2" y="{$gndY}" width="176" height="10" fill="#e8edf3"/>
  <ellipse cx="{$lx}" cy="{$gndY}" rx="9" ry="5" fill="#2d3748"/>
  <ellipse cx="{$lx}" cy="{$gndY}" rx="5" ry="3" fill="#4a5568"/>
  <ellipse cx="{$rx}" cy="{$gndY}" rx="9" ry="5" fill="#2d3748"/>
  <ellipse cx="{$rx}" cy="{$gndY}" rx="5" ry="3" fill="#4a5568"/>
  <rect x="{$lx}" y="{$baseTop}" width="52" height="9" rx="2" fill="#134074"/>
  <line x1="{$lx}" y1="{$baseTop}" x2="{$rx}" y2="{$platBot}" stroke="#1e5fa8" stroke-width="3" stroke-linecap="round"/>
  <line x1="{$rx}" y1="{$baseTop}" x2="{$lx}" y2="{$platBot}" stroke="#1e5fa8" stroke-width="3" stroke-linecap="round"/>
  <circle cx="{$midX}" cy="{$sciY}" r="4.5" fill="#C49A28"/>
  <circle cx="{$midX}" cy="{$sciY}" r="2" fill="#fff"/>
  <rect x="{$lx}" y="{$platTop}" width="52" height="7" rx="1" fill="#0B2545"/>
  <rect x="{$lx}" y="{$railTop}" width="3" height="15" rx="1" fill="#2d3748"/>
  <rect x="{$rx}" y="{$railTop}" width="3" height="15" rx="1" fill="#2d3748"/>
  <rect x="{$midX}" y="{$railTop}" width="3" height="15" rx="1" fill="#2d3748" opacity=".7"/>
  <line x1="{$lx}" y1="{$railTop}" x2="{$rx}" y2="{$railTop}" stroke="#2d3748" stroke-width="2.5"/>
  <line x1="{$hArrX}" y1="{$gndY}" x2="{$hArrX}" y2="{$ahBL}" stroke="#1a7a4a" stroke-width="1.8" stroke-dasharray="5,3"/>
  <polygon points="{$hArrX},{$ahTip} {$ahLX},{$ahBL} {$ahRX},{$ahBL}" fill="#1a7a4a"/>
  <rect x="{$hArrX}" y="{$hLblY}" width="40" height="14" rx="3" fill="#dcfce7" transform="translate(4,-7)"/>
  <text x="{$hArrX}" y="{$hLblY}" dy="5" dx="6" font-family="Arial,sans-serif" font-size="7.5" font-weight="700" fill="#1a7a4a">h = {$hF}</text>
  <line x1="{$midX}" y1="{$rLblY}" x2="{$arBaseX}" y2="{$rLblY}" stroke="#1e5fa8" stroke-width="1.8" stroke-dasharray="5,3"/>
  <polygon points="{$arTipX},{$rLblY} {$arBaseX},{$arTY} {$arBaseX},{$arBY}" fill="#1e5fa8"/>
  <rect x="{$midX}" y="{$rLblY}" width="44" height="14" rx="3" fill="#dbeafe" transform="translate(-22,-7)"/>
  <text x="{$midX}" y="{$rLblY}" dy="5" dx="-20" font-family="Arial,sans-serif" font-size="7.5" font-weight="700" fill="#1e5fa8">r = {$rF}</text>
  <text x="90" y="137" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" fill="#6b7280">Plataforma de Tijera / Scissor</text>
</svg>
SVG;
    }

    /** Genera el SVG de diagrama de plataforma articulada (boom/articulado) — vista lateral. */
    private function buildBoomSvg(float $radio, float $altura): string {
        $rF = $radio  > 0 ? number_format($radio,  1) . ' m' : 'NA';
        $hF = $altura > 0 ? number_format($altura, 1) . ' m' : 'NA';

        // viewBox 0 0 180 140
        $gndY   = 118;
        $baseW  = 38; $baseH = 10;
        $baseX  = 14; $baseY = $gndY - $baseH;

        // Pivot point (turntable center)
        $pivX = $baseX + $baseW / 2;
        $pivY = $baseY;

        // Scale: available horizontal = 180 - 20 = 160; available vertical = pivY - 20
        $availW = 160 - $pivX;
        $availH = $pivY - 22;
        $scale  = ($radio > 0 && $altura > 0)
            ? min($availW / $radio, $availH / $altura)
            : 2.8;
        $scale  = max(1.2, min($scale, 5.5));

        $tipX = round($pivX + $radio  * $scale);
        $tipY = round($pivY - $altura * $scale);

        // Clamp tip to stay within viewBox
        if ($tipX > 174) { $s = 174 / ($pivX + $radio * $scale); $tipX = 174; $tipY = round($pivY - $altura * $scale * $s); }
        if ($tipY < 18)  { $s = ($pivY - 18) / ($altura * $scale); $tipY = 18; $tipX = round($pivX + $radio * $scale * $s); }

        // Boom arm: lower boom from pivot up to mid, then upper boom to tip
        $midX = round($pivX + ($tipX - $pivX) * 0.55);
        $midY = round($pivY - ($pivY - $tipY) * 0.40);

        // Basket (platform) at tip
        $bskW = 14; $bskH = 10;
        $bskX = $tipX - $bskW / 2;
        $bskY = $tipY - $bskH;

        // Vertical dashed line for height — directly below basket tip
        $vArX  = (int) min($tipX, 170);

        // Horizontal dashed arrow for radio (below ground)
        $rLblY   = $gndY + 14;
        $midLblX = round(($pivX + $tipX) / 2);

        // Wheels
        $wR = 5;
        $w1X = $baseX + 8; $w2X = $baseX + $baseW - 8;

        // Cabin/turntable box
        $cabW = 12; $cabH = 8;
        $cabX = $pivX - $cabW / 2; $cabY = $pivY - $cabH;

        return <<<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 140" style="width:163px;height:127px;display:block">
  <!-- Ground line -->
  <line x1="0" y1="{$gndY}" x2="180" y2="{$gndY}" stroke="#6b7280" stroke-width="1.5"/>
  <!-- Base chassis -->
  <rect x="{$baseX}" y="{$baseY}" width="{$baseW}" height="{$baseH}" rx="2" fill="#374151" stroke="#111827" stroke-width="0.8"/>
  <!-- Wheels -->
  <circle cx="{$w1X}" cy="{$gndY}" r="{$wR}" fill="#1f2937" stroke="#374151" stroke-width="0.8"/>
  <circle cx="{$w2X}" cy="{$gndY}" r="{$wR}" fill="#1f2937" stroke="#374151" stroke-width="0.8"/>
  <!-- Cabin / turntable -->
  <rect x="{$cabX}" y="{$cabY}" width="{$cabW}" height="{$cabH}" rx="2" fill="#4b5563" stroke="#111827" stroke-width="0.7"/>
  <!-- Lower boom arm -->
  <line x1="{$pivX}" y1="{$pivY}" x2="{$midX}" y2="{$midY}" stroke="#1e5fa8" stroke-width="4" stroke-linecap="round"/>
  <!-- Upper boom arm -->
  <line x1="{$midX}" y1="{$midY}" x2="{$tipX}" y2="{$tipY}" stroke="#1e5fa8" stroke-width="3" stroke-linecap="round"/>
  <!-- Pivot circle -->
  <circle cx="{$pivX}" cy="{$pivY}" r="4" fill="#fbbf24" stroke="#92400e" stroke-width="1"/>
  <!-- Basket platform -->
  <rect x="{$bskX}" y="{$bskY}" width="{$bskW}" height="{$bskH}" rx="2" fill="#dbeafe" stroke="#1e5fa8" stroke-width="1.2"/>
  <!-- Worker icon in basket -->
  <circle cx="{$tipX}" cy="{$bskY}" r="3.5" fill="#fbbf24" stroke="#92400e" stroke-width="0.8"/>
  <!-- Vertical dashed line for height -->
  <line x1="{$vArX}" y1="{$tipY}" x2="{$vArX}" y2="{$gndY}" stroke="#374151" stroke-width="1" stroke-dasharray="4,3"/>
  <!-- Height label -->
  <rect x="{$vArX}" y="{$tipY}" width="36" height="14" rx="3" fill="#f0fdf4" stroke="#16a34a" stroke-width="0.8" transform="translate(-18,2)"/>
  <text x="{$vArX}" y="{$tipY}" dy="12" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" font-weight="700" fill="#166534">h = {$hF}</text>
  <!-- Horizontal dashed line for radius -->
  <line x1="{$pivX}" y1="{$rLblY}" x2="{$tipX}" y2="{$rLblY}" stroke="#1e5fa8" stroke-width="1" stroke-dasharray="4,3"/>
  <!-- Radius label -->
  <rect x="{$midLblX}" y="{$rLblY}" width="40" height="14" rx="3" fill="#dbeafe" stroke="#1e5fa8" stroke-width="0.8" transform="translate(-20,-7)"/>
  <text x="{$midLblX}" y="{$rLblY}" dy="5" dx="-18" font-family="Arial,sans-serif" font-size="7.5" font-weight="700" fill="#1e5fa8">r = {$rF}</text>
  <!-- Type label -->
  <text x="90" y="134" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" fill="#6b7280">Plataforma Articulada / Boom</text>
</svg>
SVG;
    }

    /** Normaliza texto: minúsculas, sin acentos ni ñ, sin espacios extremos. */
    /**
     * Firmantes de la revisión del dictamen.
     *
     * "Sustituto" es respecto del titular: José Marcos es el Director Técnico y
     * Yoselin lo sustituye. El cargo se deja aquí y no en la base porque
     * `usuarios` no tiene columna de puesto; si cambia, se corrige en un lugar.
     */
    private const FIRMANTE_TITULAR = [
        'clave'  => 'jose marcos',
        'nombre' => 'ING. JOSÉ MARCOS GONZÁLEZ CALDERÓN',
        'cargo'  => 'Director Técnico',
        'firma'  => 'uploads/firmas/firma_jose_marcos.jpg',
    ];
    // Sin archivo de respaldo a propósito: su firma sólo puede venir de su
    // cuenta (firma_imagen). uploads/firmas/firma_yoselin.jpg era una copia
    // de la firma del titular y ya no se usa.
    private const FIRMANTE_SUSTITUTO = [
        'clave'  => 'yoselin',
        'nombre' => 'ING. YOSELIN MARTÍNEZ JUÁREZ',
        'cargo'  => 'Director Técnico Sustituto',
        'firma'  => '',
    ];

    /** ¿El texto corresponde a José Marcos González Calderón? */
    private function esFirmanteTitular(string $texto): bool {
        $n = $this->normalizarTexto($texto);
        return str_contains($n, 'jose marcos') || str_contains($n, 'marcos gonzalez');
    }

    /**
     * Quién revisa y autoriza el dictamen.
     *
     * Nadie revisa su propio trabajo: si el dictamen lo firma José Marcos como
     * inspector, lo autoriza Yoselin; para cualquier otro inspector lo autoriza
     * José Marcos. Se compara contra el nombre y contra la cuenta, porque el
     * inspector puede venir por cualquiera de los dos.
     *
     * Un dictamen NUNCA lleva la firma de otra persona. Si a quien autoriza le
     * falta su firma, sale con su nombre y cargo y el recuadro sin imagen, y
     * 'aviso' explica qué falta para que la pantalla lo diga.
     *
     * @return array{nombre:string,cargo:string,firma_img:string,aviso:string}
     */
    private function resolverResponsable(string $inspectorNombre, string $inspectorUsuario): array {
        $esTitular = $this->inspectorEsTitular($inspectorNombre, $inspectorUsuario);
        $f = $esTitular ? self::FIRMANTE_SUSTITUTO : self::FIRMANTE_TITULAR;
        $autorizaSustituto = $esTitular;

        // La base manda sobre la constante: si ahí está el nombre completo o una
        // firma cargada desde el perfil, es la buena.
        $nombre   = $f['nombre'];
        $firmaRel = '';
        foreach ($this->usuariosPorNombre($f['clave']) as $row) {
            if (!empty($row['nombre']))       $nombre   = mb_strtoupper($row['nombre'], 'UTF-8');
            if (!empty($row['firma_imagen'])) $firmaRel = ltrim((string)$row['firma_imagen'], '/');
            break;
        }

        // Respaldo en archivo sólo para el titular: es su propia firma. El
        // sustituto no tiene respaldo: el archivo fijo que había para ella era
        // una copia de la firma del titular, y el dictamen salía con su nombre
        // y cargo pero con la rúbrica de otra persona.
        $motivo = '';
        if ($firmaRel === '' && !$autorizaSustituto) $firmaRel = $f['firma'];
        if ($autorizaSustituto && $firmaRel !== '' && $this->esFirmaDelTitular($firmaRel)) {
            // La que tiene cargada en su perfil es la del titular: tampoco sirve.
            $firmaRel = '';
            $motivo   = 'identica';
        }

        $img   = $this->firmaImgTag($firmaRel);
        $aviso = '';
        if ($img === '') {
            $quien = $nombre . ' (' . $f['cargo'] . ')';
            $aviso = $motivo === 'identica'
                ? "El dictamen salió sin la firma de quien lo autoriza: la firma registrada en el perfil de {$quien} "
                  . 'es idéntica a la del Director Técnico, así que no se usó. '
                : "El dictamen salió sin la firma de quien lo autoriza: {$quien} no tiene una firma propia registrada. ";
            $aviso .= 'Debe subir su propia firma en su perfil de usuario (Administración → Usuarios) y volver a generar el dictamen; '
                    . 'nunca se usa la firma de otra persona.';
        }

        return [
            'nombre'    => $nombre,
            'cargo'     => $f['cargo'],
            'firma_img' => $img,
            'aviso'     => $aviso,
        ];
    }

    /**
     * ¿El texto es el nombre completo del titular? Más estricto que
     * esFirmanteTitular(): éste decide qué firma se estampa, y un parecido
     * ("Marcos González" a secas) no basta para poner la rúbrica del titular.
     */
    private function esNombreCompletoTitular(string $texto): bool {
        $n = $this->normalizarTexto($texto);
        return str_contains($n, 'jose marcos gonzalez') || str_contains($n, 'marcos gonzalez calderon');
    }

    /**
     * ¿El inspector del documento es el titular? Lo usa resolverResponsable()
     * para decidir quién autoriza. La firma del inspector
     * (renderDictamenHtmlTemplate, resolverValoresCampos) usa la misma regla
     * sin el último recurso de cuentaEsTitular() (ver
     * firmaTitularEsDelInspector), para reconocer que la firma de su cuenta
     * es la suya. Antes la firma se
     * decidía con otro criterio (el nombre completo) y el mismo dictamen
     * trataba a la misma persona como titular para elegir quién autoriza y
     * como ajena para su propia rúbrica: con una cuenta de nombre abreviado
     * ("JOSE MARCOS") su firma se descartaba por "idéntica a la del Director
     * Técnico" y no había más salida que renombrar la cuenta.
     */
    private function inspectorEsTitular(string $inspectorNombre, string $inspectorUsuario): bool {
        // El inspector puede llegar como nombre o como cuenta. Si sólo viene la
        // cuenta se resuelve su nombre, porque una cuenta como "jmarcos" no se
        // parece al nombre y la regla se decidiría mal.
        if (!$this->esFirmanteTitular($inspectorNombre) && trim($inspectorUsuario) !== '') {
            $inspectorNombre = $this->nombreDeCuenta($inspectorUsuario) ?: $inspectorNombre;
        }
        return $this->esFirmanteTitular($inspectorNombre)
            || $this->cuentaEsTitular($inspectorUsuario);
    }

    /**
     * ¿Se puede poner el archivo de firma del titular (FIRMANTE_TITULAR['firma'])
     * como firma de este inspector, cuya cuenta no tiene firma_imagen?
     *
     * Más estricto que inspectorEsTitular(): aquí no se reconoce una firma que
     * la cuenta ya trae, sino que se pondría la rúbrica del titular a nombre de
     * alguien, y un parecido ("Marcos González" a secas, o una cuenta que
     * contiene "marcos") no basta. Vale el nombre completo del titular, o que
     * la cuenta sea la que el sistema toma como suya: la primera con "jose
     * marcos" en el nombre, de la que salen su nombre y su firma en el recuadro
     * de autorización (resolverResponsable) y en esFirmaDelTitular().
     */
    private function puedeUsarFirmaArchivoTitular(string $inspectorNombre, string $inspectorUsuario): bool {
        if ($this->esNombreCompletoTitular($inspectorNombre)) return true;
        $u = $this->normalizarTexto($inspectorUsuario);
        if ($u === '') return false;
        $titular = $this->usuariosPorNombre(self::FIRMANTE_TITULAR['clave'])[0] ?? null;
        return $titular !== null && $this->normalizarTexto((string)($titular['usuario'] ?? '')) === $u;
    }

    /**
     * ¿La imagen es la misma firma del titular (su archivo o la de su
     * cuenta)? Se compara el contenido, no el nombre: el archivo del sustituto
     * que venía en el repositorio era una copia byte por byte del titular.
     */
    private function esFirmaDelTitular(string $rel): bool {
        $abs = __DIR__ . '/../' . ltrim($rel, '/');
        if (!is_file($abs)) return false;
        $huella = @sha1_file($abs);
        if (!$huella) return false;

        $delTitular = [self::FIRMANTE_TITULAR['firma']];
        foreach ($this->usuariosPorNombre(self::FIRMANTE_TITULAR['clave']) as $row) {
            if (!empty($row['firma_imagen'])) $delTitular[] = ltrim((string)$row['firma_imagen'], '/');
            break;
        }
        foreach ($delTitular as $t) {
            $absT = __DIR__ . '/../' . ltrim($t, '/');
            if (realpath($absT) !== false && realpath($absT) === realpath($abs)) return true;
            if (is_file($absT) && @sha1_file($absT) === $huella) return true;
        }
        return false;
    }

    /**
     * ¿La cuenta es la de José Marcos? Se compara contra la cuenta que tenga
     * registrada, no contra el texto: "jmarcos" no se parece a su nombre.
     */
    private function cuentaEsTitular(string $usuario): bool {
        if (trim($usuario) === '') return false;
        $u = $this->normalizarTexto($usuario);
        $filas = $this->usuariosPorNombre(self::FIRMANTE_TITULAR['clave']);
        foreach ($filas as $row) {
            if ($this->normalizarTexto((string)($row['usuario'] ?? '')) === $u) return true;
        }
        // Último recurso, SÓLO cuando el titular no está dado de alta: una
        // cuenta que lo nombra se toma como suya. Ante la duda conviene que
        // autorice el sustituto; el error contrario —que revisara su propio
        // trabajo— es el que sí invalida el dictamen. Antes se aplicaba aunque
        // el titular sí tuviera cuenta, y cualquier usuario con «marcos»
        // («marcos.lopez») pasaba por el titular: autorizaba la sustituta y la
        // defensa de firma ajena no se aplicaba a su cuenta.
        return !$filas && str_contains($u, 'marcos');
    }

    /**
     * ¿La firma idéntica a la del titular que trae la cuenta del inspector es
     * la suya? Decide si se estampa (renderDictamenHtmlTemplate,
     * resolverValoresCampos). Más estricto que inspectorEsTitular(): sin el
     * último recurso de cuentaEsTitular() («la cuenta contiene marcos»), que
     * sirve para elegir quién autoriza pero no para poner la rúbrica del
     * titular a nombre de otro. Vale el nombre del titular (también el
     * abreviado «JOSE MARCOS» de su propia cuenta) o su cuenta registrada.
     */
    private function firmaTitularEsDelInspector(string $inspectorNombre, string $inspectorUsuario): bool {
        if (!$this->esFirmanteTitular($inspectorNombre) && trim($inspectorUsuario) !== '') {
            $inspectorNombre = $this->nombreDeCuenta($inspectorUsuario) ?: $inspectorNombre;
        }
        return $this->esFirmanteTitular($inspectorNombre)
            || $this->puedeUsarFirmaArchivoTitular($inspectorNombre, $inspectorUsuario);
    }

    /** Nombre completo de una cuenta, o '' si no existe. */
    private function nombreDeCuenta(string $usuario): string {
        try {
            $st = $this->pdo->prepare("SELECT usuario, nombre FROM usuarios");
            $st->execute();
            $buscado = $this->normalizarTexto($usuario);
            foreach ($st->fetchAll() as $r) {
                if ($this->normalizarTexto((string)($r['usuario'] ?? '')) === $buscado) {
                    return (string)($r['nombre'] ?? '');
                }
            }
            return '';
        } catch (\Throwable $e) {
            return '';
        }
    }

    /**
     * Usuarios cuyo nombre contiene la clave, comparando sin acentos.
     *
     * El filtrado se hace en PHP y no con LIKE: "José" no empata con "jose" a
     * menos que la colación de la base sea insensible a acentos, y eso cambia
     * entre servidores. Con normalizarTexto el resultado es el mismo siempre.
     */
    private function usuariosPorNombre(string $clave): array {
        try {
            $rows = $this->pdo->query("SELECT usuario, nombre, firma_imagen FROM usuarios ORDER BY id")->fetchAll();
        } catch (\Throwable $e) {
            error_log('[Certificaciones] usuariosPorNombre: ' . $e->getMessage());
            return [];
        }
        $clave = $this->normalizarTexto($clave);
        return array_values(array_filter(
            $rows,
            fn($r) => str_contains($this->normalizarTexto((string)($r['nombre'] ?? '')), $clave)
        ));
    }

    /** <img> en base64 de una firma, o cadena vacía si el archivo no está. */
    private function firmaImgTag(string $rel): string {
        if ($rel === '') return '';
        $abs = __DIR__ . '/../' . ltrim($rel, '/');
        if (!is_file($abs)) return '';
        $ext  = strtolower(pathinfo($abs, PATHINFO_EXTENSION));
        $mime = $ext === 'png' ? 'image/png' : 'image/jpeg';
        $b64  = base64_encode((string)file_get_contents($abs));
        return "<img src='data:{$mime};base64,{$b64}' style='max-width:120px;max-height:50px;object-fit:contain;'>";
    }

    private function normalizarTexto(string $s): string {
        $s = mb_strtolower(trim($s), 'UTF-8');
        return strtr($s, [
            'á'=>'a','é'=>'e','í'=>'i','ó'=>'o','ú'=>'u','ü'=>'u','ñ'=>'n',
            'Á'=>'a','É'=>'e','Í'=>'i','Ó'=>'o','Ú'=>'u','Ü'=>'u','Ñ'=>'n',
        ]);
    }

    /** Reemplaza cada div.foto-placeholder en el HTML del dictamen con la imagen real en base64. */
    /**
     * @param bool $conPruebaCarga  false cuando la sección de prueba de carga
     *   no se va a imprimir. Entonces la página se queda a un tercio, así que
     *   la evidencia ocupa el hueco: caben más fotos y más grandes. El dictamen
     *   no se rellena con adorno, se rellena con lo que sí se inspeccionó.
     */
    private function inyectarFotosDictamen(string $html, string $evidenciaUrl, bool $conPruebaCarga = true): string {
        if (!$evidenciaUrl) return $html;

        // Resolver ruta local
        $localPath = rtrim(str_replace(
            rtrim(UPLOAD_URL, '/'),
            rtrim(UPLOAD_DIR, '/'),
            rtrim($evidenciaUrl, '/')
        ), '/') . '/';
        // La liga puede estar guardada en otra forma que la de UPLOAD_URL
        // (https con el dominio de producción, '/uploads/…' o 'uploads/…'
        // cuando UPLOAD_URL es absoluta): entonces no se reconocía y el
        // dictamen salía sin fotos. Se toma lo que sigue a uploads/ y se lee
        // del disco, nunca por HTTP. Sólo carpetas dentro de uploads/.
        if (!is_dir($localPath)) {
            $ruta = rawurldecode((string)(parse_url(trim($evidenciaUrl), PHP_URL_PATH) ?: ''));
            $base = realpath(rtrim(UPLOAD_DIR, '/\\'));
            if ($base && preg_match('#(?:^|/)uploads/(.+)$#', $ruta, $m)) {
                $dir = realpath($base . '/' . trim($m[1], '/'));
                if ($dir && str_starts_with($dir, $base . DIRECTORY_SEPARATOR)) $localPath = $dir . '/';
            }
        }

        if (!is_dir($localPath)) return $html;

        $archivos = glob($localPath . '*.{jpg,jpeg,png,JPG,JPEG,PNG,webp,WEBP}', GLOB_BRACE);
        if (empty($archivos)) return $html;

        // Orden natural: «Evidencia_10» va después de «Evidencia_9», no después de la 1
        sort($archivos, SORT_NATURAL | SORT_FLAG_CASE);
        $tope   = $conPruebaCarga ? 9   : 12;
        $altura = $conPruebaCarga ? 102 : 155;
        $archivos = array_slice($archivos, 0, $tope);

        // Convertir todas las fotos a base64
        $fotos = [];
        foreach ($archivos as $path) {
            if (!file_exists($path)) continue;
            $ext  = strtolower(pathinfo($path, PATHINFO_EXTENSION));
            $mime = in_array($ext, ['png']) ? 'image/png' : (in_array($ext, ['webp']) ? 'image/webp' : 'image/jpeg');
            $fotos[] = ['mime' => $mime, 'b64' => base64_encode(file_get_contents($path))];
        }
        if (empty($fotos)) return $html;

        $total = count($fotos);

        // Siempre reconstruir como cuadrícula general (sin sub-títulos ni descripciones)
        $filas = '';
        foreach (array_chunk($fotos, 3) as $fila) {
            $filas .= '<tr>';
            foreach ($fila as $f) {
                $filas .= '<td class="foto-card" style="padding:4px;text-align:center;vertical-align:middle;">'
                        . "<img src=\"data:{$f['mime']};base64,{$f['b64']}\" "
                        . 'style="max-width:100%;max-height:' . $altura . 'px;object-fit:contain;display:block;margin:0 auto;">'
                        . '</td>';
            }
            // Rellenar celdas vacías en la última fila
            $vacias = 3 - count($fila);
            for ($i = 0; $i < $vacias; $i++) {
                $filas .= '<td class="foto-card" style="background:#f9fafb;"></td>';
            }
            $filas .= '</tr>';
        }

        $nuevaSeccion = '<table width="100%" cellpadding="0" cellspacing="0" '
                      . 'style="border-collapse:collapse;border:1px solid #cdd8e3;">'
                      . $filas . '</table>';

        // Reemplazar el bloque de fotos usando strpos (sin regex sobre HTML gigante con base64)
        // Busca desde <div class="foto-section-title"> hasta el </table> de foto-grid-ganchos
        $marcaInicio = '<div class="foto-section-title"';
        $marcaCierre = 'class="foto-grid-ganchos"';
        $posInicio   = strpos($html, $marcaInicio);
        if ($posInicio !== false) {
            $posCierre = strpos($html, $marcaCierre, $posInicio);
            if ($posCierre !== false) {
                // Avanzar hasta el </table> después del marcador
                $posTablaFin = strpos($html, '</table>', $posCierre);
                if ($posTablaFin !== false) {
                    $html = substr($html, 0, $posInicio)
                          . $nuevaSeccion
                          . substr($html, $posTablaFin + 8); // 8 = strlen('</table>')
                }
            }
        }

        // Actualizar el contador de evidencias en el título de sección
        $html = str_replace(
            '9 Evidencias visuales de la inspección',
            "{$total} Evidencias visuales de la inspección",
            $html
        );

        return $html;
    }

    /** Genera el HTML de las filas del checklist para inyectar en plantillas de dictamen. */
    private function buildDictamenChecklistRows(array $items): string {
        if (empty($items)) return '<tr><td colspan="2" style="padding:6px 12px;font-size:8pt;color:#64748b">Sin ítems registrados</td></tr>';

        $rows = '';
        $seccionActual = '';
        foreach ($items as $item) {
            $sec  = htmlspecialchars($item['seccion_nombre'] ?? '', ENT_QUOTES, 'UTF-8');
            $desc = htmlspecialchars($item['descripcion']   ?? '', ENT_QUOTES, 'UTF-8');
            $val  = $item['valor'] ?? '';

            if ($val === 'C')        { $label = '✓ CONFORME';     $color = '#1a7a4a'; $bg = '#e6f7ef'; }
            elseif ($val === 'NC')   { $label = '✗ NO CONFORME';  $color = '#c62828'; $bg = '#fdf3f3'; }
            else                     { $label = 'N/A';             $color = '#64748b'; $bg = '#f9fafb'; }

            if ($sec !== $seccionActual) {
                $rows .= "<tr><td colspan=\"2\" style=\"background:#0B2545;color:#fff;font-weight:700;"
                       . "font-size:7.5pt;padding:3px 10px;letter-spacing:.5px;\">{$sec}</td></tr>\n";
                $seccionActual = $sec;
            }
            $rows .= "<tr style=\"background:{$bg}\">"
                   . "<td style=\"padding:3px 10px;font-size:8pt;border-bottom:1px solid #e8edf4;width:70%\">{$desc}</td>"
                   . "<td style=\"padding:3px 10px;font-size:8pt;font-weight:700;color:{$color};"
                   . "border-bottom:1px solid #e8edf4;text-align:center\">{$label}</td>"
                   . "</tr>\n";
        }
        return $rows;
    }

    /**
     * Quita del certificado el bloque de horquillas cuando el equipo no las
     * tiene capturadas.
     *
     * La plantilla es la misma para toda la maquinaria, así que el bloque va
     * delimitado por comentarios y se recorta entero: dejarlo con los campos
     * vacíos pondría un apartado "HORQUILLAS" en blanco en el certificado de
     * una grúa, que no las lleva.
     */
    /**
     * Quita la sección de prueba de carga del dictamen cuando no hay dos
     * pruebas capturadas.
     *
     * El formulario del inspector guarda siempre la estructura completa —una
     * fila por prueba con todas sus columnas— aunque no se escriba nada, así
     * que "no hubo prueba de carga" no se nota por la ausencia del dato sino
     * porque las filas vienen vacías. Sin este recorte el dictamen imprimía una
     * tabla de NA, un croquis con ceros y un texto afirmando que el equipo
     * "respondió correctamente en ambas pruebas realizadas".
     *
     * Se exigen las dos: una prueba a medias no sostiene el dictamen, y media
     * tabla oficial es peor que ninguna. Donde la plantilla trae una sola
     * prueba —la estática de las canastillas y de las orejas de carga— basta
     * esa (ver pruebaCargaSuficiente).
     *
     * Las normas acreditadas y de referencia viven dentro de la franja de
     * resultado de esta misma sección, y tienen que salir siempre. Por eso la
     * plantilla lleva una franja de respaldo que sólo aparece cuando la sección
     * se va.
     */
    /** Marcas que sólo sirven para localizar; nunca viajan en el documento. */
    private const MARCAS_PC_SUELTAS = [
        '<!--PC_TITULO_PAG-->', '<!--/PC_TITULO_PAG-->',
        '<!--PC_METODOLOGIA-->', '<!--/PC_METODOLOGIA-->',
        '<!--METODOLOGIA-->', '<!--/METODOLOGIA-->',
    ];

    private function recortarBloquePruebaCarga(string $html, array $pc): string {
        $marcas   = ['<!--BLOQUE_PRUEBA_CARGA-->', '<!--/BLOQUE_PRUEBA_CARGA-->'];
        $respaldo = ['<!--BLOQUE_NORMAS_SIN_PC-->', '<!--/BLOQUE_NORMAS_SIN_PC-->'];

        if ($this->pruebaCargaSuficiente($pc)) {
            // Se conserva la sección y se va el respaldo. Las marcas no tienen
            // por qué viajar dentro del documento que recibe el cliente.
            $html = preg_replace('/<!--BLOQUE_NORMAS_SIN_PC-->.*?<!--\/BLOQUE_NORMAS_SIN_PC-->/s', '', $html) ?? $html;
            return str_replace(array_merge($marcas, $respaldo, self::MARCAS_PC_SUELTAS), '', $html);
        }

        $html = preg_replace('/<!--BLOQUE_PRUEBA_CARGA-->.*?<!--\/BLOQUE_PRUEBA_CARGA-->/s', '', $html) ?? $html;
        $html = $this->quitarRastrosPruebaCarga($html);
        return str_replace(array_merge($marcas, $respaldo, self::MARCAS_PC_SUELTAS), '', $html);
    }

    /**
     * Lo demás que el dictamen dice sobre la prueba de carga cuando no la hubo.
     *
     * Quitar la sección y dejar el resto sería peor que no quitar nada: el
     * encabezado de la página seguiría anunciando "Load Test", y la lista de
     * metodología seguiría afirmando que se hizo una prueba de carga al equipo
     * —una actividad que no se realizó, declarada en un documento acreditado—.
     */
    private function quitarRastrosPruebaCarga(string $html): string {
        // El encabezado de la página deja de anunciar la prueba.
        $html = preg_replace('/<!--PC_TITULO_PAG-->.*?<!--\/PC_TITULO_PAG-->/s', '', $html) ?? $html;

        // La lista de metodología pierde ese punto y se reacomoda: si se dejara
        // el hueco, la numeración saltaría y parecería un defecto de impresión.
        if (!preg_match('/<!--METODOLOGIA-->(.*?)<!--\/METODOLOGIA-->/s', $html, $m)) return $html;

        $tabla = $m[1];
        preg_match_all('/<td>.*?<\/td>/s', $tabla, $celdas);
        // Se descarta el punto de la prueba y también las celdas de relleno: la
        // rejilla es de dos columnas y con un punto menos el relleno sobra o
        // cambia de sitio, así que se vuelve a poner al final si hace falta.
        $puntos = array_values(array_filter(
            $celdas[0] ?? [],
            fn($td) => !str_contains($td, 'Prueba de carga al equipo')
                    && trim(strip_tags($td)) !== ''
        ));
        if (!$puntos) return $html;

        // Renumerar las viñetas y volver a armar la rejilla de dos columnas.
        if (count($puntos) % 2 !== 0) $puntos[] = '<td></td>';
        $filas = '';
        foreach (array_chunk($puntos, 2) as $par) {
            $filas .= "<tr>\n";
            foreach ($par as $td) $filas .= $td . "\n";
            $filas .= "</tr>\n";
        }
        // La numeración va por orden de aparición, no por posición en la fila.
        $i = 0;
        $filas = preg_replace_callback(
            '/(<text\b[^>]*>)\d+(<\/text>)/',
            function ($x) use (&$i) { $i++; return $x[1] . $i . $x[2]; },
            $filas
        ) ?? $filas;

        $abre  = strpos($tabla, '>', strpos($tabla, '<table')) + 1;
        $nueva = substr($tabla, 0, $abre) . "\n" . $filas . '</table>';

        return str_replace($m[0], '<!--METODOLOGIA-->' . $nueva . '<!--/METODOLOGIA-->', $html);
    }

    /**
     * Cuántas pruebas trae capturadas el registro.
     *
     * Cuenta una fila como hecha si tiene algún valor propio del inspector. Se
     * excluyen las claves que no son medición —la plantilla y el tipo de
     * plataforma, que el formulario rellena solo— porque si contaran, un
     * registro sin tocar parecería lleno.
     */
    private function pruebasCargaCapturadas(array $pc): int {
        $hechas = 0;
        foreach ($pc as $clave => $fila) {
            if (!is_array($fila) || $clave === 'plantilla') continue;
            foreach ($fila as $campo => $valor) {
                if (in_array($campo, ['tipo_plataforma', 'plantilla'], true)) continue;
                if (is_array($valor)) continue;
                if (trim((string)$valor) !== '') { $hechas++; break; }
            }
        }
        return $hechas;
    }

    /**
     * Si la prueba de carga está completa como para imprimirse.
     *
     * Se piden dos pruebas —sin y con carga, de trabajo y de sobrecarga—, y
     * en la grúa de celosía, que trae cuatro renglones, siguen bastando dos.
     * Pero hay plantillas de una sola prueba: la estática de las
     * canastillas y de las orejas de carga. Con "dos" fijo, esa prueba nunca
     * se imprimía aunque estuviera capturada completa, y el dictamen salía
     * con la franja de "capacidades validadas por memoria de cálculo" en su
     * lugar.
     *
     * Las filas se cuentan sobre lo que guardó el formulario, que siempre trae
     * todas las de su plantilla, llenas o no.
     */
    private function pruebaCargaSuficiente(array $pc): bool {
        $filas = 0;
        foreach ($pc as $clave => $fila) {
            if (is_array($fila) && $clave !== 'plantilla') $filas++;
        }
        if ($filas === 0) return false;
        return $this->pruebasCargaCapturadas($pc) >= min(2, $filas);
    }

    /**
     * Prueba hidrostática (recipientes sujetos a presión). En el dictamen de
     * estos equipos el bloque va siempre —sin datos sale NA, y Calidad ya fue
     * avisada antes de aprobar—; en el certificado sólo si se capturó.
     */
    private function aplicarPruebaHidrostatica(string $html, array $d, bool $siempre): string {
        if (strpos($html, '<!--BLOQUE_PRUEBA_HIDRO-->') === false) return $html;
        if (!class_exists('PruebaHidrostatica')) require_once __DIR__ . '/PruebaHidrostatica.php';
        $ph = PruebaHidrostatica::leer($d['prueba_hidrostatica'] ?? null);
        if (!$ph && !$siempre) {
            return preg_replace('/<!--BLOQUE_PRUEBA_HIDRO-->.*?<!--\/BLOQUE_PRUEBA_HIDRO-->/s', '', $html) ?? $html;
        }
        $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
        $filas = '';
        foreach (PruebaHidrostatica::renglones($ph) as $i => [$es, $en, $val]) {
            $bg = $i % 2 ? '#ffffff' : '#f6f8fb';
            $filas .= '<tr style="background:' . $bg . '">'
                    . '<td style="padding:3.5px 14px;border-bottom:1px solid #e3e9f0;color:#5a6779;width:44%">' . $e($es)
                    . ' <span style="color:#98a3b3;font-style:italic">· ' . $e($en) . '</span></td>'
                    . '<td style="padding:3.5px 14px;border-bottom:1px solid #e3e9f0;color:#0B2545;font-weight:bold">' . $val . '</td></tr>';
        }
        $res   = PruebaHidrostatica::resultado($ph);
        $color = $res === 'APROBADA' ? '#1f6f3a' : ($res === 'NO APROBADA' ? '#a32d2d' : '#64748b');
        $obs   = trim((string)($ph['observaciones'] ?? ''));
        $u     = $ph['unidad'] ?? 'psi';
        $map = [
            '{ph_filas}'         => $filas,
            '{ph_resultado}'     => $e($res),
            '{ph_color}'         => $color,
            '{ph_observaciones}' => $obs !== ''
                ? '<div style="padding:6px 14px;font-size:7.6pt;color:#1a2940;background:#fffdf5;border-left:3px solid #C49A28"><strong>Observaciones:</strong> ' . nl2br($e($obs)) . '</div>'
                : '',
            '{ph_presion}'       => ($ph['presion_prueba'] ?? '') !== ''
                ? $e($ph['presion_prueba'] . ' ' . $u) . (($ph['tiempo'] ?? '') !== '' ? ' · ' . $e($ph['tiempo']) . ' min' : '')
                : 'NA',
            '{ph_mawp}'          => ($ph['mawp'] ?? '') !== '' ? $e($ph['mawp'] . ' ' . $u) : 'NA',
        ];
        $html = str_replace(array_keys($map), array_values($map), $html);
        return str_replace(['<!--BLOQUE_PRUEBA_HIDRO-->', '<!--/BLOQUE_PRUEBA_HIDRO-->'], '', $html);
    }

    private function recortarBloqueHorquillas(string $html, array $d): string {
        $horq = !empty($d['horquillas']) ? (json_decode($d['horquillas'], true) ?? []) : [];
        $hay  = false;
        foreach (['capacidad', 'centro_gravedad', 'serie', 'marca'] as $c) {
            if (trim((string)($horq[$c] ?? '')) !== '') { $hay = true; break; }
        }
        if ($hay) {
            // Se conserva el bloque, pero sin las marcas: no tienen por qué
            // viajar dentro del documento que recibe el cliente.
            return str_replace(['<!--BLOQUE_HORQUILLAS-->', '<!--/BLOQUE_HORQUILLAS-->'], '', $html);
        }

        return preg_replace(
            '/<!--BLOQUE_HORQUILLAS-->.*?<!--\/BLOQUE_HORQUILLAS-->/s', '', $html
        ) ?? $html;
    }

    /** Devuelve [html_normas_acreditadas, html_normas_referencia] para el tipo de maquinaria. */
    private function obtenerNormasHtml(string $maquinaria): array {
        if (!$maquinaria) return ['—', '—'];
        $stmt = $this->pdo->prepare(
            "SELECT mn.norma, mn.tipo
             FROM maquinaria_normas mn
             INNER JOIN maquinaria_tipos t ON t.id = mn.maquinaria_tipo_id
             WHERE t.nombre = ? ORDER BY mn.tipo, mn.norma"
        );
        $stmt->execute([$maquinaria]);
        $rows = $stmt->fetchAll();

        $acred = array_filter($rows, fn($r) => ($r['tipo'] ?? 'acreditada') !== 'referencia');
        $ref   = array_filter($rows, fn($r) => ($r['tipo'] ?? '') === 'referencia');

        // El renglón se parte donde quepa, y con claves como NMX-GR-9927-1-IMNC-2019
        // partía a media norma ("NMX-GR-23814-" / "IMNC-2011"), que se lee como si
        // fueran dos. Los guiones internos pasan a guion de no separación (U+2011,
        // que DejaVu sí dibuja) para que el corte caiga siempre entre normas.
        // white-space:nowrap no sirve: mPDF lo ignora en línea.
        $fmt = function ($arr) {
            $n = array_map(
                fn($r) => str_replace(
                    '-', "\u{2011}",
                    htmlspecialchars($r['norma'], ENT_QUOTES, 'UTF-8')
                ),
                $arr
            );
            return $n ? implode(' · ', $n) : '—';
        };

        return [$fmt($acred), $fmt($ref)];
    }

    /**
     * Carga la plantilla de certificado correcta, sustituye los tokens {campo} y retorna HTML listo para mPDF.
     * El tipo de plantilla se resuelve así (mayor a menor prioridad):
     *   1. $d['plantilla_tipo']  — pasado explícitamente por el llamador
     *   2. 'equipos' — el formato de los certificados de maquinaria
     *
     * Ya no se lee $_SESSION['plantilla_tipo']: la API nunca abre sesión PHP,
     * así que la elección del selector de Calidad no llegaba aquí; y si algún
     * día se abriera, una elección global por navegador cambiaría el formato
     * de todos los equipos (con el de personal saldrían en blanco). El
     * selector de Calidad queda sólo como vista previa de los formatos.
     */
    private function renderCertTemplate(array $d, string $qrB64, bool $sinSellos = false): string {
        $registros    = require __DIR__ . '/../config/plantillas.php';
        $tipoPlantilla = $d['plantilla_tipo'] ?? 'equipos';
        if (!isset($registros[$tipoPlantilla])) $tipoPlantilla = 'equipos';

        $templatePath = __DIR__ . '/../' . $registros[$tipoPlantilla]['archivo'];
        if (!file_exists($templatePath)) {
            return $this->htmlCertificado($d, $qrB64);
        }

        $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');

        $vigencia = '';
        if (!empty($d['fecha_inspeccion'])) {
            try {
                $fv = new \DateTime($d['fecha_inspeccion']);
                $fv->modify('+1 year');
                $vigencia = $fv->format('d/m/Y');
            } catch (\Exception $ex) {}
        }

        $noAcreditacion = numeroAcreditacion();

        // Mapa común + campos específicos por tipo
        $map = [
            '{folio}'           => $e(self::folioDocumento($d)),
            '{no_acreditacion}' => $e($noAcreditacion),
            '{anexo_acreditacion}' => $e(textoAnexoAcreditacion()),
            '{anexo_clausula}'  => $e(textoAnexoClausula()),
            '{qr_imagen}'       => $qrB64,
        ];

        if ($tipoPlantilla === 'personal') {
            $map += [
                '{participante}'  => $e($d['participante']  ?? $d['nombre']     ?? ''),
                '{puesto}'        => $e($d['puesto']         ?? $d['cargo']      ?? ''),
                '{curp}'          => $e($d['curp']           ?? ''),
                '{fecha_emision}' => $e($d['fecha_fmt']      ?? ''),
                '{programa}'      => $e($d['programa']       ?? $d['curso']      ?? ''),
                '{empresa}'       => $e($d['empresa']        ?? $d['cliente']    ?? ''),
            ];
        } elseif ($tipoPlantilla === 'accesorios') {
            $map += [
                '{cliente}'          => $e($d['cliente']       ?? ''),
                '{domicilio}'        => $e($d['direccion']     ?? ''),
                '{resumen_items}'    => $e($d['resumen_items'] ?? $d['descripcion'] ?? ''),
                '{fecha_inspeccion}' => $e($d['fecha_fmt']     ?? ''),
                '{vigencia}'         => $e($vigencia),
            ];
        } else { // equipos (default)
            $map += [
                '{cliente}'           => $e($d['cliente']    ?? ''),
                '{domicilio}'         => $e($d['direccion']  ?? ''),
                '{tipo_maquinaria}'   => $e(textoEstandar($d['maquinaria'] ?? '')),
                '{capacidad}'         => $e($d['capacidad']  ?? ''),
                '{marca}'             => $e($d['marca']       ?? ''),
                '{modelo}'            => $e($d['modelo']      ?? ''),
                '{no_serie}'          => $e($d['serie']       ?? ''),
                '{no_identificacion}' => $e($d['id_equipo']  ?? ''),
                '{fecha_inspeccion}'  => $e($d['fecha_fmt']  ?? ''),
                '{vigencia}'          => $e($vigencia),
            ];

            // Normas del alcance: el certificado debe decir bajo qué se
            // inspeccionó, igual que ya lo hace el dictamen.
            [$normasAcred, $normasRef] = $this->obtenerNormasHtml($d['maquinaria'] ?? '');
            $map['{{normas_acreditadas}}'] = $normasAcred;
            $map['{{normas_referencia}}']  = $normasRef;

            // Horquillas: sólo las llevan montacargas y telehandlers, así que
            // sus campos se suman aquí y el bloque se recorta más abajo cuando
            // el equipo no tiene ninguno capturado.
            $horq = !empty($d['horquillas']) ? (json_decode($d['horquillas'], true) ?? []) : [];
            $map['{horquilla_marca}']     = $e($horq['marca']           ?? '');
            $map['{horquilla_serie}']     = $e($horq['serie']           ?? '');
            $map['{horquilla_capacidad}'] = $e($horq['capacidad']       ?? '');
            $map['{horquilla_cg}']        = $e($horq['centro_gravedad'] ?? '');
        }

        $html = file_get_contents($templatePath);
        $html = $this->recortarBloqueHorquillas($html, $d);
        $html = $this->aplicarPruebaHidrostatica($html, $d, false);
        $html = str_replace(array_keys($map), array_values($map), $html);

        if ($sinSellos) {
            $html = preg_replace('/<img[^>]*class=["\'][^"\']*avba-sello[^"\']*["\'][^>]*\/?>/i', '', $html);
            $html = str_replace('</head>', '<style>.avba-sello{display:none!important;}</style></head>', $html);
        }

        return $html;
    }

    /**
     * Tipografías de la marca para mPDF: Inter (texto) y Montserrat (títulos),
     * en TTF estático (mPDF no lee woff2 ni fuentes variables).
     *
     * Se registran con nombres propios —avbainter, avbamont— y no como "Inter"
     * o "Montserrat": los certificados ya piden esas familias en su CSS y hoy
     * salen en DejaVu. Con el mismo nombre cambiarían de tipografía sin que
     * nadie lo pidiera; así sólo las usa la plantilla que las nombra.
     */
    public static function fuentesAvba(): array {
        $dir = __DIR__ . '/../assets/fonts/ttf';
        if (!is_dir($dir)) return [];
        $cfg   = (new \Mpdf\Config\ConfigVariables())->getDefaults();
        $fonts = (new \Mpdf\Config\FontVariables())->getDefaults();
        return [
            'fontDir'  => array_merge($cfg['fontDir'], [$dir]),
            'fontdata' => $fonts['fontdata'] + [
                'avbainter' => ['R' => 'inter-400.ttf', 'B' => 'inter-700.ttf'],
                'avbamont'  => ['R' => 'montserrat-800.ttf', 'B' => 'montserrat-900.ttf'],
            ],
        ];
    }

    /**
     * Convierte HTML a PDF con mPDF (para plantillas CSS avanzadas como certificado_preview.html).
     * @return string  Ruta absoluta al .pdf generado
     */
    private function htmlToPdfMpdf(string $html, string $folio, string $sufijo = 'CERT', string $token = ''): string {
        if (!class_exists('\\Mpdf\\Mpdf')) {
            $autoload = __DIR__ . '/../vendor/autoload.php';
            if (file_exists($autoload)) require_once $autoload;
        }
        if (!class_exists('\\Mpdf\\Mpdf')) {
            throw new \RuntimeException('mPDF no disponible. Verifica vendor/autoload.php.');
        }

        $rutaDir = UPLOAD_DIR . 'certificados/';
        if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

        $config = [
            'mode'          => 'utf-8',
            'format'        => [215, 279],
            'margin_left'   => 0, 'margin_right'  => 0,
            'margin_top'    => 0, 'margin_bottom' => 0,
            'margin_header' => 0, 'margin_footer' => 0,
            'dpi'           => 96,
            'default_font'  => 'dejavusans',
            'tempDir'       => sys_get_temp_dir() . '/mpdf',
        ] + self::fuentesAvba();

        $mpdf = new \Mpdf\Mpdf($config);
        $mpdf->SetBasePath(__DIR__ . '/../');
        $mpdf->SetHTMLFooter('');
        $mpdf->use_kwt          = false;
        $mpdf->useSubstitutions = true;

        // Elevar pcre.backtrack_limit: el HTML incluye imágenes base64 que superan el límite por defecto (1M)
        $prevBacktrack = (int) ini_get('pcre.backtrack_limit');
        ini_set('pcre.backtrack_limit', 10000000);

        // Escribir el HTML completo de una sola llamada — mismo método que generar_dictamen_web.php
        // (dividir CSS+body por separado dejaba bodyHtml vacío en plantillas complejas)
        $mpdf->WriteHTML($html);

        ini_set('pcre.backtrack_limit', $prevBacktrack);

        // Clave de propietario desde la configuración del servidor (ver
        // clavePropietarioPdf en helpers.php), no escrita aquí: el código es público.
        $mpdf->SetProtection(['print'], '', clavePropietarioPdf());

        $nombre  = $sufijo . '_AVBA_' . $folio . self::sufijoToken($token) . '.pdf';
        $destino = $rutaDir . $nombre;
        $mpdf->Output($destino, 'F');
        return $destino;
    }

    /**
     * Para envío: intenta primero plantilla PDF configurada; si no existe, genera desde HTML.
     * $tipo acepta 'certificado'|'cert' para certificado, 'dictamen'|'dict' para dictamen.
     * Devuelve la ruta local al PDF generado.
     */
    private function resolverPdfEnvio(string $tipo, int $id, array $datos, string $usuario = ''): string {
        $esDict = in_array($tipo, ['dict', 'dictamen'], true);
        $doc    = $esDict ? 'dictamen' : 'certificado';

        // Si hay un PDF reemplazado manualmente, adjuntar ese en lugar de regenerar
        $manual = $this->pdfManual($id, $esDict ? 'dict' : 'cert');
        if ($manual !== '') {
            // Se anotó al subirlo; sólo si es de antes del control se anota ahora.
            if (class_exists('Huella')) {
                Huella::emitido($this->pdo, 'equipo', $id, $doc, $usuario,
                    UPLOAD_URL . 'certificados/' . basename($manual), 'manual', true);
            }
            return $manual;
        }

        $tipoTemplate = $esDict ? 'dict'      : 'certificado';
        $tipoHtml     = $esDict ? 'dictamen'  : 'certificado';

        $resultado = $this->generarPdfDesdeTemplatePdf($id, $tipoTemplate);
        if ($resultado['status'] === 'success') {
            // El nombre lo decide generarPdfDesdeTemplatePdf (puede llevar la
            // parte al azar del registro); se toma de su URL en vez de rearmarlo.
            $ruta = UPLOAD_DIR . 'certificados/' . basename((string)$resultado['url']);
        } else {
            $ruta = $this->resolverPdf($tipoHtml, $datos);
        }
        // Con qué datos salió: este PDF es el que queda en el portal y el que se adjunta.
        if (class_exists('Huella')) {
            Huella::emitido($this->pdo, 'equipo', $id, $doc, $usuario, UPLOAD_URL . 'certificados/' . basename($ruta));
        }
        return $ruta;
    }

    /**
     * Genera la imagen QR internamente (sin red) y la devuelve como cadena
     * base64 para embeber en HTML.
     */
    private function descargarQrB64(string $qrCodigo): string {
        if (!$qrCodigo) {
            throw new \RuntimeException(
                'El registro no tiene código QR asignado. Verifica el registro en la base de datos.'
            );
        }
        $b64 = qrDataUri(textoQR($qrCodigo));
        if ($b64 === '') {
            throw new \RuntimeException('No se pudo generar el código QR.');
        }
        return $b64;
    }

    /** Obtiene los ítems del checklist para el dictamen. */
    private function obtenerChecklistEquipo(int $equipoId, string $maquinaria): array {
        $stmt = $this->pdo->prepare(
            "SELECT ci.descripcion, ic.valor,
                    COALESCE(cs.nombre, ci.seccion) AS seccion_nombre
             FROM inspeccion_checklist ic
             INNER JOIN checklist_items ci
                    ON ci.tag = ic.tag
                   AND ci.maquinaria_tipo_id = (
                         SELECT id FROM maquinaria_tipos WHERE nombre = ? LIMIT 1
                       )
             LEFT JOIN checklist_secciones cs
                    ON cs.maquinaria_tipo_id = ci.maquinaria_tipo_id
                   AND cs.codigo = ci.seccion
             WHERE ic.equipo_id = ?
             ORDER BY ci.seccion, ci.orden"
        );
        $stmt->execute([$maquinaria, $equipoId]);
        return $stmt->fetchAll();
    }

    /**
     * Convierte HTML a PDF con dompdf y guarda el archivo.
     * @return string  Ruta absoluta al .pdf generado
     */
    private function htmlAPdf(string $html, string $folio, string $tipo, string $token = ''): string {
        $options = new Options();
        $options->set('defaultFont', 'DejaVu Sans');
        $options->set('isRemoteEnabled', false);   // imágenes como base64
        $options->set('isHtml5ParserEnabled', true);
        $options->set('isFontSubsettingEnabled', true);

        $dompdf = new Dompdf($options);
        $dompdf->loadHtml($html, 'UTF-8');
        $dompdf->setPaper('A4', 'portrait');
        $dompdf->render();

        $nombre  = strtoupper($tipo) . '_AVBA_' . $folio . self::sufijoToken($token) . '.pdf';
        $rutaDir = UPLOAD_DIR . 'certificados/';
        if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

        $destino = $rutaDir . $nombre;
        file_put_contents($destino, protegerPdf($dompdf->output()));
        return $destino;
    }

    // ── Plantilla HTML: Certificado de Inspección ─────────
    private function htmlCertificado(array $d, string $qrB64): string {
        $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');

        $vigencia = '';
        if (!empty($d['fecha_inspeccion'])) {
            $fv = new \DateTime($d['fecha_inspeccion']);
            $fv->modify('+1 year');
            $vigencia = $fv->format('d/m/Y');
        }

        $folio     = $e(self::folioDocumento($d));
        $cliente   = $e($d['cliente']    ?? '');
        $maq       = $e(textoEstandar($d['maquinaria'] ?? ''));
        $marca     = $e($d['marca']      ?? '');
        $modelo    = $e($d['modelo']     ?? '');
        $serie     = $e($d['serie']      ?? '');
        $idEquipo  = $e($d['id_equipo']  ?? '');
        $capacidad = $e($d['capacidad']  ?? '');
        $domicilio = $e($d['direccion']  ?? '');
        $fecha     = $e($d['fecha_fmt']  ?? '');
        $vig       = $e($vigencia);
        $anio      = self::anioDocumento($d);   // el de la inspección, como el folio

        return <<<HTML
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
  @page { margin: 12mm 14mm 12mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: DejaVu Sans, Arial, sans-serif; font-size: 9.5pt; color: #1a1a2e; margin: 0; }
  .header { background: #185FA5; color: white; padding: 10px 18px 10px; }
  .header-table { width: 100%; border-collapse: collapse; }
  .header-table td { padding: 0; vertical-align: middle; }
  .header-title { font-size: 15pt; font-weight: bold; color: white; margin: 0; }
  .header-sub { font-size: 8pt; color: rgba(255,255,255,0.82); margin: 2px 0 0; }
  .header-right { text-align: right; font-size: 8pt; color: rgba(255,255,255,0.75); }
  .title-bar { background: #0C447C; text-align: center; padding: 8px 0; }
  .title-bar h2 { color: white; font-size: 13pt; letter-spacing: 3px; margin: 0; }
  .folio-bar { background: #E6F1FB; text-align: center; padding: 5px 0; border-bottom: 2px solid #185FA5; }
  .folio-bar span { font-size: 11pt; color: #0C447C; font-weight: bold; letter-spacing: 1px; }
  .section-label { background: #185FA5; color: white; font-size: 8pt; font-weight: bold;
                   letter-spacing: 1px; padding: 4px 10px; margin: 10px 0 0; }
  .data-table { width: 100%; border-collapse: collapse; margin: 0; }
  .data-table td { padding: 5px 10px; border-bottom: 1px solid #dde5f0; font-size: 9pt; }
  .data-table .lbl { width: 32%; font-weight: bold; color: #185FA5; background: #f5f8fd; }
  .data-table .val { color: #1a1a2e; }
  .bottom-table { width: 100%; border-collapse: collapse; margin-top: 14px; }
  .bottom-table td { vertical-align: middle; padding: 0 6px; }
  .qr-box { text-align: center; width: 115px; }
  .qr-box img { width: 100px; height: 100px; border: 1px solid #dde5f0; padding: 2px; }
  .qr-box .qr-label { font-size: 7pt; color: #5a6072; margin-top: 3px; }
  .valid-box { text-align: center; padding: 0 10px; }
  .valid-badge { border: 2px solid #185FA5; border-radius: 6px; padding: 6px 14px; display: inline-block; }
  .valid-badge .vb-title { font-size: 8pt; color: #185FA5; font-weight: bold; letter-spacing: 1px; }
  .valid-badge .vb-date  { font-size: 10pt; color: #0C447C; font-weight: bold; margin-top: 2px; }
  .valid-badge .vb-sub   { font-size: 7.5pt; color: #5a6072; margin-top: 1px; }
  .sign-box { text-align: center; width: 160px; }
  .sign-line { border-top: 1px solid #333; width: 140px; margin: 0 auto 4px; }
  .sign-title { font-size: 8pt; color: #1a1a2e; font-weight: bold; }
  .sign-sub   { font-size: 7.5pt; color: #5a6072; }
  .legal { margin-top: 12px; padding: 8px 10px; background: #f5f8fd;
           border-top: 1px solid #dde5f0; font-size: 7.5pt; color: #7a8494; text-align: center; }
  .seal { border: 3px double #185FA5; border-radius: 50%; width: 80px; height: 80px;
          margin: 0 auto; text-align: center; padding-top: 10px; }
  .seal .seal-text { font-size: 6.5pt; color: #185FA5; font-weight: bold; line-height: 1.4; }
</style>
</head>
<body>

<div class="header">
  <table class="header-table"><tr>
    <td>
      <div class="header-title">AVBA Inspections</div>
      <div class="header-sub">Certifications &amp; Maintenance S.A.S. de C.V.</div>
    </td>
    <td class="header-right">
      ISO 9001 | Inspección y Certificación<br>avba.com.mx
    </td>
  </tr></table>
</div>

<div class="title-bar"><h2>CERTIFICADO DE INSPECCIÓN</h2></div>
<div class="folio-bar"><span>Folio: {$folio}</span></div>

<div class="section-label">DATOS DEL CLIENTE</div>
<table class="data-table">
  <tr><td class="lbl">CLIENTE / EMPRESA</td><td class="val">{$cliente}</td></tr>
  <tr><td class="lbl">DOMICILIO</td><td class="val">{$domicilio}</td></tr>
</table>

<div class="section-label">DATOS DEL EQUIPO</div>
<table class="data-table">
  <tr>
    <td class="lbl">TIPO DE EQUIPO</td><td class="val">{$maq}</td>
    <td class="lbl">MARCA</td><td class="val">{$marca}</td>
  </tr>
  <tr>
    <td class="lbl">MODELO</td><td class="val">{$modelo}</td>
    <td class="lbl">No. SERIE</td><td class="val">{$serie}</td>
  </tr>
  <tr>
    <td class="lbl">No. ECONÓMICO</td><td class="val">{$idEquipo}</td>
    <td class="lbl">CAPACIDAD</td><td class="val">{$capacidad}</td>
  </tr>
</table>

<div class="section-label">RESULTADO DE INSPECCIÓN</div>
<table class="data-table">
  <tr>
    <td class="lbl">FECHA DE INSPECCIÓN</td><td class="val">{$fecha}</td>
    <td class="lbl">VIGENCIA</td><td class="val">{$vig}</td>
  </tr>
  <tr>
    <td class="lbl">RESULTADO</td>
    <td class="val" colspan="3"><strong style="color:#2e7d32">&#10003; CONFORME — Equipo apto para operación</strong></td>
  </tr>
</table>

<table class="bottom-table">
  <tr>
    <td class="qr-box">
      <img src="{$qrB64}" alt="QR">
      <div class="qr-label">Escanea para validar</div>
    </td>
    <td class="valid-box">
      <div class="valid-badge">
        <div class="vb-title">VIGENCIA DEL CERTIFICADO</div>
        <div class="vb-date">{$vig}</div>
        <div class="vb-sub">Válido 1 año desde la inspección</div>
      </div>
    </td>
    <td style="text-align:center; padding: 0 10px;">
      <div class="seal">
        <div class="seal-text">AVBA<br>CERT.<br>{$anio}</div>
      </div>
    </td>
    <td class="sign-box">
      <div style="height:40px;"></div>
      <div class="sign-line"></div>
      <div class="sign-title">Inspector Certificado</div>
      <div class="sign-sub">AVBA Inspections</div>
    </td>
  </tr>
</table>

<div class="legal">
  Este certificado acredita que el equipo descrito ha sido inspeccionado conforme a las normas técnicas aplicables
  y cumple con los criterios de seguridad vigentes. Folio: <strong>{$folio}</strong> — {$anio} AVBA Inspections, Certifications and Maintenance S.A.S. de C.V.
</div>

</body>
</html>
HTML;
    }

    // ── Plantilla HTML: Dictamen de Inspección ─────────────
    private function htmlDictamen(array $d, string $qrB64, array $items): string {
        $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');

        $vigencia = '';
        if (!empty($d['fecha_inspeccion'])) {
            $fv = new \DateTime($d['fecha_inspeccion']);
            $fv->modify('+1 year');
            $vigencia = $fv->format('d/m/Y');
        }

        $folio     = $e(self::folioDocumento($d));
        $cliente   = $e($d['cliente']    ?? '');
        $maq       = $e(textoEstandar($d['maquinaria'] ?? ''));
        $marca     = $e($d['marca']      ?? '');
        $modelo    = $e($d['modelo']     ?? '');
        $serie     = $e($d['serie']      ?? '');
        $idEquipo  = $e($d['id_equipo']  ?? '');
        $capacidad = $e($d['capacidad']  ?? '');
        $domicilio = $e($d['direccion']  ?? '');
        $fecha     = $e($d['fecha_fmt']  ?? '');
        $vig       = $e($vigencia);
        $anio      = self::anioDocumento($d);   // el de la inspección, como el folio

        // Construir filas del checklist
        $checkRows  = '';
        $totalC = $totalNC = $totalNA = 0;
        $seccionActual = '';

        foreach ($items as $item) {
            $sec = $e($item['seccion_nombre'] ?? '');
            $desc = $e($item['descripcion'] ?? '');
            $val  = $item['valor'] ?? '';

            if ($val === 'C')  { $totalC++;  $label = '&#10003;'; $color = '#2e7d32'; $bg = '#f1f8f1'; }
            elseif ($val === 'NC') { $totalNC++; $label = '&#10007;'; $color = '#c62828'; $bg = '#fdf3f3'; }
            else               { $totalNA++;  $label = 'N/A';     $color = '#5a6072'; $bg = '#f9fafb'; }

            // Fila de sección si cambia
            if ($sec !== $seccionActual) {
                $checkRows .= "<tr><td colspan=\"3\" style=\"background:#0C447C;color:white;font-weight:bold;"
                            . "font-size:8pt;padding:4px 8px;letter-spacing:1px;\">{$sec}</td></tr>";
                $seccionActual = $sec;
            }

            $checkRows .= "<tr style=\"background:{$bg}\">"
                       . "<td style=\"padding:4px 8px;font-size:8.5pt;border-bottom:1px solid #e8edf4;width:68%\">{$desc}</td>"
                       . "<td style=\"padding:4px 8px;text-align:center;font-size:9pt;font-weight:bold;"
                       . "color:{$color};border-bottom:1px solid #e8edf4;width:32%\">{$label} {$e($val === 'C' ? 'CONFORME' : ($val === 'NC' ? 'NO CONFORME' : 'N/A'))}</td>"
                       . "</tr>\n";
        }

        // Resumen
        $total = count($items);
        $pct   = $total > 0 ? round(($totalC / $total) * 100) : 0;
        $resultColor = $totalNC === 0 ? '#2e7d32' : '#c62828';
        $resultText  = $totalNC === 0 ? '&#10003; APROBADO — Equipo conforme' : '&#10007; OBSERVACIONES — Ver detalle';

        return <<<HTML
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
  @page { margin: 10mm 12mm 10mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: DejaVu Sans, Arial, sans-serif; font-size: 9pt; color: #1a1a2e; margin: 0; }
  .header { background: #185FA5; color: white; padding: 9px 16px; }
  .header-table { width: 100%; border-collapse: collapse; }
  .header-table td { padding: 0; vertical-align: middle; }
  .header-title { font-size: 14pt; font-weight: bold; color: white; margin: 0; }
  .header-sub { font-size: 8pt; color: rgba(255,255,255,0.82); }
  .header-right { text-align: right; font-size: 8pt; color: rgba(255,255,255,0.75); }
  .title-bar { background: #0C447C; text-align: center; padding: 7px 0; }
  .title-bar h2 { color: white; font-size: 12pt; letter-spacing: 3px; margin: 0; }
  .folio-bar { background: #E6F1FB; text-align: center; padding: 4px 0; border-bottom: 2px solid #185FA5; }
  .folio-bar span { font-size: 10pt; color: #0C447C; font-weight: bold; }
  .info-table { width: 100%; border-collapse: collapse; margin: 6px 0; }
  .info-table td { padding: 4px 8px; border-bottom: 1px solid #dde5f0; font-size: 8.5pt; }
  .info-table .lbl { width: 20%; font-weight: bold; color: #185FA5; background: #f5f8fd; }
  .section-label { background: #185FA5; color: white; font-size: 8pt; font-weight: bold;
                   letter-spacing: 1px; padding: 4px 10px; margin: 8px 0 0; }
  .checklist-table { width: 100%; border-collapse: collapse; }
  .summary-table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  .summary-table td { padding: 5px 10px; text-align: center; font-size: 8.5pt; font-weight: bold; }
  .bottom-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  .bottom-table td { vertical-align: middle; padding: 0 6px; }
  .qr-box { text-align: center; width: 105px; }
  .qr-box img { width: 90px; height: 90px; border: 1px solid #dde5f0; }
  .qr-box .qr-label { font-size: 7pt; color: #5a6072; margin-top: 2px; }
  .sign-box { text-align: center; width: 140px; }
  .sign-line { border-top: 1px solid #333; width: 120px; margin: 0 auto 3px; }
  .legal { margin-top: 8px; padding: 6px 10px; background: #f5f8fd;
           border-top: 1px solid #dde5f0; font-size: 7.5pt; color: #7a8494; text-align: center; }
</style>
</head>
<body>

<div class="header">
  <table class="header-table"><tr>
    <td>
      <div class="header-title">AVBA Inspections</div>
      <div class="header-sub">Certifications &amp; Maintenance S.A.S. de C.V. — avba.com.mx</div>
    </td>
    <td class="header-right">ISO 9001 | Dictamen de Inspección<br>{$anio}</td>
  </tr></table>
</div>

<div class="title-bar"><h2>DICTAMEN DE INSPECCIÓN</h2></div>
<div class="folio-bar"><span>Folio: {$folio}</span></div>

<table class="info-table">
  <tr>
    <td class="lbl">CLIENTE</td><td>{$cliente}</td>
    <td class="lbl">DOMICILIO</td><td>{$domicilio}</td>
  </tr>
  <tr>
    <td class="lbl">EQUIPO</td><td>{$maq} — {$marca} {$modelo}</td>
    <td class="lbl">No. SERIE</td><td>{$serie}</td>
  </tr>
  <tr>
    <td class="lbl">No. ECONÓMICO</td><td>{$idEquipo}</td>
    <td class="lbl">CAPACIDAD</td><td>{$capacidad}</td>
  </tr>
  <tr>
    <td class="lbl">FECHA INSP.</td><td>{$fecha}</td>
    <td class="lbl">VIGENCIA</td><td>{$vig}</td>
  </tr>
</table>

<div class="section-label">RESULTADOS DEL CHECKLIST DE INSPECCIÓN</div>
<table class="checklist-table">
  {$checkRows}
</table>

<table class="summary-table">
  <tr>
    <td style="background:#e8f5e9;color:#2e7d32;border:1px solid #c8e6c9">
      CONFORMES: {$totalC}
    </td>
    <td style="background:#ffebee;color:#c62828;border:1px solid #ffcdd2">
      NO CONFORMES: {$totalNC}
    </td>
    <td style="background:#f5f5f5;color:#5a6072;border:1px solid #e0e0e0">
      N/A: {$totalNA}
    </td>
    <td style="background:#e3f2fd;color:#1565c0;border:1px solid #bbdefb">
      TOTAL: {$total} ({$pct}% conforme)
    </td>
    <td style="background:#f9fafb;font-size:9pt;border:1px solid #dde5f0;color:{$resultColor}">
      {$resultText}
    </td>
  </tr>
</table>

<table class="bottom-table">
  <tr>
    <td class="qr-box">
      <img src="{$qrB64}" alt="QR">
      <div class="qr-label">Escanea para validar</div>
    </td>
    <td style="text-align:center;padding:0 12px;font-size:8.5pt;color:#5a6072;">
      El presente dictamen es resultado de la inspección técnica realizada<br>
      conforme a las normas y estándares de seguridad aplicables.<br><br>
      <strong>Folio:</strong> {$folio}<br>
      <strong>Vigencia:</strong> {$vig}
    </td>
    <td class="sign-box">
      <div style="height:35px;"></div>
      <div class="sign-line"></div>
      <div style="font-size:8pt;font-weight:bold;">Inspector Certificado</div>
      <div style="font-size:7.5pt;color:#5a6072;">AVBA Inspections</div>
    </td>
  </tr>
</table>

<div class="legal">
  AVBA Inspections, Certifications and Maintenance S.A.S. de C.V. — Este dictamen certifica los resultados de
  la inspección técnica del equipo referenciado. Folio: <strong>{$folio}</strong> — {$anio}
</div>

</body>
</html>
HTML;
    }

    /**
     * Cuenta del portal que viaja en el correo cuando se marca «enviar
     * credenciales».
     *
     * La empresa se toma del folio (los 5 dígitos antes del guion), no del
     * nombre: Calidad puede corregir el nombre del cliente en el registro y,
     * al no empatar con el catálogo, se creaba una cuenta 'cliNNNNN' sin
     * empresa que al entrar sólo decía «id_cliente requerido.». Si el folio es
     * de un registro sin empresa (00000) o la empresa no está en el catálogo,
     * no se crea ninguna cuenta: los documentos salen sin credenciales y se
     * devuelve 'aviso' para que la pantalla lo diga.
     *
     * Las credenciales sólo se mandan al correo de contacto de la empresa
     * (clientes.correo_contacto), que se devuelve en 'correo'. Sin ese correo
     * no se crea ni se toca ninguna cuenta: crearla o cambiarle la contraseña
     * para mandársela a equipos.correo era la forma de tomar el portal de
     * otra empresa. Cada alta o contraseña nueva queda en el historial del
     * registro al hacerse, con quién la pidió y a qué correo va (si el correo
     * no sale, el fallo queda además en la bitácora de envíos).
     *
     * @return array{usuario?:string,password?:string,es_nuevo?:bool,conservada?:bool,correo?:string,aviso?:string}
     */
    private function gestionarCredencialesCliente(array $datos, string $quien = ''): array {
        $control       = trim((string)($datos['control'] ?? ''));
        $clienteNombre = (string)($datos['cliente'] ?? '');
        $idCliente     = '';
        $prefijo       = preg_match('/^(\d{1,5})-\d+$/', $control, $m) ? str_pad($m[1], 5, '0', STR_PAD_LEFT) : '';

        if ($prefijo !== '' && $prefijo !== CONTROL_PREFIJO_SIN_EMPRESA) {
            // primera_parte puede estar guardada con o sin ceros a la izquierda.
            $stmt = $this->pdo->prepare("SELECT primera_parte FROM clientes WHERE primera_parte IN (?, ?) LIMIT 1");
            $stmt->execute([$prefijo, ltrim($prefijo, '0')]);
            if ($stmt->fetch()) $idCliente = $prefijo;
        } elseif ($control === '' && $clienteNombre !== '') {
            // Registro sin folio (no debería pasar): sólo sirve el nombre exacto
            // del catálogo, y si no empata tampoco se inventa cuenta.
            $stmt = $this->pdo->prepare("SELECT primera_parte FROM clientes WHERE nombre_cliente = ? LIMIT 1");
            $stmt->execute([$clienteNombre]);
            $clienteRow = $stmt->fetch();
            if ($clienteRow && trim((string)$clienteRow['primera_parte']) !== '') {
                $idCliente = str_pad((string)$clienteRow['primera_parte'], 5, '0', STR_PAD_LEFT);
            }
        }

        if ($idCliente === '') {
            $folioTxt = $control !== '' ? ' ' . formatoFolio($control, $datos['fecha_inspeccion'] ?? null) : '';
            return ['aviso' => 'Los documentos se enviaron sin usuario ni contraseña del portal: el folio' . $folioTxt
                . ' no corresponde a ninguna empresa del catálogo de clientes, y una cuenta sin empresa no le mostraría nada al cliente. '
                . 'Revisa el folio o da de alta la empresa y vuelve a enviar con credenciales.'];
        }

        $contactos = self::listaCorreos($this->correoContactoEmpresa($idCliente));
        if (!$contactos) {
            return ['aviso' => 'Los documentos se enviaron sin usuario ni contraseña del portal: la empresa ' . $idCliente
                . ' no tiene correo de contacto en el catálogo de empresas (Calidad → Catálogos → Empresas DC-3). '
                . 'Las credenciales sólo se mandan a ese correo, nunca a los destinatarios del registro. '
                . 'Regístralo y vuelve a enviar con credenciales.'];
        }
        $correoCred = implode(',', $contactos);
        $idEquipo   = (int)($datos['id'] ?? 0) ?: null;

        // Generar contraseña segura aleatoria
        $chars    = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
        $password = '';
        for ($i = 0; $i < 10; $i++) $password .= $chars[random_int(0, strlen($chars) - 1)];
        $hash = password_hash($password, PASSWORD_BCRYPT);

        // La cuenta principal del cliente (nunca una secundaria). Si ya la
        // usan, su contraseña NO se cambia: el correo recuerda el usuario y
        // dice que siga con la de siempre. Sólo a una cuenta que nunca ha
        // entrado se le pone contraseña nueva, para que la reciba funcionando.
        $existing = cuentaPrincipalCliente($this->pdo, $idCliente);
        if (!$existing && ($multi = $this->cuentaVariasEmpresas($idCliente))) {
            // La empresa sólo entra con una cuenta de varias empresas
            // ('99505,99506'): cuentaPrincipalCliente busca el id exacto y no
            // la veía, y se daba de alta otra cuenta con usuario y contraseña
            // nuevos. Se le recuerda su usuario y su contraseña NO se cambia
            // nunca, aunque no se haya estrenado: esa cuenta abre también las
            // otras empresas, y una contraseña nueva mandada a este contacto
            // le daría acceso a ellas.
            return ['usuario' => $multi['usuario'], 'password' => '', 'es_nuevo' => false, 'conservada' => true,
                    'correo' => $correoCred];
        }
        if ($existing && $existing['usada']) {
            return ['usuario' => $existing['usuario'], 'password' => '', 'es_nuevo' => false, 'conservada' => true,
                    'correo' => $correoCred];
        }
        if ($existing) {
            $this->pdo->prepare("UPDATE usuarios SET password_hash = ? WHERE id = ?")
                ->execute([$hash, $existing['id']]);
            $this->anotarCuentaPortal($quien, $idEquipo, "Cuenta {$existing['usuario']} sin estrenar",
                "Contraseña nueva de la cuenta {$existing['usuario']} del portal (empresa {$idCliente}), para mandarla a {$correoCred}", 'UPDATE');
            return ['usuario' => $existing['usuario'], 'password' => $password, 'es_nuevo' => false, 'correo' => $correoCred];
        }

        // Username = primera_parte con cero-padding (ej. 00042). Siempre hay
        // empresa: sin ella ya se salió arriba con el aviso.
        $usuario = $idCliente;

        // Garantizar unicidad del username
        $raiz   = $usuario;
        $sufijo = 1;
        while (true) {
            $chk = $this->pdo->prepare("SELECT id FROM usuarios WHERE usuario = ? LIMIT 1");
            $chk->execute([$usuario]);
            if (!$chk->fetch()) break;
            $usuario = $raiz . $sufijo++;
        }

        $this->pdo->prepare(
            "INSERT INTO usuarios (usuario, password_hash, rol, nombre, id_cliente, activo)
             VALUES (?, ?, 'CLIENTE', ?, ?, 1)"
        )->execute([$usuario, $hash, textoEstandar($clienteNombre), $idCliente]);
        $this->anotarCuentaPortal($quien, $idEquipo, null,
            "Alta de la cuenta {$usuario} del portal (empresa {$idCliente}), con usuario y contraseña para mandarlos a {$correoCred}", 'INSERT');

        return ['usuario' => $usuario, 'password' => $password, 'es_nuevo' => true, 'correo' => $correoCred];
    }

    /**
     * Cuenta principal de cliente (sin usuario_padre_id) cuya lista de
     * empresas incluye a ésta ('99505,99506', con o sin espacios); null si
     * no hay. Complementa a cuentaPrincipalCliente(), que sólo ve el id exacto.
     *
     * Sólo la clave tal cual, nunca sin sus ceros a la izquierda: en
     * producción hay listas que la columna de 10 caracteres cortó
     * ('99505,9950'), y ese fragmento coincidiría con la clave de otra empresa
     * sin sus ceros ('09950'): el contacto de esa otra empresa recibiría el
     * usuario de una cuenta ajena. Igual que Personal::cuentaVariasEmpresas.
     *
     * Sólo cuentas activas: una cuenta de grupo desactivada no puede entrar, y
     * reutilizarla mandaría un usuario inservible y dejaría a la empresa sin
     * la cuenta propia que sí se le crea por el camino normal.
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
            error_log('[Certificaciones] cuentaVariasEmpresas: ' . $e->getMessage());
            return null;
        }
    }

    /**
     * Correo de contacto de la empresa en el catálogo (clientes.correo_contacto,
     * que se captura en Calidad → Catálogos → Empresas DC-3); '' si no tiene.
     */
    private function correoContactoEmpresa(string $idCliente): string {
        if ($idCliente === '' || !columnaExiste($this->pdo, 'clientes', 'correo_contacto')) return '';
        try {
            $st = $this->pdo->prepare("SELECT correo_contacto FROM clientes WHERE primera_parte IN (?, ?) LIMIT 1");
            $st->execute([$idCliente, ltrim($idCliente, '0')]);
            return trim((string)($st->fetchColumn() ?: ''));
        } catch (\Throwable $e) {
            error_log('[Certificaciones] correoContactoEmpresa: ' . $e->getMessage());
            return '';
        }
    }

    /**
     * Deja en el historial del registro el alta o la contraseña nueva de la
     * cuenta del portal. Nunca impide el envío: si no se puede anotar, queda
     * en el log del servidor.
     */
    private function anotarCuentaPortal(string $quien, ?int $idEquipo, ?string $antes, string $despues, string $accion): void {
        try {
            registrarHistorial($this->pdo, $quien !== '' ? $quien : 'sistema', $idEquipo, 'cuenta_portal',
                               $antes, mb_substr($despues, 0, 2000), $accion);
        } catch (\Throwable $e) {
            error_log('[Certificaciones] historial cuenta_portal: ' . $e->getMessage());
        }
    }

    /**
     * Envía correo con PHPMailer.
     * $adjuntos = ['/ruta/archivo.pdf' => 'nombre.pdf']
     * $registro = fila del equipo y $usuario = quien envía: si el envío falla,
     * la bitácora anota el fallo ligado al registro (módulo, id, cliente,
     * folio y usuario). Antes quedaba una fila anónima que nadie podía ligar
     * a un cliente para reintentarlo, y en la pestaña del registro no salía.
     */
    private function enviarCorreo(string $to, string $cliente, string $folio, string $tipoDocs, array $adjuntos,
                                  array $credenciales = [], array $registro = [], string $usuario = ''): void {
        $mail = new PHPMailer(true);

        $cfg = getSmtpConfig($this->pdo);
        configurarMailer($mail, $this->pdo);

        // Soporta múltiples destinatarios separados por coma
        foreach (array_filter(array_map('trim', explode(',', $to))) as $addr) {
            if (filter_var($addr, FILTER_VALIDATE_EMAIL)) {
                $mail->addAddress($addr);
            }
        }

        $mail->Subject = $this->asuntoCorreoEquipo($cliente, $folio, $cfg);
        $mail->isHTML(true);
        $mail->Body    = $this->plantillaCorreo($cliente, $folio, $tipoDocs, $credenciales);

        foreach ($adjuntos as $ruta => $nombre) {
            $mail->addAttachment($ruta, $nombre);
        }

        // El envío correcto lo anota registrarEnvio(), con el nombre de los
        // archivos; aquí sólo se pasa el contexto para que un fallo no quede
        // anónimo (enviarYRegistrar lo anota con estos datos y relanza).
        $idReg = (int)($registro['id'] ?? 0);
        enviarYRegistrar($this->pdo, $mail, [
            'sin_bitacora' => true,
            'modulo'       => 'equipo',
            'registro_id'  => $idReg ?: null,
            'cliente'      => $registro['cliente'] ?? $cliente,
            'control'      => $registro['control'] ?? null,
            'correo'       => $to,
            'usuario'      => $usuario,
        ]);
    }

    private function plantillaCorreo(string $cliente, string $folio, string $tipoDocs, array $credenciales = []): string {
        $cfg         = getSmtpConfig($this->pdo);
        $introConfig = trim($cfg['cuerpo_intro'] ?? '');

        if ($introConfig) {
            $introEscaped = htmlspecialchars($introConfig);
            $introEscaped = str_replace(
                ['{folio}', '{cliente}', '{tipoDocs}'],
                [$folio, htmlspecialchars($cliente), $tipoDocs],
                $introEscaped
            );
            $introHtml = "<p style=\"font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 20px\">"
                       . nl2br($introEscaped) . "</p>";
        } else {
            $introHtml = "<p style=\"font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 20px\">
        Adjuntamos su <strong>{$tipoDocs}</strong> de inspección con folio
        <strong style=\"color:#1B2A6B\">{$folio}</strong>,
        el cual acredita que el equipo inspeccionado cumple con los criterios técnicos y de seguridad aplicables.
      </p>";
        }

        // Bloque de credenciales de acceso al portal
        $credsHtml = $this->bloqueCredencialesHtml($credenciales);

        $cuerpo = "
      <p style=\"font-size:15px;color:#1a1a2e;margin:0 0 12px\">Estimado(a) cliente <strong>" . htmlspecialchars($cliente) . "</strong>,</p>
      {$introHtml}
      <div style=\"background:#E6F1FB;border-radius:8px;padding:14px 18px;margin-bottom:20px\">
        <p style=\"font-size:13px;color:#0C447C;margin:0\"><strong>Folio:</strong> {$folio}</p>
        <p style=\"font-size:12px;color:#1B2A6B;margin:6px 0 0\">Vigencia: 1 año a partir de la fecha de emisión</p>
      </div>
      {$credsHtml}";
        return plantillaCorreoHtml($this->pdo, $cuerpo);
    }

    /** Recuadro con el usuario y la contraseña del portal ('' sin credenciales). */
    private function bloqueCredencialesHtml(array $credenciales): string {
        if (empty($credenciales)) return '';
        $portalUrl  = rtrim(defined('SITE_URL') ? SITE_URL : '', '/') . '/portal-cliente.html';
        $esNuevo    = $credenciales['es_nuevo'] ?? false;
        $textoTitulo = $esNuevo
            ? 'Se ha creado su cuenta de acceso al portal de clientes AVBA:'
            : 'Sus credenciales de acceso al portal de clientes AVBA:';
        $usr = htmlspecialchars($credenciales['usuario'] ?? '');
        $pwd = htmlspecialchars($credenciales['password'] ?? '');
        if (!empty($credenciales['conservada'])) {
            $textoTitulo = 'Su acceso al portal de clientes AVBA:';
            $pwd = 'la que ya utiliza (no se cambió)';
        }
        $url = htmlspecialchars($portalUrl);
        return "
      <div style=\"margin-top:20px;padding:16px 18px;background:#F0F7ED;border-left:4px solid #2e7d32;border-radius:4px\">
        <p style=\"font-size:13px;color:#1b5e20;font-weight:bold;margin:0 0 10px\">{$textoTitulo}</p>
        <p style=\"font-size:13px;color:#333;margin:4px 0\"><strong>Usuario:</strong> {$usr}</p>
        <p style=\"font-size:13px;color:#333;margin:4px 0\"><strong>Contraseña:</strong> {$pwd}</p>
        <p style=\"font-size:13px;color:#555;margin:12px 0 0\">Acceda al portal en: <a href=\"{$url}\" style=\"color:#1B2A6B\">{$url}</a></p>
      </div>";
    }

    /**
     * Correo aparte, sólo al contacto de la empresa, con el acceso al portal.
     * Se usa cuando los documentos van a destinatarios que no son contactos de
     * la empresa (ver enviarDocumentosCliente). Sin adjuntos: los documentos
     * ya salieron en el otro correo y quedan en el portal. Lanza si no sale.
     */
    private function enviarCorreoCredenciales(array $cred, array $registro, string $folio, string $usuario): void {
        $mail = new PHPMailer(true);
        configurarMailer($mail, $this->pdo);
        $destinos = self::listaCorreos((string)($cred['correo'] ?? ''));
        if (!$destinos) throw new \RuntimeException('La empresa no tiene un correo de contacto válido.');
        foreach ($destinos as $addr) $mail->addAddress($addr);

        $cliente = (string)($registro['cliente'] ?? '');
        $mail->Subject = 'Acceso al portal de clientes AVBA — Folio ' . $folio;
        $mail->isHTML(true);
        $mail->Body = plantillaCorreoHtml($this->pdo, "
      <p style=\"font-size:15px;color:#1a1a2e;margin:0 0 12px\">Estimado(a) cliente <strong>" . htmlspecialchars($cliente) . "</strong>,</p>
      <p style=\"font-size:14px;color:#5a6072;line-height:1.7;margin:0 0 20px\">
        Le compartimos su acceso al portal de clientes AVBA, donde puede consultar y descargar los documentos
        de inspección de su empresa, entre ellos los del folio <strong style=\"color:#1B2A6B\">" . htmlspecialchars($folio) . "</strong>.
      </p>" . $this->bloqueCredencialesHtml($cred));

        // El alta o la contraseña nueva ya quedaron en el historial del
        // registro; aquí sólo se anota si el correo falla (sin archivo que
        // reenviar desde la bitácora).
        enviarYRegistrar($this->pdo, $mail, [
            'sin_bitacora' => true,
            'modulo'       => 'equipo',
            'registro_id'  => (int)($registro['id'] ?? 0) ?: null,
            'cliente'      => $cliente,
            'control'      => $registro['control'] ?? null,
            'correo'       => implode(',', $destinos),
            'usuario'      => $usuario,
        ]);
    }

    /**
     * Asunto del correo de documentos de un equipo: el configurado
     * (asunto_cert, con {folio} y {cliente}) o el de siempre.
     */
    private function asuntoCorreoEquipo(string $cliente, string $folio, ?array $cfg = null): string {
        $cfg    = $cfg ?? getSmtpConfig($this->pdo);
        $asunto = trim($cfg['asunto_cert'] ?? '');
        if ($asunto) return str_replace(['{folio}', '{cliente}'], [$folio, $cliente], $asunto);
        return "Certificado de Inspección AVBA — Folio {$folio}";
    }

    /**
     * Anota el envío en la bitácora, con el módulo y el id del registro. Con
     * el mismo asunto que llevó el correo (enviarDocumentosCliente arma el
     * folio igual): sin él, el reenvío desde Envíos salía con el asunto
     * genérico «Documento de inspección — AVBA Inspections».
     */
    private function registrarEnvio(array $datos, string $archivo, string $usuario): void {
        $folio = formatoFolio((string)($datos['control'] ?? $datos['id'] ?? ''), $datos['fecha_inspeccion'] ?? null);
        Envios::anotar($this->pdo, [
            'asunto'      => $this->asuntoCorreoEquipo((string)($datos['cliente'] ?? ''), $folio),
            'cliente'     => $datos['cliente'] ?? null,
            'control'     => $datos['control'] ?? null,
            'correo'      => $datos['correo']  ?? null,
            'archivo'     => $archivo,
            'usuario'     => $usuario,
            'equipo_id'   => $datos['id'] ?? null,
            'modulo'      => 'equipo',
            'registro_id' => $datos['id'] ?? null,
            'ok'          => 1,
        ]);
    }

    // ── Vista previa de plantilla personal con datos de ejemplo ─
    public function previsualizarPdfPersonal(string $tipo, array $campos): array {
        $tiposValidos = ['diploma', 'certificado', 'dc3'];
        if (!in_array($tipo, $tiposValidos, true))
            return ['status' => 'error', 'message' => 'tipo debe ser diploma, certificado o dc3.'];

        // Obtener plantilla desde plantillas_personal
        try {
            $stmt = $this->pdo->prepare(
                "SELECT plantilla_pdf FROM plantillas_personal WHERE tipo = ? LIMIT 1"
            );
            $stmt->execute([$tipo]);
            $row = $stmt->fetch();
        } catch (\Exception $e) {
            return ['status' => 'error', 'message' => 'Tabla plantillas_personal no encontrada. Guarda primero la configuración.'];
        }

        $archivoTpl = $row['plantilla_pdf'] ?? null;
        if (empty($archivoTpl))
            return ['status' => 'error', 'message' => 'No hay plantilla PDF configurada para este tipo. Súbela primero.'];

        $rutaTpl = __DIR__ . '/../uploads/plantillas/' . $archivoTpl;
        if (!file_exists($rutaTpl))
            return ['status' => 'error', 'message' => "Plantilla '{$archivoTpl}' no encontrada. Vuelve a subirla."];

        // Datos de muestra para la vista previa (coinciden con el picker)
        $datos = [
            'id'                    => 1,
            'nombre_completo'       => 'Juan Carlos Pérez López',
            'curp'                  => 'PELJ850315HDFRZN04',
            'puesto'                => 'Operador de Grúa',
            'ocupacion_nombre'      => 'Operador de Maquinaria Pesada',
            'empresa_nombre'        => 'HYH CONSTRUCCIONES Y ARRENDAMIENTO DEL GOLFO S.A DE C.V.',
            'empresa_rfc'           => 'HCA850315AB1',
            'empresa_direccion'     => 'CALLE VIALIDAD PERÍMETRO DUPORT, ALTAMIRA, TAMAULIPAS',
            'empresa_representante' => 'Lic. María García Sánchez',
            'curso_nombre'          => 'Operación Segura de Grúas Industriales',
            'area_tematica'         => 'Seguridad e Higiene Industrial',
            'duracion_horas'        => '16',
            'fecha_curso'           => '2026-03-26',
            'capacidad'             => 'Operar grúas industriales de manera segura',
            'capacidad_na'          => 0,
        ];

        try {
            require_once __DIR__ . '/../lib/fpdi_loader.php';

            $rutaDir = UPLOAD_DIR . 'personal/docs/';
            if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

            $rufaPdf = $rutaDir . 'PREVIEW_' . strtoupper($tipo) . '.pdf';

            $fpiDim = new \setasign\Fpdi\Fpdi();
            $fpiDim->setSourceFile($rutaTpl);
            $tplIdx = $fpiDim->importPage(1);
            $size   = $fpiDim->getTemplateSize($tplIdx);
            $orient = ($size['width'] > $size['height']) ? 'L' : 'P';
            unset($fpiDim);

            $pdf = new \setasign\Fpdi\Fpdi($orient, 'mm', [$size['width'], $size['height']]);
            $pdf->SetAutoPageBreak(false);
            $pdf->SetMargins(0, 0, 0);
            $totalPaginas = $pdf->setSourceFile($rutaTpl);

            // Resolver valores de campos personales
            $fechaFmt = date('d/m/Y');
            $valores  = [
                'nombre_completo'       => $datos['nombre_completo'],
                'curp'                  => $datos['curp'],
                'puesto'                => $datos['puesto'],
                'ocupacion'             => $datos['ocupacion_nombre'],
                'empresa_nombre'        => $datos['empresa_nombre'],
                'empresa_rfc'           => $datos['empresa_rfc'],
                'empresa_direccion'     => $datos['empresa_direccion'],
                'empresa_representante' => $datos['empresa_representante'],
                'curso_nombre'          => $datos['curso_nombre'],
                'area_tematica'         => $datos['area_tematica'],
                'duracion_horas'        => $datos['duracion_horas'],
                'fecha_curso'           => $fechaFmt,
                'capacidad'             => $datos['capacidad'],
                'folio'                 => 'PART-00001',
                'anio'                  => date('Y'),
            ];

            for ($pg = 1; $pg <= $totalPaginas; $pg++) {
                $tpl = $pdf->importPage($pg);
                $sz  = $pdf->getTemplateSize($tpl);
                $pdf->AddPage(($sz['width'] > $sz['height']) ? 'L' : 'P', [$sz['width'], $sz['height']]);
                $pdf->useTemplate($tpl, 0, 0, $sz['width'], $sz['height']);

                foreach ($campos as $campo) {
                    $nombreCampo = $campo['campo'] ?? '';
                    $pagCampo    = (int)($campo['pagina'] ?? 1);
                    if (!$nombreCampo || $pagCampo !== $pg) continue;

                    $x       = (float)($campo['x']      ?? 0);
                    $y       = (float)($campo['y']      ?? 0);
                    $tamano  = (int)  ($campo['tamano'] ?? 10);
                    $negrita = !empty($campo['negrita']) ? 'B' : '';
                    $ancho   = (float)($campo['ancho']  ?? 0);
                    $color   = str_pad(ltrim($campo['color'] ?? '000000', '#'), 6, '0', STR_PAD_LEFT);
                    $fuente  = ['Helvetica'=>'Helvetica','Times'=>'Times','Courier'=>'Courier'][$campo['fuente']??''] ?? 'Helvetica';

                    [$r, $g, $b] = sscanf($color, '%02x%02x%02x');
                    $pdf->SetTextColor($r ?? 0, $g ?? 0, $b ?? 0);

                    if ($nombreCampo === 'firma_inspector') {
                        // Personal docs: skip firma silenciosamente
                        continue;
                    }
                    $valor = (string)($valores[$nombreCampo] ?? '');
                    if ($valor === '') continue;

                    $pdf->SetFont($fuente, $negrita, $tamano);
                    pdfCell($pdf, $x, $y, $ancho, $tamano, fpdfStr($valor));
                }
            }

            file_put_contents($rufaPdf, protegerPdf($pdf->Output('S')));
            return ['status' => 'success', 'url' => UPLOAD_URL . 'personal/docs/' . basename($rufaPdf)];

        } catch (\Exception $e) {
            $comp = fpdiMsgCompresion($e);
            return ['status' => 'error', 'message' => $comp ?? ('Error generando vista previa: ' . $e->getMessage())];
        }
    }

    // ── Vista previa de plantilla PDF con datos reales ──────
    public function previsualizarPdf(int $tipoId, string $docTipo, array $campos): array {
        $stmt = $this->pdo->prepare(
            "SELECT nombre, plantilla_cert_pdf, plantilla_dict_pdf FROM maquinaria_tipos WHERE id = ? LIMIT 1"
        );
        $stmt->execute([$tipoId]);
        $tipo = $stmt->fetch();
        if (!$tipo) return ['status' => 'error', 'message' => 'Tipo de equipo no encontrado.'];

        $colPdf     = ($docTipo === 'dict') ? 'plantilla_dict_pdf' : 'plantilla_cert_pdf';
        $archivoTpl = $tipo[$colPdf] ?? null;
        if (empty($archivoTpl)) {
            return ['status' => 'error', 'message' => 'No hay plantilla PDF configurada para este tipo. Súbela primero desde Calidad.'];
        }

        $rutaTpl = __DIR__ . '/../uploads/plantillas/' . $archivoTpl;
        if (!file_exists($rutaTpl)) {
            return ['status' => 'error', 'message' => "Plantilla '{$archivoTpl}' no encontrada en el servidor. Vuelve a subirla."];
        }

        // Siempre usar datos de muestra en la previsualización
        $datos = [
            'control'          => '45180-25656',
            'cliente'          => 'HYH CONSTRUCCIONES Y ARRENDAMIENTO DEL GOLFO S.A DE C.V.',
            'direccion'        => 'CALLE VIALIDAD PERÍMETRO DUPORT, FRAC. LOS OLIVOS, ALTAMIRA, TAMAULIPAS, 89603, MÉXICO',
            'maquinaria'       => 'GRUA HIDRAULICA MONTADA SOBRE CAMION',
            'marca'            => 'MANITEX',
            'modelo'           => '1770C',
            'serie'            => '129476',
            'id_equipo'        => 'H&H 01',
            'capacidad'        => '34,000 LBS / 15,422 KG',
            'fecha_inspeccion' => '2026-03-26',
            'qr_codigo'        => '0000000001',
        ];

        try {
            require_once __DIR__ . '/../lib/fpdi_loader.php';

            $rutaDir = UPLOAD_DIR . 'certificados/';
            if (!is_dir($rutaDir)) mkdir($rutaDir, 0755, true);

            $sufijo  = strtoupper($docTipo === 'dict' ? 'DICT' : 'CERT');
            $rutaPdf = $rutaDir . 'PREVIEW_' . $sufijo . '_tipo' . $tipoId . '.pdf';

            $fpiDim = new \setasign\Fpdi\Fpdi();
            $fpiDim->setSourceFile($rutaTpl);
            $tplIdx = $fpiDim->importPage(1);
            $size   = $fpiDim->getTemplateSize($tplIdx);
            $orient = ($size['width'] > $size['height']) ? 'L' : 'P';
            unset($fpiDim);

            $pdf = new \setasign\Fpdi\Fpdi($orient, 'mm', [$size['width'], $size['height']]);
            $pdf->SetAutoPageBreak(false);
            $pdf->SetMargins(0, 0, 0);
            $totalPaginas     = $pdf->setSourceFile($rutaTpl);
            $valoresResueltos = $this->resolverValoresCampos($datos);

            for ($p = 1; $p <= $totalPaginas; $p++) {
                $tpl = $pdf->importPage($p);
                $sz  = $pdf->getTemplateSize($tpl);
                $pdf->AddPage(($sz['width'] > $sz['height']) ? 'L' : 'P', [$sz['width'], $sz['height']]);
                $pdf->useTemplate($tpl, 0, 0, $sz['width'], $sz['height']);

                foreach ($campos as $campo) {
                    $nombreCampo = $campo['campo'] ?? '';
                    $pagCampo    = (int)($campo['pagina'] ?? 1);
                    if (!$nombreCampo || $pagCampo !== $p) continue;

                    $x       = (float)($campo['x']      ?? 0);
                    $y       = (float)($campo['y']      ?? 0);
                    $tamano  = (int)  ($campo['tamano'] ?? 10);
                    $negrita = !empty($campo['negrita']) ? 'B' : '';
                    $ancho   = (float)($campo['ancho']  ?? 0);
                    $color   = str_pad(ltrim($campo['color'] ?? '000000', '#'), 6, '0', STR_PAD_LEFT);
                    $fuente  = ['Helvetica' => 'Helvetica', 'Times' => 'Times', 'Courier' => 'Courier'][$campo['fuente'] ?? ''] ?? 'Helvetica';

                    [$r, $g, $b] = sscanf($color, '%02x%02x%02x');
                    $pdf->SetTextColor($r ?? 0, $g ?? 0, $b ?? 0);

                    if ($nombreCampo === 'qr_imagen') {
                        $qrCodigo = $valoresResueltos['qr_codigo'] ?? '';
                        if ($qrCodigo) {
                            $alto   = (float)($campo['alto'] ?? $ancho ?: 25);
                            $qrTmp  = sys_get_temp_dir() . '/avba_qr_prev_' . uniqid() . '.png';
                            $qrData = qrCodigoPngBytes($qrCodigo);
                            if ($qrData) {
                                file_put_contents($qrTmp, $qrData);
                                $pdf->Image($qrTmp, $x, $y, $ancho ?: 25, $alto);
                                @unlink($qrTmp);
                            }
                        }
                    } elseif ($nombreCampo === 'firma_inspector') {
                        // Vista previa: sólo se marca dónde irá la firma. Antes
                        // se estampaba la firma real del primer inspector con
                        // firma, en un PDF de muestra que queda en uploads/.
                        $anchoF = $ancho ?: 40;
                        $altoF  = (float)($campo['alto'] ?? ($ancho ?: 20));
                        $pdf->SetDrawColor(150, 150, 150);
                        $pdf->Rect($x, $y, $anchoF, $altoF);
                        $pdf->SetTextColor(120, 120, 120);
                        $pdf->SetFont('Helvetica', 'I', 7);
                        pdfCell($pdf, $x, $y + max(0, $altoF / 2 - 2), $anchoF, 7, fpdfStr('Firma del inspector'));
                    } else {
                        $valor = (string)($valoresResueltos[$nombreCampo] ?? '');
                        if ($valor === '') continue;
                        $pdf->SetFont($fuente, $negrita, $tamano);
                        pdfCell($pdf, $x, $y, $ancho, $tamano, fpdfStr($valor));
                    }
                }
            }

            file_put_contents($rutaPdf, protegerPdf($pdf->Output('S')));
            return ['status' => 'success', 'url' => UPLOAD_URL . 'certificados/' . basename($rutaPdf)];

        } catch (\Exception $e) {
            $comp = fpdiMsgCompresion($e);
            return ['status' => 'error', 'message' => $comp ?? ('Error generando vista previa: ' . $e->getMessage())];
        }
    }
}
